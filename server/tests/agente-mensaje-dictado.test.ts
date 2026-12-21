import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { datosNuevosDelMensaje, fechaDichaEnLaPregunta, limpiarMensajeDictado, textoDelMensajeDictado, ultimoDiaConClases } from "../src/modules/agente/agente.formato";
import { textoSinNotasDeCierre } from "../src/modules/agente/agente.acciones.profesor.reglas";

describe("limpiarMensajeDictado", () => {
  test("saca el envoltorio del pedido", () => {
    assert.equal(limpiarMensajeDictado("Avisar al instituto que Tomasav mañana falta"), "Tomasav mañana falta.");
    assert.equal(limpiarMensajeDictado("avisale al instituto que Tomasav mañana falta"), "Tomasav mañana falta.");
    assert.equal(limpiarMensajeDictado("avisá al instituto que Tomasav mañana falta"), "Tomasav mañana falta.");
    assert.equal(limpiarMensajeDictado("decile a la familia de Tomasav que mañana no hay clase"), "Mañana no hay clase.");
    assert.equal(limpiarMensajeDictado("Decile a los padres de Tomás Pérez que mañana no hay clase"), "Mañana no hay clase.");
    assert.equal(limpiarMensajeDictado("mandale un mensaje a la secretaría diciendo que Luna llega tarde"), "Luna llega tarde.");
    assert.equal(limpiarMensajeDictado("Avisale a la administración: Tomasav falta"), "Tomasav falta.");
  });
  test("sin destinatario", () => {
    assert.equal(limpiarMensajeDictado("Avisale que Tomasav mañana falta"), "Tomasav mañana falta.");
    assert.equal(limpiarMensajeDictado("contale que no hay clase mañana"), "No hay clase mañana.");
  });
  test("un texto sin envoltorio solo queda con mayúscula y punto", () => {
    assert.equal(limpiarMensajeDictado("Tomasav mañana falta"), "Tomasav mañana falta.");
    assert.equal(limpiarMensajeDictado("tomasav mañana falta."), "Tomasav mañana falta.");
    assert.equal(limpiarMensajeDictado("¿Mañana hay clase?"), "¿Mañana hay clase?");
    assert.equal(limpiarMensajeDictado("Gracias por todo!"), "Gracias por todo!");
  });
  test("un envoltorio sin contenido queda como estaba", () => {
    assert.equal(limpiarMensajeDictado("avisale al instituto"), "avisale al instituto");
    assert.equal(limpiarMensajeDictado("avisale al instituto que falta"), "avisale al instituto que falta");
  });
  test("no toca lo que no es un pedido", () => {
    assert.equal(limpiarMensajeDictado("Avisaron del banco que no hay plata"), "Avisaron del banco que no hay plata.");
    assert.equal(limpiarMensajeDictado("Decían que mañana llueve"), "Decían que mañana llueve.");
  });
  test("«de X» sin «que» no se adivina", () => {
    assert.equal(limpiarMensajeDictado("decile a la familia de Tomasav mañana no hay clase"), "Decile a la familia de Tomasav mañana no hay clase.");
  });
});

describe("fechaDichaEnLaPregunta", () => {
  test("formas de decir una fecha", () => {
    for (const q of ["justificá la falta de ayer", "faltó el 17/12", "el 7/12", "del 2026-12-17", "faltó el lunes", "el 17 de diciembre", "el 17", "hoy faltó", "anteayer"]) assert.equal(fechaDichaEnLaPregunta(q), true, q);
  });
  test("sin fecha", () => {
    for (const q of ["justificá la falta de Tomasav, estaba enfermo", "justificale la falta, tenía fiebre"]) assert.equal(fechaDichaEnLaPregunta(q), false, q);
  });
});

describe("último día con clases", () => {
  test("el último día con clases anterior a hoy", () => {
    const sin = (f: string) => (f > "2026-11-30" ? "Fuera del ciclo lectivo" : f === "2026-11-30" ? "Feriado" : null);
    assert.equal(ultimoDiaConClases("2026-12-20", sin), "2026-11-29");
    assert.equal(ultimoDiaConClases("2026-12-20", () => "x"), null);
    assert.equal(ultimoDiaConClases("2026-12-20", () => "x", 5), null);
  });
});

describe("textoSinNotasDeCierre", () => {
  test("ofrece las evaluaciones en borrador", () => {
    assert.equal(textoSinNotasDeCierre("noviembre", "Pruebaav Kids", ["Unit 4 test"], true), "No hay notas de cierre de noviembre en borrador en Pruebaav Kids. En borrador: «Unit 4 test». ¿Publico esa?");
    assert.equal(textoSinNotasDeCierre("noviembre", "K", ["A", "B", "C", "D"], true), "No hay notas de cierre de noviembre en borrador en K. En borrador: «A», «B», «C». ¿Publico alguna?");
  });
  test("sin nada para publicar", () => {
    assert.equal(textoSinNotasDeCierre("julio", "Pruebaav Kids", [], true), "No hay nada para publicar en Pruebaav Kids: no hay notas de cierre de julio en borrador y las evaluaciones ya están publicadas.");
    assert.equal(textoSinNotasDeCierre("julio", "Pruebaav Kids", [], false), "No hay nada para publicar en Pruebaav Kids: no hay notas de cierre de julio en borrador y no hay evaluaciones en borrador.");
  });
});

describe("datosNuevosDelMensaje", () => {
  const aviso = "avisale al instituto que Tomasav mañana falta";
  test("redactar sin sumar datos pasa", () => {
    assert.deepEqual(datosNuevosDelMensaje("Hola, les aviso que Tomasav mañana va a faltar.", aviso), []);
    assert.deepEqual(datosNuevosDelMensaje("Hola, les avisamos que mañana no hay clase.", "decile a la familia de Tomasav que mañana no hay clase"), []);
    assert.deepEqual(datosNuevosDelMensaje("Tomasav mañana va a faltar porque tiene turno con el médico.", "avisale al instituto que Tomasav mañana falta porque tiene turno con el medico"), []);
  });
  test("un motivo, un día, una hora o un nombre inventados no pasan", () => {
    assert.deepEqual(datosNuevosDelMensaje("Hola, les aviso que Tomasav mañana va a faltar porque está enfermo.", aviso), ["enfermo"]);
    assert.deepEqual(datosNuevosDelMensaje("Hola, les aviso que Tomasav va a faltar el martes.", aviso), ["martes"]);
    assert.ok(datosNuevosDelMensaje("Tomasav mañana va a faltar a las 18:30.", aviso).some((x) => x.startsWith("18:30")));
    assert.deepEqual(datosNuevosDelMensaje("Hola, les aviso que Tomás mañana va a faltar.", aviso), ["tomas"]);
  });
  test("la redacción normal (verbos, saludos, conectores) queda libre", () => {
    assert.deepEqual(datosNuevosDelMensaje("Hola, quería avisarles que Tomasav no podrá asistir mañana a clase.", aviso), []);
    assert.deepEqual(datosNuevosDelMensaje("Buenas, les comento que mañana Tomasav no va a ir a clase. Saludos.", aviso), []);
    assert.deepEqual(datosNuevosDelMensaje("Hola, les aviso que Tomasav mañana no va a asistir porque tiene turno con el médico. Gracias.", "avisale al instituto que Tomasav mañana no va porque tiene turno con el medico"), []);
    assert.deepEqual(datosNuevosDelMensaje("Hola, les informamos que mañana no habrá clases. Saludos, Babylon.", "decile a la familia que mañana no hay clase"), []);
  });
  test("un nombre propio, un día, una hora o un motivo que no dijo la persona no pasan", () => {
    const sinNombrar = "decile a la familia que mañana no hay clase";
    assert.deepEqual(datosNuevosDelMensaje("Hola, les informamos que mañana no habrá clase de Pruebaav Kids.", sinNombrar), ["pruebaav", "kids"]);
    assert.deepEqual(datosNuevosDelMensaje("Hola, les aviso que Tomasav va a faltar el martes.", "avisale que Tomasav mañana falta"), ["martes"]);
    assert.ok(datosNuevosDelMensaje("Hola, Tomasav falta a las 18:30.", "avisale que Tomasav falta").some((x) => x.startsWith("18:30")));
    assert.deepEqual(datosNuevosDelMensaje("Hola, les aviso que Tomasav no va porque está enfermo.", "avisale que Tomasav no va"), ["enfermo"]);
    assert.deepEqual(datosNuevosDelMensaje("Les aviso que Tomasav mañana falta ya que tiene fiebre alta. Gracias.", aviso), ["fiebre", "alta"]);
    assert.deepEqual(datosNuevosDelMensaje("Hola, les aviso que Tomasav falta el próximo lunes.", "avisale que Tomasav falta"), ["lunes"]);
  });
  test("una hora o fecha dicha por la persona pasa", () => {
    assert.deepEqual(datosNuevosDelMensaje("Hola, Tomasav llega a las 18:30.", "avisale al instituto que Tomasav llega a las 18:30"), []);
    assert.deepEqual(datosNuevosDelMensaje("Hola, Tomasav falta el 25/11.", "avisale que Tomasav falta el 25/11"), []);
  });
});

describe("textoDelMensajeDictado", () => {
  test("el texto del modelo sin datos nuevos se usa cerrado", () => {
    assert.deepEqual(textoDelMensajeDictado("Hola, les aviso que Tomasav mañana va a faltar", "avisale al instituto que Tomasav mañana falta"), { texto: "Hola, les aviso que Tomasav mañana va a faltar." });
  });
  test("con datos nuevos sale la limpieza fija del pedido", () => {
    assert.deepEqual(textoDelMensajeDictado("Tomasav falta porque está enfermo.", "avisale al instituto que Tomasav mañana falta"), { texto: "Tomasav mañana falta." });
  });
  test("sin contenido en el pedido se pregunta", () => {
    assert.deepEqual(textoDelMensajeDictado("Hola, no va porque está enfermo.", "avisale al instituto"), { decir: "¿Qué querés que diga el mensaje?" });
  });
  test("sin pregunta (scripts) se usa el texto tal cual", () => {
    assert.deepEqual(textoDelMensajeDictado("avisale que Luna llega tarde", undefined), { texto: "Luna llega tarde." });
  });
});
