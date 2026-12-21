// cubre: acciones, telegram, agente
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  estadoVisible,
  inicioDelDiaEnArgentina,
  limiteDeColgada,
  nuevoIdDePropuesta,
  puedeConfirmarse,
  puedeProponer,
  resumenDeMensajeAlInstituto,
  topeDiarioAlcanzado,
  topePorHoraAlcanzado,
  venceEnDe,
  VIGENCIA_DE_PROPUESTA_MS,
} from "../src/modules/acciones/accion.reglas";
import { MAX_MENSAJES_AL_INSTITUTO_POR_HORA } from "../src/modules/acciones/accion.tipos";
import { accionFinal } from "../src/modules/agente/agente.rutas";
import { botonesDelAviso, datosDeBotonDeAviso, leerBotonDeAviso, preguntaDelMotivo, textoDeMotivo, textoDeYaPague } from "../src/modules/telegram/telegram.avisos.reglas";
import { datosDeAccion, leerBoton } from "../src/modules/telegram/telegram.vinculo";

const AHORA = new Date("2030-01-10T18:00:00Z");
const MIN = 60_000;
const base = { estado: "pendiente" as const, venceEn: new Date(AHORA.getTime() + 2 * MIN), usuarioId: "u1", rol: "padre" as const, canal: "telegram" as const };
const quien = { usuarioId: "u1", rol: "padre" as const, canal: "telegram" as const };

describe("acciones: reglas puras", () => {
  test("una propuesta dura 5 minutos", () => {
    assert.equal(VIGENCIA_DE_PROPUESTA_MS, 5 * MIN);
    assert.equal(venceEnDe(AHORA).getTime(), AHORA.getTime() + 5 * MIN);
  });

  test("se puede confirmar solo si está pendiente, vigente y es de esa cuenta, rol y canal", () => {
    const casos: [string, Partial<typeof base>, Partial<typeof quien>, boolean, string?][] = [
      ["vigente y propia", {}, {}, true],
      ["otra cuenta", {}, { usuarioId: "u2" }, false, "cuenta"],
      ["otro rol", {}, { rol: "profesor" }, false, "rol"],
      ["otro canal", {}, { canal: "web" }, false, "canal"],
      ["ya confirmada", { estado: "confirmada" as never }, {}, false, "estado"],
      ["ejecutándose", { estado: "ejecutando" as never }, {}, false, "estado"],
      ["cancelada", { estado: "cancelada" as never }, {}, false, "estado"],
      ["vence justo ahora", { venceEn: AHORA }, {}, false, "vencida"],
      ["venció hace un minuto", { venceEn: new Date(AHORA.getTime() - MIN) }, {}, false, "vencida"],
      ["falta un milisegundo", { venceEn: new Date(AHORA.getTime() + 1) }, {}, true],
    ];
    for (const [nombre, p, q, esperado, motivo] of casos) {
      const r = puedeConfirmarse({ ...base, ...p }, { ...quien, ...q }, AHORA);
      assert.equal(r.ok, esperado, nombre);
      if (!r.ok) assert.equal(r.motivo, motivo, nombre);
    }
  });

  test("una pendiente cuya hora pasó figura como vencida", () => {
    assert.equal(estadoVisible(base, AHORA), "pendiente");
    assert.equal(estadoVisible({ ...base, venceEn: AHORA }, AHORA), "vencida");
    assert.equal(estadoVisible({ ...base, estado: "confirmada", venceEn: AHORA }, AHORA), "confirmada");
  });

  test("tope diario de Telegram: 30 por cuenta", () => {
    assert.equal(topeDiarioAlcanzado(29), false);
    assert.equal(topeDiarioAlcanzado(30), true);
    assert.equal(topeDiarioAlcanzado(31), true);
  });

  test("tope de mensajes al instituto por la vía del asistente: 5 por hora", () => {
    assert.equal(MAX_MENSAJES_AL_INSTITUTO_POR_HORA, 5);
    assert.equal(topePorHoraAlcanzado(4, MAX_MENSAJES_AL_INSTITUTO_POR_HORA), false);
    assert.equal(topePorHoraAlcanzado(5, MAX_MENSAJES_AL_INSTITUTO_POR_HORA), true);
  });

  test("el día de Argentina empieza a las 03:00 UTC", () => {
    // 02:00 UTC del 3 = 23:00 del 2 en Argentina
    assert.equal(inicioDelDiaEnArgentina(new Date("2030-01-03T02:00:00Z")).toISOString(), "2030-01-02T03:00:00.000Z");
    assert.equal(inicioDelDiaEnArgentina(new Date("2030-01-03T03:00:00Z")).toISOString(), "2030-01-03T03:00:00.000Z");
    assert.equal(inicioDelDiaEnArgentina(new Date("2030-01-03T20:00:00Z")).toISOString(), "2030-01-03T03:00:00.000Z");
  });

  test("una ejecución de más de un minuto está colgada", () => {
    assert.equal(limiteDeColgada(AHORA).getTime(), AHORA.getTime() - MIN);
  });

  test("quién puede proponer: rol y canal del tipo", () => {
    assert.equal(puedeProponer(["padre"], ["web", "telegram"], "padre", "telegram"), true);
    assert.equal(puedeProponer(["padre"], ["web", "telegram"], "admin", "web"), false);
    assert.equal(puedeProponer(["padre"], ["web"], "padre", "telegram"), false);
  });

  test("los ids de propuesta entran en callback_data: sin guiones y ida y vuelta de «p:<id>:si|no»", () => {
    const id = nuevoIdDePropuesta();
    assert.match(id, /^[0-9a-f]{32}$/);
    assert.notEqual(id, nuevoIdDePropuesta());
    for (const acepta of [true, false]) {
      const datos = datosDeAccion(id, acepta);
      assert.ok(Buffer.byteLength(datos) <= 64, datos);
      assert.deepEqual(leerBoton(datos), { tipo: "accion", id, acepta });
    }
    assert.equal(leerBoton("p:abc:quizas"), null);
    assert.equal(leerBoton("p::si"), null);
    assert.equal(leerBoton("p:a b:si"), null);
  });

  test("el resumen del mensaje lo arma el servidor y lleva el texto tal cual", () => {
    assert.equal(resumenDeMensajeAlInstituto("Hoy Sofía llega tarde"), "Mandar este mensaje al instituto (Mensajes):\n\n«Hoy Sofía llega tarde»");
  });

  test("si conviven, la propuesta tiene prioridad sobre navegar; sin propuesta, la última", () => {
    const nav = { type: "navigate", path: "/chat" } as const;
    const prop = { type: "propuesta", id: "x", tipo: "mensaje_al_instituto", resumen: "r", venceEn: "2030-01-01T00:00:00.000Z" } as const;
    assert.deepEqual(accionFinal([prop, nav]), [prop]);
    assert.deepEqual(accionFinal([nav, prop, nav]), [prop]);
    assert.deepEqual(accionFinal([nav, { type: "tutorial", id: "t" }]), [{ type: "tutorial", id: "t" }]);
    assert.deepEqual(accionFinal([]), []);
  });
});

describe("botones «Ya pagué» y «Avisar el motivo» de los avisos", () => {
  const ENVIO = "00000000-0000-0000-0000-000000000001";
  test("ida y vuelta de las letras y y m, en 64 bytes", () => {
    for (const accion of ["pague", "motivo"] as const) {
      const datos = datosDeBotonDeAviso(accion, ENVIO);
      assert.ok(Buffer.byteLength(datos) <= 64);
      assert.deepEqual(leerBotonDeAviso(datos), { accion, envioId: ENVIO });
    }
    assert.equal(datosDeBotonDeAviso("pague", ENVIO), `b:y:${ENVIO}`);
    assert.equal(datosDeBotonDeAviso("motivo", ENVIO), `b:m:${ENVIO}`);
    // Las de lectura de siempre no cambian.
    assert.equal(datosDeBotonDeAviso("deuda", ENVIO), `b:d:${ENVIO}`);
    assert.equal(leerBotonDeAviso(`b:z:${ENVIO}`), null);
  });

  test("deuda trae «Ya pagué», faltas trae «Avisar el motivo»; notas y observaciones ninguno", () => {
    const aviso = [{ envioId: ENVIO, alumno: "Sofía", propio: false }];
    const textos = (tipo: Parameters<typeof botonesDelAviso>[0]) => botonesDelAviso(tipo, aviso).map((f) => f.map((b) => b.texto));
    assert.deepEqual(textos("deuda"), [["Ver detalle"], ["Ya pagué"], ["Silenciar este tipo"]]);
    assert.deepEqual(textos("faltas"), [["Ver faltas"], ["Avisar el motivo"], ["Silenciar este tipo"]]);
    assert.deepEqual(textos("notas"), [["Ver notas"], ["Silenciar este tipo"]]);
    assert.deepEqual(textos("observaciones"), [["Ver observación"], ["Silenciar este tipo"]]);
  });

  test("con hermanos hay un botón por alumno, con su nombre", () => {
    const avisos = [
      { envioId: "e1", alumno: "Lucía", propio: false },
      { envioId: "e2", alumno: "Tomás", propio: false },
    ];
    const filas = botonesDelAviso("deuda", avisos).map((f) => f.map((b) => b.texto));
    assert.deepEqual(filas, [["Ver detalle de Lucía"], ["Ver detalle de Tomás"], ["Ya pagué de Lucía"], ["Ya pagué de Tomás"], ["Silenciar este tipo"]]);
  });

  test("textos de «Ya pagué»: con meses, varios meses, sin meses y adulto que estudia solo", () => {
    const f = (alumno: string, propio: boolean, meses: string[]) => textoDeYaPague({ alumno, propio, meses });
    assert.equal(f("Sofía", false, ["octubre"]), "Aviso que ya pagué las cuotas de octubre de Sofía. Si no las ven acreditadas, avísenme.");
    assert.equal(f("Sofía", false, ["octubre", "noviembre"]), "Aviso que ya pagué las cuotas de octubre y noviembre de Sofía. Si no las ven acreditadas, avísenme.");
    assert.equal(f("Sofía", false, []), "Aviso que ya pagué las cuotas de Sofía. Si no las ven acreditadas, avísenme.");
    assert.equal(f("Ana", true, ["octubre", "noviembre"]), "Aviso que ya pagué mis cuotas de octubre y noviembre. Si no las ven acreditadas, avísenme.");
    assert.equal(f("Ana", true, []), "Aviso que ya pagué mis cuotas. Si no las ven acreditadas, avísenme.");
  });

  test("«Avisar el motivo»: la pregunta, y el motivo va tal cual detrás de un encabezado fijo", () => {
    assert.equal(preguntaDelMotivo({ alumno: "Sofía", propio: false }), "Escribime (o mandame un audio con) el motivo de las faltas de Sofía.");
    assert.equal(preguntaDelMotivo({ alumno: "Ana", propio: true }), "Escribime (o mandame un audio con) el motivo de tus faltas.");
    assert.equal(textoDeMotivo({ alumno: "Sofía", propio: false }, "Estuvo con fiebre,  tres días"), "Motivo de las faltas de Sofía: Estuvo con fiebre,  tres días");
    assert.equal(textoDeMotivo({ alumno: "Ana", propio: true }, "Viajé"), "Motivo de mis faltas: Viajé");
  });
});
