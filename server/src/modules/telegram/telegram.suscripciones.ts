import type { TableroDeAnuncios } from "../../core/eventos";
import type { EventosDelSistema } from "../../eventos";
import type { TelegramService } from "./telegram.service";

export function suscribirTelegram(tablero: TableroDeAnuncios<EventosDelSistema>, servicio: TelegramService): void {
  // Desactivar una cuenta la desconecta de Telegram en la misma transacción (cambiar la contraseña o los roles no: los roles se
  // vuelven a comprobar en cada mensaje).
  tablero.alPublicarse("sesiones.cerradas", async ({ usuarioId, motivo }, tx) => {
    if (motivo === "cuenta-desactivada") await servicio.desconectarEn(usuarioId, "cuenta-desactivada", tx);
  });
  // El aviso al chat sale recién después de confirmar.
  tablero.alConfirmarse("telegram.desconectado", ({ chatId, motivo }) => {
    void servicio.avisarDesconexion(chatId, motivo).catch(() => undefined);
  });
}
