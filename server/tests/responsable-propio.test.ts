import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { puedeSerPropio } from "../../client/src/features/alumnos/responsablePropio";

// "Responsable de sí mismo" es para que el alumno tenga su propio acceso: se ofrece con la fecha de nacimiento sin cargar
// (null) o de 18 años o más. La edad nunca depende del curso ni de su nivel.
describe("puedeSerPropio", () => {
  test("sin fecha cargada todavía se ofrece (se pedirá al elegirla)", () => assert.equal(puedeSerPropio(null), true));
  test("un menor no", () => assert.equal(puedeSerPropio(17), false));
  test("a los 18 sí", () => assert.equal(puedeSerPropio(18), true));
  test("un adulto sí", () => assert.equal(puedeSerPropio(40), true));
  test("un niño no", () => assert.equal(puedeSerPropio(2), false));
});
