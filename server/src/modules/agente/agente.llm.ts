// Puerto del cliente de modelos de lenguaje. Tipos propios y neutrales: el agente, las herramientas y los prompts dependen de
// esto, nunca del SDK de un proveedor. Cambiar de proveedor es solo `container.ts` y `.env` (ver `agente.llm.elegir.ts`).

// Por qué no se pudo usar un proveedor. Los cuatro primeros son transitorios (otro proveedor o un rato después puede andar);
// `pedido` y `credenciales` son errores nuestros o de configuración: probar con otro proveedor los escondería.
export type MotivoLlm = "limite" | "servidor" | "tiempo" | "red" | "pedido" | "credenciales";

const TRANSITORIOS: ReadonlySet<MotivoLlm> = new Set(["limite", "servidor", "tiempo", "red"]);

export class LlmNoDisponibleError extends Error {
  readonly motivo: MotivoLlm;
  // Cuánto pidió esperar el proveedor (`Retry-After`), si lo dijo.
  readonly esperarMs?: number;
  readonly proveedor?: string;

  constructor(motivo: MotivoLlm, mensaje: string, extra: { esperarMs?: number; proveedor?: string } = {}) {
    super(mensaje);
    this.name = "LlmNoDisponibleError";
    this.motivo = motivo;
    this.esperarMs = extra.esperarMs;
    this.proveedor = extra.proveedor;
  }
}

export function esTransitorio(error: unknown): error is LlmNoDisponibleError {
  return error instanceof LlmNoDisponibleError && TRANSITORIOS.has(error.motivo);
}

// Una herramienta que el modelo puede pedir. `parametros` es un JSON Schema de un objeto.
export interface HerramientaLlm {
  nombre: string;
  descripcion: string;
  parametros: Record<string, unknown>;
}

// Lo que el modelo pidió ejecutar. `argumentos` es el JSON tal como llegó: lo valida quien ejecuta (el modelo puede mandar
// cualquier cosa).
export interface LlamadaHerramienta {
  id: string;
  nombre: string;
  argumentos: string;
}

export type MensajeLlm =
  | { rol: "sistema" | "usuario"; texto: string }
  | { rol: "asistente"; texto: string | null; llamadas?: LlamadaHerramienta[] }
  | { rol: "herramienta"; llamadaId: string; contenido: string };

export interface RespuestaLlm {
  texto: string | null;
  llamadas: LlamadaHerramienta[];
  // Qué modelo respondió de verdad (FreeLLMAPI elige uno de su cadena).
  modelo: string | null;
  // `largo`: se cortó por el tope de tokens.
  fin: "texto" | "herramientas" | "largo" | "otro";
}

export interface OpcionesChat {
  maxTokens?: number;
  // La cancelación del que llama (por ejemplo, el tope de tiempo de todo el pedido): no cuenta como falla del proveedor.
  signal?: AbortSignal;
}

export interface LlmClient {
  readonly nombre: string;
  chat(mensajes: MensajeLlm[], herramientas: HerramientaLlm[], opciones?: OpcionesChat): Promise<RespuestaLlm>;
}
