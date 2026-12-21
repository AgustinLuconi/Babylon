// Lo que Telegram necesita para entender una nota de voz. Lo implementa `agente/agente.voz.ts` y lo inyecta `container.ts`: telegram/
// no conoce a Groq ni a sus modelos (mismo criterio que `telegram.asistente.ts`).

import type { FormatoDeAudio } from "../agente/agente.transcriptor";

// Los topes se comprueban dos veces: con lo que declara Telegram (antes de bajar nada) y con los bytes reales.
export const MAX_SEGUNDOS_DE_VOZ = 60;
export const MAX_BYTES_DE_VOZ = 1_048_576;

// `mensaje` es siempre un texto amable para mostrarle a la persona (sin datos de nadie ni detalles técnicos).
export type ResultadoDeVoz = { ok: true; texto: string } | { ok: false; mensaje: string };

export interface VozDeTelegram {
  // ¿Se puede escuchar un audio de esta cuenta y esta duración? No consume nada: sirve para no bajar el archivo si ya se sabe que no.
  admitir(usuarioId: string, duracionSegundos: number, ahora?: Date): { ok: true } | { ok: false; mensaje: string };
  // Transcribe el audio (en memoria; nunca se guarda). Consume un lugar del tope diario de la cuenta. Nunca lanza: devuelve un mensaje.
  // `formato` solo lo usa la web (el navegador graba webm o mp4); Telegram siempre manda ogg.
  transcribir(usuarioId: string, audio: Uint8Array, duracionSegundos: number, ahora?: Date, formato?: FormatoDeAudio): Promise<ResultadoDeVoz>;
}
