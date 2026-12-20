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
  // Datos opacos que el proveedor exige recibir de vuelta tal cual (p. ej. la firma de pensamiento de Gemini 3: sin ella
  // responde 400). Se guardan con el nombre del proveedor que los dio y solo se le devuelven a ese mismo proveedor.
  datosDelProveedor?: { proveedor: string; datos: Record<string, unknown> };
}

export type MensajeLlm =
  | { rol: "sistema" | "usuario"; texto: string }
  | { rol: "asistente"; texto: string | null; llamadas?: LlamadaHerramienta[] }
  // `publicos`: textos que la herramienta entrega a propósito aunque parezcan datos personales (el teléfono y el email del propio
  // instituto): la barrera de privacidad no los tapa. Nunca viajan al proveedor como un campo aparte, solo como parte del contenido.
  | { rol: "herramienta"; llamadaId: string; contenido: string; publicos?: string[] };

export interface RespuestaLlm {
  texto: string | null;
  llamadas: LlamadaHerramienta[];
  // Qué modelo respondió de verdad (el proveedor puede informar una versión más precisa que la pedida).
  modelo: string | null;
  // `largo`: se cortó por el tope de tokens.
  fin: "texto" | "herramientas" | "largo" | "otro";
  // Tokens del pedido y de la respuesta, si el proveedor los informa (para medir contra el cupo por minuto de Groq).
  uso?: { entrada: number; salida: number };
  // Qué eslabón de la cadena respondió (su `nombre`, p. ej. "groq/openai/gpt-oss-120b"): para descartar su respuesta y
  // pedirle la misma pregunta al siguiente (`OpcionesChat.saltear`).
  eslabon?: string;
}

export interface OpcionesChat {
  maxTokens?: number;
  // La cancelación del que llama (por ejemplo, el tope de tiempo de todo el pedido): no cuenta como falla del proveedor.
  signal?: AbortSignal;
  // 0 a 2. Baja (0,1) para que el modelo no invente: el agente solo transcribe lo que dicen las herramientas.
  temperatura?: number;
  // Eslabones (por `nombre`) que no deben responder esta vez: el verificador descartó lo que inventaron en esta pregunta.
  saltear?: ReadonlySet<string>;
  // ¿Al eslabón de este `nombre` ya no le entra otra llamada en este minuto (su cupo por minuto está lleno)? La cadena lo saltea sin
  // enfriarlo y sigue con el próximo.
  cupoLleno?: (eslabon: string) => boolean;
  // Epoch ms en que vence la pregunta entera: la cadena reparte lo que queda entre los eslabones que faltan (`tiempoParaEslabon`).
  venceEn?: number;
  // Tope de esta llamada en ms (lo pone la cadena): un corte por este tiempo es «no respondió a tiempo», no una cancelación del que llama.
  timeoutMs?: number;
}

export interface LlmClient {
  readonly nombre: string;
  chat(mensajes: MensajeLlm[], herramientas: HerramientaLlm[], opciones?: OpcionesChat): Promise<RespuestaLlm>;
}
