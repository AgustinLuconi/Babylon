// GENERADO por scripts/generar-explicaciones-de-tutoriales.ts desde client/src/features/tutoriales/catalogo.ts: no editar a mano.
// Lo que el asistente responde en el chat al abrir cada tutorial.
import type { ExplicacionDeTutorial } from "./agente.tutoriales";

export const EXPLICACIONES_DE_TUTORIALES: Record<string, ExplicacionDeTutorial> = {
  "tomar-asistencia": {
    "titulo": "Tomar asistencia",
    "enElChat": "Entrá a Asistencia en el menú y elegí el curso. La fecha arranca en la de hoy y la podés cambiar para cargar una clase anterior. Marcá a cada alumno como Presente, Tarde o Ausente, o usá «Marcar todos como presentes» y después cambiá a los que faltaron. Una ausencia justificada pide el motivo. Al final apretá «Confirmar asistencia» (si la clase es de otro día, el botón dice «Guardar asistencia»)."
  },
  "crear-evaluacion": {
    "titulo": "Crear una evaluación y cargar notas",
    "enElChat": "Entrá a Calificaciones en el menú, elegí el curso y apretá «Nueva». Completá el nombre, el tipo y la fecha y apretá «Crear»: la evaluación queda en borrador. Después elegila, escribí la nota de cada alumno (de 0 a 10) y apretá «Guardar notas». Las familias todavía no las ven."
  },
  "publicar-notas": {
    "titulo": "Publicar notas",
    "enElChat": "Entrá a Calificaciones en el menú, elegí el curso y la evaluación, y revisá que estén todas las notas. Apretá «Publicar notas»: recién ahí las familias las ven y reciben un aviso."
  },
  "escribir-observacion": {
    "titulo": "Escribir una observación",
    "enElChat": "Entrá a Observaciones en el menú y elegí el curso, el alumno y la categoría. Escribí el texto (la familia lo lee tal cual) y apretá «Enviar observación al responsable»."
  },
  "registrar-pago": {
    "titulo": "Registrar un pago",
    "enElChat": "Entrá a Cuotas en el menú y apretá «Registrar pago». Buscá al alumno por nombre o DNI, marcá las cuotas que paga, elegí el método y la fecha (por defecto, hoy) y apretá «Confirmar»."
  },
  "inscribir-alumno": {
    "titulo": "Inscribir un alumno",
    "enElChat": "Entrá a Alumnos en el menú y apretá «Nuevo alumno». Son cuatro pasos: los datos del alumno (alcanza con nombre y apellido), el curso, el responsable y la confirmación. Avanzás con «Siguiente» y la inscripción se guarda recién en el último paso."
  },
  "revisar-legajo": {
    "titulo": "Revisar el legajo de un alumno",
    "enElChat": "Entrá a Alumnos en el menú, buscá por nombre, apellido o DNI y apretá «Ver legajo». Ahí tenés todo en pestañas (Información, Académico, Asistencia, Cuotas y Observaciones), y con «Editar datos» corregís lo que haga falta."
  },
  "responder-familia": {
    "titulo": "Responder a una familia",
    "enElChat": "Entrá a Chats en el menú y elegí la conversación de la familia: las que tienen mensajes nuevos están arriba. Escribí abajo y apretá Enter para enviar. Para escribirle primero a una familia, apretá «Nueva conversación» y buscala por nombre o DNI."
  },
  "configurar-cuota": {
    "titulo": "Configurar la cuota",
    "enElChat": "Entrá a Configuración en el menú y buscá «Cuota mensual». Cargá el valor y el día de vencimiento (del 1 al 28) y apretá «Guardar». El cambio rige para las cuotas que se generen desde ahora."
  },
  "crear-usuario": {
    "titulo": "Crear un usuario",
    "enElChat": "Entrá a Usuarios en el menú y apretá «Crear usuario». Elegí los roles (para responsable o profesor, elegí o cargá su ficha), escribí el email y la contraseña y apretá «Crear usuario» al pie de la ventana. En la pestaña «Sin cuenta» están quienes todavía no pueden entrar, cada uno con su botón «Crear cuenta»."
  },
  "cargar-calendario": {
    "titulo": "Cargar feriados y receso",
    "enElChat": "Entrá a Configuración en el menú y buscá «Inicio y fin de cada ciclo lectivo». Apretá «Agregar pausa», elegí el tipo (feriado, receso u otro), poné el nombre y las fechas y apretá «Guardar»."
  },
  "avisos-automaticos": {
    "titulo": "Avisos automáticos",
    "enElChat": "Entrá a Configuración en el menú y buscá «Automatizaciones». Cada regla tiene un interruptor para encenderla o apagarla y, debajo, el número a partir del cual avisa."
  },
  "ver-reportes": {
    "titulo": "Ver reportes",
    "enElChat": "Entrá a Reportes en el menú y elegí la pestaña (Cierre académico, Anual o Financiero) y el ciclo. Con «Excel / CSV» descargás lo que ves y con «PDF» lo imprimís."
  },
  "ver-cuotas": {
    "titulo": "Ver las cuotas",
    "enElChat": "Entrá a Cuotas en el menú: ves el mes, el monto, el vencimiento y si cada cuota está pagada, pendiente o vencida. Si tenés más de un hijo, arriba elegís de quién. Los pagos los registra la administración.",
    "enElChatPropio": "Entrá a Mis cuotas en el menú: ves el mes, el monto, el vencimiento y si cada cuota está pagada, pendiente o vencida. Tus pagos los registra la administración."
  },
  "ver-notas": {
    "titulo": "Ver las notas",
    "enElChat": "Entrá a Calificaciones en el menú: ves las evaluaciones que el profesor ya publicó, con su nota y el promedio. Si tenés más de un hijo, arriba elegís de quién. Lo que está en borrador no aparece.",
    "enElChatPropio": "Entrá a Mis notas en el menú: ves las evaluaciones que el profesor ya publicó, con tu nota y tu promedio. Lo que está en borrador no aparece."
  },
  "escribir-administracion": {
    "titulo": "Escribir a la administración",
    "enElChat": "Entrá a Mensajes en el menú, escribí tu consulta abajo y apretá Enter para enviarla. Te responde dirección o secretaría, y podés corregir o eliminar un mensaje durante los primeros 15 minutos.",
    "enElChatPropio": "Entrá a Chat con el instituto en el menú, escribí tu consulta abajo y apretá Enter para enviarla. Te responde dirección o secretaría, y podés corregir o eliminar un mensaje durante los primeros 15 minutos."
  },
  "datos-personales": {
    "titulo": "Ver los datos personales",
    "enElChat": "Entrá a Datos personales en el menú: ves los datos que el instituto tiene cargados de tu hijo. Es solo lectura: si algo está mal o falta, avisale a la administración por Mensajes y lo corrigen.",
    "enElChatPropio": "Entrá a Mis datos en el menú: ves los datos que el instituto tiene cargados tuyos. Si algo está mal o falta, avisale a la administración por Chat con el instituto y lo corrigen."
  }
};
