import { programarTareaDiaria, programarTareaPeriodica } from "../../core/tareaDiaria";
import type { WhatsappService } from "./whatsapp.service";

const CADA_MINUTO = 60_000;

// Al arrancar se fija la activación si ya hay conexión. Cada minuto: se procesan los eventos del webhook que quedaron en la
// bandeja, se crean los recordatorios que ya tocan y se manda lo pendiente. Cada noche se borran los eventos viejos ya
// procesados. Un fallo se registra y no impide la corrida siguiente.
export function iniciarWhatsapp(servicio: WhatsappService): void {
  servicio.fijarActivacionSiCorresponde().catch((error) => console.error("[whatsapp] no se pudo fijar la activación:", error));
  programarTareaPeriodica("whatsapp", CADA_MINUTO, async () => {
    await servicio.procesarEventos();
    await servicio.crearRecordatorios();
    await servicio.enviarPendientes();
  });
  programarTareaDiaria("whatsapp-limpieza", async () => {
    await servicio.limpiarEventos();
  });
}
