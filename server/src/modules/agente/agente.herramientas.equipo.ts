import { AuthorizationError } from "../../core/errors";
import { fechaHoraEnArgentina } from "../../core/fechas";
import { asignarClaves } from "./agente.contexto";
import { DIAS, MESES, formatearMonto, nombreCorto, normalizar } from "./agente.formato";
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

export const HERRAMIENTAS_DEL_EQUIPO: Herramienta[] = [misCursos, alumnosDelCurso, asistenciaPendiente, resumenCobrosDelMes];
