import type { Rol } from "@/features/auth/types";

// Igual que en el server (modules/cambios/cambio.entity.ts): qué dato cambió, qué acción fue, los ids afectados y
// quién lo hizo (null = el sistema). Nunca trae nombres de alumnos: los arma el navegador con lo que ya tiene.
export type TipoDato =
  | "cuotas"
  | "alumnos"
  | "cursos"
  | "evaluaciones"
  | "calificaciones"
  | "notas-cierre"
  | "asistencia"
  | "observaciones"
  | "categorias"
  | "documentos"
  | "padres"
  | "profesores"
  | "usuarios"
  | "configuracion"
  | "ciclos"
  | "sesiones"
  | "automatizaciones"
  | "whatsapp"
  | "niveles"
  | "telegram";

export type AccionCambio =
  | "cobro"
  | "vencimiento"
  | "generacion"
  | "inscripcion"
  | "edicion"
  | "cambio-curso"
  | "baja"
  | "reactivacion"
  | "descuento"
  | "alta"
  | "publicacion"
  | "carga"
  | "registro"
  | "sin-clases"
  | "quitar-sin-clases"
  | "autorizacion"
  | "revocacion"
  | "manual"
  | "estado"
  | "activacion"
  | "bloqueo"
  | "pase-de-anio"
  | "desbloqueo"
  | "inicio"
  | "cierre"
  | "orden";

export type IdsDeCambio = Partial<
  Record<
    "alumnoIds" | "cursoIds" | "cuotaIds" | "evaluacionIds" | "observacionIds" | "padreIds" | "profesorIds" | "usuarioIds" | "cicloIds" | "nivelIds",
    string[]
  >
>;

export interface PorQuien {
  usuarioId: string;
  nombre: string;
  rol: Rol;
}

export interface SenalCambio {
  dato: TipoDato;
  accion: AccionCambio;
  ids: IdsDeCambio;
  por: PorQuien | null;
}
