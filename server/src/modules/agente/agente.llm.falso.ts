import { LlmNoDisponibleError, type HerramientaLlm, type LlmClient, type MensajeLlm, type OpcionesChat, type RespuestaLlm } from "./agente.llm";

// Cliente de pruebas: responde un guion fijo, en orden, y guarda lo que recibió. Un error del guion se lanza en su turno.
// Con `porDefecto` (LLM_MODE=fake en desarrollo), agotado el guion responde siempre eso; sin él, avisa que se agotó.
export class FakeLlmClient implements LlmClient {
  readonly pedidos: { mensajes: MensajeLlm[]; herramientas: HerramientaLlm[]; opciones?: OpcionesChat }[] = [];
  private paso = 0;

  constructor(
    private readonly guion: (RespuestaLlm | Error)[],
    readonly nombre = "falso",
    private readonly porDefecto?: RespuestaLlm,
  ) {}

  async chat(mensajes: MensajeLlm[], herramientas: HerramientaLlm[], opciones?: OpcionesChat): Promise<RespuestaLlm> {
    // Como un proveedor real: si está salteado en esta pregunta, no responde (ni cuenta como pedido).
    if (opciones?.saltear?.has(this.nombre)) throw new LlmNoDisponibleError("limite", `${this.nombre}: salteado`, { proveedor: this.nombre });
    this.pedidos.push({ mensajes: structuredClone(mensajes), herramientas, opciones });
    const siguiente = this.guion[this.paso++] ?? this.porDefecto;
    if (siguiente === undefined) throw new Error(`FakeLlmClient "${this.nombre}": guion agotado`);
    if (siguiente instanceof Error) throw siguiente;
    return siguiente;
  }
}
