import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, test } from "node:test";
import { estadosDeMeta, firmaValida } from "../src/modules/whatsapp/whatsapp.webhook";

const SECRETO = "secreto-de-prueba";
const cuerpo = Buffer.from(JSON.stringify({ object: "whatsapp_business_account", entry: [] }));
const firma = (b: Buffer, secreto = SECRETO) => `sha256=${createHmac("sha256", secreto).update(b).digest("hex")}`;

describe("firmaValida", () => {
  test("una firma correcta es válida", () => assert.equal(firmaValida(cuerpo, firma(cuerpo), SECRETO), true));
  test("una firma con otro secreto no es válida", () => assert.equal(firmaValida(cuerpo, firma(cuerpo, "otro"), SECRETO), false));
  test("sin encabezado, sin secreto o con un formato raro no es válida", () => {
    assert.equal(firmaValida(cuerpo, undefined, SECRETO), false);
    assert.equal(firmaValida(cuerpo, firma(cuerpo), undefined), false);
    assert.equal(firmaValida(cuerpo, "basura", SECRETO), false);
    assert.equal(firmaValida(cuerpo, "sha256=", SECRETO), false);
    assert.equal(firmaValida(cuerpo, `sha1=${firma(cuerpo).slice(7)}`, SECRETO), false);
  });
  test("un cuerpo alterado en un byte no es válido", () => {
    const alterado = Buffer.from(cuerpo);
    alterado[5] ^= 1;
    assert.equal(firmaValida(alterado, firma(cuerpo), SECRETO), false);
  });
  test("una firma de otro largo no rompe la comparación", () => assert.equal(firmaValida(cuerpo, "sha256=abcd", SECRETO), false));
});

describe("estadosDeMeta", () => {
  const payload = (statuses: unknown[]) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", statuses } }] }] });
  test("entregado, leído y fallido (con el motivo recortado); 'sent' se ignora", () => {
    const r = estadosDeMeta(
      payload([
        { id: "wamid.A", status: "sent" },
        { id: "wamid.B", status: "delivered" },
        { id: "wamid.C", status: "read" },
        { id: "wamid.D", status: "failed", errors: [{ code: 131026, title: "Message undeliverable", message: "x".repeat(500) }] },
      ]),
    );
    assert.deepEqual(r.map((e) => `${e.mensajeId}:${e.estado}`), ["wamid.B:entregado", "wamid.C:leido", "wamid.D:fallido"]);
    assert.ok((r[2].motivo ?? "").length <= 200);
    assert.ok((r[2].motivo ?? "").includes("131026"));
  });
  test("varias entradas y cambios se juntan", () => {
    const dos = { entry: [{ changes: [{ value: { statuses: [{ id: "a", status: "read" }] } }] }, { changes: [{ value: { statuses: [{ id: "b", status: "delivered" }] } }] }] };
    assert.deepEqual(estadosDeMeta(dos).map((e) => e.mensajeId), ["a", "b"]);
  });
  test("sin statuses (por ejemplo un mensaje entrante) o con basura, vacío", () => {
    assert.deepEqual(estadosDeMeta(payload([])), []);
    assert.deepEqual(estadosDeMeta({ entry: [{ changes: [{ value: { messages: [{ id: "x" }] } }] }] }), []);
    assert.deepEqual(estadosDeMeta(null), []);
    assert.deepEqual(estadosDeMeta("texto"), []);
    assert.deepEqual(estadosDeMeta({ entry: "mal" }), []);
    assert.deepEqual(estadosDeMeta(payload([{ status: "read" }, { id: 5, status: "read" }, { id: "z", status: "otra" }])), []);
  });
});
