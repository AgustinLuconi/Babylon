import express, { Router } from "express";
import type { WhatsappWebhookController } from "./whatsapp.webhook.controller";

// Se monta ANTES de `express.json()`: la firma se calcula sobre los bytes exactos que mandó YCloud, así que acá el cuerpo se
// recibe crudo. Sin sesión: la protege la firma.
export function whatsappWebhookRoutes(controller: WhatsappWebhookController): Router {
  const router = Router();
  router.post("/", express.raw({ type: () => true, limit: "1mb" }), controller.recibir);
  return router;
}
