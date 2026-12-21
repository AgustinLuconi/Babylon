import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { enumerar } from "../src/modules/agente/agente.herramientas.equipo";
import { pideUnaAccion, preguntaComoUsar } from "../src/modules/agente/agente.intencion";
import { conElAnioMasCercano } from "../src/modules/agente/agente.formato";

// Consultas: no ofrecen las herramientas de acción. Pedidos: sí.
const CONSULTAS = [
  "¿cuántos alumnos hay?",
  "notas de Tomás",
  "¿cómo está Lucía?",
  "qué cursos hay",
  "asistencia de Kids 1",
  "¿cuánto debe Tomás?",
  "¿Cuándo vence la cuota de Sofía?",
  "resumen de cobros del mes",
  "horario de Kids 2",
  "¿quién faltó ayer?",
  "¿cuántos ausentes hubo en Teens A1?",
  "¿Tomasav pagó noviembre?",
  "hola",
  "¿publicaron las notas de Juan?",
  "observaciones de Zoe",
  "¿cuál es la dirección del instituto?",
  "cuáles son mis cursos",
  "¿qué alumnos están presentes hoy?",
  "¿cuánto cobraron este mes?",
  "¿cuántos cobros hubo en noviembre?",
  "¿inscribieron a Zoe?",
  "¿cargaron las notas de Kids 1?",
  "¿mandaron el mensaje a la familia de Luna?",
  "¿quién faltó ayer en Pruebaav Kids?",
];
const PEDIDOS = [
  "cobrale octubre a Tomás en efectivo",
  "Cobrá noviembre de Tomás, en efectivo",
  "Tomasav pagó noviembre",
  "registrá el pago de Zoe",
  "inscribí a Zoe en Kids 1",
  "Anotá a Amparo en Teens A1",
  "mandale un mensaje a la mamá de Tomás",
  "escribile a la familia de Tomás",
  "avisale al instituto que Sofía no va el viernes",
  "Mandale un mensaje al instituto: Sofía no va el viernes",
  "decile a la familia que hay reunión",
  "dejale una observación de comportamiento a Juan",
  "tomá asistencia de Kids 1, faltó Juan",
  "Kids 1: todos presentes menos Ana",
  "justificá la falta de Ana",
  "creá un examen para el viernes",
  "cargá las notas",
  "publicá las notas",
  "hoy no hubo clase",
  "Marcá sin clases el viernes",
  "creale cuenta a Nadia Sosa",
  "Creale una cuenta a Sincuenta",
  "dale acceso a la mamá de Zoe",
  "AGREGÁ UNA OBSERVACIÓN",
  "ponele un 8 a Tomás",
  "necesito que le cobren a Tomás octubre",
  "hay que inscribirla en Kids 1",
  "quiero mandarle un mensaje a la familia de Luna",
  "¿me cobrás la cuota de Tomás?",
  "que le cobre octubre a Tomás",
  "necesito que le avisen a la familia de Luna",
  "Cobrame la de Zoe",
  "tengo que cargar las notas de Teens",
  "quiero publicar las notas",
  "por favor justificale la falta a Ana",
  "tomale asistencia a Kids 1",
  "creá una cuenta para Nadia",
  "necesito crear un examen para el viernes",
  "anotame a Zoe en Kids 1",
  "escribile a los padres de Luna",
];

describe("pideUnaAccion", () => {
  for (const c of CONSULTAS) test(`consulta: «${c}» no pide una acción`, () => assert.equal(pideUnaAccion([c]), false));
  for (const p of PEDIDOS) test(`pedido: «${p}» pide una acción`, () => assert.equal(pideUnaAccion([p]), true));

  test("un seguimiento: el pedido venía en un mensaje anterior (el actual primero)", () => {
    assert.equal(pideUnaAccion(["nadia sosa", "Inscribí a Amparo en Teens A1"]), true);
  });
  test("solo se miran los últimos 3 mensajes", () => {
    assert.equal(pideUnaAccion(["a", "b", "c", "cobrale octubre"]), false);
    assert.equal(pideUnaAccion(["a", "b", "cobrale octubre"]), true);
  });
  test("sin mensajes no hay pedido", () => assert.equal(pideUnaAccion([]), false));
});

describe("enumerar", () => {
  test("A, A y B, A, B y C", () => {
    assert.equal(enumerar([]), "");
    assert.equal(enumerar(["A"]), "A");
    assert.equal(enumerar(["A", "B"]), "A y B");
    assert.equal(enumerar(["A", "B", "C"]), "A, B y C");
  });
});

describe("preguntaComoUsar: cómo se usa el sistema (tutorial) o un dato de un alumno", () => {
  test("las preguntas de uso se reconocen", () => {
    for (const q of ["¿Cómo veo las notas?", "como veo las cuotas", "¿Dónde cargo la asistencia?", "¿Cómo se publican las notas?", "cómo puedo escribirle a la administración",
      "¿Cómo hago para inscribir a un alumno?", "Mostrame cómo cargar el calendario", "quiero ver el tutorial de cuotas", "¿Cómo tengo que registrar un pago?"]) {
      assert.equal(preguntaComoUsar(q), true, q);
    }
  });
  test("las consultas sobre un alumno, los saludos y los pedidos no", () => {
    for (const q of ["¿Cómo le va a Lunaav?", "¿Cómo está Tomasav?", "¿Cómo anda Lucía?", "¿Cuánto debe Tomás?", "¿Qué notas tiene Luna?", "¿Cómo pago la cuota?",
      "Cobrale a Tomasav octubre en efectivo", "hola, ¿cómo estás?", "¿Cómo veniste hoy?"]) {
      assert.equal(preguntaComoUsar(q), false, q);
    }
  });
});

describe("conElAnioMasCercano: el año de una fecha dicha sin año lo elige el servidor", () => {
  const HOY = "2026-12-21";
  test("corrige el año que inventó el modelo", () => {
    assert.equal(conElAnioMasCercano("2025-11-24", "Creá una evaluación Unit 4 test para Pruebaav Kids el 24/11", HOY), "2026-11-24");
    assert.equal(conElAnioMasCercano("2024-11-24", "examen el 24 de noviembre", HOY), "2026-11-24");
    // En diciembre, enero es el que viene; en enero, diciembre es el que pasó.
    assert.equal(conElAnioMasCercano("2026-01-10", "examen el 10/01", HOY), "2027-01-10");
    assert.equal(conElAnioMasCercano("2027-12-24", "faltó el 24/12", "2027-01-05"), "2026-12-24");
  });
  test("lo deja como vino si la persona dijo el año o la fecha no es la que dijo", () => {
    assert.equal(conElAnioMasCercano("2025-11-24", "el 24/11/2025", HOY), "2025-11-24");
    assert.equal(conElAnioMasCercano("2025-11-24", "el 24/11/25", HOY), "2025-11-24");
    assert.equal(conElAnioMasCercano("2025-11-24", "el 24 de noviembre de 2025", HOY), "2025-11-24");
    assert.equal(conElAnioMasCercano("2025-11-20", "el 24/11", HOY), "2025-11-20");
    assert.equal(conElAnioMasCercano("", "el 24/11", HOY), "");
    assert.equal(conElAnioMasCercano("24/11", "el 24/11", HOY), "24/11");
  });
});
