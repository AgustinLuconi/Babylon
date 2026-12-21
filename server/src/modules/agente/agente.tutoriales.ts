import type { Rol } from "../../core/ports";

// Los tutoriales guiados que el asistente puede mostrar (solo web). El contenido de cada tutorial vive en el cliente
// (`client/src/features/tutoriales/catalogo.ts`: pasos y elementos de pantalla); acá solo está la lista de ids por rol, con
// una línea que le dice al modelo de qué trata cada uno. `server/tests/agente-tutoriales.test.ts` comprueba que ambas listas
// coincidan. La bienvenida de cada rol no se ofrece desde acá.

export interface TutorialOfrecido {
  id: string;
  que: string;
}

const tutorial = (id: string, que: string): TutorialOfrecido => ({ id, que });

const SECRETARIA = [
  tutorial("registrar-pago", "cobrar una o varias cuotas de un alumno"),
  tutorial("inscribir-alumno", "inscribir un alumno nuevo con su responsable"),
  tutorial("revisar-legajo", "buscar a un alumno y ver o corregir su legajo"),
  tutorial("responder-familia", "leer y contestar los mensajes de las familias"),
];

export const TUTORIALES_POR_ROL: Record<Rol, TutorialOfrecido[]> = {
  profesor: [
    tutorial("tomar-asistencia", "marcar presentes, tardes y ausentes de una clase"),
    tutorial("crear-evaluacion", "cargar notas y crear una evaluación nueva"),
    tutorial("publicar-notas", "publicar las notas para que las vean las familias"),
    tutorial("escribir-observacion", "dejar una observación sobre un alumno"),
  ],
  secretario: SECRETARIA,
  admin: [
    ...SECRETARIA,
    tutorial("configurar-cuota", "cargar el valor de la cuota y su día de vencimiento"),
    tutorial("crear-usuario", "darle acceso al sistema a una persona"),
    tutorial("cargar-calendario", "cargar feriados y receso del ciclo"),
    tutorial("avisos-automaticos", "encender, apagar y ajustar las alertas de deuda y faltas"),
    tutorial("ver-reportes", "mirar los reportes y exportarlos"),
  ],
  padre: [
    tutorial("ver-cuotas", "ver qué cuotas hay y cuáles están pagas o vencidas"),
    tutorial("ver-notas", "ver las notas publicadas y el promedio"),
    tutorial("escribir-administracion", "mandar una consulta a la administración"),
    tutorial("datos-personales", "ver los datos personales cargados"),
  ],
};

export const idsDeTutoriales = (rol: Rol): string[] => TUTORIALES_POR_ROL[rol].map((t) => t.id);
export const descripcionDeTutoriales = (rol: Rol): string => TUTORIALES_POR_ROL[rol].map((t) => `${t.id}: ${t.que}`).join("; ");
export const esTutorialDelRol = (rol: Rol, id: unknown): id is string => typeof id === "string" && idsDeTutoriales(rol).includes(id);

// Lo que el asistente responde al abrir un tutorial: un texto escrito a mano en el catálogo del cliente (`enElChat`) con los nombres
// reales del menú y de los botones. El modelo no lo redacta (inventaba botones y pestañas). Pura: la usan el generador de la copia del
// servidor (`scripts/generar-explicaciones-de-tutoriales.ts`) y la prueba que compara esa copia con el catálogo.
export interface ExplicacionDeTutorial {
  titulo: string;
  enElChat: string;
  enElChatPropio?: string;
}
export function explicacionesDeTutoriales(
  tutoriales: { id: string; titulo: string; bienvenida?: boolean; enElChat?: string; enElChatPropio?: string }[],
): Record<string, ExplicacionDeTutorial> {
  return Object.fromEntries(
    tutoriales
      .filter((t) => !t.bienvenida)
      .map((t) => [t.id, { titulo: t.titulo, enElChat: t.enElChat ?? "", ...(t.enElChatPropio ? { enElChatPropio: t.enElChatPropio } : {}) }]),
  );
}
// `propio`: quien pregunta es un adulto que estudia solo (su menú dice «Mis notas», «Chat con el instituto»…).
export function respuestaDeTutorial(e: ExplicacionDeTutorial, propio: boolean): string {
  return `Te abrí el tutorial «${e.titulo}». En resumen: ${propio && e.enElChatPropio ? e.enElChatPropio : e.enElChat}`;
}
