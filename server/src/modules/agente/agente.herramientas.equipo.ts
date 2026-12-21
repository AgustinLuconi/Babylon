import { AuthorizationError } from "../../core/errors";
import { fechaHoraEnArgentina, hoyISOEnArgentina } from "../../core/fechas";
import { asignarClaves } from "./agente.contexto";
import { DIAS, MESES, buscarCursoPorNombre, formatearFecha, formatearMonto, nombreCorto, normalizar, parecido } from "./agente.formato";
import type { AlumnoParaAgente, CobrosParaAgente, CursoParaAgente, Herramienta, LecturasDelAgente, ReglaDeAlertaParaAgente } from "./agente.herramientas";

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

// Los cursos entre los que busca esta cuenta: el profesor, solo los suyos (activos); administración y secretaría, los del ciclo activo
// también inactivos (un curso inactivo existe y puede tener alumnos todavía).
async function cursosQueVe(profesorId: string | undefined, lecturas: LecturasDelAgente): Promise<CursoParaAgente[]> {
  if (profesorId) return lecturas.cursosDelProfesor(profesorId);
  return lecturas.cursosDelCicloActivoConInactivos ? lecturas.cursosDelCicloActivoConInactivos() : lecturas.cursosDelCicloActivo();
}
const ayudaDeCursos = (esProfesor: boolean) => (esProfesor ? 'Preguntame "cuáles son mis cursos" para ver la lista.' : 'Preguntame "qué cursos hay" para ver la lista.');

// "A", "A y B", "A, B y C".
export function enumerar(items: string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

const cursos: Herramienta = {
  nombre: "cursos",
  descripcion: "Cursos del ciclo activo con sus alumnos activos, y el total de alumnos del instituto. Para cuántos alumnos tiene cada curso, usá alumnos_por_curso.",
  roles: ["admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  async ejecutar(_ctx, _args, lecturas) {
    const [todos, alumnos, cicloAnio] = await Promise.all([cursosQueVe(undefined, lecturas), lecturas.alumnos(), lecturas.anioDelCicloActivo ? lecturas.anioDelCicloActivo() : Promise.resolve(null)]);
    const activos = alumnos.filter((a) => a.estado === "activo");
    const porCurso = new Map<string, number>();
    for (const a of activos) if (a.cursoId) porCurso.set(a.cursoId, (porCurso.get(a.cursoId) ?? 0) + 1);
    const cantidad = (c: CursoParaAgente) => porCurso.get(c.id) ?? 0;
    const delCurso = todos.filter((c) => c.estado !== "inactivo").sort((a, b) => `${a.nivel} ${a.nombre}`.localeCompare(`${b.nivel} ${b.nombre}`));
    const inactivos = todos.filter((c) => c.estado === "inactivo" && cantidad(c) > 0).map((c) => ({ nombre: c.nombre, cantidadAlumnos: cantidad(c) }));
    // Frase armada: la que el modelo repite («90 son activos, 88 en cursos activos»: no los mezcla).
    const enCursosActivos = delCurso.reduce((t, c) => t + cantidad(c), 0);
    const etiqueta = etiquetadorDeCursos(delCurso);
    const enInactivos = inactivos.reduce((t, c) => t + c.cantidadAlumnos, 0);
    const resumen = `Hay ${activos.length} alumnos activos: ${enCursosActivos} en cursos activos${enInactivos > 0 ? ` y ${enInactivos} en cursos inactivos` : ""}. Hay ${delCurso.length} cursos activos.`;
    return {
      datos: {
        cicloAnio,
        resumen,
        cantidadCursosActivos: delCurso.length,
        cantidadAlumnosActivos: activos.length,
        cantidadAlumnosEnCursosActivos: delCurso.reduce((t, c) => t + cantidad(c), 0),
        // Dos cursos con el mismo nombre se distinguen con su horario, igual que en alumnos_por_curso.
        cursos: delCurso.map((c) => ({ nombre: etiqueta({ nombre: c.nombre, horario: horarioDeCurso(c.horarios) }), nivel: c.nivel, cantidadAlumnos: cantidad(c) })),
        // Solo los inactivos que todavía tienen alumnos activos adentro.
        cursosInactivos: inactivos,
        // Ya armado, para que al listar los cursos no se pierdan los inactivos con alumnos (el modelo lo suma tal cual).
        ...(inactivos.length > 0 ? { aviso: `También hay cursos inactivos con alumnos: ${enumerar(inactivos.map((c) => `${c.nombre} (${c.cantidadAlumnos})`))}.` } : {}),
      },
    };
  },
};

// ---- Alumnos por curso: la respuesta la arma el servidor (respondeLiteral) ----

const DIAS_EN_ORDEN = Object.keys(DIAS);
const capitalizada = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// «Martes y Jueves 16:50»: los días con la misma hora de inicio van juntos; si hay horas distintas, un grupo por hora separado con « / ».
export function horarioDeCurso(horarios: CursoParaAgente["horarios"]): string {
  const porHora = new Map<string, string[]>();
  for (const h of horarios) porHora.set(h.horaInicio, [...(porHora.get(h.horaInicio) ?? []), h.diaSemana]);
  return [...porHora.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hora, dias]) => `${enumerar([...new Set(dias)].sort((a, b) => DIAS_EN_ORDEN.indexOf(a) - DIAS_EN_ORDEN.indexOf(b)).map((d) => capitalizada(DIAS[d] ?? d)))} ${hora}`)
    .join(" / ");
}

export const MAX_CARACTERES_DE_LISTA = 1500;

// Cómo se nombra un curso en lo que arma el servidor: dos cursos con el mismo nombre (sin mirar mayúsculas ni tildes) se distinguen con su
// horario (« — Martes y Jueves 16:50»), salvo que el nombre ya lo traiga. Lo usan alumnos_por_curso y deuda_por_curso: así el modelo
// nunca tiene que agregar el horario por su cuenta (y el verificador no descarta una hora que sí salió de la herramienta).
export function etiquetadorDeCursos(cursos: { nombre: string }[]): (c: { nombre: string; horario: string }) => string {
  const repetidos = new Map<string, number>();
  for (const c of cursos) repetidos.set(normalizar(c.nombre), (repetidos.get(normalizar(c.nombre)) ?? 0) + 1);
  return (c) => (c.horario && (repetidos.get(normalizar(c.nombre)) ?? 0) > 1 && !normalizar(c.nombre).includes(normalizar(c.horario)) ? `${c.nombre} — ${c.horario}` : c.nombre);
}

// El texto de «alumnos por curso»: de más a menos alumnos (desempate por nombre), con los inactivos que todavía tienen alumnos al final.
// Dos cursos con el mismo nombre se distinguen con su horario (« — Martes y Jueves 16:50»), salvo que el nombre ya lo traiga.
// Entra en `maximo` caracteres: si la lista es más larga se corta y se dice cuántos cursos faltan.
export function textoDeAlumnosPorCurso(o: { anio: number | null; cursos: { nombre: string; horario: string; cantidad: number }[]; inactivos: { nombre: string; cantidad: number }[]; maximo?: number }): string {
  const maximo = o.maximo ?? MAX_CARACTERES_DE_LISTA;
  const ordenados = [...o.cursos].sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre));
  const total = ordenados.reduce((t, c) => t + c.cantidad, 0);
  const cabecera = `${o.anio === null ? "Ciclo activo" : `Ciclo ${o.anio}`}: ${plural(ordenados.length, "curso activo", "cursos activos")} con ${plural(total, "alumno", "alumnos")}.`;
  const inactivos = [...o.inactivos].sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre));
  const cola = inactivos.length > 0 ? `\nCursos inactivos con alumnos: ${inactivos.map((c) => `${c.nombre}: ${c.cantidad}`).join(", ")}.` : "";
  const etiqueta = etiquetadorDeCursos(ordenados);
  const filas = ordenados.map((c) => `${etiqueta(c)}: ${c.cantidad}`);
  const corte = (n: number) => `\n… y ${plural(n, "curso más", "cursos más")} (la lista completa está en la pantalla Cursos).`;
  const completo = [cabecera, ...filas].join("\n") + cola;
  if (completo.length <= maximo) return completo;
  let mostradas = filas.length;
  while (mostradas > 0 && [cabecera, ...filas.slice(0, mostradas)].join("\n").length + corte(filas.length - mostradas).length + cola.length > maximo) mostradas--;
  return [cabecera, ...filas.slice(0, mostradas)].join("\n") + corte(filas.length - mostradas) + cola;
}

const alumnosPorCurso: Herramienta = {
  nombre: "alumnos_por_curso",
  descripcion: "Cantidad de alumnos activos de cada curso activo. La respuesta ya viene armada.",
  roles: ["admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  respondeLiteral: true,
  async ejecutar(_ctx, _args, lecturas) {
    const [todos, alumnos, anio] = await Promise.all([cursosQueVe(undefined, lecturas), lecturas.alumnos(), lecturas.anioDelCicloActivo ? lecturas.anioDelCicloActivo() : Promise.resolve(null)]);
    if (anio === null && todos.length === 0) return { datos: { respuesta: "No hay un ciclo activo." } };
    const porCurso = new Map<string, number>();
    for (const a of alumnos) if (a.estado === "activo" && a.cursoId) porCurso.set(a.cursoId, (porCurso.get(a.cursoId) ?? 0) + 1);
    const cantidad = (c: CursoParaAgente) => porCurso.get(c.id) ?? 0;
    const respuesta = textoDeAlumnosPorCurso({
      anio,
      cursos: todos.filter((c) => c.estado !== "inactivo").map((c) => ({ nombre: c.nombre, horario: horarioDeCurso(c.horarios), cantidad: cantidad(c) })),
      inactivos: todos.filter((c) => c.estado === "inactivo" && cantidad(c) > 0).map((c) => ({ nombre: c.nombre, cantidad: cantidad(c) })),
    });
    return { datos: { respuesta } };
  },
};

// El curso que pidió la persona: el profesor con un solo curso no tiene que decirlo; con «» y varios se le pregunta de cuál. Devuelve el curso o el
// `decir` a contestar tal cual. `unParecido`: un único curso parecido («kits» por «Kids») se toma como el pedido (notas); sin él se pregunta «¿Te referís a Kids 2?» (asistencia: no se muestra la de otro curso por parecerse).
export function cursoDelPedido(pedido: unknown, disponibles: CursoParaAgente[], esProfesor: boolean, unParecido = true): { curso: CursoParaAgente; inactivo: boolean } | { decir: string } {
  if (disponibles.length === 0) return { decir: "No encontré ese curso." };
  const texto = normalizar(typeof pedido === "string" ? pedido : "");
  if (texto === "") {
    const activos = disponibles.filter((c) => c.estado !== "inactivo");
    if (activos.length === 1) return { curso: activos[0]!, inactivo: false };
    const nombres = activos.map((c) => c.nombre);
    const mostrados = nombres.slice(0, 5);
    return { decir: `¿De qué curso? ${esProfesor ? "Tenés" : "Hay"}: ${lista(mostrados)}${nombres.length > mostrados.length ? " y otros" : ""}.` };
  }
  const buscado = buscarCursoPorNombre(texto, disponibles, ayudaDeCursos(esProfesor), unParecido);
  return buscado.ok ? { curso: buscado.curso, inactivo: buscado.inactivo } : { decir: buscado.decir };
}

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
    const disponibles = await cursosQueVe(esProfesor ? ctx.profesorId : undefined, lecturas);
    const buscado = buscarCursoPorNombre(String(args.curso), disponibles, ayudaDeCursos(esProfesor));
    if (!buscado.ok) return { datos: { decir: buscado.decir } };
    const curso = buscado.curso;
    const alumnos = (await lecturas.alumnosDelCurso(curso.id, esProfesor ? ctx.profesorId : undefined)).sort((a, b) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`));
    const listados = alumnos.slice(0, MAX_ALUMNOS_LISTADOS);
    // Cada alumno listado recibe una clave para seguir con sus datos (cuotas y horario solo administración y secretaría; asistencia,
    // notas y observaciones también el profesor, de sus alumnos).
    const conClave = asignarClaves(ctx.alumnos, listados);
    return {
      alumnos: conClave,
      datos: {
        curso: curso.nombre,
        ...(buscado.inactivo ? { estado: "inactivo", nota: `El curso ${curso.nombre} está inactivo.` } : {}),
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
    const disponibles = await cursosQueVe(esProfesor ? ctx.profesorId : undefined, lecturas);
    const elegido = cursoDelPedido(args.curso, disponibles, esProfesor);
    if ("decir" in elegido) return { datos: { decir: elegido.decir } };
    const { curso, inactivo } = elegido;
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
      return { datos: { curso: curso.nombre, ...(inactivo ? { estado: "inactivo", nota: `El curso ${curso.nombre} está inactivo.` } : {}), cantidadEvaluaciones: evaluaciones.length, evaluaciones: filas, ...(evaluaciones.length > listadas.length ? { hayMas: true } : {}) } };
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
        ...(inactivo ? { estado: "inactivo", nota: `El curso ${curso.nombre} está inactivo.` } : {}),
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

// La fecha que dijo la persona como día de calendario (medianoche UTC, como se guardan): «hoy», «ayer», «anteayer», AAAA-MM-DD o DD/MM[/AAAA]
// (sin año, el actual). Siempre en hora de Argentina. "" = sin fecha (null); algo que no se entiende o no existe = "invalida".
export function interpretarFecha(texto: unknown, ahora: Date): Date | null | "invalida" {
  const t = normalizar(typeof texto === "string" ? texto : "").replace(/\s+/g, " ");
  if (t === "") return null;
  const hoy = hoyISOEnArgentina(ahora).split("-").map(Number) as [number, number, number];
  const haceDias = (n: number) => new Date(Date.UTC(hoy[0], hoy[1] - 1, hoy[2] - n));
  if (t === "hoy") return haceDias(0);
  if (t === "ayer") return haceDias(1);
  if (t === "anteayer" || t === "antes de ayer") return haceDias(2);
  let anio: number, mes: number, dia: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const local = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2}|\d{4}))?$/.exec(t);
  if (iso) [anio, mes, dia] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (local) [dia, mes, anio] = [Number(local[1]), Number(local[2]), local[3] ? (local[3].length === 2 ? 2000 + Number(local[3]) : Number(local[3])) : hoy[0]];
  else return "invalida";
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia ? d : "invalida";
}

const asistenciaDelCurso: Herramienta = {
  nombre: "asistencia_del_curso",
  descripcion: "Quién faltó, llegó tarde o vino a un curso en una fecha (sin motivos). Pasá \"\" en lo que no dijeron.",
  roles: ["profesor", "admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  parametros: {
    curso: { type: "string", description: "Curso, por ejemplo Kids 2 (\"\" si tiene uno solo)" },
    fecha: { type: "string", description: "hoy, ayer, DD/MM o AAAA-MM-DD (\"\" = la última con asistencia)" },
  },
  validar(args) {
    for (const k of ["curso", "fecha"]) if (args[k] !== undefined && (typeof args[k] !== "string" || (args[k] as string).length > 40)) return `${k}: texto de hasta 40 letras.`;
    return null;
  },
  async ejecutar(ctx, args, lecturas) {
    const esProfesor = ctx.rol === "profesor";
    if (esProfesor && !ctx.profesorId) throw new AuthorizationError("Falta la ficha del profesor");
    if (!lecturas.asistenciaDelCurso) return { datos: { decir: "Por ahora no puedo consultar eso." } };
    const fecha = interpretarFecha(args.fecha, lecturas.ahora());
    if (fecha === "invalida") return { datos: { decir: "No entendí la fecha. Decime «hoy», «ayer» o un día como 15/12." } };
    // Un profesor solo encuentra entre sus cursos; el service vuelve a comprobar que el curso sea suyo.
    const disponibles = await cursosQueVe(esProfesor ? ctx.profesorId : undefined, lecturas);
    const elegido = cursoDelPedido(args.curso, disponibles, esProfesor, false);
    if ("decir" in elegido) return { datos: { decir: elegido.decir } };
    const { curso, inactivo } = elegido;
    const profesorId = esProfesor ? ctx.profesorId : undefined;
    const dia = await lecturas.asistenciaDelCurso(curso.id, fecha, { rol: ctx.rol, profesorId });
    if (dia.fecha === null) return { datos: { decir: `No hay asistencia cargada de ${curso.nombre}.` } };
    const cuando = formatearFecha(dia.fecha);
    const estadoDelCurso = inactivo ? { estado: "inactivo", nota: `El curso ${curso.nombre} está inactivo.` } : {};
    if (dia.sinClases) return { datos: { curso: curso.nombre, ...estadoDelCurso, fecha: cuando, sinClases: true, ...(dia.sinClases.motivo ? { motivo: dia.sinClases.motivo } : {}) } };
    // Solo la nómina actual (alumnos activos): el mismo criterio que alumnos_del_curso y las notas.
    const alumnos = new Map((await lecturas.alumnosDelCurso(curso.id, profesorId)).map((a) => [a.id, a]));
    const registros = dia.registros.filter((r) => alumnos.has(r.alumnoId));
    if (registros.length === 0) return { datos: { decir: `No hay asistencia cargada de ${curso.nombre} el ${cuando}.` } };
    const nombreDe = (id: string) => nombreCorto(alumnos.get(id)!.nombre, alumnos.get(id)!.apellido);
    const de = (estado: string) => registros.filter((r) => r.estado === estado).sort((a, b) => nombreDe(a.alumnoId).localeCompare(nombreDe(b.alumnoId)));
    return {
      datos: {
        curso: curso.nombre,
        ...estadoDelCurso,
        fecha: cuando,
        cantidadPresentes: de("presente").length,
        cantidadAusentes: de("ausente").length,
        cantidadTardes: de("tarde").length,
        ausentes: de("ausente").map((r) => ({ nombre: nombreDe(r.alumnoId), justificada: r.justificada })),
        tardes: de("tarde").map((r) => nombreDe(r.alumnoId)),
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

// El mes que pidió la persona: «noviembre», «11», «2026-11», «11/2026», «noviembre de 2026», «mes pasado», «este mes». "" = el actual.
// El año por defecto es el actual en Argentina. Devuelve null si no se entiende.
export function interpretarMes(texto: unknown, ahora: Date): { mes: number; anio: number } | null {
  const { mes: mesActual, anio: anioActual } = fechaHoraEnArgentina(ahora);
  const t = normalizar(typeof texto === "string" ? texto : "").replace(/\s+/g, " ");
  if (t === "" || t === "este mes" || t === "actual" || t === "el mes actual" || t === "mes actual") return { mes: mesActual, anio: anioActual };
  if (/^(el )?(mes pasado|mes anterior|ultimo mes)$/.test(t)) return mesAnterior({ mes: mesActual, anio: anioActual });
  const valido = (mes: number, anio: number) => (mes >= 1 && mes <= 12 && anio >= 2000 && anio <= 2100 ? { mes, anio } : null);
  let m = /^(\d{4})[-/](\d{1,2})$/.exec(t);
  if (m) return valido(Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[-/](\d{4})$/.exec(t);
  if (m) return valido(Number(m[1]), Number(m[2]));
  m = /^(\d{1,2})$/.exec(t);
  if (m) return valido(Number(m[1]), anioActual);
  m = /^(?:de |el mes de |mes de )?([a-z]+)(?: (?:de |del )?(\d{4}))?$/.exec(t);
  if (m) {
    const nombre = m[1] === "setiembre" ? "septiembre" : m[1]!;
    const indice = MESES.indexOf(nombre);
    return indice >= 0 ? valido(indice + 1, m[2] ? Number(m[2]) : anioActual) : null;
  }
  return null;
}

// Los meses que nombra la pregunta de la persona (el modelo no elige un mes que ella no dijo). «este mes», «del mes», «mes actual» y
// «hoy» = el actual; «mes pasado» / «mes anterior» = el anterior; un nombre de mes (con su año si lo trae) = ese. Sin nada: vacío.
export function mesesDeLaPregunta(pregunta: string, ahora: Date): { mes: number; anio: number }[] {
  const { mes, anio } = fechaHoraEnArgentina(ahora);
  const actual = { mes, anio };
  const t = normalizar(pregunta).replace(/\s+/g, " ");
  const meses: { mes: number; anio: number }[] = [];
  const sumar = (m: { mes: number; anio: number }) => {
    if (!meses.some((x) => x.mes === m.mes && x.anio === m.anio)) meses.push(m);
  };
  if (/\b(este mes|del mes|mes actual|en el mes|hoy)\b/.test(t)) sumar(actual);
  if (/\b(mes pasado|mes anterior|ultimo mes)\b/.test(t)) sumar(mesAnterior(actual));
  if (/\b(mes que viene|proximo mes|mes siguiente)\b/.test(t)) sumar(actual.mes === 12 ? { mes: 1, anio: actual.anio + 1 } : { mes: actual.mes + 1, anio: actual.anio });
  for (const m of t.matchAll(/\b(\d{4})-(\d{1,2})\b/g)) if (Number(m[2]) >= 1 && Number(m[2]) <= 12) sumar({ mes: Number(m[2]), anio: Number(m[1]) });
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{4})\b/g)) if (Number(m[1]) >= 1 && Number(m[1]) <= 12) sumar({ mes: Number(m[1]), anio: Number(m[2]) });
  for (const m of t.matchAll(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\b(?: (?:de |del )?(\d{4}))?/g)) {
    const indice = MESES.indexOf(m[1] === "setiembre" ? "septiembre" : m[1]!);
    if (indice >= 0) sumar({ mes: indice + 1, anio: m[2] ? Number(m[2]) : anio });
  }
  return meses;
}

const igualMes = (a: { mes: number; anio: number }, b: { mes: number; anio: number }) => a.mes === b.mes && a.anio === b.anio;
const orden = (m: { mes: number; anio: number }) => m.anio * 12 + m.mes;

export const mesAnterior = (m: { mes: number; anio: number }) => (m.mes === 1 ? { mes: 12, anio: m.anio - 1 } : { mes: m.mes - 1, anio: m.anio });
const esFuturo = (m: { mes: number; anio: number }, ahora: Date) => {
  const hoy = fechaHoraEnArgentina(ahora);
  return m.anio * 12 + m.mes > hoy.anio * 12 + hoy.mes;
};
const esAfirmativo = (v: unknown) => ["si", "true", "1", "comparar"].includes(normalizar(String(v ?? "")));

// Lo del mes pedido (sin lo «en total», que es la deuda de hoy). «Cobrado en el mes» = pagos con `fechaPago` dentro de ese mes.
export function totalesDelMes(cobros: CobrosParaAgente, mes: number, anio: number) {
  const delMes = cobros.cuotas.filter((c) => c.mes === mes && c.anio === anio);
  const pagosDelMes = cobros.pagos.filter((p) => p.fechaPago.getUTCMonth() + 1 === mes && p.fechaPago.getUTCFullYear() === anio);
  const total = (xs: { montoFinal: number }[]) => xs.reduce((t, c) => t + c.montoFinal, 0);
  const cobrado = pagosDelMes.reduce((t, p) => t + p.monto, 0);
  return {
    cobrado,
    campos: {
      mes: `${MESES[mes - 1]} ${anio}`,
      cantidadCuotasDelMes: delMes.length,
      cantidadPagadasDelMes: delMes.filter((c) => c.estado === "pagada").length,
      cantidadPendientesDelMes: delMes.filter((c) => c.estado === "pendiente").length,
      cantidadVencidasDelMes: delMes.filter((c) => c.estado === "vencida").length,
      cantidadPagosDelMes: pagosDelMes.length,
      totalCobradoEnElMes: formatearMonto(cobrado),
      totalDeCuotasDelMes: formatearMonto(total(delMes)),
    },
  };
}

export const textoDeDiferencia = (actual: number, anterior: number) => (actual === anterior ? "igual" : `${formatearMonto(Math.abs(actual - anterior))} ${actual > anterior ? "más" : "menos"}`);

const resumenCobrosDelMes: Herramienta = {
  nombre: "resumen_cobros_mes",
  descripcion: "Totales de cuotas de un mes (cobrado, pendiente, vencido), la deuda vencida de hoy y cuántos alumnos deben; puede comparar con el mes anterior. Sin nombres.",
  roles: ["admin", "secretario"],
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: false,
  parametros: {
    mes: { type: "string", description: 'Mes: nombre, número, 2026-11 o "mes pasado" ("" = el actual)' },
    comparar: { type: "string", description: '"si" para sumar el mes anterior y la diferencia de lo cobrado ("" = no)' },
  },
  validar(args) {
    for (const k of ["mes", "comparar"]) if (args[k] !== undefined && (typeof args[k] !== "string" || (args[k] as string).length > 30)) return `${k}: texto de hasta 30 letras.`;
    return null;
  },
  async ejecutar(ctx, args, lecturas) {
    const ahora = lecturas.ahora();
    let pedido = interpretarMes(args.mes, ahora);
    let comparar = esAfirmativo(args.comparar);
    // El mes sale de la pregunta (como el período de las notas): el que propuso el modelo vale solo si la persona lo nombró. Si no nombró
    // ninguno, es el actual; si nombró dos (este mes y el pasado), se pide el más nuevo comparado con el anterior.
    if (ctx.pregunta !== undefined) {
      const dichos = mesesDeLaPregunta(ctx.pregunta, ahora);
      if (dichos.length === 0) pedido = interpretarMes("", ahora);
      else if (dichos.length === 1) pedido = dichos[0]!;
      else {
        const masNuevo = dichos.reduce((a, b) => (orden(b) > orden(a) ? b : a));
        // «Este mes comparado con el mes pasado»: siempre el más nuevo contra el anterior, mande lo que mande el modelo (pedía «mes pasado»
        // y comparaba noviembre con octubre).
        if (dichos.some((d) => igualMes(d, mesAnterior(masNuevo)))) {
          pedido = masNuevo;
          comparar = true;
        } else if (!pedido || !dichos.some((d) => igualMes(d, pedido!))) pedido = masNuevo;
      }
    }
    if (!pedido) return { datos: { decir: "No entendí de qué mes. Decime el nombre, por ejemplo «noviembre»." } };
    if (esFuturo(pedido, ahora)) return { datos: { decir: "Ese mes todavía no llegó." } };
    const cobros = await lecturas.cobros();
    const vencidas = cobros.cuotas.filter((c) => c.estado === "vencida");
    const actual = totalesDelMes(cobros, pedido.mes, pedido.anio);
    const comparado = comparar ? totalesDelMes(cobros, mesAnterior(pedido).mes, mesAnterior(pedido).anio) : null;
    return {
      datos: {
        ...actual.campos,
        cantidadCuotasVencidasEnTotal: vencidas.length,
        totalVencidoEnTotal: formatearMonto(vencidas.reduce((t, c) => t + c.montoFinal, 0)),
        // Alumnos distintos con al menos una cuota vencida (sin nombres).
        cantidadAlumnosConDeuda: new Set(vencidas.map((c) => c.alumnoId)).size,
        ...(comparado ? { mesAnterior: { ...comparado.campos, diferenciaCobrado: textoDeDiferencia(actual.cobrado, comparado.cobrado) } } : {}),
      },
    };
  },
};

// ---- Rankings del instituto (administración y secretaría; solo lectura) ----

export const CANTIDAD_POR_DEFECTO = 5;
export const DIAS_POR_DEFECTO = 30;

// Un entero dentro de un rango, como número o como texto; "" o ausente = el valor por defecto; algo que no sirve = null.
export function enteroEnRango(valor: unknown, porDefecto: number, minimo: number, maximo: number): number | null {
  if (valor === undefined || valor === null || (typeof valor === "string" && valor.trim() === "")) return porDefecto;
  const n = typeof valor === "number" ? valor : typeof valor === "string" && /^\d{1,4}$/.test(valor.trim()) ? Number(valor.trim()) : NaN;
  return Number.isInteger(n) && n >= minimo && n <= maximo ? n : null;
}

const nombreCompleto = (a: { nombre: string; apellido: string }) => `${a.nombre.trim()} ${a.apellido.trim()}`.trim();
const nombreDeCurso = (cursos: CursoParaAgente[], id: string | undefined) => cursos.find((c) => c.id === id)?.nombre ?? "sin curso";
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export interface FilaDeDeuda {
  alumno: AlumnoParaAgente;
  curso: string;
  cantidadCuotasVencidas: number;
  total: number;
  meses: string[];
}

// Alumnos activos del ciclo activo (su curso actual es de ese ciclo) con cuotas vencidas, de más a menos monto vencido; desempate: más
// cuotas y después el nombre. `totalConDeuda` cuenta a todos los que deben, no solo a los que se muestran.
export function rankingDeDeuda(o: { alumnos: AlumnoParaAgente[]; cursos: CursoParaAgente[]; cuotas: CobrosParaAgente["cuotas"]; cantidad: number }): { totalConDeuda: number; filas: FilaDeDeuda[] } {
  const cursoIds = new Set(o.cursos.map((c) => c.id));
  const delCiclo = new Map(o.alumnos.filter((a) => a.estado === "activo" && a.cursoId && cursoIds.has(a.cursoId)).map((a) => [a.id, a]));
  const porAlumno = new Map<string, CobrosParaAgente["cuotas"]>();
  for (const c of o.cuotas) {
    if (c.estado !== "vencida" || !delCiclo.has(c.alumnoId)) continue;
    porAlumno.set(c.alumnoId, [...(porAlumno.get(c.alumnoId) ?? []), c]);
  }
  const filas = [...porAlumno.entries()].map(([id, cuotas]): FilaDeDeuda => {
    const alumno = delCiclo.get(id)!;
    const ordenadas = [...cuotas].sort((a, b) => a.anio * 12 + a.mes - (b.anio * 12 + b.mes));
    return { alumno, curso: nombreDeCurso(o.cursos, alumno.cursoId), cantidadCuotasVencidas: cuotas.length, total: cuotas.reduce((t, c) => t + c.montoFinal, 0), meses: ordenadas.map((c) => `${MESES[c.mes - 1]} ${c.anio}`) };
  });
  filas.sort((a, b) => b.total - a.total || b.cantidadCuotasVencidas - a.cantidadCuotasVencidas || nombreCompleto(a.alumno).localeCompare(nombreCompleto(b.alumno)));
  return { totalConDeuda: filas.length, filas: filas.slice(0, o.cantidad) };
}

export function resumenDeDeuda(filas: FilaDeDeuda[]): string {
  const cabecera = filas.length === 1 ? "El alumno con más deuda" : `Los ${filas.length} alumnos con más deuda`;
  return `${cabecera}: ${filas.map((f) => `${nombreCompleto(f.alumno)} (${f.curso}) ${formatearMonto(f.total)} en ${plural(f.cantidadCuotasVencidas, "cuota", "cuotas")}`).join("; ")}.`;
}

export interface FilaDeFaltas {
  alumno: AlumnoParaAgente;
  curso: string;
  cantidadFaltas: number;
  cantidadJustificadas: number;
}

// Ausencias de alumnos activos del ciclo activo, en cursos de ese ciclo, de más a menos faltas (desempate: el nombre).
export function rankingDeFaltas(o: { alumnos: AlumnoParaAgente[]; cursos: CursoParaAgente[]; ausencias: { alumnoId: string; cursoId: string; justificada: boolean }[]; cantidad: number }): { totalConFaltas: number; filas: FilaDeFaltas[] } {
  const cursoIds = new Set(o.cursos.map((c) => c.id));
  const activos = new Map(o.alumnos.filter((a) => a.estado === "activo").map((a) => [a.id, a]));
  const porAlumno = new Map<string, FilaDeFaltas>();
  for (const f of o.ausencias) {
    const alumno = activos.get(f.alumnoId);
    if (!alumno || !cursoIds.has(f.cursoId)) continue;
    const fila = porAlumno.get(f.alumnoId) ?? { alumno, curso: nombreDeCurso(o.cursos, f.cursoId), cantidadFaltas: 0, cantidadJustificadas: 0 };
    fila.cantidadFaltas += 1;
    if (f.justificada) fila.cantidadJustificadas += 1;
    porAlumno.set(f.alumnoId, fila);
  }
  const filas = [...porAlumno.values()].sort((a, b) => b.cantidadFaltas - a.cantidadFaltas || nombreCompleto(a.alumno).localeCompare(nombreCompleto(b.alumno)));
  return { totalConFaltas: filas.length, filas: filas.slice(0, o.cantidad) };
}

export function resumenDeFaltas(filas: FilaDeFaltas[], dias: number): string {
  const una = (f: FilaDeFaltas) => `${nombreCompleto(f.alumno)} (${f.curso}) ${plural(f.cantidadFaltas, "falta", "faltas")}${f.cantidadJustificadas > 0 ? ` (${plural(f.cantidadJustificadas, "justificada", "justificadas")})` : ""}`;
  return `En los últimos ${dias} días, ${filas.length === 1 ? "el que más faltó" : "los que más faltaron"}: ${filas.map(una).join("; ")}.`;
}

const validarCantidad = (args: Record<string, unknown>) => (enteroEnRango(args.cantidad, CANTIDAD_POR_DEFECTO, 1, 10) === null ? "cantidad: un número de 1 a 10." : null);

const alumnosConMasDeuda: Herramienta = {
  nombre: "alumnos_con_mas_deuda",
  descripcion: "Ranking de los alumnos que más deben (cuotas vencidas), con curso, monto y meses.",
  roles: ["admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  parametros: { cantidad: { type: "string", description: '1 a 10 alumnos ("" = 5)' } },
  validar: (args) => validarCantidad(args),
  async ejecutar(ctx, args, lecturas) {
    const cantidad = enteroEnRango(args.cantidad, CANTIDAD_POR_DEFECTO, 1, 10) ?? CANTIDAD_POR_DEFECTO;
    const [alumnos, cursos, { cuotas }] = await Promise.all([lecturas.alumnos(), cursosQueVe(undefined, lecturas), lecturas.cobros()]);
    const { totalConDeuda, filas } = rankingDeDeuda({ alumnos, cursos, cuotas, cantidad });
    if (filas.length === 0) return { datos: { decir: "No hay alumnos con cuotas vencidas." } };
    // Cada alumno del ranking recibe su clave: así «¿y sus cuotas?» o «abrime su legajo» siguen con él.
    const conClave = asignarClaves(ctx.alumnos, filas.map((f) => ({ id: f.alumno.id, nombre: f.alumno.nombre })));
    return {
      alumnos: conClave,
      datos: {
        cantidadAlumnosConDeuda: totalConDeuda,
        resumen: resumenDeDeuda(filas),
        alumnos: filas.map((f) => ({
          alumno: conClave.find((c) => c.id === f.alumno.id)!.clave,
          nombre: nombreCompleto(f.alumno),
          curso: f.curso,
          cantidadCuotasVencidas: f.cantidadCuotasVencidas,
          totalVencido: formatearMonto(f.total),
          meses: f.meses,
        })),
      },
    };
  },
};

const alumnosConMasFaltas: Herramienta = {
  nombre: "alumnos_con_mas_faltas",
  descripcion: "Ranking de los alumnos con más ausencias en los últimos días, con curso y cuántas fueron justificadas.",
  roles: ["admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  parametros: {
    cantidad: { type: "string", description: '1 a 10 alumnos ("" = 5)' },
    dias: { type: "string", description: '7 a 120 días hacia atrás ("" = 30)' },
  },
  validar(args) {
    return validarCantidad(args) ?? (enteroEnRango(args.dias, DIAS_POR_DEFECTO, 7, 120) === null ? "dias: un número de 7 a 120." : null);
  },
  async ejecutar(ctx, args, lecturas) {
    if (!lecturas.ausenciasEntre) return { datos: { decir: "Por ahora no puedo consultar eso." } };
    const cantidad = enteroEnRango(args.cantidad, CANTIDAD_POR_DEFECTO, 1, 10) ?? CANTIDAD_POR_DEFECTO;
    const dias = enteroEnRango(args.dias, DIAS_POR_DEFECTO, 7, 120) ?? DIAS_POR_DEFECTO;
    const hoy = new Date(`${hoyISOEnArgentina(lecturas.ahora())}T00:00:00.000Z`);
    const desde = new Date(hoy.getTime() - (dias - 1) * 86_400_000);
    const [alumnos, cursos, ausencias] = await Promise.all([lecturas.alumnos(), cursosQueVe(undefined, lecturas), lecturas.ausenciasEntre(desde, hoy)]);
    const { totalConFaltas, filas } = rankingDeFaltas({ alumnos, cursos, ausencias, cantidad });
    if (filas.length === 0) return { datos: { decir: `No hubo faltas en los últimos ${dias} días.` } };
    const conClave = asignarClaves(ctx.alumnos, filas.map((f) => ({ id: f.alumno.id, nombre: f.alumno.nombre })));
    return {
      alumnos: conClave,
      datos: {
        cantidadAlumnosConFaltas: totalConFaltas,
        resumen: resumenDeFaltas(filas, dias),
        alumnos: filas.map((f) => ({
          alumno: conClave.find((c) => c.id === f.alumno.id)!.clave,
          nombre: nombreCompleto(f.alumno),
          curso: f.curso,
          cantidadFaltas: f.cantidadFaltas,
          cantidadJustificadas: f.cantidadJustificadas,
        })),
      },
    };
  },
};

// ---- Alumnos en alerta (Automatizaciones) y deuda por curso ----

const MAX_ALERTAS_LISTADAS = 15;
type ReglaCorta = ReglaDeAlertaParaAgente;
const ETIQUETA_DE_REGLA: Record<ReglaCorta, string> = { riesgo: "en riesgo", deuda: "deuda", faltas: "faltas seguidas", evaluacion: "evaluación sin notas" };

// «deuda», «faltas seguidas», «en riesgo», «evaluaciones»…; "" = todas (null). Algo que no se entiende = "invalida".
export function interpretarReglaDeAlerta(texto: unknown): ReglaCorta | null | "invalida" {
  const t = normalizar(typeof texto === "string" ? texto : "");
  if (t === "" || t === "todas" || t === "todo") return null;
  if (/deud|cuota|mora/.test(t)) return "deuda";
  if (/falt|inasist|ausen/.test(t)) return "faltas";
  if (/riesgo/.test(t)) return "riesgo";
  if (/evalua|nota|examen/.test(t)) return "evaluacion";
  return "invalida";
}

export interface FilaDeAlerta {
  alumnoId: string;
  regla: "riesgo" | "deuda" | "faltas";
  cursoId: string | undefined;
  nivel: number;
  desde: Date;
}

// Primero «en riesgo»; después deuda y faltas por nivel descendente (desempate: deuda antes que faltas y el más antiguo primero).
export function ordenarAlertas(filas: FilaDeAlerta[], nombreDe: (alumnoId: string) => string): FilaDeAlerta[] {
  const peso = (r: FilaDeAlerta["regla"]) => (r === "riesgo" ? 0 : r === "deuda" ? 1 : 2);
  return [...filas].sort((a, b) => {
    if ((a.regla === "riesgo") !== (b.regla === "riesgo")) return a.regla === "riesgo" ? -1 : 1;
    return (a.regla === "riesgo" ? 0 : b.nivel - a.nivel) || peso(a.regla) - peso(b.regla) || a.desde.getTime() - b.desde.getTime() || nombreDe(a.alumnoId).localeCompare(nombreDe(b.alumnoId));
  });
}

export function resumenDeAlertas(o: { alumnos: number; riesgo: number; deuda: number; faltas: number; evaluaciones: number | null; apagadas: string[] }): string {
  const partes: string[] = [];
  if (o.alumnos === 0) partes.push("No hay alumnos en alerta ahora.");
  else partes.push(`Hay ${plural(o.alumnos, "alumno", "alumnos")} en alerta: ${o.riesgo} en riesgo, ${o.deuda} con deuda y ${o.faltas} con faltas seguidas.`);
  if (o.evaluaciones !== null) partes.push(o.evaluaciones === 0 ? "No hay evaluaciones sin notas." : `Hay ${plural(o.evaluaciones, "evaluación", "evaluaciones")} sin notas.`);
  for (const a of o.apagadas) partes.push(`La regla «${a}» está apagada.`);
  return partes.join(" ");
}

const alumnosEnAlerta: Herramienta = {
  nombre: "alumnos_en_alerta",
  descripcion: "Alumnos en alerta de Automatizaciones (deuda, faltas seguidas, en riesgo) y evaluaciones sin notas, con curso y desde cuándo.",
  roles: ["admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  parametros: { regla: { type: "string", description: 'deuda, faltas, riesgo o evaluacion ("" = todas)' } },
  validar: (args) => (args.regla !== undefined && (typeof args.regla !== "string" || args.regla.length > 40 || interpretarReglaDeAlerta(args.regla) === "invalida") ? "regla: deuda, faltas, riesgo o evaluacion." : null),
  async ejecutar(ctx, args, lecturas) {
    if (!lecturas.alertasAbiertas) return { datos: { decir: "Por ahora no puedo consultar eso." } };
    const pedida = interpretarReglaDeAlerta(args.regla);
    const quiere = (r: ReglaCorta) => pedida === null || pedida === "invalida" || pedida === r;
    const [{ reglas, alertas }, alumnos, cursos] = await Promise.all([lecturas.alertasAbiertas(), lecturas.alumnos(), cursosQueVe(undefined, lecturas)]);
    const apagadas = reglas.filter((r) => !r.activa && quiere(r.regla)).map((r) => r.nombre);
    const delAlumno = new Map(alumnos.map((a) => [a.id, a]));
    const deAlumnos: FilaDeAlerta[] = alertas
      .filter((a) => a.alumnoId && a.regla !== "evaluacion" && quiere(a.regla) && delAlumno.has(a.alumnoId))
      .map((a) => ({ alumnoId: a.alumnoId!, regla: a.regla as FilaDeAlerta["regla"], cursoId: a.cursoId ?? delAlumno.get(a.alumnoId!)?.cursoId, nivel: a.nivel, desde: a.desde }));
    const distintos = (r: FilaDeAlerta["regla"]) => new Set(deAlumnos.filter((f) => f.regla === r).map((f) => f.alumnoId)).size;
    const nombreDe = (id: string) => nombreCompleto(delAlumno.get(id)!);
    const filas = ordenarAlertas(deAlumnos, nombreDe).slice(0, MAX_ALERTAS_LISTADAS);
    const conClave = asignarClaves(ctx.alumnos, [...new Map(filas.map((f) => [f.alumnoId, { id: f.alumnoId, nombre: delAlumno.get(f.alumnoId)!.nombre }])).values()]);

    // Evaluaciones sin notas: nombre de la evaluación y curso, sin alumnos.
    let evaluaciones: { evaluacion: string; curso: string; desde: string }[] | null = null;
    let cantidadEvaluaciones: number | null = null;
    if (quiere("evaluacion")) {
      const abiertas = alertas.filter((a) => a.regla === "evaluacion" && a.evaluacionId);
      cantidadEvaluaciones = abiertas.length;
      evaluaciones = [];
      const porCurso = new Map<string, Awaited<ReturnType<LecturasDelAgente["evaluacionesDelCurso"]>>>();
      for (const a of abiertas.slice(0, MAX_ALERTAS_LISTADAS)) {
        if (a.cursoId && !porCurso.has(a.cursoId)) porCurso.set(a.cursoId, await lecturas.evaluacionesDelCurso(a.cursoId));
        const nombre = porCurso.get(a.cursoId ?? "")?.find((e) => e.id === a.evaluacionId)?.nombre;
        evaluaciones.push({ evaluacion: nombre ?? "evaluación", curso: nombreDeCurso(cursos, a.cursoId), desde: formatearFecha(a.desde) });
      }
    }
    const alumnosEnAlertaAhora = new Set(deAlumnos.map((f) => f.alumnoId)).size;
    return {
      alumnos: conClave,
      datos: {
        resumen: resumenDeAlertas({ alumnos: alumnosEnAlertaAhora, riesgo: distintos("riesgo"), deuda: distintos("deuda"), faltas: distintos("faltas"), evaluaciones: cantidadEvaluaciones, apagadas }),
        cantidadAlumnosEnAlerta: alumnosEnAlertaAhora,
        cantidadEnRiesgo: distintos("riesgo"),
        cantidadConDeuda: distintos("deuda"),
        cantidadConFaltasSeguidas: distintos("faltas"),
        ...(cantidadEvaluaciones !== null ? { cantidadEvaluacionesSinNotas: cantidadEvaluaciones } : {}),
        ...(apagadas.length > 0 ? { reglasApagadas: apagadas } : {}),
        alertas: filas.map((f) => ({
          alumno: conClave.find((c) => c.id === f.alumnoId)!.clave,
          nombre: nombreDe(f.alumnoId),
          curso: nombreDeCurso(cursos, f.cursoId),
          regla: ETIQUETA_DE_REGLA[f.regla],
          // El nivel con nombre de cantidad (el verificador solo acepta cantidades de campos `cantidad…`).
          ...(f.regla === "deuda" ? { cantidadCuotasVencidas: f.nivel } : f.regla === "faltas" ? { cantidadFaltasSeguidas: f.nivel } : {}),
          desde: formatearFecha(f.desde),
        })),
        ...(deAlumnos.length > filas.length ? { hayMas: true } : {}),
        ...(evaluaciones && evaluaciones.length > 0 ? { evaluacionesSinNotas: evaluaciones } : {}),
      },
    };
  },
};

export interface FilaDeCurso {
  curso: string;
  cantidadAlumnos: number;
  cantidadAlDia: number;
  cantidadConDeuda: number;
  porcentajeAlDia: number | null;
  total: number;
}

// Por curso activo con alumnos: cuántos están al día (sin cuotas vencidas) y cuántos deben. Ordenado por alumnos con deuda y monto vencido.
export function deudaPorCurso(o: { alumnos: AlumnoParaAgente[]; cursos: CursoParaAgente[]; cuotas: CobrosParaAgente["cuotas"] }): FilaDeCurso[] {
  const vencidoPorAlumno = new Map<string, number>();
  for (const c of o.cuotas) if (c.estado === "vencida") vencidoPorAlumno.set(c.alumnoId, (vencidoPorAlumno.get(c.alumnoId) ?? 0) + c.montoFinal);
  const filas: FilaDeCurso[] = [];
  const activos = o.cursos.filter((c) => c.estado !== "inactivo");
  const etiqueta = etiquetadorDeCursos(activos);
  for (const curso of activos) {
    const delCurso = o.alumnos.filter((a) => a.estado === "activo" && a.cursoId === curso.id);
    if (delCurso.length === 0) continue;
    const conDeuda = delCurso.filter((a) => vencidoPorAlumno.has(a.id));
    filas.push({
      curso: etiqueta({ nombre: curso.nombre, horario: horarioDeCurso(curso.horarios) }),
      cantidadAlumnos: delCurso.length,
      cantidadAlDia: delCurso.length - conDeuda.length,
      cantidadConDeuda: conDeuda.length,
      porcentajeAlDia: Math.round(((delCurso.length - conDeuda.length) / delCurso.length) * 100),
      total: conDeuda.reduce((t, a) => t + vencidoPorAlumno.get(a.id)!, 0),
    });
  }
  return filas.sort((a, b) => b.cantidadConDeuda - a.cantidadConDeuda || b.total - a.total || a.curso.localeCompare(b.curso));
}

// Cursos con alumnos cuyos alumnos están todos al día, en porcentaje entero (lo calcula el servidor: el modelo no hace cuentas).
export const porcentajeDeCursosAlDia = (filas: FilaDeCurso[]) => (filas.length === 0 ? 0 : Math.round((filas.filter((f) => f.cantidadConDeuda === 0).length / filas.length) * 100));

export function resumenDeDeudaPorCurso(filas: FilaDeCurso[]): string {
  const conDeuda = filas.filter((f) => f.cantidadConDeuda > 0);
  const alDia = filas.length - conDeuda.length;
  const top = conDeuda.slice(0, 5).map((f) => `${f.curso} (${plural(f.cantidadConDeuda, "alumno", "alumnos")} con deuda, ${formatearMonto(f.total)})`);
  const partes: string[] = [];
  partes.push(top.length > 0 ? `Cursos con más deuda: ${top.join("; ")}.` : "Ningún curso tiene alumnos con deuda.");
  if (conDeuda.length > 0 && alDia > 0) partes.push(`${alDia} de ${filas.length} cursos (${porcentajeDeCursosAlDia(filas)}%) ${alDia === 1 ? "tiene" : "tienen"} a todos sus alumnos al día.`);
  return partes.join(" ");
}

const deudaDeCursos: Herramienta = {
  nombre: "deuda_por_curso",
  descripcion: "Por curso activo: cuántos alumnos están al día y cuántos deben (cuotas vencidas), con porcentaje y monto. Sin nombres.",
  roles: ["admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: false,
  async ejecutar(_ctx, _args, lecturas) {
    const [alumnos, cursos, { cuotas }] = await Promise.all([lecturas.alumnos(), cursosQueVe(undefined, lecturas), lecturas.cobros()]);
    const filas = deudaPorCurso({ alumnos, cursos, cuotas });
    if (filas.length === 0) return { datos: { decir: "No hay cursos activos con alumnos." } };
    return {
      datos: {
        resumen: resumenDeDeudaPorCurso(filas),
        cantidadCursosConAlumnos: filas.length,
        cantidadCursosConDeuda: filas.filter((f) => f.cantidadConDeuda > 0).length,
        cantidadCursosAlDia: filas.filter((f) => f.cantidadConDeuda === 0).length,
        porcentajeCursosAlDia: porcentajeDeCursosAlDia(filas),
        cursos: filas.map((f) => ({ curso: f.curso, cantidadAlumnos: f.cantidadAlumnos, cantidadAlDia: f.cantidadAlDia, cantidadConDeuda: f.cantidadConDeuda, porcentajeAlDia: f.porcentajeAlDia, totalVencido: formatearMonto(f.total) })),
      },
    };
  },
};

export const HERRAMIENTAS_DEL_EQUIPO: Herramienta[] = [misCursos, cursos, alumnosPorCurso, alumnosDelCurso, notasDelCurso, asistenciaDelCurso, asistenciaPendiente, resumenCobrosDelMes, alumnosConMasDeuda, alumnosConMasFaltas, alumnosEnAlerta, deudaDeCursos];
