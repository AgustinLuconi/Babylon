import { apiClient } from "@/core/lib/apiClient";
import type { EnlaceDeConexion, EstadoTelegram } from "./types";

export const telegramService = {
  estado: () => apiClient.get<EstadoTelegram>("/api/telegram/estado"),
  pedirEnlace: () => apiClient.post<EnlaceDeConexion>("/api/telegram/vinculo"),
  desconectar: () => apiClient.delete<void>("/api/telegram/vinculo"),
};
