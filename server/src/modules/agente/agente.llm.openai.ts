import OpenAI, { APIConnectionError, APIConnectionTimeoutError, APIError, APIUserAbortError } from "openai";
import type { ChatCompletionMessageParam, ChatCompletionMessageToolCall, ChatCompletionTool } from "openai/resources/chat/completions";
import { LlmNoDisponibleError, type HerramientaLlm, type LlamadaHerramienta, type LlmClient, type MensajeLlm, type MotivoLlm, type OpcionesChat, type RespuestaLlm } from "./agente.llm";

export interface OpcionesOpenAICompatible {
  // Para los registros y los errores (p. ej. "groq/openai/gpt-oss-120b"). También identifica de quién son los
  // `datosDelProveedor` de una llamada: dos modelos del mismo proveedor llevan nombres distintos.
  nombre: string;
  baseURL: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  // Campos propios de un proveedor que van tal cual en cada pedido (p. ej. la política de datos de OpenRouter).
  cuerpoExtra?: Record<string, unknown>;
  // Lo que lleva una llamada a herramienta del historial que no generó este proveedor (otro de la cadena la pidió). Gemini 3
  // exige una firma en cada llamada del turno y documenta el relleno "skip_thought_signature_validator" para estos casos.
  extraEnLlamadasAjenas?: Record<string, unknown>;
  // Piso del tope de tokens de la respuesta: un modelo que razona antes de contestar (muse-ember por OpenRouter) gasta el
  // tope en el razonamiento y se corta sin responder. Si el que llama pide menos, se sube a esto; si pide más, se respeta.
  maxTokensMinimo?: number;
  // No mandar `temperature`: en Gemini 3.x está en desuso ("la API lo ignora y dará error en próximas generaciones").
  sinTemperatura?: boolean;
}

// Cualquier proveedor con la API de chat de OpenAI: Groq, Gemini, OpenRouter, Z.ai… Es el único archivo que conoce el SDK.
export class OpenAICompatibleLlmClient implements LlmClient {
  readonly nombre: string;
  private readonly sdk: OpenAI;
  private readonly model: string;
  private readonly cuerpoExtra: Record<string, unknown>;
  private readonly extraEnLlamadasAjenas: Record<string, unknown> | undefined;
  private readonly maxTokensMinimo: number;
  private readonly sinTemperatura: boolean;

  constructor(o: OpcionesOpenAICompatible) {
    this.nombre = o.nombre;
    this.model = o.model;
    this.cuerpoExtra = o.cuerpoExtra ?? {};
    this.extraEnLlamadasAjenas = o.extraEnLlamadasAjenas;
    this.maxTokensMinimo = o.maxTokensMinimo ?? 0;
    this.sinTemperatura = o.sinTemperatura ?? false;
    // Sin reintentos del SDK: si un proveedor falla, decide `FallbackLlmClient` (otro proveedor, no el mismo otra vez).
    this.sdk = new OpenAI({ baseURL: o.baseURL, apiKey: o.apiKey, timeout: o.timeoutMs, maxRetries: 0 });
  }

  async chat(mensajes: MensajeLlm[], herramientas: HerramientaLlm[], opciones: OpcionesChat = {}): Promise<RespuestaLlm> {
    if (opciones.saltear?.has(this.nombre)) throw new LlmNoDisponibleError("limite", `${this.nombre}: salteado en esta pregunta`, { proveedor: this.nombre });
    let r: OpenAI.Chat.Completions.ChatCompletion;
    try {
      r = await this.sdk.chat.completions.create(
        {
          ...this.cuerpoExtra,
          model: this.model,
          messages: mensajes.map((m) => this.aMensajeOpenAI(m)),
          ...(herramientas.length > 0 ? { tools: herramientas.map(aHerramientaOpenAI) } : {}),
          ...(opciones.temperatura !== undefined && !this.sinTemperatura ? { temperature: opciones.temperatura } : {}),
          // `max_tokens` y no `max_completion_tokens`: es el que aceptan todos los compatibles.
          ...(opciones.maxTokens !== undefined ? { max_tokens: Math.max(opciones.maxTokens, this.maxTokensMinimo) } : {}),
        },
        { signal: opciones.signal, ...(opciones.timeoutMs !== undefined ? { timeout: opciones.timeoutMs } : {}) },
      );
    } catch (error) {
      throw this.traducir(error, opciones.signal);
    }
    const eleccion = r.choices[0];
    if (!eleccion) throw new LlmNoDisponibleError("servidor", `${this.nombre}: respuesta sin contenido`, { proveedor: this.nombre });
    const llamadas = (eleccion.message.tool_calls ?? []).flatMap((t): LlamadaHerramienta[] => {
      if (t.type !== "function") return [];
      // `extra_content` no está en los tipos del SDK: lo agrega Gemini (firma de pensamiento) y hay que devolverlo.
      const extra = (t as { extra_content?: unknown }).extra_content;
      return [
        {
          id: t.id,
          nombre: t.function.name,
          argumentos: t.function.arguments,
          ...(esObjeto(extra) ? { datosDelProveedor: { proveedor: this.nombre, datos: extra } } : {}),
        },
      ];
    });
    return {
      texto: eleccion.message.content ?? null,
      llamadas,
      modelo: r.model ?? null,
      fin: eleccion.finish_reason === "stop" ? "texto" : eleccion.finish_reason === "tool_calls" ? "herramientas" : eleccion.finish_reason === "length" ? "largo" : "otro",
      ...(r.usage ? { uso: { entrada: r.usage.prompt_tokens, salida: r.usage.completion_tokens } } : {}),
      eslabon: this.nombre,
    };
  }

  private aMensajeOpenAI(m: MensajeLlm): ChatCompletionMessageParam {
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
          ...(m.llamadas && m.llamadas.length > 0 ? { tool_calls: m.llamadas.map((l) => this.aLlamadaOpenAI(l)) } : {}),
        };
    }
  }

  private aLlamadaOpenAI(l: LlamadaHerramienta): ChatCompletionMessageToolCall {
    const extra = l.datosDelProveedor?.proveedor === this.nombre ? l.datosDelProveedor.datos : this.extraEnLlamadasAjenas;
    const llamada: ChatCompletionMessageToolCall = { id: l.id, type: "function", function: { name: l.nombre, arguments: l.argumentos } };
    return extra ? ({ ...llamada, extra_content: extra } as ChatCompletionMessageToolCall) : llamada;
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
      if (s === 429) {
        const tipo = tipoDeLimite(error.message);
        return nuevo("limite", `límite de pedidos (429${tipo ? `, ${tipo}` : ""})`, segundosDeEspera(error.headers));
      }
      if (s >= 500) return nuevo("servidor", `error del proveedor (${s})`);
      if (s === 401 || s === 403) return nuevo("credenciales", `clave rechazada (${s})`);
      // El código y el tipo de error del proveedor son identificadores cortos (tool_use_failed, context_length_exceeded…): dicen por
      // qué se rechazó el pedido sin repetir su contenido, que puede traer datos o la clave.
      const ident = [error.code, error.type].filter((x): x is string => typeof x === "string" && /^[\w.-]{1,60}$/.test(x)).join("/");
      return nuevo("pedido", `pedido rechazado (${s}${ident ? ` ${ident}` : ""})`);
    }
    return nuevo("red", error instanceof Error ? error.name : "error desconocido");
  }
}

// Qué límite alcanzó el pedido, si el mensaje del proveedor lo dice (Groq: «…on tokens per minute (TPM): Limit 8000…», «…tokens per day (TPD)…»,
// «…requests per day (RPD)…»). Sirve para saber en el registro si conviene esperar un minuto o un día. Solo devuelve una de estas frases
// fijas, nunca parte del mensaje del proveedor (que repite la organización y los números de la cuenta).
const LIMITES: [RegExp, string][] = [
  [/\bTPM\b|tokens per minute/i, "tokens por minuto"],
  [/\bRPM\b|requests per minute/i, "pedidos por minuto"],
  [/\bTPD\b|tokens per day/i, "tokens por día"],
  [/\bRPD\b|requests per day/i, "pedidos por día"],
  [/\bTPH\b|tokens per hour/i, "tokens por hora"],
  [/\bRPH\b|requests per hour/i, "pedidos por hora"],
  [/\bASH\b|audio seconds per hour/i, "audio por hora"],
  [/\bASD\b|audio seconds per day/i, "audio por día"],
];
export function tipoDeLimite(mensaje: string | undefined): string | null {
  if (!mensaje) return null;
  for (const [patron, texto] of LIMITES) if (patron.test(mensaje)) return texto;
  return null;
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

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
