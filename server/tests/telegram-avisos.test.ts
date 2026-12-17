// cubre: telegram
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { avisoRepetido, claveDeAlerta, claveDeNotas, enumerar, textoDelAviso } from "../src/modules/telegram/telegram.avisos.reglas";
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
  test("deuda: singular, plural y adulto que estudia solo", () => {
    assert.equal(textoDelAviso("deuda", "Ana", [{ alumno: "Luna", propio: false, curso: null, nivel: 1 }]), "Hola Ana. Luna tiene 1 cuota vencida. Podés ver el detalle en la app.");
    assert.equal(textoDelAviso("deuda", "Ana", [{ alumno: "Ana", propio: true, curso: null, nivel: 2 }]), "Hola Ana. Tenés 2 cuotas vencidas. Podés ver el detalle en la app.");
  });
  test("faltas con curso", () => {
    assert.equal(textoDelAviso("faltas", "Ana", [{ alumno: "Tomás", propio: false, curso: "Kids 1", nivel: 3 }]), "Hola Ana. Tomás faltó a 3 clases seguidas en Kids 1. Podés ver el detalle en la app.");
  });
  test("notas: de los hijos y propias", () => {
    assert.equal(textoDelAviso("notas", "Ana", [{ alumno: "Luna", propio: false, curso: null, nivel: 0 }, { alumno: "Tomás", propio: false, curso: null, nivel: 0 }]), "Hola Ana. Hay notas nuevas de Luna y Tomás. Podés verlas en la app.");
    assert.equal(textoDelAviso("notas", "Ana", [{ alumno: "Ana", propio: true, curso: null, nivel: 0 }]), "Hola Ana. Hay notas nuevas tuyas. Podés verlas en la app.");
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
