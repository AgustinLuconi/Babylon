import { PresupuestoDeTokens } from "./agente.presupuesto";
import { randomUUID } from "node:crypto";
import { EntityNotFoundError } from "../../core/errors";
import { asignarClaves, type ContextoDelAgente } from "./agente.contexto";
import type { ConversacionAgente, MensajeAgente, UsoHerramientaAgente } from "./agente.entity";
import { definicionParaElModelo, ejecutarHerramienta, herramientasDisponibles, type Herramienta, type LecturasDelAgente } from "./agente.herramientas";
import { HERRAMIENTAS } from "./agente.herramientas.catalogo";
import { MENSAJES_DE_HISTORIAL, recortarHistorial } from "./agente.historial";
import type { AccionDelAgente } from "./agente.rutas";
import { LlmNoDisponibleError, type LlmClient, type MensajeLlm } from "./agente.llm";
import { contextoDelPedido, promptDelSistema } from "./agente.prompt";
import type { AgenteRepository } from "./agente.repository";
import { corregirNombres, corregirNombresEscritos, nombraAOtraPersona, nombresDeHerramientas, pareceSobreAlumno, problemaDeCalidad, verificarRespuesta } from "./agente.verificador";

// Si un proveedor no informa el uso, se cuenta una llamada típica (prompt de ~1.400 tokens + respuesta).
const TOKENS_SIN_MEDIR = 1_500;
interface GastoDeLaPregunta { tokens: number; llamadas: number }
// Negativa a dar datos personales de un alumno a cargo (el prompt la dicta): tampoco se fuerza a consultar una herramienta.
const INICIO_DATOS_PERSONALES = "no doy datos personales";
export const TEXTO_MUCHAS_CONSULTAS = "Hay muchas consultas en este momento, probá de nuevo en un minuto.";
export const TEXTO_NO_DISPONIBLE = "El asistente no está disponible en este momento.";
// Un dato personal (DNI, domicilio, teléfono, email, datos médicos): lo único que de verdad no se da.
const PIDE_DATOS_PERSONALES = /\b(dni|documento|domicilio|direcci[oó]n|tel[eé]fono|celular|e-?mail|obra social|m[eé]dic)/i;
// «cómo está / cómo anda / cómo le va» + un nombre: es una consulta sobre esa persona, no un saludo. (Con y sin tildes, en cualquier
// mayúscula; la palabra que sigue no puede ser un artículo ni «vos/usted».)
const PREGUNTA_COMO_ESTA = /(?<![\p{L}])c[oó]mo\s+(?:est[aá]|anda|le\s+va(?:\s+a)?|viene|va)\s+(?!(?:el|la|los|las|vos|usted|todo|todos|todo)(?![\p{L}]))\p{L}{3,}/iu;
export const TEXTO_NO_PUDE = "No pude responder ahora, probá de nuevo.";
export const TEXTO_NO_PUEDO = "No puedo darte esa información.";
export const HERRAMIENTA_VERIFICADOR = "verificador_de_respuesta";
// Lo mismo para el control de calidad del texto (respuesta descontrolada, en inglés, repetida o demasiado larga) y para cuando se
// agotó la cadena de modelos: quedan en la auditoría con el modelo y los tokens, sin el texto.
export const HERRAMIENTA_CALIDAD = "control_de_calidad_de_texto";
export const HERRAMIENTA_CADENA = "cadena_de_modelos";

// Una respuesta cortada por el tope de tokens solo se descarta si además es larga (una corta que justo llegó al tope sirve).
const MAX_LARGO_CORTADO = 400;

export interface OpcionesDelAgente {
  // Vueltas modelo → herramientas → modelo por pregunta.
  maxVueltas?: number;
  // Tope de todo el pedido (cada llamada al modelo tiene además el suyo, LLM_TIMEOUT_MS).
  tiempoTotalMs?: number;
  maxTokens?: number;
  // Llamadas a herramientas que se atienden por vuelta (el resto se ignora).
  maxLlamadasPorVuelta?: number;
  // Respuestas que se le piden a la cadena por pregunta si el verificador las descarta (cada una a un eslabón distinto).
  maxIntentos?: number;
  // Baja: el agente solo transcribe lo que dicen las herramientas.
  temperatura?: number;
  ahora?: () => Date;
  nuevoId?: () => string;
  // Tokens por minuto de todo el sistema (solo el canal web). Sin presupuesto no hay límite global.
  presupuesto?: PresupuestoDeTokens | null;
}

// Quién pregunta, ya resuelto por el controller desde la sesión. Sin las claves: esas las arma el service.
export type QuienPregunta = Omit<ContextoDelAgente, "alumnos">;

export interface RespuestaDelAgente {
  conversacionId: string;
  respuesta: string;
  // Lo que el cliente tiene que hacer además de mostrar el texto (por ahora, ir a una pantalla con `navegar_a`).
  acciones: AccionDelAgente[];
}

export interface ConversacionAbierta {
  conversacionId: string;
  ultimoMensajeEn: Date;
  mensajes: { autor: MensajeAgente["autor"]; texto: string }[];
}

const MENSAJES_QUE_SE_MUESTRAN = 40;

export class AgenteService {
  private readonly maxVueltas: number;
  private readonly tiempoTotalMs: number;
  private readonly maxTokens: number;
  private readonly maxLlamadasPorVuelta: number;
  private readonly maxIntentos: number;
  private readonly temperatura: number;
  private readonly ahora: () => Date;
  private readonly nuevoId: () => string;
  private readonly presupuesto: PresupuestoDeTokens | null;

  constructor(
    private readonly llm: LlmClient | null,
    private readonly repo: AgenteRepository,
    private readonly lecturas: LecturasDelAgente,
    private readonly catalogo: Herramienta[] = HERRAMIENTAS,
    opciones: OpcionesDelAgente = {},
  ) {
    // Buscar al alumno + una herramienta por tema pedido (cuotas, notas y observaciones = 3) + la respuesta: con 4 vueltas un modelo que
    // pide las herramientas de a una se quedaba sin lugar para contestar.
    this.maxVueltas = opciones.maxVueltas ?? 6;
    this.tiempoTotalMs = opciones.tiempoTotalMs ?? 25_000;
    // Las respuestas son de 1 a 3 oraciones. Los modelos que razonan antes de contestar (gpt-oss) tienen un piso propio.
    this.maxTokens = opciones.maxTokens ?? 300;
    this.maxLlamadasPorVuelta = opciones.maxLlamadasPorVuelta ?? 4;
    this.maxIntentos = opciones.maxIntentos ?? 3;
    this.temperatura = opciones.temperatura ?? 0.1;
    this.ahora = opciones.ahora ?? (() => new Date());
    this.nuevoId = opciones.nuevoId ?? randomUUID;
    this.presupuesto = opciones.presupuesto ?? null;
  }

  async conversar(quien: QuienPregunta, entrada: { conversacionId?: string; mensaje: string }): Promise<RespuestaDelAgente> {
    const conversacion = entrada.conversacionId ? await this.conversacionPropia(entrada.conversacionId, quien) : await this.nuevaConversacion(quien);
    const ctx: ContextoDelAgente = { ...quien, alumnos: await this.clavesDe(quien, conversacion) };

    // Límite del sistema (solo la web: WhatsApp tiene el suyo): se avisa con amabilidad, sin gastar un pedido a los modelos.
    if (this.llm && quien.canal !== "whatsapp" && this.presupuesto && !this.presupuesto.haceLugar()) {
      await this.auditar(ctx, conversacion, { herramienta: "limite_del_sistema", argumentos: { tokensUsados: this.presupuesto.usados() }, resultado: "denegado", detalle: null, duracionMs: 0 });
      return { conversacionId: conversacion.id, respuesta: TEXTO_MUCHAS_CONSULTAS, acciones: [] };
    }

    // El historial se lee antes de guardar la pregunta nueva: va aparte, al final.
    const historial = recortarHistorial(await this.repo.ultimosMensajes(conversacion.id, MENSAJES_DE_HISTORIAL));
    await this.guardar(conversacion.id, "usuario", entrada.mensaje, null);

    const gasto: GastoDeLaPregunta = { tokens: 0, llamadas: 0 };
    const { texto, modelo, acciones } = this.llm ? await this.responder(ctx, conversacion, historial, entrada.mensaje, gasto) : { texto: TEXTO_NO_DISPONIBLE, modelo: null, acciones: [] };
    // Lo que costó de verdad la pregunta (todas las llamadas, también las de respuestas descartadas): sirve para calibrar el presupuesto.
    if (gasto.llamadas > 0) await this.auditar(ctx, conversacion, { herramienta: "uso_de_tokens", argumentos: { tokens: gasto.tokens, llamadas: gasto.llamadas }, resultado: "ok", detalle: null, duracionMs: 0 });
    await this.guardar(conversacion.id, "asistente", texto, modelo);
    return { conversacionId: conversacion.id, respuesta: texto, acciones };
  }

  // Lo que se muestra al abrir el panel: la última conversación de esta cuenta (en este rol), con sus últimos mensajes.
  async ultimaConversacion(quien: QuienPregunta): Promise<ConversacionAbierta | null> {
    if (!quien.usuarioId) return null;
    const c = await this.repo.ultimaDe(quien.usuarioId, quien.rol, quien.canal);
    return c ? await this.abierta(c) : null;
  }

  // "Nueva conversación": una vacía. Si la última ya está vacía se reutiliza (apretarlo dos veces no acumula conversaciones).
  async iniciarConversacion(quien: QuienPregunta): Promise<ConversacionAbierta> {
    const ultima = quien.usuarioId ? await this.ultimaConversacion(quien) : null;
    if (ultima && ultima.mensajes.length === 0) return ultima;
    return this.abierta(await this.nuevaConversacion(quien));
  }

  private async abierta(c: ConversacionAgente): Promise<ConversacionAbierta> {
    const mensajes = await this.repo.ultimosMensajes(c.id, MENSAJES_QUE_SE_MUESTRAN);
    return { conversacionId: c.id, ultimoMensajeEn: c.ultimoMensajeEn, mensajes: mensajes.map((m) => ({ autor: m.autor, texto: m.texto })) };
  }

  private async responder(ctx: ContextoDelAgente, conversacion: ConversacionAgente, historial: MensajeAgente[], pregunta: string, gasto: GastoDeLaPregunta): Promise<{ texto: string; modelo: string | null; acciones: AccionDelAgente[] }> {
    const signal = AbortSignal.timeout(this.tiempoTotalMs);
    const contexto = contextoDelPedido(ctx, this.ahora());
    const base: MensajeLlm[] = [
      { rol: "sistema", texto: promptDelSistema(ctx.rol, ctx.canal) },
      { rol: "sistema", texto: contexto },
      ...historial.map((m): MensajeLlm => (m.autor === "usuario" ? { rol: "usuario", texto: m.texto } : { rol: "asistente", texto: m.texto })),
      { rol: "usuario", texto: pregunta },
    ];
    // Eslabones cuya respuesta se descartó en esta pregunta: la cadena pasa al siguiente.
    const saltear = new Set<string>();
    let modelo: string | null = null;
    try {
      for (let intento = 0; intento < this.maxIntentos; intento++) {
        const r = await this.intentar(ctx, conversacion, [...base], pregunta, saltear, signal, gasto);
        modelo = r.modelo ?? modelo;
        if (r.texto === null) return { texto: TEXTO_NO_PUDE, modelo, acciones: [] };
        const eslabon = r.eslabon ?? this.llm!.nombre;
        const tokens = r.uso?.salida;
        // Primero el texto en sí (descontrolado, en inglés, repetido, cortado por el tope o demasiado largo) y después los datos.
        const calidad = r.fin === "largo" && r.texto.length > MAX_LARGO_CORTADO ? "cortada por el tope de tokens" : problemaDeCalidad(r.texto, ctx.canal, [pregunta, contexto, ...r.respaldo]);
        // Lo que no salió de una herramienta en esta pregunta, ni de la pregunta, ni del contexto del pedido, es inventado.
        // El historial no cuenta: un dato de una respuesta anterior pudo haber cambiado (y pudo haber sido inventado).
        const v = calidad ? null : verificarRespuesta(r.texto, r.respaldo, [pregunta, contexto]);
        if (!calidad && v!.ok) {
          // Solo los nombres que una herramienta devolvió en esta pregunta: nunca otra palabra.
          const oficiales = [...nombresDeHerramientas(r.respaldo), ...ctx.alumnos.map((a) => a.nombreDePila)];
          return { texto: corregirNombresEscritos(corregirNombres(r.texto, nombresDeHerramientas(r.respaldo)), pregunta, oficiales), modelo, acciones: r.acciones.slice(-1) };
        }
        const motivo = calidad ?? `${v!.sinRespaldo.length} dato(s) sin respaldo`;
        await this.auditar(ctx, conversacion, {
          herramienta: calidad ? HERRAMIENTA_CALIDAD : HERRAMIENTA_VERIFICADOR,
          argumentos: calidad
            ? { modelo: eslabon, motivo: calidad, caracteres: r.texto.length, ...(tokens !== undefined ? { tokensDeSalida: tokens } : {}) }
            : { modelo: eslabon, datos: [...new Set(v!.sinRespaldo.map((d) => d.tipo))], ...(tokens !== undefined ? { tokensDeSalida: tokens } : {}) },
          resultado: "descartado",
          detalle: motivo,
          duracionMs: 0,
        });
        // En el registro local también va cuál fue el dato sin respaldo (un monto, una cantidad, una fecha: nunca un dato personal).
        console.warn(`[agente] respuesta descartada de ${eslabon}: ${motivo}${v && !v.ok ? ` [${v.sinRespaldo.map((d) => `${d.tipo} ${d.valor}`).join(", ")}]` : ""}`);
        if (saltear.has(eslabon)) break; // un cliente que no informa su eslabón: no hay a quién más preguntarle
        saltear.add(eslabon);
      }
      return { texto: TEXTO_NO_PUDE, modelo, acciones: [] };
    } catch (error) {
      // Se acabó el tiempo de todo el pedido: lo que se haya hecho no alcanzó.
      if (signal.aborted) return { texto: TEXTO_NO_PUDE, modelo, acciones: [] };
      if (error instanceof LlmNoDisponibleError) {
        console.warn(`[agente] sin respuesta del modelo (${error.motivo}): ${error.message}`);
        await this.auditar(ctx, conversacion, { herramienta: HERRAMIENTA_CADENA, argumentos: { motivo: error.motivo, descartadas: saltear.size }, resultado: "error", detalle: error.message.slice(0, 200), duracionMs: 0 });
        // Si ya se descartó alguna respuesta, el asistente sí está: no pudo responder sin inventar.
        if (saltear.size > 0) return { texto: TEXTO_NO_PUDE, modelo, acciones: [] };
        // Todos rechazaron el pedido (no fue una caída ni un límite): lo más probable es que pidió algo que no se puede darle.
        if (error.motivo === "pedido") return { texto: TEXTO_NO_PUDE, modelo: null, acciones: [] };
        return { texto: TEXTO_NO_DISPONIBLE, modelo: null, acciones: [] };
      }
      throw error;
    }
  }

  // Un intento de respuesta con el mismo modelo: vueltas modelo → herramientas → modelo. Devuelve el texto final (null si no
  // llegó a uno) y lo que devolvieron las herramientas, para el verificador.
  private async intentar(ctx: ContextoDelAgente, conversacion: ConversacionAgente, mensajes: MensajeLlm[], pregunta: string, saltear: ReadonlySet<string>, signal: AbortSignal, gasto: GastoDeLaPregunta) {
    const respaldo: string[] = [];
    const acciones: AccionDelAgente[] = [];
    let obligoHerramienta = false;
    let modelo: string | null = null;
    let eslabon: string | undefined;
    for (let vuelta = 0; vuelta < this.maxVueltas; vuelta++) {
      const disponibles = herramientasDisponibles(this.catalogo, ctx).map((h) => definicionParaElModelo(h, ctx));
      const r = await this.llm!.chat(mensajes, disponibles, { maxTokens: this.maxTokens, signal, temperatura: this.temperatura, saltear, herramientaObligatoria: obligoHerramienta });
      const tokens = r.uso ? r.uso.entrada + r.uso.salida : TOKENS_SIN_MEDIR;
      gasto.tokens += tokens;
      gasto.llamadas += 1;
      if (ctx.canal !== "whatsapp") this.presupuesto?.registrar(tokens);
      modelo = r.modelo ?? modelo;
      eslabon = r.eslabon ?? eslabon;
      if (r.llamadas.length === 0) {
        // Contestó una pregunta sobre un alumno sin consultar nada: una sola vez se le exige usar una herramienta.
        // Si ya se negó ("No puedo darte esa información": otra persona, un dato que no se da) no se lo fuerza a consultar: obligado a
        // llamar a una herramienta, el modelo pide una que no existe (el proveedor responde 400) o mira a un alumno que no es el
        // de la pregunta.
        // Excepción: un responsable que pregunta por cuotas, faltas, notas… y recibe "No puedo darte esa información" sin que se haya
        // consultado nada (típico de un seguimiento como "¿por qué faltó?", sin nombre) sí se fuerza a consultar, una sola vez.
        const propios = ctx.alumnos.map((a) => a.nombreDePila);
        const seguimientoSinConsultar = ctx.rol === "padre" && propios.length > 0 && pareceSobreAlumno(pregunta, []) && !nombraAOtraPersona(pregunta, propios);
        // El personal (profesor, administración, secretaría) no tiene a sus alumnos en el contexto: un "No puedo darte esa información"
        // sin haber buscado nada es casi siempre un modelo que se rindió antes de buscar al alumno nombrado. Se fuerza una consulta, una vez,
        // salvo que pida un dato personal (que de verdad no se da).
        const personalQueSeRindio = ctx.rol !== "padre" && (r.texto ?? "").includes(TEXTO_NO_PUEDO) && !PIDE_DATOS_PERSONALES.test(pregunta);
        const seNego = (r.texto ?? "").includes(INICIO_DATOS_PERSONALES) || ((r.texto ?? "").includes(TEXTO_NO_PUEDO) && !seguimientoSinConsultar && !personalQueSeRindio);
        const sinConsultar = respaldo.length === 0 && !obligoHerramienta && !seNego && disponibles.length > 0;
        // Para el personal «¿cómo está Tomás?» no es un saludo: nombra a un alumno y se busca, conteste lo que conteste el modelo.
        const preguntaPorUnNombre = ctx.rol !== "padre" && PREGUNTA_COMO_ESTA.test(pregunta) && !PIDE_DATOS_PERSONALES.test(pregunta);
        if (sinConsultar && (personalQueSeRindio || preguntaPorUnNombre || pareceSobreAlumno(pregunta, ctx.alumnos.map((a) => a.nombreDePila)))) {
          obligoHerramienta = true;
          continue;
        }
        return { texto: r.texto?.trim() || null, modelo, eslabon, respaldo, acciones, fin: r.fin, uso: r.uso };
      }
      obligoHerramienta = false;

      const llamadas = r.llamadas.slice(0, this.maxLlamadasPorVuelta);
      mensajes.push({ rol: "asistente", texto: r.texto, llamadas });
      for (const l of llamadas) {
        const inicio = Date.now();
        const res = await ejecutarHerramienta(this.catalogo, ctx, l.nombre, l.argumentos, this.lecturas);
        await this.auditar(ctx, conversacion, {
          herramienta: l.nombre.slice(0, 60),
          argumentos: res.argumentos,
          resultado: res.resultado,
          detalle: res.resultado === "ok" ? null : res.detalle,
          duracionMs: Date.now() - inicio,
        });
        if (res.resultado === "ok") {
          if (res.alumnos) {
            ctx.alumnos = res.alumnos;
            // Solo el instituto guarda claves en la conversación (las de un responsable salen de sus alumnos).
            if (ctx.rol !== "padre") await this.repo.guardarClaves(conversacion.id, ctx.alumnos);
          }
        }
        if (res.resultado === "ok" && res.acciones) acciones.push(...res.acciones);
        respaldo.push(res.contenido);
        mensajes.push({ rol: "herramienta", llamadaId: l.id, contenido: res.contenido, ...(res.resultado === "ok" && res.publicos ? { publicos: res.publicos } : {}) });
      }
    }
    return { texto: null, modelo, eslabon, respaldo, acciones, fin: undefined, uso: undefined };
  }

  private auditar(ctx: ContextoDelAgente, conversacion: ConversacionAgente, u: Pick<UsoHerramientaAgente, "herramienta" | "argumentos" | "resultado" | "detalle" | "duracionMs">) {
    return this.repo.registrarUso({ id: this.nuevoId(), conversacionId: conversacion.id, usuarioId: ctx.usuarioId, telefono: null, rol: ctx.rol, canal: ctx.canal, ...u, creadoEn: this.ahora() });
  }

  // Una conversación ajena (otra cuenta, otro rol u otro canal) es como si no existiera: no se confirma que exista.
  private async conversacionPropia(id: string, quien: QuienPregunta): Promise<ConversacionAgente> {
    const c = await this.repo.findById(id);
    if (!c || c.canal !== quien.canal || c.usuarioId !== quien.usuarioId || c.rol !== quien.rol) throw new EntityNotFoundError("Conversación", id);
    return c;
  }

  private async nuevaConversacion(quien: QuienPregunta): Promise<ConversacionAgente> {
    const ahora = this.ahora();
    return this.repo.create({ id: this.nuevoId(), canal: quien.canal, usuarioId: quien.usuarioId, telefono: null, rol: quien.rol, claves: [], creadaEn: ahora, ultimoMensajeEn: ahora });
  }

  private async clavesDe(quien: QuienPregunta, conversacion: ConversacionAgente) {
    if (quien.rol !== "padre") return conversacion.claves;
    if (!quien.padreId) return [];
    const propios = await this.lecturas.alumnosDelResponsable(quien.padreId);
    const ordenados = [...propios].sort((a, b) => a.nombre.localeCompare(b.nombre) || a.id.localeCompare(b.id));
    return asignarClaves([], ordenados);
  }

  private guardar(conversacionId: string, autor: MensajeAgente["autor"], texto: string, modelo: string | null) {
    return this.repo.agregarMensaje({ id: this.nuevoId(), conversacionId, autor, texto, modelo, creadoEn: this.ahora() });
  }
}
