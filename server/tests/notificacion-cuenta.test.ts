// cubre: notificaciones, whatsapp
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AvisoDeCuentaDeWhatsapp } from "../src/modules/notificaciones/notificacion.criterios";
import { textoDeAvisoDeCuenta } from "../src/modules/notificaciones/notificacion.cuenta";

const base: AvisoDeCuentaDeWhatsapp = { avisoId: "e1", evento: null, accountReviewStatus: null, decision: null, restricciones: 0, violationType: null, banState: null };

describe("aviso al administrador por un cambio en la cuenta de WhatsApp", () => {
  test("aprobada: buena noticia; rechazada: urgente", () => {
    assert.equal(textoDeAvisoDeCuenta({ ...base, decision: "APPROVED", accountReviewStatus: "APPROVED" })?.tono, "info");
    assert.match(textoDeAvisoDeCuenta({ ...base, decision: "APPROVED" })!.texto, /aprobó/);
    assert.equal(textoDeAvisoDeCuenta({ ...base, decision: "REJECTED" })?.tono, "danger");
  });

  test("una restricción cuenta cuántas; una infracción y un baneo avisan; restablecer es buena noticia", () => {
    assert.match(textoDeAvisoDeCuenta({ ...base, evento: "ACCOUNT_RESTRICTION", restricciones: 1 })!.texto, /una restricción/);
    assert.match(textoDeAvisoDeCuenta({ ...base, evento: "ACCOUNT_RESTRICTION", restricciones: 3 })!.texto, /3 restricciones/);
    assert.match(textoDeAvisoDeCuenta({ ...base, evento: "ACCOUNT_RESTRICTION" })!.texto, /sin detalle/);
    assert.equal(textoDeAvisoDeCuenta({ ...base, evento: "ACCOUNT_VIOLATION", violationType: "SCAM" })?.tono, "danger");
    assert.equal(textoDeAvisoDeCuenta({ ...base, evento: "DISABLED_UPDATE", banState: "DISABLE" })?.tono, "danger");
    assert.equal(textoDeAvisoDeCuenta({ ...base, evento: "DISABLED_UPDATE", banState: "REINSTATE", accountReviewStatus: "APPROVED" })?.tono, "info");
  });

  test("un cambio de revisión sin decisión (sigue pendiente) no avisa; el texto no lleva datos de la cuenta", () => {
    assert.equal(textoDeAvisoDeCuenta({ ...base, accountReviewStatus: "PENDING" }), null);
    const t = textoDeAvisoDeCuenta({ ...base, evento: "ACCOUNT_VIOLATION", violationType: "SCAM" })!.texto;
    assert.ok(!t.includes("SCAM"));
  });
});
