import type { Request, Response } from "express";
import { z } from "zod";
import type { TelegramService } from "./telegram.service";

const usuarioIdSchema = z.object({ usuarioId: z.string().min(1).max(100) });

// La cuenta siempre sale de la sesión: nadie conecta ni desconecta el Telegram de otra cuenta, salvo el administrador.
export class TelegramController {
  constructor(private readonly servicio: TelegramService) {}

  estado = async (req: Request, res: Response) => {
    res.status(200).json(await this.servicio.estado(req.auth!.sub));
  };

  pedirEnlace = async (req: Request, res: Response) => {
    res.status(201).json(await this.servicio.pedirEnlace(req.auth!.sub));
  };

  desconectar = async (req: Request, res: Response) => {
    await this.servicio.desconectar(req.auth!.sub, "desde-la-app");
    res.status(204).end();
  };

  conexiones = async (_req: Request, res: Response) => {
    res.status(200).json(await this.servicio.listarConexiones());
  };

  desconectarCuenta = async (req: Request, res: Response) => {
    const { usuarioId } = usuarioIdSchema.parse(req.params);
    await this.servicio.desconectar(usuarioId, "administracion");
    res.status(204).end();
  };
}
