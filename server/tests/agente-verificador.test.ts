import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cantidadesDeHerramientas, corregirNombres, corregirNombresEscritos, nombraAOtraPersona, datosEnTexto, MAX_CARACTERES_DE_RESPUESTA, nombresDeHerramientas, pareceSobreAlumno, problemaDeCalidad, verificarRespuesta } from "../src/modules/agente/agente.verificador";

const CUOTAS = '{"alumno":"a1","cantidadVencidas":1,"cantidadPagadas":1,"totalVencido":"$25.000","cuotas":[{"mes":"noviembre 2026","estado":"vencida","monto":"$25.000","vence":"10/11"},{"mes":"octubre 2026","estado":"pagada","monto":"$25.000","vence":"10/10","pagada":"06/10"}]}';
const HORARIO = '{"alumno":"a2","curso":"Teens A1","nivel":"Teens A1","aula":"Aula 4","clases":["lunes 18:00 a 19:30","miércoles 18:00 a 19:30"]}';
const CONTEXTO = "Hoy es viernes 11/12/2026. Alumnos a cargo: a1 Sofía, a2 Mateo.";

describe("datosEnTexto", () => {
  test("«aula asignada» y similares no nombran ningún aula: no son un dato a verificar", () => {
    assert.deepEqual(datosEnTexto("Tiene un aula asignada y otra aula correspondiente."), []);
    assert.deepEqual(datosEnTexto("Aula 4"), [{ tipo: "aula", valor: "4" }]);
  });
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

describe("problemaDeCalidad", () => {
  const DEGENERADA = "Tomasás -  … ... ... ...\n\n¡ … …… ...\n\nThe answer should be: **...**... Sorry, ...........\n\nIt looks … ... Apology…………\n\n...\n\n...\n\n......";

  test("una respuesta normal pasa, también con montos, fechas y nombres", () => {
    for (const ok of [
      "Tomasav tiene dos cuotas vencidas por $100.000 en total. Lunaav no tiene cuotas vencidas.",
      "Lunaav tiene clases los martes y los jueves de 14:00 a 15:00.",
      "No puedo darte esa información.",
      "Hola, ¿en qué te puedo ayudar?",
      "Te llevé a la pantalla de cuotas…",
    ]) {
      assert.equal(problemaDeCalidad(ok), null, ok);
    }
  });

  test("la respuesta descontrolada del secretario se descarta", () => {
    assert.notEqual(problemaDeCalidad(DEGENERADA), null);
  });

  test("solo puntuación, puntos suspensivos repetidos, líneas repetidas y texto repetido", () => {
    assert.equal(problemaDeCalidad("... ... ......"), "casi solo puntuación");
    assert.equal(problemaDeCalidad("… … … …"), "casi solo puntuación");
    assert.equal(problemaDeCalidad("Tomasav debe… eh… no sé… bueno… tal vez"), "puntos suspensivos repetidos");
    assert.equal(problemaDeCalidad("Tomasav debe cuotas.\nTomasav debe cuotas.\nTomasav debe cuotas.\nTomasav debe cuotas."), "líneas repetidas");
    assert.equal(problemaDeCalidad(`${"la cuota vence el diez ".repeat(10)}`), "texto repetido");
  });

  test("frases en inglés (dos palabras que no existen en español)", () => {
    assert.equal(problemaDeCalidad("The answer should be that Tomasav owes two payments."), "en inglés");
    assert.equal(problemaDeCalidad("Sorry, I could not find it, please try again."), "en inglés");
    // Una sola palabra suelta (por ejemplo parte de un nombre de curso) no alcanza.
    assert.equal(problemaDeCalidad("Lunaav cursa Cambridge Prep con that."), null);
  });

  test("demasiado larga", () => {
    assert.equal(problemaDeCalidad("a".repeat(MAX_CARACTERES_DE_RESPUESTA.web + 1)), "demasiado larga");
    assert.equal(problemaDeCalidad(`Tomasav ${"debe una cuota. ".repeat(20)}`.slice(0, MAX_CARACTERES_DE_RESPUESTA.web)), "texto repetido");
  });
});

describe("problemaDeCalidad: es un instituto de inglés", () => {
  const CURSOS = '{"cantidadCursos":2,"cursos":[{"curso":"Kids 2","nivel":"Kids"},{"curso":"Business English with Friends","nivel":"Adults B1"},{"curso":"Teens A1","nivel":"Teens A1"}]}';

  test("nombres de cursos y niveles que vienen de las herramientas no cuentan como inglés", () => {
    assert.equal(problemaDeCalidad("Tenés Kids 2, Teens A1 y Business English with Friends (nivel Adults B1).", "web", ["¿Qué cursos tengo?", CURSOS]), null);
    // Aunque el nombre del curso lleve palabras de la lista ("with", "this"), vienen de la herramienta.
    assert.equal(problemaDeCalidad("Tu curso es This and That with Friends.", "web", ["{\"curso\":\"This and That with Friends\"}"]), null);
  });

  test("Kids, Teens, Adults, email, WhatsApp y online son términos comunes y nunca cuentan", () => {
    assert.equal(problemaDeCalidad("Escribinos por WhatsApp o por email; también hay clases online para Kids, Teens y Adults.", "web"), null);
  });

  test("sin esos nombres en la pregunta o en las herramientas, dos palabras sueltas en inglés siguen delatando una respuesta en inglés", () => {
    assert.equal(problemaDeCalidad("This is your answer.", "web", [CURSOS]), "en inglés");
    // Una de las dos viene de la herramienta: queda una sola, no alcanza.
    assert.equal(problemaDeCalidad("Tu curso es Business English with Friends, this es todo.", "web", ["Business English with Friends"]), null);
  });
});

describe("problemaDeCalidad: largo según el canal", () => {
  const lista = (n: number) => `Los alumnos de Kids 2 son: ${Array.from({ length: n }, (_, i) => `${["Sofía", "Mateo", "Lucía", "Tomás", "Martina", "Joaquín", "Valentina", "Benjamín", "Camila", "Santiago"][i % 10]}${String.fromCharCode(97 + Math.floor(i / 10), 97 + (i % 10))} P.`).join(", ")}.`;

  test("la lista de 20 alumnos de un curso entra en la web, y la de 40 también", () => {
    assert.equal(problemaDeCalidad(lista(20), "web"), null);
    assert.equal(problemaDeCalidad(lista(40), "web"), null);
  });

  test("por WhatsApp el tope es más bajo", () => {
    assert.ok(MAX_CARACTERES_DE_RESPUESTA.whatsapp < MAX_CARACTERES_DE_RESPUESTA.web);
    assert.equal(problemaDeCalidad(lista(20), "whatsapp"), null);
    assert.equal(problemaDeCalidad(lista(40), "whatsapp"), null);
    assert.equal(problemaDeCalidad(lista(70), "whatsapp"), "demasiado larga");
  });
});

describe("corregirNombres", () => {
  const NOMBRES = ["Tomasav", "Lunaav", "Sofía"];

  test("vuelve a escribir el nombre tal cual lo devolvió la herramienta", () => {
    assert.equal(corregirNombres("Tomásav debe dos cuotas.", NOMBRES), "Tomasav debe dos cuotas.");
    assert.equal(corregirNombres("Tomás av y Luna av.", NOMBRES), "Tomasav y Lunaav.");
    assert.equal(corregirNombres("TOMASAV tiene clase.", NOMBRES), "Tomasav tiene clase.");
    assert.equal(corregirNombres("Sofia tiene clase.", NOMBRES), "Sofía tiene clase.");
  });

  test("no toca palabras que solo se le parecen, ni un nombre ya bien escrito, ni minúsculas comunes", () => {
    assert.equal(corregirNombres("Tomasavito y Tomasav, con su Tomasav.", NOMBRES), "Tomasavito y Tomasav, con su Tomasav.");
    assert.equal(corregirNombres("hace sol", ["Sol"]), "hace sol");
    assert.equal(corregirNombres("Ana va a na", ["Ana"]), "Ana va a na");
  });

  test("otras palabras con mayúscula no se tocan, aunque se parezcan", () => {
    const nombres = ["Tomasav", "Lunaav"];
    assert.equal(corregirNombres("Martina Gómez no es alumna. Kids 2, Tomasavita y Lunas no cambian.", nombres), "Martina Gómez no es alumna. Kids 2, Tomasavita y Lunas no cambian.");
    assert.equal(corregirNombres("Sofia, Tomas y Luna estudian.", nombres), "Sofia, Tomas y Luna estudian.");
  });

  test("los nombres salen de los resultados de las herramientas (campo nombre)", () => {
    const respaldo = ['{"curso":"Kids","alumnos":[{"nombre":"Tomasav P."},{"nombre":"Lunaav P."}]}', "no es json", '{"nombre":"Sofía G."}'];
    assert.deepEqual(nombresDeHerramientas(respaldo), ["Tomasav", "Lunaav", "Sofía"]);
    assert.equal(corregirNombres("Los alumnos son Lunaav P. y Tomás av P.", nombresDeHerramientas(respaldo)), "Los alumnos son Lunaav P. y Tomasav P.");
  });
});

describe("corregirNombresEscritos", () => {
  const OFICIALES = ["Tomasav", "Lunaav"];
  test("el nombre que escribió la persona vuelve a ser el del sistema", () => {
    assert.equal(corregirNombresEscritos("Tomas debe dos cuotas.", "¿Cuánto debe Tomas?", OFICIALES), "Tomasav debe dos cuotas.");
    assert.equal(corregirNombresEscritos("Luna debe $35.000 y Tomas $70.000.", "¿cuánto debe Luna y Tomas?", OFICIALES), "Lunaav debe $35.000 y Tomasav $70.000.");
  });
  test("con otras tildes también, y no toca el nombre ya correcto ni palabras que no son un nombre", () => {
    assert.equal(corregirNombresEscritos("Tomás tiene una nota.", "¿Y Tomás?", ["Tomas"]), "Tomas tiene una nota.");
    assert.equal(corregirNombresEscritos("Tomasav tiene una nota.", "¿Y Tomasav?", OFICIALES), "Tomasav tiene una nota.");
    assert.equal(corregirNombresEscritos("Las clases son en la luna llena.", "¿y el horario?", OFICIALES), "Las clases son en la luna llena.");
    assert.equal(corregirNombresEscritos("Hay tomate.", "¿Cuánto debe Tomas?", OFICIALES), "Hay tomate.");
  });
});

test("nombraAOtraPersona", () => {
  const propios = ["Tomasav", "Lunaav"];
  assert.equal(nombraAOtraPersona("¿Por qué faltó?", propios), false);
  assert.equal(nombraAOtraPersona("¿Por qué faltó Luna?", propios), false);
  assert.equal(nombraAOtraPersona("¿Cuánto debe Tomás?", ["Tomas"]), false);
  assert.equal(nombraAOtraPersona("¿Cuánto debe Martina Gómez?", propios), true);
});
