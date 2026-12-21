import type { Request, Response } from "express";
import { actualizarNivelSchema, crearNivelSchema, ordenarNivelesSchema } from "./nivel.schema";
import type { NivelService } from "./nivel.service";

export class NivelController {
  constructor(private readonly nivelService: NivelService) {}

  // La rama por rol vive acá: solo el administrador recibe la cantidad de cursos de cada nivel.
  listar = async (req: Request, res: Response) => {
    res.status(200).json(await this.nivelService.listar(req.auth!.rol === "admin"));
  };

  crear = async (req: Request, res: Response) => {
    const nivel = await this.nivelService.crear(crearNivelSchema.parse(req.body));
    res.status(201).json(nivel);
  };

  actualizar = async (req: Request, res: Response) => {
    const nivel = await this.nivelService.actualizar(String(req.params.id), actualizarNivelSchema.parse(req.body));
    res.status(200).json(nivel);
  };

  eliminar = async (req: Request, res: Response) => {
    await this.nivelService.eliminar(String(req.params.id));
    res.status(204).send();
  };

  reordenar = async (req: Request, res: Response) => {
    await this.nivelService.reordenar(ordenarNivelesSchema.parse(req.body).ids);
    res.status(200).json(await this.nivelService.listar(true));
  };
}
