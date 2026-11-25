import { useMutation, useQueryClient } from "@tanstack/react-query";
import { whatsappService } from "../whatsappService";

export function useActualizarHorarioWhatsapp() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: whatsappService.actualizarHorario,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["whatsapp"] }),
  });
}
