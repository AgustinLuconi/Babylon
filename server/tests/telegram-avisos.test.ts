// cubre: telegram
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { avisoRepetido, claveDeAlerta, claveDeNotas, enumerar, textoDelAviso } from "../src/modules/telegram/telegram.avisos.reglas";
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
});
