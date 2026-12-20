import { test } from "node:test";
import assert from "node:assert/strict";
import { escritoSeguido } from "../src/modules/agente/agente.acciones.instituto";

test("escritoSeguido: palabras juntas y en orden, sin tildes ni mayúsculas", () => {
  const msgs = ["Inscribí a Zoeav Pruebaav en Pruebaav Kids, responsable Pruebaav padre"];
  assert.equal(escritoSeguido("Zoeav Pruebaav", msgs), true);
  assert.equal(escritoSeguido("Pruebaav Zoeav", msgs), false);
  assert.equal(escritoSeguido("josé  pérez", ["inscribí a JOSE PEREZ"]), true);
  assert.equal(escritoSeguido("Ana", ["Anabela Gómez"]), false);
  assert.equal(escritoSeguido("", msgs), false);
});
