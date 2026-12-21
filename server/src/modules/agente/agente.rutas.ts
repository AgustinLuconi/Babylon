import type { Rol } from "../../core/ports";

// Las pantallas a las que el asistente puede llevar a cada rol. El modelo solo elige una clave de esta lista (la del rol que
// pregunta): la ruta la pone el servidor y el cliente la vuelve a comprobar contra su propia lista antes de navegar.
// Mismas rutas y mismos permisos que `AppRoutes.tsx` / `nav.ts` del cliente: nunca una pantalla a la que el rol no entra.
// Cada pantalla lleva una descripción corta de qué contiene: el modelo la recibe junto con la lista y solo puede sugerir (o llevar a)
// pantallas de esta lista, nunca una que se le ocurra ni una que no sea de su rol.
interface Destino {
  path: string;
  que: string;
}
const d = (path: string, que: string): Destino => ({ path, que });

const COMUNES = { notificaciones: d("/notificaciones", "avisos de la cuenta"), mi_cuenta: d("/mi-cuenta", "datos de tu cuenta y sesiones abiertas") } as const;

const DEL_INSTITUTO = {
  inicio: d("/dashboard", "resumen del instituto"),
  alumnos: d("/alumnos", "listado de alumnos y sus legajos"),
  inscribir: d("/alumnos/inscribir", "alta de un alumno nuevo"),
  cuotas: d("/cuotas", "cuotas de todos los alumnos y cobros"),
  chats: d("/chats", "mensajes con las familias"),
  ...COMUNES,
} as const;

const DESTINOS: Record<Rol, Record<string, Destino>> = {
  secretario: { ...DEL_INSTITUTO, cursos: d("/cursos-todos", "cursos, horarios y profesores (solo lectura)") },
  admin: {
    ...DEL_INSTITUTO,
    usuarios: d("/usuarios", "cuentas de acceso"),
    profesores: d("/profesores", "fichas de profesores"),
    niveles: d("/niveles", "niveles de los cursos"),
    cursos: d("/cursos-todos", "cursos, horarios y profesores"),
    reportes: d("/reportes", "reportes académicos y financieros"),
    configuracion: d("/configuracion", "valor de la cuota, ciclos, automatizaciones y datos del instituto"),
    pasar_de_anio: d("/ciclos/pasar-de-anio", "pase de año de los alumnos"),
  },
  profesor: {
    inicio: d("/cursos", "tus cursos y próximas clases"),
    asistencia: d("/asistencia", "tomar asistencia"),
    calificaciones: d("/calificaciones", "evaluaciones y notas"),
    observaciones: d("/observaciones", "observaciones de alumnos"),
    ...COMUNES,
  },
  padre: {
    inicio: d("/mis-hijos", "resumen de tus hijos"),
    notas: d("/mis-hijos/calificaciones", "notas de tus hijos"),
    asistencia: d("/mis-hijos/asistencia", "asistencia de tus hijos"),
    cuotas: d("/mis-hijos/cuotas", "cuotas y pagos de tus hijos"),
    documentacion: d("/mis-hijos/documentacion", "autorización de imagen y documentos de tus hijos"),
    datos: d("/mis-hijos/datos", "datos personales de tus hijos: DNI, domicilio, teléfono, email, observaciones médicas"),
    chat: d("/chat", "mensajes con el instituto"),
    ...COMUNES,
  },
};

export const destinosDelRol = (rol: Rol): string[] => Object.keys(DESTINOS[rol]);

// Los nombres EXACTOS del menú lateral de cada rol (los de `nav.ts` del cliente; `server/tests/agente-rutas.test.ts` falla si dejan de
// coincidir). Se le pasan al modelo cuando explica cómo usar el sistema, así no inventa nombres («Notas» cuando el menú dice
// «Calificaciones»). Solo en esas preguntas: en las demás no hacen falta y costarían tokens.
const MI_ESPACIO = ["Notificaciones", "Mi cuenta"];
export const MENU_DEL_ROL: Record<Rol, string[]> = {
  admin: ["Resumen", "Alumnos", "Profesores", "Niveles", "Cursos", "Cuotas", "Reportes", "Chats", "Usuarios", "Configuración", ...MI_ESPACIO],
  secretario: ["Resumen", "Alumnos", "Cursos", "Cuotas", "Chats", ...MI_ESPACIO],
  profesor: ["Mis cursos", "Asistencia", "Calificaciones", "Observaciones", ...MI_ESPACIO],
  padre: ["Resumen", "Calificaciones", "Asistencia", "Cuotas", "Documentación", "Datos personales", "Mensajes", ...MI_ESPACIO],
};
// El menú de un adulto que estudia solo (modo «propio» del panel) dice lo mismo en primera persona.
export const MENU_DEL_ADULTO_SOLO = ["Mi cursada", "Mis notas", "Mi asistencia", "Mis cuotas", "Mi documentación", "Mis datos", "Chat con el instituto"];
// Las pestañas dentro de la pantalla de cada hijo (panel del responsable).
export const PESTANAS_DEL_PANEL = ["Resumen", "Notas", "Asistencia", "Cuotas", "Docs", "Datos"];

export function nombresDePantallas(rol: Rol): string {
  const menu = `El menú lateral dice exactamente: ${MENU_DEL_ROL[rol].join(", ")}.`;
  if (rol !== "padre") return menu;
  return `${menu} Dentro de la pantalla de cada hijo hay pestañas: ${PESTANAS_DEL_PANEL.join(", ")}. Si la cuenta es de un adulto que estudia solo, el menú dice ${MENU_DEL_ADULTO_SOLO.join(", ")}.`;
}

// "cuotas: cuotas y pagos de tus hijos; chat: …" para la descripción de `navegar_a`.
export const descripcionDeDestinos = (rol: Rol): string =>
  Object.entries(DESTINOS[rol])
    .map(([clave, destino]) => `${clave}: ${destino.que}`)
    .join('; ');

// La ruta de una clave para ese rol, o null si no existe (o es de otro rol).
export function rutaDeDestino(rol: Rol, clave: string): string | null {
  return Object.hasOwn(DESTINOS[rol], clave) ? (DESTINOS[rol][clave] as Destino).path : null;
}

// El legajo de un alumno (solo administración y secretaría; el alumno sale de las claves de la conversación).
export const rutaDeLegajo = (alumnoId: string): string => `/alumnos/${encodeURIComponent(alumnoId)}`;

// `observaciones` es solo de Telegram: el servidor la convierte en botones «Ver observación» (el texto no pasa por el modelo).
// `propuesta` es una acción que el asistente propone y la persona confirma con un botón (módulo acciones/): el servidor arma el resumen
// y el modelo nunca lo ve ni la ejecuta; si conviven con otras acciones, la propuesta tiene prioridad.
export type AccionDelAgente =
  | { type: "navigate"; path: string }
  | { type: "propuesta"; id: string; tipo: string; resumen: string; venceEn: string }
  | { type: "tutorial"; id: string }
  // Abrir el formulario de crear cuenta de una ficha de «Sin cuenta» (solo administración, solo web): la contraseña no pasa por el chat.
  | { type: "crear_cuenta"; clave: string }
  | { type: "observaciones"; items: { id: string; etiqueta: string }[] };

// La acción que viaja al cliente de una respuesta: la propuesta si hay una; si no, la última.
export function accionFinal(acciones: AccionDelAgente[]): AccionDelAgente[] {
  const propuesta = [...acciones].reverse().find((a) => a.type === "propuesta");
  return propuesta ? [propuesta] : acciones.slice(-1);
}
