// Ajustes globales del instituto. Existe una única instancia (ID_CONFIGURACION).
export const ID_CONFIGURACION = "instituto";

export interface Configuracion {
  id: string;
  // Cuota mensual, igual para todos los cursos. null = todavía no cargada.
  valorCuota: number | null;
  // Día del mes en que vencen las cuotas que se generen de acá en adelante (1 a 28).
  diaVencimiento: number;
  // WhatsApp: desde cuándo el sistema está conectado de verdad (null = nunca: solo se registra) y la franja de envío
  // (hora de Argentina, horaDesde ≤ hora < horaHasta).
  whatsappActivadoDesde: Date | null;
  whatsappHoraDesde: number;
  whatsappHoraHasta: number;
  // Desde cuándo YCloud rechaza los envíos por falta de saldo (null = hay saldo).
  whatsappSinSaldoDesde: Date | null;
  // Telegram: franja de envío de los avisos (hora de Argentina, desde ≤ hora < hasta) y días mínimos entre avisos del mismo caso.
  telegramHoraDesde: number;
  telegramHoraHasta: number;
  telegramDiasEntreAvisos: number;
  // Datos públicos del instituto (los contesta el asistente de IA). null = todavía sin cargar.
  institutoDireccion: string | null;
  institutoTelefono: string | null;
  institutoHorario: string | null;
  institutoEmail: string | null;
}
