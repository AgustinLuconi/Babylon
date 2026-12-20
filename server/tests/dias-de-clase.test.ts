import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as servidor from "../src/modules/cursos/curso.diasDeClase";
import * as cliente from "../../client/src/features/cursos/diasDeClase";
import { CASOS_FUERA_DE_HORARIO } from "./casos-dias-de-clase";

for (const [nombre, copia] of [["server", servidor], ["client", cliente]] as const) {
  describe(`motivoFueraDeHorario (${nombre})`, () => {
    for (const [caso, fecha, dias, esperado] of CASOS_FUERA_DE_HORARIO) {
      test(caso, () => assert.equal(copia.motivoFueraDeHorario(fecha, dias, "Pruebaav Kids"), esperado));
    }
    test("sin nombre dice «El curso»", () => assert.equal(copia.motivoFueraDeHorario("2026-12-21", ["martes"]), "El curso no tiene clase los lunes. Sus días son martes."));
    test("el día sale del día calendario, no de la hora local", () => {
      assert.equal(copia.diaDeLaSemana("2026-12-21"), "lunes");
      assert.equal(copia.diaDeLaSemana("2026-12-27"), "domingo");
    });
  });
}
