import type { NivelDeCurso } from "../niveles/nivel.entity";

export type { NivelDeCurso };
export type EstadoCurso = "activo" | "inactivo";

export interface Curso {
  id: string;
  nombre: string;
  // El curso guarda solo el id del nivel; el repositorio siempre trae también `nivel` (nombre y color), así toda respuesta que
  // menciona un curso lleva su nivel y nadie necesita pedir la lista completa de niveles.
  nivelId: string;
  nivel: NivelDeCurso;
  profesorId: string;
  cicloId: string;
  aula?: string;
  cupo: number;
  estado: EstadoCurso;
}
