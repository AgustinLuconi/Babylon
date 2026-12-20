import { Router } from "express";
import { authMiddleware, requireRole } from "../../core/middlewares/authMiddleware";
import type { ProfesorController } from "./profesor.controller";

export function profesorRoutes(controller: ProfesorController): Router {
  const router = Router();

  router.get("/", authMiddleware, requireRole("admin"), controller.listar);
  // Solo id y nombre (sin datos de contacto): administración y secretaría los necesitan para ver quién da cada curso.
  router.get("/nombres", authMiddleware, requireRole("admin", "secretario"), controller.listarNombres);
  router.post("/", authMiddleware, requireRole("admin"), controller.crear);
  router.patch("/:id", authMiddleware, requireRole("admin"), controller.actualizar);

  return router;
}
