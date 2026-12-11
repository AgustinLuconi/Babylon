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
}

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

export const MODO_TEXTOS: Record<ModoWhatsapp, string> = {
  "sin-conectar": "El sistema todavía no está conectado a WhatsApp: los avisos solo se registrarán, no se enviarán.",
  "solo-pruebas": "Conectado en modo de prueba: solo se envía a los números de la lista de pruebas.",
  conectado: "Conectado a WhatsApp: los avisos se envían a las familias.",
};

// "0,0261 USD": los precios de YCloud tienen hasta 4 decimales.
export function formatearCosto(total: number, moneda: string): string {
  return `${total.toLocaleString("es-AR", { maximumFractionDigits: 4 })} ${moneda}`;
}
