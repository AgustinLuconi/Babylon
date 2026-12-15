// La lista de pantallas a las que el asistente puede llevar a cada rol. El servidor ya manda solo rutas de esta lista, pero el
// cliente la vuelve a comprobar antes de navegar: lo que llega de un modelo nunca se usa tal cual. Sin imports (así la prueba del
// server la compara contra la suya) y con los mismos permisos que `AppRoutes.tsx`.
type Rol = "admin" | "secretario" | "profesor" | "padre";

const COMUNES = ["/notificaciones", "/mi-cuenta"];
const DEL_INSTITUTO = ["/dashboard", "/alumnos", "/alumnos/inscribir", "/cuotas", "/chats", ...COMUNES];

export const RUTAS_PERMITIDAS: Record<Rol, string[]> = {
  secretario: DEL_INSTITUTO,
  admin: [...DEL_INSTITUTO, "/usuarios", "/profesores", "/niveles", "/cursos-todos", "/reportes", "/configuracion", "/ciclos/pasar-de-anio"],
  profesor: ["/cursos", "/asistencia", "/calificaciones", "/observaciones", ...COMUNES],
  padre: ["/mis-hijos", "/mis-hijos/calificaciones", "/mis-hijos/asistencia", "/mis-hijos/cuotas", "/mis-hijos/documentacion", "/mis-hijos/datos", "/chat", ...COMUNES],
};

// El legajo de un alumno: solo administración y secretaría, con un solo tramo después de /alumnos/.
const LEGAJO = /^\/alumnos\/[A-Za-z0-9._~%-]+$/;

export function rutaPermitida(rol: Rol, ruta: unknown): ruta is string {
  if (typeof ruta !== "string" || !ruta.startsWith("/") || ruta.startsWith("//") || /[?#\\\s]/.test(ruta)) return false;
  if (RUTAS_PERMITIDAS[rol].includes(ruta)) return true;
  return (rol === "admin" || rol === "secretario") && LEGAJO.test(ruta) && ruta !== "/alumnos/inscribir";
}
