import { apiClient } from "@/core/lib/apiClient";
import type { ConversacionDelAsistente, PropuestaVisible, RespuestaDelAsistente, ResultadoDeAccion } from "./types";

export const agenteService = {
  preguntar: (mensaje: string, conversacionId?: string) => apiClient.post<RespuestaDelAsistente>("/api/agente/chat", { mensaje, ...(conversacionId ? { conversacionId } : {}) }),
  // Dictado: el audio crudo y su duración; vuelve el texto para la caja del mensaje (nunca se envía solo).
  dictar: (audio: Blob, segundos: number) => apiClient.enviarAudio<{ ok: true; texto: string } | { ok: false; mensaje: string }>(`/api/agente/voz?duracion=${segundos}`, audio),
  // La última conversación de la cuenta (null si nunca preguntó) y "Nueva conversación".
  ultimaConversacion: () => apiClient.get<ConversacionDelAsistente | null>("/api/agente/conversacion"),
  nuevaConversacion: () => apiClient.post<ConversacionDelAsistente>("/api/agente/conversacion", {}),
  // Las acciones que el asistente propone (módulo acciones/): la pendiente de esta cuenta, confirmar y cancelar.
  propuestaPendiente: () => apiClient.get<PropuestaVisible | null>("/api/acciones/pendiente"),
  confirmarPropuesta: (id: string) => apiClient.post<ResultadoDeAccion>(`/api/acciones/${encodeURIComponent(id)}/confirmar`, {}),
  cancelarPropuesta: (id: string) => apiClient.post<ResultadoDeAccion>(`/api/acciones/${encodeURIComponent(id)}/cancelar`, {}),
};
