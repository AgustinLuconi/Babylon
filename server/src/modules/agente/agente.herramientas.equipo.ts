import { AuthorizationError } from "../../core/errors";
import { fechaHoraEnArgentina } from "../../core/fechas";
import { asignarClaves } from "./agente.contexto";
import { DIAS, MESES, cursosParecidos, formatearFecha, formatearMonto, nombreCorto, normalizar, parecido } from "./agente.formato";
import type { CursoParaAgente, Herramienta } from "./agente.herramientas";

// Herramientas para quienes trabajan en el instituto (profesores, administración y secretaría). Sin DNI, teléfonos ni emails.

const MAX_ALUMNOS_LISTADOS = 40;

const clases = (c: CursoParaAgente) => c.horarios.map((h) => `${DIAS[h.diaSemana] ?? h.diaSemana} ${h.horaInicio} a ${h.horaFin}`);

const misCursos: Herramienta = {
  nombre: "mis_cursos",
  descripcion: "Cursos del profesor en el ciclo activo, con nivel, aula y horarios.",
  roles: ["profesor"],
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: false,
  async ejecutar(ctx, _args, lecturas) {
    if (!ctx.profesorId) throw new AuthorizationError("Falta la ficha del profesor");
    const cursos = await lecturas.cursosDelProfesor(ctx.profesorId);
    return { datos: { cantidadCursos: cursos.length, cursos: cursos.map((c) => ({ curso: c.nombre, nivel: c.nivel, aula: c.aula ?? null, clases: clases(c) })) } };
  },
};

const alumnosDelCurso: Herramienta = {
  nombre: "alumnos_del_curso",
  descripcion: "Alumnos activos de un curso (nombre y letra del apellido). Pasá el nombre del curso.",
  roles: ["profesor", "admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  parametros: { curso: { type: "string", description: "Nombre del curso, por ejemplo Kids 2" } },
  validar(args) {
    const t = args.curso;
    return typeof t === "string" && t.trim().length >= 2 && t.length <= 60 ? null : "Indicá el nombre del curso.";
  },
  async ejecutar(ctx, args, lecturas) {
    const esProfesor = ctx.rol === "profesor";
    if (esProfesor && !ctx.profesorId) throw new AuthorizationError("Falta la ficha del profesor");
    // Un profesor solo encuentra entre sus cursos; el service vuelve a comprobar que el curso sea suyo.
    const disponibles = esProfesor ? await lecturas.cursosDelProfesor(ctx.profesorId!) : await lecturas.cursosDelCicloActivo();
    const pedido = normalizar(String(args.curso));
    const exactos = disponibles.filter((c) => normalizar(c.nombre) === pedido);
    const coinciden = exactos.length > 0 ? exactos : disponibles.filter((c) => normalizar(c.nombre).includes(pedido));
    if (coinciden.length !== 1) {
      return { datos: { error: coinciden.length === 0 ? "No encontré ese curso." : "Hay más de un curso con ese nombre.", cursosDisponibles: disponibles.map((c) => c.nombre) } };
    }
    const curso = coinciden[0]!;
    const alumnos = (await lecturas.alumnosDelCurso(curso.id, esProfesor ? ctx.profesorId : undefined)).sort((a, b) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`));
    const listados = alumnos.slice(0, MAX_ALUMNOS_LISTADOS);
    // Cada alumno listado recibe una clave para seguir con sus datos (cuotas y horario solo administración y secretaría; asistencia,
    // notas y observaciones también el profesor, de sus alumnos).
    const conClave = asignarClaves(ctx.alumnos, listados);
    return {
      alumnos: conClave,
      datos: {
        curso: curso.nombre,
        cantidadAlumnos: alumnos.length,
        alumnos: listados.map((a) => ({
          alumno: conClave.find((c) => c.id === a.id)!.clave,
          nombre: nombreCorto(a.nombre, a.apellido),
        })),
        ...(alumnos.length > listados.length ? { hayMas: true } : {}),
      },
    };
  },
};

const MAX_EVALUACIONES_LISTADAS = 15;
const MAX_NOTAS_LISTADAS = 40;

const lista = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);
const promedioDe = (notas: string[]): string | null => {
  const n = notas.map(Number).filter((x) => Number.isFinite(x));
  return n.length > 0 ? (n.reduce((t, x) => t + x, 0) / n.length).toFixed(2).replace(".", ",") : null;
};

// Evaluación por nombre: exacto, después el que lo contiene (o está contenido) y por último el parecido (palabra por palabra).
export function elegirEvaluacion<T extends { nombre: string }>(pedido: string, evaluaciones: T[]): T | null {
  const p = normalizar(pedido);
  const exacta = evaluaciones.find((e) => normalizar(e.nombre) === p);
  if (exacta) return exacta;
  const contiene = evaluaciones.filter((e) => normalizar(e.nombre).includes(p) || p.includes(normalizar(e.nombre)));
  if (contiene.length === 1) return contiene[0]!;
  if (contiene.length > 1) return null;
  const palabras = p.split(/\s+/).filter(Boolean);
  const parecidas = evaluaciones.filter((e) => {
    const suyas = normalizar(e.nombre).split(/\s+/).filter(Boolean);
    return palabras.length > 0 && palabras.every((w) => suyas.some((s) => parecido(w, s) !== null));
  });
  return parecidas.length === 1 ? parecidas[0]! : null;
}

const notasDelCurso: Herramienta = {
  nombre: "notas_del_curso",
  descripcion: "Notas de un curso o de una evaluación de un curso (sin un alumno puntual): sin evaluación lista las evaluaciones con su promedio; con evaluación trae las notas por alumno. Pasá \"\" en lo que no dijeron.",
  roles: ["profesor", "admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  parametros: {
    curso: { type: "string", description: "Nombre o nivel del curso, por ejemplo Teens A2 (\"\" si tiene un solo curso)" },
    evaluacion: { type: "string", description: "Nombre de la evaluación, por ejemplo Unit 4 test o mock exam (\"\" para listarlas)" },
  },
  validar(args) {
    for (const k of ["curso", "evaluacion"]) if (args[k] !== undefined && (typeof args[k] !== "string" || (args[k] as string).length > 80)) return `${k}: texto de hasta 80 letras.`;
    return null;
  },
  async ejecutar(ctx, args, lecturas) {
    const esProfesor = ctx.rol === "profesor";
    if (esProfesor && !ctx.profesorId) throw new AuthorizationError("Falta la ficha del profesor");
    // Un profesor solo encuentra entre sus cursos; el service vuelve a comprobar que el curso sea suyo.
    const disponibles = esProfesor ? await lecturas.cursosDelProfesor(ctx.profesorId!) : await lecturas.cursosDelCicloActivo();
    if (disponibles.length === 0) return { datos: { decir: "No encontré ese curso." } };
    const pedidoCurso = normalizar(typeof args.curso === "string" ? args.curso : "");
    let curso: (typeof disponibles)[number] | undefined;
    if (pedidoCurso === "") {
      if (disponibles.length === 1) curso = disponibles[0];
      else {
        const nombres = disponibles.map((c) => c.nombre);
        const mostrados = nombres.slice(0, 5);
        return { datos: { decir: `¿De qué curso? ${esProfesor ? "Tenés" : "Hay"}: ${lista(mostrados)}${nombres.length > mostrados.length ? " y otros" : ""}.` } };
      }
    } else {
      const exactos = disponibles.filter((c) => normalizar(c.nombre) === pedidoCurso);
      const contienen = disponibles.filter((c) => normalizar(c.nombre).includes(pedidoCurso));
      const parecidos = exactos.length > 0 ? exactos : contienen.length > 0 ? contienen : cursosParecidos(pedidoCurso.split(/\s+/).filter(Boolean), disponibles);
      if (parecidos.length === 0) return { datos: { decir: "No encontré ese curso." } };
      if (parecidos.length > 1) return { datos: { decir: `¿De qué curso? ${lista(parecidos.map((c) => c.nombre))}.` } };
      curso = parecidos[0];
    }
    if (!curso) return { datos: { decir: "No encontré ese curso." } };
    const profesorId = esProfesor ? ctx.profesorId : undefined;
    const evaluaciones = (await lecturas.evaluacionesDelCurso(curso.id, profesorId)).sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
    const alumnos = (await lecturas.alumnosDelCurso(curso.id, profesorId)).sort((a, b) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`));
    const activos = new Map(alumnos.map((a) => [a.id, a]));
    const notasDe = async (id: string) => (await lecturas.notasDeEvaluacion(id, profesorId)).filter((n) => activos.has(n.alumnoId));

    const pedidoEvaluacion = typeof args.evaluacion === "string" ? args.evaluacion.trim() : "";
    if (pedidoEvaluacion === "") {
      const listadas = evaluaciones.slice(0, MAX_EVALUACIONES_LISTADAS);
      const filas = [];
      for (const e of listadas) {
        const notas = await notasDe(e.id);
        const promedio = promedioDe(notas.map((n) => n.nota));
        filas.push({ evaluacion: e.nombre, fecha: formatearFecha(e.fecha), estado: e.estado, cantidadConNota: notas.length, ...(promedio ? { promedio } : {}) });
      }
      return { datos: { curso: curso.nombre, cantidadEvaluaciones: evaluaciones.length, evaluaciones: filas, ...(evaluaciones.length > listadas.length ? { hayMas: true } : {}) } };
    }

    const evaluacion = elegirEvaluacion(pedidoEvaluacion, evaluaciones);
    if (!evaluacion) {
      return { datos: { decir: `No hay una evaluación con ese nombre en ${curso.nombre}.`, evaluacionesDisponibles: evaluaciones.slice(0, MAX_EVALUACIONES_LISTADAS).map((e) => e.nombre) } };
    }
    const notas = await notasDe(evaluacion.id);
    const conNota = new Set(notas.map((n) => n.alumnoId));
    const corto = (id: string) => nombreCorto(activos.get(id)!.nombre, activos.get(id)!.apellido);
    const promedio = promedioDe(notas.map((n) => n.nota));
    const ordenadas = notas.sort((a, b) => corto(a.alumnoId).localeCompare(corto(b.alumnoId)));
    const sinNota = alumnos.filter((a) => !conNota.has(a.id)).map((a) => nombreCorto(a.nombre, a.apellido));
    return {
      datos: {
        curso: curso.nombre,
        evaluacion: evaluacion.nombre,
        fecha: formatearFecha(evaluacion.fecha),
        estado: evaluacion.estado,
        cantidadAlumnos: alumnos.length,
        cantidadConNota: notas.length,
        ...(promedio ? { promedio } : {}),
        notas: ordenadas.slice(0, MAX_NOTAS_LISTADAS).map((n) => ({ nombre: corto(n.alumnoId), nota: n.nota })),
        sinNota: sinNota.slice(0, MAX_NOTAS_LISTADAS),
        ...(ordenadas.length > MAX_NOTAS_LISTADAS || sinNota.length > MAX_NOTAS_LISTADAS ? { hayMas: true } : {}),
      },
    };
  },
};

const asistenciaPendiente: Herramienta = {
  nombre: "asistencia_pendiente",
  descripcion: "Clases de los últimos días en las que el profesor todavía no tomó asistencia.",
  roles: ["profesor"],
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: false,
  async ejecutar(ctx, _args, lecturas) {
    if (!ctx.usuarioId) throw new AuthorizationError("Falta la cuenta del profesor");
    const avisos = await lecturas.asistenciaPendiente(ctx.usuarioId);
    return { datos: { cantidadAvisos: avisos.length, avisos } };
  },
};

const resumenCobrosDelMes: Herramienta = {
  nombre: "resumen_cobros_mes",
  descripcion: "Totales de cuotas del mes actual (cobrado, pendiente, vencido) y deuda vencida y cuántos alumnos deben. Sin nombres.",
  roles: ["admin", "secretario"],
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: false,
  async ejecutar(_ctx, _args, lecturas) {
    const { mes, anio } = fechaHoraEnArgentina(lecturas.ahora());
    const { cuotas, pagos } = await lecturas.cobros();
    const delMes = cuotas.filter((c) => c.mes === mes && c.anio === anio);
    const pagosDelMes = pagos.filter((p) => p.fechaPago.getUTCMonth() + 1 === mes && p.fechaPago.getUTCFullYear() === anio);
    const vencidas = cuotas.filter((c) => c.estado === "vencida");
    const total = (xs: { montoFinal: number }[]) => formatearMonto(xs.reduce((t, c) => t + c.montoFinal, 0));
    return {
      datos: {
        mes: `${MESES[mes - 1]} ${anio}`,
        cantidadCuotasDelMes: delMes.length,
        cantidadPagadasDelMes: delMes.filter((c) => c.estado === "pagada").length,
        cantidadPendientesDelMes: delMes.filter((c) => c.estado === "pendiente").length,
        cantidadVencidasDelMes: delMes.filter((c) => c.estado === "vencida").length,
        cantidadPagosDelMes: pagosDelMes.length,
        totalCobradoEnElMes: formatearMonto(pagosDelMes.reduce((t, p) => t + p.monto, 0)),
        totalDeCuotasDelMes: total(delMes),
        cantidadCuotasVencidasEnTotal: vencidas.length,
        totalVencidoEnTotal: total(vencidas),
        // Alumnos distintos con al menos una cuota vencida (sin nombres).
        cantidadAlumnosConDeuda: new Set(vencidas.map((c) => c.alumnoId)).size,
      },
    };
  },
};

export const HERRAMIENTAS_DEL_EQUIPO: Herramienta[] = [misCursos, alumnosDelCurso, notasDelCurso, asistenciaPendiente, resumenCobrosDelMes];
