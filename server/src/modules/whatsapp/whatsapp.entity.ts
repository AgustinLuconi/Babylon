// Solo las reglas que le escriben a la familia: las demás alertas son del equipo del instituto.
export type ReglaDeFamilia = "deuda_cuotas" | "inasistencias_seguidas";

export type PlantillaId =
  | "babylon_cuotas_vencidas"
  | "babylon_faltas_seguidas"
  | "babylon_cuotas_vencidas_recordatorio"
  | "babylon_faltas_seguidas_recordatorio";

// pendiente → enviado (Meta lo aceptó) → entregado / leido / fallido (por el webhook); o omitido (con motivo), sin-telefono, error (agotó los reintentos).
export type EstadoEnvio = "pendiente" | "enviado" | "entregado" | "leido" | "fallido" | "omitido" | "sin-telefono" | "error";

export type ModoWhatsapp = "conectado" | "solo-pruebas" | "sin-conectar";

// Un mensaje del buzón de salida. `numero` 0 = aviso inicial; 1, 2… = recordatorios. Un solo envío por (alerta, número).
export interface EnvioWhatsapp {
  id: string;
  alertaId: string;
  numero: number;
  regla: ReglaDeFamilia;
  alumnoId: string;
  padreId: string | null;
  // Destino en el formato de Meta (solo dígitos, 549…); null si no hay celular.
  telefono: string | null;
  plantilla: PlantillaId;
  parametros: string[];
  estado: EstadoEnvio;
  intentos: number;
  proximoIntentoEn: Date;
  mensajeIdMeta: string | null;
  // Motivo de un omitido / sin-telefono o error corto. Nunca credenciales.
  detalle: string | null;
  creadoEn: Date;
  enviadoEn: Date | null;
}

// Lo que el administrador configura por regla.
export interface ConfigDeAviso {
  avisarPorWhatsapp: boolean;
  diasEntreAvisos: number;
  recordarCadaDias: number | null;
  maximoDeRecordatorios: number;
}

export interface FranjaHoraria {
  horaDesde: number;
  horaHasta: number;
}
