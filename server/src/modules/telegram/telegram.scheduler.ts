import { programarTareaDiaria, programarTareaPeriodica } from "../../core/tareaDiaria";
import type { ClienteTelegram } from "./telegram.api";
import type { EntornoTelegram } from "./telegram.entorno";
import { iniciarLongPolling } from "./telegram.receptor";
import type { TelegramService } from "./telegram.service";

// Solo lo llama server.ts (nunca un script ni la batería): un solo proceso recibe lo que llega al bot. Con TELEGRAM_MODO=polling
// se recibe por long polling; "webhook" queda para el VPS (Fase T4). Cada noche se borran los códigos de conexión viejos.
export function iniciarTelegram(entorno: EntornoTelegram, cliente: ClienteTelegram, servicio: TelegramService): void {
  programarTareaPeriodica("telegram-botones-vencidos", 60_000, async () => {
    await servicio.cerrarBotonesVencidos();
  });
  programarTareaDiaria("telegram-limpieza", async () => {
    await servicio.limpiarCodigos();
  });
  if (entorno.modo === "polling" && cliente.modo === "conectado") {
    iniciarLongPolling(cliente, servicio);
    console.log("[telegram] recibiendo mensajes por long polling");
  } else if (entorno.modo === "webhook") {
    console.log("[telegram] modo webhook: todavía no implementado (Fase T4); el bot no recibe mensajes");
  }
}
