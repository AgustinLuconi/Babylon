export type DiaSemana = "lunes" | "martes" | "miercoles" | "jueves" | "viernes" | "sabado";

// Regla pura (copia idéntica en server/src/modules/cursos/curso.diasDeClase.ts; la tabla de server/tests/casos-dias-de-clase.ts corre contra las
// dos): ¿ese día de la semana el curso tiene clase según sus horarios? Trabaja con días AAAA-MM-DD, nunca con instantes: el día de la
// semana sale del día calendario en UTC, sin depender de la hora local. Un curso sin horarios cargados no se controla (no se puede saber).
const DIAS_EN_ORDEN = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"] as const;
const NOMBRE_DEL_DIA: Record<string, string> = { domingo: "domingo", lunes: "lunes", martes: "martes", miercoles: "miércoles", jueves: "jueves", viernes: "viernes", sabado: "sábado" };

export function diaDeLaSemana(fecha: string): string {
  return DIAS_EN_ORDEN[new Date(`${fecha}T00:00:00.000Z`).getUTCDay()]!;
}

const unir = (nombres: string[]) => (nombres.length <= 1 ? (nombres[0] ?? "") : `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}`);

// null si hay clase ese día o si el curso no tiene horarios; si no, el motivo para mostrar. `nombreDelCurso` lo pone quien llama.
export function motivoFueraDeHorario(fecha: string, diasDelCurso: DiaSemana[], nombreDelCurso = "El curso"): string | null {
  if (diasDelCurso.length === 0) return null;
  const dia = diaDeLaSemana(fecha);
  if ((diasDelCurso as string[]).includes(dia)) return null;
  const suyos = [...DIAS_EN_ORDEN.slice(1), "domingo"].filter((d) => (diasDelCurso as string[]).includes(d));
  const plural = dia === "sabado" || dia === "domingo" ? `${NOMBRE_DEL_DIA[dia]}s` : NOMBRE_DEL_DIA[dia];
  return `${nombreDelCurso} no tiene clase los ${plural}. Sus días son ${unir(suyos.map((d) => NOMBRE_DEL_DIA[d]!))}.`;
}
