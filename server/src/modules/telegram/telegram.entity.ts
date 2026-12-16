import type { Rol } from "../../core/ports";

// El chat de Telegram conectado a una cuenta (una por cuenta, y un chat es de una sola cuenta).
export interface VinculoTelegram {
  usuarioId: string;
  // Texto: el id de un chat puede tener hasta 52 bits.
  chatId: string;
  // Nombre de pila que muestra Telegram.
  nombre: string;
  // Con qué rol trabaja el bot en una cuenta con más de uno (null = todavía no lo eligió).
  rolActivo: Rol | null;
  bloqueado: boolean;
  creadoEn: Date;
}

// El código de un solo uso del enlace de conexión. Solo se guarda su hash.
export interface CodigoTelegram {
  id: string;
  hash: string;
  usuarioId: string;
  creadoEn: Date;
  venceEn: Date;
  usadoEn: Date | null;
  // El chat que abrió el enlace: el único que puede confirmar.
  chatId: string | null;
  // El mensaje de confirmación con botones que sigue en el chat (null = ya no tiene botones).
  mensajeId: number | null;
}

// Lo que necesita el bot de la cuenta de un chat, leído en cada mensaje.
export interface CuentaDelChat {
  usuarioId: string;
  nombre: string;
  roles: Rol[];
  activa: boolean;
}

// Lo que ve la pantalla Mi cuenta.
export interface EstadoTelegram {
  // El bot está configurado (hay nombre de usuario del bot y recibe mensajes).
  disponible: boolean;
  usuarioDelBot: string | null;
  conexion: { nombre: string; desde: Date; rolActivo: Rol | null; bloqueado: boolean } | null;
}
