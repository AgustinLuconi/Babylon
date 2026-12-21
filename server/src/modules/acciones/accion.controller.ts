import type { Request, Response } from "express";
import type { QuienActua } from "./accion.entity";
import type { AccionService } from "./accion.service";

// Todo sale de la sesión: ni la cuenta ni el rol ni el canal vienen del cuerpo del pedido. La web solo ve lo propuesto desde la web.
export class AccionController {
  constructor(private readonly service: AccionService) {}

  private quien(req: Request): QuienActua {
    return { usuarioId: req.auth!.sub, rol: req.auth!.rol, canal: "web" };
  }

  pendiente = async (req: Request, res: Response) => {
    res.status(200).json(await this.service.pendiente(this.quien(req)));
  };

  obtener = async (req: Request, res: Response) => {
    res.status(200).json(await this.service.obtener(String(req.params.id), this.quien(req)));
  };

  confirmar = async (req: Request, res: Response) => {
    res.status(200).json(await this.service.confirmar(String(req.params.id), this.quien(req)));
  };

  cancelar = async (req: Request, res: Response) => {
    res.status(200).json(await this.service.cancelar(String(req.params.id), this.quien(req)));
  };
}
