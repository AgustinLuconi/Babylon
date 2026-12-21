import { useQuery } from "@tanstack/react-query";
import { whatsappService } from "../whatsappService";

export function useEstadoWhatsapp() {
  return useQuery({ queryKey: ["whatsapp", "estado"], queryFn: whatsappService.estado });
}
