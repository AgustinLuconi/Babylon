import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { claveDeNombre, COLORES_DE_NIVEL, validarOrden } from "../src/modules/niveles/nivel.reglas";

describe("claveDeNombre (comparar nombres de nivel sin mirar mayúsculas, tildes ni espacios de más)", () => {
  test("espacios de más y mayúsculas dan la misma clave", () => assert.equal(claveDeNombre("  Teens  A1 "), claveDeNombre("TEÉNS a1")));
  test("quita las tildes y pasa a minúsculas", () => assert.equal(claveDeNombre("Cámbridge"), "cambridge"));
  test("conserva los números y las letras sueltas", () => assert.equal(claveDeNombre("Adults B2"), "adults b2"));
  test("dos nombres distintos dan claves distintas", () => assert.notEqual(claveDeNombre("Teens A1"), claveDeNombre("Teens A2")));
});

describe("validarOrden (el orden nuevo es exactamente una permutación de los niveles que existen)", () => {
  test("una permutación válida no tiene error", () => assert.equal(validarOrden(["a", "b"], ["b", "a"]), null));
  test("el mismo orden tampoco", () => assert.equal(validarOrden(["a", "b", "c"], ["a", "b", "c"]), null));
  test("con un id de menos avisa cuáles faltan", () => assert.match(validarOrden(["a"], ["a", "b"]) ?? "", /faltan/i));
  test("con un id inventado avisa que no existe", () => assert.match(validarOrden(["a", "b", "c"], ["a", "b"]) ?? "", /no existen/i));
  test("con un id repetido avisa los repetidos", () => assert.match(validarOrden(["a", "a"], ["a", "b"]) ?? "", /repetidos/i));
  test("sin ningún nivel y sin ids no hay error", () => assert.equal(validarOrden([], []), null));
});

describe("COLORES_DE_NIVEL", () => {
  test("la paleta tiene los 8 colores acordados, sin rojo ni verde", () => {
    assert.deepEqual([...COLORES_DE_NIVEL], ["celeste", "violeta", "naranja", "ambar", "rosa", "turquesa", "indigo", "pizarra"]);
    assert.ok(!COLORES_DE_NIVEL.includes("rojo" as never) && !COLORES_DE_NIVEL.includes("verde" as never));
  });
});
