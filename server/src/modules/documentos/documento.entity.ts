export type TipoDocumento = "formulario_inscripcion" | "copia_dni" | "autorizacion_imagen";
export type EstadoDocumento = "pendiente" | "cargado" | "autorizado" | "revocado";
export type TipoAutorizacion = "digital" | "manual";

export interface Documento {
  id: string;
  alumnoId: string;
  tipo: TipoDocumento;
  estado: EstadoDocumento;
  /** Clave del archivo en disco (nombre heredado de la columna; no es una dirección). */
  urlArchivo?: string;
  tipoArchivo?: string;
  fechaCarga?: Date;
  autorizadoPor?: string;
  fechaAutorizacion?: Date;
  tipoAutorizacion?: TipoAutorizacion;
}

export type TipoConArchivo = "formulario_inscripcion" | "copia_dni";

/** Documento tal como sale por la API: sin la clave de disco. */
export type DocumentoVisible = Omit<Documento, "urlArchivo" | "tipoArchivo"> & { tieneArchivo: boolean };
