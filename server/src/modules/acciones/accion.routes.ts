import { Router } from "express";
import { authMiddleware, requireRole } from "../../core/middlewares/authMiddleware";
import type { AccionController } from "./accion.controller";

// Todos los roles: qué acciones puede proponer cada uno lo dice el tipo (accion.tipos.ts), y cada propuesta es solo de su cuenta.
export function accionRoutes(controller: AccionController): Router {
  const router = Router();
  const todos = [authMiddleware, requireRole("admin", "secretario", "profesor", "padre")];
  router.get("/pendiente", ...todos, controller.pendiente);
  router.get("/:id", ...todos, controller.obtener);
  router.post("/:id/confirmar", ...todos, controller.confirmar);
  router.post("/:id/cancelar", ...todos, controller.cancelar);
  return router;
}
