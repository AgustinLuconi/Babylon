import { programarTareaPeriodica } from "../../core/tareaDiaria";
import type { WhatsappService } from "./whatsapp.service";

const CADA_MINUTO = 60_000;

// Al arrancar se fija la activación si ya hay conexión, y cada minuto se crean los recordatorios que ya tocan y se manda lo
// pendiente. Un fallo se registra y no impide la corrida siguiente.
export function iniciarWhatsapp(servicio: WhatsappService): void {
  servicio.fijarActivacionSiCorresponde().catch((error) => console.error("[whatsapp] no se pudo fijar la activación:", error));
  programarTareaPeriodica("whatsapp", CADA_MINUTO, async () => {
    await servicio.crearRecordatorios();
    await servicio.enviarPendientes();
  });
}
