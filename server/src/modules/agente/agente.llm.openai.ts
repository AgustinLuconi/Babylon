import OpenAI, { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from "openai";
import type { ChatCompletionMessageParam, ChatCompletionTool } from "openai/resources/chat/completions";
import { LlmNoDisponibleError, type HerramientaLlm, type LlmClient, type MensajeLlm, type MotivoLlm, type OpcionesChat, type RespuestaLlm } from "./agente.llm";

export interface OpcionesOpenAICompatible {
  // Para los registros y los errores (p. ej. "groq", "freellmapi").
  nombre: string;
  baseURL: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  // Campos propios de un proveedor que van tal cual en cada pedido (p. ej. la política de datos de OpenRouter).
  cuerpoExtra?: Record<string, unknown>;
}

// Cualquier proveedor con la API de chat de OpenAI: FreeLLMAPI, Groq, Gemini, OpenRouter… Es el único archivo que conoce el SDK.
export class OpenAICompatibleLlmClient implements LlmClient {
  readonly nombre: string;
  private readonly sdk: OpenAI;
  private readonly model: string;
  private readonly cuerpoExtra: Record<string, unknown>;

  constructor(o: OpcionesOpenAICompatible) {
    this.nombre = o.nombre;
    this.model = o.model;
    this.cuerpoExtra = o.cuerpoExtra ?? {};
    // Sin reintentos del SDK: si un proveedor falla, decide `FallbackLlmClient` (otro proveedor, no el mismo otra vez).
    this.sdk = new OpenAI({ baseURL: o.baseURL, apiKey: o.apiKey, timeout: o.timeoutMs, maxRetries: 0 });
  }

  async chat(mensajes: MensajeLlm[], herramientas: HerramientaLlm[], opciones: OpcionesChat = {}): Promise<RespuestaLlm> {
    let r: OpenAI.Chat.Completions.ChatCompletion;
    try {
      r = await this.sdk.chat.completions.create(
        {
          ...this.cuerpoExtra,
          model: this.model,
          messages: mensajes.map(aMensajeOpenAI),
          ...(herramientas.length > 0 ? { tools: herramientas.map(aHerramientaOpenAI) } : {}),
          // `max_tokens` y no `max_completion_tokens`: es el que aceptan todos los compatibles.
          ...(opciones.maxTokens !== undefined ? { max_tokens: opciones.maxTokens } : {}),
        },
        { signal: opciones.signal },
      );
    } catch (error) {
      throw this.traducir(error, opciones.signal);
    }
    const eleccion = r.choices[0];
    if (!eleccion) throw new LlmNoDisponibleError("servidor", `${this.nombre}: respuesta sin contenido`, { proveedor: this.nombre });
    const llamadas = (eleccion.message.tool_calls ?? []).flatMap((t) =>
      t.type === "function" ? [{ id: t.id, nombre: t.function.name, argumentos: t.function.arguments }] : [],
    );
    return {
      texto: eleccion.message.content ?? null,
      llamadas,
      modelo: r.model ?? null,
      fin: eleccion.finish_reason === "stop" ? "texto" : eleccion.finish_reason === "tool_calls" ? "herramientas" : eleccion.finish_reason === "length" ? "largo" : "otro",
    };
  }

  // A `LlmNoDisponibleError`, con un mensaje propio: el del proveedor puede repetir la clave o datos del pedido.
  private traducir(error: unknown, signal?: AbortSignal): unknown {
    // La cancelación del que llama no es culpa del proveedor: se devuelve tal cual.
    if (error instanceof APIUserAbortError || signal?.aborted) return error;
    const nuevo = (motivo: MotivoLlm, detalle: string, esperarMs?: number) =>
      new LlmNoDisponibleError(motivo, `${this.nombre}: ${detalle}`, { proveedor: this.nombre, esperarMs });
    if (error instanceof APIConnectionTimeoutError) return nuevo("tiempo", "no respondió a tiempo");
    if (error instanceof APIConnectionError) return nuevo("red", "no se pudo conectar");
    if (error instanceof APIError && typeof error.status === "number") {
      const s = error.status;
      if (s === 429) return nuevo("limite", "límite de pedidos (429)", segundosDeEspera(error.headers));
      if (s >= 500) return nuevo("servidor", `error del proveedor (${s})`);
      if (s === 401 || s === 403) return nuevo("credenciales", `clave rechazada (${s})`);
      return nuevo("pedido", `pedido rechazado (${s})`);
    }
    return nuevo("red", error instanceof Error ? error.name : "error desconocido");
  }
}

function segundosDeEspera(cabeceras: Headers | undefined): number | undefined {
  const v = cabeceras?.get("retry-after");
  if (!v) return undefined;
  const s = Number(v);
  return Number.isFinite(s) && s >= 0 ? Math.round(s * 1000) : undefined;
}

function aHerramientaOpenAI(h: HerramientaLlm): ChatCompletionTool {
  return { type: "function", function: { name: h.nombre, description: h.descripcion, parameters: h.parametros } };
}

function aMensajeOpenAI(m: MensajeLlm): ChatCompletionMessageParam {
  switch (m.rol) {
    case "sistema":
      return { role: "system", content: m.texto };
    case "usuario":
      return { role: "user", content: m.texto };
    case "herramienta":
      return { role: "tool", tool_call_id: m.llamadaId, content: m.contenido };
    case "asistente":
      return {
        role: "assistant",
        content: m.texto,
        ...(m.llamadas && m.llamadas.length > 0
          ? { tool_calls: m.llamadas.map((l) => ({ id: l.id, type: "function" as const, function: { name: l.nombre, arguments: l.argumentos } })) }
          : {}),
      };
  }
}
