import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ConfigDeAviso, EstadoEnvio, PlantillaId } from "../src/modules/whatsapp/whatsapp.entity";
import { PLANTILLAS, textoDelMensaje } from "../src/modules/whatsapp/whatsapp.plantillas";
import {
  alertaElegible,
  ESPERA_SIN_SALDO_MS,
  formatoPosible,
  puedeProbarConSaldo,
  VENTANA_DE_ATENCION_MS,
  ventanaAbierta,
  decidirAvisoInicial,
  dentroDeLaFranja,
  esperaDeReintentoMs,
  claveDeGrupo,
  enumerar,
  mesEnArgentina,
  parametrosDelMensaje,
  parametrosDePlantilla,
  plantillaPara,
  proximoMomentoPermitido,
  recordatorioCorresponde,
  reintentosAgotados,
  telefonoParaWhatsapp,
} from "../src/modules/whatsapp/whatsapp.reglas";

const FRANJA = { horaDesde: 9, horaHasta: 20 };
const MIN = 60_000;
const DIA = 86_400_000;
const ahora = new Date("2026-11-25T15:00:00Z");
const hace = (ms: number) => new Date(ahora.getTime() - ms);
const config = (c: Partial<ConfigDeAviso> = {}): ConfigDeAviso => ({ avisarPorWhatsapp: true, diasEntreAvisos: 7, recordarCadaDias: null, maximoDeRecordatorios: 3, ...c });

describe("telefonoParaWhatsapp", () => {
  test("quita el + del formato normalizado", () => assert.equal(telefonoParaWhatsapp("+5491155551234"), "5491155551234"));
  test("sin teléfono o con formato no normalizado, null", () => {
    assert.equal(telefonoParaWhatsapp(null), null);
    assert.equal(telefonoParaWhatsapp("1155551234"), null);
    assert.equal(telefonoParaWhatsapp("abc"), null);
  });
});

describe("franja horaria (hora de Argentina, el servidor puede estar en UTC)", () => {
  test("los bordes de la franja 9–20", () => {
    assert.equal(dentroDeLaFranja(new Date("2026-11-25T11:59:00Z"), FRANJA), false); // 08:59
    assert.equal(dentroDeLaFranja(new Date("2026-11-25T12:00:00Z"), FRANJA), true); // 09:00
    assert.equal(dentroDeLaFranja(new Date("2026-11-25T22:59:00Z"), FRANJA), true); // 19:59
    assert.equal(dentroDeLaFranja(new Date("2026-11-25T23:00:00Z"), FRANJA), false); // 20:00
  });
  test("de madrugada espera a la mañana; de noche, a la mañana siguiente; dentro de la franja, ahora", () => {
    assert.equal(proximoMomentoPermitido(new Date("2026-11-25T07:00:00Z"), FRANJA).toISOString(), "2026-11-25T12:00:00.000Z");
    assert.equal(proximoMomentoPermitido(new Date("2026-11-25T23:30:00Z"), FRANJA).toISOString(), "2026-11-26T12:00:00.000Z");
    const dentro = new Date("2026-11-25T15:00:00Z");
    assert.equal(proximoMomentoPermitido(dentro, FRANJA).getTime(), dentro.getTime());
  });
});

describe("decidirAvisoInicial", () => {
  const base = { config: config(), abiertaEn: hace(DIA), activadoDesde: hace(10 * DIA), ultimoEnvioDelCaso: null, ahora };
  test("se crea con la regla encendida, alerta posterior a la activación y sin envío previo", () => assert.deepEqual(decidirAvisoInicial(base), { crear: true }));
  test("regla apagada para WhatsApp", () => assert.deepEqual(decidirAvisoInicial({ ...base, config: config({ avisarPorWhatsapp: false }) }), { crear: false, motivo: "apagado" }));
  test("alerta anterior a la activación: nada retroactivo", () => assert.deepEqual(decidirAvisoInicial({ ...base, abiertaEn: hace(11 * DIA) }), { crear: false, motivo: "no-activado" }));
  test("el mínimo entre avisos: 6 días repite, 7 no", () => {
    assert.deepEqual(decidirAvisoInicial({ ...base, ultimoEnvioDelCaso: hace(6 * DIA) }), { crear: false, motivo: "repetido" });
    assert.deepEqual(decidirAvisoInicial({ ...base, ultimoEnvioDelCaso: hace(7 * DIA) }), { crear: true });
  });
  test("sin fecha de activación (nunca conectado) es elegible", () => assert.deepEqual(decidirAvisoInicial({ ...base, activadoDesde: null }), { crear: true }));
  test("alertaElegible compara con la fecha de activación", () => {
    assert.equal(alertaElegible(hace(DIA), hace(2 * DIA)), true);
    assert.equal(alertaElegible(hace(3 * DIA), hace(2 * DIA)), false);
    assert.equal(alertaElegible(hace(3 * DIA), null), true);
  });
});

describe("recordatorioCorresponde", () => {
  const ultimo = (estado: EstadoEnvio, enviadoHace: number | null) => ({ estado, creadoEn: hace((enviadoHace ?? 0) + MIN), enviadoEn: enviadoHace === null ? null : hace(enviadoHace) });
  const base = {
    config: config({ recordarCadaDias: 3 }),
    abiertaEn: hace(10 * DIA),
    activadoDesde: hace(20 * DIA),
    ultimo: ultimo("enviado", 3 * DIA),
    inicialEnviado: true,
    recordatoriosHechos: 0,
    hayPendiente: false,
    ahora,
  };
  test("toca exactamente a los N días del último envío", () => assert.equal(recordatorioCorresponde(base), true));
  test("un día antes, no", () => assert.equal(recordatorioCorresponde({ ...base, ultimo: ultimo("enviado", 3 * DIA - 1000) }), false));
  test("con el máximo alcanzado, no", () => assert.equal(recordatorioCorresponde({ ...base, recordatoriosHechos: 3 }), false));
  test("con un envío pendiente, no", () => assert.equal(recordatorioCorresponde({ ...base, hayPendiente: true }), false));
  test("si el aviso inicial no se mandó, no", () => assert.equal(recordatorioCorresponde({ ...base, inicialEnviado: false }), false));
  test("sin recordatorios configurados o con la regla apagada, no", () => {
    assert.equal(recordatorioCorresponde({ ...base, config: config({ recordarCadaDias: null }) }), false);
    assert.equal(recordatorioCorresponde({ ...base, config: config({ recordarCadaDias: 3, avisarPorWhatsapp: false }) }), false);
  });
  test("alerta anterior a la activación, no", () => assert.equal(recordatorioCorresponde({ ...base, activadoDesde: hace(5 * DIA), abiertaEn: hace(10 * DIA) }), false));
  test("un recordatorio que falló (sin enviadoEn) no se vuelve a crear antes de tiempo: el plazo se mide desde que se creó", () => {
    const fallido = (hace: number) => ({ estado: "error" as const, creadoEn: hace === 0 ? ahora : new Date(ahora.getTime() - hace), enviadoEn: null });
    assert.equal(recordatorioCorresponde({ ...base, ultimo: fallido(60_000) }), false); // hace un minuto: el bucle de reintentos se frena
    assert.equal(recordatorioCorresponde({ ...base, ultimo: fallido(3 * DIA - 1000) }), false);
    assert.equal(recordatorioCorresponde({ ...base, ultimo: fallido(3 * DIA) }), true);
  });
  test("un recordatorio omitido tampoco se recrea antes de tiempo", () => {
    assert.equal(recordatorioCorresponde({ ...base, ultimo: { estado: "omitido", creadoEn: hace(DIA), enviadoEn: null } }), false);
  });
  test("sin ningún envío previo, no", () => assert.equal(recordatorioCorresponde({ ...base, ultimo: null }), false));
});

describe("reintentos", () => {
  test("espera creciente: 1, 5, 15, 60 y 180 minutos", () => {
    assert.deepEqual([1, 2, 3, 4, 5].map(esperaDeReintentoMs), [1 * MIN, 5 * MIN, 15 * MIN, 60 * MIN, 180 * MIN]);
  });
  test("se agota con 6 intentos o pasadas 24 horas", () => {
    assert.equal(reintentosAgotados(6, hace(MIN), ahora), true);
    assert.equal(reintentosAgotados(2, hace(25 * 60 * MIN), ahora), true);
    assert.equal(reintentosAgotados(2, hace(60 * MIN), ahora), false);
  });
});

describe("plantillas y parámetros", () => {
  test("plantilla según la regla y si es aviso inicial (0) o recordatorio", () => {
    assert.equal(plantillaPara("deuda_cuotas", 0), "babylon_cuotas_vencidas");
    assert.equal(plantillaPara("deuda_cuotas", 2), "babylon_cuotas_vencidas_recordatorio");
    assert.equal(plantillaPara("inasistencias_seguidas", 0), "babylon_faltas_seguidas");
    assert.equal(plantillaPara("inasistencias_seguidas", 1), "babylon_faltas_seguidas_recordatorio");
  });
  test("parámetros: deuda lleva 3, faltas lleva 4 (con el curso)", () => {
    assert.deepEqual(parametrosDePlantilla({ regla: "deuda_cuotas", responsable: "Marta", alumno: "Tomás Pérez", nivel: 3, curso: "Inglés Kids" }), ["Marta", "Tomás Pérez", "3"]);
    assert.deepEqual(parametrosDePlantilla({ regla: "inasistencias_seguidas", responsable: "Marta", alumno: "Tomás Pérez", nivel: 3, curso: "Inglés Kids" }), ["Marta", "Tomás Pérez", "3", "Inglés Kids"]);
    assert.deepEqual(parametrosDePlantilla({ regla: "inasistencias_seguidas", responsable: "Marta", alumno: "Tomás Pérez", nivel: 3, curso: null }), ["Marta", "Tomás Pérez", "3", "su curso"]);
  });});

describe("un mensaje por familia", () => {
  test("se agrupan los avisos del mismo responsable, regla y tipo", () => {
    const clave = (padreId: string | null, regla: "deuda_cuotas" | "inasistencias_seguidas", numero: number) => claveDeGrupo({ padreId, regla, numero });
    assert.equal(clave("p1", "deuda_cuotas", 0), clave("p1", "deuda_cuotas", 0));
    // Los recordatorios de hermanos se juntan aunque cada uno lleve su número.
    assert.equal(clave("p1", "deuda_cuotas", 1), clave("p1", "deuda_cuotas", 3));
    assert.notEqual(clave("p1", "deuda_cuotas", 0), clave("p1", "deuda_cuotas", 1));
    assert.notEqual(clave("p1", "deuda_cuotas", 0), clave("p1", "inasistencias_seguidas", 0));
    assert.notEqual(clave("p1", "deuda_cuotas", 0), clave("p2", "deuda_cuotas", 0));
    assert.equal(clave(null, "deuda_cuotas", 0), null);
  });
  test("el mes del gasto es el de Argentina", () => {
    // 1 de diciembre a la 01:00 de Argentina: diciembre.
    assert.deepEqual(mesEnArgentina(new Date("2026-12-01T04:00:00Z")), { desde: new Date("2026-12-01T03:00:00Z"), hasta: new Date("2027-01-01T03:00:00Z") });
    // 30 de noviembre a las 23:30 de Argentina (ya 1 de diciembre en UTC): sigue siendo noviembre.
    assert.deepEqual(mesEnArgentina(new Date("2026-12-01T02:30:00Z")), { desde: new Date("2026-11-01T03:00:00Z"), hasta: new Date("2026-12-01T03:00:00Z") });
  });
  test("enumerar", () => {
    assert.equal(enumerar([]), "");
    assert.equal(enumerar(["A"]), "A");
    assert.equal(enumerar(["A", "B"]), "A y B");
    assert.equal(enumerar(["A", "B", "C"]), "A, B y C");
  });
  test("deuda: el plural lo pone el sistema", () => {
    assert.deepEqual(parametrosDelMensaje("deuda_cuotas", [{ parametros: ["Marta", "Tomás Pérez", "1"] }]), ["Marta", "de Tomás Pérez (1 cuota)"]);
    assert.deepEqual(parametrosDelMensaje("deuda_cuotas", [{ parametros: ["Marta", "Tomás Pérez", "3"] }]), ["Marta", "de Tomás Pérez (3 cuotas)"]);
  });
  test("deuda de hermanos: un solo mensaje, ordenado por nombre", () => {
    const avisos = [{ parametros: ["Marta", "Tomás Pérez", "2"] }, { parametros: ["Marta", "Lucía Pérez", "1"] }];
    assert.deepEqual(parametrosDelMensaje("deuda_cuotas", avisos), ["Marta", "de Lucía Pérez (1 cuota) y de Tomás Pérez (2 cuotas)"]);
  });
  test("faltas: con el curso, y el mismo alumno en dos cursos aparece dos veces", () => {
    assert.deepEqual(parametrosDelMensaje("inasistencias_seguidas", [{ parametros: ["Marta", "Tomás Pérez", "3", "Kids 1"] }]), ["Marta", "de Tomás Pérez en Kids 1 (3 clases seguidas)"]);
    const avisos = [
      { parametros: ["Marta", "Tomás Pérez", "3", "Kids 2"] },
      { parametros: ["Marta", "Tomás Pérez", "2", "Kids 1"] },
      { parametros: ["Marta", "Ana Pérez", "4", "Teens A1"] },
    ];
    assert.deepEqual(parametrosDelMensaje("inasistencias_seguidas", avisos), ["Marta", "de Ana Pérez en Teens A1 (4 clases seguidas), de Tomás Pérez en Kids 1 (2 clases seguidas) y de Tomás Pérez en Kids 2 (3 clases seguidas)"]);
    // Una alerta sin curso guardó "su curso": no se nombra.
    assert.deepEqual(parametrosDelMensaje("inasistencias_seguidas", [{ parametros: ["Marta", "Tomás Pérez", "3", "su curso"] }]), ["Marta", "de Tomás Pérez (3 clases seguidas)"]);
  });
  test("un adulto que es su propio responsable: se le habla a él, sin repetir su nombre", () => {
    assert.deepEqual(parametrosDelMensaje("deuda_cuotas", [{ parametros: ["Juan", "Juan Gómez", "2"], propio: true }]), ["Juan", "a tu nombre (2 cuotas)"]);
    assert.deepEqual(parametrosDelMensaje("inasistencias_seguidas", [{ parametros: ["Juan", "Juan Gómez", "3", "Adults B1"], propio: true }]), ["Juan", "en tu cursada de Adults B1 (3 clases seguidas)"]);
    assert.deepEqual(parametrosDelMensaje("inasistencias_seguidas", [{ parametros: ["Juan", "Juan Gómez", "3", "su curso"], propio: true }]), ["Juan", "en tu cursada (3 clases seguidas)"]);
  });
  test("un adulto que además tiene hijos: lo suyo primero", () => {
    const avisos = [{ parametros: ["Juan", "Ana Gómez", "1"] }, { parametros: ["Juan", "Juan Gómez", "2"], propio: true }];
    assert.deepEqual(parametrosDelMensaje("deuda_cuotas", avisos), ["Juan", "a tu nombre (2 cuotas) y de Ana Gómez (1 cuota)"]);
  });
  test("un dato raro no rompe el mensaje", () => {
    assert.deepEqual(parametrosDelMensaje("deuda_cuotas", [{ parametros: ["Marta", "Tomás Pérez", "x"] }]), ["Marta", "de Tomás Pérez"]);
  });
});

describe("ventana de 24 h", () => {
  const ahora = new Date("2026-12-09T15:00:00.000Z");
  const hace = (ms: number) => new Date(ahora.getTime() - ms);
  test("sin mensajes de la familia está cerrada: solo plantilla", () => {
    assert.equal(ventanaAbierta(null, ahora), false);
    assert.equal(formatoPosible(null, ahora), "plantilla");
  });
  test("abierta hasta 24 h después del último mensaje de la familia (sin incluir el límite)", () => {
    assert.equal(formatoPosible(hace(60_000), ahora), "texto");
    assert.equal(ventanaAbierta(hace(VENTANA_DE_ATENCION_MS - 1), ahora), true);
    assert.equal(ventanaAbierta(hace(VENTANA_DE_ATENCION_MS), ahora), false);
  });
});

describe("pausa sin saldo", () => {
  const ahora = new Date("2026-12-09T15:00:00.000Z");
  const hace = (ms: number) => new Date(ahora.getTime() - ms);
  test("con saldo siempre se puede mandar", () => assert.equal(puedeProbarConSaldo(null, null, ahora), true));
  test("sin saldo se prueba de nuevo recién pasada la espera, contando desde la última prueba", () => {
    assert.equal(puedeProbarConSaldo(hace(60_000), null, ahora), false);
    assert.equal(puedeProbarConSaldo(hace(ESPERA_SIN_SALDO_MS), null, ahora), true);
    assert.equal(puedeProbarConSaldo(hace(5 * ESPERA_SIN_SALDO_MS), hace(60_000), ahora), false);
    assert.equal(puedeProbarConSaldo(hace(5 * ESPERA_SIN_SALDO_MS), hace(ESPERA_SIN_SALDO_MS), ahora), true);
  });
});

describe("plantillas", () => {
  const ids: PlantillaId[] = ["babylon_cuotas_vencidas", "babylon_faltas_seguidas", "babylon_cuotas_vencidas_recordatorio", "babylon_faltas_seguidas_recordatorio"];
  test("están las cuatro que usa el sistema, sin repetir", () => {
    assert.deepEqual(PLANTILLAS.map((p) => p.nombre).sort(), [...ids].sort());
    for (const regla of ["deuda_cuotas", "inasistencias_seguidas"] as const) for (const n of [0, 1]) assert.ok(PLANTILLAS.some((p) => p.nombre === plantillaPara(regla, n)));
  });
  test("cada una tiene exactamente {{1}} y {{2}}, y no empieza ni termina con una variable (Meta lo rechaza)", () => {
    for (const p of PLANTILLAS) {
      assert.deepEqual([...p.texto.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]), ["1", "2"], p.nombre);
      assert.ok(!/^\{\{/.test(p.texto) && !/\}\}[.!?]?$/.test(p.texto), p.nombre);
      assert.ok(p.texto.includes("Babylon Instituto de Inglés"), p.nombre);
      assert.ok(!p.texto.includes("English Institute"), p.nombre);
    }
  });
  const texto = (nombre: PlantillaId) => (PLANTILLAS.find((p) => p.nombre === nombre) as { texto: string }).texto;
  test("así lo lee una familia con dos hijos", () => {
    const msj = textoDelMensaje(texto("babylon_cuotas_vencidas"), parametrosDelMensaje("deuda_cuotas", [{ parametros: ["Marta", "Tomás Pérez", "2"] }, { parametros: ["Marta", "Lucía Pérez", "1"] }]));
    assert.equal(msj, "Hola Marta, te escribimos de Babylon Instituto de Inglés. Hay cuotas vencidas sin pagar de Lucía Pérez (1 cuota) y de Tomás Pérez (2 cuotas). Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá.");
  });
  test("así lo lee un adulto que estudia por su cuenta", () => {
    const deuda = textoDelMensaje(texto("babylon_cuotas_vencidas_recordatorio"), parametrosDelMensaje("deuda_cuotas", [{ parametros: ["Juan", "Juan Gómez", "2"], propio: true }]));
    assert.equal(deuda, "Hola Juan, te recordamos que en Babylon Instituto de Inglés siguen sin pagar cuotas vencidas a tu nombre (2 cuotas). Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá.");
    const faltas = textoDelMensaje(texto("babylon_faltas_seguidas"), parametrosDelMensaje("inasistencias_seguidas", [{ parametros: ["Juan", "Juan Gómez", "3", "Adults B1"], propio: true }]));
    assert.equal(faltas, "Hola Juan, te escribimos de Babylon Instituto de Inglés. Registramos faltas seguidas sin justificar en tu cursada de Adults B1 (3 clases seguidas). Si hubo un motivo, avisanos respondiendo este mensaje.");
  });
  test("los ejemplos que se mandan a revisión son como los mensajes reales", () => {
    assert.equal(PLANTILLAS[0].ejemplo[1], parametrosDelMensaje("deuda_cuotas", [{ parametros: ["Marta", "Tomás Pérez", "2"] }, { parametros: ["Marta", "Lucía Pérez", "1"] }])[1]);
    assert.equal(PLANTILLAS[1].ejemplo[1], parametrosDelMensaje("inasistencias_seguidas", [{ parametros: ["Marta", "Tomás Pérez", "3", "Kids 1"] }])[1]);
  });
});
