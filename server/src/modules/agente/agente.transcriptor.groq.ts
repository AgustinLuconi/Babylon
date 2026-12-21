import type { PedidoDeTranscripcion, ResultadoDeTranscripcion, Transcriptor } from "./agente.transcriptor";

const DIRECCION = "https://api.groq.com/openai/v1/audio/transcriptions";
const ESPERA_MS = 30_000;

interface Segmento {
  no_speech_prob?: number;
  avg_logprob?: number;
}
interface Cuerpo {
  text?: string;
  duration?: number;
  segments?: Segmento[];
  error?: { message?: string; type?: string; code?: string };
}

// Whisper de Groq (api.groq.com/openai/v1/audio/transcriptions, doc verificada el 2026-12-18): multipart con `file`, `model`,
// `language`, `temperature`, `prompt` y `response_format=verbose_json`. Solo `fetch` y `FormData` de Node. El archivo se manda con
// nombre .ogg (o .webm / .mp4 si es del navegador): Groq decide por la extensión y lista ogg, webm y mp4 (no oga, que es como Telegram
// nombra sus notas de voz).
const TIPOS_DE_AUDIO = { ogg: "audio/ogg", webm: "audio/webm", mp4: "audio/mp4" } as const;
export class TranscriptorGroq implements Transcriptor {
  constructor(
    private readonly clave: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly direccion = DIRECCION,
  ) {}

  async transcribir(p: PedidoDeTranscripcion): Promise<ResultadoDeTranscripcion> {
    const formulario = new FormData();
    const formato = p.formato ?? "ogg";
    formulario.append("file", new Blob([new Uint8Array(p.audio)], { type: TIPOS_DE_AUDIO[formato] }), `nota-de-voz.${formato}`);
    formulario.append("model", p.modelo);
    formulario.append("language", "es");
    formulario.append("temperature", "0");
    formulario.append("response_format", "verbose_json");
    if (p.prompt) formulario.append("prompt", p.prompt);

    let respuesta: Response;
    try {
      respuesta = await this.fetchFn(this.direccion, { method: "POST", headers: { Authorization: `Bearer ${this.clave}` }, body: formulario, signal: AbortSignal.timeout(ESPERA_MS) });
    } catch (error) {
      // Nunca la dirección ni la clave: solo el tipo de falla y el código de la causa (ETIMEDOUT…).
      const nombre = error instanceof Error ? error.name : "error";
      const causa = error instanceof Error ? (error.cause as { code?: unknown } | undefined)?.code : undefined;
      return { ok: false, tipo: "transitorio", motivo: `sin respuesta (${nombre}${typeof causa === "string" ? ` ${causa}` : ""})` };
    }
    const cuerpo = (await respuesta.json().catch(() => null)) as Cuerpo | null;
    if (!respuesta.ok) {
      // Se informan solo identificadores cortos del error de Groq y su mensaje recortado (habla del formato, no del contenido).
      const e = cuerpo?.error ?? {};
      const idCorto = (v?: string) => (v && /^[\w.-]{1,60}$/.test(v) ? v : "");
      const motivo = `HTTP ${respuesta.status} ${idCorto(e.type)} ${idCorto(e.code)} ${(e.message ?? "").replace(/\s+/g, " ").slice(0, 160)}`.replace(/\s+/g, " ").trim();
      const tipo = respuesta.status === 401 || respuesta.status === 403 ? "credenciales" : respuesta.status === 429 || respuesta.status >= 500 || respuesta.status === 408 ? "transitorio" : "formato";
      return { ok: false, tipo, motivo };
    }
    const cupos: Record<string, string> = {};
    for (const [nombre, valor] of respuesta.headers) if (nombre.startsWith("x-ratelimit")) cupos[nombre] = valor;
    return {
      ok: true,
      valor: {
        texto: String(cuerpo?.text ?? "").trim(),
        duracionSegundos: typeof cuerpo?.duration === "number" ? cuerpo.duration : undefined,
        noSpeechProb: (cuerpo?.segments ?? []).map((s) => s.no_speech_prob).filter((n): n is number => typeof n === "number"),
        avgLogprob: (cuerpo?.segments ?? []).map((s) => s.avg_logprob).filter((n): n is number => typeof n === "number"),
        cupos,
      },
    };
  }
}
