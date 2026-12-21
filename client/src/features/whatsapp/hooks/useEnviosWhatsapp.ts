import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { whatsappService } from "../whatsappService";

export function useEnviosWhatsapp(pagina: number) {
  return useQuery({ queryKey: ["whatsapp", "envios", pagina], queryFn: () => whatsappService.envios(pagina), placeholderData: keepPreviousData });
}
