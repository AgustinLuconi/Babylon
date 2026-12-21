// cubre: telegram, agente
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { TranscriptorFalso, type ResultadoDeTranscripcion } from "../src/modules/agente/agente.transcriptor";
import { TranscriptorGroq } from "../src/modules/agente/agente.transcriptor.groq";
import { PROMPT_DE_VOCABULARIO, corregirNiveles, esEcoDelVocabulario, esFraseDeSilencio, esSoloIngles, formatoDeAudio, quitarFraseRepetida, TEXTOS_DE_VOZ, VozParaTelegram } from "../src/modules/agente/agente.voz";
import { leerEntornoDeVoz } from "../src/modules/agente/agente.voz.entorno";
import { ClienteTelegramHttp } from "../src/modules/telegram/telegram.api";

const ENTORNO = { modelo: "turbo", modeloDeRespaldo: "grande", maxSegundos: 60, audiosPorCuentaPorDia: 10, audiosPorDia: 80, segundosPorHora: 1440 };
const AHORA = new Date("2026-12-18T15:00:00Z");
const bien = (texto: string, noSpeechProb = [0.02], avgLogprob = [-0.3]): ResultadoDeTranscripcion => ({ ok: true, valor: { texto, noSpeechProb, avgLogprob, cupos: { "x-ratelimit-limit-requests": "100" } } });
const armar = (t: TranscriptorFalso | null, entorno = ENTORNO) => {
  const lineas: string[] = [];
  return { voz: new VozParaTelegram(t, entorno, (l) => lineas.push(l)), lineas };
};
const audio = new Uint8Array(1500);

describe("VozParaTelegram: topes", () => {
  test("sin transcriptor no se puede escuchar", () => {
    assert.deepEqual(armar(null).voz.admitir("u1", 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.sinTranscriptor });
  });
  test("más de 60 s se rechaza antes de bajar nada", () => {
    const r = armar(new TranscriptorFalso()).voz.admitir("u1", 61, AHORA);
    assert.deepEqual(r, { ok: false, mensaje: TEXTOS_DE_VOZ.muyLargo(60) });
    assert.equal(armar(new TranscriptorFalso()).voz.admitir("u1", 60, AHORA).ok, true);
  });
  test("10 audios por cuenta por día; el 11.º se rechaza y otra cuenta no se afecta", async () => {
    const { voz } = armar(new TranscriptorFalso());
    for (let i = 0; i < 10; i++) assert.equal((await voz.transcribir("u1", audio, 5, AHORA)).ok, true);
    const r = await voz.transcribir("u1", audio, 5, AHORA);
    assert.deepEqual(r, { ok: false, mensaje: TEXTOS_DE_VOZ.topeDeCuenta(10) });
    assert.equal(voz.admitir("u2", 5, AHORA).ok, true);
  });
  test("al día siguiente (hora de Argentina) la cuenta vuelve a tener audios", async () => {
    const { voz } = armar(new TranscriptorFalso(), { ...ENTORNO, audiosPorCuentaPorDia: 1 });
    await voz.transcribir("u1", audio, 5, AHORA);
    assert.equal(voz.admitir("u1", 5, AHORA).ok, false);
    assert.equal(voz.admitir("u1", 5, new Date("2026-12-19T15:00:00Z")).ok, true);
    // 02:00 UTC del 19 sigue siendo el 18 en Argentina (UTC-3): no cambia de día.
    assert.equal(voz.admitir("u1", 5, new Date("2026-12-19T02:00:00Z")).ok, false);
  });
  test("tope global de audios por día", async () => {
    const { voz } = armar(new TranscriptorFalso(), { ...ENTORNO, audiosPorDia: 3 });
    for (const u of ["a", "b", "c"]) await voz.transcribir(u, audio, 5, AHORA);
    assert.deepEqual(voz.admitir("d", 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.topeGlobal });
  });
  test("cada audio cuenta al menos 10 s contra el tope por hora, y la hora se libera con el tiempo", async () => {
    const { voz } = armar(new TranscriptorFalso(), { ...ENTORNO, segundosPorHora: 25 });
    await voz.transcribir("a", audio, 1, AHORA);
    await voz.transcribir("b", audio, 1, AHORA);
    // 10 + 10 = 20; un tercero de 1 s cuenta 10 → 30 > 25.
    assert.equal(voz.admitir("c", 1, AHORA).ok, false);
    assert.equal(voz.admitir("c", 1, new Date(AHORA.getTime() + 61 * 60_000)).ok, true);
  });
});

describe("VozParaTelegram: transcribir", () => {
  test("usa el modelo principal, language/prompt fijos y devuelve el texto", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = bien("¿Cómo le fue a Tomasav en el Unit 4 test?");
    const { voz } = armar(t);
    assert.deepEqual(await voz.transcribir("u1", audio, 5, AHORA), { ok: true, texto: "¿Cómo le fue a Tomasav en el Unit 4 test?" });
    assert.deepEqual(t.pedidos, [{ modelo: "turbo", bytes: 1500, prompt: PROMPT_DE_VOCABULARIO }]);
  });
  test("el prompt es vocabulario fijo: sin nombres de personas ni números", () => {
    assert.doesNotMatch(PROMPT_DE_VOCABULARIO, /\d|Tomasav|Lunaav/);
    assert.ok(PROMPT_DE_VOCABULARIO.length < 600);
  });
  test("si el modelo principal falla por algo transitorio, prueba el de respaldo", async () => {
    const t = new TranscriptorFalso();
    t.respuestas = { turbo: { ok: false, tipo: "transitorio", motivo: "HTTP 429" }, grande: bien("hola") };
    const { voz, lineas } = armar(t);
    assert.deepEqual(await voz.transcribir("u1", audio, 5, AHORA), { ok: true, texto: "hola" });
    assert.deepEqual(t.pedidos.map((p) => p.modelo), ["turbo", "grande"]);
    assert.ok(lineas.some((l) => l.includes("turbo") && l.includes("HTTP 429")));
  });
  test("si los dos fallan por algo transitorio, mensaje amable", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = { ok: false, tipo: "transitorio", motivo: "HTTP 503" };
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.caida });
    assert.equal(t.pedidos.length, 2);
  });
  test("si Groq rechaza el formato frena: no prueba otro modelo, avisa amable y el log dice el motivo", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = { ok: false, tipo: "formato", motivo: "HTTP 400 invalid_request_error file must be one of the following types" };
    const { voz, lineas } = armar(t);
    assert.deepEqual(await voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.formato });
    assert.equal(t.pedidos.length, 1);
    assert.ok(lineas.some((l) => l.includes("formato") && l.includes("file must be one of")));
  });
  test("clave rechazada: frena y responde la caída genérica", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = { ok: false, tipo: "credenciales", motivo: "HTTP 401" };
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.caida });
    assert.equal(t.pedidos.length, 1);
  });
  test("texto vacío, o sin voz en todos los segmentos, es «no te escuché bien»", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = bien("", []);
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso });
    t.porDefecto = bien("Gracias por ver el video", [0.9, 0.8]);
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso });
    t.porDefecto = bien("hola", [0.9, 0.1]);
    assert.equal((await armar(t).voz.transcribir("u1", audio, 5, AHORA)).ok, true);
  });
  test("un texto sin letras o con menos de 3 (silencio y ruido: «A.», «...», «¿?») es «no te escuché bien» y no llega al asistente", async () => {
    for (const texto of ["A.", "...", "¿?", "  .  ", "12", "Ah", "Mm.", "- -", "Eh"]) {
      const t = new TranscriptorFalso();
      t.porDefecto = bien(texto, [0.1], [-1.4]);
      assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso }, `«${texto}»`);
    }
    for (const texto of ["Sí.", "No", "ok", "Hola", "¿Y Ana?", "Mock exam de Teens, A2."]) {
      const t = new TranscriptorFalso();
      t.porDefecto = bien(texto);
      assert.equal((await armar(t).voz.transcribir("u1", audio, 5, AHORA)).ok, true, `«${texto}»`);
    }
  });
  test("avg_logprob mínimo por debajo de -1 (Whisper inventó texto) es «no te escuché bien», aunque no_speech_prob dé 0", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = bien("Kids, Tent, Cambridge, Ust, Caps, y-mr,", [0.0], [-1.632]);
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso });
    // Un segmento malo entre varios buenos también alcanza; un audio real (-0,2 a -0,33) pasa.
    t.porDefecto = bien("cuánto debe Tomás", [0.01, 0.02], [-0.2, -1.2]);
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso });
    t.porDefecto = bien("cuánto debe Tomás", [0.01], [-0.33]);
    assert.equal((await armar(t).voz.transcribir("u1", audio, 5, AHORA)).ok, true);
  });
  test("un texto hecho casi solo con palabras del prompt de vocabulario es eco del prompt, no algo dicho", async () => {
    assert.equal(esEcoDelVocabulario("Kids, Teens, Adults, Cambridge, Unit, test"), true);
    assert.equal(esEcoDelVocabulario("Kids, Tens, Adults, Cambridge, U.S."), true);
    assert.equal(esEcoDelVocabulario("Consulta al instituto de inglés sobre los cursos Kids, Teens"), true);
    assert.equal(esEcoDelVocabulario("las notas y las cuotas de Tomás"), false);
    // Una pregunta real mezcla palabras que no están en el vocabulario; y con menos de 4 palabras no se juzga.
    assert.equal(esEcoDelVocabulario("Mock exam de Teens A2"), false);
    assert.equal(esEcoDelVocabulario("Mock exam de Teens"), false);
    assert.equal(esEcoDelVocabulario("¿Cómo le fue a Tomasav en el Unit 4 test?"), false);
    assert.equal(esEcoDelVocabulario("cuotas notas"), false);
    const t = new TranscriptorFalso();
    t.porDefecto = bien("Kids, Teens, Adults, Cambridge, Unit, test", [0.0], [-0.3]);
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso });
  });
  test("una frase repetida exactamente dos veces seguidas queda una sola vez", async () => {
    assert.equal(quitarFraseRepetida("cuánto debe Tomás cuánto debe Tomás"), "cuánto debe Tomás");
    assert.equal(quitarFraseRepetida("¿Cuánto debe Tomás? cuánto debe tomás"), "¿Cuánto debe Tomás?");
    assert.equal(quitarFraseRepetida("Mock exam de Teens A2. Mock exam de Teens A2."), "Mock exam de Teens A2.");
    // Distinta, tres veces o impar: no se toca.
    assert.equal(quitarFraseRepetida("cuánto debe Tomás y cuánto debe Ana"), "cuánto debe Tomás y cuánto debe Ana");
    assert.equal(quitarFraseRepetida("hola hola hola"), "hola hola hola");
    assert.equal(quitarFraseRepetida("no no"), "no no");
    const t = new TranscriptorFalso();
    t.porDefecto = bien("cuánto debe Tomás cuánto debe Tomás");
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: true, texto: "cuánto debe Tomás" });
  });
  test("un audio de menos de 1 s no se baja ni gasta cupo: «no te escuché bien»", async () => {
    const t = new TranscriptorFalso();
    const { voz } = armar(t);
    for (const segundos of [0, 0.4]) assert.deepEqual(voz.admitir("u1", segundos, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso });
    assert.deepEqual(await voz.transcribir("u1", audio, 0, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso });
    assert.equal(t.pedidos.length, 0);
    assert.equal(voz.admitir("u1", 1, AHORA).ok, true);
  });
  test("las frases que Whisper inventa con silencio («Gracias por ver el video.», «Música») son «no te escuché bien»", async () => {
    for (const texto of ["Gracias por ver el video.", "Música", "[Música]", "¡Suscríbete!", "Subtítulos por la comunidad de Amara.org", "Gracias por ver.", "Subtítulos realizados por la comunidad", "MÚSICA."]) {
      assert.equal(esFraseDeSilencio(texto), true, texto);
      const t = new TranscriptorFalso();
      t.porDefecto = bien(texto);
      assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso }, texto);
    }
    // Solo si el texto entero es la frase: dentro de una pregunta real, no.
    for (const texto of ["Gracias por ver el video de Tomás en el curso", "La música del curso Kids", "Gracias Tomás"]) assert.equal(esFraseDeSilencio(texto), false, texto);
  });
  test("el prompt de Whisper es una frase natural corta, sin lista de palabras ni nombres", () => {
    assert.match(PROMPT_DE_VOCABULARIO, /^Consulta al instituto de inglés/);
    assert.match(PROMPT_DE_VOCABULARIO, /Kids, Teens y Adults.*mock exam/);
    assert.ok(PROMPT_DE_VOCABULARIO.length < 160);
  });
  test("«Thank you.» y otras alucinaciones en inglés (con language=es) son «no te escuché bien»; una pregunta real en español no", async () => {
    for (const texto of ["Thank you.", "Thanks for watching!", "Thank you for watching", "Bye", "You", "Thank you very much", "Hello"]) {
      assert.equal(esFraseDeSilencio(texto) || esSoloIngles(texto), true, texto);
      const t = new TranscriptorFalso();
      t.porDefecto = bien(texto, [0.1], [-0.505]);
      assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso }, texto);
    }
    for (const texto of ["Unit 4 test", "Mock exam", "Cuánto debe Tomás", "Speaking test de Teens", "Thank you Tomás"]) assert.equal(esSoloIngles(texto), false, texto);
    // Cuatro palabras o más en inglés ya no es el caso del «Thank you» suelto: no se juzga.
    assert.equal(esSoloIngles("thank you so much for watching"), false);
  });
  test("las palabras de nivel mal oídas se corrigen («Tins», «Tens», «Teams» → «Teens»), nunca nombres ni otras palabras", async () => {
    assert.equal(corregirNiveles("Mock exam de Tins, Adults"), "Mock exam de Teens, Adults");
    assert.equal(corregirNiveles("el curso de tens y de Teams"), "el curso de Teens y de Teens");
    assert.equal(corregirNiveles("los Kids y los adult"), "los Kids y los Adults");
    // Palabras y nombres que no se tocan.
    for (const texto of ["¿Cuánto debe Tomás?", "Tienes que ver a Tina y a Teresa", "Los adultos tienen clase", "Ana, Kent y Marcos", "Tomasav"]) assert.equal(corregirNiveles(texto), texto, texto);
    const t = new TranscriptorFalso();
    t.porDefecto = bien("Mock exam de Tins, A2.");
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: true, texto: "Mock exam de Teens, A2." });
  });
  test("el avg_logprob decide: las alucinaciones medidas (desde -0,505) se descartan y la voz real, también la corta en inglés (hasta -0,492), pasa", async () => {
    for (const lp of [-0.505, -0.559, -0.8, -1.632]) {
      const t = new TranscriptorFalso();
      t.porDefecto = bien("Cuánto debe Tomás", [0], [lp]);
      assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso }, String(lp));
    }
    for (const lp of [-0.12, -0.15, -0.218, -0.33, -0.433, -0.476, -0.492]) {
      const t = new TranscriptorFalso();
      t.porDefecto = bien("Cuánto debe Tomás", [0], [lp]);
      assert.equal((await armar(t).voz.transcribir("u1", audio, 5, AHORA)).ok, true, String(lp));
    }
    // El umbral se puede mover con el entorno.
    const t = new TranscriptorFalso();
    t.porDefecto = bien("Cuánto debe Tomás", [0], [-0.6]);
    assert.equal((await armar(t, { ...ENTORNO, logprobMinimo: -0.45 }).voz.transcribir("u1", audio, 5, AHORA)).ok, false);
  });
  test("un audio rechazado se loguea con el motivo corto y nunca con el texto", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = bien("Cuánto debe Tomás", [0], [-0.9]);
    const { voz, lineas } = armar(t);
    await voz.transcribir("u1", audio, 5, AHORA);
    assert.ok(lineas.some((l) => /avg_logprob mín -0\.900 · \d+ letras · rechazado: avg_logprob bajo$/.test(l)));
    assert.ok(!lineas.join("\n").includes("Tomás"));
    const t2 = new TranscriptorFalso();
    t2.porDefecto = bien("Thank you.", [0], [-0.2]);
    const r2 = armar(t2);
    await r2.voz.transcribir("u1", audio, 5, AHORA);
    assert.ok(r2.lineas.some((l) => /rechazado: /.test(l)));
  });
  test("«Gracias.» suelto es frase de silencio: se rechaza aunque el avg_logprob sea bueno (-0,204); «Gracias Tomás» no", async () => {
    for (const texto of ["Gracias.", "Muchas gracias", "Gracias a ti", "Gracias a vos"]) {
      assert.equal(esFraseDeSilencio(texto), true, texto);
      const t = new TranscriptorFalso();
      t.porDefecto = bien(texto, [0], [-0.204]);
      assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: false, mensaje: TEXTOS_DE_VOZ.dudoso }, texto);
    }
    assert.equal(esFraseDeSilencio("Gracias Tomás"), false);
  });
  test("niveles hablados: «Teens a dos» → «Teens A2», «Kids b uno» → «Kids B1», «nivel a dos» → «nivel A2»; sueltos no cambian", () => {
    assert.equal(corregirNiveles("las notas de Teens a dos"), "las notas de Teens A2");
    assert.equal(corregirNiveles("Kids b uno y Adults c dos"), "Kids B1 y Adults C2");
    assert.equal(corregirNiveles("el nivel a dos"), "el nivel A2");
    assert.equal(corregirNiveles("Mock exam de Tins a dos"), "Mock exam de Teens A2");
    for (const texto of ["faltó a dos clases", "Teens, a dos de ellos", "vino a uno de los cursos", "Mock exam de Teens A2", "Teens a doscientos"]) assert.equal(corregirNiveles(texto), texto, texto);
  });
  test("números hablados después de «Unit»: «Unit tres test» → «Unit 3 test»; fuera de ese contexto no cambian", async () => {
    assert.equal(corregirNiveles("¿Cómo le fue en el Unit tres test?"), "¿Cómo le fue en el Unit 3 test?");
    assert.equal(corregirNiveles("unit uno y Unit Diez"), "unit 1 y Unit 10");
    assert.equal(corregirNiveles("la Unit cinco"), "la Unit 5");
    for (const texto of ["tres clases de Unit", "el unit once test", "Unit 3 test", "unitario tres", "faltó tres veces"]) assert.equal(corregirNiveles(texto), texto, texto);
    const t = new TranscriptorFalso();
    t.porDefecto = bien("Unit tres test.", [0], [-0.49]);
    assert.deepEqual(await armar(t).voz.transcribir("u1", audio, 5, AHORA), { ok: true, texto: "Unit 3 test." });
  });
  test("el eco del prompt nuevo sigue siendo eco, y las consultas reales con sus palabras no", () => {
    assert.equal(esEcoDelVocabulario(PROMPT_DE_VOCABULARIO), true);
    assert.equal(esEcoDelVocabulario("Consulta al instituto de inglés sobre los cursos Kids, Teens y Adults"), true);
    assert.equal(esEcoDelVocabulario("Kids, Teens, Adults, el mock exam, el unit test"), true);
    for (const texto of ["Mock exam de Teens A2", "¿Cómo le fue a Tomasav en el Unit 4 test?", "las notas y las cuotas de Tomás", "Cuánto debe Tomás de las cuotas"]) assert.equal(esEcoDelVocabulario(texto), false, texto);
  });
  test("el log lleva duración, tamaño, modelo, tiempo, no_speech_prob y avg_logprob; los cupos solo en la primera respuesta; nunca el texto", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = bien("un texto secreto de la familia", [0.05, 0.31]);
    const { voz, lineas } = armar(t);
    await voz.transcribir("u1", audio, 7, AHORA);
    await voz.transcribir("u1", audio, 7, AHORA);
    assert.match(lineas[0], /7s · 1500 bytes · turbo · \d+ ms · no_speech_prob máx 0\.310 · avg_logprob mín -0\.300 · \d+ letras/);
    assert.match(lineas[1], /cupos: x-ratelimit-limit-requests=100/);
    assert.equal(lineas.filter((l) => l.includes("cupos")).length, 1);
    assert.ok(!lineas.join("\n").includes("secreto"));
  });
  test("un intento que falla igual gasta un lugar del tope", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = { ok: false, tipo: "transitorio", motivo: "HTTP 503" };
    const { voz } = armar(t, { ...ENTORNO, audiosPorCuentaPorDia: 1 });
    await voz.transcribir("u1", audio, 5, AHORA);
    assert.equal(voz.admitir("u1", 5, AHORA).ok, false);
  });
});

describe("leerEntornoDeVoz", () => {
  test("valores por defecto y clave opcional", () => {
    assert.deepEqual(leerEntornoDeVoz({}), { claveGroq: undefined, modelo: "whisper-large-v3-turbo", modeloDeRespaldo: "whisper-large-v3", maxSegundos: 60, audiosPorCuentaPorDia: 10, audiosPorDia: 80, segundosPorHora: 1440, logprobMinimo: -0.5 });
  });
  test("VOZ_LOGPROB_MINIMO: decimal entre -3 y 0 (con punto o coma); fuera de rango falla nombrando la variable", () => {
    assert.equal(leerEntornoDeVoz({ VOZ_LOGPROB_MINIMO: "-0,6" }).logprobMinimo, -0.6);
    assert.equal(leerEntornoDeVoz({ VOZ_LOGPROB_MINIMO: "-1.2" }).logprobMinimo, -1.2);
    for (const malo of ["0.5", "-4", "poco"]) assert.throws(() => leerEntornoDeVoz({ VOZ_LOGPROB_MINIMO: malo }), (e: Error) => e.message.includes("VOZ_LOGPROB_MINIMO") && !e.message.includes(malo));
  });
  test("un valor mal cargado falla nombrando la variable y no su valor", () => {
    assert.throws(() => leerEntornoDeVoz({ VOZ_MAX_SEGUNDOS: "mucho" }), (e: Error) => e.message.includes("VOZ_MAX_SEGUNDOS") && !e.message.includes("mucho"));
  });
});

describe("TranscriptorGroq (contra un servidor local, nunca contra Groq)", () => {
  let servidor: Server;
  let direccion = "";
  let ultimo: { auth?: string; cuerpo: string } = { cuerpo: "" };
  let respuesta: { estado: number; cuerpo: unknown; encabezados?: Record<string, string> } = { estado: 200, cuerpo: {} };
  const leer = (req: IncomingMessage) => new Promise<string>((r) => { const c: Buffer[] = []; req.on("data", (d) => c.push(d)); req.on("end", () => r(Buffer.concat(c).toString("latin1"))); });
  before(async () => {
    servidor = createServer(async (req, res) => {
      ultimo = { auth: req.headers.authorization, cuerpo: await leer(req) };
      res.writeHead(respuesta.estado, { "content-type": "application/json", ...(respuesta.encabezados ?? {}) });
      res.end(JSON.stringify(respuesta.cuerpo));
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    direccion = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/audio`;
  });
  after(() => servidor.close());

  test("manda multipart con el archivo como .ogg, modelo, language=es, temperature 0, verbose_json y el prompt", async () => {
    respuesta = { estado: 200, encabezados: { "x-ratelimit-remaining-requests": "99" }, cuerpo: { text: " hola ", duration: 3.2, segments: [{ no_speech_prob: 0.04, avg_logprob: -0.31 }, { no_speech_prob: 0.2, avg_logprob: -0.8 }] } };
    const r = await new TranscriptorGroq("CLAVE-SECRETA", fetch, direccion).transcribir({ audio: new Uint8Array([1, 2, 3]), modelo: "whisper-large-v3-turbo", prompt: "vocabulario" });
    assert.equal(ultimo.auth, "Bearer CLAVE-SECRETA");
    for (const parte of ['filename="nota-de-voz.ogg"', 'name="model"', "whisper-large-v3-turbo", 'name="language"', "\r\n\r\nes\r\n", 'name="temperature"', 'name="response_format"', "verbose_json", 'name="prompt"', "vocabulario"]) {
      assert.ok(ultimo.cuerpo.includes(parte), `falta ${parte}`);
    }
    assert.deepEqual(r, { ok: true, valor: { texto: "hola", duracionSegundos: 3.2, noSpeechProb: [0.04, 0.2], avgLogprob: [-0.31, -0.8], cupos: { "x-ratelimit-remaining-requests": "99" } } });
  });
  test("el formato elegido cambia el nombre y el tipo del archivo (webm, mp4; ogg por defecto)", async () => {
    respuesta = { estado: 200, cuerpo: { text: "hola" } };
    const g = new TranscriptorGroq("CLAVE-SECRETA", fetch, direccion);
    await g.transcribir({ audio: new Uint8Array([1]), modelo: "m", prompt: "", formato: "webm" });
    assert.ok(ultimo.cuerpo.includes('filename="nota-de-voz.webm"') && ultimo.cuerpo.includes("Content-Type: audio/webm"));
    await g.transcribir({ audio: new Uint8Array([1]), modelo: "m", prompt: "", formato: "mp4" });
    assert.ok(ultimo.cuerpo.includes('filename="nota-de-voz.mp4"') && ultimo.cuerpo.includes("Content-Type: audio/mp4"));
    await g.transcribir({ audio: new Uint8Array([1]), modelo: "m", prompt: "" });
    assert.ok(ultimo.cuerpo.includes('filename="nota-de-voz.ogg"') && ultimo.cuerpo.includes("Content-Type: audio/ogg"));
  });
  test("400 es rechazo de formato (con el motivo corto), 401 credenciales, 429 y 5xx transitorios", async () => {
    const g = new TranscriptorGroq("CLAVE-SECRETA", fetch, direccion);
    const pedido = { audio: new Uint8Array([1]), modelo: "m", prompt: "" };
    respuesta = { estado: 400, cuerpo: { error: { message: "file must be one of the following types: [flac mp3 ogg]", type: "invalid_request_error", code: "invalid_file" } } };
    const f = await g.transcribir(pedido);
    assert.ok(!f.ok && f.tipo === "formato" && f.motivo.includes("invalid_request_error") && f.motivo.includes("invalid_file") && f.motivo.includes("file must be one of"));
    respuesta = { estado: 401, cuerpo: { error: { message: "Invalid API Key" } } };
    const c = await g.transcribir(pedido);
    assert.ok(!c.ok && c.tipo === "credenciales" && !c.motivo.includes("CLAVE-SECRETA"));
    respuesta = { estado: 429, cuerpo: { error: { message: "rate limit" } } };
    assert.ok((await g.transcribir(pedido) as { tipo?: string }).tipo === "transitorio");
    respuesta = { estado: 503, cuerpo: {} };
    assert.ok((await g.transcribir(pedido) as { tipo?: string }).tipo === "transitorio");
  });
  test("un corte de red es transitorio y el motivo no lleva la dirección ni la clave", async () => {
    const caida = (async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ETIMEDOUT" } }); }) as unknown as typeof fetch;
    const r = await new TranscriptorGroq("CLAVE-SECRETA", caida, "http://x.invalid/audio").transcribir({ audio: new Uint8Array([1]), modelo: "m", prompt: "" });
    assert.ok(!r.ok && r.tipo === "transitorio" && r.motivo.includes("ETIMEDOUT") && !r.motivo.includes("CLAVE") && !r.motivo.includes("invalid"));
  });
});

describe("dictado de la web: formato del audio", () => {
  test("formatoDeAudio traduce el tipo del navegador (sin mirar mayúsculas ni el códec)", () => {
    const tabla: [string | undefined, string | null][] = [
      ["audio/webm", "webm"], ["audio/webm;codecs=opus", "webm"], ["Audio/WebM; codecs=opus", "webm"],
      ["audio/ogg", "ogg"], ["audio/ogg;codecs=opus", "ogg"],
      ["audio/mp4", "mp4"], ["audio/x-m4a", "mp4"], ["audio/m4a", "mp4"], ["audio/mp4;codecs=mp4a.40.2", "mp4"],
      ["audio/wav", null], ["video/webm", null], ["application/json", null], ["", null], [undefined, null],
    ];
    for (const [tipo, esperado] of tabla) assert.equal(formatoDeAudio(tipo), esperado, String(tipo));
  });
  test("transcribir pasa el formato al transcriptor (y sin formato es ogg, como Telegram)", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = bien("¿cuánto debe Tomás de octubre?");
    const { voz } = armar(t);
    assert.ok((await voz.transcribir("u1", audio, 5, AHORA, "webm")).ok);
    assert.ok((await voz.transcribir("u1", audio, 5, AHORA, "mp4")).ok);
    assert.ok((await voz.transcribir("u1", audio, 5, AHORA)).ok);
    assert.deepEqual(t.formatos, ["webm", "mp4", "ogg"]);
  });
  test("los topes de una instancia compartida valen para los dos canales", async () => {
    const t = new TranscriptorFalso();
    t.porDefecto = bien("¿cuánto debe Tomás de octubre?");
    const { voz } = armar(t, { ...ENTORNO, audiosPorCuentaPorDia: 2 });
    await voz.transcribir("u1", audio, 5, AHORA); // «Telegram»
    await voz.transcribir("u1", audio, 5, AHORA, "webm"); // «web»
    assert.deepEqual(await voz.transcribir("u1", audio, 5, AHORA, "webm"), { ok: false, mensaje: TEXTOS_DE_VOZ.topeDeCuenta(2) });
  });
});

describe("ClienteTelegramHttp.descargarArchivo (servidor local)", () => {
  let servidor: Server;
  let base = "";
  const pedidos: string[] = [];
  let tamanoDeArchivo = 1000;
  before(async () => {
    servidor = createServer(async (req, res) => {
      pedidos.push(`${req.method} ${req.url}`);
      if (req.url?.endsWith("/getFile")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, result: { file_path: "voice/file_0.oga", file_size: tamanoDeArchivo } }));
      } else {
        res.writeHead(200);
        res.end(Buffer.alloc(tamanoDeArchivo, 7));
      }
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  after(() => servidor.close());

  test("pide getFile y baja /file/bot<token>/<ruta> a memoria", async () => {
    const r = await new ClienteTelegramHttp("123:TOKEN", fetch, base).descargarArchivo("abc", 5000);
    assert.ok(r.ok && r.valor.length === 1000 && r.valor[0] === 7);
    assert.deepEqual(pedidos, ["POST /bot123:TOKEN/getFile", "GET /file/bot123:TOKEN/voice/file_0.oga"]);
  });
  test("un archivo más grande que el tope no se baja", async () => {
    tamanoDeArchivo = 9000;
    pedidos.length = 0;
    const r = await new ClienteTelegramHttp("123:TOKEN", fetch, base).descargarArchivo("abc", 5000);
    assert.ok(!r.ok && r.motivo === "archivo demasiado grande" && !r.motivo.includes("TOKEN"));
    assert.equal(pedidos.length, 1);
  });
});

describe("descargarArchivo: reintentos ante errores de red", () => {
  const AVISOS: string[] = [];
  const original = console.warn;
  before(() => { console.warn = (...a: unknown[]) => { AVISOS.push(a.join(" ")); }; });
  after(() => { console.warn = original; });

  // fetch que falla con un corte de red las primeras `fallos` veces (por pedido contado en general) y después responde bien.
  const conCortes = (fallos: number, llamadas: string[]) => {
    let n = 0;
    return (async (url: string) => {
      llamadas.push(String(url).includes("/getFile") ? "getFile" : "archivo");
      if (n++ < fallos) throw Object.assign(new TypeError("fetch failed"), { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });
      if (String(url).includes("/getFile")) return new Response(JSON.stringify({ ok: true, result: { file_path: "voice/f.oga", file_size: 10 } }), { status: 200 });
      return new Response(new Uint8Array(10).fill(3), { status: 200 });
    }) as unknown as typeof fetch;
  };

  test("un corte en getFile se reintenta y la segunda vez anda", async () => {
    const llamadas: string[] = [];
    const r = await new ClienteTelegramHttp("1:T", conCortes(1, llamadas), "http://x", [1, 1]).descargarArchivo("a", 100);
    assert.ok(r.ok && r.valor.length === 10);
    assert.deepEqual(llamadas, ["getFile", "getFile", "archivo"]);
    assert.ok(AVISOS.some((a) => a.includes("UND_ERR_CONNECT_TIMEOUT") && a.includes("reintento 2 de 3")));
    assert.ok(!AVISOS.join("\n").includes("1:T"));
  });
  test("un corte al bajar el archivo reintenta (vuelve a pedir getFile, la ruta puede vencer)", async () => {
    const llamadas: string[] = [];
    const base = conCortes(0, llamadas);
    let archivos = 0;
    const f = (async (url: string, init?: RequestInit) => {
      if (!String(url).includes("/getFile") && archivos++ === 0) { llamadas.push("archivo"); throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ETIMEDOUT" } }); }
      return (base as unknown as (u: string, i?: RequestInit) => Promise<Response>)(url, init);
    }) as unknown as typeof fetch;
    const r = await new ClienteTelegramHttp("1:T", f, "http://x", [1, 1]).descargarArchivo("a", 100);
    assert.ok(r.ok);
    assert.deepEqual(llamadas.filter((x) => x === "getFile").length, 2);
  });
  test("si todos los intentos fallan se rinde después de 3 y dice el motivo", async () => {
    const llamadas: string[] = [];
    const r = await new ClienteTelegramHttp("1:T", conCortes(99, llamadas), "http://x", [1, 1]).descargarArchivo("a", 100);
    assert.ok(!r.ok && r.motivo.includes("UND_ERR_CONNECT_TIMEOUT") && !r.motivo.includes("1:T"));
    assert.equal(llamadas.length, 3);
  });
  test("un error que no es de red (archivo inexistente, 400) no se reintenta", async () => {
    let n = 0;
    const f = (async () => { n++; return new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: invalid file_id" }), { status: 400 }); }) as unknown as typeof fetch;
    const r = await new ClienteTelegramHttp("1:T", f, "http://x", [1, 1]).descargarArchivo("a", 100);
    assert.ok(!r.ok);
    assert.equal(n, 1);
  });
  test("429 y 5xx de Telegram sí se reintentan", async () => {
    let n = 0;
    const f = (async (url: string) => {
      n++;
      if (n === 1) return new Response(JSON.stringify({ ok: false, error_code: 502, description: "Bad Gateway" }), { status: 502 });
      if (String(url).includes("/getFile")) return new Response(JSON.stringify({ ok: true, result: { file_path: "voice/f.oga" } }), { status: 200 });
      return new Response(new Uint8Array(5), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await new ClienteTelegramHttp("1:T", f, "http://x", [1, 1]).descargarArchivo("a", 100);
    assert.ok(r.ok);
  });
});
