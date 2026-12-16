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
