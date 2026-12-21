import { useMutation, useQueryClient } from "@tanstack/react-query";
import { nivelService } from "../nivelService";
import type { Nivel } from "../types";

// El servidor devuelve la lista ya ordenada: se usa directo (la pantalla no espera a otra consulta para mostrar el orden nuevo).
export function useOrdenarNiveles() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[]) => nivelService.ordenar(ids),
    onSuccess: (lista: Nivel[]) => queryClient.setQueryData(["niveles"], lista),
    // Si el servidor lo rechazó es porque la lista de la pantalla quedó vieja (otro administrador creó o borró un nivel): se vuelve
    // a pedir para que la próxima flecha ya parta de la lista de verdad, en vez de dar el mismo error una y otra vez.
    onError: () => queryClient.invalidateQueries({ queryKey: ["niveles"] }),
  });
}
