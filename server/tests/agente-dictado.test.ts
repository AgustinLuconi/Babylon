import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { notaSaleDeLaPregunta, saleDeLaPregunta } from "../src/modules/agente/agente.formato";

describe("lo dictado sale de la pregunta", () => {
  test("palabras de la pregunta, sin importar tildes, mayúsculas ni puntuación", () => {
    assert.equal(saleDeLaPregunta("Faringitis", "el motivo es faringitis."), true);
    assert.equal(saleDeLaPregunta("Participa mucho en clase", "Anotá que PARTICIPA mucho en clase, ¿dale?"), true);
    assert.equal(saleDeLaPregunta("médico", "fue al medico"), true);
  });
  test("lo inventado no sale", () => {
    assert.equal(saleDeLaPregunta("falta", "Faltó Luna el 17/12"), false);
    assert.equal(saleDeLaPregunta("gripe", "Faltó Luna el 17/12"), false);
  });
  test("una palabra distinta por cada 6 y un plural o error de una letra en palabras largas", () => {
    assert.equal(saleDeLaPregunta("tuvo fiebre alta y dolor de cabeza fuerte ayer", "tuvo fiebre alta y dolor de cabeza fuerte"), true); // 1 de 7 palabras de 3+
    assert.equal(saleDeLaPregunta("tuvo fiebre alta", "tuvo fiebre"), false); // 1 de 3
    assert.equal(saleDeLaPregunta("problemas respiratorios", "tuvo problema respiratorio"), true);
    assert.equal(saleDeLaPregunta("gato", "gatos"), false);
  });
  test("sin palabras de 3 letras o más no hay nada que comprobar", () => {
    assert.equal(saleDeLaPregunta("", "hola"), true);
    assert.equal(saleDeLaPregunta("a b", "hola"), true);
  });
  test("las notas aparecen como número", () => {
    assert.equal(notaSaleDeLaPregunta("9", "Luna sacó 9"), true);
    assert.equal(notaSaleDeLaPregunta("7,5", "Tomás 7.5"), true);
    assert.equal(notaSaleDeLaPregunta("7.5", "Tomás 7,5"), true);
    assert.equal(notaSaleDeLaPregunta("8", "Luna sacó 9"), false);
    assert.equal(notaSaleDeLaPregunta("diez", "Luna diez"), false);
  });
});
