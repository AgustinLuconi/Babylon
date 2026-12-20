// Reglas puras de las acciones del profesor (con tabla en server/tests/acciones-profesor.test.ts).

// El período académico de una fecha AAAA-MM-DD: de enero a julio se cierra en julio; de agosto a diciembre, en noviembre.
export function periodoDeFecha(fecha: string): "julio" | "noviembre" {
  return Number(fecha.slice(5, 7)) <= 7 ? "julio" : "noviembre";
}

const DIAS_DE_LA_SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

// «jueves 18/12» (el día de la semana sale de la fecha de calendario, sin pasar por la zona horaria).
export function textoDeFecha(fecha: string): string {
  const d = new Date(`${fecha}T00:00:00.000Z`);
  return `${DIAS_DE_LA_SEMANA[d.getUTCDay()]} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

export type EstadoDeAsistencia = "presente" | "tarde" | "ausente";
export interface RegistroDeAsistencia {
  alumnoId: string;
  estado: EstadoDeAsistencia;
  minutosRetraso?: number;
  motivo?: string;
  justificada?: boolean;
}

// Los alumnos que figuran en la clase con su estado: los nombrados como ausentes o tarde y TODO el resto presente (el service
// guarda la nómina completa). Un alumno nombrado en las dos listas queda ausente.
export function armarRegistrosDeAsistencia(nomina: string[], ausentes: string[], tarde: string[]): RegistroDeAsistencia[] {
  return nomina.map((alumnoId) => ({ alumnoId, estado: ausentes.includes(alumnoId) ? "ausente" : tarde.includes(alumnoId) ? "tarde" : "presente" }));
}

export interface FilaDeAsistencia {
  alumnoId: string;
  estado: EstadoDeAsistencia;
  minutosRetraso?: number | null;
  motivo?: string | null;
  justificada: boolean;
}

// Lo que ya estaba guardado de un día, ordenado y en un texto: sirve para saber si «cambió algo» entre proponer y confirmar.
export function huellaDeAsistencia(filas: FilaDeAsistencia[]): string {
  return JSON.stringify(filas.map((f) => [f.alumnoId, f.estado, f.minutosRetraso ?? null, f.motivo ?? null, f.justificada]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
}

// Justificar la falta de un alumno: se vuelve a guardar el día con lo que ya había y solo ese alumno cambia (ausente + justificada + motivo).
// null si ese alumno no tiene una falta ese día.
export function registrosDeJustificacion(filas: FilaDeAsistencia[], alumnoId: string, motivo: string): RegistroDeAsistencia[] | null {
  const suya = filas.find((f) => f.alumnoId === alumnoId);
  if (!suya || suya.estado !== "ausente") return null;
  return filas.map((f) =>
    f.alumnoId === alumnoId
      ? { alumnoId, estado: "ausente", motivo, justificada: true }
      : { alumnoId: f.alumnoId, estado: f.estado, ...(f.minutosRetraso != null ? { minutosRetraso: f.minutosRetraso } : {}), ...(f.motivo ? { motivo: f.motivo } : {}), ...(f.justificada ? { justificada: true } : {}) },
  );
}

// Las familias a las que les llega un aviso de notas: responsables distintos de los alumnos que lo reciben y con cuenta activa
// (el mismo criterio de los avisos nota_publicada / cierre_publicado).
export function contarFamiliasConAviso(alumnos: { id: string; padreId?: string | null }[], alumnoIdsConAviso: Iterable<string>, padresConCuenta: ReadonlySet<string>): number {
  const con = new Set(alumnoIdsConAviso);
  const familias = new Set<string>();
  for (const a of alumnos) if (con.has(a.id) && a.padreId && padresConCuenta.has(a.padreId)) familias.add(a.padreId);
  return familias.size;
}

// «Se le avisa a 1 familia.» / «Se les avisa a 2 familias.» (o «avisó» una vez hecho); sin ninguna con cuenta, lo que pasa en realidad.
export function textoDeFamiliasAvisadas(n: number, hecho: boolean): string {
  if (n === 0) return "Ninguna familia tiene cuenta todavía: lo verán al entrar a la app.";
  const verbo = hecho ? "avisó" : "avisa";
  return n === 1 ? `Se le ${verbo} a 1 familia.` : `Se les ${verbo} a ${n} familias.`;
}
