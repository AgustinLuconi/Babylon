// Express 5 reenvía nativamente a next(err) cuando un handler async rechaza
// una promesa (antes hacía falta "express-async-errors" para esto en
// Express 4; el paquete además dejó de funcionar en Express 5, porque
// parcheaba un archivo interno — express/lib/router/layer — que cambió de
// lugar en la v5).
import express from "express";
import cors from "cors";
import { config } from "./core/config";
import { configurarRed } from "./core/red";
import { errorHandler } from "./core/middlewares/errorHandler";
import { tiempoRealRoutes } from "./core/tiempoReal";
import { container } from "./container";
import { usuarioRoutes } from "./modules/usuarios/usuario.routes";
import { cicloRoutes } from "./modules/ciclos/ciclo.routes";
import { padreRoutes } from "./modules/padres/padre.routes";
import { profesorRoutes } from "./modules/profesores/profesor.routes";
import { alumnoRoutes } from "./modules/alumnos/alumno.routes";
import { cursoRoutes } from "./modules/cursos/curso.routes";
import { nivelRoutes } from "./modules/niveles/nivel.routes";
import { asistenciaRoutes } from "./modules/asistencia/asistencia.routes";
import { cuotaRoutes } from "./modules/cuotas/cuota.routes";
import { iniciarMantenimientoDeCuotas } from "./modules/cuotas/cuota.scheduler";
import { iniciarDepuracionDeSesiones } from "./modules/usuarios/sesion.scheduler";
import { configuracionRoutes } from "./modules/configuraciones/configuracion.routes";
import { documentoRoutes } from "./modules/documentos/documento.routes";
import { calificacionRoutes } from "./modules/calificaciones/calificacion.routes";
import { observacionRoutes } from "./modules/observaciones/observacion.routes";
import { chatRoutes } from "./modules/chats/chat.routes";
import { reporteRoutes } from "./modules/reportes/reporte.routes";
import { notificacionRoutes } from "./modules/notificaciones/notificacion.routes";
import { iniciarAvisosPeriodicos } from "./modules/notificaciones/notificacion.scheduler";
import { automatizacionRoutes } from "./modules/automatizaciones/automatizacion.routes";
import { iniciarAutomatizaciones } from "./modules/automatizaciones/automatizacion.scheduler";
import { iniciarWhatsapp } from "./modules/whatsapp/whatsapp.scheduler";
import { whatsappRoutes } from "./modules/whatsapp/whatsapp.routes";
import { telegramRoutes } from "./modules/telegram/telegram.routes";
import { iniciarTelegram } from "./modules/telegram/telegram.scheduler";
import { agenteRoutes } from "./modules/agente/agente.routes";
import { accionRoutes } from "./modules/acciones/accion.routes";
import { iniciarAcciones } from "./modules/acciones/accion.scheduler";
import { iniciarLimpiezaDelAgente } from "./modules/agente/agente.scheduler";
import { whatsappWebhookRoutes } from "./modules/whatsapp/whatsapp.webhook.routes";

// Conexiones salientes lentas (Telegram desde la red de desarrollo): ver core/red.ts.
configurarRed();

const app = express();

const trustProxy = config.TRUST_PROXY;
app.set("trust proxy", trustProxy === "false" ? false : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

app.use(cors({ origin: config.CORS_ORIGIN }));
// El webhook de Meta recibe el cuerpo crudo (la firma se calcula sobre esos bytes): va antes de express.json().
app.use("/api/whatsapp/webhook", whatsappWebhookRoutes(container.whatsappWebhookController));
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.use("/api/auth", usuarioRoutes(container.usuarioController));
app.use("/api/ciclos", cicloRoutes(container.cicloController, container.paseDeAnioController));
app.use("/api/padres", padreRoutes(container.padreController));
app.use("/api/profesores", profesorRoutes(container.profesorController));
app.use("/api/alumnos", alumnoRoutes(container.alumnoController));
app.use("/api/niveles", nivelRoutes(container.nivelController));
app.use("/api/cursos", cursoRoutes(container.cursoController));
app.use("/api/asistencia", asistenciaRoutes(container.asistenciaController));
app.use("/api/configuracion", configuracionRoutes(container.configuracionController));
app.use("/api/cuotas", cuotaRoutes(container.cuotaController));
app.use("/api/documentos", documentoRoutes(container.documentoController));
app.use("/api/calificaciones", calificacionRoutes(container.calificacionController));
app.use("/api/observaciones", observacionRoutes(container.observacionController));
app.use("/api/chats", chatRoutes(container.chatController));
app.use("/api/reportes", reporteRoutes(container.reporteController));
app.use("/api/notificaciones", notificacionRoutes(container.notificacionController));
app.use("/api/automatizaciones", automatizacionRoutes(container.automatizacionController));
app.use("/api/whatsapp", whatsappRoutes(container.whatsappController));
app.use("/api/telegram", telegramRoutes(container.telegramController));
app.use("/api/agente", agenteRoutes(container.agenteController));
app.use("/api/acciones", accionRoutes(container.accionController));
app.use("/api/tiempo-real", tiempoRealRoutes(container.canalEnVivo, container.validadorDeSesion));

app.use(errorHandler);

app.listen(config.PORT, "0.0.0.0", () => {
  console.log(`Babylon API escuchando en http://localhost:${config.PORT}`);
  void container.almacenDeArchivos.prepararCarpeta();
  iniciarMantenimientoDeCuotas(container.cuotaService);
  iniciarDepuracionDeSesiones(container.usuarioService);
  iniciarAvisosPeriodicos(container.notificacionService);
  iniciarAutomatizaciones(container.automatizacionService);
  iniciarWhatsapp(container.whatsappService);
  iniciarTelegram(container.entornoTelegram, container.clienteTelegram, container.telegramService, container.avisosTelegramService);
  iniciarLimpiezaDelAgente(container.agenteRepository);
  iniciarAcciones(container.accionService, (vencidas) => container.telegramService.cerrarPropuestasVencidas(vencidas));
  container.activarEnvioInmediato();
});
