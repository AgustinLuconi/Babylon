import { DemasiadosPedidosError } from "../../core/errors";
import { hoyISOEnArgentina } from "../../core/fechas";
import { fechaDeAsistenciaSchema, fechaDeEvaluacionSchema, notaNumericaSchema } from "../../core/validacion";
import {
  TIPO_ASISTENCIA,
  TIPO_EVALUACION,
  TIPO_JUSTIFICAR,
  TIPO_NOTAS,
  TIPO_OBSERVACION,
  TIPO_PUBLICAR,
  TIPO_SIN_CLASES,
  type ServiciosDeAccionesDelProfesor,
} from "../acciones/accion.profesor";
import { armarRegistrosDeAsistencia, contarFamiliasConAviso, huellaDeAsistencia, periodoDeFecha, registrosDeJustificacion, type EstadoDeAsistencia } from "../acciones/accion.profesor.reglas";
import type { AccionService } from "../acciones/accion.service";
import { calendarioDelCiclo, motivoSinClases } from "../ciclos/ciclo.calendario";
import type { CicloService } from "../ciclos/ciclo.service";
import { motivoFueraDeHorario } from "../cursos/curso.diasDeClase";
import type { CursoService } from "../cursos/curso.service";
import {
  nombreCompleto,
  porApellido,
  resolverAlumno,
  resolverCategoria,
  resolverCurso,
  resumenDeAsistencia,
  resumenDeEvaluacion,
  resumenDeJustificacion,
  resumenDeNotas,
  resumenDeObservacion,
  resumenDePublicacionDeCierre,
  resumenDePublicacionDeEvaluacion,
  resumenDeSinClases,
  separarNombres,
  separarNotas,
  type PersonaDeLista,
} from "./agente.acciones.profesor.reglas";
import { elegirEvaluacion } from "./agente.herramientas.equipo";
import { formatearFecha, ultimoDiaConClases } from "./agente.formato";
import { textoSinNotasDeCierre } from "./agente.acciones.profesor.reglas";
import type { AsistenciaService } from "../asistencia/asistencia.service";

// Las propuestas del profesor (tanda A2). El modelo solo trae lo que dijo la persona (textos); acá el servidor lo resuelve contra los
// cursos y la nómina de ESA cuenta, comprueba lo que se puede comprobar con una lectura (día sin clases, fecha futura, evaluación ya
// publicada…), arma el resumen y guarda la propuesta con ids. Si algo es ambiguo o no existe no se propone nada: vuelve la pregunta.
export type TipoDeProfesor = "asistencia" | "justificar" | "evaluacion" | "notas" | "publicar" | "observacion" | "sin_clases";
export interface QuienPropone {
  usuarioId: string;
  profesorId: string;
  canal: "web" | "telegram";
  conversacionId: string | null;
}
export type Propuesto = { ok: true; propuesta: { id: string; tipo: string; resumen: string; venceEn: Date } } | { ok: false; texto: string };

export interface ServiciosDelProponedor extends Omit<ServiciosDeAccionesDelProfesor, "profesorService" | "asistenciaService"> {
  asistenciaService: ServiciosDeAccionesDelProfesor["asistenciaService"] & Pick<AsistenciaService, "ultimaFaltaSinJustificar">;
  accionService: Pick<AccionService, "proponer">;
  cursoService: Pick<CursoService, "listarPorProfesor" | "buscarConHorarios">;
  cicloService: Pick<CicloService, "buscarActivo" | "listarCiclos">;
}

type CursoDelProfesor = { id: string; nombre: string; nivel: string; cicloId: string };
type Pedido = Record<string, string>;
const MAX_NOTAS = 50;
const falla = (texto: string): Propuesto => ({ ok: false, texto });

export class ProponedorDeProfesor {
  constructor(
    private readonly s: ServiciosDelProponedor,
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  async proponer(quien: QuienPropone, tipo: TipoDeProfesor, pedido: Pedido): Promise<Propuesto> {
    try {
      switch (tipo) {
        case "asistencia": return await this.asistencia(quien, pedido);
        case "justificar": return await this.justificar(quien, pedido);
        case "evaluacion": return await this.evaluacion(quien, pedido);
        case "notas": return await this.notas(quien, pedido);
        case "publicar": return await this.publicar(quien, pedido);
        case "observacion": return await this.observacion(quien, pedido);
        case "sin_clases": return await this.sinClases(quien, pedido);
      }
    } catch (error) {
      // Un tope (por día en Telegram): el texto ya está pensado para la persona.
      if (error instanceof DemasiadosPedidosError) return falla(error.message);
      throw error;
    }
  }

  // --- Lo que se resuelve contra lo que esta cuenta puede ver ---

  private async cursos(profesorId: string): Promise<CursoDelProfesor[]> {
    let cicloId: string;
    try {
      cicloId = (await this.s.cicloService.buscarActivo()).id;
    } catch {
      return [];
    }
    return (await this.s.cursoService.listarPorProfesor(profesorId))
      .filter((c) => c.cicloId === cicloId && c.estado === "activo")
      .map((c) => ({ id: c.id, nombre: c.nombre, nivel: c.nivel.nombre, cicloId: c.cicloId }));
  }

  private async nomina(cursoId: string, profesorId: string): Promise<PersonaDeLista[]> {
    return (await this.s.alumnoService.listarPorCurso(cursoId, profesorId)).filter((a) => a.estado === "activo").map((a) => ({ id: a.id, nombre: a.nombre, apellido: a.apellido })).sort(porApellido);
  }

  private async delCurso(quien: QuienPropone, pedidoCurso: string): Promise<{ curso: CursoDelProfesor; nomina: PersonaDeLista[] } | string> {
    const r = resolverCurso(pedidoCurso, await this.cursos(quien.profesorId));
    if (!r.ok) return r.decir;
    return { curso: r.valor, nomina: await this.nomina(r.valor.id, quien.profesorId) };
  }

  // Un alumno entre los de TODOS los cursos del profesor (para justificar y observar, que no nombran el curso).
  private async alumnoDeSusCursos(quien: QuienPropone, texto: string): Promise<{ alumno: PersonaDeLista; curso: CursoDelProfesor } | string> {
    const cursos = await this.cursos(quien.profesorId);
    const todos: (PersonaDeLista & { curso: CursoDelProfesor })[] = [];
    for (const curso of cursos) for (const a of await this.nomina(curso.id, quien.profesorId)) todos.push({ ...a, curso });
    const r = resolverAlumno(texto, todos, "tus cursos");
    if (!r.ok) return r.decir;
    const encontrado = todos.find((a) => a.id === r.valor.id)!;
    return { alumno: encontrado, curso: encontrado.curso };
  }

  private hoy(): string {
    return hoyISOEnArgentina(this.ahora());
  }

  // "" = hoy. `no futura` para asistencia y sin clases; entre un año atrás y uno adelante para evaluaciones.
  private fecha(texto: string, regla: "asistencia" | "evaluacion"): { fecha: string } | string {
    const f = texto.trim() === "" ? this.hoy() : texto.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return "No entendí la fecha: decímela de nuevo (por ejemplo, el 17/12).";
    const r = (regla === "asistencia" ? fechaDeAsistenciaSchema : fechaDeEvaluacionSchema).safeParse(f);
    return r.success ? { fecha: f } : (r.error.issues[0]?.message ?? "La fecha no es válida.");
  }

  // Cuántas familias con cuenta activa reciben el aviso (null si no se puede saber: el texto no afirma un número).
  private async familias(cursoId: string, profesorId: string, alumnoIds: string[]): Promise<number | null> {
    if (!this.s.familias) return null;
    try {
      const alumnos = await this.s.alumnoService.listarPorCurso(cursoId, profesorId);
      return contarFamiliasConAviso(alumnos, alumnoIds, await this.s.familias.padresConCuentaActiva());
    } catch {
      return null;
    }
  }

  // Por qué ese día el curso no tiene clase (null = hay): el calendario del ciclo y los días de la semana de sus horarios.
  private async motivoSinClases(curso: CursoDelProfesor, fecha: string): Promise<string | null> {
    return (await this.sinClasesDelCurso(curso))(fecha);
  }

  private async sinClasesDelCurso(curso: CursoDelProfesor): Promise<(fecha: string) => string | null> {
    const ciclo = (await this.s.cicloService.listarCiclos()).find((c) => c.id === curso.cicloId);
    const dias = ((await this.s.cursoService.buscarConHorarios(curso.id))?.horarios ?? []).map((h) => h.diaSemana);
    const calendario = ciclo ? calendarioDelCiclo(ciclo, ciclo.pausas) : null;
    return (fecha) => (calendario ? motivoSinClases(fecha, calendario) : null) ?? motivoFueraDeHorario(fecha, dias, curso.nombre);
  }

  // El texto de un día sin clases: el motivo ya viene como frase (el del horario) o como nombre (el del calendario): una sola forma.
  private textoDeDiaSinClases(motivo: string): string {
    return `Ese día no hay clases: ${motivo.replace(/\.$/, "")}.`;
  }

  // La fecha de una clase: la que dijo la persona o, sin fecha, la última clase real del curso hasta hoy inclusive (día con clases del
  // calendario y con horario del curso, hasta 400 días hacia atrás).
  private async fechaDeClase(curso: CursoDelProfesor, texto: string): Promise<{ fecha: string } | string> {
    if (texto.trim() !== "") return this.fecha(texto, "asistencia");
    const sinClases = await this.sinClasesDelCurso(curso);
    // `ultimoDiaConClases` mira desde el día anterior al que se le da: se le da mañana para incluir hoy.
    const manana = new Date(`${this.hoy()}T00:00:00.000Z`);
    manana.setUTCDate(manana.getUTCDate() + 1);
    const ultima = ultimoDiaConClases(manana.toISOString().slice(0, 10), sinClases);
    return ultima ? { fecha: ultima } : "Decime la fecha de la clase.";
  }

  private async claseMarcada(curso: CursoDelProfesor, fecha: string, profesorId: string) {
    return (await this.s.asistenciaService.listarSinClasesDeCurso(curso.id, { rol: "profesor", profesorId })).find((c) => c.fecha.toISOString().slice(0, 10) === fecha);
  }

  private async guardar(quien: QuienPropone, tipo: string, datos: Record<string, unknown>, resumen: string): Promise<Propuesto> {
    const p = await this.s.accionService.proponer({ tipo, usuarioId: quien.usuarioId, rol: "profesor", canal: quien.canal, conversacionId: quien.conversacionId, datos, resumen });
    return { ok: true, propuesta: { id: p.id, tipo: p.tipo, resumen: p.resumen, venceEn: p.venceEn } };
  }

  // --- Los siete tipos ---

  private async asistencia(quien: QuienPropone, p: Pedido): Promise<Propuesto> {
    const c = await this.delCurso(quien, p.curso ?? "");
    if (typeof c === "string") return falla(c);
    const f = await this.fechaDeClase(c.curso, p.fecha ?? "");
    if (typeof f === "string") return falla(f);
    const dia = new Date(`${f.fecha}T00:00:00.000Z`);
    if (await this.claseMarcada(c.curso, f.fecha, quien.profesorId)) return falla("Esa clase está marcada como «sin clases»: quitá la marca desde la app para tomar asistencia.");
    const guardadas = await this.s.asistenciaService.listarDelDia(c.curso.id, dia, quien.profesorId);
    if (c.nomina.length === 0) return falla(`${c.curso.nombre} no tiene alumnos activos.`);
    // Corregir lo ya guardado siempre se puede; crear algún registro nuevo solo un día con clases (la regla de registrarAsistenciaMasiva).
    const conRegistro = new Set(guardadas.map((g) => g.alumnoId));
    const sinClases = c.nomina.some((a) => !conRegistro.has(a.id)) ? await this.motivoSinClases(c.curso, f.fecha) : null;
    if (sinClases) return falla(this.textoDeDiaSinClases(sinClases));
    const elegir = (texto: string) => {
      const ids: string[] = [];
      for (const nombre of separarNombres(texto)) {
        const r = resolverAlumno(nombre, c.nomina, c.curso.nombre);
        if (!r.ok) return r.decir;
        ids.push(r.valor.id);
      }
      return ids;
    };
    const ausentes = elegir(p.ausentes ?? "");
    if (typeof ausentes === "string") return falla(ausentes);
    const tarde = elegir(p.tarde ?? "");
    if (typeof tarde === "string") return falla(tarde);
    const registros = armarRegistrosDeAsistencia(c.nomina.map((a) => a.id), ausentes, tarde);
    const antes = new Map(guardadas.map((g) => [g.alumnoId, g.estado]));
    const resumen = resumenDeAsistencia(
      c.curso.nombre,
      f.fecha,
      registros.map((r) => ({ nombre: nombreCompleto(c.nomina.find((a) => a.id === r.alumnoId)!), estado: r.estado as EstadoDeAsistencia, antes: antes.get(r.alumnoId) ?? null })),
      guardadas.length > 0,
    );
    return this.guardar(quien, TIPO_ASISTENCIA, { cursoId: c.curso.id, fecha: f.fecha, registros, antes: huellaDeAsistencia(guardadas) }, resumen);
  }

  private async justificar(quien: QuienPropone, p: Pedido): Promise<Propuesto> {
    const motivo = (p.motivo ?? "").trim();
    if (motivo === "") return falla("¿Cuál es el motivo de la falta?");
    if (motivo.length > 200) return falla("El motivo admite hasta 200 letras.");
    const conFecha = (p.fecha ?? "").trim() !== "";
    const dicha = conFecha ? this.fecha(p.fecha ?? "", "asistencia") : null;
    if (typeof dicha === "string") return falla(dicha);
    const a = await this.alumnoDeSusCursos(quien, p.alumno ?? "");
    if (typeof a === "string") return falla(a);
    // Sin fecha: la falta más nueva que todavía no está justificada (no «hoy», que casi nunca es el día de la falta).
    let f: { fecha: string };
    if (dicha) f = dicha;
    else {
      const ultima = await this.s.asistenciaService.ultimaFaltaSinJustificar(a.curso.id, a.alumno.id, quien.profesorId);
      if (!ultima) return falla(`${a.alumno.nombre} no tiene faltas sin justificar en ${a.curso.nombre}.`);
      f = { fecha: ultima.fecha.toISOString().slice(0, 10) };
    }
    const guardadas = await this.s.asistenciaService.listarDelDia(a.curso.id, new Date(`${f.fecha}T00:00:00.000Z`), quien.profesorId);
    const suya = guardadas.find((g) => g.alumnoId === a.alumno.id);
    const diaMes = `${f.fecha.slice(8, 10)}/${f.fecha.slice(5, 7)}`;
    if (!suya || suya.estado !== "ausente") return falla(`${a.alumno.nombre} no tiene una falta el ${diaMes}.`);
    if (suya.justificada) return falla(`La falta de ${a.alumno.nombre} del ${diaMes} ya está justificada.`);
    const registros = registrosDeJustificacion(guardadas, a.alumno.id, motivo)!;
    return this.guardar(quien, TIPO_JUSTIFICAR, { cursoId: a.curso.id, fecha: f.fecha, alumnoId: a.alumno.id, registros, antes: huellaDeAsistencia(guardadas) }, resumenDeJustificacion(nombreCompleto(a.alumno), f.fecha, a.curso.nombre, motivo));
  }

  private async evaluacion(quien: QuienPropone, p: Pedido): Promise<Propuesto> {
    const c = await this.delCurso(quien, p.curso ?? "");
    if (typeof c === "string") return falla(c);
    const nombre = (p.nombre ?? "").trim();
    if (nombre === "") return falla("¿Cómo se llama la evaluación?");
    if (nombre.length > 80) return falla("El nombre admite hasta 80 letras.");
    const tipo = (p.tipo ?? "").trim() === "" ? "examen" : (p.tipo ?? "").trim();
    if (!["examen", "trabajo_practico", "oral", "proyecto"].includes(tipo)) return falla("El tipo puede ser examen, trabajo práctico, oral o proyecto.");
    const f = this.fecha(p.fecha ?? "", "evaluacion");
    if (typeof f === "string") return falla(f);
    const periodo = periodoDeFecha(f.fecha);
    return this.guardar(quien, TIPO_EVALUACION, { cursoId: c.curso.id, nombre, tipo, fecha: f.fecha, periodo }, resumenDeEvaluacion(c.curso.nombre, nombre, tipo, f.fecha));
  }

  // La evaluación pedida entre las del curso ("" = la más reciente; con `soloBorrador`, la más reciente sin publicar).
  private async evaluacionDe(quien: QuienPropone, curso: CursoDelProfesor, pedido: string, soloBorrador: boolean) {
    const todas = (await this.s.calificacionService.listarEvaluacionesPorCurso(curso.id, quien.profesorId)).sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
    const entre = soloBorrador && pedido.trim() === "" ? todas.filter((e) => e.estado === "borrador") : todas;
    if (pedido.trim() === "") return entre[0] ?? `${curso.nombre} no tiene ${soloBorrador ? "evaluaciones sin publicar" : "evaluaciones"}.`;
    const e = elegirEvaluacion(pedido, todas);
    if (e) return e;
    const opciones = todas.slice(0, 5).map((x) => x.nombre);
    return `No encontré esa evaluación en ${curso.nombre}.${opciones.length > 0 ? ` Hay: ${opciones.join(", ")}.` : ""}`;
  }

  private async notas(quien: QuienPropone, p: Pedido): Promise<Propuesto> {
    const c = await this.delCurso(quien, p.curso ?? "");
    if (typeof c === "string") return falla(c);
    const e = await this.evaluacionDe(quien, c.curso, p.evaluacion ?? "", false);
    if (typeof e === "string") return falla(e);
    const pares = separarNotas(p.notas ?? "");
    if (pares.length === 0) return falla("¿Qué notas cargo? Decime el alumno y su nota.");
    if (pares.length > MAX_NOTAS) return falla(`Puedo cargar hasta ${MAX_NOTAS} notas por vez.`);
    // Si nombra dos veces al mismo alumno vale la última.
    const porAlumno = new Map<string, { persona: PersonaDeLista; nota: string }>();
    for (const par of pares) {
      const r = resolverAlumno(par.nombre, c.nomina, c.curso.nombre);
      if (!r.ok) return falla(r.decir);
      const nota = notaNumericaSchema(0).safeParse(par.nota);
      if (!nota.success) return falla(`La nota de ${r.valor.nombre} (${par.nota}) no es válida: ${nota.error.issues[0]?.message ?? "tiene que ser un número entre 0 y 10"}.`);
      porAlumno.set(r.valor.id, { persona: r.valor, nota: nota.data });
    }
    const actuales = new Map((await this.s.calificacionService.listarCalificacionesDeEvaluacion(e.id, quien.profesorId)).map((x) => [x.alumnoId, x.nota]));
    const filas = [...porAlumno.values()];
    const resumen = resumenDeNotas(e.nombre, c.curso.nombre, e.fecha.toISOString().slice(0, 10), filas.map((x) => ({ nombre: nombreCompleto(x.persona), nota: x.nota, antes: actuales.get(x.persona.id) ?? null })), e.estado === "publicada");
    return this.guardar(
      quien,
      TIPO_NOTAS,
      { cursoId: c.curso.id, evaluacionId: e.id, estadoEvaluacion: e.estado, notas: filas.map((x) => ({ alumnoId: x.persona.id, nota: x.nota })), antes: Object.fromEntries(filas.map((x) => [x.persona.id, actuales.get(x.persona.id) ?? ""])) },
      resumen,
    );
  }

  private async publicar(quien: QuienPropone, p: Pedido): Promise<Propuesto> {
    const que = (p.que ?? "").trim();
    if (que !== "evaluacion" && que !== "cierre") return falla("¿Publico una evaluación o las notas de cierre?");
    const c = await this.delCurso(quien, p.curso ?? "");
    if (typeof c === "string") return falla(c);
    if (que === "evaluacion") {
      const e = await this.evaluacionDe(quien, c.curso, p.evaluacion ?? "", true);
      if (typeof e === "string") return falla(e);
      if (e.estado === "publicada") return falla(`«${e.nombre}» ya está publicada.`);
      const activos = new Set(c.nomina.map((a) => a.id));
      const conNotaIds = (await this.s.calificacionService.listarCalificacionesDeEvaluacion(e.id, quien.profesorId)).filter((x) => activos.has(x.alumnoId)).map((x) => x.alumnoId);
      const conNota = conNotaIds.length;
      const familias = await this.familias(c.curso.id, quien.profesorId, conNotaIds);
      return this.guardar(quien, TIPO_PUBLICAR, { que, cursoId: c.curso.id, evaluacionId: e.id }, resumenDePublicacionDeEvaluacion(e.nombre, c.curso.nombre, conNota, Math.max(0, c.nomina.length - conNota), familias));
    }
    // Sin período dicho, el de hoy (enero–julio → julio, agosto–diciembre → noviembre).
    const dicho = (p.periodo ?? "").trim();
    const periodo = dicho === "" ? periodoDeFecha(this.hoy()) : dicho;
    if (periodo !== "julio" && periodo !== "noviembre") return falla("¿De qué período: julio o noviembre?");
    const enBorrador = (await this.s.calificacionService.listarNotasCierrePorCurso(c.curso.id, periodo, quien.profesorId)).filter((n) => n.estado === "borrador");
    if (enBorrador.length === 0) {
      const evaluaciones = (await this.s.calificacionService.listarEvaluacionesPorCurso(c.curso.id, quien.profesorId)).sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
      return falla(textoSinNotasDeCierre(periodo, c.curso.nombre, evaluaciones.filter((e) => e.estado === "borrador").map((e) => e.nombre), evaluaciones.length > 0));
    }
    return this.guardar(quien, TIPO_PUBLICAR, { que, cursoId: c.curso.id, periodo, ids: enBorrador.map((n) => n.id) }, resumenDePublicacionDeCierre(periodo, c.curso.nombre, enBorrador.length, await this.familias(c.curso.id, quien.profesorId, enBorrador.map((n) => n.alumnoId))));
  }

  private async observacion(quien: QuienPropone, p: Pedido): Promise<Propuesto> {
    const texto = (p.texto ?? "").trim();
    if (texto === "") return falla("¿Qué querés que diga la observación?");
    if (texto.length > 1000) return falla("La observación admite hasta 1000 letras.");
    const a = await this.alumnoDeSusCursos(quien, p.alumno ?? "");
    if (typeof a === "string") return falla(a);
    const propias = await this.s.observacionService.listarCategoriasPersonalizadas(a.curso.id, quien.profesorId);
    const categoria = resolverCategoria(p.categoria ?? "", propias);
    if (!categoria.ok) return falla(categoria.decir);
    return this.guardar(quien, TIPO_OBSERVACION, { cursoId: a.curso.id, alumnoId: a.alumno.id, categoria: categoria.valor.id, texto }, resumenDeObservacion(nombreCompleto(a.alumno), categoria.valor.etiqueta, texto));
  }

  private async sinClases(quien: QuienPropone, p: Pedido): Promise<Propuesto> {
    const c = await this.delCurso(quien, p.curso ?? "");
    if (typeof c === "string") return falla(c);
    const f = await this.fechaDeClase(c.curso, p.fecha ?? "");
    if (typeof f === "string") return falla(f);
    const motivo = (p.motivo ?? "").trim();
    if (motivo.length > 200) return falla("El motivo admite hasta 200 letras.");
    const marcada = await this.claseMarcada(c.curso, f.fecha, quien.profesorId);
    if (marcada && (marcada.motivo ?? "") === motivo) return falla(`Esa clase ya está marcada como «sin clases» (${formatearFecha(marcada.fecha)}).`);
    if (!marcada) {
      const sinClases = await this.motivoSinClases(c.curso, f.fecha);
      if (sinClases) return falla(this.textoDeDiaSinClases(sinClases));
      if ((await this.s.asistenciaService.listarDelDia(c.curso.id, new Date(`${f.fecha}T00:00:00.000Z`), quien.profesorId)).length > 0) return falla("Ese día ya tiene asistencia guardada: no se puede marcar como «sin clases».");
    }
    return this.guardar(quien, TIPO_SIN_CLASES, { cursoId: c.curso.id, fecha: f.fecha, ...(motivo ? { motivo } : {}) }, resumenDeSinClases(c.curso.nombre, f.fecha, motivo || undefined, marcada !== undefined));
  }
}
