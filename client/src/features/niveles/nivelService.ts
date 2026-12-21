import { apiClient } from "@/core/lib/apiClient";
import type { ActualizarNivelInput, CrearNivelInput, Nivel } from "./types";

export const nivelService = {
  // Solo administración y secretaría pueden pedir la lista (los demás roles reciben el nivel dentro de cada curso).
  listar: () => apiClient.get<Nivel[]>("/api/niveles"),
  crear: (datos: CrearNivelInput) => apiClient.post<Nivel>("/api/niveles", datos),
  actualizar: (id: string, datos: ActualizarNivelInput) => apiClient.patch<Nivel>(`/api/niveles/${id}`, datos),
  eliminar: (id: string) => apiClient.delete<void>(`/api/niveles/${id}`),
  // El orden nuevo: todos los ids, en el orden elegido. Devuelve la lista ya ordenada.
  ordenar: (ids: string[]) => apiClient.put<Nivel[]>("/api/niveles/orden", { ids }),
};
