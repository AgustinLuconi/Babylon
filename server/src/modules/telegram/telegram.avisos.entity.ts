import type { Rol } from "../../core/ports";
// Avisos por Telegram a las familias: deuda de cuotas, faltas seguidas y «hay notas nuevas». Sin datos que no hagan falta:
// nombre de pila, cantidades y a qué pantalla de la app ir (nunca montos, notas, motivos ni datos personales).
export type TipoDeAviso = "deuda" | "faltas" | "notas" | "observaciones";
export const TIPOS_DE_AVISO: readonly TipoDeAviso[] = ["deuda", "faltas", "notas", "observaciones"];

export const ETIQUETA_DE_AVISO: Record<TipoDeAviso, string> = {
  deuda: "Cuotas vencidas",
  faltas: "Faltas seguidas",
  notas: "Notas nuevas",
  observaciones: "Observaciones nuevas",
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

// Los botones fijos bajo un aviso («b:<acción>:<id del envío>»): ver las notas, el detalle de la deuda, las faltas o la observación del
// aviso, y silenciar ese tipo. Son de lectura: los resuelve el servidor desde la base, sin modelo.
// «pague» («Ya pagué», solo deuda) y «motivo» («Avisar el motivo», solo faltas) no leen: preparan un mensaje al instituto que la persona confirma.
export type AccionDeBotonDeAviso = "notas" | "deuda" | "faltas" | "observacion" | "silenciar" | "pague" | "motivo";

// Lo que Telegram necesita de los avisos para responder esos botones (lo implementa AvisosTelegramService; telegram.service no lo importa).
export interface BotonesDeAvisos {
  // El texto de respuesta, o null si el aviso no es de esa cuenta, ya no corresponde o la cuenta no trabaja como responsable.
  responder(usuarioId: string, rol: Rol, accion: AccionDeBotonDeAviso, envioId: string): Promise<string | null>;
  // Los botones «Ya pagué» y «Avisar el motivo»: las mismas comprobaciones que los de lectura (el aviso es de esa cuenta, ya salió, el alumno
  // sigue a su cargo, la cuenta está activa y trabaja como responsable) y los datos de hoy para armar el mensaje; null si no corresponde.
  datosParaAccion(usuarioId: string, rol: Rol, accion: "pague" | "motivo", envioId: string): Promise<DatosParaAccionDeAviso | null>;
}

export interface DatosParaAccionDeAviso {
  alumno: string;
  propio: boolean;
  // Solo «Ya pagué»: los meses de las cuotas vencidas de hoy ("octubre", "noviembre"); vacío si ya no hay ninguna.
  meses: string[];
}
