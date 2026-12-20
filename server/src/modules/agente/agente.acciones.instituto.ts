import { DemasiadosPedidosError } from "../../core/errors";
import { fechaHoraEnArgentina } from "../../core/fechas";
import {
  TIPO_COBRO,
  TIPO_INSCRIPCION,
  TIPO_MENSAJE_FAMILIA,
  TIPO_OBSERVACION_INSTITUTO,
  type ServiciosDeAccionesDelInstituto,
} from "../acciones/accion.instituto";
import {
  ETIQUETA_DE_MEDIO,
  MAX_ALUMNOS_POR_COBRO,
  MAX_CUOTAS_POR_COBRO,
  esClaveDeCuenta,
  huellaDeCuota,
  resolverMedio,
  resolverVinculo,
} from "../acciones/accion.instituto.reglas";
import type { AccionService } from "../acciones/accion.service";
import { alumnosConDescuento } from "../alumnos/alumno.hermanos";
import type { AlumnoService } from "../alumnos/alumno.service";
import type { CuotaService } from "../cuotas/cuota.service";
import { calendarioDelCiclo, esMesLectivo } from "../ciclos/ciclo.calendario";
import type { CicloService } from "../ciclos/ciclo.service";
import type { ConfiguracionService } from "../configuraciones/configuracion.service";
import type { CursoService } from "../cursos/curso.service";
import type { ProfesorService } from "../profesores/profesor.service";
import type { UsuarioService } from "../usuarios/usuario.service";
import {
  coincidirAlumnos,
  nombreCompleto,
  porApellido,
  resolverCategoria,
  resolverCurso,
  type PersonaDeLista,
} from "./agente.acciones.profesor.reglas";
import {
  leerMeses,
  nombreDeMes,
  preguntaDeAlumnos,
  resumenDeCobro,
  resumenDeInscripcion,
  resumenDeMensajeAFamilia,
  resumenDeObservacionDelInstituto,
  separarCobro,
  type EstadoDeCuentaDelResponsable,
  type FilaDeResumenDeCobro,
} from "./agente.acciones.instituto.reglas";
import { buscarCursoPorNombre, desempatarConLoEscrito, normalizar, saleDeLaPregunta } from "./agente.formato";

// Las propuestas de secretaría y administración (tanda A3). El modelo solo trae lo que dijo la persona (textos); acá el servidor resuelve
// alumnos, cuotas, fichas y cursos entre lo que el sistema tiene, arma el resumen (con los montos del sistema, nunca del modelo) y guarda la
// propuesta con ids. Si algo es ambiguo o no existe no se propone nada: vuelve la pregunta.
export type TipoDelInstituto = "cobro" | "mensaje_familia" | "observacion" | "inscripcion";
export interface QuienProponeDelInstituto {
  usuarioId: string;
  rol: "admin" | "secretario";
  canal: "web" | "telegram";
  conversacionId: string | null;
  // Los alumnos que ya buscó en esta conversación (clave corta → id): «a1» vale como nombre.
  claves?: { clave: string; id: string }[];
  // Lo que la persona escribió en esta conversación (el mensaje actual primero): desempata nombres ambiguos y respalda los nombres dichos.
  escrito?: string[];
}
export type Propuesto = { ok: true; propuesta: { id: string; tipo: string; resumen: string; venceEn: Date } } | { ok: false; texto: string };
type Pedido = Record<string, string>;
const falla = (texto: string): Propuesto => ({ ok: false, texto });

export interface ServiciosDelProponedorDelInstituto extends ServiciosDeAccionesDelInstituto {
  accionService: Pick<AccionService, "proponer">;
  cursoService: Pick<CursoService, "buscarConHorarios" | "listarCursos" | "listarPorCiclo">;
  cicloService: Pick<CicloService, "buscarActivo" | "listarCiclos">;
  alumnoService: Pick<AlumnoService, "buscarPorId" | "listarPorPadre" | "inscribirAlumno" | "listarAlumnos">;
  cuotaService: Pick<CuotaService, "listarTodas" | "registrarPago" | "listarPorAlumno">;
  configuracionService: Pick<ConfiguracionService, "obtener">;
  usuarioService: Pick<UsuarioService, "listarUsuarios" | "listarSinCuenta">;
  profesorService: Pick<ProfesorService, "listarProfesores">;
}

interface AlumnoDeLista extends PersonaDeLista {
  padreId?: string;
  curso: string | null;
}

export class ProponedorDelInstituto {
  constructor(
    private readonly s: ServiciosDelProponedorDelInstituto,
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  async proponer(quien: QuienProponeDelInstituto, tipo: TipoDelInstituto, pedido: Pedido): Promise<Propuesto> {
    try {
      switch (tipo) {
        case "cobro": return await this.cobro(quien, pedido);
        case "mensaje_familia": return await this.mensajeAFamilia(quien, pedido);
        case "observacion": return await this.observacion(quien, pedido);
        case "inscripcion": return await this.inscripcion(quien, pedido);
      }
    } catch (error) {
      // Un tope (por día en Telegram o por hora): el texto ya está pensado para la persona.
      if (error instanceof DemasiadosPedidosError) return falla(error.message);
      throw error;
    }
  }

  // --- Lo que se resuelve contra los datos del instituto ---

  // Todos los alumnos activos (con su curso, para distinguir a los que se llaman igual).
  private async alumnos(): Promise<AlumnoDeLista[]> {
    const cursos = new Map((await this.s.cursoService.listarCursos()).map((c) => [c.id, c.nombre]));
    return (await this.s.alumnoService.listarAlumnos())
      .filter((a) => a.estado === "activo")
      .map((a) => ({ id: a.id, nombre: a.nombre, apellido: a.apellido, ...(a.padreId ? { padreId: a.padreId } : {}), curso: (a.cursoId && cursos.get(a.cursoId)) || null }));
  }

  // Entre varias personas con el mismo parecido, la única cuyo nombre completo escribió la persona (si no, se sigue preguntando).
  private desempatar<T extends PersonaDeLista>(coinciden: T[], quien: QuienProponeDelInstituto): T[] {
    const dicho = desempatarConLoEscrito(coinciden, (x) => [`${x.nombre} ${x.apellido}`, `${x.apellido} ${x.nombre}`], quien.escrito ?? []);
    return dicho ? [dicho] : coinciden;
  }

  // Un alumno por nombre, o por la clave («a1») que le dio buscar_alumno en esta conversación.
  private elegirAlumno(texto: string, todos: AlumnoDeLista[], quien: QuienProponeDelInstituto): AlumnoDeLista | string {
    const t = normalizar(texto);
    const clave = /^a\d+$/.test(t) ? quien.claves?.find((c) => c.clave === t) : undefined;
    if (clave) return todos.find((a) => a.id === clave.id) ?? "No encontré un alumno con ese nombre.";
    const crudos = coincidirAlumnos(texto, todos);
    const coinciden = crudos && this.desempatar(crudos, quien);
    if (coinciden === null) return "¿De qué alumno?";
    if (coinciden.length === 0) return "No encontré un alumno con ese nombre.";
    if (coinciden.length > 1) return preguntaDeAlumnos([...coinciden].sort((a, b) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`)));
    return coinciden[0]!;
  }

  private async guardar(quien: QuienProponeDelInstituto, tipo: string, datos: Record<string, unknown>, resumen: string): Promise<Propuesto> {
    const p = await this.s.accionService.proponer({ tipo, usuarioId: quien.usuarioId, rol: quien.rol, canal: quien.canal, conversacionId: quien.conversacionId, datos, resumen });
    return { ok: true, propuesta: { id: p.id, tipo: p.tipo, resumen: p.resumen, venceEn: p.venceEn } };
  }

  // --- Los cuatro tipos ---

  private async cobro(quien: QuienProponeDelInstituto, p: Pedido): Promise<Propuesto> {
    const entradas = separarCobro(p.cobro ?? "");
    if (entradas.length === 0) return falla("¿A quién le cobro y qué meses?");
    if (entradas.length > MAX_ALUMNOS_POR_COBRO) return falla(`Puedo cobrar hasta ${MAX_ALUMNOS_POR_COBRO} alumnos por vez.`);
    const medio = resolverMedio(p.medio ?? "");
    if (medio === null) return falla("¿Cómo pagó: efectivo, transferencia, Mercado Pago u otro?");
    const todos = await this.alumnos();
    // Un alumno nombrado dos veces se junta en una sola fila.
    const porAlumno = new Map<string, { nombre: string; cuotas: Map<string, { id: string; mes: number; anio: number; monto: number; huella: string }> }>();
    for (const e of entradas) {
      const a = this.elegirAlumno(e.alumno, todos, quien);
      if (typeof a === "string") return falla(a);
      const nombre = nombreCompleto(a);
      const todasLasCuotas = await this.s.cuotaService.listarPorAlumno(a.id, { rol: quien.rol });
      const impagas = todasLasCuotas.filter((c) => c.estado !== "pagada").sort((x, y) => x.anio - y.anio || x.mes - y.mes);
      const pedidos = leerMeses(e.meses);
      if (pedidos.noEntendi.length > 0) return falla(`No entendí el mes «${pedidos.noEntendi[0]}» de ${a.nombre}: decime los meses por nombre.`);
      let elegidas: typeof impagas = [];
      if (pedidos.todas) {
        elegidas = impagas.filter((c) => c.estado === "vencida");
        if (elegidas.length === 0) return falla(`${a.nombre} no tiene cuotas vencidas.`);
      } else if (pedidos.meses.length === 0) {
        if (impagas.length === 0) return falla(`${a.nombre} no tiene cuotas impagas.`);
        return falla(`${nombre} tiene sin pagar: ${impagas.map((c) => nombreDeMes(c.mes)).join(", ")}. ¿Cuáles cobro?`);
      } else {
        for (const mes of pedidos.meses) {
          const delMes = impagas.filter((c) => c.mes === mes);
          if (delMes.length > 0) {
            elegidas.push(delMes.at(-1)!);
            continue;
          }
          return falla(todasLasCuotas.some((c) => c.mes === mes && c.estado === "pagada") ? `La cuota de ${nombreDeMes(mes)} de ${a.nombre} ya está pagada.` : `${a.nombre} no tiene una cuota de ${nombreDeMes(mes)}.`);
        }
      }
      const fila = porAlumno.get(a.id) ?? { nombre, cuotas: new Map() };
      // El monto es el de la cuota en el sistema: el modelo no manda ninguno.
      for (const c of elegidas) fila.cuotas.set(c.id, { id: c.id, mes: c.mes, anio: c.anio, monto: c.montoFinal, huella: huellaDeCuota(c) });
      porAlumno.set(a.id, fila);
    }
    const filas = [...porAlumno.values()];
    const cuotas = filas.flatMap((f) => [...f.cuotas.values()]);
    if (cuotas.length > MAX_CUOTAS_POR_COBRO) return falla(`Puedo cobrar hasta ${MAX_CUOTAS_POR_COBRO} cuotas por vez.`);
    const filasDeResumen: FilaDeResumenDeCobro[] = filas.map((f) => ({ nombre: f.nombre, cuotas: [...f.cuotas.values()].sort((x, y) => x.anio - y.anio || x.mes - y.mes).map((c) => ({ mes: c.mes, monto: c.monto })) }));
    return this.guardar(quien, TIPO_COBRO, { cuotaIds: cuotas.map((c) => c.id), metodo: medio, antes: Object.fromEntries(cuotas.map((c) => [c.id, c.huella])) }, resumenDeCobro(ETIQUETA_DE_MEDIO[medio], filasDeResumen));
  }

  private async estadoDeCuenta(usuarioId: string | undefined): Promise<EstadoDeCuentaDelResponsable> {
    if (!usuarioId) return "sin-cuenta";
    const cuenta = (await this.s.usuarioService.listarUsuarios()).find((u) => u.id === usuarioId);
    return !cuenta ? "sin-cuenta" : cuenta.estado === "activo" ? "activa" : "inactiva";
  }

  private async mensajeAFamilia(quien: QuienProponeDelInstituto, p: Pedido): Promise<Propuesto> {
    const texto = (p.texto ?? "").trim();
    if (texto === "") return falla("¿Qué querés que diga el mensaje?");
    if (texto.length > 2000) return falla("El mensaje admite hasta 2000 letras.");
    const todos = await this.alumnos();
    const padres = await this.s.padreService.listarPadres();
    // Primero como alumno (su responsable); si no hay ninguno con ese nombre, como el nombre de un responsable.
    const t = normalizar(p.para ?? "");
    const clave = /^a\d+$/.test(t) ? quien.claves?.find((c) => c.clave === t) : undefined;
    const crudos = clave ? todos.filter((a) => a.id === clave.id) : coincidirAlumnos(p.para ?? "", todos);
    const delAlumno = crudos && this.desempatar(crudos, quien);
    if (delAlumno === null) return falla("¿A quién le escribo?");
    let padreId: string | undefined;
    if (delAlumno.length > 0) {
      const ids = new Set(delAlumno.map((a) => a.padreId));
      if (ids.size > 1) return falla(preguntaDeAlumnos([...delAlumno].sort((a, b) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`))));
      padreId = delAlumno[0]!.padreId;
      if (!padreId) return falla(`${delAlumno[0]!.nombre} no tiene un responsable cargado.`);
    } else {
      const fichas = this.desempatar(coincidirAlumnos(p.para ?? "", padres) ?? [], quien);
      if (fichas.length === 0) return falla("No encontré un alumno ni un responsable con ese nombre.");
      if (fichas.length > 1) return falla(`¿${fichas.slice(0, 4).map(nombreCompleto).join(" o ")}${fichas.length > 4 ? " u otro" : ""}?`);
      padreId = fichas[0]!.id;
    }
    const ficha = padres.find((x) => x.id === padreId);
    if (!ficha) return falla("No encontré a ese responsable.");
    const aCargo = todos.filter((a) => a.padreId === ficha.id).sort(porApellido).map(nombreCompleto);
    const cuenta = await this.estadoDeCuenta(ficha.usuarioId);
    return this.guardar(quien, TIPO_MENSAJE_FAMILIA, { padreId: ficha.id, texto }, resumenDeMensajeAFamilia(nombreCompleto(ficha), aCargo, texto, cuenta));
  }

  private async observacion(quien: QuienProponeDelInstituto, p: Pedido): Promise<Propuesto> {
    const texto = (p.texto ?? "").trim();
    if (texto === "") return falla("¿Qué querés que diga la observación?");
    if (texto.length > 1000) return falla("La observación admite hasta 1000 letras.");
    const a = this.elegirAlumno(p.alumno ?? "", await this.alumnos(), quien);
    if (typeof a === "string") return falla(a);
    // Solo las cuatro de siempre: las categorías propias son de un curso y las crea su profesor.
    const categoria = resolverCategoria(p.categoria ?? "", []);
    if (!categoria.ok) return falla(categoria.decir);
    return this.guardar(quien, TIPO_OBSERVACION_INSTITUTO, { alumnoId: a.id, categoria: categoria.valor.id, texto }, resumenDeObservacionDelInstituto(nombreCompleto(a), categoria.valor.etiqueta, texto));
  }

  private async inscripcion(quien: QuienProponeDelInstituto, p: Pedido): Promise<Propuesto> {
    // Orden de lo que se pregunta: responsable → curso → vínculo → nombre y apellido del alumno.
    // Solo con un responsable que ya existe: si es nuevo, se carga desde la pantalla de inscribir.
    // Antes de todo: un curso inactivo del ciclo activo no admite inscripciones, así que no tiene sentido pedir ni resolver el responsable.
    const cicloActivo = (await this.s.cicloService.listarCiclos()).find((c) => c.activo);
    if (cicloActivo && (p.curso ?? "").trim() !== "") {
      // Por nombre (exacto o que lo contiene, primero entre los activos): solo si el único que coincide está inactivo.
      const delCicloActivo = (await this.s.cursoService.listarPorCiclo(cicloActivo.id)).map((c) => ({ id: c.id, nombre: c.nombre, nivel: c.nivel.nombre, estado: c.estado }));
      const buscado = buscarCursoPorNombre(p.curso ?? "", delCicloActivo);
      if (buscado.ok && buscado.inactivo) return falla(`El curso ${buscado.curso.nombre} está inactivo: no se puede inscribir ahí.`);
    }
    const pedidoDeResponsable = (p.responsable ?? "").trim();
    if (pedidoDeResponsable === "") return falla("¿Quién es el responsable? Tiene que ser una ficha que ya exista.");
    const fichas = this.desempatar(coincidirAlumnos(pedidoDeResponsable, await this.s.padreService.listarPadres()) ?? [], quien);
    if (fichas.length === 0) return falla("No encontré esa ficha de responsable. Si es nuevo, inscribilo desde Alumnos → Inscribir alumno.");
    if (fichas.length > 1) return falla(`¿${fichas.slice(0, 4).map(nombreCompleto).join(" o ")}${fichas.length > 4 ? " u otro" : ""}?`);
    const padre = fichas[0]!;
    // Solo los cursos del ciclo activo.
    const ciclos = await this.s.cicloService.listarCiclos();
    const ciclo = ciclos.find((c) => c.activo);
    if (!ciclo) return falla("No hay un ciclo activo: no se puede inscribir.");
    if ((p.curso ?? "").trim() === "") return falla("¿En qué curso lo inscribo?");
    const delCiclo = (await this.s.cursoService.listarPorCiclo(ciclo.id)).map((c) => ({ id: c.id, nombre: c.nombre, nivel: c.nivel.nombre, estado: c.estado }));
    const cursos = delCiclo.filter((c) => c.estado === "activo");
    const curso = resolverCurso(p.curso ?? "", cursos, quien.escrito ?? []);
    if (!curso.ok) {
      // Un curso inactivo existe: no se puede elegir, pero no se dice que no lo encontré.
      const inactivo = buscarCursoPorNombre(p.curso ?? "", delCiclo.filter((c) => c.estado === "inactivo"));
      if (inactivo.ok) return falla(`El curso ${inactivo.curso.nombre} está inactivo: no se puede inscribir ahí.`);
      return falla(curso.decir);
    }
    const vinculo = resolverVinculo(p.vinculo ?? "");
    if (!vinculo.ok) return falla(vinculo.decir);
    let nombre = (p.nombre ?? "").trim();
    let apellido = (p.apellido ?? "").trim();
    // El nombre del alumno tiene que salir de lo que escribió la persona (en cualquiera de sus últimos mensajes): el modelo no lo inventa.
    // Si pasó solo una parte («Pruebaav») pero en algún mensaje está el nombre completo, se usa ese.
    const dicho = quien.escrito;
    if (nombre === "" || apellido === "" || (dicho !== undefined && !dicho.some((m) => saleDeLaPregunta(`${nombre} ${apellido}`, m)))) return falla("¿Cómo se llama el alumno (nombre y apellido)?");
    nombre = nombre.replace(/\s+/g, " ");
    apellido = apellido.replace(/\s+/g, " ");
    // El modelo a veces invierte nombre y apellido («Inscribí a Zoeav Pruebaav» → nombre «Pruebaav»). Manda el orden en que lo escribió
    // la persona: si solo aparece «apellido nombre» seguido en sus mensajes, se dan vuelta.
    if (dicho !== undefined && !escritoSeguido(`${nombre} ${apellido}`, dicho) && escritoSeguido(`${apellido} ${nombre}`, dicho)) [nombre, apellido] = [apellido, nombre];
    if (nombre.length > 60 || apellido.length > 60) return falla("El nombre y el apellido admiten hasta 60 letras.");
    // El mismo nombre a cargo del mismo responsable es el mismo alumno cargado dos veces (el caso de uso lo rechaza igual).
    const hermanos = (await this.s.alumnoService.listarPorPadre(padre.id)).filter((a) => a.estado === "activo");
    const clave = normalizar(`${nombre} ${apellido}`).replace(/\s+/g, " ");
    if (hermanos.some((h) => normalizar(`${h.nombre} ${h.apellido}`).replace(/\s+/g, " ") === clave)) return falla(`${nombreCompleto(padre)} ya tiene a su cargo un alumno activo llamado ${nombre} ${apellido}.`);
    const conDescuento = alumnosConDescuento([...hermanos, { id: "__nuevo__", estado: "activo", fechaInscripcion: this.ahora(), aplicaDescuentoHermanos: false }]).has("__nuevo__");
    const { anio, mes } = fechaHoraEnArgentina(this.ahora());
    const hayValor = (await this.s.configuracionService.obtener()).valorCuota !== null;
    const cuotaDelMes = hayValor && ciclo.anio === anio && esMesLectivo(mes, calendarioDelCiclo(ciclo, ciclo.pausas)) ? nombreDeMes(mes) : null;
    return this.guardar(
      quien,
      TIPO_INSCRIPCION,
      { nombre, apellido, cursoId: curso.valor.id, cursoNombre: curso.valor.nombre, padreId: padre.id, vinculo: vinculo.vinculo },
      resumenDeInscripcion({ alumno: `${nombre} ${apellido}`, curso: curso.valor.nombre, anio: ciclo.anio, responsable: nombreCompleto(padre), vinculo: vinculo.vinculo, conDescuento, cuotaDelMes }),
    );
  }

  // --- Crear cuenta asistida: no propone ni ejecuta nada, solo dice a qué ficha de «Sin cuenta» abrirle el formulario ---

  async abrirCrearCuenta(persona: string, claves: { clave: string; id: string }[] = []): Promise<{ ok: true; clave: string } | { ok: false; texto: string }> {
    const sinCuenta = await this.s.usuarioService.listarSinCuenta();
    const filas = sinCuenta.map((f) => ({ id: f.clave, nombre: f.nombre, apellido: "" }));
    const directas = coincidirAlumnos(persona, filas);
    if (directas === null) return { ok: false, texto: "¿A quién le creo la cuenta?" };
    const elegir = (clave: string) => (esClaveDeCuenta(clave) ? { ok: true as const, clave } : { ok: false as const, texto: "No pude abrir el formulario para esa persona." });
    if (directas.length === 1) return elegir(directas[0]!.id);
    if (directas.length > 1) return { ok: false, texto: `¿${directas.slice(0, 4).map((x) => x.nombre).join(" o ")}${directas.length > 4 ? " u otro" : ""}?` };
    // Alguien que ya tiene cuenta.
    const [padres, profesores] = await Promise.all([this.s.padreService.listarPadres(), this.s.profesorService.listarProfesores()]);
    const conCuenta = [...padres.filter((x) => x.usuarioId), ...profesores.filter((x) => x.usuarioId)].map((x) => ({ id: x.id, nombre: x.nombre, apellido: x.apellido ?? "" }));
    const yaTienen = coincidirAlumnos(persona, conCuenta) ?? [];
    if (yaTienen.length === 1) return { ok: false, texto: `${nombreCompleto(yaTienen[0]!)} ya tiene cuenta.` };
    // Un alumno: se abre el formulario de su responsable.
    const todos = await this.alumnos();
    const t = normalizar(persona);
    const clave = /^a\d+$/.test(t) ? claves.find((c) => c.clave === t) : undefined;
    const alumnos = clave ? todos.filter((a) => a.id === clave.id) : (coincidirAlumnos(persona, todos) ?? []);
    if (alumnos.length === 0) return { ok: false, texto: "No encontré a esa persona entre quienes todavía no tienen cuenta." };
    const padreIds = new Set(alumnos.map((a) => a.padreId));
    if (padreIds.size > 1) return { ok: false, texto: preguntaDeAlumnos(alumnos) };
    const padreId = alumnos[0]!.padreId;
    if (!padreId) return { ok: false, texto: `${alumnos[0]!.nombre} no tiene un responsable cargado.` };
    const fila = sinCuenta.find((f) => f.clave === `padre:${padreId}`);
    if (fila) return elegir(fila.clave);
    const ficha = padres.find((x) => x.id === padreId);
    return { ok: false, texto: ficha ? `${nombreCompleto(ficha)} ya tiene cuenta.` : "No encontré a esa persona entre quienes todavía no tienen cuenta." };
  }
}

// Si esas palabras aparecen juntas y en ese orden en alguno de los mensajes (sin mirar tildes ni mayúsculas).
export function escritoSeguido(texto: string, mensajes: string[]): boolean {
  const limpio = (s: string) => ` ${normalizar(s).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
  const buscado = limpio(texto);
  return buscado.trim() !== "" && mensajes.some((m) => limpio(m).includes(buscado));
}
