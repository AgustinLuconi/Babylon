import express, { Router } from "express";
import { authMiddleware, requireRole } from "../../core/middlewares/authMiddleware";
import { limiteAsistente } from "../../core/middlewares/limitesDePedidos";
import type { AgenteController } from "./agente.controller";

export function agenteRoutes(controller: AgenteController): Router {
  const router = Router();
  // Todos los roles; el límite va después de la sesión porque se cuenta por cuenta.
  router.post("/chat", authMiddleware, requireRole("admin", "secretario", "profesor", "padre"), limiteAsistente, controller.chat);
  // Dictado por voz: cuerpo binario solo en esta ruta (el resto de la API recibe JSON). Sin `limiteAsistente`: dictar no es una
  // pregunta (cuenta al enviarse el texto); los topes de voz de cada cuenta y del instituto alcanzan. 2 MB de margen: la voz rechaza
  // desde 1 MB con un texto amable.
  const audio = express.raw({ type: (req) => /^audio\//i.test(req.headers["content-type"] ?? ""), limit: "2mb" });
  router.post("/voz", authMiddleware, requireRole("admin", "secretario", "profesor", "padre"), audio, controller.dictar);
  router.get("/conversacion", authMiddleware, requireRole("admin", "secretario", "profesor", "padre"), controller.ultima);
  router.post("/conversacion", authMiddleware, requireRole("admin", "secretario", "profesor", "padre"), controller.nueva);
  return router;
}
