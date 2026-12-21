import type { TableroDeAnuncios } from "../../core/eventos";
import type { EventosDelSistema } from "../../eventos";
import type { WhatsappService } from "./whatsapp.service";

// Cuando se abre una alerta, el aviso inicial se guarda en la misma transacción. `automatizaciones/` no sabe que esto existe.
export function suscribirWhatsapp(tablero: TableroDeAnuncios<EventosDelSistema>, servicio: WhatsappService): void {
  tablero.alPublicarse("alertas.abiertas", ({ alertas }, tx) => servicio.encolarAvisos(alertas, tx));
  // Cambiar el aviso de una regla cancela los recordatorios pendientes que ya no corresponden.
  tablero.alPublicarse("alertas.avisoConfigurado", ({ regla }, tx) => servicio.alCambiarElAviso(regla, tx));
}
