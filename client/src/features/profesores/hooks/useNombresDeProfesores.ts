import { useQuery } from "@tanstack/react-query";
import { profesorService } from "../profesorService";

// Id y nombre de cada profesor: lo leen administración y secretaría (la ficha completa es solo de administración).
export function useNombresDeProfesores() {
  return useQuery({
    queryKey: ["profesores-nombres"],
    queryFn: profesorService.nombres,
  });
}
