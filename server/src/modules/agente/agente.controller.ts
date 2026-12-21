import type { Request, Response } from "express";
import type { PadreService } from "../padres/padre.service";
import type { ProfesorService } from "../profesores/profesor.service";
import { mensajeAlAsistenteSchema } from "./agente.schema";
import type { AgenteService, QuienPregunta } from "./agente.service";

export class AgenteController {
  constructor(
    private readonly agenteService: AgenteService,
    private readonly padreService: PadreService,
    private readonly profesorService: ProfesorService,
  ) {}

  // Quién pregunta sale de la sesión, nunca del cuerpo del pedido ni del modelo.
  private async quien(req: Request): Promise<QuienPregunta> {
    const { sub, rol } = req.auth!;
    const padreId = rol === "padre" ? (await this.padreService.buscarPorUsuarioId(sub)).id : undefined;
    const profesorId = rol === "profesor" ? (await this.profesorService.buscarPorUsuarioId(sub)).id : undefined;
    return { canal: "web", rol, usuarioId: sub, ...(padreId ? { padreId } : {}), ...(profesorId ? { profesorId } : {}) };
  }

  chat = async (req: Request, res: Response) => {
    const entrada = mensajeAlAsistenteSchema.parse(req.body);
    res.status(200).json(await this.agenteService.conversar(await this.quien(req), entrada));
  };

  // Al abrir el panel: la última conversación de la cuenta (o null).
  ultima = async (req: Request, res: Response) => {
    res.status(200).json(await this.agenteService.ultimaConversacion(await this.quien(req)));
  };

  nueva = async (req: Request, res: Response) => {
    res.status(200).json(await this.agenteService.iniciarConversacion(await this.quien(req)));
  };
}
