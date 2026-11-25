import type { ModoWhatsapp } from "./whatsapp.entity";
import type { Mensajero, PedidoDeEnvio, ResultadoDeEnvio } from "./whatsapp.mensajero";

// Para las pruebas: nunca sale a la red. Devuelve las respuestas en orden (la última se repite) o las calcula con una función.
export class MensajeroFalso implements Mensajero {
  readonly enviados: PedidoDeEnvio[] = [];
  private llamadas = 0;

  constructor(
    private readonly respuestas: ResultadoDeEnvio[] | ((p: PedidoDeEnvio) => ResultadoDeEnvio) = (p) => ({ ok: true, mensajeId: `falso:${p.destino}:${Date.now()}:${Math.random()}` }),
    readonly modo: ModoWhatsapp = "conectado",
    private readonly soloA: string[] | null = null,
  ) {}

  permiteEnviarA(destino: string): boolean {
    return this.soloA === null || this.soloA.includes(destino);
  }

  async enviarPlantilla(pedido: PedidoDeEnvio): Promise<ResultadoDeEnvio> {
    this.enviados.push(pedido);
    if (typeof this.respuestas === "function") return this.respuestas(pedido);
    return this.respuestas[Math.min(this.llamadas++, this.respuestas.length - 1)];
  }
}
