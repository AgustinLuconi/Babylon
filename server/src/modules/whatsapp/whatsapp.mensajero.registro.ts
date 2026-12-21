import { randomUUID } from "node:crypto";
import type { Mensajero, PedidoDeEnvio, PedidoDeTexto, ResultadoDeEnvio } from "./whatsapp.mensajero";

// Sin credenciales de YCloud: no manda nada, solo deja constancia en el log (con el teléfono tapado) y responde que salió.
export class MensajeroDeRegistro implements Mensajero {
  readonly modo = "sin-conectar" as const;

  permiteEnviarA(): boolean {
    return true;
  }

  async enviarPlantilla(pedido: PedidoDeEnvio): Promise<ResultadoDeEnvio> {
    console.log(`[whatsapp] (sin conexión) se enviaría "${pedido.plantilla}" a ***${pedido.destino.slice(-4)}`);
    return { ok: true, mensajeId: `registro:${randomUUID()}` };
  }

  async enviarTexto(pedido: PedidoDeTexto): Promise<ResultadoDeEnvio> {
    console.log(`[whatsapp] (sin conexión) se enviaría un texto libre a ***${pedido.destino.slice(-4)}`);
    return { ok: true, mensajeId: `registro:${randomUUID()}` };
  }
}
