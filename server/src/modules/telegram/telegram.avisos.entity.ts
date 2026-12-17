// Avisos por Telegram a las familias: deuda de cuotas, faltas seguidas y «hay notas nuevas». Sin datos que no hagan falta:
// nombre de pila, cantidades y a qué pantalla de la app ir (nunca montos, notas, motivos ni datos personales).
export type TipoDeAviso = "deuda" | "faltas" | "notas";
export const TIPOS_DE_AVISO: readonly TipoDeAviso[] = ["deuda", "faltas", "notas"];

export const ETIQUETA_DE_AVISO: Record<TipoDeAviso, string> = {
  deuda: "Cuotas vencidas",
  faltas: "Faltas seguidas",
  notas: "Notas nuevas",
};

// Las reglas de automatizaciones que le avisan a la familia, y el tipo de aviso de cada una.
export const TIPO_DE_REGLA: Record<string, TipoDeAviso | undefined> = {
  deuda_cuotas: "deuda",
  inasistencias_seguidas: "faltas",
};

export type EstadoDeEnvio = "pendiente" | "enviado" | "omitido" | "error";

export interface EnvioTelegram {
  id: string;
  clave: string;
  tipo: TipoDeAviso;
  alertaId: string | null;
  evaluacionId: string | null;
  // La cuenta que recibe (la del responsable).
  usuarioId: string;
  alumnoId: string;
  nivel: number;
  estado: EstadoDeEnvio;
  intentos: number;
  proximoIntentoEn: Date;
  creadoEn: Date;
  enviadoEn: Date | null;
  detalle: string | null;
  agrupadoCon: string | null;
}

// Lo que se necesita saber de un alumno y su responsable para armar el mensaje (lectura cruzada, ver telegram.destinos.ts).
export interface DestinoDeAviso {
  // La cuenta del responsable; null si no tiene cuenta.
  usuarioId: string | null;
  // Nombre de pila del responsable y del alumno.
  responsable: string;
  alumno: string;
  // El alumno es su propio responsable (un adulto): el mensaje le habla a él.
  propio: boolean;
  curso: string | null;
}

// La conexión de Telegram de una cuenta y si hoy puede recibir avisos de familia.
export interface ConexionDeAviso {
  chatId: string;
  bloqueado: boolean;
  cuentaActiva: boolean;
  esResponsable: boolean;
}
