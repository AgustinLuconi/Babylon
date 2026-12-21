import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { MarcarCargadoInput } from "../types";
import { documentoService } from "../documentoService";

export function useMarcarCargado() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ alumnoId, datos }: { alumnoId: string; datos: MarcarCargadoInput }) =>
      documentoService.marcarCargado(alumnoId, datos),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["documentos"] });
    },
  });
}
