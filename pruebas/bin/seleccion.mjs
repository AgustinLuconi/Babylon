// Lógica (pura, sin leer disco ni git) del selector de pruebas: dado qué archivos cambiaron, decide qué scripts del servidor y
// qué recorridos de navegador hay que correr. La usa `seleccionar-pruebas.mjs` (que la conecta con git y con los archivos) y la
// prueba `server/tests/seleccion-de-pruebas.test.ts`.
//
// Cada prueba declara en la primera línea qué áreas cubre (`// cubre: alumnos, cursos`) y cada archivo que cambia activa unas
// áreas (por su carpeta). Se corre toda prueba que cubra alguna área activada. Lo que no se puede mapear con seguridad
// (archivos compartidos, o que no se reconocen) activa TODO: es preferible que sobre a que se escape algo.

// El vocabulario cerrado de áreas. Una etiqueta que no esté acá es un error (lo controla la prueba pura).
export const AREAS = [
  "acciones", "agente", "alumnos", "asistencia", "automatizaciones", "calificaciones", "cambios-en-vivo", "chats", "ciclos", "configuracion",
  "cuotas", "cursos", "documentos", "niveles", "notificaciones", "observaciones", "padres", "profesores", "reportes",
  "usuarios", "sesiones", "whatsapp", "tiempo-real", "version", "menu", "formularios", "validacion", "filtros", "rutas", "tutoriales",
  "telegram",
];

// Carpeta de módulo del servidor → áreas que activa.
export const AREAS_DE_MODULO = {
  acciones: ["acciones", "agente", "telegram", "chats"], agente: ["agente"], alumnos: ["alumnos"], asistencia: ["asistencia"], automatizaciones: ["automatizaciones"], calificaciones: ["calificaciones"],
  cambios: ["cambios-en-vivo"], chats: ["chats"], ciclos: ["ciclos"], configuraciones: ["configuracion"], cuotas: ["cuotas"],
  cursos: ["cursos"], documentos: ["documentos"], niveles: ["niveles"], notificaciones: ["notificaciones"],
  observaciones: ["observaciones"], padres: ["padres"], profesores: ["profesores"], reportes: ["reportes"],
  usuarios: ["usuarios", "sesiones"], whatsapp: ["whatsapp"], telegram: ["telegram"],
};

// Carpeta de feature del client → áreas que activa.
export const AREAS_DE_FEATURE = {
  agente: ["agente"], alumnos: ["alumnos"], asistencia: ["asistencia"], auth: ["usuarios", "sesiones"], automatizaciones: ["automatizaciones"],
  calificaciones: ["calificaciones"], cambios: ["cambios-en-vivo"], chats: ["chats"], ciclos: ["ciclos"],
  configuracion: ["configuracion"], cuenta: ["sesiones", "notificaciones"], cuotas: ["cuotas"], cursos: ["cursos"],
  dashboard: ["reportes"], documentos: ["documentos"], niveles: ["niveles"], notificaciones: ["notificaciones"],
  observaciones: ["observaciones"], padres: ["padres"], profesores: ["profesores"], reportes: ["reportes"],
  tutoriales: ["tutoriales"], usuarios: ["usuarios"], whatsapp: ["whatsapp"], telegram: ["telegram"],
};

// Ayudantes que usan casi todas las pruebas: si cambian, no se sabe cuáles se afectan.
export const AYUDANTES = new Set(["_check", "_mundo-avisos", "_nivel", "_forjar-token"]);

const SOLO_DOCUMENTACION = [
  /^docs\//, /\.md$/, /^deploy\//, /^\.github\//, /Dockerfile$/, /\.dockerignore$/, /^client\/Caddyfile$/, /^\.gitignore$/,
  /^\.superpowers\//, /^\.nvmrc$/,
];

// Excepciones dentro de las carpetas `core/` (todo lo demás de `core/` se usa en todos lados: activa TODO).
const EXCEPCIONES_DE_CORE = [
  [/^server\/src\/core\/tiempoReal\.ts$/, ["tiempo-real", "sesiones"]],
  [/^server\/src\/core\/version\.ts$/, ["version"]],
  [/^server\/src\/core\/validacion\.ts$/, ["validacion"]],
  [/^client\/src\/core\/components\/layout\//, ["menu"]],
  [/^client\/src\/core\/tiempoReal\//, ["tiempo-real", "cambios-en-vivo"]],
  [/^client\/src\/core\/version\//, ["version"]],
  [/^client\/src\/core\/(formularios|sinGuardar)\//, ["formularios"]],
  [/^client\/src\/core\/hooks\/useFiltrosDeUrl\.ts$/, ["filtros"]],
  [/^client\/src\/core\/lib\/validacion\.ts$/, ["validacion"]],
];

const TODO = { todo: true, nada: false, areas: [], prueba: null, desconocido: false, cliente: true };
const NADA = { todo: false, nada: true, areas: [], prueba: null, desconocido: false, cliente: false };
const conAreas = (areas, cliente) => ({ todo: false, nada: false, areas, prueba: null, desconocido: false, cliente });

// Qué activa un archivo cambiado (ruta relativa a la raíz del repositorio, con "/").
export function activaciones(rutaOriginal) {
  const ruta = rutaOriginal.replaceAll("\\", "/").replace(/^\.\//, "");
  if (SOLO_DOCUMENTACION.some((r) => r.test(ruta))) return NADA;

  // Las pruebas mismas: una prueba que cambia se corre a sí misma; un ayudante compartido activa todo.
  let m = /^server\/scripts\/(_[^/]+)\.ts$/.exec(ruta);
  if (m) return AYUDANTES.has(m[1]) ? TODO : { ...NADA, nada: false, prueba: m[1] };
  m = /^pruebas\/recorridos\/(e2e-[^/]+)\.js$/.exec(ruta);
  if (m) return { ...NADA, nada: false, prueba: m[1], cliente: true };
  if (/^pruebas\/bin\//.test(ruta)) return TODO;
  if (/^server\/tests\//.test(ruta)) return NADA; // las pruebas puras se corren siempre
  if (/^server\/scripts\//.test(ruta)) return NADA; // herramientas (datos de prueba, importador): no son parte de la batería

  for (const [patron, areas] of EXCEPCIONES_DE_CORE) {
    if (patron.test(ruta)) return conAreas(areas, ruta.startsWith("client/"));
  }

  m = /^server\/src\/modules\/([^/]+)\/(.+)$/.exec(ruta);
  if (m) {
    const areas = AREAS_DE_MODULO[m[1]];
    if (!areas) return { ...TODO, desconocido: true };
    return conAreas(/\.routes\.ts$/.test(m[2]) ? [...areas, "rutas"] : areas, false);
  }
  m = /^client\/src\/features\/([^/]+)\/(.+)$/.exec(ruta);
  if (m) {
    const areas = AREAS_DE_FEATURE[m[1]];
    if (!areas) return { ...TODO, desconocido: true };
    return conAreas(areas, true);
  }

  // Compartido: se usa en todos lados.
  if (/^server\/src\/(core|container\.ts|server\.ts|eventos\.ts)/.test(ruta)) return { ...TODO, cliente: false };
  if (/^server\/(prisma\/|package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|tsconfig)/.test(ruta)) return { ...TODO, cliente: false };
  if (/^client\//.test(ruta)) return TODO;
  return { ...TODO, desconocido: true }; // no se reconoce: por las dudas, todo
}

// La etiqueta de una prueba: `// cubre: alumnos, cursos` en sus primeras líneas (null si no tiene).
export function leerEtiqueta(texto) {
  for (const linea of texto.split("\n").slice(0, 6)) {
    const m = /^\/\/\s*cubre:\s*(.+?)\s*$/.exec(linea);
    if (m) return m[1].split(",").map((a) => a.trim()).filter(Boolean);
  }
  return null;
}

// Decide qué correr. `archivos`: rutas cambiadas. `pruebas`: [{ nombre, tipo: "script" | "recorrido", areas }].
export function seleccionar({ archivos, pruebas }) {
  const areas = new Set();
  const propias = new Set();
  const desconocidos = [];
  const porArchivo = {};
  let todo = false;
  let cliente = false;
  let algoPorCorrer = false;
  for (const archivo of archivos) {
    const a = activaciones(archivo);
    porArchivo[archivo] = a.todo ? "todo" : a.nada ? "nada" : a.prueba ? `la prueba ${a.prueba}` : a.areas.join(", ");
    if (a.desconocido) desconocidos.push(archivo);
    if (a.todo) todo = true;
    if (a.cliente) cliente = true;
    if (!a.nada) algoPorCorrer = true;
    a.areas.forEach((x) => areas.add(x));
    if (a.prueba) propias.add(a.prueba);
  }
  if (todo) return { modo: "todo", nombres: pruebas.map((p) => p.nombre), areas: [...areas], desconocidos, porArchivo, cliente: true };
  if (!algoPorCorrer) return { modo: "nada", nombres: [], areas: [], desconocidos, porArchivo, cliente };
  const nombres = pruebas.filter((p) => propias.has(p.nombre) || p.areas.some((x) => areas.has(x))).map((p) => p.nombre);
  return { modo: "seleccion", nombres, areas: [...areas], desconocidos, porArchivo, cliente };
}
