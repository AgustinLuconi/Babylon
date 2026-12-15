import { apiClient } from "@/core/lib/apiClient";
import type { ConversacionDelAsistente, RespuestaDelAsistente } from "./types";

export const agenteService = {
  preguntar: (mensaje: string, conversacionId?: string) => apiClient.post<RespuestaDelAsistente>("/api/agente/chat", { mensaje, ...(conversacionId ? { conversacionId } : {}) }),
  // La última conversación de la cuenta (null si nunca preguntó) y "Nueva conversación".
  ultimaConversacion: () => apiClient.get<ConversacionDelAsistente | null>("/api/agente/conversacion"),
  nuevaConversacion: () => apiClient.post<ConversacionDelAsistente>("/api/agente/conversacion", {}),
};
