// cubre: telegram
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { avisoRepetido, claveDeAlerta, claveDeNotas, enumerar, nombresDeMeses, textoDelAviso } from "../src/modules/telegram/telegram.avisos.reglas";
import { ajustesDeAvisosSchema } from "../src/modules/telegram/telegram.ajustes.schema";
import { leerEntornoTelegram } from "../src/modules/telegram/telegram.entorno";

const DIA = 24 * 60 * 60 * 1000;
const AHORA = new Date("2030-01-10T18:00:00Z");

describe("avisos de Telegram: reglas puras", () => {
  test("mínimo de 7 días entre avisos del mismo caso", () => {
    assert.equal(avisoRepetido(null, AHORA), false);
    assert.equal(avisoRepetido(new Date(AHORA.getTime() - 6 * DIA), AHORA), true);
    assert.equal(avisoRepetido(new Date(AHORA.getTime() - 7 * DIA), AHORA), false);
  });
  test("claves de los envíos", () => {
    assert.notEqual(claveDeAlerta("a1"), claveDeAlerta("a2"));
    assert.notEqual(claveDeNotas("e1", "x"), claveDeNotas("e1", "y"));
    assert.equal(claveDeNotas("e1", "x"), claveDeNotas("e1", "x"));
  });
  test("enumerar", () => {
    assert.equal(enumerar([]), "");
    assert.equal(enumerar(["a"]), "a");
    assert.equal(enumerar(["a", "b"]), "a y b");
    assert.equal(enumerar(["a", "b", "c"]), "a, b y c");
  });
  const HOLA = "Hola, Ana 👋 Te escribimos desde Babylon Instituto de Inglés.";
  const PAGO = "El pago se realiza directamente en el instituto. Aceptamos efectivo, transferencia y Mercado Pago.";
  test("nombresDeMeses: nombres en español y el año solo si cruza años", () => {
    assert.deepEqual(nombresDeMeses([{ mes: 10, anio: 2026 }, { mes: 11, anio: 2026 }]), ["octubre", "noviembre"]);
    assert.deepEqual(nombresDeMeses([{ mes: 12, anio: 2025 }, { mes: 3, anio: 2026 }]), ["diciembre de 2025", "marzo de 2026"]);
    assert.deepEqual(nombresDeMeses([]), []);
  });
  test("deuda: una cuota, varias, hermanos, adulto y sin meses", () => {
    assert.equal(
      textoDelAviso("deuda", "Ana", [{ alumno: "Luna", propio: false, curso: null, nivel: 1, meses: ["octubre"] }]),
      `${HOLA}\n\nLuna tiene 1 cuota vencida (octubre). ${PAGO}\n\nSi ya la pagaste, no tengas en cuenta este mensaje.`,
    );
    assert.equal(
      textoDelAviso("deuda", "Ana", [{ alumno: "Luna", propio: false, curso: null, nivel: 2, meses: ["octubre", "noviembre"] }]),
      `${HOLA}\n\nLuna tiene 2 cuotas vencidas (octubre y noviembre). ${PAGO}\n\nSi ya las pagaste, no tengas en cuenta este mensaje.`,
    );
    assert.equal(
      textoDelAviso("deuda", "Ana", [
        { alumno: "Luna", propio: false, curso: null, nivel: 1, meses: ["noviembre"] },
        { alumno: "Tomás", propio: false, curso: null, nivel: 3, meses: ["septiembre", "octubre", "noviembre"] },
      ]),
      `${HOLA}\n\nLuna tiene 1 cuota vencida (noviembre) y Tomás tiene 3 cuotas vencidas (septiembre, octubre y noviembre). ${PAGO}\n\nSi ya las pagaste, no tengas en cuenta este mensaje.`,
    );
    assert.equal(
      textoDelAviso("deuda", "Ana", [{ alumno: "Ana", propio: true, curso: null, nivel: 2, meses: ["octubre", "noviembre"] }]),
      `${HOLA}\n\nTenés 2 cuotas vencidas (octubre y noviembre). ${PAGO}\n\nSi ya las pagaste, no tengas en cuenta este mensaje.`,
    );
    assert.equal(
      textoDelAviso("deuda", "Ana", [{ alumno: "Luna", propio: false, curso: null, nivel: 1 }]),
      `${HOLA}\n\nLuna tiene 1 cuota vencida. ${PAGO}\n\nSi ya la pagaste, no tengas en cuenta este mensaje.`,
    );
  });
  test("deuda: nunca lleva montos", () => {
    const t = textoDelAviso("deuda", "Ana", [{ alumno: "Luna", propio: false, curso: null, nivel: 2, meses: ["octubre", "noviembre"] }]);
    assert.equal(/\$|\d{3,}/.test(t), false);
  });
  test("faltas: con curso, varias familias y adulto", () => {
    assert.equal(
      textoDelAviso("faltas", "Ana", [{ alumno: "Tomás", propio: false, curso: "Kids 1", nivel: 3 }]),
      `${HOLA}\n\nTe avisamos que Tomás faltó a las últimas 3 clases de Kids 1. Si hubo algún motivo, contanos por Mensajes en la app.`,
    );
    assert.equal(
      textoDelAviso("faltas", "Ana", [{ alumno: "Luna", propio: false, curso: "Teens", nivel: 2 }, { alumno: "Tomás", propio: false, curso: "Kids 1", nivel: 3 }]),
      `${HOLA}\n\nTe avisamos que Luna faltó a las últimas 2 clases de Teens y Tomás faltó a las últimas 3 clases de Kids 1. Si hubo algún motivo, contanos por Mensajes en la app.`,
    );
    assert.equal(
      textoDelAviso("faltas", "Ana", [{ alumno: "Ana", propio: true, curso: null, nivel: 1 }]),
      `${HOLA}\n\nTe avisamos que faltaste a la última clase. Si hubo algún motivo, contanos por Mensajes en la app.`,
    );
  });
  test("notas: de los hijos y propias", () => {
    assert.equal(
      textoDelAviso("notas", "Ana", [{ alumno: "Luna", propio: false, curso: null, nivel: 0 }, { alumno: "Tomás", propio: false, curso: null, nivel: 0 }]),
      `${HOLA}\n\nYa están publicadas notas nuevas de Luna y Tomás en la app de Babylon.`,
    );
    assert.equal(
      textoDelAviso("notas", "Ana", [{ alumno: "Ana", propio: true, curso: null, nivel: 0 }]),
      `${HOLA}\n\nYa están publicadas notas nuevas tuyas en la app de Babylon.`,
    );
  });
  test("TELEGRAM_URL_APP: solo https", () => {
    const base = { TELEGRAM_BOT_TOKEN: "123456:TOKEN-SECRETO_de-prueba", TELEGRAM_BOT_USUARIO: "BabylonBot", TELEGRAM_MODO: "polling" };
    assert.equal(leerEntornoTelegram({ ...base, TELEGRAM_URL_APP: "https://babylon.example" } as NodeJS.ProcessEnv).urlApp !== undefined, true);
    assert.throws(() => leerEntornoTelegram({ ...base, TELEGRAM_URL_APP: "http://babylon.example" } as NodeJS.ProcessEnv), /TELEGRAM_URL_APP/);
  });
  test("TELEGRAM_IGNORAR_FRANJA: solo si/no y nunca en producción", () => {
    const base = { TELEGRAM_BOT_TOKEN: "123456:TOKEN-SECRETO_de-prueba", TELEGRAM_BOT_USUARIO: "BabylonBot", TELEGRAM_MODO: "polling" };
    const leer = (extra: Record<string, string>) => leerEntornoTelegram({ ...base, ...extra } as NodeJS.ProcessEnv);
    assert.equal(leer({}).ignorarFranja, false);
    assert.equal(leer({ TELEGRAM_IGNORAR_FRANJA: "no", NODE_ENV: "production" }).ignorarFranja, false);
    assert.equal(leer({ TELEGRAM_IGNORAR_FRANJA: "si" }).ignorarFranja, true);
    assert.equal(leer({ TELEGRAM_IGNORAR_FRANJA: "si", NODE_ENV: "development" }).ignorarFranja, true);
    assert.throws(() => leer({ TELEGRAM_IGNORAR_FRANJA: "si", NODE_ENV: "production" }), /TELEGRAM_IGNORAR_FRANJA.*NODE_ENV=production/);
    assert.throws(() => leer({ TELEGRAM_IGNORAR_FRANJA: "quizás" }), /TELEGRAM_IGNORAR_FRANJA/);
  });
});

describe("ajustes de los avisos: validación", () => {
  const casos: [string, unknown, boolean][] = [
    ["franja y días válidos", { horaDesde: 9, horaHasta: 20, diasEntreAvisos: 7 }, true],
    ["solo los días", { diasEntreAvisos: 1 }, true],
    ["solo una hora (se compara con lo guardado)", { horaDesde: 10 }, true],
    ["vacío", {}, false],
    ["inicio igual al fin", { horaDesde: 9, horaHasta: 9 }, false],
    ["inicio posterior al fin", { horaDesde: 20, horaHasta: 9 }, false],
    ["hora fuera del día", { horaHasta: 24 }, false],
    ["hora negativa", { horaDesde: -1 }, false],
    ["hora con decimales", { horaDesde: 9.5 }, false],
    ["0 días", { diasEntreAvisos: 0 }, false],
    ["91 días", { diasEntreAvisos: 91 }, false],
    ["texto en vez de número", { horaDesde: "9" }, false],
    ["campo desconocido", { horaDesde: 9, soloHabiles: true }, false],
  ];
  for (const [nombre, entrada, valido] of casos) test(nombre, () => assert.equal(ajustesDeAvisosSchema.safeParse(entrada).success, valido));
});
