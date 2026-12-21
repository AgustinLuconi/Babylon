import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, test } from "node:test";
import { firmaValida, interpretarEvento, sobreDelEvento, telefonoDeEvento } from "../src/modules/whatsapp/whatsapp.webhook";

const SECRETO = "whsec_prueba";
const AHORA = Date.UTC(2026, 11, 9, 15, 0, 0);
const T = Math.floor(AHORA / 1000);
const cuerpo = Buffer.from(JSON.stringify({ id: "evt_1", type: "whatsapp.message.updated" }));
// Así firma YCloud: HMAC-SHA256 de `<t>.<cuerpo crudo>` con el secreto del endpoint.
const firma = (b: Buffer, t = T, secreto = SECRETO) => `t=${t},s=${createHmac("sha256", secreto).update(`${t}.`).update(b).digest("hex")}`;

describe("firmaValida (YCloud-Signature)", () => {
  test("una firma correcta es válida", () => assert.equal(firmaValida(cuerpo, firma(cuerpo), SECRETO, AHORA), true));
  test("con espacios entre los campos también", () => assert.equal(firmaValida(cuerpo, firma(cuerpo).replace(",", ", "), SECRETO, AHORA), true));
  test("una firma con otro secreto no es válida", () => assert.equal(firmaValida(cuerpo, firma(cuerpo, T, "otro"), SECRETO, AHORA), false));
  test("un cuerpo alterado en un byte no es válido", () => {
    const alterado = Buffer.from(cuerpo);
    alterado[5] ^= 1;
    assert.equal(firmaValida(alterado, firma(cuerpo), SECRETO, AHORA), false);
  });
  test("cambiar el timestamp invalida la firma (el timestamp es parte de lo firmado)", () => {
    const s = firma(cuerpo).split(",s=")[1];
    assert.equal(firmaValida(cuerpo, `t=${T + 1},s=${s}`, SECRETO, AHORA), false);
  });
  test("una firma de hace más de 5 minutos (o del futuro) no es válida", () => {
    assert.equal(firmaValida(cuerpo, firma(cuerpo, T - 301), SECRETO, AHORA), false);
    assert.equal(firmaValida(cuerpo, firma(cuerpo, T + 301), SECRETO, AHORA), false);
    assert.equal(firmaValida(cuerpo, firma(cuerpo, T - 299), SECRETO, AHORA), true);
  });
  test("sin encabezado, sin secreto o con un formato raro no es válida", () => {
    assert.equal(firmaValida(cuerpo, undefined, SECRETO, AHORA), false);
    assert.equal(firmaValida(cuerpo, firma(cuerpo), undefined, AHORA), false);
    assert.equal(firmaValida(cuerpo, "basura", SECRETO, AHORA), false);
    assert.equal(firmaValida(cuerpo, `s=${"a".repeat(64)}`, SECRETO, AHORA), false);
    assert.equal(firmaValida(cuerpo, `t=${T},t=${T},s=${"a".repeat(64)}`, SECRETO, AHORA), false);
    assert.equal(firmaValida(cuerpo, `t=${T},s=abcd`, SECRETO, AHORA), false);
    assert.equal(firmaValida(cuerpo, `sha256=${"a".repeat(64)}`, SECRETO, AHORA), false);
  });
  test("acepta si alguna de varias firmas es la correcta (rotación del secreto)", () => {
    assert.equal(firmaValida(cuerpo, `t=${T},s=${"0".repeat(64)},${firma(cuerpo).split(",")[1]}`, SECRETO, AHORA), true);
  });
});

describe("sobreDelEvento y telefonoDeEvento", () => {
  test("lee id y tipo; sin alguno de los dos no hay evento", () => {
    assert.deepEqual(sobreDelEvento({ id: "evt_1", type: "x", apiVersion: "v2" }), { id: "evt_1", tipo: "x" });
    assert.equal(sobreDelEvento({ type: "x" }), null);
    assert.equal(sobreDelEvento({ id: "evt_1" }), null);
    assert.equal(sobreDelEvento([]), null);
    assert.equal(sobreDelEvento({ id: "x".repeat(129), type: "x" }), null);
  });
  test("teléfono E.164 → solo dígitos; cualquier otra cosa, null", () => {
    assert.equal(telefonoDeEvento("+5491155551234"), "5491155551234");
    assert.equal(telefonoDeEvento("5491155551234"), "5491155551234");
    assert.equal(telefonoDeEvento("+54 9 11"), null);
    // Un celular argentino sin el 9 de los móviles se compara igual que el de la ficha.
    assert.equal(telefonoDeEvento("+541155551234"), "5491155551234");
    assert.equal(telefonoDeEvento("+543584123456"), "5493584123456");
    // Otros países quedan como vienen.
    assert.equal(telefonoDeEvento("+34612345678"), "34612345678");
    assert.equal(telefonoDeEvento(undefined), null);
  });
});

describe("interpretarEvento", () => {
  const estado = (m: Record<string, unknown>) => interpretarEvento("whatsapp.message.updated", { id: "evt", type: "whatsapp.message.updated", whatsappMessage: { id: "yc1", wabaId: "w", from: "+5493584000000", ...m } });

  test("entregado y leído traen el precio definitivo; accepted y sent no cambian nada", () => {
    const entregado = estado({ status: "delivered", externalId: "envio-1", totalPrice: 0.026, currency: "USD", pricingCategory: "utility" });
    assert.deepEqual(entregado, { tipo: "estado", mensajeId: "yc1", referencia: "envio-1", estado: "entregado", motivo: null, sinSaldo: false, precio: 0.026, moneda: "USD", categoriaDePrecio: "utility" });
    assert.equal(estado({ status: "read" }).tipo === "estado" && (estado({ status: "read" }) as { estado: string }).estado, "leido");
    assert.deepEqual(estado({ status: "accepted", totalPrice: 0.03 }), { tipo: "ignorar" });
    assert.deepEqual(estado({ status: "sent", totalPrice: 0.03 }), { tipo: "ignorar" });
  });

  test("fallido: motivo recortado, sin precio, y detecta la falta de saldo", () => {
    const f = estado({ status: "failed", errorCode: "131026", errorMessage: `Message undeliverable ${"x".repeat(500)}`, totalPrice: 0.03 });
    assert.equal(f.tipo, "estado");
    if (f.tipo !== "estado") return;
    assert.equal(f.estado, "fallido");
    assert.equal(f.sinSaldo, false);
    assert.equal(f.precio, null);
    assert.ok((f.motivo ?? "").startsWith("WhatsApp informó que no se entregó (131026)"));
    assert.ok((f.motivo ?? "").length <= 200);
    const s = estado({ status: "failed", errorCode: "BALANCE_INSUFFICIENT" });
    assert.equal(s.tipo === "estado" && s.sinSaldo, true);
  });

  test("un mensaje de una familia se guarda como entrante, con su texto", () => {
    const r = interpretarEvento("whatsapp.inbound_message.received", {
      id: "evt",
      type: "whatsapp.inbound_message.received",
      createTime: "2026-12-09T15:00:01.000Z",
      whatsappInboundMessage: { id: "in1", wamid: "wamid.X", from: "+5491155551234", to: "+5493584000000", type: "text", sendTime: "2026-12-09T15:00:00.000Z", text: { body: "Hola, ¿cuánto debo?" } },
    });
    assert.deepEqual(r, { tipo: "mensaje", mensaje: { id: "in1", direccion: "entrante", telefono: "5491155551234", tipo: "text", texto: "Hola, ¿cuánto debo?", momento: new Date("2026-12-09T15:00:00.000Z"), estado: null } });
  });

  test("un mensaje de grupo o sin remitente se ignora", () => {
    const base = { id: "in1", from: "+5491155551234", type: "text", sendTime: "2026-12-09T15:00:00.000Z" };
    assert.deepEqual(interpretarEvento("whatsapp.inbound_message.received", { whatsappInboundMessage: { ...base, groupId: "g1" } }), { tipo: "ignorar" });
    assert.deepEqual(interpretarEvento("whatsapp.inbound_message.received", { whatsappInboundMessage: { ...base, from: undefined } }), { tipo: "ignorar" });
  });

  test("lo que escribe el instituto desde la app del celular es un eco (al teléfono de la familia), nunca algo a responder", () => {
    const r = interpretarEvento("whatsapp.smb.message.echoes", {
      id: "evt",
      type: "whatsapp.smb.message.echoes",
      whatsappMessage: { id: "eco1", wabaId: "w", from: "+5493584000000", to: "+5491155551234", type: "text", text: { body: "Te espero el lunes" }, status: "sent", sendTime: "2026-12-09T16:00:00.000Z" },
    });
    assert.equal(r.tipo, "mensaje");
    if (r.tipo !== "mensaje") return;
    assert.equal(r.mensaje.direccion, "eco");
    assert.equal(r.mensaje.telefono, "5491155551234");
  });

  test("tipos desconocidos o cuerpos raros se ignoran", () => {
    assert.deepEqual(interpretarEvento("contact.created", { contactCreated: {} }), { tipo: "ignorar" });
    assert.deepEqual(interpretarEvento("whatsapp.message.updated", null), { tipo: "ignorar" });
    assert.deepEqual(interpretarEvento("whatsapp.message.updated", { whatsappMessage: { status: "delivered" } }), { tipo: "ignorar" });
  });
});
