import { Router } from "express";
import { authMiddleware, requireRole } from "../../core/middlewares/authMiddleware";
import type { WhatsappController } from "./whatsapp.controller";

// Todo lo de WhatsApp es solo de administración: ninguna familia ni profesor ve estos datos.
export function whatsappRoutes(controller: WhatsappController): Router {
  const router = Router();

  router.get("/estado", authMiddleware, requireRole("admin"), controller.estado);
  router.get("/envios", authMiddleware, requireRole("admin"), controller.envios);
  router.patch("/horario", authMiddleware, requireRole("admin"), controller.actualizarHorario);

  return router;
}
