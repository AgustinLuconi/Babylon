// Anuncios del módulo de Telegram. Se publican dentro de la transacción; el aviso al chat sale después de confirmar.
export type MotivoDesconexion = "desde-la-app" | "desde-el-bot" | "administracion" | "cuenta-desactivada" | "reemplazada";

export interface EventosTelegram {
  // Un chat dejó de estar conectado a una cuenta: se le avisa al chat (si no bloqueó al bot).
  "telegram.desconectado": { chatId: string; motivo: MotivoDesconexion };
}
