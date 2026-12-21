import { useMutation, useQueryClient } from "@tanstack/react-query";
import { nivelService } from "../nivelService";
import type { ActualizarNivelInput } from "../types";

// Renombrar o cambiar el color se ve en cada curso (lo llevan embebido): también se vuelven a pedir cursos, alumnos y reportes.
export function useActualizarNivel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, datos }: { id: string; datos: ActualizarNivelInput }) => nivelService.actualizar(id, datos),
    onSuccess: () => {
      for (const clave of ["niveles", "cursos", "alumnos", "reportes"]) queryClient.invalidateQueries({ queryKey: [clave] });
    },
  });
}
