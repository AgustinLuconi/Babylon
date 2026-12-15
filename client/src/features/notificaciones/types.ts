export type TipoNotificacion =
  | "cuotas_vencidas"
  | "documentacion_pendiente"
  | "evaluacion_proxima"
  | "asistencia_pendiente"
  | "notas_sin_publicar"
  | "cierre_sin_publicar"
  | "cuota"
  | "documentacion_hijo"
  | "nota_publicada"
  | "cierre_publicado"
  | "observacion_nueva"
  | "mensajes_familia"
  | "mensajes_instituto"
  | "datos_incompletos"
  | "descuento_hermanos_instituto"
  | "descuento_hermanos"
  | "ciclo_por_cerrar"
  | "alumno_con_deuda"
  | "alumno_con_faltas"
  | "alumno_con_faltas_profesor"
  | "alumno_en_riesgo"
  | "evaluacion_sin_notas"
  | "evaluacion_sin_notas_profesor"
  | "whatsapp_sin_saldo"
  | "whatsapp_cuenta";

export type TonoNotificacion = "danger" | "warning" | "info";

// A qué lleva el aviso (la dirección se arma con rutaDeAviso, según el rol).
export type RecursoAviso =
  | { tipo: "cuotas-vencidas" }
  | { tipo: "documentacion-pendiente" }
  | { tipo: "datos-incompletos" }
  | { tipo: "pase-de-anio"; cicloId?: string }
  | { tipo: "evaluacion"; cursoId: string; evaluacionId: string }
  | { tipo: "asistencia"; cursoId: string; fecha: string }
  | { tipo: "cierre"; cursoId: string; periodo: string }
  | { tipo: "cuota"; alumnoId: string; cuotaId: string }
  | { tipo: "documentacion"; alumnoId: string }
  | { tipo: "calificaciones"; alumnoId: string }
  | { tipo: "alumno"; alumnoId: string }
  | { tipo: "hijo"; alumnoId: string }
  | { tipo: "chat"; chatId: string }
  | { tipo: "whatsapp" };

export interface Aviso {
  id: string;
  tipo: TipoNotificacion;
  tono: TonoNotificacion;
  texto: string;
  recurso: RecursoAviso;
  leida: boolean;
  resuelta: boolean;
  // Última actualización (ISO).
  fecha: string;
}

export interface Campana {
  noLeidas: number;
  avisos: Aviso[];
}

export type FiltroHistorial = "todas" | "no-leidas" | "pendientes";

export interface PaginaHistorial {
  avisos: Aviso[];
  siguiente: string | null;
}

export interface Preferencia {
  tipo: TipoNotificacion;
  etiqueta: string;
  activa: boolean;
}
