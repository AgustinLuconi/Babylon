// Los tutoriales guiados: datos puros, sin imports (así los lee también una prueba de `server/tests/`).
// Cada paso señala un elemento marcado con `data-tour="<pantalla>.<elemento>"` en el código de la pantalla: nunca se busca por
// clase CSS ni por texto, así un cambio de estilo no rompe un tutorial. Los tutoriales NUNCA guardan nada: donde una acción
// guardaría (confirmar un pago, crear una cuenta…) el paso solo la explica.

export type RolDeTutorial = "admin" | "secretario" | "profesor" | "padre";

export interface PasoDeTutorial {
  // `data-tour` del elemento. Sin él, el paso es un cartel centrado.
  tour?: string;
  titulo: string;
  texto: string;
  // Variante de `texto` para quien estudia solo (el panel del responsable en modo `propio`).
  textoPropio?: string;
  // Qué hacer si el elemento no está (la pantalla todavía no lo muestra): explicar igual, sin señalarlo, o saltear el paso.
  siNoEsta?: "explicar" | "saltear";
  // Un paso que pide apretar el elemento para seguir (abrir una ventana, ir a una pantalla): "Siguiente" queda apagado hasta
  // entonces. Solo para botones que abren cosas, nunca para uno que guarda.
  pideClic?: boolean;
  // El elemento vive dentro de una ventana (modal): si la persona la cierra, el tutorial termina solo.
  enModal?: boolean;
  // El elemento está en el menú lateral: en el celular se abre el cajón para mostrarlo y después se deja como estaba.
  enMenu?: boolean;
  // El paso ocurre en otra pantalla distinta a la del tutorial (después de un clic que navega): se espera a que cargue.
  pantalla?: string;
}

export interface Tutorial {
  id: string;
  roles: RolDeTutorial[];
  titulo: string;
  // Una línea: qué enseña (la ve la persona en el menú Ayuda y el asistente).
  descripcion: string;
  // Pantalla donde arranca: el motor navega hasta ahí si hace falta.
  ruta: string;
  // La bienvenida corta de cada rol no figura en el menú Ayuda ni se ofrece desde el asistente.
  bienvenida?: boolean;
  // Lo que el asistente responde en el chat cuando abre este tutorial: escrito a mano con los nombres reales del menú y de los
  // botones (el modelo no lo redacta: inventaba botones). Todos menos las bienvenidas. `enElChatPropio`: para quien estudia solo.
  enElChat?: string;
  enElChatPropio?: string;
  pasos: PasoDeTutorial[];
}

export const TUTORIALES: Tutorial[] = [
  // ───────────── Bienvenidas (una por rol, en la primera entrada) ─────────────
  ...(["admin", "secretario", "profesor", "padre"] as const).map(
    (rol): Tutorial => ({
      id: `bienvenida-${rol}`,
      roles: [rol],
      titulo: "Bienvenida",
      descripcion: "Un recorrido corto por el sistema.",
      ruta: "",
      bienvenida: true,
      pasos: [
        {
          titulo: "Bienvenido a Babylon",
          texto: "Te mostramos en un minuto dónde está lo principal. Podés saltar el recorrido cuando quieras.",
        },
        {
          tour: "layout.menu",
          enMenu: true,
          titulo: "El menú",
          texto: "Desde acá llegás a todas tus pantallas.",
        },
        {
          tour: "layout.asistente",
          titulo: "El asistente",
          texto: "Preguntale lo que necesites: te responde con datos reales y te lleva a la pantalla correcta.",
        },
        {
          tour: "layout.ayuda",
          titulo: "Ayuda",
          texto: "Acá están los tutoriales paso a paso. Podés repetirlos cuando quieras; ninguno guarda nada.",
        },
      ],
    }),
  ),

  // ───────────── Profesor ─────────────
  {
    id: "tomar-asistencia",
    roles: ["profesor"],
    titulo: "Tomar asistencia",
    descripcion: "Cómo marcar presentes, tardes y ausentes de una clase.",
    ruta: "/asistencia",
    enElChat:
      "Entrá a Asistencia en el menú y elegí el curso. La fecha arranca en la de hoy y la podés cambiar para cargar una clase anterior. Marcá a cada alumno como Presente, Tarde o Ausente, o usá «Marcar todos como presentes» y después cambiá a los que faltaron. Una ausencia justificada pide el motivo. Al final apretá «Confirmar asistencia» (si la clase es de otro día, el botón dice «Guardar asistencia»).",
    pasos: [
      { tour: "asistencia.curso", titulo: "Elegí el curso", texto: "Acá cambiás de curso si tenés más de uno." },
      { tour: "asistencia.fecha", titulo: "La clase", texto: "Por defecto es la de hoy. También podés cargar una clase anterior eligiendo otra fecha." },
      { tour: "asistencia.todos-presentes", titulo: "Todos presentes", texto: "Si vinieron casi todos, marcalos juntos y después cambiás a los que faltaron." },
      { tour: "asistencia.alumnos", titulo: "Uno por uno", texto: "En cada alumno elegí Presente, Tarde o Ausente. Una ausencia justificada pide el motivo." },
      {
        tour: "asistencia.guardar",
        titulo: "Guardar",
        texto: "Cuando terminás, este botón guarda la asistencia de toda la clase de una sola vez. En este tutorial no se guarda nada.",
      },
    ],
  },
  {
    id: "crear-evaluacion",
    roles: ["profesor"],
    titulo: "Crear una evaluación y cargar notas",
    descripcion: "Cómo cargar las notas de una evaluación y cómo crear una nueva.",
    ruta: "/calificaciones",
    enElChat:
      "Entrá a Calificaciones en el menú, elegí el curso y apretá «Nueva». Completá el nombre, el tipo y la fecha y apretá «Crear»: la evaluación queda en borrador. Después elegila, escribí la nota de cada alumno (de 0 a 10) y apretá «Guardar notas». Las familias todavía no las ven.",
    pasos: [
      { tour: "calificaciones.curso", titulo: "Elegí el curso", texto: "Las evaluaciones son de un curso: elegilo acá." },
      {
        tour: "calificaciones.notas",
        titulo: "Las notas",
        texto: "Con una evaluación elegida, escribís la nota de cada alumno (de 0 a 10, con coma o punto) y, si querés, una observación para la familia.",
        siNoEsta: "explicar",
      },
      {
        tour: "calificaciones.guardar-notas",
        titulo: "Guardar las notas",
        texto: "Guarda lo cargado como borrador: la familia todavía no lo ve. En este tutorial no se guarda nada.",
        siNoEsta: "explicar",
      },
      {
        tour: "calificaciones.nueva-evaluacion",
        pideClic: true,
        titulo: "Nueva evaluación",
        texto: "Para crear una evaluación nueva, apretá este botón.",
      },
      { tour: "calificaciones.eval-nombre", enModal: true, titulo: "El nombre", texto: "Ponele un nombre que la identifique, por ejemplo «Speaking Test 2»." },
      { tour: "calificaciones.eval-tipo", enModal: true, titulo: "El tipo", texto: "Examen, trabajo práctico, oral…: sirve para ordenar y filtrar." },
      { tour: "calificaciones.eval-fecha", enModal: true, titulo: "La fecha", texto: "Cuándo se toma o se tomó. Las próximas evaluaciones se avisan a la administración." },
      {
        tour: "calificaciones.eval-crear",
        enModal: true,
        titulo: "Crear",
        texto: "Este botón crea la evaluación (como borrador). En este tutorial no se crea nada: cerrá la ventana cuando quieras.",
      },
    ],
  },
  {
    id: "publicar-notas",
    roles: ["profesor"],
    titulo: "Publicar notas",
    descripcion: "Cómo hacer visibles las notas para las familias.",
    ruta: "/calificaciones",
    enElChat:
      "Entrá a Calificaciones en el menú, elegí el curso y la evaluación, y revisá que estén todas las notas. Apretá «Publicar notas»: recién ahí las familias las ven y reciben un aviso.",
    pasos: [
      { tour: "calificaciones.curso", titulo: "Elegí el curso", texto: "Primero el curso y después la evaluación que querés publicar." },
      {
        tour: "calificaciones.notas",
        titulo: "Revisá las notas",
        texto: "Una evaluación en borrador solo la ves vos. Antes de publicar, revisá que estén todas las notas.",
        siNoEsta: "explicar",
      },
      {
        tour: "calificaciones.publicar",
        titulo: "Publicar",
        texto: "Al publicar, las familias ven las notas y reciben un aviso. Es el único paso que las hace visibles. En este tutorial no se publica nada.",
        siNoEsta: "explicar",
      },
    ],
  },
  {
    id: "escribir-observacion",
    roles: ["profesor"],
    titulo: "Escribir una observación",
    descripcion: "Cómo dejar una observación sobre un alumno para su familia.",
    ruta: "/observaciones",
    enElChat:
      "Entrá a Observaciones en el menú y elegí el curso, el alumno y la categoría. Escribí el texto (la familia lo lee tal cual) y apretá «Enviar observación al responsable».",
    pasos: [
      { tour: "observaciones.curso", titulo: "El curso", texto: "Elegí el curso del alumno." },
      { tour: "observaciones.alumno", titulo: "El alumno", texto: "Después, el alumno sobre el que querés escribir." },
      { tour: "observaciones.categoria", titulo: "La categoría", texto: "Académico, comportamiento, felicitación… También podés crear categorías propias para tu curso." },
      { tour: "observaciones.texto", titulo: "El texto", texto: "Contá brevemente la situación: la familia la lee tal cual." },
      {
        tour: "observaciones.enviar",
        titulo: "Enviar",
        texto: "Este botón guarda la observación y la familia recibe un aviso. En este tutorial no se envía nada.",
      },
    ],
  },

  // ───────────── Secretaría y administración ─────────────
  {
    id: "registrar-pago",
    roles: ["secretario", "admin"],
    titulo: "Registrar un pago",
    descripcion: "Cómo cobrar una o varias cuotas de un alumno.",
    ruta: "/cuotas",
    enElChat:
      "Entrá a Cuotas en el menú y apretá «Registrar pago». Buscá al alumno por nombre o DNI, marcá las cuotas que paga, elegí el método y la fecha (por defecto, hoy) y apretá «Confirmar».",
    pasos: [
      { tour: "cuotas.resumen", titulo: "El resumen", texto: "Lo cobrado en el mes, la deuda y las cuotas por vencer." },
      { tour: "cuotas.pestanas", titulo: "Las cuotas", texto: "Vencidas, pendientes, cobradas o todas. Empieza en las vencidas, que son lo urgente." },
      { tour: "cuotas.registrar", pideClic: true, titulo: "Registrar pago", texto: "Para cobrar, apretá este botón." },
      { tour: "cuotas.buscar-alumno", enModal: true, titulo: "El alumno", texto: "Escribí el nombre o el DNI y elegí al alumno." },
      {
        tour: "cuotas.cuotas",
        enModal: true,
        titulo: "Las cuotas a cobrar",
        texto: "Al elegir al alumno aparecen sus cuotas pendientes y vencidas. Marcá una o varias: el total se calcula solo.",
        siNoEsta: "explicar",
      },
      { tour: "cuotas.metodo", enModal: true, titulo: "El método", texto: "Efectivo, transferencia, Mercado Pago u otro.", siNoEsta: "explicar" },
      { tour: "cuotas.fecha", enModal: true, titulo: "La fecha", texto: "Por defecto es hoy. Si cobraste antes, ponés el día real (nunca uno futuro).", siNoEsta: "explicar" },
      {
        tour: "cuotas.confirmar",
        enModal: true,
        titulo: "Confirmar",
        texto: "Este botón registra el pago de todas las cuotas marcadas, todo o nada. En este tutorial no se registra nada.",
        siNoEsta: "explicar",
      },
    ],
  },
  {
    id: "inscribir-alumno",
    roles: ["secretario", "admin"],
    titulo: "Inscribir un alumno",
    descripcion: "Cómo dar de alta a un alumno nuevo con su responsable.",
    ruta: "/alumnos/inscribir",
    enElChat:
      "Entrá a Alumnos en el menú y apretá «Nuevo alumno». Son cuatro pasos: los datos del alumno (alcanza con nombre y apellido), el curso, el responsable y la confirmación. Avanzás con «Siguiente» y la inscripción se guarda recién en el último paso.",
    pasos: [
      { tour: "inscribir.pasos", titulo: "Cuatro pasos", texto: "Datos del alumno, curso, responsable y confirmación." },
      { tour: "inscribir.nombre", titulo: "Nombre", texto: "Alcanza con el nombre y el apellido: el resto se puede completar después." },
      { tour: "inscribir.apellido", titulo: "Apellido", texto: "Si ya existe un alumno con ese nombre a cargo del mismo responsable, el sistema avisa." },
      {
        tour: "inscribir.siguiente",
        titulo: "Siguiente",
        texto: "En los pasos que siguen elegís el curso y el responsable (uno que ya existe, uno nuevo, o el mismo alumno si es adulto). Recién en el último paso se guarda la inscripción. En este tutorial no se guarda nada.",
      },
    ],
  },
  {
    id: "revisar-legajo",
    roles: ["secretario", "admin"],
    titulo: "Revisar el legajo de un alumno",
    descripcion: "Cómo buscar a un alumno y ver o corregir sus datos.",
    ruta: "/alumnos",
    enElChat:
      "Entrá a Alumnos en el menú, buscá por nombre, apellido o DNI y apretá «Ver legajo». Ahí tenés todo en pestañas (Información, Académico, Asistencia, Cuotas y Observaciones), y con «Editar datos» corregís lo que haga falta.",
    pasos: [
      { tour: "alumnos.buscar", titulo: "Buscar", texto: "Escribí el nombre, el apellido o el DNI. Los filtros de al lado acotan por ciclo, cuota, curso o documentación." },
      { tour: "alumnos.nuevo", titulo: "Nuevo alumno", texto: "Desde acá se inscribe un alumno nuevo." },
      {
        tour: "alumnos.ver-legajo",
        pideClic: true,
        titulo: "Ver el legajo",
        texto: "Para abrir el legajo de un alumno, apretá este botón.",
        siNoEsta: "saltear",
      },
      { tour: "legajo.pestanas", pantalla: "/alumnos/", titulo: "Las pestañas", texto: "Información, Académico, Asistencia, Cuotas y Observaciones: todo lo del alumno en un solo lugar.", siNoEsta: "explicar" },
      { tour: "legajo.editar", pantalla: "/alumnos/", titulo: "Editar los datos", texto: "Corregís lo que haga falta. Solo se guarda lo que cambiaste, y te avisa si otra persona lo cambió mientras tanto.", siNoEsta: "explicar" },
    ],
  },
  {
    id: "responder-familia",
    roles: ["secretario", "admin"],
    titulo: "Responder a una familia",
    descripcion: "Cómo leer y contestar los mensajes de las familias.",
    ruta: "/chats",
    enElChat:
      "Entrá a Chats en el menú y elegí la conversación de la familia: las que tienen mensajes nuevos están arriba. Escribí abajo y apretá Enter para enviar. Para escribirle primero a una familia, apretá «Nueva conversación» y buscala por nombre o DNI.",
    pasos: [
      { tour: "chats.lista", titulo: "Las conversaciones", texto: "Una por familia, con la que tiene mensajes nuevos arriba. Si alguien del equipo la lee, queda leída para todos." },
      { tour: "chats.escribir", titulo: "Escribir", texto: "Elegí una conversación y escribí acá. Enter envía.", siNoEsta: "explicar" },
      { tour: "chats.enviar", titulo: "Enviar", texto: "Podés corregir o eliminar un mensaje tuyo durante los primeros 15 minutos. En este tutorial no se envía nada.", siNoEsta: "explicar" },
      { tour: "chats.nueva", titulo: "Nueva conversación", texto: "Para escribirle primero a una familia, buscala acá por nombre o DNI." },
    ],
  },

  // ───────────── Solo administración ─────────────
  {
    id: "configurar-cuota",
    roles: ["admin"],
    titulo: "Configurar la cuota",
    descripcion: "Cómo cargar el valor de la cuota y su día de vencimiento.",
    ruta: "/configuracion",
    enElChat:
      "Entrá a Configuración en el menú y buscá «Cuota mensual». Cargá el valor y el día de vencimiento (del 1 al 28) y apretá «Guardar». El cambio rige para las cuotas que se generen desde ahora.",
    pasos: [
      { tour: "config.cuota", titulo: "Cuota mensual", texto: "Un solo valor para todo el instituto. Sin valor cargado no se genera ninguna cuota." },
      { tour: "config.valor-cuota", titulo: "El valor", texto: "Es lo que paga cada alumno por mes; desde el segundo hermano lleva 10% de descuento." },
      { tour: "config.dia-vencimiento", titulo: "El vencimiento", texto: "Del 1 al 28. Un cambio rige para las cuotas que se generen desde ahora: las ya generadas no se tocan." },
      { tour: "config.guardar-cuota", titulo: "Guardar", texto: "Guarda el valor y el día. En este tutorial no se guarda nada." },
    ],
  },
  {
    id: "crear-usuario",
    roles: ["admin"],
    titulo: "Crear un usuario",
    descripcion: "Cómo darle acceso al sistema a una persona.",
    ruta: "/usuarios",
    enElChat:
      "Entrá a Usuarios en el menú y apretá «Crear usuario». Elegí los roles (para responsable o profesor, elegí o cargá su ficha), escribí el email y la contraseña y apretá «Crear usuario» al pie de la ventana. En la pestaña «Sin cuenta» están quienes todavía no pueden entrar, cada uno con su botón «Crear cuenta».",
    pasos: [
      { tour: "usuarios.pestanas", titulo: "Cuentas y «Sin cuenta»", texto: "«Sin cuenta» lista a los responsables y profesores que todavía no pueden entrar al sistema." },
      { tour: "usuarios.crear", pideClic: true, titulo: "Crear usuario", texto: "Para dar de alta una cuenta, apretá este botón." },
      { tour: "usuarios.roles", enModal: true, titulo: "Los roles", texto: "Una persona puede tener más de uno (por ejemplo, dueña y profesora). Para responsable o profesor se elige o se carga su ficha." },
      { tour: "usuarios.email", enModal: true, titulo: "El email", texto: "Es el usuario de acceso. Si ya tiene cuenta, se le agrega el rol sin tocar su contraseña." },
      { tour: "usuarios.password", enModal: true, titulo: "La contraseña", texto: "La elegís vos y se la pasás a la persona: nadie la puede cambiar solo.", siNoEsta: "explicar" },
      { tour: "usuarios.crear-cuenta", enModal: true, titulo: "Crear la cuenta", texto: "Este botón crea la cuenta. En este tutorial no se crea nada." },
    ],
  },
  {
    id: "cargar-calendario",
    roles: ["admin"],
    titulo: "Cargar feriados y receso",
    descripcion: "Cómo cargar los días sin clases del ciclo.",
    ruta: "/configuracion",
    enElChat:
      "Entrá a Configuración en el menú y buscá «Inicio y fin de cada ciclo lectivo». Apretá «Agregar pausa», elegí el tipo (feriado, receso u otro), poné el nombre y las fechas y apretá «Guardar».",
    pasos: [
      { tour: "config.calendario", titulo: "El calendario del ciclo", texto: "Inicio y fin de cada ciclo y sus pausas. Los días de pausa no se toma asistencia; un receso no anula la cuota del mes." },
      { tour: "config.agregar-pausa", pideClic: true, titulo: "Agregar una pausa", texto: "Para cargar un feriado o el receso de invierno, apretá este botón." },
      { tour: "config.pausa-tipo", enModal: true, titulo: "El tipo", texto: "Feriado (un solo día), receso u otro." },
      { tour: "config.pausa-nombre", enModal: true, titulo: "El nombre", texto: "Por ejemplo «Día de la Independencia»." },
      { tour: "config.pausa-desde", enModal: true, titulo: "Las fechas", texto: "Desde y hasta, dentro del ciclo. Un feriado es un solo día." },
      { tour: "config.pausa-guardar", enModal: true, titulo: "Guardar", texto: "Este botón guarda la pausa. En este tutorial no se guarda nada." },
    ],
  },
  {
    id: "avisos-automaticos",
    roles: ["admin"],
    titulo: "Avisos automáticos",
    descripcion: "Cómo encender, apagar y ajustar las alertas de deuda y faltas.",
    ruta: "/configuracion",
    enElChat:
      "Entrá a Configuración en el menú y buscá «Automatizaciones». Cada regla tiene un interruptor para encenderla o apagarla y, debajo, el número a partir del cual avisa.",
    pasos: [
      { tour: "config.automatizaciones", titulo: "Automatizaciones", texto: "Reglas que se revisan solas cuando cambian los datos y todas las noches: deuda de cuotas, faltas seguidas y más." },
      { tour: "config.regla-interruptor", titulo: "Encender o apagar", texto: "Cada regla tiene su interruptor. Apagarla cierra sus alertas. Debajo ajustás el número. El aviso por WhatsApp a las familias está en desarrollo: por ahora las alertas se ven solo en la app." },
    ],
  },
  {
    id: "ver-reportes",
    roles: ["admin"],
    titulo: "Ver reportes",
    descripcion: "Cómo mirar los reportes académicos y financieros y exportarlos.",
    ruta: "/reportes",
    enElChat:
      "Entrá a Reportes en el menú y elegí la pestaña (Cierre académico, Anual o Financiero) y el ciclo. Con «Excel / CSV» descargás lo que ves y con «PDF» lo imprimís.",
    pasos: [
      { tour: "reportes.pestanas", titulo: "Tres reportes", texto: "Cierre académico, anual y financiero." },
      { tour: "reportes.ciclo", titulo: "El ciclo", texto: "Mirás el ciclo activo o uno anterior." },
      { tour: "reportes.exportar", titulo: "Exportar", texto: "Descargás lo que ves en Excel (CSV) o lo imprimís en PDF." },
    ],
  },

  // ───────────── Familias ─────────────
  {
    id: "ver-cuotas",
    roles: ["padre"],
    titulo: "Ver las cuotas",
    descripcion: "Cómo ver qué cuotas hay, cuáles están pagas y cuáles vencen.",
    ruta: "/mis-hijos/cuotas",
    enElChat:
      "Entrá a Cuotas en el menú: ves el mes, el monto, el vencimiento y si cada cuota está pagada, pendiente o vencida. Si tenés más de un hijo, arriba elegís de quién. Los pagos los registra la administración.",
    enElChatPropio:
      "Entrá a Mis cuotas en el menú: ves el mes, el monto, el vencimiento y si cada cuota está pagada, pendiente o vencida. Tus pagos los registra la administración.",
    pasos: [
      {
        titulo: "Las cuotas",
        texto: "Esta pantalla muestra las cuotas del instituto: cuáles están pagas, cuáles pendientes y cuáles vencidas.",
      },
      { tour: "familia.hijo", titulo: "Elegí al alumno", texto: "Con más de un hijo, acá cambiás de uno a otro.", siNoEsta: "saltear" },
      { tour: "familia.pestanas", titulo: "Las secciones", texto: "Resumen, notas, asistencia, cuotas y documentación.", textoPropio: "Resumen, notas, asistencia, cuotas y documentación de tu cursada." },
      {
        tour: "familia.cuotas",
        titulo: "Cada cuota",
        texto: "Ves el mes, el monto, el vencimiento y si está pagada, pendiente o vencida. Los pagos los registra la administración.",
        textoPropio: "Ves el mes, el monto, el vencimiento y si está pagada, pendiente o vencida. Tus pagos los registra la administración.",
      },
    ],
  },
  {
    id: "ver-notas",
    roles: ["padre"],
    titulo: "Ver las notas",
    descripcion: "Cómo ver las notas publicadas y el promedio.",
    ruta: "/mis-hijos/calificaciones",
    enElChat:
      "Entrá a Calificaciones en el menú: ves las evaluaciones que el profesor ya publicó, con su nota y el promedio. Si tenés más de un hijo, arriba elegís de quién. Lo que está en borrador no aparece.",
    enElChatPropio:
      "Entrá a Mis notas en el menú: ves las evaluaciones que el profesor ya publicó, con tu nota y tu promedio. Lo que está en borrador no aparece.",
    pasos: [
      {
        titulo: "Las notas",
        texto: "Esta pantalla muestra las notas de las evaluaciones que el profesor ya publicó y el promedio.",
      },
      { tour: "familia.hijo", titulo: "Elegí al alumno", texto: "Con más de un hijo, acá cambiás de uno a otro.", siNoEsta: "saltear" },
      {
        tour: "familia.notas",
        titulo: "Las notas",
        texto: "Ves las evaluaciones que el profesor ya publicó, con su nota y el promedio. Lo que está en borrador no aparece.",
        textoPropio: "Ves las evaluaciones que el profesor ya publicó, con tu nota y tu promedio. Lo que está en borrador no aparece.",
      },
    ],
  },
  {
    id: "escribir-administracion",
    roles: ["padre"],
    titulo: "Escribir a la administración",
    descripcion: "Cómo mandar una consulta al instituto.",
    ruta: "/chat",
    enElChat:
      "Entrá a Mensajes en el menú, escribí tu consulta abajo y apretá Enter para enviarla. Te responde dirección o secretaría, y podés corregir o eliminar un mensaje durante los primeros 15 minutos.",
    enElChatPropio:
      "Entrá a Chat con el instituto en el menú, escribí tu consulta abajo y apretá Enter para enviarla. Te responde dirección o secretaría, y podés corregir o eliminar un mensaje durante los primeros 15 minutos.",
    pasos: [
      { tour: "chat-familia.escribir", titulo: "Tu consulta", texto: "Escribí acá lo que necesitás. Enter envía." },
      {
        tour: "chat-familia.enviar",
        titulo: "Enviar",
        texto: "Te responde dirección o secretaría. Podés corregir o eliminar un mensaje durante los primeros 15 minutos. En este tutorial no se envía nada.",
      },
    ],
  },
  {
    id: "datos-personales",
    roles: ["padre"],
    titulo: "Ver los datos personales",
    descripcion: "Cómo ver los datos que el instituto tiene cargados.",
    ruta: "/mis-hijos/datos",
    enElChat:
      "Entrá a Datos personales en el menú: ves los datos que el instituto tiene cargados de tu hijo. Es solo lectura: si algo está mal o falta, avisale a la administración por Mensajes y lo corrigen.",
    enElChatPropio:
      "Entrá a Mis datos en el menú: ves los datos que el instituto tiene cargados tuyos. Si algo está mal o falta, avisale a la administración por Chat con el instituto y lo corrigen.",
    pasos: [
      {
        titulo: "Los datos personales",
        texto: "Esta pantalla muestra los datos que el instituto tiene cargados del alumno.",
        textoPropio: "Esta pantalla muestra los datos que el instituto tiene cargados tuyos.",
      },
      { tour: "familia.hijo", titulo: "Elegí al alumno", texto: "Con más de un hijo, acá cambiás de uno a otro.", siNoEsta: "saltear" },
      {
        tour: "familia.datos",
        titulo: "Los datos cargados",
        texto: "Es solo lectura. Si algo está mal o falta, avisale a la administración por Mensajes y lo corrigen.",
      },
    ],
  },
];

export const tutorialesDelRol = (rol: RolDeTutorial): Tutorial[] => TUTORIALES.filter((t) => !t.bienvenida && t.roles.includes(rol));
export const bienvenidaDelRol = (rol: RolDeTutorial): Tutorial | undefined => TUTORIALES.find((t) => t.bienvenida && t.roles.includes(rol));
export const buscarTutorial = (id: string): Tutorial | undefined => TUTORIALES.find((t) => t.id === id);
export const idsDeTutorialesDelRol = (rol: RolDeTutorial): string[] => tutorialesDelRol(rol).map((t) => t.id);
