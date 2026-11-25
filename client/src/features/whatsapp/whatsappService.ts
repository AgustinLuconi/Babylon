import { apiClient } from "@/core/lib/apiClient";
import type { EnviosDeWhatsappPagina, EstadoWhatsapp } from "./types";

export const whatsappService = {
  estado: () => apiClient.get<EstadoWhatsapp>("/api/whatsapp/estado"),
  envios: (pagina: number) => apiClient.get<EnviosDeWhatsappPagina>(`/api/whatsapp/envios?pagina=${pagina}`),
  actualizarHorario: (horario: { horaDesde: number; horaHasta: number }) => apiClient.patch<EstadoWhatsapp>("/api/whatsapp/horario", horario),
};
