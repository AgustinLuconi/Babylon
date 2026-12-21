import { z } from "zod";
import type { AlumnoService } from "../alumnos/alumno.service";
import type { AsistenciaService } from "../asistencia/asistencia.service";
import { marcarSinClasesSchema, registrarAsistenciaMasivaSchema } from "../asistencia/asistencia.schema";
import { cargarCalificacionesSchema, crearEvaluacionSchema } from "../calificaciones/calificacion.schema";
import type { CalificacionService } from "../calificaciones/calificacion.service";
import { crearObservacionSchema } from "../observaciones/observacion.schema";
import type { ObservacionService } from "../observaciones/observacion.service";
import type { ProfesorService } from "../profesores/profesor.service";
import { CATEGORIAS_PREDEFINIDAS } from "../observaciones/observacion.entity";
import type { DefinicionDeAccion } from "./accion.tipos";
import { contarFamiliasConAviso, huellaDeAsistencia, textoDeFamiliasAvisadas } from "./accion.profesor.reglas";

// Las acciones del profesor (tanda A2): cada una llama al caso de uso de siempre con la ficha de la cuenta que confirma. Todo lo que
// se ejecuta está en `datos` (ids y textos que se mostraron al proponer); `reverificar` comprueba que nada de eso cambió.

export const TIPO_ASISTENCIA = "asistencia";
export const TIPO_JUSTIFICAR = "justificar";
export const TIPO_EVALUACION = "evaluacion";
export const TIPO_NOTAS = "notas";
export const TIPO_PUBLICAR = "publicar_evaluacion";
export const TIPO_OBSERVACION = "observacion";
export const TIPO_SIN_CLASES = "sin_clases";

const dia = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const id = z.string().min(1);
const registro = z.object({ alumnoId: id, estado: z.enum(["presente", "tarde", "ausente"]), minutosRetraso: z.number().int().optional(), motivo: z.string().optional(), justificada: z.boolean().optional() }).strict();

export const datosDeAsistenciaSchema = z.object({ cursoId: id, fecha: dia, registros: z.array(registro).min(1), antes: z.string() }).strict();
export const datosDeJustificacionSchema = z.object({ cursoId: id, fecha: dia, alumnoId: id, registros: z.array(registro).min(1), antes: z.string() }).strict();
export const datosDeEvaluacionSchema = z.object({ cursoId: id, nombre: z.string().min(1), tipo: z.enum(["examen", "trabajo_practico", "oral", "proyecto"]), fecha: dia, periodo: z.enum(["julio", "noviembre"]) }).strict();
export const datosDeNotasSchema = z.object({ cursoId: id, evaluacionId: id, estadoEvaluacion: z.string(), notas: z.array(z.object({ alumnoId: id, nota: z.string() }).strict()).min(1).max(50), antes: z.record(z.string(), z.string()) }).strict();
export const datosDePublicacionSchema = z.object({ que: z.enum(["evaluacion", "cierre"]), cursoId: id, evaluacionId: id.optional(), periodo: z.enum(["julio", "noviembre"]).optional(), ids: z.array(id).optional() }).strict();
export const datosDeObservacionSchema = z.object({ cursoId: id, alumnoId: id, categoria: id, texto: z.string().min(1) }).strict();
export const datosDeSinClasesSchema = z.object({ cursoId: id, fecha: dia, motivo: z.string().optional() }).strict();

// Los responsables con cuenta activa (a quienes les llega el aviso). Opcional: sin él, los textos no dicen cuántas familias.
export interface FamiliasConAviso {
  padresConCuentaActiva(): Promise<Set<string>>;
}

export interface ServiciosDeAccionesDelProfesor {
  familias?: FamiliasConAviso;
  profesorService: Pick<ProfesorService, "buscarPorUsuarioId">;
  alumnoService: Pick<AlumnoService, "listarPorCurso">;
  asistenciaService: Pick<AsistenciaService, "registrarAsistenciaMasiva" | "marcarSinClases" | "listarDelDia" | "listarSinClasesDeCurso">;
  calificacionService: Pick<CalificacionService, "crearEvaluacion" | "publicarEvaluacion" | "cargarCalificaciones" | "publicarNotasCierre" | "listarEvaluacionesPorCurso" | "listarCalificacionesDeEvaluacion" | "listarNotasCierrePorCurso">;
  observacionService: Pick<ObservacionService, "crearObservacion" | "listarCategoriasPersonalizadas">;
}

const SIN_CURSO = "Ya no estás a cargo de ese curso";
const CAMBIO_LA_NOMINA = "La nómina del curso cambió";

export function accionesDelProfesor(s: ServiciosDeAccionesDelProfesor): DefinicionDeAccion[] {
  const base = { roles: ["profesor" as const], canales: ["web" as const, "telegram" as const] };
  const profesorDe = async (usuarioId: string) => (await s.profesorService.buscarPorUsuarioId(usuarioId)).id;
  const fecha = (f: string) => new Date(`${f}T00:00:00.000Z`);
  // La nómina activa del curso si el profesor sigue a cargo; null si no.
  const nomina = async (cursoId: string, profesorId: string) => {
    try {
      return (await s.alumnoService.listarPorCurso(cursoId, profesorId)).map((a) => a.id);
    } catch {
      return null;
    }
  };
  // Cuántas familias (con cuenta activa) reciben el aviso; null si no se puede saber (el texto no afirma un número).
  const contar = async (cursoId: string, profesorId: string, alumnoIds: string[]): Promise<number | null> => {
    if (!s.familias) return null;
    try {
      const alumnos = await s.alumnoService.listarPorCurso(cursoId, profesorId);
      return contarFamiliasConAviso(alumnos, alumnoIds, await s.familias.padresConCuentaActiva());
    } catch {
      return null;
    }
  };
  const familiasDeEvaluacion = async (cursoId: string, evaluacionId: string, profesorId: string) =>
    contar(cursoId, profesorId, (await s.calificacionService.listarCalificacionesDeEvaluacion(evaluacionId, profesorId)).map((x) => x.alumnoId));
  const familiasDeCierre = async (cursoId: string, ids: string[], periodo: "julio" | "noviembre", profesorId: string) =>
    contar(cursoId, profesorId, (await s.calificacionService.listarNotasCierrePorCurso(cursoId, periodo, profesorId)).filter((n) => ids.includes(n.id)).map((n) => n.alumnoId));
  // Ejecutar una acción con datos que no pasan el esquema es una propuesta mal armada: reverificar la frena antes.
  const conDatos = <T>(esquema: z.ZodType<T>, reverificar: (datos: T, usuarioId: string) => Promise<string | null>): DefinicionDeAccion["reverificar"] =>
    async (p) => {
      const datos = esquema.safeParse(p.datos);
      if (!datos.success) return "La propuesta no es válida";
      try {
        return await reverificar(datos.data, p.usuarioId);
      } catch {
        return SIN_CURSO;
      }
    };

  const asistencia: DefinicionDeAccion = {
    tipo: TIPO_ASISTENCIA,
    ...base,
    reverificar: conDatos(datosDeAsistenciaSchema, async (d, usuarioId) => {
      const profesorId = await profesorDe(usuarioId);
      const ids = await nomina(d.cursoId, profesorId);
      if (!ids) return SIN_CURSO;
      if (ids.length !== d.registros.length || !d.registros.every((r) => ids.includes(r.alumnoId))) return CAMBIO_LA_NOMINA;
      if ((await s.asistenciaService.listarSinClasesDeCurso(d.cursoId, { rol: "profesor", profesorId })).some((c) => c.fecha.toISOString().slice(0, 10) === d.fecha)) return "La clase se marcó como sin clases";
      return huellaDeAsistencia(await s.asistenciaService.listarDelDia(d.cursoId, fecha(d.fecha), profesorId)) === d.antes ? null : "La asistencia de ese día cambió";
    }),
    async ejecutar(p) {
      const d = datosDeAsistenciaSchema.parse(p.datos);
      await s.asistenciaService.registrarAsistenciaMasiva(registrarAsistenciaMasivaSchema.parse({ cursoId: d.cursoId, fecha: d.fecha, registros: d.registros }), await profesorDe(p.usuarioId));
      return "Listo: asistencia guardada.";
    },
  };

  const justificar: DefinicionDeAccion = {
    tipo: TIPO_JUSTIFICAR,
    ...base,
    reverificar: conDatos(datosDeJustificacionSchema, async (d, usuarioId) => {
      const profesorId = await profesorDe(usuarioId);
      if (!(await nomina(d.cursoId, profesorId))) return SIN_CURSO;
      return huellaDeAsistencia(await s.asistenciaService.listarDelDia(d.cursoId, fecha(d.fecha), profesorId)) === d.antes ? null : "La asistencia de ese día cambió";
    }),
    async ejecutar(p) {
      const d = datosDeJustificacionSchema.parse(p.datos);
      await s.asistenciaService.registrarAsistenciaMasiva(registrarAsistenciaMasivaSchema.parse({ cursoId: d.cursoId, fecha: d.fecha, registros: d.registros }), await profesorDe(p.usuarioId));
      return "Listo: falta justificada.";
    },
  };

  const evaluacion: DefinicionDeAccion = {
    tipo: TIPO_EVALUACION,
    ...base,
    reverificar: conDatos(datosDeEvaluacionSchema, async (d, usuarioId) => ((await nomina(d.cursoId, await profesorDe(usuarioId))) ? null : SIN_CURSO)),
    async ejecutar(p) {
      const d = datosDeEvaluacionSchema.parse(p.datos);
      await s.calificacionService.crearEvaluacion(crearEvaluacionSchema.parse({ cursoId: d.cursoId, nombre: d.nombre, tipo: d.tipo, fecha: d.fecha, periodo: d.periodo }), await profesorDe(p.usuarioId));
      return "Listo: evaluación creada (en borrador).";
    },
  };

  const notas: DefinicionDeAccion = {
    tipo: TIPO_NOTAS,
    ...base,
    reverificar: conDatos(datosDeNotasSchema, async (d, usuarioId) => {
      const profesorId = await profesorDe(usuarioId);
      const ids = await nomina(d.cursoId, profesorId);
      if (!ids) return SIN_CURSO;
      if (!d.notas.every((n) => ids.includes(n.alumnoId))) return CAMBIO_LA_NOMINA;
      const evaluacionActual = (await s.calificacionService.listarEvaluacionesPorCurso(d.cursoId, profesorId)).find((e) => e.id === d.evaluacionId);
      if (!evaluacionActual || evaluacionActual.estado !== d.estadoEvaluacion) return "La evaluación cambió";
      const actuales = new Map((await s.calificacionService.listarCalificacionesDeEvaluacion(d.evaluacionId, profesorId)).map((c) => [c.alumnoId, c.nota]));
      return d.notas.every((n) => (actuales.get(n.alumnoId) ?? "") === (d.antes[n.alumnoId] ?? "")) ? null : "Las notas cambiaron";
    }),
    async ejecutar(p) {
      const d = datosDeNotasSchema.parse(p.datos);
      await s.calificacionService.cargarCalificaciones(d.evaluacionId, cargarCalificacionesSchema.parse({ notas: d.notas.map((n) => ({ alumnoId: n.alumnoId, nota: n.nota })) }), await profesorDe(p.usuarioId));
      return "Listo: notas guardadas.";
    },
  };

  const publicar: DefinicionDeAccion = {
    tipo: TIPO_PUBLICAR,
    ...base,
    reverificar: conDatos(datosDePublicacionSchema, async (d, usuarioId) => {
      const profesorId = await profesorDe(usuarioId);
      if (d.que === "evaluacion") {
        const e = (await s.calificacionService.listarEvaluacionesPorCurso(d.cursoId, profesorId)).find((x) => x.id === d.evaluacionId);
        return e && e.estado === "borrador" ? null : "La evaluación ya no está en borrador";
      }
      const enBorrador = (await s.calificacionService.listarNotasCierrePorCurso(d.cursoId, d.periodo ?? "julio", profesorId)).filter((n) => n.estado === "borrador").map((n) => n.id).sort();
      const pedidas = [...(d.ids ?? [])].sort();
      return enBorrador.length === pedidas.length && enBorrador.every((x, i) => x === pedidas[i]) ? null : "Las notas de cierre cambiaron";
    }),
    async ejecutar(p) {
      const d = datosDePublicacionSchema.parse(p.datos);
      const profesorId = await profesorDe(p.usuarioId);
      if (d.que === "evaluacion") {
        const sinNotas = (await s.calificacionService.listarCalificacionesDeEvaluacion(d.evaluacionId ?? "", profesorId)).length === 0;
        const cuantas = sinNotas ? null : await familiasDeEvaluacion(d.cursoId, d.evaluacionId ?? "", profesorId);
        await s.calificacionService.publicarEvaluacion(d.evaluacionId ?? "", profesorId);
        if (sinNotas) return "Listo: evaluación publicada. Todavía no tiene notas: no se envió ningún aviso.";
        return `Listo: evaluación publicada.${cuantas === null ? " Las familias reciben el aviso." : ` ${textoDeFamiliasAvisadas(cuantas, true)}`}`;
      }
      const cuantas = await familiasDeCierre(d.cursoId, d.ids ?? [], d.periodo ?? "julio", profesorId);
      await s.calificacionService.publicarNotasCierre(d.ids ?? [], profesorId);
      return `Listo: notas de cierre publicadas.${cuantas === null ? " Las familias reciben el aviso." : ` ${textoDeFamiliasAvisadas(cuantas, true)}`}`;
    },
  };

  const observacion: DefinicionDeAccion = {
    tipo: TIPO_OBSERVACION,
    ...base,
    reverificar: conDatos(datosDeObservacionSchema, async (d, usuarioId) => {
      const profesorId = await profesorDe(usuarioId);
      if (!(await nomina(d.cursoId, profesorId))?.includes(d.alumnoId)) return CAMBIO_LA_NOMINA;
      if ((CATEGORIAS_PREDEFINIDAS as string[]).includes(d.categoria)) return null;
      return (await s.observacionService.listarCategoriasPersonalizadas(d.cursoId, profesorId)).some((c) => c.id === d.categoria) ? null : "La categoría ya no existe";
    }),
    async ejecutar(p) {
      const d = datosDeObservacionSchema.parse(p.datos);
      await s.observacionService.crearObservacion(crearObservacionSchema.parse({ alumnoId: d.alumnoId, texto: d.texto, categoria: d.categoria }), p.usuarioId, "profesor");
      return "Listo: observación guardada. La familia la ve y recibe el aviso.";
    },
  };

  const sinClases: DefinicionDeAccion = {
    tipo: TIPO_SIN_CLASES,
    ...base,
    reverificar: conDatos(datosDeSinClasesSchema, async (d, usuarioId) => {
      const profesorId = await profesorDe(usuarioId);
      if (!(await nomina(d.cursoId, profesorId))) return SIN_CURSO;
      return (await s.asistenciaService.listarDelDia(d.cursoId, fecha(d.fecha), profesorId)).length === 0 ? null : "Ese día ya tiene asistencia guardada";
    }),
    async ejecutar(p) {
      const d = datosDeSinClasesSchema.parse(p.datos);
      await s.asistenciaService.marcarSinClases(marcarSinClasesSchema.parse({ cursoId: d.cursoId, fecha: d.fecha, motivo: d.motivo }), await profesorDe(p.usuarioId), p.usuarioId);
      return "Listo: clase marcada como «sin clases».";
    },
  };

  return [asistencia, justificar, evaluacion, notas, publicar, observacion, sinClases];
}
