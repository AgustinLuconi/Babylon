// cubre: whatsapp
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EventoDeCuentaWhatsapp } from "../src/modules/whatsapp/whatsapp.entity";
import { resumirCuenta } from "../src/modules/whatsapp/whatsapp.service";
import { interpretarEvento } from "../src/modules/whatsapp/whatsapp.webhook";

// Los cuerpos siguen el formato de los ejemplos de la documentación de YCloud (webhook-examples/whatsapp-business-account-updated).
const actualizado = (cuenta: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  id: "evt_1",
  type: "whatsapp.business_account.updated",
  apiVersion: "v2",
  createTime: "2026-12-14T12:00:00.000Z",
  whatsappBusinessAccount: { id: "106681000000000", name: "Instituto", ...cuenta },
  ...extra,
});

describe("interpretarEvento: avisos de la cuenta", () => {
  test("una restricción trae el tipo y cuándo vence, y nunca el id de la cuenta ni el nombre del negocio", () => {
    const r = interpretarEvento(
      "whatsapp.business_account.updated",
      actualizado({
        updateEvent: "ACCOUNT_RESTRICTION",
        violationType: "DIRECT_SEND_UTILITY_CATEGORY_ABUSE_STRIKE_1",
        restrictions: [{ restrictionType: "RESTRICTED_BIZ_INITIATED_MESSAGING", expiration: "2026-12-21T08:00:00.000Z" }, { restrictionType: "RESTRICTED_ADD_PHONE_NUMBER_ACTION" }],
      }),
    );
    assert.equal(r.tipo, "cuenta");
    if (r.tipo !== "cuenta") return;
    assert.equal(r.evento.evento, "ACCOUNT_RESTRICTION");
    assert.equal(r.evento.violationType, "DIRECT_SEND_UTILITY_CATEGORY_ABUSE_STRIKE_1");
    assert.equal(r.evento.restricciones.length, 2);
    assert.equal(r.evento.restricciones[0]?.vence?.toISOString(), "2026-12-21T08:00:00.000Z");
    assert.equal(r.evento.restricciones[1]?.vence, null);
    assert.equal(r.evento.momento.toISOString(), "2026-12-14T12:00:00.000Z");
    const texto = JSON.stringify(r.evento);
    assert.ok(!texto.includes("106681000000000") && !texto.includes("Instituto"));
  });

  test("una infracción y un baneo (la fecha de Meta es texto, no se convierte)", () => {
    const v = interpretarEvento("whatsapp.business_account.updated", actualizado({ updateEvent: "ACCOUNT_VIOLATION", violationType: "SCAM" }));
    assert.equal(v.tipo === "cuenta" && v.evento.violationType, "SCAM");
    const b = interpretarEvento("whatsapp.business_account.updated", actualizado({ updateEvent: "DISABLED_UPDATE", banState: "DISABLE", banDate: "September 19, 2024" }));
    assert.equal(b.tipo === "cuenta" && b.evento.banState, "DISABLE");
    assert.equal(b.tipo === "cuenta" && b.evento.banDate, "September 19, 2024");
    const re = interpretarEvento("whatsapp.business_account.updated", actualizado({ updateEvent: "DISABLED_UPDATE", banState: "REINSTATE", accountReviewStatus: "APPROVED" }));
    assert.equal(re.tipo === "cuenta" && re.evento.accountReviewStatus, "APPROVED");
  });

  test("reviewed trae la decisión; una decisión rara no se guarda", () => {
    const ok = interpretarEvento("whatsapp.business_account.reviewed", { ...actualizado({ decision: "APPROVED", accountReviewStatus: "APPROVED" }), type: "whatsapp.business_account.reviewed" });
    assert.equal(ok.tipo, "cuenta");
    if (ok.tipo !== "cuenta") return;
    assert.equal(ok.evento.decision, "APPROVED");
    assert.equal(ok.evento.evento, null);
    const raro = interpretarEvento("whatsapp.business_account.reviewed", actualizado({ decision: "LO_QUE_SEA" }));
    assert.equal(raro.tipo === "cuenta" && raro.evento.decision, null);
  });

  test("los demás updateEvent, un cuerpo sin cuenta o sin id se ignoran", () => {
    assert.deepEqual(interpretarEvento("whatsapp.business_account.updated", actualizado({ updateEvent: "BUSINESS_CAPABILITY_UPDATE", maxPhoneNumbersPerWaba: 25 })), { tipo: "ignorar" });
    assert.deepEqual(interpretarEvento("whatsapp.business_account.updated", { id: "e", type: "x" }), { tipo: "ignorar" });
    assert.deepEqual(interpretarEvento("whatsapp.business_account.reviewed", { ...actualizado({ decision: "APPROVED" }), id: undefined }), { tipo: "ignorar" });
  });
});

describe("resumirCuenta", () => {
  const ahora = new Date("2026-12-14T12:00:00.000Z");
  const aviso = (id: string, momento: string, parte: Partial<EventoDeCuentaWhatsapp>): EventoDeCuentaWhatsapp => ({
    id, tipo: "whatsapp.business_account.updated", evento: null, accountReviewStatus: null, decision: null, restricciones: [], violationType: null, banState: null, banDate: null, momento: new Date(momento), ...parte,
  });

  test("sin avisos no se afirma nada", () => {
    const r = resumirCuenta([], ahora);
    assert.equal(r.ultimoAvisoEn, null);
    assert.deepEqual(r.revision, { estado: null, decision: null, desde: null });
    assert.equal(r.baneo, null);
    assert.deepEqual(r.restricciones, []);
  });

  test("toma lo último de cada cosa y marca la restricción vencida", () => {
    const r = resumirCuenta(
      [
        aviso("3", "2026-12-14T10:00:00Z", { tipo: "whatsapp.business_account.reviewed", decision: "APPROVED", accountReviewStatus: "APPROVED" }),
        aviso("2", "2026-12-10T10:00:00Z", { evento: "ACCOUNT_RESTRICTION", violationType: "X", restricciones: [{ tipo: "R1", vence: new Date("2026-12-12T00:00:00Z") }, { tipo: "R2", vence: new Date("2026-12-20T00:00:00Z") }, { tipo: "R3", vence: null }] }),
        aviso("1", "2026-12-01T10:00:00Z", { accountReviewStatus: "PENDING" }),
      ],
      ahora,
    );
    assert.equal(r.revision.estado, "APPROVED");
    assert.equal(r.revision.decision, "APPROVED");
    assert.deepEqual(r.restricciones.map((x) => [x.tipo, x.vigente]), [["R1", false], ["R2", true], ["R3", true]]);
    assert.equal(r.violacion, "X");
    assert.equal(r.avisos.length, 3);
    assert.equal(r.ultimoAvisoEn?.toISOString(), "2026-12-14T10:00:00.000Z");
  });
});
