import type { Request, Response } from "express";
import { z } from "zod";
import { TIPOS_DE_AVISO } from "./telegram.avisos.entity";
import { ajustesDeAvisosSchema } from "./telegram.ajustes.schema";
import type { AvisosTelegramService } from "./telegram.avisos.service";
import type { TelegramService } from "./telegram.service";

const usuarioIdSchema = z.object({ usuarioId: z.string().min(1).max(100) });
const tipoSchema = z.object({ tipo: z.enum(TIPOS_DE_AVISO as [string, ...string[]], { error: "Ese tipo de aviso no existe" }) });
const preferenciaSchema = z.object({ activa: z.boolean({ error: "Indicá si querés recibir el aviso (verdadero o falso)" }) }).strict();

// La cuenta siempre sale de la sesión: nadie conecta ni desconecta el Telegram de otra cuenta, salvo el administrador.
export class TelegramController {
  constructor(
    private readonly servicio: TelegramService,
    private readonly avisos: AvisosTelegramService,
  ) {}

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

  ajustes = async (_req: Request, res: Response) => {
    res.status(200).json(await this.avisos.ajustes());
  };

  actualizarAjustes = async (req: Request, res: Response) => {
    res.status(200).json(await this.avisos.actualizarAjustes(ajustesDeAvisosSchema.parse(req.body)));
  };

  preferencias = async (req: Request, res: Response) => {
    res.status(200).json(await this.avisos.preferencias(req.auth!.sub));
  };

  fijarPreferencia = async (req: Request, res: Response) => {
    const { tipo } = tipoSchema.parse(req.params);
    const { activa } = preferenciaSchema.parse(req.body);
    await this.avisos.fijarPreferencia(req.auth!.sub, tipo as (typeof TIPOS_DE_AVISO)[number], activa);
    res.status(204).end();
  };
}
