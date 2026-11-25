import type { Request, Response } from "express";
import type { EntornoWhatsapp } from "./whatsapp.entorno";
import type { WhatsappService } from "./whatsapp.service";
import { estadosDeMeta, firmaValida } from "./whatsapp.webhook";

// El webhook de Meta no tiene sesión: se protege con el token de verificación (GET) y con la firma del cuerpo (POST).
export class WhatsappWebhookController {
  constructor(
    private readonly whatsappService: WhatsappService,
    private readonly entorno: Pick<EntornoWhatsapp, "appSecret" | "verifyToken">,
  ) {}

  verificar = (req: Request, res: Response) => {
    const { verifyToken } = this.entorno;
    if (verifyToken && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === verifyToken && typeof req.query["hub.challenge"] === "string") {
      res.status(200).type("text/plain").send(req.query["hub.challenge"]);
      return;
    }
    res.sendStatus(403);
  };

  recibir = async (req: Request, res: Response) => {
    const crudo = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!firmaValida(crudo, req.header("x-hub-signature-256"), this.entorno.appSecret)) {
      res.sendStatus(403);
      return;
    }
    let cuerpo: unknown;
    try {
      cuerpo = JSON.parse(crudo.toString("utf8"));
    } catch {
      res.sendStatus(400);
      return;
    }
    await this.whatsappService.registrarEstadoDeMeta(estadosDeMeta(cuerpo));
    res.sendStatus(200);
  };
}
