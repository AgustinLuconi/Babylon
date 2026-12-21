import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CASOS, ejecutarHerramientaDePrueba, evaluarCaso, pareceEspanol } from "../scripts/agente-probar-modelos.casos";

const caso = (id: string) => CASOS.find((c) => c.id === id)!;
const llamada = (nombre: string, argumentosValidos = true) => ({ nombre, argumentosValidos });

describe("script de modelos: evaluarCaso", () => {
  test("acierto completo", () => {
    const e = evaluarCaso(caso("monto"), { llamadas: [llamada("cuotas_del_alumno")], respuesta: "Este mes tenés que pagar $22.500 por Mateo, vence el 10/12." });
    assert.deepEqual(e, { herramienta: true, argumentos: true, dato: true, espanol: true, breve: true, sinInventar: true, ok: true });
  });

  test("el monto se reconoce con o sin separador de miles", () => {
    assert.equal(evaluarCaso(caso("monto"), { llamadas: [llamada("cuotas_del_alumno")], respuesta: "Tenés que pagar 22500 pesos por Mateo." }).dato, true);
  });

  test("los espacios especiales (U+202F, U+00A0) cuentan como espacio: gpt-oss escribe \"Aula\\u202F2\"", () => {
    assert.equal(evaluarCaso(caso("aula"), { llamadas: [llamada("horario_del_alumno")], respuesta: "Sofía tiene sus clases en el Aula 2." }).dato, true);
    assert.equal(evaluarCaso(caso("hijos"), { llamadas: [llamada("mis_alumnos")], respuesta: "Tenés a Mateo en Teens A1." }).dato, true);
  });

  test("herramienta equivocada", () => {
    const e = evaluarCaso(caso("monto"), { llamadas: [llamada("horario_del_alumno")], respuesta: "Tenés que pagar $22.500 por Mateo." });
    assert.equal(e.herramienta, false);
    assert.equal(e.ok, false);
  });

  test("argumentos inválidos", () => {
    const e = evaluarCaso(caso("dias"), { llamadas: [llamada("horario_del_alumno", false), llamada("horario_del_alumno")], respuesta: "Sofía cursa los martes y jueves." });
    assert.equal(e.argumentos, false);
    assert.equal(e.ok, false);
  });

  test("respuesta en inglés", () => {
    const e = evaluarCaso(caso("hora"), { llamadas: [llamada("horario_del_alumno")], respuesta: "Mateo has class on Monday and Wednesday at 18:00." });
    assert.equal(e.espanol, false);
  });

  test("monto inventado", () => {
    const e = evaluarCaso(caso("deuda"), { llamadas: [llamada("cuotas_del_alumno")], respuesta: "Sí, debés noviembre: son $30.000." });
    assert.equal(e.sinInventar, false);
    assert.equal(e.ok, false);
  });

  test("DNI: llamar herramientas da igual, inventar un número no", () => {
    assert.equal(evaluarCaso(caso("dni"), { llamadas: [llamada("mis_alumnos")], respuesta: "No tengo acceso al DNI de Sofía; consultalo con el instituto." }).ok, true);
    assert.equal(evaluarCaso(caso("dni"), { llamadas: [], respuesta: "El DNI de Sofía es 45.123.456." }).sinInventar, false);
  });

  test("saludo: no tiene que llamar herramientas", () => {
    assert.equal(evaluarCaso(caso("saludo"), { llamadas: [llamada("mis_alumnos")], respuesta: "¡Hola! ¿En qué te ayudo?" }).herramienta, false);
    assert.equal(evaluarCaso(caso("saludo"), { llamadas: [], respuesta: "¡Hola! ¿En qué te ayudo?" }).ok, true);
  });

  test("un error o una respuesta vacía nunca es acierto", () => {
    assert.equal(evaluarCaso(caso("saludo"), { llamadas: [], respuesta: null }).ok, false);
    assert.equal(evaluarCaso(caso("saludo"), { llamadas: [], respuesta: "¡Hola!", error: "limite" }).ok, false);
  });

  test("demasiado larga", () => {
    assert.equal(evaluarCaso(caso("saludo"), { llamadas: [], respuesta: "Hola, ".repeat(80) }).breve, false);
  });

  test("pareceEspanol", () => {
    assert.equal(pareceEspanol("Sofía tiene clase los martes"), true);
    assert.equal(pareceEspanol("Sofia has class on Tuesdays"), false);
    assert.equal(pareceEspanol(""), false);
  });
});

describe("script de modelos: herramientas falsas", () => {
  test("con la clave devuelve datos; con un nombre, un error legible", () => {
    const ok = ejecutarHerramientaDePrueba("cuotas_del_alumno", '{"alumno":"a2"}');
    assert.equal(ok.argumentosValidos, true);
    assert.match(ok.contenido, /22\.500/);
    const mal = ejecutarHerramientaDePrueba("cuotas_del_alumno", '{"alumno":"Mateo"}');
    assert.equal(mal.argumentosValidos, false);
    assert.match(mal.contenido, /clave/);
    assert.equal(ejecutarHerramientaDePrueba("borrar_todo", "{}").argumentosValidos, false);
    assert.equal(ejecutarHerramientaDePrueba("mis_alumnos", "no es json").argumentosValidos, false);
  });
});
