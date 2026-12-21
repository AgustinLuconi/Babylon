import { apiClient } from "@/core/lib/apiClient";
import { abrirEnPestana } from "@/core/lib/abrirBlob";
import type { AutorizarImagenInput, Documento, MarcarCargadoInput, TipoConArchivo, TipoDocumento } from "./types";

export const documentoService = {
  listarPorAlumno: (alumnoId: string) => apiClient.get<Documento[]>(`/api/documentos/alumnos/${alumnoId}`),
  marcarCargado: (alumnoId: string, datos: MarcarCargadoInput) =>
    apiClient.patch<Documento>(`/api/documentos/alumnos/${alumnoId}/cargar`, datos),
  obtenerAutorizacionImagen: (alumnoId: string) =>
    apiClient.get<Documento | null>(`/api/documentos/alumnos/${alumnoId}/autorizacion-imagen`),
  autorizarImagen: (datos: AutorizarImagenInput) => apiClient.post<Documento>("/api/documentos/autorizacion-imagen", datos),
  marcarAutorizacionManual: (alumnoId: string) =>
    apiClient.patch<Documento>(`/api/documentos/alumnos/${alumnoId}/autorizacion-imagen/manual`),
  revocarAutorizacion: (alumnoId: string) =>
    apiClient.patch<Documento>(`/api/documentos/alumnos/${alumnoId}/autorizacion-imagen/revocar`),
  subirArchivo: (alumnoId: string, tipo: TipoConArchivo, archivo: File) =>
    apiClient.enviarArchivo<Documento>(`/api/documentos/alumnos/${alumnoId}/${tipo}/archivo`, archivo),
  verArchivo: (alumnoId: string, tipo: TipoConArchivo) =>
    abrirEnPestana(() => apiClient.descargar(`/api/documentos/alumnos/${alumnoId}/${tipo}/archivo`)),
  // Admin/Secretario: qué le falta a cada alumno que debe documentación (solo los que deben algo).
  faltantes: () => apiClient.get<Record<string, TipoDocumento[]>>("/api/documentos/faltantes"),
};
