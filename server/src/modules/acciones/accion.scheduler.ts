import { programarTareaDiaria, programarTareaPeriodica } from "../../core/tareaDiaria";
import type { VencidaConMensaje } from "./accion.entity";
import type { AccionService } from "./accion.service";

// Cada minuto se cierran las propuestas que vencieron (y las que quedaron colgadas); a las vencidas que tenían botones en Telegram
// se les sacan con `alVencer` (lo conecta server.ts: acciones/ no conoce a telegram/). A diario se borran las de más de 90 días.
export function iniciarAcciones(servicio: AccionService, alVencer: (vencidas: VencidaConMensaje[]) => Promise<void>): void {
  programarTareaPeriodica("acciones-vencidas", 60_000, async () => {
    const vencidas = await servicio.cerrarVencidas();
    if (vencidas.length > 0) await alVencer(vencidas);
  });
  programarTareaDiaria("acciones-limpieza", async () => {
    await servicio.borrarAntiguas();
  });
}
