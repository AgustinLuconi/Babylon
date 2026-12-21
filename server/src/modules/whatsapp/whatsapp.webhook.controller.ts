import type { Request, Response } from "express";
import type { EntornoWhatsapp } from "./whatsapp.entorno";
import type { WhatsappService } from "./whatsapp.service";
import { firmaValida, sobreDelEvento } from "./whatsapp.webhook";

// El webhook de YCloud no tiene sesión: lo protege la firma del cuerpo (`YCloud-Signature`). Orden recomendado por YCloud:
// verificar la firma sobre los bytes crudos, guardar el evento (una sola vez por id) y recién ahí responder 2xx; el trabajo se
// hace después, fuera del pedido, así la respuesta sale enseguida aunque haya mucho que procesar.
export class WhatsappWebhookController {
  constructor(
    private readonly whatsappService: WhatsappService,
    private readonly entorno: Pick<EntornoWhatsapp, "secretoWebhook">,
  ) {}

  recibir = async (req: Request, res: Response) => {
    const crudo = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!firmaValida(crudo, req.header("ycloud-signature"), this.entorno.secretoWebhook)) {
      res.sendStatus(401);
      return;
    }
    let cuerpo: unknown;
    try {
      cuerpo = JSON.parse(crudo.toString("utf8"));
    } catch {
      res.sendStatus(400);
      return;
    }
    const sobre = sobreDelEvento(cuerpo);
    if (!sobre) {
      res.sendStatus(400);
      return;
    }
    let resultado: "guardado" | "descartado";
    try {
      resultado = await this.whatsappService.recibirEvento({ ...sobre, cuerpo });
    } catch (error) {
      // Sin poder guardarlo, que YCloud lo vuelva a mandar.
      console.error("[whatsapp] no se pudo guardar un evento del webhook:", error instanceof Error ? error.message : error);
      res.sendStatus(503);
      return;
    }
    // Lo que no es del instituto también responde 204 (si no, YCloud lo reintentaría), pero no se guardó nada.
    res.sendStatus(204);
    if (resultado === "descartado") return;
    void this.whatsappService.procesarEventos({ soloNuevos: true }).catch((error) => console.error("[whatsapp] falló el procesamiento de eventos:", error));
  };
}
