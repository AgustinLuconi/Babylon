import { test } from "node:test";
import assert from "node:assert/strict";
import { mesesDeLaPregunta, porcentajeDeCursosAlDia, resumenDeDeudaPorCurso } from "../src/modules/agente/agente.herramientas.equipo";

// 20/12/2026 al mediodía de Argentina.
const ahora = new Date("2026-12-20T15:00:00.000Z");
const meses = (q: string) => mesesDeLaPregunta(q, ahora).map((m) => `${m.anio}-${m.mes}`);

test("mesesDeLaPregunta: este mes y el pasado", () => {
  assert.deepEqual(meses("¿cuánto se cobró este mes comparado con el mes pasado?"), ["2026-12", "2026-11"]);
});
test("mesesDeLaPregunta: «recaudación del mes» es el actual", () => {
  assert.deepEqual(meses("Armame un resumen: alumnos, recaudación del mes y deuda vencida"), ["2026-12"]);
});
test("mesesDeLaPregunta: nombre de mes con y sin año", () => {
  assert.deepEqual(meses("¿cuánto se cobró en octubre?"), ["2026-10"]);
  assert.deepEqual(meses("¿y en marzo de 2025?"), ["2025-3"]);
  assert.deepEqual(meses("comparame setiembre con octubre"), ["2026-9", "2026-10"]);
});
test("mesesDeLaPregunta: sin mes dicho, vacío", () => {
  assert.deepEqual(meses("¿cuánta deuda vencida hay?"), []);
});
test("porcentaje y resumen de cursos al día", () => {
  const fila = (curso: string, conDeuda: number) => ({ curso, cantidadAlumnos: 4, cantidadAlDia: 4 - conDeuda, cantidadConDeuda: conDeuda, porcentajeAlDia: 0, total: conDeuda * 1000 });
  const filas = [fila("A", 2), fila("B", 0), fila("C", 0), fila("D", 0)];
  assert.equal(porcentajeDeCursosAlDia(filas), 75);
  assert.match(resumenDeDeudaPorCurso(filas), /3 de 4 cursos \(75%\) tienen a todos sus alumnos al día\./);
  assert.equal(porcentajeDeCursosAlDia([]), 0);
});
test("resumen_cobros_mes: «este mes comparado con el mes pasado» compara diciembre con noviembre aunque el modelo pida «mes pasado»", async () => {
  const { ejecutarHerramienta } = await import("../src/modules/agente/agente.herramientas");
  const { HERRAMIENTAS } = await import("../src/modules/agente/agente.herramientas.catalogo");
  const pago = (dia: string, monto: number) => ({ fechaPago: new Date(`${dia}T12:00:00.000Z`), monto });
  const lecturas = { ahora: () => ahora, cobros: async () => ({ cuotas: [], pagos: [pago("2026-12-05", 30000), pago("2026-11-08", 10000)] }) } as never;
  const ctx = { canal: "telegram", rol: "secretario", usuarioId: "u", alumnos: [], pregunta: "¿Cuánto se cobró este mes comparado con el mes pasado?" } as never;
  const r = await ejecutarHerramienta(HERRAMIENTAS, ctx, "resumen_cobros_mes", '{"mes":"mes pasado","comparar":"si"}', lecturas);
  const d = JSON.parse(r.contenido);
  assert.equal(d.mes, "diciembre 2026");
  assert.equal(d.totalCobradoEnElMes, "$30.000");
  assert.equal(d.mesAnterior.mes, "noviembre 2026");
  assert.equal(d.mesAnterior.totalCobradoEnElMes, "$10.000");
});
test("mesesDeLaPregunta: en números y el mes que viene", () => {
  assert.deepEqual(meses("¿cuánto se cobró en 2027-01?"), ["2027-1"]);
  assert.deepEqual(meses("cobros de 11/2025"), ["2025-11"]);
  assert.deepEqual(meses("¿y el mes que viene?"), ["2027-1"]);
  assert.deepEqual(meses("tengo 25/2026 cosas"), []);
});
