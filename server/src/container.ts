import { randomUUID } from "node:crypto";
import { configurarValidadorDeSesion } from "./core/middlewares/authMiddleware";
import { prisma } from "./core/database";
import { PrismaUnitOfWork } from "./core/adapters/PrismaUnitOfWork";
import { CanalEnMemoria } from "./core/adapters/CanalEnMemoria";
import { TableroDeAnuncios } from "./core/eventos";
import type { EventosDelSistema } from "./eventos";

import { PrismaSesionRepository } from "./modules/usuarios/sesion.repository.prisma";
import { crearValidadorDeSesion } from "./modules/usuarios/sesion.validador";
import { PrismaUsuarioRepository } from "./modules/usuarios/usuario.repository.prisma";
import { UsuarioService } from "./modules/usuarios/usuario.service";
import { UsuarioController } from "./modules/usuarios/usuario.controller";

import { PrismaCicloRepository } from "./modules/ciclos/ciclo.repository.prisma";
import { CicloService } from "./modules/ciclos/ciclo.service";
import { CicloController } from "./modules/ciclos/ciclo.controller";
import { PaseDeAnioController } from "./modules/ciclos/paseDeAnio.controller";
import { PaseDeAnioService } from "./modules/ciclos/paseDeAnio.service";
import { crearVerificadorDeCiclo } from "./modules/ciclos/ciclo.guarda";

import { PrismaPadreRepository } from "./modules/padres/padre.repository.prisma";
import { PadreService } from "./modules/padres/padre.service";
import { PadreController } from "./modules/padres/padre.controller";

import { PrismaProfesorRepository } from "./modules/profesores/profesor.repository.prisma";
import { ProfesorService } from "./modules/profesores/profesor.service";
import { ProfesorController } from "./modules/profesores/profesor.controller";

import { PrismaAlumnoRepository } from "./modules/alumnos/alumno.repository.prisma";
import { AlumnoService } from "./modules/alumnos/alumno.service";
import { AlumnoController } from "./modules/alumnos/alumno.controller";

import { PrismaCursoRepository } from "./modules/cursos/curso.repository.prisma";
import { PrismaNivelRepository } from "./modules/niveles/nivel.repository.prisma";
import { NivelService } from "./modules/niveles/nivel.service";
import { NivelController } from "./modules/niveles/nivel.controller";
import { CursoService } from "./modules/cursos/curso.service";
import { CursoController } from "./modules/cursos/curso.controller";

import { PrismaAsistenciaRepository } from "./modules/asistencia/asistencia.repository.prisma";
import { AsistenciaService } from "./modules/asistencia/asistencia.service";
import { AsistenciaController } from "./modules/asistencia/asistencia.controller";

import { PrismaCuotaRepository } from "./modules/cuotas/cuota.repository.prisma";
import { CuotaService } from "./modules/cuotas/cuota.service";
import { NotificacionService } from "./modules/notificaciones/notificacion.service";
import { PrismaNotificacionRepository } from "./modules/notificaciones/notificacion.repository.prisma";
import { PrismaCriteriosDeAvisos } from "./modules/notificaciones/notificacion.criterios.prisma";
import { suscribirAvisos } from "./modules/notificaciones/notificacion.suscripciones";
import { NotificacionController } from "./modules/notificaciones/notificacion.controller";
import { PrismaConfiguracionRepository } from "./modules/configuraciones/configuracion.repository.prisma";
import { ConfiguracionService } from "./modules/configuraciones/configuracion.service";
import { ConfiguracionController } from "./modules/configuraciones/configuracion.controller";
import { CuotaController } from "./modules/cuotas/cuota.controller";

import { PrismaDocumentoRepository } from "./modules/documentos/documento.repository.prisma";
import { config } from "./core/config";
import { AlmacenEnDisco } from "./core/adapters/almacenEnDisco";
import { DocumentoService } from "./modules/documentos/documento.service";
import { DocumentoController } from "./modules/documentos/documento.controller";

import { PrismaCalificacionRepository } from "./modules/calificaciones/calificacion.repository.prisma";
import { CalificacionService } from "./modules/calificaciones/calificacion.service";
import { CalificacionController } from "./modules/calificaciones/calificacion.controller";

import { PrismaAutomatizacionRepository } from "./modules/automatizaciones/automatizacion.repository.prisma";
import { PrismaEvaluadoresDeReglas } from "./modules/automatizaciones/automatizacion.evaluadores.prisma";
import { AutomatizacionController } from "./modules/automatizaciones/automatizacion.controller";
import { AutomatizacionService } from "./modules/automatizaciones/automatizacion.service";
import { suscribirAutomatizaciones } from "./modules/automatizaciones/automatizacion.suscripciones";

import { PrismaEnvioWhatsappRepository } from "./modules/whatsapp/whatsapp.repository.prisma";
import { PrismaDestinosDeAviso } from "./modules/whatsapp/whatsapp.destinos.prisma";
import { WhatsappService } from "./modules/whatsapp/whatsapp.service";
import { suscribirWhatsapp } from "./modules/whatsapp/whatsapp.suscripciones";
import { WhatsappController } from "./modules/whatsapp/whatsapp.controller";
import { WhatsappWebhookController } from "./modules/whatsapp/whatsapp.webhook.controller";
import { leerEntorno } from "./modules/whatsapp/whatsapp.entorno";
import { elegirMensajero } from "./modules/whatsapp/whatsapp.mensajero";
import { leerEntornoTelegram } from "./modules/telegram/telegram.entorno";
import { elegirClienteTelegram } from "./modules/telegram/telegram.api";
import { PrismaTelegramRepository } from "./modules/telegram/telegram.repository.prisma";
import { TelegramService } from "./modules/telegram/telegram.service";
import { suscribirAvisosTelegram, suscribirTelegram } from "./modules/telegram/telegram.suscripciones";
import { AvisosTelegramService } from "./modules/telegram/telegram.avisos.service";
import { PrismaAvisosTelegramRepository } from "./modules/telegram/telegram.avisos.repository.prisma";
import { PrismaDestinosDeTelegram } from "./modules/telegram/telegram.destinos.prisma";
import { TelegramController } from "./modules/telegram/telegram.controller";
import { AccionService } from "./modules/acciones/accion.service";
import { PrismaAccionRepository } from "./modules/acciones/accion.repository.prisma";
import { accionMensajeAlInstituto, RegistroDeAcciones } from "./modules/acciones/accion.tipos";
import { accionesDelProfesor } from "./modules/acciones/accion.profesor";
import { accionesDelInstituto } from "./modules/acciones/accion.instituto";
import { AccionController } from "./modules/acciones/accion.controller";
import { AccionesParaTelegram } from "./modules/acciones/accion.telegram";
import { leerEntornoLlm } from "./modules/agente/agente.entorno";
import { elegirLlmClient } from "./modules/agente/agente.llm.elegir";
import { AgenteController } from "./modules/agente/agente.controller";
import { LecturasConServices } from "./modules/agente/agente.lecturas";
import { PrismaAgenteRepository } from "./modules/agente/agente.repository.prisma";
import { AgenteService } from "./modules/agente/agente.service";
import { AsistenteParaTelegram } from "./modules/agente/agente.telegram";
import { VozParaTelegram } from "./modules/agente/agente.voz";
import { leerEntornoDeVoz } from "./modules/agente/agente.voz.entorno";
import { TranscriptorGroq } from "./modules/agente/agente.transcriptor.groq";
import { PresupuestoDeTokens } from "./modules/agente/agente.presupuesto";
import { enteroDeEntorno } from "./core/middlewares/limitesDePedidos";

import { PrismaObservacionRepository } from "./modules/observaciones/observacion.repository.prisma";
import { ObservacionService } from "./modules/observaciones/observacion.service";
import { ObservacionController } from "./modules/observaciones/observacion.controller";

import { PrismaChatRepository } from "./modules/chats/chat.repository.prisma";
import { suscribirChatEnVivo } from "./modules/chats/chat.tiempoReal";
import { PrismaDestinatariosDeCambios } from "./modules/cambios/cambio.destinatarios.prisma";
import { suscribirDifusionDeCambios } from "./modules/cambios/cambio.difusion";
import { ChatService } from "./modules/chats/chat.service";
import { ChatController } from "./modules/chats/chat.controller";

import { ReporteService } from "./modules/reportes/reporte.service";
import { ReporteController } from "./modules/reportes/reporte.controller";

// --- Repositorios: Prisma real, conectado a PostgreSQL. Los datos de
// desarrollo ya no se siembran acá — correr `npm run prisma:seed`. ---
const usuarioRepository = new PrismaUsuarioRepository(prisma);
const sesionRepository = new PrismaSesionRepository(prisma);
// El mismo validador sirve a authMiddleware y al canal en vivo (que vuelve a validar las conexiones abiertas).
const validadorDeSesion = crearValidadorDeSesion(sesionRepository);
configurarValidadorDeSesion(validadorDeSesion);
const canalEnVivo = new CanalEnMemoria(validadorDeSesion);
const cicloRepository = new PrismaCicloRepository(prisma);
const padreRepository = new PrismaPadreRepository(prisma);
const profesorRepository = new PrismaProfesorRepository(prisma);
const alumnoRepository = new PrismaAlumnoRepository(prisma);
const cursoRepository = new PrismaCursoRepository(prisma);
const nivelRepository = new PrismaNivelRepository(prisma);
const asistenciaRepository = new PrismaAsistenciaRepository(prisma);
const cuotaRepository = new PrismaCuotaRepository(prisma);
const configuracionRepository = new PrismaConfiguracionRepository(prisma);
const documentoRepository = new PrismaDocumentoRepository(prisma);
const calificacionRepository = new PrismaCalificacionRepository(prisma);
const observacionRepository = new PrismaObservacionRepository(prisma);
const chatRepository = new PrismaChatRepository(prisma);
const unitOfWork = new PrismaUnitOfWork(prisma);
// Tablero de anuncios entre módulos: los services publican lo que pasa y los avisos se suscriben (ver más abajo).
const tablero = new TableroDeAnuncios<EventosDelSistema>();

// --- Servicios ---
// Guarda del bloqueo de ciclos: la reciben los services que escriben algo que pertenece a un ciclo.
const verificadorDeCiclo = crearVerificadorDeCiclo(cicloRepository, cursoRepository);
const cicloService = new CicloService(cicloRepository, unitOfWork, tablero, verificadorDeCiclo);
const padreService = new PadreService(padreRepository, usuarioRepository, profesorRepository, alumnoRepository, unitOfWork, tablero);
const profesorService = new ProfesorService(profesorRepository, usuarioRepository, sesionRepository, padreRepository, unitOfWork, tablero);
const usuarioService = new UsuarioService(usuarioRepository, sesionRepository, profesorRepository, padreRepository, padreService, profesorService, unitOfWork, tablero);
const cuotaService = new CuotaService(cuotaRepository, alumnoRepository, cicloRepository, configuracionRepository, unitOfWork, tablero);
const configuracionService = new ConfiguracionService(configuracionRepository, tablero);
const alumnoService = new AlumnoService(
  alumnoRepository,
  cursoRepository,
  profesorRepository,
  cicloRepository,
  padreRepository,
  padreService,
  cuotaService,
  unitOfWork,
  tablero,
  verificadorDeCiclo,
);
const paseDeAnioService = new PaseDeAnioService(cicloService, cicloRepository, cursoRepository, alumnoRepository, alumnoService, unitOfWork, tablero, verificadorDeCiclo);
const nivelService = new NivelService(nivelRepository, unitOfWork, tablero);
const cursoService = new CursoService(cursoRepository, profesorRepository, cicloRepository, nivelRepository, unitOfWork, tablero, verificadorDeCiclo);
const asistenciaService = new AsistenciaService(asistenciaRepository, cursoRepository, alumnoRepository, unitOfWork, tablero, verificadorDeCiclo);
const almacenDeArchivos = new AlmacenEnDisco(config.ARCHIVOS_DIR);
const documentoService = new DocumentoService(documentoRepository, alumnoRepository, unitOfWork, tablero, almacenDeArchivos);
const calificacionService = new CalificacionService(
  calificacionRepository,
  cursoRepository,
  alumnoRepository,
  unitOfWork,
  tablero,
  verificadorDeCiclo,
);
const observacionService = new ObservacionService(observacionRepository, alumnoRepository, cursoRepository, usuarioRepository, unitOfWork, tablero, verificadorDeCiclo);
const chatService = new ChatService(chatRepository, usuarioRepository, padreRepository, unitOfWork, tablero);
const reporteService = new ReporteService(prisma, documentoRepository);
const notificacionService = new NotificacionService(
  new PrismaNotificacionRepository(prisma),
  new PrismaCriteriosDeAvisos(prisma, documentoRepository, alumnoRepository),
  canalEnVivo,
  unitOfWork,
);

// ORDEN: automatizaciones se suscribe ANTES que los avisos. Así, en cada operación, los bloqueos se toman siempre en el mismo
// orden (primero la regla, después los avisos alumno_con_* que salen de sus alertas, después el resto de los tipos) y dos
// operaciones simultáneas (guardar asistencia y editar un curso, cobrar y activar un ciclo…) nunca se traban entre sí.
// Automatizaciones: las reglas se revisan con los anuncios de cuotas, asistencia, alumnos y ciclos.
const automatizacionRepository = new PrismaAutomatizacionRepository(prisma);
// WhatsApp en pausa (sin WHATSAPP_EN_PAUSA=no): se lee antes porque también frena cambiar el aviso de las reglas.
const entornoWhatsapp = leerEntorno();
const automatizacionService = new AutomatizacionService(automatizacionRepository, new PrismaEvaluadoresDeReglas(prisma), unitOfWork, tablero, { whatsappEnPausa: entornoWhatsapp.enPausa });
suscribirAutomatizaciones(tablero, automatizacionService);
suscribirAvisos(tablero, notificacionService);
// WhatsApp: el aviso inicial se guarda en el buzón de salida dentro de la transacción que abre la alerta. No toma ningún bloqueo de
// regla, así que su lugar en el orden no cambia los bloqueos. Sin credenciales de Meta, el mensajero solo registra.
const mensajero = elegirMensajero(entornoWhatsapp);
const whatsappService = new WhatsappService(new PrismaEnvioWhatsappRepository(prisma), automatizacionRepository, configuracionRepository, new PrismaDestinosDeAviso(prisma), mensajero, unitOfWork, tablero, { enPausa: entornoWhatsapp.enPausa });
suscribirWhatsapp(tablero, whatsappService);
// Telegram: sin TELEGRAM_MODO el cliente solo registra (no sale a la red). Quién recibe lo que llega al bot lo arranca server.ts.
const entornoTelegram = leerEntornoTelegram();
const clienteTelegram = elegirClienteTelegram(entornoTelegram);
const telegramService = new TelegramService(new PrismaTelegramRepository(prisma), clienteTelegram, unitOfWork, { usuarioDelBot: entornoTelegram.usuarioDelBot }, tablero);
suscribirTelegram(tablero, telegramService);
const avisosTelegramService = new AvisosTelegramService(new PrismaAvisosTelegramRepository(prisma), new PrismaDestinosDeTelegram(prisma), automatizacionRepository, configuracionRepository, clienteTelegram, unitOfWork, { urlApp: entornoTelegram.urlApp, ignorarFranja: entornoTelegram.ignorarFranja }, tablero);
suscribirAvisosTelegram(tablero, avisosTelegramService);
// Asistente de IA: el cliente de modelos sale del entorno (LLM_*). `null` = sin proveedor: el agente responde su texto fijo.
// Cambiar de proveedor es solo esto y `.env`; el agente, sus herramientas y sus prompts no lo conocen.
const llm = elegirLlmClient(leerEntornoLlm());
const agenteRepository = new PrismaAgenteRepository(prisma);
// Acciones que el asistente propone y la persona confirma con un botón (web y Telegram). Cada una llama al caso de uso de siempre.
const familiasConAviso = {
  // Mismo criterio de los avisos de notas: responsables con cuenta activa y rol padre.
  async padresConCuentaActiva() {
    const activas = new Set((await usuarioService.listarUsuarios()).filter((u) => u.estado === "activo" && u.roles.includes("padre")).map((u) => u.id));
    return new Set((await padreService.listarPadres()).filter((p) => p.usuarioId && activas.has(p.usuarioId)).map((p) => p.id));
  },
};
const accionService = new AccionService(
  new PrismaAccionRepository(prisma),
  new RegistroDeAcciones([accionMensajeAlInstituto(chatService, padreService), ...accionesDelProfesor({ profesorService, alumnoService, asistenciaService, calificacionService, observacionService, familias: familiasConAviso }), ...accionesDelInstituto({ cuotaService, chatService, padreService, alumnoService, observacionService, cursoService, cicloService })]),
  usuarioRepository,
  unitOfWork,
  { registrar: (u) => agenteRepository.registrarUso({ id: randomUUID(), conversacionId: u.conversacionId, usuarioId: u.usuarioId, telefono: null, rol: u.rol, canal: u.canal, herramienta: u.herramienta, argumentos: u.argumentos, resultado: u.resultado, detalle: u.detalle, duracionMs: 0, creadoEn: u.ahora }) },
);
const agenteService = new AgenteService(llm, agenteRepository, new LecturasConServices({
    accionService,
    familias: familiasConAviso,
    padreService,
    profesorService,
    usuarioService,
    chatService,
    alumnoService,
    cursoService,
    cuotaService,
    asistenciaService,
    calificacionService,
    observacionService,
    cicloService,
    configuracionService,
    notificacionService,
    automatizacionService,
  }),
  undefined,
  { presupuesto: new PresupuestoDeTokens(enteroDeEntorno("AGENTE_TOKENS_POR_MINUTO", 8_000, 1_000, 1_000_000)) },
);
// El bot de Telegram contesta consultas con el mismo asistente (canal `telegram`: el mismo verificador y las mismas herramientas de lectura).
telegramService.conectarAsistente(new AsistenteParaTelegram(agenteService, padreService, observacionService, profesorService));
telegramService.conectarAvisos(avisosTelegramService);
telegramService.conectarAcciones(new AccionesParaTelegram(accionService, padreService));
// Notas de voz: Whisper de Groq con la misma GROQ_API_KEY del asistente (sin clave, el bot responde que todavía no puede escuchar audios).
const entornoVoz = leerEntornoDeVoz();
// Una sola instancia para Telegram y para el dictado de la web: los topes de audios (por cuenta, por día y por hora) son comunes.
const vozDelAsistente = new VozParaTelegram(entornoVoz.claveGroq ? new TranscriptorGroq(entornoVoz.claveGroq) : null, entornoVoz);
telegramService.conectarVoz(vozDelAsistente);
// Sesiones cerradas por cualquier camino: después de confirmar, el canal corta las conexiones en vivo que ya no valen.
tablero.alConfirmarse("sesiones.cerradas", ({ usuarioId, motivo }) => canalEnVivo.revisarSesiones(usuarioId, motivo));
suscribirChatEnVivo(tablero, canalEnVivo);
suscribirDifusionDeCambios(tablero, canalEnVivo, new PrismaDestinatariosDeCambios(prisma), async (id) => (await usuarioRepository.findById(id))?.nombre ?? "");

// --- Composition root: lo único que server.ts necesita para montar rutas ---
export const container = {
  // Expuesto para preparar la carpeta de archivos al arrancar (ver server.ts).
  almacenDeArchivos,
  // Expuesto para la tarea periódica de cuotas (ver server.ts).
  cuotaService,
  configuracionService,
  // Expuesto para la revisión diaria de las automatizaciones y para verificar sus reglas.
  automatizacionService,
  // Expuesto para las tareas periódicas de avisos y para verificar con fechas fijas.
  notificacionService,
  // Expuestos para el enviador de WhatsApp (ver server.ts) y para verificarlo.
  whatsappService,
  mensajero,
  llm,
  // Expuesto para la limpieza diaria de conversaciones y auditoría (ver server.ts).
  agenteRepository,
  // Solo lo llama server.ts: al abrirse una alerta, el aviso sale apenas se confirma la operación (sin esperar al minuto). Los
  // scripts de prueba que usan este container no lo activan, así que nunca compiten con un enviador.
  activarEnvioInmediato: () =>
    tablero.alConfirmarse("alertas.abiertas", () => {
      void whatsappService.enviarPendientes().catch((error) => console.error("[whatsapp] falló el envío inmediato:", error));
    }),
  // Expuestos para la ruta en vivo (ver server.ts).
  canalEnVivo,
  validadorDeSesion,
  // Expuesta para verificar los flujos (la barrida de la batería usa la misma guarda que los services).
  verificadorDeCiclo,
  // Expuestos para verificar las reglas de ciclo directamente sobre los services reales (scripts de la batería).
  cicloService,
  paseDeAnioService,
  cursoService,
  alumnoService,
  asistenciaService,
  calificacionService,
  observacionService,
  // Expuesto para verificar el asistente de Telegram contra la base (y las acciones de secretaría que escriben a las familias).
  chatService,
  padreService,
  familiasConAviso,
  profesorService,
  // Expuesto para la depuración diaria de sesiones y para verificar los flujos.
  usuarioService,
  configuracionController: new ConfiguracionController(configuracionService),
  usuarioController: new UsuarioController(usuarioService),
  cicloController: new CicloController(cicloService),
  paseDeAnioController: new PaseDeAnioController(paseDeAnioService),
  padreController: new PadreController(padreService),
  profesorController: new ProfesorController(profesorService),
  alumnoController: new AlumnoController(alumnoService, padreService),
  nivelController: new NivelController(nivelService),
  cursoController: new CursoController(cursoService, profesorService, alumnoService),
  asistenciaController: new AsistenciaController(asistenciaService, profesorService, padreService),
  cuotaController: new CuotaController(cuotaService, padreService),
  documentoController: new DocumentoController(documentoService, padreService),
  calificacionController: new CalificacionController(calificacionService, profesorService, padreService),
  observacionController: new ObservacionController(observacionService, padreService, profesorService),
  chatController: new ChatController(chatService, padreService),
  reporteController: new ReporteController(reporteService),
  notificacionController: new NotificacionController(notificacionService),
  automatizacionController: new AutomatizacionController(automatizacionService),
  whatsappController: new WhatsappController(whatsappService),
  telegramController: new TelegramController(telegramService, avisosTelegramService),
  // Expuestos para server.ts (recepción de mensajes del bot) y para las pruebas.
  telegramService,
  avisosTelegramService,
  clienteTelegram,
  entornoTelegram,
  agenteController: new AgenteController(agenteService, padreService, profesorService, vozDelAsistente),
  // Expuestos para server.ts (tarea de vencimiento) y para verificar el motor de acciones.
  accionService,
  accionController: new AccionController(accionService),
  whatsappWebhookController: new WhatsappWebhookController(whatsappService, entornoWhatsapp),
};
