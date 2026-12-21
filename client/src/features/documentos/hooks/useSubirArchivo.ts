import { useMutation, useQueryClient } from "@tanstack/react-query";
import { documentoService } from "../documentoService";
import type { TipoConArchivo } from "../types";

export function useSubirArchivo() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ alumnoId, tipo, archivo }: { alumnoId: string; tipo: TipoConArchivo; archivo: File }) =>
      documentoService.subirArchivo(alumnoId, tipo, archivo),
    onSuccess: () => {
      // Incluye ["documentos", "faltantes"]: subir el archivo marca el documento como cargado.
      queryClient.invalidateQueries({ queryKey: ["documentos"] });
    },
  });
}
