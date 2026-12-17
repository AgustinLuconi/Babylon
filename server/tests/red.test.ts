// cubre: telegram
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ajustesDeRed, MS_POR_INTENTO_DE_CONEXION } from "../src/core/red";

describe("ajustes de red", () => {
  test("por defecto: 10 s por intento y selección automática encendida", () => {
    assert.deepEqual(ajustesDeRed({}), { msPorIntento: MS_POR_INTENTO_DE_CONEXION, autoseleccion: true });
    assert.equal(MS_POR_INTENTO_DE_CONEXION, 10_000);
    assert.equal(ajustesDeRed({ RED_SIN_AUTOSELECCION_DE_FAMILIA: "no" }).autoseleccion, true);
  });
  test("«si» la apaga en desarrollo", () => {
    assert.equal(ajustesDeRed({ RED_SIN_AUTOSELECCION_DE_FAMILIA: "si" }).autoseleccion, false);
    assert.equal(ajustesDeRed({ RED_SIN_AUTOSELECCION_DE_FAMILIA: " SI ", NODE_ENV: "development" }).autoseleccion, false);
  });
  test("en producción «si» no se acepta (no se ignora en silencio) y un valor raro tampoco", () => {
    assert.throws(() => ajustesDeRed({ RED_SIN_AUTOSELECCION_DE_FAMILIA: "si", NODE_ENV: "production" }), /solo para desarrollo/);
    assert.throws(() => ajustesDeRed({ RED_SIN_AUTOSELECCION_DE_FAMILIA: "quizás" }), /"si" o "no"/);
    assert.equal(ajustesDeRed({ RED_SIN_AUTOSELECCION_DE_FAMILIA: "no", NODE_ENV: "production" }).autoseleccion, true);
  });
});
