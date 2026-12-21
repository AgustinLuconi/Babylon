import { Router } from "express";
import { authMiddleware, requireRole } from "../../core/middlewares/authMiddleware";
import type { NivelController } from "./nivel.controller";

export function nivelRoutes(controller: NivelController): Router {
  const router = Router();

  // La lista la leen administración y secretaría; profesores y familias ven el nivel de sus cursos ya incluido en cada curso.
  router.get("/", authMiddleware, requireRole("admin", "secretario"), controller.listar);
  router.post("/", authMiddleware, requireRole("admin"), controller.crear);
  router.put("/orden", authMiddleware, requireRole("admin"), controller.reordenar);
  router.patch("/:id", authMiddleware, requireRole("admin"), controller.actualizar);
  router.delete("/:id", authMiddleware, requireRole("admin"), controller.eliminar);

  return router;
}
