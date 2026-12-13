import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cantidadesDeHerramientas, datosEnTexto, pareceSobreAlumno, verificarRespuesta } from "../src/modules/agente/agente.verificador";

const CUOTAS = '{"alumno":"a1","cantidadVencidas":1,"cantidadPagadas":1,"totalVencido":"$25.000","cuotas":[{"mes":"noviembre 2026","estado":"vencida","monto":"$25.000","vence":"10/11"},{"mes":"octubre 2026","estado":"pagada","monto":"$25.000","vence":"10/10","pagada":"06/10"}]}';
const HORARIO = '{"alumno":"a2","curso":"Teens A1","nivel":"Teens A1","aula":"Aula 4","clases":["lunes 18:00 a 19:30","miércoles 18:00 a 19:30"]}';
const CONTEXTO = "Hoy es viernes 11/12/2026. Alumnos a cargo: a1 Sofía, a2 Mateo.";

describe("datosEnTexto", () => {
  test("montos, horas, fechas, aulas y cantidades, con sus formas de escribirse", () => {
    const d = datosEnTexto("Debe **$25.000** desde el 10 de noviembre (vence 10/11); clase 18:00 a 19.30 y a las 20 hs en el Aula 4. Tiene dos cuotas vencidas y 3 faltas.");
    assert.deepEqual(
      d.map((x) => `${x.tipo}:${x.valor}`),
      ["monto:25000", "hora:18:00", "hora:19:30", "hora:20:00", "fecha:10/11", "fecha:10/11", "aula:4", "cantidad:2", "cantidad:3"],
    );
  });

  test("el espacio angosto de gpt-oss no rompe nada", () => {
    assert.deepEqual(datosEnTexto("Aula 4"), [{ tipo: "aula", valor: "4" }]);
  });
});

describe("verificarRespuesta", () => {
  test("todo lo que dice salió de las herramientas: pasa", () => {
    const v = verificarRespuesta("Sofía debe noviembre: $25.000, venció el 10/11. Tiene una cuota vencida.", [CUOTAS, CONTEXTO, "¿Debo algo?"]);
    assert.equal(v.ok, true);
    assert.ok(verificarRespuesta("Mateo cursa lunes y miércoles de 18:00 a 19:30 en el **Aula 4**.", [HORARIO]).ok);
  });

  test("el caso real de qwen: aula y horario sin consultar nada", () => {
    const v = verificarRespuesta("Mateo tiene clase de miércoles a viernes de 19:00 a 20:00, en el aula 3.", [CONTEXTO, "¿Y a qué hora tiene clase Mateo?"]);
    assert.equal(v.ok, false);
    assert.deepEqual(v.sinRespaldo.map((d) => `${d.tipo}:${d.valor}`), ["hora:19:00", "hora:20:00", "aula:3"]);
  });

  test("con la herramienta consultada pero un aula distinta: se descarta", () => {
    assert.equal(verificarRespuesta("Mateo está en el Aula 3.", [HORARIO]).ok, false);
  });

  test("monto inventado o fecha que no está", () => {
    assert.equal(verificarRespuesta("Debe $30.000.", [CUOTAS]).ok, false);
    assert.equal(verificarRespuesta("Vence el 15/11.", [CUOTAS]).ok, false);
  });

  test("un total que suma montos de las herramientas no es inventado; uno que no suma, sí", () => {
    const deMateo = '{"alumno":"a2","cuotas":[{"mes":"noviembre 2026","estado":"vencida","monto":"$25.000"},{"mes":"octubre 2026","estado":"vencida","monto":"$25.000"}]}';
    const r = "En total debés $100.000: $50.000 de Mateo y $50.000 de Sofía.";
    assert.ok(verificarRespuesta(r, [CUOTAS, deMateo]).ok);
    assert.equal(verificarRespuesta("En total debés $110.000.", [CUOTAS, deMateo]).ok, false);
    // La suma sale solo de lo que devolvieron las herramientas, no de montos de la pregunta.
    assert.equal(verificarRespuesta("Son $50.000.", [], ["¿pagué los $25.000 y los $25.000?", CONTEXTO]).ok, false);
    assert.ok(verificarRespuesta("Sí, los $25.000.", [], ["¿pagué los $25.000?"]).ok);
  });

  test("cantidades: valen solo si una herramienta las calculó; contar una lista a ojo no vale", () => {
    assert.ok(verificarRespuesta("Tiene una cuota vencida y una pagada.", [CUOTAS]).ok);
    assert.equal(verificarRespuesta("Tiene dos cuotas vencidas.", [CUOTAS]).ok, false);
    assert.equal(verificarRespuesta("Tiene dos cuotas vencidas.", [CONTEXTO]).ok, false);
    assert.ok(verificarRespuesta("Tiene 3 clases por semana.", ['{"cantidadClasesPorSemana":3,"clases":[]}']).ok);
  });
  test("la suma de un mismo conteo de dos alumnos vale; mezclar conteos distintos, no", () => {
    const dos = ['{"alumno":"a1","cantidadVencidas":2,"cantidadPagadas":5}', '{"alumno":"a2","cantidadVencidas":2,"cantidadPagadas":1}'];
    assert.ok(verificarRespuesta("Tenés 4 cuotas vencidas en total.", dos).ok);
    assert.equal(verificarRespuesta("Tenés 3 cuotas vencidas.", dos).ok, false);
    assert.ok(verificarRespuesta("Atienden de 9 a 20 hs.", ['{"horarioDeAtencion":"Lunes a viernes de 9 a 20"}']).ok);
  });
  test("cantidadesDeHerramientas: números de campos cantidad*, ignora lo que no es JSON", () => {
    assert.deepEqual([...cantidadesDeHerramientas([CUOTAS, "Hoy es 11/12", '{"x":{"cantidad":4,"otro":9}}'])].sort(), [1, 4]);
  });

  test("lo que vino en la pregunta o en el contexto no es inventado", () => {
    assert.ok(verificarRespuesta("Hoy es 11/12.", [CONTEXTO]).ok);
    assert.ok(verificarRespuesta("Sí, la de $25.000.", ["¿la cuota de $25.000 ya está paga?"]).ok);
  });

  test("una respuesta sin datos pasa siempre", () => {
    assert.ok(verificarRespuesta("¡Hola! ¿En qué te ayudo?", []).ok);
  });
});

test("pareceSobreAlumno", () => {
  assert.ok(pareceSobreAlumno("¿Debo algo?", []));
  assert.ok(pareceSobreAlumno("¿Y en qué aula?", []));
  assert.ok(pareceSobreAlumno("contame de Sofía", ["Sofía"]));
  assert.equal(pareceSobreAlumno("Hola, ¿cómo estás?", ["Sofía"]), false);
});
