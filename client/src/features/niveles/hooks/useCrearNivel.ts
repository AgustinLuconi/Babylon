import { useMutation, useQueryClient } from "@tanstack/react-query";
import { nivelService } from "../nivelService";
import type { CrearNivelInput } from "../types";

export function useCrearNivel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (datos: CrearNivelInput) => nivelService.crear(datos),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["niveles"] }),
  });
}
