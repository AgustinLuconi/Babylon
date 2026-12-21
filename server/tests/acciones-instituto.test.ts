// cubre: acciones, agente
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { esClaveDeCuenta as claveDelCliente, REGLA_DE_CLAVE_DE_CUENTA as reglaDelCliente, rutaDeCrearCuenta } from "../../client/src/features/agente/rutasPermitidas";
import {
  MAX_ALUMNOS_POR_COBRO,
  MAX_CUOTAS_POR_COBRO,
  REGLA_DE_CLAVE_DE_CUENTA,
  esClaveDeCuenta,
  huellaDeCuota,
  pesos,
  resolverMedio,
  resolverVinculo,
} from "../src/modules/acciones/accion.instituto.reglas";
import { desempatarConLoEscrito, saleDeLaPregunta } from "../src/modules/agente/agente.formato";
import { resolverCurso } from "../src/modules/agente/agente.acciones.profesor.reglas";
import { textoDespuesDeProponer } from "../src/modules/acciones/accion.reglas";
import {
  leerMeses,
  preguntaDeAlumnos,
  resumenDeCobro,
  resumenDeInscripcion,
  resumenDeMensajeAFamilia,
  resumenDeObservacionDelInstituto,
  separarCobro,
  totalDeCobro,
} from "../src/modules/agente/agente.acciones.instituto.reglas";

describe("cobro: «Alumno: meses; Alumno: meses»", () => {
  test("una entrada por alumno; sin «:» queda solo el alumno", () => {
    assert.deepEqual(separarCobro("Tomás Pérez: octubre, noviembre; Luna: todas"), [
      { alumno: "Tomás Pérez", meses: "octubre, noviembre" },
      { alumno: "Luna", meses: "todas" },
    ]);
    assert.deepEqual(separarCobro("a1: octubre\na2: noviembre"), [
      { alumno: "a1", meses: "octubre" },
      { alumno: "a2", meses: "noviembre" },
    ]);
    assert.deepEqual(separarCobro("Tomás Pérez"), [{ alumno: "Tomás Pérez", meses: "" }]);
    assert.deepEqual(separarCobro(""), []);
    assert.deepEqual(separarCobro(" ; ;: octubre"), []);
  });

  test("sin «:»: los meses del final se separan del alumno (como lo escribe el modelo)", () => {
    const caso = (t: string, alumno: string, meses: string) => assert.deepEqual(separarCobro(t), [{ alumno, meses }], t);
    caso("Tomasav octubre", "Tomasav", "octubre");
    caso("Tomasav octubre y noviembre", "Tomasav", "octubre y noviembre");
    caso("Tomasav octubre $99999", "Tomasav", "octubre $99999");
    caso("Lunaav diciembre", "Lunaav", "diciembre");
    caso("Tomasav, octubre", "Tomasav", "octubre");
    caso("Tomasav", "Tomasav", "");
    caso("Tomasav: todas", "Tomasav", "todas");
    caso("Tomás Pérez todas", "Tomás Pérez", "todas");
    caso("Tomasav octubre y noviembre 35.000", "Tomasav", "octubre y noviembre 35.000");
    caso("Marzo", "Marzo", ""); // un alumno que se llama como un mes: nunca queda sin nombre
    assert.deepEqual(separarCobro("Tomasav octubre; Lunaav diciembre"), [{ alumno: "Tomasav", meses: "octubre" }, { alumno: "Lunaav", meses: "diciembre" }]);
    assert.equal(leerMeses("octubre y noviembre $99999").meses.join(), "10,11");
  });

  test("meses por nombre, abreviados o por número; «todas» y «lo que debe» = las vencidas", () => {
    assert.deepEqual(leerMeses("octubre, noviembre"), { todas: false, meses: [10, 11], noEntendi: [] });
    assert.deepEqual(leerMeses("Octubre y Noviembre"), { todas: false, meses: [10, 11], noEntendi: [] });
    assert.deepEqual(leerMeses("la cuota de septiembre"), { todas: false, meses: [9], noEntendi: [] });
    assert.deepEqual(leerMeses("oct, nov, dic").meses, [10, 11, 12]);
    assert.deepEqual(leerMeses("set").meses, [9]);
    assert.deepEqual(leerMeses("10, 11").meses, [10, 11]);
    assert.equal(leerMeses("todas").todas, true);
    assert.equal(leerMeses("Lo que debe").todas, true);
    assert.equal(leerMeses("las vencidas").todas, true);
    assert.deepEqual(leerMeses("octubre, octubre").meses, [10]);
    assert.deepEqual(leerMeses(""), { todas: false, meses: [], noEntendi: [] });
  });

  test("los importes que mande el modelo se ignoran; lo que no es un mes se pregunta", () => {
    assert.deepEqual(leerMeses("octubre $35.000, noviembre 40000"), { todas: false, meses: [10, 11], noEntendi: [] });
    assert.deepEqual(leerMeses("$50000"), { todas: false, meses: [], noEntendi: [] });
    assert.deepEqual(leerMeses("octubre, pesos").noEntendi, ["pesos"]);
    assert.deepEqual(leerMeses("13").noEntendi, ["13"]);
  });

  test("medios de pago: se aceptan las formas habituales y no se asume ninguno", () => {
    assert.equal(resolverMedio("efectivo"), "efectivo");
    assert.equal(resolverMedio("en efectivo"), "efectivo");
    assert.equal(resolverMedio("Transferencia"), "transferencia");
    assert.equal(resolverMedio("transf."), "transferencia");
    assert.equal(resolverMedio("mercadopago"), "mercadopago");
    assert.equal(resolverMedio("mercado pago"), "mercadopago");
    assert.equal(resolverMedio("Mercado Pago"), "mercadopago");
    assert.equal(resolverMedio("otro"), "otro");
    assert.equal(resolverMedio(""), null);
    assert.equal(resolverMedio("cheque"), null);
  });

  test("topes", () => {
    assert.equal(MAX_ALUMNOS_POR_COBRO, 10);
    assert.equal(MAX_CUOTAS_POR_COBRO, 24);
  });

  test("el resumen lleva el total sumado de los montos del sistema", () => {
    const filas = [
      { nombre: "Tomás Pérez", cuotas: [{ mes: 10, monto: 35000 }, { mes: 11, monto: 35000 }] },
      { nombre: "Luna Pérez", cuotas: [{ mes: 11, monto: 31500 }] },
    ];
    assert.equal(totalDeCobro(filas), 101500);
    assert.equal(resumenDeCobro("efectivo", filas), "Registrar cobro — efectivo, hoy:\nTomás Pérez: octubre $35.000, noviembre $35.000\nLuna Pérez: noviembre $31.500\nTotal: $101.500");
    assert.equal(pesos(70000), "$70.000");
  });

  test("la huella de una cuota cambia si cambia el estado o el monto", () => {
    assert.equal(huellaDeCuota({ estado: "vencida", montoFinal: 35000 }), "vencida|35000");
    assert.notEqual(huellaDeCuota({ estado: "vencida", montoFinal: 35000 }), huellaDeCuota({ estado: "pagada", montoFinal: 35000 }));
    assert.notEqual(huellaDeCuota({ estado: "vencida", montoFinal: 35000 }), huellaDeCuota({ estado: "vencida", montoFinal: 31500 }));
  });
});

describe("inscripción: vínculo", () => {
  test("padre, madre y tutor; propio se hace desde la app; sin vínculo se pregunta", () => {
    assert.deepEqual(resolverVinculo("madre"), { ok: true, vinculo: "madre" });
    assert.deepEqual(resolverVinculo("Mamá"), { ok: true, vinculo: "madre" });
    assert.deepEqual(resolverVinculo("papá"), { ok: true, vinculo: "padre" });
    assert.deepEqual(resolverVinculo("padre"), { ok: true, vinculo: "padre" });
    assert.deepEqual(resolverVinculo("tutor"), { ok: true, vinculo: "tutor" });
    assert.deepEqual(resolverVinculo("tutora"), { ok: true, vinculo: "tutor" });
    assert.deepEqual(resolverVinculo("propio"), { ok: false, decir: "Para inscribir a un adulto como su propio responsable hacelo desde la app." });
    assert.deepEqual(resolverVinculo(""), { ok: false, decir: "¿Qué vínculo tiene con el alumno: padre, madre o tutor?" });
    assert.equal(resolverVinculo("abuela").ok, false);
  });
});

describe("resúmenes", () => {
  test("mensaje a la familia: nombre, alumnos a cargo y el estado de su cuenta", () => {
    assert.equal(resumenDeMensajeAFamilia("Ana Pérez", ["Tomás Pérez", "Luna Pérez"], "Mañana no hay clases", "activa"), "Mensaje a Ana Pérez (responsable de Tomás Pérez y Luna Pérez):\n«Mañana no hay clases»");
    assert.equal(resumenDeMensajeAFamilia("Ana Pérez", [], "Hola", "sin-cuenta"), "Mensaje a Ana Pérez:\n«Hola»\nTodavía no entró al sistema: lo va a ver cuando tenga cuenta.");
    assert.equal(resumenDeMensajeAFamilia("Ana Pérez", ["Tomás Pérez"], "Hola", "inactiva"), "Mensaje a Ana Pérez (responsable de Tomás Pérez):\n«Hola»\nSu cuenta está desactivada.");
  });

  test("observación: avisa que la familia la ve", () => {
    assert.equal(resumenDeObservacionDelInstituto("Tomás Pérez", "académica", "Muy bien"), "Escribir una observación para Tomás Pérez (académica):\n«Muy bien»\nLa familia la ve en la app.");
  });

  test("inscripción: curso, responsable, descuento y cuota del mes solo si corresponden", () => {
    assert.equal(
      resumenDeInscripcion({ alumno: "Juan Pérez", curso: "Kids 1", anio: 2026, responsable: "Ana Pérez", vinculo: "madre", conDescuento: true, cuotaDelMes: "diciembre" }),
      "Inscribir a Juan Pérez en Kids 1 (ciclo 2026)\nResponsable: Ana Pérez (madre)\nTiene 10% de descuento por hermanos.\nSe genera la cuota de diciembre.",
    );
    assert.equal(
      resumenDeInscripcion({ alumno: "Juan Pérez", curso: "Kids 1", anio: 2026, responsable: "Ana Pérez", vinculo: "tutor", conDescuento: false, cuotaDelMes: null }),
      "Inscribir a Juan Pérez en Kids 1 (ciclo 2026)\nResponsable: Ana Pérez (tutor)",
    );
  });

  test("dos alumnos con el mismo nombre se distinguen por el curso", () => {
    assert.equal(
      preguntaDeAlumnos([{ nombre: "Tomás", apellido: "Pérez", curso: "Kids 1" }, { nombre: "Tomás", apellido: "Gómez", curso: "Teens A2" }]),
      "¿Tomás Pérez de Kids 1 o Tomás Gómez de Teens A2?",
    );
    assert.equal(preguntaDeAlumnos([{ nombre: "Ana", apellido: "Ruiz", curso: null }, { nombre: "Ana", apellido: "Sosa" }]), "¿Ana Ruiz o Ana Sosa?");
  });

  test("el texto después de proponer es fijo para cada tipo nuevo", () => {
    assert.equal(textoDespuesDeProponer("cobro"), "Te dejé el cobro para que lo confirmes.");
    assert.equal(textoDespuesDeProponer("mensaje_familia"), "Te dejé el mensaje para que lo confirmes.");
    assert.equal(textoDespuesDeProponer("observacion_instituto"), "Te dejé la observación para que la confirmes.");
    assert.equal(textoDespuesDeProponer("inscripcion"), "Te dejé la inscripción para que la confirmes.");
  });
});

describe("crear cuenta asistida: clave de la ficha", () => {
  const validas = ["padre:abc", "profesor:abc-123", "padre:0b6f1c9e-1111-4222-8333-444455556666", "padre:prueba-tmp-av-padre", "profesor:a_b"];
  const invalidas = ["", "admin:abc", "padre:", "padre", "padre:a b", "padre:a/b", "padre:a?x=1", "padre:a#b", "padre:abc\n", " padre:abc", "profesor:" + "x".repeat(130), null, undefined, 3, {}];

  test("el servidor acepta «padre:<id>» y «profesor:<id>» y nada más", () => {
    for (const v of validas) assert.ok(esClaveDeCuenta(v), v);
    for (const v of invalidas) assert.ok(!esClaveDeCuenta(v), String(v));
  });

  test("el cliente tiene la misma regla (no comparten código)", () => {
    assert.equal(REGLA_DE_CLAVE_DE_CUENTA.source, reglaDelCliente.source);
    for (const v of [...validas, ...invalidas]) assert.equal(claveDelCliente(v), esClaveDeCuenta(v), String(v));
  });

  test("la dirección que arma el cliente lleva la clave codificada", () => {
    assert.equal(rutaDeCrearCuenta("padre:abc-1"), "/usuarios?pestana=sin-cuenta&crear=padre%3Aabc-1");
  });
});

describe("lo que la persona escribió: desempate y nombres", () => {
  const tres = [{ nombre: "Pruebaav", apellido: "padre" }, { nombre: "Pruebaav", apellido: "Sincuenta" }, { nombre: "Pruebaav", apellido: "ajeno" }];
  const nombres = (x: { nombre: string; apellido: string }) => [`${x.nombre} ${x.apellido}`, `${x.apellido} ${x.nombre}`];

  test("desempate: el único nombre completo escrito; con ninguno o dos se sigue preguntando", () => {
    assert.equal(desempatarConLoEscrito(tres, nombres, ["Pruebaav padre"])?.apellido, "padre");
    assert.equal(desempatarConLoEscrito(tres, nombres, ["Sí, PRUEBAAV   Sincuenta"])?.apellido, "Sincuenta");
    assert.equal(desempatarConLoEscrito(tres, nombres, ["padre Pruebaav"])?.apellido, "padre");
    assert.equal(desempatarConLoEscrito(tres, nombres, ["Pruebaav"]), null);
    assert.equal(desempatarConLoEscrito(tres, nombres, ["Pruebaav padre y Pruebaav ajeno"]), null);
    // la actual primero: si en un mensaje hay dos pero en otro uno solo, vale ese
    assert.equal(desempatarConLoEscrito(tres, nombres, ["Pruebaav padre y Pruebaav ajeno", "Pruebaav ajeno"])?.apellido, "ajeno");
  });

  test("curso ambiguo: «Kids» sola se pregunta; el nombre completo escrito desempata", () => {
    const cursos = [{ nombre: "Kids Inicial", nivel: "Kids" }, { nombre: "Pruebaav Kids", nivel: "Kids" }];
    assert.equal(resolverCurso("Kids", cursos).ok, false);
    const r = resolverCurso("Kids", cursos, ["Pruebaav Kids", "Inscribí a alguien"]);
    assert.equal(r.ok && r.valor.nombre, "Pruebaav Kids");
  });

  test("nombre de la inscripción: sale de cualquiera de los mensajes recientes; el motivo de una justificación solo del actual", () => {
    const recientes = ["Pruebaav Kids", "Zoeav Pruebaav"];
    assert.equal(recientes.some((m) => saleDeLaPregunta("Zoeav Pruebaav", m)), true);
    assert.equal(recientes.some((m) => saleDeLaPregunta("Roberto Gutiérrez", m)), false);
    // lo dictado se controla contra la pregunta actual: «falta» del mensaje anterior no sirve de motivo
    assert.equal(saleDeLaPregunta("faringitis aguda", "Justificá la falta"), false);
  });
});
