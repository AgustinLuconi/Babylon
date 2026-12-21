import express, { Router } from "express";
import { authMiddleware, requireRole } from "../../core/middlewares/authMiddleware";
import type { DocumentoController } from "./documento.controller";

const TIPOS = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
// Cuerpo crudo solo en esta ruta; 6 MB de margen: el tope real (5 MB) lo controla el service con un 400 claro.
const archivo = express.raw({ type: TIPOS, limit: "6mb" });

export function documentoRoutes(controller: DocumentoController): Router {
  const router = Router();

  router.get("/faltantes", authMiddleware, requireRole("admin", "secretario"), controller.listarFaltantes);

  router.get(
    "/alumnos/:alumnoId",
    authMiddleware,
    requireRole("admin", "secretario", "padre"),
    controller.listarPorAlumno,
  );
  router.patch(
    "/alumnos/:alumnoId/cargar",
    authMiddleware,
    requireRole("admin", "secretario"),
    controller.marcarCargado,
  );
  router.put("/alumnos/:alumnoId/:tipo/archivo", authMiddleware, requireRole("admin", "secretario", "padre"), archivo, controller.subirArchivo);
  router.get("/alumnos/:alumnoId/:tipo/archivo", authMiddleware, requireRole("admin", "secretario", "padre"), controller.verArchivo);
  router.post("/autorizacion-imagen", authMiddleware, requireRole("padre"), controller.autorizarImagen);
  router.get(
    "/alumnos/:alumnoId/autorizacion-imagen",
    authMiddleware,
    requireRole("admin", "secretario", "padre"),
    controller.obtenerAutorizacionImagen,
  );
  router.patch(
    "/alumnos/:alumnoId/autorizacion-imagen/manual",
    authMiddleware,
    requireRole("admin", "secretario"),
    controller.marcarAutorizacionManual,
  );
  router.patch(
    "/alumnos/:alumnoId/autorizacion-imagen/revocar",
    authMiddleware,
    requireRole("admin", "secretario"),
    controller.revocarAutorizacion,
  );

  return router;
}
