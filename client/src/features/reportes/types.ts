import type { NivelDeCurso } from "@/features/niveles/types";

export interface CuotaVencidaResumen {
  alumnoId: string;
  alumnoNombre: string;
  cursoNombre: string | null;
  cursoNivel: NivelDeCurso | null;
  mes: number;
  anio: number;
  monto: number;
  diasVencido: number;
}

export interface EvaluacionProximaResumen {
  evaluacionId: string;
  nombre: string;
  tipo: string;
  fecha: string;
  cursoNombre: string;
  cursoNivel: NivelDeCurso;
  profesorNombre: string;
}

export type TipoActividad = "enrollment" | "payment" | "observation";

export interface ActividadResumen {
  tipo: TipoActividad;
  actor: string;
  verbo: string;
  objetivo: string;
  fecha: string;
}

export interface NotaCierreResumen {
  nota: number | null;
  estado: string;
}

export interface ReporteAlumnoResumen {
  alumnoId: string;
  alumnoNombre: string;
  cursoNombre: string | null;
  cursoNivel: NivelDeCurso | null;
  promedioJulio: number | null;
  promedioNoviembre: number | null;
  notaCierreJulio: NotaCierreResumen | null;
  notaCierreNoviembre: NotaCierreResumen | null;
  asistenciaPct: number | null;
  cuotasPagas: number;
  cuotasPendientes: number;
  cuotasVencidas: number;
  deudaTotal: number;
  montoPagadoTotal: number;
  ultimoPago: { mes: number; anio: number } | null;
}

export interface TendenciasDashboard {
  mesAnteriorNombre: string;
  alumnosNuevosMes: number;
  cuotasAlDiaVariacionPp: number | null;
  asistenciaVariacionPp: number | null;
}

export interface ResumenDashboard {
  alumnosActivos: number;
  // null = todavía no hay datos (se muestra "—").
  cuotasAlDiaPct: number | null;
  asistenciaPromedioPct: number | null;
  cursosActivos: number;
  docentesCount: number;
  nivelesCount: number;
  cuotasVencidas: CuotaVencidaResumen[];
  cuotasVencidasTotal: { cantidad: number; monto: number; alumnos: number };
  proximasEvaluaciones: EvaluacionProximaResumen[];
  // Alumnos por nivel, indexado por el id del nivel (nombre y color salen de la lista de niveles).
  composicionPorNivel: Record<string, number>;
  actividadReciente: ActividadResumen[];
  cobradoHoyMonto: number;
  cobradoHoyCount: number;
  documentacionPendienteCount: number;
  // null cuando el ciclo consultado no es el año en curso.
  tendencias: TendenciasDashboard | null;
}
