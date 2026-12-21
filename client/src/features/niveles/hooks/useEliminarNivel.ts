import { useMutation, useQueryClient } from "@tanstack/react-query";
import { nivelService } from "../nivelService";

export function useEliminarNivel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => nivelService.eliminar(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["niveles"] }),
  });
}
