import { apiClient } from "@/core/lib/apiClient";
import type { ConversacionDelAsistente, PropuestaVisible, RespuestaDelAsistente, ResultadoDeAccion } from "./types";

export const agenteService = {
  preguntar: (mensaje: string, conversacionId?: string) => apiClient.post<RespuestaDelAsistente>("/api/agente/chat", { mensaje, ...(conversacionId ? { conversacionId } : {}) }),
  // La última conversación de la cuenta (null si nunca preguntó) y "Nueva conversación".
  ultimaConversacion: () => apiClient.get<ConversacionDelAsistente | null>("/api/agente/conversacion"),
  nuevaConversacion: () => apiClient.post<ConversacionDelAsistente>("/api/agente/conversacion", {}),
  // Las acciones que el asistente propone (módulo acciones/): la pendiente de esta cuenta, confirmar y cancelar.
  propuestaPendiente: () => apiClient.get<PropuestaVisible | null>("/api/acciones/pendiente"),
  confirmarPropuesta: (id: string) => apiClient.post<ResultadoDeAccion>(`/api/acciones/${encodeURIComponent(id)}/confirmar`, {}),
  cancelarPropuesta: (id: string) => apiClient.post<ResultadoDeAccion>(`/api/acciones/${encodeURIComponent(id)}/cancelar`, {}),
};
