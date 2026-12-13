export interface Configuracion {
  id: string;
  // Cuota mensual global; null si todavía no se cargó.
  valorCuota: number | null;
  // Día del mes en que vencen las cuotas que se generen de acá en adelante (1 a 28).
  diaVencimiento: number;
  // Datos públicos del instituto que contesta el asistente; null = sin cargar.
  institutoDireccion: string | null;
  institutoTelefono: string | null;
  institutoHorario: string | null;
  institutoEmail: string | null;
}

export interface ActualizarConfiguracionInput {
  valorCuota?: number;
  diaVencimiento?: number;
  // Vacío = se borra el dato.
  institutoDireccion?: string | null;
  institutoTelefono?: string | null;
  institutoHorario?: string | null;
  institutoEmail?: string | null;
}
