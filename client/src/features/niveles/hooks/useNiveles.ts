import { useQuery } from "@tanstack/react-query";
import { nivelService } from "../nivelService";

// La lista de niveles, en el orden elegido por el administrador. Solo para administración y secretaría.
export function useNiveles() {
  return useQuery({ queryKey: ["niveles"], queryFn: nivelService.listar });
}
