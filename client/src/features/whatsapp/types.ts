// Mismos nombres que en el server (no comparten código).
export type ModoWhatsapp = "conectado" | "solo-pruebas" | "sin-conectar";
export type EstadoEnvio = "pendiente" | "enviado" | "entregado" | "leido" | "fallido" | "omitido" | "sin-telefono" | "error";

export interface EstadoWhatsapp {
  modo: ModoWhatsapp;
  activadoDesde: string | null;
  // Desde cuándo YCloud rechaza los envíos por falta de saldo (null = hay saldo).
  sinSaldoDesde: string | null;
  horaDesde: number;
  horaHasta: number;
  // Lo que salió este mes (mes de Argentina): mensajes (uno por familia), avisos que llevaban y lo que costaron según YCloud.
  mes: GastoDelMes;
  // Lo último que se sabe de la cuenta de WhatsApp por los avisos de YCloud.
  cuenta: CuentaDeWhatsapp;
  // WhatsApp en pausa (en desarrollo): no sale nada y el aviso de las reglas no se puede cambiar.
  enPausa: boolean;
}

export interface CuentaDeWhatsapp {
  // null: todavía no llegó ningún aviso (no es que esté todo bien: no se sabe).
  ultimoAvisoEn: string | null;
  revision: { estado: string | null; decision: string | null; desde: string | null };
  restricciones: { tipo: string; vence: string | null; vigente: boolean }[];
  violacion: string | null;
  baneo: { estado: string; fecha: string | null } | null;
  avisos: { id: string; tipo: string; evento: string | null; momento: string; resumen: string }[];
}

// Estados de revisión de la cuenta que informa Meta; uno que no esté acá se muestra tal cual.
export const REVISION_LABELS: Record<string, string> = {
  PENDING: "En revisión de Meta",
  APPROVED: "Aprobada",
  REJECTED: "Rechazada",
  DEFERRED: "Revisión postergada",
};
export const DECISION_LABELS: Record<string, string> = { APPROVED: "Aprobada", REJECTED: "Rechazada" };
export const RESTRICCION_LABELS: Record<string, string> = {
  RESTRICTED_ADD_PHONE_NUMBER_ACTION: "No se pueden agregar números",
  RESTRICTED_BIZ_INITIATED_MESSAGING: "No se pueden iniciar conversaciones (avisos y plantillas)",
  RESTRICTED_CUSTOMER_INITIATED_MESSAGING: "No se pueden recibir conversaciones de clientes",
  RESTRICTED_DIRECT_SEND_UTILITY_TEMPLATES: "Plantillas de utilidad restringidas",
};
export const BANEO_LABELS: Record<string, string> = { DISABLE: "Cuenta deshabilitada", REINSTATE: "Cuenta restablecida" };

export interface GastoDelMes {
  desde: string;
  mensajes: number;
  avisos: number;
  costos: { moneda: string; total: number }[];
  // Mensajes que salieron y todavía no tienen precio (YCloud lo informa al entregarse).
  sinPrecio: number;
}

export interface EnvioDeWhatsapp {
  id: string;
  // 0 = aviso inicial; 1, 2… = recordatorios.
  numero: number;
  regla: "deuda_cuotas" | "inasistencias_seguidas";
  plantilla: string;
  estado: EstadoEnvio;
  detalle: string | null;
  alumnoNombre: string | null;
  responsableNombre: string | null;
  // Solo cómo termina el teléfono: nunca el número completo.
  telefonoFinal: string | null;
  // true: no salió nada de verdad (el sistema no estaba conectado y solo se registró).
  registrado: boolean;
  // true: salió en el mismo mensaje que el aviso de un hermano (el costo está en ese).
  agrupado: boolean;
  precio: number | null;
  moneda: string | null;
  creadoEn: string;
  enviadoEn: string | null;
}

export interface EnviosDeWhatsappPagina {
  envios: EnvioDeWhatsapp[];
  total: number;
  porPagina: number;
}

export const ESTADO_LABELS: Record<EstadoEnvio, string> = {
  pendiente: "Pendiente",
  enviado: "Enviado",
  entregado: "Entregado",
  leido: "Leído",
  fallido: "Fallido",
  omitido: "Omitido",
  "sin-telefono": "Sin teléfono",
  error: "Error",
};

export const REGLA_LABELS: Record<EnvioDeWhatsapp["regla"], string> = {
  deuda_cuotas: "Deuda",
  inasistencias_seguidas: "Inasistencias",
};

export const TEXTO_EN_PAUSA = "Por ahora no se envía nada por WhatsApp. Las alertas siguen apareciendo en la app.";

export const MODO_TEXTOS: Record<ModoWhatsapp, string> = {
  "sin-conectar": "El sistema todavía no está conectado a WhatsApp: los avisos solo se registrarán, no se enviarán.",
  "solo-pruebas": "Conectado en modo de prueba: solo se envía a los números de la lista de pruebas.",
  conectado: "Conectado a WhatsApp: los avisos se envían a las familias.",
};

// "0,0261 USD": los precios de YCloud tienen hasta 4 decimales.
export function formatearCosto(total: number, moneda: string): string {
  return `${total.toLocaleString("es-AR", { maximumFractionDigits: 4 })} ${moneda}`;
}
