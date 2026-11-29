import type { NivelDeCurso } from "@/features/niveles/types";

export type EstadoCurso = "activo" | "inactivo";

export interface Curso {
  id: string;
  nombre: string;
  nivelId: string;
  // El nivel (nombre y color) viene ya incluido en cada curso: nadie necesita pedir la lista de niveles para dibujar la etiqueta.
  nivel: NivelDeCurso;
  profesorId: string;
  cicloId: string;
  aula?: string;
  cupo: number;
  estado: EstadoCurso;
}

export type DiaSemana = "lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado";

export const DIA_SEMANA_LABELS: Record<DiaSemana, string> = {
  lunes: "Lunes",
  martes: "Martes",
  miercoles: "Miércoles",
  jueves: "Jueves",
  viernes: "Viernes",
  sabado: "Sábado",
};

export interface HorarioInput {
  diaSemana: DiaSemana;
  horaInicio: string;
  horaFin: string;
}

export interface CrearCursoInput {
  nombre: string;
  nivelId: string;
  profesorId: string;
  aula?: string;
  cupo: number;
  horarios: HorarioInput[];
}

export interface Horario {
  id: string;
  cursoId: string;
  diaSemana: DiaSemana;
  horaInicio: string;
  horaFin: string;
}

export interface ActualizarCursoInput {
  nombre?: string;
  nivelId?: string;
  profesorId?: string;
  // null borra el aula.
  aula?: string | null;
  cupo?: number;
  estado?: EstadoCurso;
  horarios?: HorarioInput[];
}
