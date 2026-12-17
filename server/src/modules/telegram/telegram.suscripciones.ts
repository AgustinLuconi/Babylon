import type { TableroDeAnuncios } from "../../core/eventos";
import type { EventosDelSistema } from "../../eventos";
import type { AvisosTelegramService } from "./telegram.avisos.service";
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

// Los avisos a las familias se guardan en la misma transacción que los provoca (una alerta que se abre, notas que se publican);
// `automatizaciones/` y `calificaciones/` no saben que esto existe.
export function suscribirAvisosTelegram(tablero: TableroDeAnuncios<EventosDelSistema>, avisos: AvisosTelegramService): void {
  tablero.alPublicarse("alertas.abiertas", ({ alertas }, tx) => avisos.encolarAlertas(alertas, tx));
  tablero.alPublicarse("alertas.avisoConfigurado", ({ regla }, tx) => avisos.alCambiarElAviso(regla, tx));
  tablero.alPublicarse("evaluacion.publicada", ({ evaluacionId }, tx) => avisos.encolarNotas(evaluacionId, null, tx));
  tablero.alPublicarse("observacion.creada", ({ observacionId }, tx) => avisos.encolarObservacion(observacionId, tx));
  tablero.alPublicarse("calificaciones.cargadas", ({ evaluacionId, alumnoIds }, tx) => avisos.encolarNotas(evaluacionId, alumnoIds, tx));
}
