import { AuthorizationError } from "../../core/errors";
import type { Rol } from "../../core/ports";
import type { AlumnoConClave, CanalAgente, ContextoDelAgente } from "./agente.contexto";
import type { HerramientaLlm } from "./agente.llm";
import type { QuienPropone, TipoDeProfesor } from "./agente.acciones.profesor";
import type { QuienProponeDelInstituto, TipoDelInstituto } from "./agente.acciones.instituto";
import type { AccionDelAgente } from "./agente.rutas";

// Lo que las herramientas leen. Lo implementa `container.ts` con los services de siempre (nunca Prisma directo): así las
// reglas de dominio son las mismas que las de la API. Solo los campos que alguna herramienta usa.
export type Solicitante = { rol: Rol; padreId?: string; profesorId?: string };

export interface AlumnoParaAgente {
  id: string;
  nombre: string;
  apellido: string;
  estado: "activo" | "inactivo" | "egresado";
  padreId?: string;
  cursoId?: string;
  // Solo para saber si la cuenta es de un adulto que estudia solo (los textos del menú cambian); nunca llega al modelo.
  vinculoResponsable?: string;
}

export interface CursoParaAgente {
  id: string;
  nombre: string;
  nivel: string;
  aula?: string;
  // Sin dato = activo (las lecturas viejas y los profesores solo ven cursos activos).
  estado?: "activo" | "inactivo";
  horarios: { diaSemana: string; horaInicio: string; horaFin: string }[];
}

export interface CuotaParaAgente {
  mes: number;
  anio: number;
  estado: "pendiente" | "pagada" | "vencida";
  montoFinal: number;
  vencimiento: Date;
  fechaPago?: Date;
}

export interface AsistenciaParaAgente {
  fecha: Date;
  estado: "presente" | "tarde" | "ausente";
  justificada: boolean;
  motivo?: string;
}

// Una evaluación de un curso para el personal (incluye borradores: la app se los muestra) y las notas cargadas en ella.
export interface EvaluacionDeCursoParaAgente {
  id: string;
  nombre: string;
  tipo: string;
  fecha: Date;
  estado: string;
}
export interface NotaDeEvaluacionParaAgente {
  alumnoId: string;
  nota: string;
}

export interface EvaluacionParaAgente {
  nombre: string;
  tipo: string;
  fecha: Date;
}

export interface NotaParaAgente {
  evaluacion: string;
  tipo: string;
  fecha: Date;
  nota: string;
}

export interface ObservacionParaAgente {
  id: string;
  fecha: Date;
  categoria: string;
  // Quién la escribió (nombre y rol). El texto está en la ficha: las herramientas del responsable no se lo dan al modelo.
  autor: string;
  autorRol: string;
  // La cuenta que la escribió (un profesor solo recibe el texto de las suyas).
  emisorId: string;
  texto: string;
}

export interface CalendarioParaAgente {
  anio: number;
  inicio: Date;
  fin: Date;
  pausas: { desde: Date; hasta: Date; nombre: string; tipo: string }[];
}

export interface DatosDelInstituto {
  direccion?: string;
  telefono?: string;
  horario?: string;
  email?: string;
}

// Lo que el instituto cobró y debe, sin nombres: solo para armar totales.
export interface CobrosParaAgente {
  cuotas: { alumnoId: string; mes: number; anio: number; estado: "pendiente" | "pagada" | "vencida"; montoFinal: number }[];
  pagos: { fechaPago: Date; monto: number }[];
}

// La asistencia de un curso en un día (solo nombres de estado: nunca el motivo de una ausencia). `fecha` null = el curso nunca tuvo asistencia.
export interface AsistenciaDelCursoParaAgente {
  fecha: Date | null;
  registros: { alumnoId: string; estado: "presente" | "tarde" | "ausente"; justificada: boolean }[];
  // El día está marcado «sin clases» (el motivo solo llega a administración y secretaría).
  sinClases: { motivo?: string } | null;
}

// Las alertas abiertas de Automatizaciones, sin nombres: solo ids, regla, nivel (cuotas vencidas o largo de la racha) y desde cuándo.
export type ReglaDeAlertaParaAgente = "deuda" | "faltas" | "riesgo" | "evaluacion";
export interface AlertasParaAgente {
  reglas: { regla: ReglaDeAlertaParaAgente; nombre: string; activa: boolean }[];
  alertas: { regla: ReglaDeAlertaParaAgente; alumnoId?: string; cursoId?: string; evaluacionId?: string; nivel: number; desde: Date }[];
}

export interface LecturasDelAgente {
  // La hora del servidor (los tests la fijan).
  ahora(): Date;
  instituto(): Promise<DatosDelInstituto>;
  // El calendario del ciclo activo; null si no hay ciclo activo.
  calendario(): Promise<CalendarioParaAgente | null>;
  // De un alumno (el solicitante es el mismo que usa la API: un responsable solo recibe lo de sus hijos).
  asistencias(alumnoId: string, cursoId: string, solicitante: Solicitante): Promise<AsistenciaParaAgente[]>;
  // Solo evaluaciones publicadas (nunca borradores).
  evaluacionesPublicadas(cursoId: string): Promise<EvaluacionParaAgente[]>;
  // Para el personal: todas las evaluaciones del curso (también borradores) y las notas de una; con `profesorId` el service comprueba
  // que el curso sea suyo.
  evaluacionesDelCurso(cursoId: string, profesorId?: string): Promise<EvaluacionDeCursoParaAgente[]>;
  notasDeEvaluacion(evaluacionId: string, profesorId?: string): Promise<NotaDeEvaluacionParaAgente[]>;
  // Solo notas de evaluaciones publicadas, del curso pedido.
  notas(alumnoId: string, cursoId: string, solicitante: Solicitante): Promise<NotaParaAgente[]>;
  observaciones(alumnoId: string, solicitante: Solicitante): Promise<ObservacionParaAgente[]>;
  // Cursos del ciclo activo: los del profesor, o todos.
  cursosDelProfesor(profesorId: string): Promise<CursoParaAgente[]>;
  cursosDelCicloActivo(): Promise<CursoParaAgente[]>;
  // Todos los del ciclo activo, también los inactivos (con `estado`). Opcional: sin ella se usan solo los activos.
  cursosDelCicloActivoConInactivos?(): Promise<CursoParaAgente[]>;
  // El año del ciclo activo (null si no hay).
  anioDelCicloActivo?(): Promise<number | null>;
  // Alumnos activos del curso; con `profesorId` el service comprueba que el curso sea suyo.
  alumnosDelCurso(cursoId: string, profesorId?: string): Promise<AlumnoParaAgente[]>;
  // Lo guardado de un curso en un día; `fecha` null = el último día con asistencia. Con rol profesor el service comprueba que el curso sea suyo.
  // Opcional: sin ella (scripts viejos) la herramienta responde que no está disponible.
  asistenciaDelCurso?(cursoId: string, fecha: Date | null, solicitante: { rol: Rol; profesorId?: string }): Promise<AsistenciaDelCursoParaAgente>;
  // Avisos abiertos de "asistencia sin tomar" de esa cuenta de profesor (el texto ya redactado por el sistema).
  asistenciaPendiente(usuarioId: string): Promise<string[]>;
  cobros(): Promise<CobrosParaAgente>;
  // Alertas abiertas de Automatizaciones (solo administración y secretaría). Opcional: sin ella la herramienta responde que no está disponible.
  alertasAbiertas?(): Promise<AlertasParaAgente>;
  // Las ausencias de todo el instituto entre dos días (inclusive), sin motivos: solo para el ranking de faltas de administración y
  // secretaría. Opcional: sin ella la herramienta responde que no está disponible.
  ausenciasEntre?(desde: Date, hasta: Date): Promise<{ alumnoId: string; cursoId: string; justificada: boolean }[]>;
  alumnosDelResponsable(padreId: string): Promise<AlumnoParaAgente[]>;
  alumnos(): Promise<AlumnoParaAgente[]>;
  alumno(id: string): Promise<AlumnoParaAgente | null>;
  curso(id: string): Promise<CursoParaAgente | null>;
  cursos(): Promise<CursoParaAgente[]>;
  // Con el mismo `Solicitante` que usa el controller: un padre solo recibe las de sus hijos (el service lo vuelve a comprobar).
  cuotas(alumnoId: string, solicitante: Solicitante): Promise<CuotaParaAgente[]>;
  // Las acciones que el asistente puede PROPONER (módulo acciones/); la persona confirma con un botón. Opcional: sin el motor de acciones
  // (los scripts viejos que arman las lecturas a mano) la herramienta responde que no está disponible. `ok: false` = un tope o un rechazo.
  proponerMensajeAlInstituto?(quien: { usuarioId: string; padreId: string; canal: "web" | "telegram"; conversacionId: string | null }, texto: string): Promise<{ ok: true; accion: AccionDelAgente } | { ok: false; texto: string }>;
  // Las del profesor (tanda A2): el pedido trae solo textos; el servidor resuelve curso, alumnos y evaluación entre lo que ESA cuenta ve.
  proponerDeProfesor?(quien: QuienPropone, tipo: TipoDeProfesor, pedido: Record<string, string>): Promise<{ ok: true; accion: AccionDelAgente } | { ok: false; texto: string }>;
  // Las de secretaría y administración (tanda A3): cobro, mensaje a una familia, observación e inscripción con un responsable existente.
  proponerDelInstituto?(quien: QuienProponeDelInstituto, tipo: TipoDelInstituto, pedido: Record<string, string>): Promise<{ ok: true; accion: AccionDelAgente } | { ok: false; texto: string }>;
  // Crear cuenta asistida (solo administración): a qué ficha de «Sin cuenta» abrirle el formulario. No ejecuta nada.
  abrirCrearCuenta?(persona: string, claves: { clave: string; id: string }[]): Promise<{ ok: true; clave: string } | { ok: false; texto: string }>;
}

export interface ArgumentosDeHerramienta {
  // Ya traducido de la clave ("a1") al alumno del contexto.
  alumno?: AlumnoConClave;
  [otro: string]: unknown;
}

export interface Herramienta {
  nombre: string;
  // Corta: cada palabra viaja en cada pedido y cuenta contra el cupo de tokens por minuto de Groq.
  descripcion: string;
  roles: Rol[];
  canales: CanalAgente[];
  // Lleva el argumento `alumno` (una de las claves del contexto). Sin claves en el contexto, la herramienta no se ofrece.
  conAlumno: boolean;
  // Para el personal se ofrece `consultar_alumno` (que las usa por dentro): ofrecerle además cada una duplicaría ~700 tokens en cada
  // pedido. Un responsable sí las usa de a una.
  soloParaResponsables?: boolean;
  // Una herramienta que PROPONE una acción (cobrar, inscribir, mandar un mensaje…): solo se ofrece al modelo cuando la persona la pide
  // (`pideUnaAccion`, agente.intencion.ts). Ahorra ~1.000–2.000 tokens en cada consulta. Los permisos se validan igual al ejecutarla.
  esAccion?: true;
  // Solo el personal: en `alumno` también se acepta el nombre. Si no es una clave conocida se busca con `buscar_alumno` (mismos permisos):
  // una coincidencia exacta se consulta en la misma llamada (una vuelta menos); varias, una aproximada o ninguna devuelven la búsqueda.
  aceptaNombre?: boolean;
  // Un responsable con más de un alumno puede pedir `alumno: "todos"`: la herramienta corre para cada uno y devuelve una entrada por
  // alumno (así "¿cuánto debo?" nunca mira solo a uno de los hijos).
  admiteTodos?: boolean;
  // Parámetros que no se guardan en la auditoría (nombres de alumnos, notas, textos dictados): se usan, pero no quedan registrados.
  sinAuditar?: string[];
  // Solo herramientas de lectura: su `datos.respuesta` (un texto) es la respuesta completa, armada por el servidor. La pregunta termina con ese
  // texto exacto, sin otra llamada al modelo ni verificador de datos. Si en la misma vuelta hubo otras herramientas, gana esta.
  respondeLiteral?: true;
  // Otros parámetros (JSON Schema de cada propiedad); todos obligatorios. Pueden depender de quién pregunta (por ejemplo, las
  // pantallas a las que se puede ir según el rol).
  parametros?: Record<string, Record<string, unknown>> | ((ctx: ContextoDelAgente) => Record<string, Record<string, unknown>>);
  // Valida los otros parámetros; devuelve el problema o null.
  validar?(args: Record<string, unknown>, ctx: ContextoDelAgente): string | null;
  ejecutar(ctx: ContextoDelAgente, args: ArgumentosDeHerramienta, lecturas: LecturasDelAgente): Promise<ResultadoDeEjecucion>;
}

export interface ResultadoDeEjecucion {
  datos: unknown;
  // Si la herramienta sumó alumnos con clave nueva (`buscar_alumno`), el contexto actualizado.
  alumnos?: AlumnoConClave[];
  // Lo que el cliente tiene que hacer (ir a una pantalla). Viaja aparte de `datos`: el modelo no lo ve.
  acciones?: AccionDelAgente[];
  // Textos de `datos` que se entregan a propósito aunque parezcan datos personales (teléfono y email del instituto): no se tapan.
  publicos?: string[];
}

// Las que corresponden a este rol y canal, y que se pueden usar con lo que hay en el contexto. Solo esas se le mandan al
// modelo: una que no está acá, si el modelo la pide igual, se rechaza (`denegado`).
export function herramientasDisponibles(catalogo: Herramienta[], ctx: ContextoDelAgente): Herramienta[] {
  return catalogo.filter((h) => h.roles.includes(ctx.rol) && h.canales.includes(ctx.canal) && (!h.conAlumno || ctx.alumnos.length > 0 || aceptaNombre(h, ctx)) && !(h.soloParaResponsables && ctx.rol !== "padre"));
}

export function definicionParaElModelo(h: Herramienta, ctx: ContextoDelAgente): HerramientaLlm {
  const propiedades: Record<string, unknown> = { ...parametrosDe(h, ctx) };
  if (h.conAlumno && aceptaNombre(h, ctx)) propiedades.alumno = { type: "string", description: "Clave (a1) o nombre del alumno" };
  else if (h.conAlumno) propiedades.alumno = { type: "string", enum: [...ctx.alumnos.map((a) => a.clave), ...(aceptaTodos(h, ctx) ? [TODOS_LOS_ALUMNOS] : [])] };
  return {
    nombre: h.nombre,
    descripcion: h.descripcion,
    parametros: { type: "object", properties: propiedades, required: Object.keys(propiedades), additionalProperties: false },
  };
}

export const TODOS_LOS_ALUMNOS = "todos";
const aceptaNombre = (h: Herramienta, ctx: ContextoDelAgente) => h.aceptaNombre === true && ctx.rol !== "padre";
const aceptaTodos = (h: Herramienta, ctx: ContextoDelAgente) => h.admiteTodos === true && ctx.rol === "padre" && ctx.alumnos.length > 1;

const parametrosDe = (h: Herramienta, ctx: ContextoDelAgente) => (typeof h.parametros === "function" ? h.parametros(ctx) : (h.parametros ?? {}));

export type ResultadoDeHerramienta =
  | { resultado: "ok"; contenido: string; argumentos: Record<string, unknown>; alumnos?: AlumnoConClave[]; publicos?: string[]; acciones?: AccionDelAgente[] }
  | { resultado: "denegado" | "error"; contenido: string; argumentos: Record<string, unknown>; detalle: string };

// Ejecuta lo que pidió el modelo. Nunca lanza: lo que sale mal vuelve como un resultado para el modelo y para la auditoría.
// `argumentos` es lo que se audita: claves cortas y textos de búsqueda, nunca ids reales.
export async function ejecutarHerramienta(
  catalogo: Herramienta[],
  ctx: ContextoDelAgente,
  nombre: string,
  argumentosJson: string,
  lecturas: LecturasDelAgente,
): Promise<ResultadoDeHerramienta> {
  const herramienta = herramientasDisponibles(catalogo, ctx).find((h) => h.nombre === nombre);
  if (!herramienta) return { resultado: "denegado", contenido: aJson({ error: "Esa herramienta no está disponible." }), argumentos: {}, detalle: "no disponible para el rol o el canal" };

  let args: Record<string, unknown>;
  try {
    const leido: unknown = JSON.parse(argumentosJson || "{}");
    if (typeof leido !== "object" || leido === null || Array.isArray(leido)) throw new Error("no es un objeto");
    args = leido as Record<string, unknown>;
  } catch {
    return { resultado: "error", contenido: aJson({ error: "Argumentos inválidos." }), argumentos: {}, detalle: "argumentos que no son JSON" };
  }
  const conocidos = soloConocidos(herramienta, args, ctx);
  const auditables = Object.fromEntries(Object.entries(conocidos).filter(([k]) => !herramienta.sinAuditar?.includes(k)));

  const final: ArgumentosDeHerramienta = { ...conocidos };
  if (herramienta.conAlumno && args.alumno === TODOS_LOS_ALUMNOS && aceptaTodos(herramienta, ctx)) {
    try {
      const datos: unknown[] = [];
      for (const a of ctx.alumnos) datos.push((await herramienta.ejecutar(ctx, { ...final, alumno: a }, lecturas)).datos);
      return { resultado: "ok", contenido: aJson({ cantidadAlumnos: datos.length, porAlumno: datos }), argumentos: auditables };
    } catch (error) {
      if (error instanceof AuthorizationError) return { resultado: "denegado", contenido: aJson(sinPermiso(ctx)), argumentos: auditables, detalle: "el service negó el acceso" };
      return { resultado: "error", contenido: aJson(ERROR_AL_CONSULTAR), argumentos: auditables, detalle: error instanceof Error ? error.name : "error" };
    }
  }
  let porNombre: { alumnos: AlumnoConClave[] } | null = null;
  if (herramienta.conAlumno) {
    let alumno = ctx.alumnos.find((a) => a.clave === args.alumno);
    // Una clave inventada o de otra conversación no existe en el contexto: nunca se llega a un id ajeno. Si la herramienta acepta
    // nombres, lo que no es una clave conocida se busca como nombre (con los permisos de `buscar_alumno`).
    if (!alumno && aceptaNombre(herramienta, ctx) && typeof args.alumno === "string") {
      const busqueda = await resolverPorNombre(catalogo, ctx, args.alumno, lecturas);
      if ("respuesta" in busqueda) return { ...busqueda.respuesta, argumentos: auditables };
      alumno = busqueda.alumno;
      porNombre = { alumnos: busqueda.alumnos };
    }
    if (!alumno) return { resultado: "denegado", contenido: aJson({ error: "Ese alumno no está en esta conversación.", decir: "No encontré a ese alumno: decime su nombre." }), argumentos: auditables, detalle: "clave de alumno desconocida" };
    final.alumno = alumno;
  }
  const problema = herramienta.validar?.(args, ctx) ?? null;
  if (problema) return { resultado: "error", contenido: aJson({ error: problema }), argumentos: auditables, detalle: problema };

  try {
    const r = await herramienta.ejecutar(ctx, final, lecturas);
    const alumnosNuevos = r.alumnos ?? porNombre?.alumnos;
    return { resultado: "ok", contenido: aJson(r.datos), argumentos: auditables, ...(alumnosNuevos ? { alumnos: alumnosNuevos } : {}), ...(r.publicos ? { publicos: r.publicos } : {}), ...(r.acciones ? { acciones: r.acciones } : {}) };
  } catch (error) {
    // Un permiso que el service (o la herramienta) negó: queda como denegado, igual que en la API.
    if (error instanceof AuthorizationError) return { resultado: "denegado", contenido: aJson(sinPermiso(ctx)), argumentos: auditables, detalle: "el service negó el acceso" };
    // El mensaje del error no va al modelo (puede nombrar ids o datos); a la auditoría, solo su tipo.
    return { resultado: "error", contenido: aJson(ERROR_AL_CONSULTAR), argumentos: auditables, detalle: error instanceof Error ? error.name : "error" };
  }
}

// Un nombre en vez de una clave: se busca con `buscar_alumno` (mismos permisos: el profesor solo ve sus cursos). Una sola coincidencia
// exacta se usa; con varias, una aproximada o ninguna, el resultado de la búsqueda (candidatos con clave y `decir`) vuelve al modelo.
async function resolverPorNombre(catalogo: Herramienta[], ctx: ContextoDelAgente, texto: string, lecturas: LecturasDelAgente):
  Promise<{ alumno: AlumnoConClave; alumnos: AlumnoConClave[] } | { respuesta: ResultadoDeHerramienta }> {
  const buscar = catalogo.find((h) => h.nombre === "buscar_alumno");
  const argumentos = { texto };
  const noEncontrado = { respuesta: { resultado: "denegado" as const, contenido: aJson({ error: "Ese alumno no está en esta conversación.", decir: "No encontré a ese alumno: decime su nombre." }), argumentos, detalle: "clave de alumno desconocida" } };
  if (!buscar) return noEncontrado;
  const problema = buscar.validar?.(argumentos, ctx) ?? null;
  if (problema) return { respuesta: { resultado: "error", contenido: aJson({ error: problema }), argumentos, detalle: problema } };
  try {
    const r = await buscar.ejecutar(ctx, argumentos as ArgumentosDeHerramienta, lecturas);
    const datos = r.datos as { encontrados?: { alumno: string }[]; aproximado?: boolean; decir?: string; hayMas?: boolean };
    const unico = datos.encontrados?.length === 1 && !datos.aproximado && !datos.decir && !datos.hayMas ? r.alumnos?.find((a) => a.clave === datos.encontrados![0]!.alumno) : undefined;
    if (unico && r.alumnos) return { alumno: unico, alumnos: r.alumnos };
    return { respuesta: { resultado: "ok", contenido: aJson(r.datos), argumentos, ...(r.alumnos ? { alumnos: r.alumnos } : {}) } };
  } catch (error) {
    if (error instanceof AuthorizationError) return { respuesta: { resultado: "denegado", contenido: aJson(sinPermiso(ctx)), argumentos, detalle: "el service negó el acceso" } };
    return { respuesta: { resultado: "error", contenido: aJson(ERROR_AL_CONSULTAR), argumentos, detalle: error instanceof Error ? error.name : "error" } };
  }
}

// Lo que el modelo tiene que decir cuando una consulta no sale: viaja en `decir` y se pide repetirlo tal cual, así "sin permiso", "no
// encontrado" y "falló" nunca se confunden con "no puedo darte esa información" (datos personales). Nada de lo que el usuario no puede ver.
const ERROR_AL_CONSULTAR = { error: "No se pudo consultar ese dato.", decir: "No pude responder ahora, probá de nuevo." };
function sinPermiso(ctx: ContextoDelAgente) {
  return { error: "No tenés acceso a ese dato.", decir: ctx.rol === "profesor" ? "Ese alumno no es de tus cursos." : ctx.rol === "padre" ? "Ese alumno no está a tu cargo." : "No tenés permiso para ver ese dato." };
}

function soloConocidos(h: Herramienta, args: Record<string, unknown>, ctx: ContextoDelAgente): Record<string, unknown> {
  const permitidos = new Set([...Object.keys(parametrosDe(h, ctx)), ...(h.conAlumno ? ["alumno"] : [])]);
  return Object.fromEntries(Object.entries(args).filter(([k, v]) => permitidos.has(k) && (typeof v === "string" || typeof v === "number")));
}

const aJson = (v: unknown) => JSON.stringify(v);
