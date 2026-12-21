import type { Documento, DocumentoVisible, TipoConArchivo } from "./documento.entity";

// Reglas puras del archivo de un documento: formatos admitidos, tope de tamaño,
// comprobación por los primeros bytes (nunca se confía en el nombre ni en el
// tipo que declara el navegador) y armado de la clave en disco.

export type TipoDeArchivo = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";

export const EXTENSIONES: Record<TipoDeArchivo, "pdf" | "jpg" | "png" | "webp"> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export const MAX_BYTES_DE_DOCUMENTO = 5 * 1024 * 1024;

export const TEXTOS_DE_ARCHIVO = {
  vacio: "No llegó ningún archivo.",
  tipo: "Solo se aceptan archivos PDF, JPG, PNG o WebP.",
  tamano: "El archivo pesa más de 5 MB.",
  firma: "El archivo no es un PDF, JPG, PNG o WebP válido.",
  yaCargado: "Este documento ya está cargado: para reemplazarlo, comunicate con secretaría.",
} as const;

/** Tipo declarado en el encabezado `Content-Type`, normalizado; null si no es uno admitido. */
export function tipoDeclarado(contentType: string | undefined): TipoDeArchivo | null {
  if (!contentType) return null;
  const base = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return base in EXTENSIONES ? (base as TipoDeArchivo) : null;
}

function empieza(bytes: Uint8Array, firma: number[], desde = 0): boolean {
  if (bytes.length < desde + firma.length) return false;
  return firma.every((b, i) => bytes[desde + i] === b);
}

/** Tipo real del archivo según sus primeros bytes; null si no es ninguno de los admitidos. */
export function tipoPorFirma(bytes: Uint8Array): TipoDeArchivo | null {
  if (empieza(bytes, [0x25, 0x50, 0x44, 0x46])) return "application/pdf";
  if (empieza(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (empieza(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (empieza(bytes, [0x52, 0x49, 0x46, 0x46]) && empieza(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export function validarArchivo(
  bytes: Uint8Array,
  contentType: string | undefined,
): { ok: true; tipo: TipoDeArchivo } | { ok: false; motivo: string } {
  if (bytes.length === 0) return { ok: false, motivo: TEXTOS_DE_ARCHIVO.vacio };
  const declarado = tipoDeclarado(contentType);
  if (!declarado) return { ok: false, motivo: TEXTOS_DE_ARCHIVO.tipo };
  if (bytes.length > MAX_BYTES_DE_DOCUMENTO) return { ok: false, motivo: TEXTOS_DE_ARCHIVO.tamano };
  if (tipoPorFirma(bytes) !== declarado) return { ok: false, motivo: TEXTOS_DE_ARCHIVO.firma };
  return { ok: true, tipo: declarado };
}

/** Clave en disco: `documentos/<alumnoId>/<tipo>-<id>.<ext>`. */
export function claveDeArchivo(alumnoId: string, tipo: TipoConArchivo, tipoArchivo: TipoDeArchivo, id: string): string {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(alumnoId)) throw new Error("Identificador de alumno inválido para el archivo");
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new Error("Identificador de archivo inválido");
  return `documentos/${alumnoId}/${tipo}-${id}.${EXTENSIONES[tipoArchivo]}`;
}

/** Lo que sale por la API: nunca la clave de disco ni el tipo de contenido guardado. */
export function aDocumentoVisible(documento: Documento): DocumentoVisible {
  const { urlArchivo, tipoArchivo: _tipo, ...resto } = documento;
  return { ...resto, tieneArchivo: Boolean(urlArchivo) };
}
