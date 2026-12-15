import { Router } from "express";
import { authMiddleware, requireRole } from "../../core/middlewares/authMiddleware";
import { limiteAsistente } from "../../core/middlewares/limitesDePedidos";
import type { AgenteController } from "./agente.controller";

export function agenteRoutes(controller: AgenteController): Router {
  const router = Router();
  // Todos los roles; el límite va después de la sesión porque se cuenta por cuenta.
  router.post("/chat", authMiddleware, requireRole("admin", "secretario", "profesor", "padre"), limiteAsistente, controller.chat);
  router.get("/conversacion", authMiddleware, requireRole("admin", "secretario", "profesor", "padre"), controller.ultima);
  router.post("/conversacion", authMiddleware, requireRole("admin", "secretario", "profesor", "padre"), controller.nueva);
  return router;
}
