import { esTransitorio, LlmNoDisponibleError, type HerramientaLlm, type LlmClient, type MensajeLlm, type MotivoLlm, type OpcionesChat, type RespuestaLlm } from "./agente.llm";

export interface OpcionesFallback {
  // Cuánto se deja descansar a un proveedor que falló, si no dijo cuánto esperar.
  enfriamientoMs?: number;
  // Tope a lo que pide un `Retry-After` (algunos piden horas por un cupo diario).
  maxEnfriamientoMs?: number;
  ahora?: () => number;
  // Tope por llamada cuando la pregunta trae `venceEn` (el que el SDK ya usa de por sí); mínimo que se le intenta dar a cada eslabón.
  maximoPorLlamadaMs?: number;
  minimoPorLlamadaMs?: number;
  // Para dejar registro de cada cambio de proveedor sin atar esto a un logger.
  alCambiar?: (proveedor: string, motivo: MotivoLlm, detalle: string) => void;
  // Un eslabón que ni se intenta (en espera o con la respuesta descartada en esta pregunta).
  alSaltear?: (proveedor: string, porque: string) => void;
}

export const MINIMO_POR_ESLABON_MS = 4_000;

// Cuánto se le da a la llamada de un eslabón: lo que queda de la pregunta repartido entre los que faltan, sin pasar de `maximoMs`
// ni bajar de `minimoMs` (pero nunca más de lo que realmente queda).
export function tiempoParaEslabon(o: { restanteMs: number; eslabonesQueQuedan: number; maximoMs: number; minimoMs: number }): number {
  const reparto = o.restanteMs / Math.max(1, o.eslabonesQueQuedan);
  const t = Math.min(o.maximoMs, Math.max(o.minimoMs, reparto));
  return Math.max(1, Math.floor(Math.min(t, o.restanteMs)));
}

// Prueba los clientes en orden. Ante un error transitorio (límite, error del servidor, tiempo agotado, red) enfría ese cliente
// y sigue con el próximo; un error del pedido o de credenciales se propaga (en otro proveedor fallaría igual o escondería una
// configuración rota), salvo un pedido rechazado (400), que se prueba con el siguiente sin enfriar; y una cancelación del que llama
// también se propaga.
export class FallbackLlmClient implements LlmClient {
  readonly nombre: string;
  private readonly enfriadoHasta = new Map<LlmClient, number>();
  private readonly enfriamientoMs: number;
  private readonly maxEnfriamientoMs: number;
  private readonly ahora: () => number;
  private readonly maximoPorLlamadaMs: number;
  private readonly minimoPorLlamadaMs: number;

  constructor(
    private readonly clientes: LlmClient[],
    private readonly opciones: OpcionesFallback = {},
  ) {
    if (clientes.length === 0) throw new Error("FallbackLlmClient necesita al menos un cliente");
    this.nombre = `cadena(${clientes.map((c) => c.nombre).join(",")})`;
    this.enfriamientoMs = opciones.enfriamientoMs ?? 60_000;
    this.maxEnfriamientoMs = opciones.maxEnfriamientoMs ?? 600_000;
    this.ahora = opciones.ahora ?? Date.now;
    this.maximoPorLlamadaMs = opciones.maximoPorLlamadaMs ?? 12_000;
    this.minimoPorLlamadaMs = opciones.minimoPorLlamadaMs ?? MINIMO_POR_ESLABON_MS;
  }

  // ¿Este eslabón se intentaría ahora? (no salteado, sin cupo lleno ni enfriado)
  private disponible(cliente: LlmClient, opciones?: OpcionesChat): boolean {
    if (opciones?.saltear?.has(cliente.nombre) || opciones?.cupoLleno?.(cliente.nombre)) return false;
    return (this.enfriadoHasta.get(cliente) ?? 0) <= this.ahora();
  }

  async chat(mensajes: MensajeLlm[], herramientas: HerramientaLlm[], opciones?: OpcionesChat): Promise<RespuestaLlm> {
    let ultimo: LlmNoDisponibleError | null = null;
    for (let i = 0; i < this.clientes.length; i++) {
      const cliente = this.clientes[i]!;
      // Un eslabón salteado (el verificador descartó lo que inventó en esta pregunta) no se enfría: en la próxima vale.
      if (opciones?.saltear?.has(cliente.nombre)) {
        this.opciones.alSaltear?.(cliente.nombre, "su respuesta ya se descartó en esta pregunta");
        continue;
      }
      if (opciones?.cupoLleno?.(cliente.nombre)) {
        this.opciones.alSaltear?.(cliente.nombre, "su cupo por minuto está lleno");
        continue;
      }
      const hasta = this.enfriadoHasta.get(cliente) ?? 0;
      if (hasta > this.ahora()) {
        this.opciones.alSaltear?.(cliente.nombre, `en espera ${Math.ceil((hasta - this.ahora()) / 1000)} s más`);
        continue;
      }
      let opcionesDeLlamada = opciones;
      if (opciones?.venceEn !== undefined) {
        const restanteMs = opciones.venceEn - this.ahora();
        const quedan = 1 + this.clientes.slice(i + 1).filter((c) => this.disponible(c, opciones)).length;
        const timeoutMs = tiempoParaEslabon({ restanteMs: Math.max(1, restanteMs), eslabonesQueQuedan: quedan, maximoMs: this.maximoPorLlamadaMs, minimoMs: this.minimoPorLlamadaMs });
        opcionesDeLlamada = { ...opciones, timeoutMs };
      }
      try {
        const respuesta = await cliente.chat(mensajes, herramientas, opcionesDeLlamada);
        this.enfriadoHasta.delete(cliente);
        return { ...respuesta, eslabon: respuesta.eslabon ?? cliente.nombre };
      } catch (error) {
        // Un pedido que un proveedor rechaza (400: p. ej. el modelo pidió una herramienta que no existe) puede salir bien con otro
        // modelo: se prueba el siguiente sin enfriar a este (la próxima pregunta es otra). Las credenciales rotas sí se propagan.
        if (error instanceof LlmNoDisponibleError && error.motivo === "pedido") {
          this.opciones.alCambiar?.(cliente.nombre, error.motivo, error.message);
          ultimo = error;
          continue;
        }
        if (!esTransitorio(error)) throw error;
        const espera = Math.min(error.esperarMs ?? this.enfriamientoMs, this.maxEnfriamientoMs);
        this.enfriadoHasta.set(cliente, this.ahora() + espera);
        this.opciones.alCambiar?.(cliente.nombre, error.motivo, error.message);
        ultimo = error;
      }
    }
    // Todos fallaron en esta vuelta (se informa el último motivo) o ya estaban todos descansando.
    throw new LlmNoDisponibleError(ultimo?.motivo ?? "limite", ultimo ? `ningún proveedor respondió (${ultimo.message})` : "todos los proveedores están en espera o salteados", {
      proveedor: this.nombre,
    });
  }
}
