import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { contarFamiliasConAviso, textoDeFamiliasAvisadas } from "../src/modules/acciones/accion.profesor.reglas";

describe("familias que reciben el aviso de notas", () => {
  const alumnos = [
    { id: "a1", padreId: "p1" },
    { id: "a2", padreId: "p1" },
    { id: "a3", padreId: "p2" },
    { id: "a4", padreId: "p3" },
    { id: "a5" },
  ];
  it("cuenta responsables distintos con cuenta activa, no alumnos", () => {
    assert.equal(contarFamiliasConAviso(alumnos, ["a1", "a2", "a3"], new Set(["p1", "p2"])), 2);
  });
  it("solo los alumnos que reciben el aviso y solo responsables con cuenta", () => {
    assert.equal(contarFamiliasConAviso(alumnos, ["a1", "a4", "a5"], new Set(["p1"])), 1);
    assert.equal(contarFamiliasConAviso(alumnos, ["a1", "a2"], new Set()), 0);
  });
  it("los textos", () => {
    assert.equal(textoDeFamiliasAvisadas(1, false), "Se le avisa a 1 familia.");
    assert.equal(textoDeFamiliasAvisadas(2, false), "Se les avisa a 2 familias.");
    assert.equal(textoDeFamiliasAvisadas(2, true), "Se les avisó a 2 familias.");
    assert.equal(textoDeFamiliasAvisadas(0, false), "Ninguna familia tiene cuenta todavía: lo verán al entrar a la app.");
  });
});
