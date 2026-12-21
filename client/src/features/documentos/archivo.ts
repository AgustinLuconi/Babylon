// Reglas del archivo de un documento (puras, sin imports con alias "@/"): copia de las del servidor
// (modules/documentos/documento.archivo.ts). server/tests/documento-archivo-cliente.test.ts comprueba que coincidan.
export const TIPOS_DE_ARCHIVO_ADMITIDOS = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
export const ACEPTA_ARCHIVOS = TIPOS_DE_ARCHIVO_ADMITIDOS.join(",");
export const MAX_BYTES_DE_DOCUMENTO = 5 * 1024 * 1024;

// Devuelve el motivo por el que el archivo no se puede subir, o null si está bien (el servidor lo vuelve a comprobar).
export function problemaDelArchivo(archivo: { type: string; size: number }): string | null {
  if (archivo.size === 0) return "No llegó ningún archivo.";
  if (!(TIPOS_DE_ARCHIVO_ADMITIDOS as readonly string[]).includes(archivo.type)) return "Solo se aceptan archivos PDF, JPG, PNG o WebP.";
  if (archivo.size > MAX_BYTES_DE_DOCUMENTO) return "El archivo pesa más de 5 MB.";
  return null;
}
