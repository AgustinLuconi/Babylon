import { programarTareaDiaria, programarTareaPeriodica } from "../../core/tareaDiaria";
import type { ClienteTelegram } from "./telegram.api";
import type { EntornoTelegram } from "./telegram.entorno";
import { iniciarLongPolling } from "./telegram.receptor";
import type { AvisosTelegramService } from "./telegram.avisos.service";
import type { TelegramService } from "./telegram.service";

// Solo lo llama server.ts (nunca un script ni la batería): un solo proceso recibe lo que llega al bot. Con TELEGRAM_MODO=polling
// se recibe por long polling; "webhook" queda para el VPS (Fase T4). Cada noche se borran los códigos de conexión viejos.
export function iniciarTelegram(entorno: EntornoTelegram, cliente: ClienteTelegram, servicio: TelegramService, avisos: AvisosTelegramService): void {
  programarTareaPeriodica("telegram-botones-vencidos", 60_000, async () => {
    await servicio.cerrarBotonesVencidos();
  });
  // Cada minuto salen los avisos a las familias que ya les toca (de a un mensaje por familia y tipo).
  programarTareaPeriodica("telegram-avisos", 60_000, async () => {
    await avisos.enviarPendientes();
  });
  programarTareaDiaria("telegram-limpieza", async () => {
    await servicio.limpiarCodigos();
    await avisos.limpiar();
  });
  if (entorno.modo === "polling" && cliente.modo === "conectado") {
    iniciarLongPolling(cliente, servicio);
    console.log("[telegram] recibiendo mensajes por long polling");
  } else if (entorno.modo === "webhook") {
    console.log("[telegram] modo webhook: todavía no implementado (Fase T4); el bot no recibe mensajes");
  }
}
