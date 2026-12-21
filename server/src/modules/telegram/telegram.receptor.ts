import type { ClienteTelegram } from "./telegram.api";
import type { TelegramService } from "./telegram.service";

// Long polling (desarrollo): getUpdates con espera larga, de a una actualización por vez y en orden. El offset confirma lo ya
// procesado (la doc: el siguiente pedido con update_id + 1). Si el server se reinicia, Telegram vuelve a entregar lo que no se
// confirmó (lo guarda hasta 24 h): conectar y elegir rol se pueden repetir sin efecto. Una actualización que falla se registra
// (sin su contenido) y se sigue con la siguiente: no se traba el bot.
const ESPERA_SEGUNDOS = 50;

export function iniciarLongPolling(cliente: ClienteTelegram, servicio: Pick<TelegramService, "procesarActualizacion">): { detener: () => void } {
  const control = new AbortController();
  let offset: number | undefined;
  let pausaMs = 1000;
  const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

  const ciclo = async () => {
    // Con un webhook configurado getUpdates no funciona (la doc): se borra, sin descartar lo pendiente. Si falla (red caída), se
    // reintenta junto con el resto: el receptor nunca se queda parado sin decirlo.
    let webhookBorrado = false;
    let fallando = false;
    while (!control.signal.aborted) {
      try {
        if (!webhookBorrado) {
          const borrado = await cliente.borrarWebhook();
          if (!borrado.ok) console.error(`[telegram] no se pudo borrar el webhook: ${borrado.motivo}`);
          webhookBorrado = borrado.ok;
        }
        const r = await cliente.obtenerActualizaciones(offset, ESPERA_SEGUNDOS, control.signal);
        if (control.signal.aborted) return;
        if (!r.ok) {
          console.error(`[telegram] ${r.motivo} (se reintenta en ${Math.round((r.esperarMs ?? pausaMs) / 1000)} s)`);
          fallando = true;
          await dormir(r.esperarMs ?? pausaMs);
          pausaMs = Math.min(pausaMs * 2, 30_000);
          continue;
        }
        if (fallando) console.log("[telegram] se recuperó la conexión con Telegram");
        fallando = false;
        pausaMs = 1000;
        for (const actualizacion of r.valor) {
          try {
            await servicio.procesarActualizacion(actualizacion);
          } catch (error) {
            console.error(`[telegram] falló la actualización ${actualizacion.update_id}:`, error instanceof Error ? error.message : "error");
          }
          offset = actualizacion.update_id + 1;
        }
      } catch (error) {
        // Algo inesperado en el propio ciclo: se registra y se vuelve a intentar (antes el ciclo moría en silencio).
        console.error("[telegram] error inesperado en el long polling, se reintenta:", error instanceof Error ? error.message : "error");
        fallando = true;
        await dormir(pausaMs);
        pausaMs = Math.min(pausaMs * 2, 30_000);
      }
    }
  };
  void ciclo().catch((error) => console.error("[telegram] el long polling se detuvo:", error instanceof Error ? error.message : "error"));
  return { detener: () => control.abort() };
}
