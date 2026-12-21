import { randomUUID } from "node:crypto";
import { alConfirmar } from "../../core/alConfirmar";
import { sinAlmacen, type AlmacenDeArchivos } from "../../core/archivos";
import { AuthorizationError, ConflictError, EntityNotFoundError, ValidationError } from "../../core/errors";
import { sinAnuncios } from "../../core/eventos";
import type { Publicador, UnitOfWork } from "../../core/ports";
import type { AlumnoRepository } from "../alumnos/alumno.repository";
import type { DocumentoRepository } from "./documento.repository";
import type { Documento, DocumentoVisible, TipoConArchivo, TipoDocumento } from "./documento.entity";
import { aDocumentoVisible, claveDeArchivo, TEXTOS_DE_ARCHIVO, validarArchivo } from "./documento.archivo";
import type { EventosCambios } from "../cambios/cambio.eventos";
import type { EventosDocumentos } from "./documento.eventos";
import type { AutorizarImagenInput } from "./documento.schema";

export class DocumentoService {
  constructor(
    private readonly documentoRepo: DocumentoRepository,
    private readonly alumnoRepo: AlumnoRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly anuncios: Publicador<EventosDocumentos & EventosCambios> = sinAnuncios(),
    private readonly almacen: AlmacenDeArchivos = sinAlmacen(),
  ) {}

  // Alumno existente y, si pregunta una familia, que sea su hijo.
  private async verificarAlumno(alumnoId: string, padreId: string | undefined, mensaje: string) {
    const alumno = await this.alumnoRepo.findById(alumnoId);
    if (!alumno) {
      throw new EntityNotFoundError("Alumno", alumnoId);
    }
    if (padreId && alumno.padreId !== padreId) {
      throw new AuthorizationError(mensaje);
    }
    return alumno;
  }

  // Toda escritura de un documento va en una transacción que anuncia el cambio (los avisos de documentación se
  // guardan junto con ella).
  private guardar(
    alumnoId: string,
    accion: "carga" | "autorizacion" | "manual" | "revocacion",
    escribir: (tx: unknown) => Promise<Documento>,
  ): Promise<DocumentoVisible> {
    return this.unitOfWork.runInTransaction(async (tx) => {
      const documento = await escribir(tx);
      await this.anuncios.publicar("documentos.cambiaron", { alumnoId }, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "documentos", accion, ids: { alumnoIds: [alumnoId] } }, tx);
      return aDocumentoVisible(documento);
    });
  }

  // Devuelve los documentos ya existentes del alumno (0 a 3 registros, uno
  // por tipo) — los tipos sin registro todavía se consideran "pendiente" y
  // el client los completa localmente, mismo criterio que ya usaba
  // obtenerAutorizacionImagen devolviendo null cuando no hay nada cargado.
  async listarPorAlumno(alumnoId: string, padreId?: string): Promise<DocumentoVisible[]> {
    await this.verificarAlumno(alumnoId, padreId, "Un padre solo puede ver los documentos de sus propios hijos");
    return (await this.documentoRepo.findByAlumnoId(alumnoId)).map(aDocumentoVisible);
  }

  // Solo Admin/Secretario: deja asentado que un documento llegó en papel (sin archivo). La familia sube el archivo
  // real con `subirArchivo`. Si el documento ya tenía archivo, lo conserva.
  async marcarCargado(alumnoId: string, tipo: TipoConArchivo): Promise<DocumentoVisible> {
    await this.verificarAlumno(alumnoId, undefined, "");

    // Se lee dentro de la transacción y con el mismo bloqueo que la subida: nunca pisa un archivo recién subido.
    return this.guardar(alumnoId, "carga", async (tx) => {
      await this.documentoRepo.bloquearDocumento(alumnoId, tipo, tx);
      const existente = await this.documentoRepo.findByAlumnoYTipo(alumnoId, tipo, tx);
      const ahora = new Date();
      if (existente) {
        return this.documentoRepo.update(existente.id, { ...existente, estado: "cargado", fechaCarga: ahora }, tx);
      }
      return this.documentoRepo.create({ id: randomUUID(), alumnoId, tipo, estado: "cargado", fechaCarga: ahora }, tx);
    });
  }

  // Sube (o reemplaza) el archivo de un documento. Orden: validar → escribir el archivo → transacción (fila + anuncios)
  // → borrar el anterior recién al confirmar. Si la transacción falla, se borra el archivo nuevo: nunca queda un
  // archivo huérfano ni se pierde el anterior.
  async subirArchivo(
    alumnoId: string,
    tipo: TipoConArchivo,
    bytes: Uint8Array,
    contentType: string | undefined,
    padreId?: string,
  ): Promise<DocumentoVisible> {
    await this.verificarAlumno(alumnoId, padreId, "Un padre solo puede cargar los documentos de sus propios hijos");

    const r = validarArchivo(bytes, contentType);
    if (!r.ok) {
      throw new ValidationError(r.motivo);
    }
    if (padreId && (await this.documentoRepo.findByAlumnoYTipo(alumnoId, tipo))?.estado === "cargado") {
      throw new ConflictError(TEXTOS_DE_ARCHIVO.yaCargado);
    }

    const clave = claveDeArchivo(alumnoId, tipo, r.tipo, randomUUID());
    await this.almacen.guardar(clave, bytes);
    try {
      return await this.guardar(alumnoId, "carga", async (tx) => {
        // Serializa dos subidas (o una subida y «marcar como recibido») del mismo documento: la segunda ve lo que
        // dejó la primera. Es un bloqueo propio de documentos: no compite con los de alumnos o fichas de otros módulos.
        await this.documentoRepo.bloquearDocumento(alumnoId, tipo, tx);
        const anterior = await this.documentoRepo.findByAlumnoYTipo(alumnoId, tipo, tx);
        if (padreId && anterior?.estado === "cargado") {
          throw new ConflictError(TEXTOS_DE_ARCHIVO.yaCargado);
        }
        const ahora = new Date();
        const guardado = anterior
          ? await this.documentoRepo.update(
              anterior.id,
              { ...anterior, estado: "cargado", fechaCarga: ahora, urlArchivo: clave, tipoArchivo: r.tipo },
              tx,
            )
          : await this.documentoRepo.create(
              { id: randomUUID(), alumnoId, tipo, estado: "cargado", fechaCarga: ahora, urlArchivo: clave, tipoArchivo: r.tipo },
              tx,
            );
        if (anterior?.urlArchivo && anterior.urlArchivo !== clave) {
          const vieja = anterior.urlArchivo;
          alConfirmar(tx, () => this.almacen.borrar(vieja));
        }
        return guardado;
      });
    } catch (e) {
      await this.almacen.borrar(clave).catch(() => {});
      throw e;
    }
  }

  async obtenerArchivo(
    alumnoId: string,
    tipo: TipoConArchivo,
    padreId?: string,
  ): Promise<{ bytes: Uint8Array; tipoArchivo: string; nombre: string }> {
    await this.verificarAlumno(alumnoId, padreId, "Un padre solo puede ver los documentos de sus propios hijos");

    const documento = await this.documentoRepo.findByAlumnoYTipo(alumnoId, tipo);
    if (!documento?.urlArchivo) {
      throw new EntityNotFoundError("Archivo", `${alumnoId}/${tipo}`);
    }
    const bytes = await this.almacen.leer(documento.urlArchivo);
    if (!bytes) {
      throw new EntityNotFoundError("Archivo", `${alumnoId}/${tipo}`);
    }
    const extension = documento.urlArchivo.split(".").pop() ?? "bin";
    return { bytes, tipoArchivo: documento.tipoArchivo ?? "application/octet-stream", nombre: `${tipo}.${extension}` };
  }

  async obtenerAutorizacionImagen(alumnoId: string, padreId?: string): Promise<DocumentoVisible | null> {
    await this.verificarAlumno(alumnoId, padreId, "Un padre solo puede ver los datos de sus propios hijos");

    const documento = await this.documentoRepo.findByAlumnoYTipo(alumnoId, "autorizacion_imagen");
    return documento ? aDocumentoVisible(documento) : null;
  }

  async autorizarImagen(datos: AutorizarImagenInput, padreId: string): Promise<DocumentoVisible> {
    const alumno = await this.alumnoRepo.findById(datos.alumnoId);
    if (!alumno) {
      throw new EntityNotFoundError("Alumno", datos.alumnoId);
    }
    if (alumno.padreId !== padreId) {
      throw new AuthorizationError("Solo el padre/tutor del alumno puede autorizar el uso de su imagen");
    }

    const existente = await this.documentoRepo.findByAlumnoYTipo(datos.alumnoId, "autorizacion_imagen");
    if (existente?.estado === "autorizado") {
      throw new ConflictError("La autorización de imagen ya fue aceptada y no puede volver a modificarse");
    }

    const ahora = new Date();

    if (existente) {
      return this.guardar(datos.alumnoId, "autorizacion", (tx) =>
        this.documentoRepo.update(
          existente.id,
          {
        ...existente,
        estado: "autorizado",
        autorizadoPor: padreId,
        fechaAutorizacion: ahora,
        tipoAutorizacion: "digital",
          },
          tx,
        ),
      );
    }

    const documento: Documento = {
      id: randomUUID(),
      alumnoId: datos.alumnoId,
      tipo: "autorizacion_imagen",
      estado: "autorizado",
      autorizadoPor: padreId,
      fechaAutorizacion: ahora,
      tipoAutorizacion: "digital",
    };

    return this.guardar(datos.alumnoId, "autorizacion", (tx) => this.documentoRepo.create(documento, tx));
  }

  // Solo Admin/Secretario: cubre el caso de una autorización firmada en papel
  // (no digital) que igual hay que dejar asentada en el sistema.
  async marcarAutorizacionManual(alumnoId: string): Promise<DocumentoVisible> {
    const alumno = await this.alumnoRepo.findById(alumnoId);
    if (!alumno) {
      throw new EntityNotFoundError("Alumno", alumnoId);
    }

    const existente = await this.documentoRepo.findByAlumnoYTipo(alumnoId, "autorizacion_imagen");
    if (existente?.estado === "autorizado") {
      throw new ConflictError("La autorización de imagen ya fue aceptada y no puede volver a modificarse");
    }

    const ahora = new Date();
    if (existente) {
      return this.guardar(alumnoId, "manual", (tx) =>
        this.documentoRepo.update(
          existente.id,
          {
        ...existente,
        estado: "autorizado",
        autorizadoPor: alumno.padreId,
        fechaAutorizacion: ahora,
        tipoAutorizacion: "manual",
          },
          tx,
        ),
      );
    }

    const documento: Documento = {
      id: randomUUID(),
      alumnoId,
      tipo: "autorizacion_imagen",
      estado: "autorizado",
      autorizadoPor: alumno.padreId,
      fechaAutorizacion: ahora,
      tipoAutorizacion: "manual",
    };
    return this.guardar(alumnoId, "manual", (tx) => this.documentoRepo.create(documento, tx));
  }

  // Solo Admin/Secretario: revierte una autorización ya aceptada (ej. el
  // padre pidió retractarse) — vuelve a "pendiente" para que se pueda
  // completar de nuevo, digital o manualmente.
  async revocarAutorizacion(alumnoId: string): Promise<DocumentoVisible> {
    const existente = await this.documentoRepo.findByAlumnoYTipo(alumnoId, "autorizacion_imagen");
    if (!existente || existente.estado !== "autorizado") {
      throw new ValidationError("Este alumno no tiene una autorización de imagen vigente para revocar");
    }

    return this.guardar(alumnoId, "revocacion", (tx) =>
      this.documentoRepo.update(
        existente.id,
        {
          ...existente,
          estado: "pendiente",
          autorizadoPor: undefined,
          fechaAutorizacion: undefined,
          tipoAutorizacion: undefined,
        },
        tx,
      ),
    );
  }

  // Admin/Secretario: qué le falta a cada alumno que debe documentación (solo los que tienen algo pendiente).
  async listarFaltantes(): Promise<Record<string, TipoDocumento[]>> {
    return Object.fromEntries((await this.documentoRepo.findFaltantes()).map((a) => [a.alumnoId, a.faltan]));
  }
}
