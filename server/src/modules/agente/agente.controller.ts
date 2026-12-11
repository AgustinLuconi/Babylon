import type { Request, Response } from "express";
import type { PadreService } from "../padres/padre.service";
import { mensajeAlAsistenteSchema } from "./agente.schema";
import type { AgenteService, QuienPregunta } from "./agente.service";

export class AgenteController {
  constructor(
    private readonly agenteService: AgenteService,
    private readonly padreService: PadreService,
  ) {}

  // Quién pregunta sale de la sesión, nunca del cuerpo del pedido ni del modelo.
  private async quien(req: Request): Promise<QuienPregunta> {
    const { sub, rol } = req.auth!;
    const padreId = rol === "padre" ? (await this.padreService.buscarPorUsuarioId(sub)).id : undefined;
    return { canal: "web", rol, usuarioId: sub, ...(padreId ? { padreId } : {}) };
  }

  chat = async (req: Request, res: Response) => {
    const entrada = mensajeAlAsistenteSchema.parse(req.body);
    res.status(200).json(await this.agenteService.conversar(await this.quien(req), entrada));
  };
}
