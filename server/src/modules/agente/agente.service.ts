import { randomUUID } from "node:crypto";
import { EntityNotFoundError } from "../../core/errors";
import { asignarClaves, type ContextoDelAgente } from "./agente.contexto";
import type { ConversacionAgente, MensajeAgente, UsoHerramientaAgente } from "./agente.entity";
import { definicionParaElModelo, ejecutarHerramienta, herramientasDisponibles, type Herramienta, type LecturasDelAgente } from "./agente.herramientas";
import { HERRAMIENTAS } from "./agente.herramientas.catalogo";
import { MENSAJES_DE_HISTORIAL, recortarHistorial } from "./agente.historial";
import { LlmNoDisponibleError, type LlmClient, type MensajeLlm } from "./agente.llm";
import { contextoDelPedido, promptDelSistema } from "./agente.prompt";
import type { AgenteRepository } from "./agente.repository";
import { pareceSobreAlumno, verificarRespuesta } from "./agente.verificador";

export const TEXTO_NO_DISPONIBLE = "El asistente no está disponible en este momento.";
export const TEXTO_NO_PUDE = "No pude resolverlo, probá de otra forma.";
export const HERRAMIENTA_VERIFICADOR = "verificador_de_respuesta";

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
}

// Quién pregunta, ya resuelto por el controller desde la sesión. Sin las claves: esas las arma el service.
export type QuienPregunta = Omit<ContextoDelAgente, "alumnos">;

export interface RespuestaDelAgente {
  conversacionId: string;
  respuesta: string;
  // La Fase 3 suma `{ type: "navigate", path }` con `navegar_a`.
  acciones: { type: "navigate"; path: string }[];
}

export class AgenteService {
  private readonly maxVueltas: number;
  private readonly tiempoTotalMs: number;
  private readonly maxTokens: number;
  private readonly maxLlamadasPorVuelta: number;
  private readonly maxIntentos: number;
  private readonly temperatura: number;
  private readonly ahora: () => Date;
  private readonly nuevoId: () => string;

  constructor(
    private readonly llm: LlmClient | null,
    private readonly repo: AgenteRepository,
    private readonly lecturas: LecturasDelAgente,
    private readonly catalogo: Herramienta[] = HERRAMIENTAS,
    opciones: OpcionesDelAgente = {},
  ) {
    this.maxVueltas = opciones.maxVueltas ?? 4;
    this.tiempoTotalMs = opciones.tiempoTotalMs ?? 25_000;
    this.maxTokens = opciones.maxTokens ?? 400;
    this.maxLlamadasPorVuelta = opciones.maxLlamadasPorVuelta ?? 4;
    this.maxIntentos = opciones.maxIntentos ?? 3;
    this.temperatura = opciones.temperatura ?? 0.1;
    this.ahora = opciones.ahora ?? (() => new Date());
    this.nuevoId = opciones.nuevoId ?? randomUUID;
  }

  async conversar(quien: QuienPregunta, entrada: { conversacionId?: string; mensaje: string }): Promise<RespuestaDelAgente> {
    const conversacion = entrada.conversacionId ? await this.conversacionPropia(entrada.conversacionId, quien) : await this.nuevaConversacion(quien);
    const ctx: ContextoDelAgente = { ...quien, alumnos: await this.clavesDe(quien, conversacion) };

    // El historial se lee antes de guardar la pregunta nueva: va aparte, al final.
    const historial = recortarHistorial(await this.repo.ultimosMensajes(conversacion.id, MENSAJES_DE_HISTORIAL));
    await this.guardar(conversacion.id, "usuario", entrada.mensaje, null);

    const { texto, modelo } = this.llm ? await this.responder(ctx, conversacion, historial, entrada.mensaje) : { texto: TEXTO_NO_DISPONIBLE, modelo: null };
    await this.guardar(conversacion.id, "asistente", texto, modelo);
    return { conversacionId: conversacion.id, respuesta: texto, acciones: [] };
  }

  private async responder(ctx: ContextoDelAgente, conversacion: ConversacionAgente, historial: MensajeAgente[], pregunta: string): Promise<{ texto: string; modelo: string | null }> {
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
        const r = await this.intentar(ctx, conversacion, [...base], pregunta, saltear, signal);
        modelo = r.modelo ?? modelo;
        if (r.texto === null) return { texto: TEXTO_NO_PUDE, modelo };
        // Lo que no salió de una herramienta en esta pregunta, ni de la pregunta, ni del contexto del pedido, es inventado.
        // El historial no cuenta: un dato de una respuesta anterior pudo haber cambiado (y pudo haber sido inventado).
        const v = verificarRespuesta(r.texto, r.respaldo, [pregunta, contexto]);
        if (v.ok) return { texto: r.texto, modelo };
        const eslabon = r.eslabon ?? this.llm!.nombre;
        await this.auditar(ctx, conversacion, {
          herramienta: HERRAMIENTA_VERIFICADOR,
          argumentos: { modelo: eslabon, datos: [...new Set(v.sinRespaldo.map((d) => d.tipo))] },
          resultado: "descartado",
          detalle: `${v.sinRespaldo.length} dato(s) sin respaldo`,
          duracionMs: 0,
        });
        console.warn(`[agente] respuesta descartada de ${eslabon}: ${v.sinRespaldo.map((d) => d.tipo).join(", ")} sin respaldo`);
        if (saltear.has(eslabon)) break; // un cliente que no informa su eslabón: no hay a quién más preguntarle
        saltear.add(eslabon);
      }
      return { texto: TEXTO_NO_PUDE, modelo };
    } catch (error) {
      // Se acabó el tiempo de todo el pedido: lo que se haya hecho no alcanzó.
      if (signal.aborted) return { texto: TEXTO_NO_PUDE, modelo };
      if (error instanceof LlmNoDisponibleError) {
        console.warn(`[agente] sin respuesta del modelo (${error.motivo}): ${error.message}`);
        // Si ya se descartó alguna respuesta, el asistente sí está: no pudo responder sin inventar.
        return { texto: saltear.size > 0 ? TEXTO_NO_PUDE : TEXTO_NO_DISPONIBLE, modelo: saltear.size > 0 ? modelo : null };
      }
      throw error;
    }
  }

  // Un intento de respuesta con el mismo modelo: vueltas modelo → herramientas → modelo. Devuelve el texto final (null si no
  // llegó a uno) y lo que devolvieron las herramientas, para el verificador.
  private async intentar(ctx: ContextoDelAgente, conversacion: ConversacionAgente, mensajes: MensajeLlm[], pregunta: string, saltear: ReadonlySet<string>, signal: AbortSignal) {
    const respaldo: string[] = [];
    let obligoHerramienta = false;
    let modelo: string | null = null;
    let eslabon: string | undefined;
    for (let vuelta = 0; vuelta < this.maxVueltas; vuelta++) {
      const disponibles = herramientasDisponibles(this.catalogo, ctx).map((h) => definicionParaElModelo(h, ctx));
      const r = await this.llm!.chat(mensajes, disponibles, { maxTokens: this.maxTokens, signal, temperatura: this.temperatura, saltear, herramientaObligatoria: obligoHerramienta });
      modelo = r.modelo ?? modelo;
      eslabon = r.eslabon ?? eslabon;
      if (r.llamadas.length === 0) {
        // Contestó una pregunta sobre un alumno sin consultar nada: una sola vez se le exige usar una herramienta.
        const sinConsultar = respaldo.length === 0 && !obligoHerramienta && disponibles.length > 0;
        if (sinConsultar && pareceSobreAlumno(pregunta, ctx.alumnos.map((a) => a.nombreDePila))) {
          obligoHerramienta = true;
          continue;
        }
        return { texto: r.texto?.trim() || null, modelo, eslabon, respaldo };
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
        respaldo.push(res.contenido);
        mensajes.push({ rol: "herramienta", llamadaId: l.id, contenido: res.contenido, ...(res.resultado === "ok" && res.publicos ? { publicos: res.publicos } : {}) });
      }
    }
    return { texto: null, modelo, eslabon, respaldo };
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
