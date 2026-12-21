import type { Request, Response } from "express";
import { actualizarHorarioSchema, listarEnviosSchema } from "./whatsapp.schema";
import type { WhatsappService } from "./whatsapp.service";

export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  estado = async (_req: Request, res: Response) => {
    res.status(200).json(await this.whatsappService.estado());
  };

  envios = async (req: Request, res: Response) => {
    const { pagina } = listarEnviosSchema.parse(req.query);
    res.status(200).json(await this.whatsappService.listarEnvios(pagina));
  };

  actualizarHorario = async (req: Request, res: Response) => {
    const franja = actualizarHorarioSchema.parse(req.body);
    res.status(200).json(await this.whatsappService.actualizarHorario(franja));
  };
}
