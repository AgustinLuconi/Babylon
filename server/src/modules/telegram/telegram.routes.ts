import { Router } from "express";
import { authMiddleware, requireRole } from "../../core/middlewares/authMiddleware";
import type { TelegramController } from "./telegram.controller";

// Conexión propia (cualquier cuenta) y, solo para el administrador, la lista de cuentas con Telegram y desconectar una.
export function telegramRoutes(controller: TelegramController): Router {
  const router = Router();

  router.get("/estado", authMiddleware, controller.estado);
  router.post("/vinculo", authMiddleware, controller.pedirEnlace);
  router.delete("/vinculo", authMiddleware, controller.desconectar);
  router.get("/preferencias", authMiddleware, controller.preferencias);
  router.patch("/preferencias/:tipo", authMiddleware, controller.fijarPreferencia);
  router.get("/avisos/ajustes", authMiddleware, requireRole("admin"), controller.ajustes);
  router.patch("/avisos/ajustes", authMiddleware, requireRole("admin"), controller.actualizarAjustes);
  router.get("/conexiones", authMiddleware, requireRole("admin"), controller.conexiones);
  router.delete("/conexiones/:usuarioId", authMiddleware, requireRole("admin"), controller.desconectarCuenta);

  return router;
}
