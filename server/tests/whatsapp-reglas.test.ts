import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ConfigDeAviso, EstadoEnvio } from "../src/modules/whatsapp/whatsapp.entity";
import {
  alertaElegible,
  decidirAvisoInicial,
  dentroDeLaFranja,
  esperaDeReintentoMs,
  parametrosDePlantilla,
  plantillaPara,
  proximoMomentoPermitido,
  recordatorioCorresponde,
  reintentosAgotados,
  telefonoParaMeta,
} from "../src/modules/whatsapp/whatsapp.reglas";

const FRANJA = { horaDesde: 9, horaHasta: 20 };
const MIN = 60_000;
const DIA = 86_400_000;
const ahora = new Date("2026-11-25T15:00:00Z");
const hace = (ms: number) => new Date(ahora.getTime() - ms);
const config = (c: Partial<ConfigDeAviso> = {}): ConfigDeAviso => ({ avisarPorWhatsapp: true, diasEntreAvisos: 7, recordarCadaDias: null, maximoDeRecordatorios: 3, ...c });

describe("telefonoParaMeta", () => {
  test("quita el + del formato normalizado", () => assert.equal(telefonoParaMeta("+5491155551234"), "5491155551234"));
  test("sin teléfono o con formato no normalizado, null", () => {
    assert.equal(telefonoParaMeta(null), null);
    assert.equal(telefonoParaMeta("1155551234"), null);
    assert.equal(telefonoParaMeta("abc"), null);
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
  });
});
