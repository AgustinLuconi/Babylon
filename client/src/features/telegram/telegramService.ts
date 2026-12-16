import { apiClient } from "@/core/lib/apiClient";
import type { ConexionTelegram, EnlaceDeConexion, EstadoTelegram } from "./types";

export const telegramService = {
  estado: () => apiClient.get<EstadoTelegram>("/api/telegram/estado"),
  pedirEnlace: () => apiClient.post<EnlaceDeConexion>("/api/telegram/vinculo"),
  desconectar: () => apiClient.delete<void>("/api/telegram/vinculo"),
  // Solo el administrador.
  conexiones: () => apiClient.get<ConexionTelegram[]>("/api/telegram/conexiones"),
  desconectarCuenta: (usuarioId: string) => apiClient.delete<void>(`/api/telegram/conexiones/${encodeURIComponent(usuarioId)}`),
};
