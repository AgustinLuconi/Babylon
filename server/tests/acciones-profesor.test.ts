// cubre: acciones, agente
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { armarRegistrosDeAsistencia, huellaDeAsistencia, periodoDeFecha, registrosDeJustificacion, textoDeFecha } from "../src/modules/acciones/accion.profesor.reglas";
import { textoDespuesDeProponer } from "../src/modules/acciones/accion.reglas";
import {
  resolverAlumno,
  resolverCategoria,
  resolverCurso,
  resumenDeAsistencia,
  resumenDeEvaluacion,
  resumenDeJustificacion,
  resumenDeNotas,
  resumenDeObservacion,
  resumenDePublicacionDeCierre,
  resumenDePublicacionDeEvaluacion,
  resumenDeSinClases,
  separarNombres,
  separarNotas,
} from "../src/modules/agente/agente.acciones.profesor.reglas";

const nomina = [
  { id: "t", nombre: "Tomasav", apellido: "Pruebaav" },
  { id: "l", nombre: "Lunaav", apellido: "Pruebaav" },
  { id: "a", nombre: "Ana", apellido: "Pérez" },
  { id: "a2", nombre: "Ana", apellido: "Gómez" },
];

describe("período de una fecha", () => {
  test("enero a julio cierra en julio; agosto a diciembre, en noviembre", () => {
    assert.equal(periodoDeFecha("2026-01-05"), "julio");
    assert.equal(periodoDeFecha("2026-07-31"), "julio");
    assert.equal(periodoDeFecha("2026-08-01"), "noviembre");
    assert.equal(periodoDeFecha("2026-12-22"), "noviembre");
  });
  test("la fecha en texto lleva el día de la semana", () => {
    assert.equal(textoDeFecha("2026-12-18"), "viernes 18/12");
    assert.equal(textoDeFecha("2026-11-26"), "jueves 26/11");
  });
});

describe("resolver alumnos contra la nómina", () => {
  test("nombre de pila, apellido o ambos; sin tildes ni mayúsculas", () => {
    assert.deepEqual(resolverAlumno("tomasav", nomina, "Kids"), { ok: true, valor: nomina[0] });
    assert.deepEqual(resolverAlumno("LUNAAV PRUEBAAV", nomina, "Kids"), { ok: true, valor: nomina[1] });
    assert.deepEqual(resolverAlumno("Pérez, Ana", nomina, "Kids"), { ok: true, valor: nomina[2] });
    assert.deepEqual(resolverAlumno("ana perez", nomina, "Kids"), { ok: true, valor: nomina[2] });
  });
  test("una letra de más o una tilde mal puesta se perdona; el comienzo del nombre también", () => {
    assert.deepEqual(resolverAlumno("Tomás", nomina, "Kids"), { ok: true, valor: nomina[0] });
    assert.deepEqual(resolverAlumno("Luna", nomina, "Kids"), { ok: true, valor: nomina[1] });
  });
  test("ambiguo: pregunta cuál, con nombres completos", () => {
    assert.deepEqual(resolverAlumno("Ana", nomina, "Kids"), { ok: false, decir: "¿Ana Gómez o Ana Pérez?" });
    assert.deepEqual(resolverAlumno("Pruebaav", nomina, "Kids"), { ok: false, decir: "¿Lunaav Pruebaav o Tomasav Pruebaav?" });
  });
  test("no encontrado: lo dice, nunca adivina", () => {
    assert.deepEqual(resolverAlumno("Juancho", nomina, "Pruebaav Kids"), { ok: false, decir: 'No encontré a "Juancho" en Pruebaav Kids.' });
    assert.deepEqual(resolverAlumno("  ", nomina, "Kids"), { ok: false, decir: "¿De qué alumno?" });
  });
  test("una nómina vacía no encuentra a nadie", () => {
    assert.equal(resolverAlumno("Ana", [], "Kids").ok, false);
  });
});

describe("resolver el curso entre los del profesor", () => {
  const cursos = [
    { id: "k", nombre: "Pruebaav Kids", nivel: "Kids" },
    { id: "t", nombre: "Teens A2 mañana", nivel: "Teens A2" },
  ];
  test("sin nombre y con un solo curso, ese; con varios, pregunta", () => {
    assert.deepEqual(resolverCurso("", [cursos[0]!]), { ok: true, valor: cursos[0] });
    assert.deepEqual(resolverCurso("", cursos), { ok: false, decir: "¿De qué curso? Tenés: Pruebaav Kids y Teens A2 mañana." });
  });
  test("por nombre parecido; mal oído; no existe", () => {
    assert.deepEqual(resolverCurso("kids", cursos), { ok: true, valor: cursos[0] });
    assert.deepEqual(resolverCurso("Tins A2", cursos), { ok: true, valor: cursos[1] });
    assert.deepEqual(resolverCurso("Cambridge", cursos), { ok: false, decir: "No encontré ese curso." });
    assert.deepEqual(resolverCurso("Kids", []), { ok: false, decir: "No encontré ese curso." });
    // Compartir una palabra no alcanza: un curso ajeno nunca se confunde con uno propio.
    assert.deepEqual(resolverCurso("Pruebaav Multi", [cursos[0]!]), { ok: false, decir: "No encontré ese curso." });
  });
});

describe("separar lo que se dijo", () => {
  test("nombres: coma, punto y coma, «y»; «ninguno» no es nadie", () => {
    assert.deepEqual(separarNombres("Lunaav, Tomás y Ana"), ["Lunaav", "Tomás", "Ana"]);
    assert.deepEqual(separarNombres("Ninguno"), []);
    assert.deepEqual(separarNombres(""), []);
    assert.deepEqual(separarNombres("Ana; Luis"), ["Ana", "Luis"]);
  });
  test("notas: dos puntos, espacio o guion; coma decimal sin romperse", () => {
    assert.deepEqual(separarNotas("Tomasav: 9; Lunaav: 7"), [{ nombre: "Tomasav", nota: "9" }, { nombre: "Lunaav", nota: "7" }]);
    assert.deepEqual(separarNotas("Tomás 8,5, Lunaav 7"), [{ nombre: "Tomás", nota: "8,5" }, { nombre: "Lunaav", nota: "7" }]);
    assert.deepEqual(separarNotas("Ana Pérez - 10\nLuis: 6.5"), [{ nombre: "Ana Pérez", nota: "10" }, { nombre: "Luis", nota: "6.5" }]);
    assert.deepEqual(separarNotas("sin números"), []);
  });
});

describe("armar lo que se guarda", () => {
  test("asistencia: los nombrados según lo dicho y TODO el resto presente", () => {
    assert.deepEqual(armarRegistrosDeAsistencia(["t", "l", "a"], ["l"], ["a"]), [
      { alumnoId: "t", estado: "presente" },
      { alumnoId: "l", estado: "ausente" },
      { alumnoId: "a", estado: "tarde" },
    ]);
    // En las dos listas: ausente.
    assert.equal(armarRegistrosDeAsistencia(["t"], ["t"], ["t"])[0]!.estado, "ausente");
    assert.deepEqual(armarRegistrosDeAsistencia(["t", "l"], [], []).map((r) => r.estado), ["presente", "presente"]);
  });
  test("justificar: se vuelve a guardar el día con lo que había y solo ese alumno cambia", () => {
    const filas = [
      { alumnoId: "t", estado: "tarde" as const, minutosRetraso: 10, motivo: null, justificada: false },
      { alumnoId: "l", estado: "ausente" as const, minutosRetraso: null, motivo: null, justificada: false },
      { alumnoId: "a", estado: "ausente" as const, minutosRetraso: null, motivo: "médico", justificada: true },
    ];
    assert.deepEqual(registrosDeJustificacion(filas, "l", "faringitis"), [
      { alumnoId: "t", estado: "tarde", minutosRetraso: 10 },
      { alumnoId: "l", estado: "ausente", motivo: "faringitis", justificada: true },
      { alumnoId: "a", estado: "ausente", motivo: "médico", justificada: true },
    ]);
    assert.equal(registrosDeJustificacion(filas, "t", "x"), null, "una llegada tarde no se justifica");
    assert.equal(registrosDeJustificacion(filas, "nadie", "x"), null);
  });
  test("la huella no depende del orden y cambia con cualquier dato", () => {
    const a = { alumnoId: "a", estado: "presente" as const, justificada: false };
    const b = { alumnoId: "b", estado: "ausente" as const, justificada: false };
    assert.equal(huellaDeAsistencia([a, b]), huellaDeAsistencia([b, a]));
    assert.notEqual(huellaDeAsistencia([a, b]), huellaDeAsistencia([a, { ...b, justificada: true }]));
    assert.notEqual(huellaDeAsistencia([a]), huellaDeAsistencia([]));
  });
});

describe("resúmenes", () => {
  test("asistencia", () => {
    const filas = [
      { nombre: "Tomasav Pruebaav", estado: "presente" as const, antes: null },
      { nombre: "Lunaav Pruebaav", estado: "ausente" as const, antes: null },
    ];
    assert.equal(resumenDeAsistencia("Pruebaav Kids", "2026-12-17", filas, false), "Tomar asistencia — Pruebaav Kids, jueves 17/12:\nAusentes: Lunaav Pruebaav\nTarde: —\nPresentes: Tomasav Pruebaav");
  });
  test("asistencia que reemplaza marca lo que cambia y corta la lista de presentes", () => {
    const filas = [
      { nombre: "Tomasav Pruebaav", estado: "presente" as const, antes: "presente" as const },
      { nombre: "Lunaav Pruebaav", estado: "ausente" as const, antes: "presente" as const },
    ];
    assert.equal(
      resumenDeAsistencia("Pruebaav Kids", "2026-12-17", filas, true),
      "Reemplaza la asistencia ya guardada de ese día.\nTomar asistencia — Pruebaav Kids, jueves 17/12:\nAusentes: Lunaav Pruebaav (antes: presente)\nTarde: —\nPresentes: Tomasav Pruebaav",
    );
    const veinte = Array.from({ length: 20 }, (_, i) => ({ nombre: `Alumno ${i}`, estado: "presente" as const, antes: null }));
    const r = resumenDeAsistencia("Kids", "2026-12-17", veinte, false);
    assert.ok(r.endsWith("Alumno 14 y 5 más"));
    assert.ok(!r.includes("Alumno 15"));
  });
  test("justificación, evaluación, sin clases, observación", () => {
    assert.equal(resumenDeJustificacion("Lunaav Pruebaav", "2026-12-17", "Pruebaav Kids", "faringitis"), "Justificar la falta de Lunaav Pruebaav del 17/12 (Pruebaav Kids)\nMotivo: «faringitis»");
    assert.equal(
      resumenDeEvaluacion("Pruebaav Kids", "Unit 4 test", "examen", "2026-12-22"),
      "Crear evaluación — Pruebaav Kids:\n«Unit 4 test» · examen · 22/12 · período noviembre\nQueda en borrador: las familias no la ven hasta que la publiques.",
    );
    assert.equal(resumenDeSinClases("Pruebaav Kids", "2026-11-26", "paro", false), "Marcar «sin clases» — Pruebaav Kids, 26/11. Motivo: «paro». Ese día no se toma asistencia.");
    assert.equal(resumenDeSinClases("Kids", "2026-11-26", undefined, true), "Esa clase ya estaba marcada: se actualiza el motivo.\nMarcar «sin clases» — Kids, 26/11. Ese día no se toma asistencia.");
    assert.equal(resumenDeObservacion("Tomasav Pruebaav", "académica", "Muy buen trabajo"), "Escribir una observación para Tomasav Pruebaav (académica):\n«Muy buen trabajo»\nLa familia la ve y recibe un aviso.");
  });
  test("notas: antes y después, con coma; avisa si ya está publicada", () => {
    const filas = [
      { nombre: "Tomasav Pruebaav", nota: "9", antes: "8" },
      { nombre: "Lunaav Pruebaav", nota: "7.5", antes: null },
    ];
    assert.equal(resumenDeNotas("Unit 3 test", "Pruebaav Kids", "2026-11-18", filas, false), "Cargar notas — Unit 3 test (Pruebaav Kids, 18/11):\nTomasav Pruebaav: 9 (antes 8)\nLunaav Pruebaav: 7,5 (antes sin nota)");
    assert.ok(resumenDeNotas("U", "K", "2026-11-18", filas, true).endsWith("La evaluación ya está publicada: las familias reciben el aviso al confirmar."));
  });
  test("publicación: cuántas notas y a cuántas familias llega el aviso", () => {
    assert.equal(resumenDePublicacionDeEvaluacion("Unit 3 test", "Pruebaav Kids", 2, 1), "Publicar «Unit 3 test» (Pruebaav Kids): 2 notas cargadas, 1 alumno sin nota. Las familias de 2 alumnos reciben el aviso.");
    assert.equal(resumenDePublicacionDeEvaluacion("U", "K", 1, 0), "Publicar «U» (K): 1 nota cargada, 0 alumnos sin nota. Las familias de 1 alumno reciben el aviso.");
    assert.equal(resumenDePublicacionDeCierre("noviembre", "Pruebaav Kids", 2), "Publicar las notas de cierre de noviembre de Pruebaav Kids: 2 en borrador. Las familias de 2 alumnos reciben el aviso.");
  });
});

describe("categoría de una observación", () => {
  const propias = [{ id: "c1", nombre: "Lectura en voz alta" }];
  test("predefinidas con sus variantes y propias por nombre", () => {
    assert.deepEqual(resolverCategoria("académica", propias), { ok: true, valor: { id: "academico", etiqueta: "académica" } });
    assert.deepEqual(resolverCategoria("Felicitación", propias), { ok: true, valor: { id: "felicitacion", etiqueta: "felicitación" } });
    assert.deepEqual(resolverCategoria("lectura", propias), { ok: true, valor: { id: "c1", etiqueta: "Lectura en voz alta" } });
  });
  test("vacía o desconocida: pregunta con las opciones", () => {
    const r = resolverCategoria("", propias);
    assert.ok(!r.ok && r.decir.startsWith("¿De qué categoría?") && r.decir.includes("Lectura en voz alta"));
    assert.ok(!resolverCategoria("otra", []).ok);
  });
});

describe("texto fijo después de proponer", () => {
  test("uno por tipo; lo desconocido tiene uno genérico", () => {
    assert.equal(textoDespuesDeProponer("mensaje_al_instituto"), "Te dejé el mensaje para que lo confirmes.");
    assert.equal(textoDespuesDeProponer("asistencia"), "Te dejé la asistencia para que la confirmes.");
    assert.equal(textoDespuesDeProponer("notas"), "Te dejé las notas para que las confirmes.");
    assert.equal(textoDespuesDeProponer("inventada"), "Te dejé la propuesta para que la confirmes.");
  });
});
