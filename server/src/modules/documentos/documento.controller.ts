import type { Request, Response } from "express";
import type { PadreService } from "../padres/padre.service";
import { autorizarImagenSchema, marcarCargadoSchema, tipoConArchivoSchema } from "./documento.schema";
import type { DocumentoService } from "./documento.service";

export class DocumentoController {
  constructor(
    private readonly documentoService: DocumentoService,
    private readonly padreService: PadreService,
  ) {}

  // Solo una familia queda limitada a sus hijos; administración y secretaría ven a todos.
  private async padreIdDe(req: Request): Promise<string | undefined> {
    if (req.auth!.rol !== "padre") return undefined;
    return (await this.padreService.buscarPorUsuarioId(req.auth!.sub)).id;
  }

  listarPorAlumno = async (req: Request, res: Response) => {
    const padreId = await this.padreIdDe(req);
    const documentos = await this.documentoService.listarPorAlumno(String(req.params.alumnoId), padreId);
    res.status(200).json(documentos);
  };

  marcarCargado = async (req: Request, res: Response) => {
    const { tipo } = marcarCargadoSchema.parse(req.body);
    const documento = await this.documentoService.marcarCargado(String(req.params.alumnoId), tipo);
    res.status(200).json(documento);
  };

  subirArchivo = async (req: Request, res: Response) => {
    const tipo = tipoConArchivoSchema.parse(req.params.tipo);
    // Sin un Content-Type admitido express.raw no lee el cuerpo: el service responde "No llegó ningún archivo."
    const bytes = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : new Uint8Array();
    const documento = await this.documentoService.subirArchivo(
      String(req.params.alumnoId),
      tipo,
      bytes,
      req.headers["content-type"],
      await this.padreIdDe(req),
    );
    res.status(200).json(documento);
  };

  verArchivo = async (req: Request, res: Response) => {
    const tipo = tipoConArchivoSchema.parse(req.params.tipo);
    const { bytes, tipoArchivo, nombre } = await this.documentoService.obtenerArchivo(
      String(req.params.alumnoId),
      tipo,
      await this.padreIdDe(req),
    );
    res
      .set({
        "Content-Type": tipoArchivo,
        "Content-Disposition": `inline; filename="${nombre}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      })
      .status(200)
      .send(Buffer.from(bytes));
  };

  autorizarImagen = async (req: Request, res: Response) => {
    const datos = autorizarImagenSchema.parse(req.body);
    const padre = await this.padreService.buscarPorUsuarioId(req.auth!.sub);
    const documento = await this.documentoService.autorizarImagen(datos, padre.id);
    res.status(200).json(documento);
  };

  obtenerAutorizacionImagen = async (req: Request, res: Response) => {
    const padreId = await this.padreIdDe(req);
    const documento = await this.documentoService.obtenerAutorizacionImagen(String(req.params.alumnoId), padreId);
    res.status(200).json(documento);
  };

  marcarAutorizacionManual = async (req: Request, res: Response) => {
    const documento = await this.documentoService.marcarAutorizacionManual(String(req.params.alumnoId));
    res.status(200).json(documento);
  };

  revocarAutorizacion = async (req: Request, res: Response) => {
    const documento = await this.documentoService.revocarAutorizacion(String(req.params.alumnoId));
    res.status(200).json(documento);
  };

  listarFaltantes = async (_req: Request, res: Response) => {
    res.status(200).json(await this.documentoService.listarFaltantes());
  };
}
