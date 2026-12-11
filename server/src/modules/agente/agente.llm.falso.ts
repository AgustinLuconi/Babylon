import type { HerramientaLlm, LlmClient, MensajeLlm, OpcionesChat, RespuestaLlm } from "./agente.llm";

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
    this.pedidos.push({ mensajes: structuredClone(mensajes), herramientas, opciones });
    const siguiente = this.guion[this.paso++] ?? this.porDefecto;
    if (siguiente === undefined) throw new Error(`FakeLlmClient "${this.nombre}": guion agotado`);
    if (siguiente instanceof Error) throw siguiente;
    return siguiente;
  }
}
