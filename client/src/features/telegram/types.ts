import type { Rol } from "@/features/auth/types";

// GET /api/telegram/estado: si el sistema tiene bot y, si la cuenta lo conectó, con qué nombre de Telegram, desde cuándo, con
// qué rol trabaja desde ahí y si bloqueó el bot. Nunca trae el id del chat.
export interface EstadoTelegram {
  disponible: boolean;
  usuarioDelBot: string | null;
  conexion: { nombre: string; desde: string; rolActivo: Rol | null; bloqueado: boolean } | null;
}

// POST /api/telegram/vinculo: enlace de un solo uso a t.me/<bot>?start=<código>.
export interface EnlaceDeConexion {
  enlace: string;
  venceEn: string;
}

// GET /api/telegram/conexiones (solo el administrador): quién tiene Telegram conectado, con su nombre en Telegram. Sin el chat.
export interface ConexionTelegram {
  usuarioId: string;
  nombre: string;
  desde: string;
  bloqueado: boolean;
}

// GET /api/telegram/preferencias: qué avisos a la familia por Telegram recibe la cuenta (todos, salvo los que apagó).
export type TipoDeAviso = "deuda" | "faltas" | "notas" | "observaciones";
export interface PreferenciaDeAviso {
  tipo: TipoDeAviso;
  activa: boolean;
}
export const ETIQUETA_DE_AVISO: Record<TipoDeAviso, { titulo: string; detalle: string }> = {
  deuda: { titulo: "Cuotas vencidas", detalle: "Te avisamos cuando un alumno a tu cargo tiene cuotas vencidas." },
  faltas: { titulo: "Faltas seguidas", detalle: "Te avisamos cuando un alumno a tu cargo falta a varias clases seguidas." },
  observaciones: { titulo: "Observaciones nuevas", detalle: "Te avisamos cuando hay una observación nueva sobre un alumno a tu cargo. El texto se lee con el botón." },
  notas: { titulo: "Notas nuevas", detalle: "Te avisamos cuando se publican notas nuevas. La nota se ve solo en la app." },
};

// GET/PATCH /api/telegram/avisos/ajustes (solo el administrador): franja de envío (hora de Argentina) y días entre avisos.
export interface AjustesDeAvisos {
  horaDesde: number;
  horaHasta: number;
  diasEntreAvisos: number;
  // Solo desarrollo: el servidor manda los avisos a cualquier hora (TELEGRAM_IGNORAR_FRANJA).
  ignorarFranja: boolean;
}
