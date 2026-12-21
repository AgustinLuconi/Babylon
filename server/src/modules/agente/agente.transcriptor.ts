// Puerto de transcripción de audio. Solo `agente.transcriptor.groq.ts` conoce la dirección y el formato de Groq.

export interface Transcripcion {
  texto: string;
  // Lo que informa el proveedor (Whisper `verbose_json`): duración y, por segmento, la probabilidad de que no haya voz.
  duracionSegundos?: number;
  noSpeechProb: number[];
  // Y, por segmento, el promedio del logaritmo de probabilidad de lo que entendió (más cerca de 0 = más seguro; menos de -1 suele ser dudoso).
  avgLogprob: number[];
  // Encabezados x-ratelimit-* de la respuesta (cupos del plan), para el registro de la primera.
  cupos: Record<string, string>;
}

// `formato`: el proveedor rechazó el pedido (400/413: p. ej. no acepta el códec); reintentar con otro modelo no sirve.
// `transitorio`: red, tiempo, límites (429) o caída (5xx): se puede probar con el modelo de respaldo.
// `credenciales`: clave rechazada (401/403).
export type ResultadoDeTranscripcion = { ok: true; valor: Transcripcion } | { ok: false; tipo: "formato" | "transitorio" | "credenciales"; motivo: string };

// Formato del archivo de audio: Telegram manda ogg/opus; el navegador graba webm (Chrome, Firefox) o mp4 (Safari).
export type FormatoDeAudio = "ogg" | "webm" | "mp4";

export interface PedidoDeTranscripcion {
  audio: Uint8Array;
  // Por defecto "ogg" (las notas de voz de Telegram).
  formato?: FormatoDeAudio;
  modelo: string;
  // Solo vocabulario fijo del instituto: nunca nombres de personas.
  prompt: string;
}

export interface Transcriptor {
  transcribir(p: PedidoDeTranscripcion): Promise<ResultadoDeTranscripcion>;
}

// Para las pruebas: responde lo que se le programa, por modelo, y guarda los pedidos (sin el audio).
export class TranscriptorFalso implements Transcriptor {
  readonly pedidos: { modelo: string; bytes: number; prompt: string }[] = [];
  readonly formatos: FormatoDeAudio[] = [];
  respuestas: Record<string, ResultadoDeTranscripcion> = {};
  porDefecto: ResultadoDeTranscripcion = { ok: true, valor: { texto: "hola", noSpeechProb: [0.01], avgLogprob: [-0.2], cupos: {} } };

  async transcribir(p: PedidoDeTranscripcion): Promise<ResultadoDeTranscripcion> {
    this.pedidos.push({ modelo: p.modelo, bytes: p.audio.length, prompt: p.prompt });
    this.formatos.push(p.formato ?? "ogg");
    return this.respuestas[p.modelo] ?? this.porDefecto;
  }
}
