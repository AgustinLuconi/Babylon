// Tabla de casos de motivoFueraDeHorario. Corre contra la copia del server y la del client.
import type { DiaSemana } from "../src/modules/cursos/horario.entity";

// 2026-12-21 es lunes, 2026-12-22 martes, 2026-12-24 jueves, 2026-12-26 sábado, 2026-12-27 domingo.
export const CASOS_FUERA_DE_HORARIO: [string, string, DiaSemana[], string | null][] = [
  ["día con clase", "2026-12-22", ["martes", "jueves"], null],
  ["otro día con clase", "2026-12-24", ["martes", "jueves"], null],
  ["sin horarios no se controla", "2026-12-21", [], null],
  ["lunes sin clase", "2026-12-21", ["martes", "jueves"], "Pruebaav Kids no tiene clase los lunes. Sus días son martes y jueves."],
  ["tres días", "2026-12-26", ["lunes", "miercoles", "viernes"], "Pruebaav Kids no tiene clase los sábados. Sus días son lunes, miércoles y viernes."],
  ["un solo día", "2026-12-22", ["jueves"], "Pruebaav Kids no tiene clase los martes. Sus días son jueves."],
  ["domingo", "2026-12-27", ["sabado", "lunes"], "Pruebaav Kids no tiene clase los domingos. Sus días son lunes y sábado."],
  ["los días salen en orden de la semana", "2026-12-21", ["jueves", "martes"], "Pruebaav Kids no tiene clase los lunes. Sus días son martes y jueves."],
];
