// Solo las reglas que le escriben a la familia: las demás alertas son del equipo del instituto.
export type ReglaDeFamilia = "deuda_cuotas" | "inasistencias_seguidas";

export type PlantillaId =
  | "babylon_cuotas_vencidas"
  | "babylon_faltas_seguidas"
  | "babylon_cuotas_vencidas_recordatorio"
  | "babylon_faltas_seguidas_recordatorio";

// pendiente → enviado (YCloud lo aceptó) → entregado / leido / fallido (por el webhook); o omitido (con motivo), sin-telefono, error (agotó los reintentos).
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
  // Destino en el formato de WhatsApp (solo dígitos, 549…); null si no hay celular.
  telefono: string | null;
  plantilla: PlantillaId;
  parametros: string[];
  estado: EstadoEnvio;
  intentos: number;
  proximoIntentoEn: Date;
  // Id del mensaje en YCloud ("registro:…" si solo se registró).
  mensajeIdProveedor: string | null;
  // Motivo de un omitido / sin-telefono o error corto. Nunca credenciales.
  detalle: string | null;
  creadoEn: Date;
  enviadoEn: Date | null;
  // Lo que cobró Meta según YCloud (definitivo al entregarse); null mientras no se sepa.
  precio: number | null;
  moneda: string | null;
  categoriaDePrecio: string | null;
  // Un mensaje por familia: si salió en el mismo mensaje que el aviso de un hermano (misma regla), el id de ese envío, que es el
  // que lleva el id de YCloud y el precio. Su estado sigue al de ese envío.
  agrupadoCon: string | null;
}

// Un mensaje fuera del buzón de avisos: lo que escribe una familia (`entrante`), lo que escribe el instituto desde la app del
// celular (`eco`) o un texto libre que manda el sistema (`saliente`).
export type DireccionMensaje = "entrante" | "eco" | "saliente";
export interface MensajeWhatsapp {
  id: string;
  direccion: DireccionMensaje;
  telefono: string;
  tipo: string;
  texto: string | null;
  momento: Date;
  estado: string | null;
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

// Un aviso de YCloud sobre el estado de la cuenta de WhatsApp (los eventos `whatsapp.business_account.updated` y `.reviewed`). Solo
// guarda lo que describe la cuenta: nunca teléfonos, nombres ni el id de la cuenta.
export interface RestriccionDeCuenta {
  tipo: string;
  // Cuándo termina; null si Meta no lo informó.
  vence: Date | null;
}
export interface EventoDeCuentaWhatsapp {
  // El id del evento de YCloud: uno repetido (YCloud reintenta) no se guarda dos veces.
  id: string;
  tipo: "whatsapp.business_account.updated" | "whatsapp.business_account.reviewed";
  // `updateEvent` (ACCOUNT_RESTRICTION, ACCOUNT_VIOLATION, DISABLED_UPDATE); null en un `reviewed`.
  evento: string | null;
  accountReviewStatus: string | null;
  // APPROVED o REJECTED (solo en `reviewed`).
  decision: string | null;
  restricciones: RestriccionDeCuenta[];
  violationType: string | null;
  banState: string | null;
  // Meta la manda como texto legible en inglés ("September 19, 2024"), no como fecha: se guarda tal cual.
  banDate: string | null;
  momento: Date;
}
