import { hoyISOEnArgentina } from "../../core/fechas";
import { distanciaDeEdicion } from "./agente.formato";
import type { ResultadoDeVoz, VozDeTelegram } from "../telegram/telegram.voz";
import type { EntornoDeVoz } from "./agente.voz.entorno";
import type { FormatoDeAudio, ResultadoDeTranscripcion, Transcriptor } from "./agente.transcriptor";

// Groq cobra (y cuenta contra el cupo) al menos 10 s por pedido.
export const SEGUNDOS_MINIMOS_FACTURADOS = 10;
// Por encima de esto en todos los segmentos Whisper está casi seguro de que no hubo voz (y suele inventar frases).
const SIN_VOZ = 0.6;
const HORA_MS = 3_600_000;
// Menos letras que estas (sin contar puntuación, números ni espacios) y el audio se toma como silencio o ruido.
export const MIN_LETRAS = 3;
export const contarLetras = (texto: string): number => (texto.match(/\p{L}/gu) ?? []).length;
// Respuestas cortas que sí valen (contestan «¿Te referís a X?»).
const RESPUESTAS_CORTAS = new Set(["si", "no", "ok"]);
// Con Groq, no_speech_prob da 0,000 en todos los audios (silencio y voz) y el tamaño de los paquetes de Opus de Telegram tampoco
// distingue (tasa casi constante), así que lo que separa una alucinación de voz real es avg_logprob. Datos reales (2026-12-18):
//   voz hablando normal ............ -0,111 a -0,335
//   voz bajita en inglés («Unit 3 test») ... -0,476 y -0,492
//   alucinaciones ................... -0,505, -0,516, -0,559 («Gracias.» con poco ruido), -0,590, -0,614, -0,668, -0,699, -1,632
// El margen es chico (-0,492 real contra -0,505 alucinación): el umbral por defecto (VOZ_LOGPROB_MINIMO) es -0,5 y las frases de la lista
// (esFraseDeSilencio, ahora también «Gracias.») atrapan las que quedan cerca; el eco del prompt (-0,242) lo cubre esEcoDelVocabulario.
export const LOGPROB_MINIMO_POR_DEFECTO = -0.5;
const palabrasDe = (texto: string): string[] => texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
// Un texto que copia el prompt de vocabulario (7 palabras seguidas en el mismo orden, o 6 o más palabras todas del vocabulario) es el
// prompt repetido, no algo que alguien dijo. Una pregunta real puede tener «mock exam» o «Teens» sueltas: no se juzga por el porcentaje.
export const PALABRAS_SEGUIDAS_DEL_VOCABULARIO = 7;
export const PALABRAS_SOLO_DE_VOCABULARIO = 6;
// Palabras de curso y de clases que Whisper repite cuando no hay voz («Kids, Tens, Adults, Cambridge, U.S.»).
const VOCABULARIO_SUELTO = new Set(["kids", "kid", "teens", "teen", "tens", "tins", "teams", "adults", "adult", "cambridge", "unit", "test", "mock", "exam", "speaking", "writing", "listening", "reading", "homework", "u", "s", "us"]);
export const esEcoDelVocabulario = (texto: string, vocabulario: string = PROMPT_DE_VOCABULARIO): boolean => {
  const palabras = palabrasDe(texto);
  const base = palabrasDe(vocabulario);
  if (palabras.length >= PALABRAS_SOLO_DE_VOCABULARIO && palabras.every((p) => base.includes(p))) return true;
  if (palabras.length >= 4 && palabras.every((p) => VOCABULARIO_SUELTO.has(p))) return true;
  const n = PALABRAS_SEGUIDAS_DEL_VOCABULARIO;
  for (let i = 0; i + n <= palabras.length; i++) {
    const trozo = palabras.slice(i, i + n).join(" ");
    for (let j = 0; j + n <= base.length; j++) if (base.slice(j, j + n).join(" ") === trozo) return true;
  }
  return false;
};
// Si la transcripción dice exactamente la misma frase dos veces seguidas («cuánto debe Tomás cuánto debe Tomás»), queda una.
export function quitarFraseRepetida(texto: string): string {
  const palabras = texto.trim().split(/\s+/).filter(Boolean);
  if (palabras.length < 4 || palabras.length % 2 !== 0) return texto.trim();
  const mitad = palabras.length / 2;
  const clave = (p: string) => palabrasDe(p).join("");
  for (let i = 0; i < mitad; i++) if (clave(palabras[i]) !== clave(palabras[i + mitad])) return texto.trim();
  return palabras.slice(0, mitad).join(" ");
}
// Menos de este tiempo no alcanza para decir una pregunta: Whisper inventa («Gracias por ver el video», «Música»).
export const SEGUNDOS_MINIMOS_DE_VOZ = 1;
// Frases que Whisper inventa con silencio (aprendidas de videos subtitulados). El texto entero, sin puntuación ni tildes ni mayúsculas.
const FRASES_DE_SILENCIO = new Set([
  "gracias por ver el video", "gracias por ver este video", "gracias por ver el video de hoy", "gracias por ver", "gracias por vernos", "gracias por su atencion",
  "musica", "musica de fondo", "aplausos", "risas", "suscribete", "suscribete al canal", "no olvides suscribirte", "no te olvides de suscribirte",
  "hasta la proxima", "hasta el proximo video", "amara org",
  "gracias", "muchas gracias", "gracias a ti", "gracias a vos",
  "thank you", "thanks", "thank you very much", "thanks for watching", "thank you for watching", "bye", "bye bye", "you", "see you", "see you next time",
]);
// Con language=es, tres palabras o menos solo en inglés son una alucinación («Thank you.»). Solo palabras que no existen en español.
const INGLES_SUELTO = new Set(["thank", "thanks", "you", "your", "for", "watching", "watch", "bye", "goodbye", "hello", "hi", "please", "sorry", "yes", "the", "and", "this", "video", "music", "welcome", "see", "next", "time", "subscribe", "like", "very", "much"]);
export const esSoloIngles = (texto: string): boolean => {
  const p = palabrasDe(texto);
  return p.length > 0 && p.length <= 3 && p.every((x) => INGLES_SUELTO.has(x));
};
// «Tins», «Tens», «Teams» → «Teens»: solo los niveles de curso, nunca nombres de personas ni otras palabras (distancia 1, o la lista de
// confusiones vistas).
// Palabras reales del español que están a una letra de un nivel («adultos» vs «Adults»).
const PALABRAS_EN_ESPANOL = new Set(["adulto", "adultos", "adulta", "adultas"]);
const NIVELES = ["Kids", "Teens", "Adults"];
const CONFUNDIDAS: Record<string, string> = { tins: "Teens", teams: "Teens", tiens: "Teens", kits: "Kids", adolts: "Adults" };
// Niveles dichos en voz alta («Teens a dos», «nivel b uno») → «Teens A2», «nivel B1». Solo detrás de Kids/Teens/Adults/nivel: «a dos clases» no cambia.
const NIVEL_HABLADO = /(?<![\p{L}\p{N}])(Kids|Teens|Adults|nivel)(\s+)([abc])\s+(uno|dos)(?![\p{L}\p{N}])/giu;
// «Unit tres test» → «Unit 3 test»: el número dicho en palabras (hasta diez) solo justo después de «unit».
const NUMEROS_HABLADOS: Record<string, number> = { uno: 1, un: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
const UNIT_HABLADO = /(?<![\p{L}\p{N}])(unit)(\s+)(uno|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)(?![\p{L}\p{N}])/giu;
export function corregirNumerosDeUnit(texto: string): string {
  return texto.replace(UNIT_HABLADO, (_t, unit: string, espacio: string, numero: string) => `${unit}${espacio}${NUMEROS_HABLADOS[numero.toLowerCase()]}`);
}
export function corregirNiveles(texto: string): string {
  const conPalabras = corregirNumerosDeUnit(corregirPalabrasDeNivel(texto));
  return conPalabras.replace(NIVEL_HABLADO, (_t, antes: string, espacio: string, letra: string, numero: string) => `${antes}${espacio}${letra.toUpperCase()}${numero.toLowerCase() === "uno" ? 1 : 2}`);
}
function corregirPalabrasDeNivel(texto: string): string {
  return texto.replace(/\p{L}+/gu, (palabra) => {
    const n = palabra.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (n.length < 4 || PALABRAS_EN_ESPANOL.has(n)) return palabra;
    if (CONFUNDIDAS[n]) return CONFUNDIDAS[n]!;
    const nivel = NIVELES.find((x) => distanciaDeEdicion(n, x.toLowerCase()) <= 1);
    return nivel ?? palabra;
  });
}
const PREFIJOS_DE_SILENCIO = ["subtitulos por", "subtitulos realizados por", "subtitulado por", "subtitulos de", "traducido por"];
export const esFraseDeSilencio = (texto: string): boolean => {
  const n = palabrasDe(texto).join(" ");
  return FRASES_DE_SILENCIO.has(n) || PREFIJOS_DE_SILENCIO.some((p) => n === p || n.startsWith(`${p} `));
};
export const esAudioSinHabla = (texto: string): boolean => contarLetras(texto) < MIN_LETRAS && !RESPUESTAS_CORTAS.has(texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z]/g, ""));

// Una frase natural y corta (no una lista de palabras: Whisper repetía las listas cuando oía silencio). Sin nombres de alumnos ni de familias.
// Whisper usa el prompt para el estilo y la ortografía de palabras raras, en el mismo idioma: la frase muestra cómo se escriben los términos ingleses.
export const PROMPT_DE_VOCABULARIO = "Consulta al instituto de inglés sobre los cursos Kids, Teens y Adults, el Unit test, el mock exam, las notas y las cuotas.";

// Del tipo de contenido que manda el navegador al formato que entiende el transcriptor. Ignora `;codecs=…` y las mayúsculas.
export function formatoDeAudio(contentType: string | undefined): FormatoDeAudio | null {
  const tipo = (contentType ?? "").split(";")[0].trim().toLowerCase();
  if (tipo === "audio/webm") return "webm";
  if (tipo === "audio/ogg") return "ogg";
  if (tipo === "audio/mp4" || tipo === "audio/x-m4a" || tipo === "audio/m4a") return "mp4";
  return null;
}

export const TEXTOS_DE_VOZ = {
  sinTranscriptor: "Todavía no puedo escuchar audios. Escribime el mensaje, por favor.",
  muyLargo: (max: number) => `Los audios pueden durar hasta ${max === 60 ? "1 minuto" : `${max} segundos`}. Mandame uno más corto o escribime el mensaje.`,
  topeDeCuenta: (n: number) => `Hoy ya usaste tus ${n} audios. Escribime el mensaje y te contesto igual.`,
  topeGlobal: "Hoy ya usamos muchos audios, escribime el mensaje.",
  formato: "No pude procesar ese audio. Escribime el mensaje, por favor.",
  caida: "No pude entender el audio ahora, escribímelo.",
  dudoso: "No te escuché bien, ¿lo repetís o me lo escribís?",
};

// Notas de voz de Telegram y dictado de la web (los mismos topes para los dos canales): topes, respaldo entre modelos y qué decirle a la persona. Los contadores están en memoria (alcanza con un
// solo servidor; al reiniciar el servidor vuelven a cero). El audio nunca se guarda y nada de lo que se loguea lleva el audio, el
// texto ni la clave.
export class VozParaTelegram implements VozDeTelegram {
  private readonly porCuenta = new Map<string, { dia: string; cantidad: number }>();
  private dia = "";
  private audiosDelDia = 0;
  private readonly segundosRecientes: { en: number; segundos: number }[] = [];
  private primeraRespuestaRegistrada = false;

  constructor(
    private readonly transcriptor: Transcriptor | null,
    private readonly entorno: Pick<EntornoDeVoz, "modelo" | "modeloDeRespaldo" | "maxSegundos" | "audiosPorCuentaPorDia" | "audiosPorDia" | "segundosPorHora"> & Partial<Pick<EntornoDeVoz, "logprobMinimo">>,
    private readonly registrar: (linea: string) => void = (l) => console.log(l),
  ) {}

  private diaDe(ahora: Date): string {
    return hoyISOEnArgentina(ahora);
  }

  private usadosPorLaCuenta(usuarioId: string, dia: string): number {
    const c = this.porCuenta.get(usuarioId);
    return c && c.dia === dia ? c.cantidad : 0;
  }

  private audiosDeHoy(dia: string): number {
    return this.dia === dia ? this.audiosDelDia : 0;
  }

  private segundosDeLaUltimaHora(ahora: Date): number {
    const desde = ahora.getTime() - HORA_MS;
    while (this.segundosRecientes.length > 0 && this.segundosRecientes[0].en <= desde) this.segundosRecientes.shift();
    return this.segundosRecientes.reduce((suma, x) => suma + x.segundos, 0);
  }

  admitir(usuarioId: string, duracionSegundos: number, ahora: Date = new Date()): { ok: true } | { ok: false; mensaje: string } {
    if (!this.transcriptor) return { ok: false, mensaje: TEXTOS_DE_VOZ.sinTranscriptor };
    // Antes de bajar nada y sin gastar cupo: un audio de menos de 1 s es un toque sin querer.
    if (duracionSegundos < SEGUNDOS_MINIMOS_DE_VOZ) return { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso };
    if (duracionSegundos > this.entorno.maxSegundos) return { ok: false, mensaje: TEXTOS_DE_VOZ.muyLargo(this.entorno.maxSegundos) };
    const dia = this.diaDe(ahora);
    if (this.usadosPorLaCuenta(usuarioId, dia) >= this.entorno.audiosPorCuentaPorDia) return { ok: false, mensaje: TEXTOS_DE_VOZ.topeDeCuenta(this.entorno.audiosPorCuentaPorDia) };
    const costo = Math.max(duracionSegundos, SEGUNDOS_MINIMOS_FACTURADOS);
    if (this.audiosDeHoy(dia) >= this.entorno.audiosPorDia || this.segundosDeLaUltimaHora(ahora) + costo > this.entorno.segundosPorHora) return { ok: false, mensaje: TEXTOS_DE_VOZ.topeGlobal };
    return { ok: true };
  }

  // Por qué no se toma la transcripción (null si vale). Solo un motivo corto: nunca el texto.
  private motivoDeRechazo(texto: string, noSpeechProb: number[], logprobMinimo: number | null, umbral: number): string | null {
    if (esAudioSinHabla(texto)) return "sin letras";
    if (esFraseDeSilencio(texto)) return "frase de silencio";
    if (esSoloIngles(texto)) return "solo inglés corto";
    if (noSpeechProb.length > 0 && noSpeechProb.every((p) => p > SIN_VOZ)) return "no_speech_prob alto";
    if (logprobMinimo !== null && logprobMinimo < umbral) return "avg_logprob bajo";
    if (esEcoDelVocabulario(texto)) return "eco del vocabulario";
    return null;
  }

  async transcribir(usuarioId: string, audio: Uint8Array, duracionSegundos: number, ahora: Date = new Date(), formato?: FormatoDeAudio): Promise<ResultadoDeVoz> {
    const permiso = this.admitir(usuarioId, duracionSegundos, ahora);
    if (!permiso.ok) return { ok: false, mensaje: permiso.mensaje };
    // Cada intento a Groq cuenta (aunque falle): se reserva antes de llamar.
    const dia = this.diaDe(ahora);
    this.porCuenta.set(usuarioId, { dia, cantidad: this.usadosPorLaCuenta(usuarioId, dia) + 1 });
    this.audiosDelDia = this.audiosDeHoy(dia) + 1;
    this.dia = dia;
    this.segundosRecientes.push({ en: ahora.getTime(), segundos: Math.max(duracionSegundos, SEGUNDOS_MINIMOS_FACTURADOS) });

    let ultimo: ResultadoDeTranscripcion | null = null;
    for (const modelo of [this.entorno.modelo, this.entorno.modeloDeRespaldo]) {
      const inicio = Date.now();
      const r = await this.transcriptor!.transcribir({ audio, modelo, prompt: PROMPT_DE_VOCABULARIO, formato });
      const ms = Date.now() - inicio;
      ultimo = r;
      if (r.ok) {
        const maximo = r.valor.noSpeechProb.length > 0 ? Math.max(...r.valor.noSpeechProb) : null;
        const minimo = r.valor.avgLogprob.length > 0 ? Math.min(...r.valor.avgLogprob) : null;
        const letras = contarLetras(r.valor.texto);
        // Silencio y ruido salen como «A.» o «...»: un texto sin letras o con casi ninguna no es una pregunta. Además, con la
        // decodificación dudosa (avg_logprob bajo) o con puro eco del vocabulario Whisper inventó el texto.
        const umbral = this.entorno.logprobMinimo ?? LOGPROB_MINIMO_POR_DEFECTO;
        const rechazo = this.motivoDeRechazo(r.valor.texto, r.valor.noSpeechProb, minimo, umbral);
        this.registrar(
          `[voz] ${duracionSegundos}s · ${audio.length} bytes · ${modelo} · ${ms} ms · no_speech_prob máx ${maximo === null ? "—" : maximo.toFixed(3)} · avg_logprob mín ${minimo === null ? "—" : minimo.toFixed(3)} · ${letras} letras${rechazo ? ` · rechazado: ${rechazo}` : ""}`,
        );
        if (!this.primeraRespuestaRegistrada) {
          this.primeraRespuestaRegistrada = true;
          const cupos = Object.entries(r.valor.cupos).map(([k, v]) => `${k}=${v}`).join(" ");
          this.registrar(`[voz] primera respuesta de Groq, cupos: ${cupos || "(sin encabezados x-ratelimit)"}`);
        }
        return rechazo ? { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso } : { ok: true, texto: corregirNiveles(quitarFraseRepetida(r.valor.texto)) };
      }
      this.registrar(`[voz] ${duracionSegundos}s · ${audio.length} bytes · ${modelo} · ${ms} ms · falló (${r.tipo}): ${r.motivo}`);
      // Un rechazo del formato o de la clave no mejora con otro modelo de la misma cuenta: se corta acá.
      if (r.tipo !== "transitorio") break;
    }
    return { ok: false, mensaje: ultimo && !ultimo.ok && ultimo.tipo === "formato" ? TEXTOS_DE_VOZ.formato : TEXTOS_DE_VOZ.caida };
  }
}
