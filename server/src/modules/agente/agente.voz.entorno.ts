import { z } from "zod";

// Lo que se lee del entorno para las notas de voz. La clave es la misma GROQ_API_KEY del asistente; sin ella el bot responde que todavía
// no puede escuchar audios. Los topes tienen valores por defecto (decididos con el instituto) y se pueden ajustar.
export interface EntornoDeVoz {
  claveGroq?: string;
  modelo: string;
  modeloDeRespaldo: string;
  maxSegundos: number;
  audiosPorCuentaPorDia: number;
  audiosPorDia: number;
  segundosPorHora: number;
  // Si el avg_logprob más bajo de los segmentos de Whisper es menor que esto, la transcripción se descarta como silencio inventado.
  logprobMinimo: number;
}

const opcional = z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined), z.string().optional());
const entero = (min: number, max: number) => opcional.refine((v) => v === undefined || (/^\d+$/.test(v) && Number(v) >= min && Number(v) <= max), `tiene que ser un entero entre ${min} y ${max}`);

const esquema = z.object({
  GROQ_API_KEY: opcional,
  VOZ_MODELO: opcional.refine((v) => v === undefined || /^[\w./-]{1,80}$/.test(v), "no tiene la forma de un nombre de modelo"),
  VOZ_MODELO_RESPALDO: opcional.refine((v) => v === undefined || /^[\w./-]{1,80}$/.test(v), "no tiene la forma de un nombre de modelo"),
  VOZ_MAX_SEGUNDOS: entero(10, 300),
  VOZ_AUDIOS_POR_CUENTA_POR_DIA: entero(1, 200),
  VOZ_AUDIOS_POR_DIA: entero(1, 100),
  VOZ_SEGUNDOS_POR_HORA: entero(10, 1800),
  VOZ_LOGPROB_MINIMO: opcional.refine((v) => v === undefined || (/^-?\d+([.,]\d+)?$/.test(v) && Number(v.replace(",", ".")) >= -3 && Number(v.replace(",", ".")) <= 0), "tiene que ser un número decimal entre -3 y 0"),
});

// Falla con el nombre de la variable y nunca con su valor (la clave es un secreto).
export function leerEntornoDeVoz(env: NodeJS.ProcessEnv = process.env): EntornoDeVoz {
  const r = esquema.safeParse(env);
  if (!r.success) throw new Error(`Configuración de voz inválida. ${r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  const e = r.data;
  return {
    claveGroq: e.GROQ_API_KEY,
    modelo: e.VOZ_MODELO ?? "whisper-large-v3-turbo",
    modeloDeRespaldo: e.VOZ_MODELO_RESPALDO ?? "whisper-large-v3",
    maxSegundos: Number(e.VOZ_MAX_SEGUNDOS ?? 60),
    audiosPorCuentaPorDia: Number(e.VOZ_AUDIOS_POR_CUENTA_POR_DIA ?? 10),
    // Groq (plan gratis): 100 pedidos/día y 1.800 s de audio/hora. Se deja margen.
    audiosPorDia: Number(e.VOZ_AUDIOS_POR_DIA ?? 80),
    segundosPorHora: Number(e.VOZ_SEGUNDOS_POR_HORA ?? 1440),
    // Groq da no_speech_prob 0 siempre: lo que separa una alucinación de voz real es avg_logprob (ver agente.voz.ts).
    logprobMinimo: Number((e.VOZ_LOGPROB_MINIMO ?? "-0.5").replace(",", ".")),
  };
}
