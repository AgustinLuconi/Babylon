import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { leerEntorno, type EntornoWhatsapp } from "../src/modules/whatsapp/whatsapp.entorno";
import { elegirMensajero, type PedidoDeEnvio } from "../src/modules/whatsapp/whatsapp.mensajero";
import { MensajeroDeRegistro } from "../src/modules/whatsapp/whatsapp.mensajero.registro";
import { MensajeroFalso } from "../src/modules/whatsapp/whatsapp.mensajero.falso";
import { MensajeroYCloud, motivoDeRed } from "../src/modules/whatsapp/whatsapp.mensajero.ycloud";

const CLAVE = "CLAVE-SECRETA-YCLOUD";
const REMITENTE = "+5493584000000";
const pedido: PedidoDeEnvio = { destino: "5491155551234", plantilla: "babylon_cuotas_vencidas", idioma: "es_AR", parametros: ["Marta", "Tomás Pérez", "3"], referencia: "envio-1" };

interface Recibido {
  metodo?: string;
  url?: string;
  clave?: string;
  cuerpo: unknown;
}
let respuesta: { estado: number; cuerpo: unknown; cabeceras?: Record<string, string> } = { estado: 200, cuerpo: {} };
let recibidos: Recibido[] = [];
let servidor: Server;
let baseUrl = "";

// Un servidor HTTP local hace de YCloud: las pruebas nunca salen a la red.
before(async () => {
  servidor = createServer((req: IncomingMessage, res) => {
    let datos = "";
    req.on("data", (c) => (datos += c));
    req.on("end", () => {
      recibidos.push({ metodo: req.method, url: req.url, clave: req.headers["x-api-key"] as string | undefined, cuerpo: datos ? JSON.parse(datos) : null });
      res.writeHead(respuesta.estado, { "content-type": "application/json", ...respuesta.cabeceras });
      res.end(JSON.stringify(respuesta.cuerpo));
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  baseUrl = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
after(() => servidor.close());

const ycloud = (extra: Partial<ConstructorParameters<typeof MensajeroYCloud>[0]> = {}) =>
  new MensajeroYCloud({ apiKey: CLAVE, remitente: REMITENTE, baseUrl, modo: "conectado", soloA: null, ...extra });
const responder = (estado: number, cuerpo: unknown = {}, cabeceras?: Record<string, string>) => {
  respuesta = { estado, cuerpo, cabeceras };
  recibidos = [];
};
const error = (status: number, code: string, message = "x") => ({ error: { status, code, message, requestId: "req_1" } });

// Captura lo que se imprime mientras corre `f`.
async function capturandoConsola<T>(f: () => Promise<T>): Promise<{ resultado: T; salida: string }> {
  const originales = { log: console.log, error: console.error, warn: console.warn };
  let salida = "";
  for (const k of ["log", "error", "warn"] as const) console[k] = (...a: unknown[]) => void (salida += a.map(String).join(" ") + "\n");
  try {
    return { resultado: await f(), salida };
  } finally {
    Object.assign(console, originales);
  }
}

describe("MensajeroYCloud", () => {
  test("manda la plantilla encolada con la clave, remitente y destino en E.164, la referencia y los parámetros en orden", async () => {
    responder(200, { id: "63f5d8d1a4b2", status: "accepted" });
    const r = await ycloud().enviarPlantilla(pedido);
    assert.deepEqual(r, { ok: true, mensajeId: "63f5d8d1a4b2" });
    assert.equal(recibidos.length, 1);
    assert.equal(recibidos[0].metodo, "POST");
    assert.equal(recibidos[0].url, "/whatsapp/messages");
    assert.equal(recibidos[0].clave, CLAVE);
    assert.deepEqual(recibidos[0].cuerpo, {
      from: REMITENTE,
      to: "+5491155551234",
      externalId: "envio-1",
      type: "template",
      template: {
        name: "babylon_cuotas_vencidas",
        language: { code: "es_AR" },
        components: [{ type: "body", parameters: [{ type: "text", text: "Marta" }, { type: "text", text: "Tomás Pérez" }, { type: "text", text: "3" }] }],
      },
    });
  });

  test("una plantilla sin parámetros no manda componentes", async () => {
    responder(200, { id: "m1" });
    await ycloud().enviarPlantilla({ destino: "5491155551234", plantilla: "hello_world", idioma: "en_US", parametros: [] });
    assert.deepEqual((recibidos[0].cuerpo as { template: unknown }).template, { name: "hello_world", language: { code: "en_US" } });
  });

  test("manda texto libre", async () => {
    responder(200, { id: "m2" });
    const r = await ycloud().enviarTexto({ destino: "5491155551234", texto: "Hola, ya registramos el pago." });
    assert.deepEqual(r, { ok: true, mensajeId: "m2" });
    assert.deepEqual(recibidos[0].cuerpo, { from: REMITENTE, to: "+5491155551234", type: "text", text: { body: "Hola, ya registramos el pago." } });
  });

  test("sin saldo: no es definitivo y lo marca como sin saldo", async () => {
    responder(403, error(403, "BALANCE_INSUFFICIENT", "Insufficient balance"));
    const r = await ycloud().enviarPlantilla(pedido);
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.definitivo, false);
    assert.equal(r.ok === false && r.sinSaldo, true);
  });

  test("límites (respetando Retry-After), errores del servidor, credenciales y conexión rechazada son transitorios", async () => {
    responder(429, error(429, "TOO_MANY_REQUESTS"), { "retry-after": "30" });
    const limite = await ycloud().enviarPlantilla(pedido);
    assert.equal(limite.ok === false && limite.definitivo, false);
    assert.equal(limite.ok === false && limite.esperarMs, 30_000);
    for (const [estado, codigo] of [[500, "INTERNAL_SERVER_ERROR"], [503, "SERVICE_UNAVAILABLE"], [401, "UNAUTHORIZED"], [403, "WHATSAPP_TEMPLATE_UNAVAILABLE"], [403, "WHATSAPP_PHONE_NUMBER_UNAVAILABLE"]] as const) {
      responder(estado, error(estado, codigo));
      const r = await ycloud().enviarPlantilla(pedido);
      assert.equal(r.ok === false && r.definitivo, false, `${estado} ${codigo}`);
      assert.equal(r.ok === false && r.sinSaldo, undefined, `${estado} ${codigo}`);
    }
    const rechazada = await ycloud({ baseUrl: "http://127.0.0.1:1" }).enviarPlantilla(pedido);
    assert.equal(rechazada.ok === false && rechazada.definitivo, false);
  });

  test("destinatario dado de baja o bloqueado y datos inválidos son definitivos", async () => {
    for (const [estado, codigo] of [[403, "RECIPIENT_UNSUBSCRIBED"], [403, "RECIPIENT_IN_BLOCK_LIST"], [400, "PARAM_INVALID"], [400, "BAD_REQUEST"]] as const) {
      responder(estado, error(estado, codigo));
      const r = await ycloud().enviarPlantilla(pedido);
      assert.equal(r.ok === false && r.definitivo, true, codigo);
    }
  });

  test("una respuesta 200 sin id no se da por enviada", async () => {
    responder(200, { status: "accepted" });
    const r = await ycloud().enviarPlantilla(pedido);
    assert.equal(r.ok === false && r.definitivo, false);
  });

  test("la clave no aparece en el motivo ni en lo que se imprime, y el motivo es corto", async () => {
    responder(400, error(400, "BAD_REQUEST", `Clave ${CLAVE} inválida ${"x".repeat(500)}`));
    const { resultado, salida } = await capturandoConsola(() => ycloud().enviarPlantilla(pedido));
    const motivo = resultado.ok === false ? resultado.motivo : "";
    assert.equal(motivo.includes(CLAVE), false);
    assert.equal(salida.includes(CLAVE), false);
    assert.ok(motivo.length <= 200);
    assert.ok(motivo.includes("BAD_REQUEST"));
  });

  test("consultarSaldo lee el monto y la moneda", async () => {
    responder(200, { amount: 10.5, currency: "USD" });
    assert.deepEqual(await ycloud().consultarSaldo(), { ok: true, monto: 10.5, moneda: "USD" });
    assert.equal(recibidos[0].metodo, "GET");
    assert.equal(recibidos[0].url, "/balance");
    responder(401, error(401, "UNAUTHORIZED"));
    const r = await ycloud().consultarSaldo();
    assert.equal(r.ok, false);
  });

  test("consultarCuenta devuelve el estado sin nombres, números ni ids", async () => {
    responder(200, {
      id: "waba-1",
      name: "Nombre del negocio",
      businessName: "Razón social",
      businessId: "1234567890",
      primaryFundingId: "999888777",
      accountReviewStatus: "PENDING",
      businessVerificationStatus: "pending",
      paymentMethodAttached: false,
      currency: "USD",
      whatsappBusinessManagerMessagingLimit: "TIER_250",
      ownershipType: "CLIENT_OWNED",
      restrictions: [{ restrictionType: "RESTRICTED_ADD_PHONE_NUMBER_ACTION", expiration: "2027-01-01T00:00:00Z" }],
    });
    const r = await ycloud().consultarCuenta("waba-1");
    assert.equal(`${recibidos[0].metodo} ${recibidos[0].url}`, "GET /whatsapp/businessAccounts/waba-1");
    assert.ok(r.ok);
    assert.equal(r.cuenta.accountReviewStatus, "PENDING");
    assert.equal(r.cuenta.paymentMethodAttached, false);
    assert.equal(r.cuenta.primaryFundingIdCargado, true);
    assert.equal(r.cuenta.whatsappBusinessManagerMessagingLimit, "TIER_250");
    assert.deepEqual(r.cuenta.restricciones, [{ tipo: "RESTRICTED_ADD_PHONE_NUMBER_ACTION", vence: "2027-01-01T00:00:00Z" }]);
    const texto = JSON.stringify(r.cuenta);
    for (const sensible of ["Nombre del negocio", "Razón social", "1234567890", "999888777", "waba-1"]) assert.equal(texto.includes(sensible), false, sensible);
  });

  test("cuentaDelRemitente encuentra la cuenta (WABA) del número del instituto", async () => {
    responder(200, { items: [{ phoneNumber: "+5491100000000", wabaId: "otra" }, { phoneNumber: REMITENTE, wabaId: "waba-1" }] });
    assert.deepEqual(await ycloud().cuentaDelRemitente(), { ok: true, wabaId: "waba-1" });
    assert.equal(`${recibidos[0].metodo} ${recibidos[0].url}`, "GET /whatsapp/phoneNumbers");
    responder(200, { items: [{ phoneNumber: "+5491100000000", wabaId: "otra" }] });
    assert.equal((await ycloud().cuentaDelRemitente()).ok, false);
  });

  test("consultarPlantilla: estado, motivo del rechazo y texto; 404 es que todavía no existe", async () => {
    responder(200, { name: "babylon_cuotas_vencidas", status: "REJECTED", reason: "INVALID_FORMAT", components: [{ type: "BODY", text: "Hola {{1}}" }] });
    assert.deepEqual(await ycloud().consultarPlantilla("waba-1", "babylon_cuotas_vencidas", "es_AR"), { ok: true, existe: true, estado: "REJECTED", motivo: "INVALID_FORMAT", texto: "Hola {{1}}" });
    assert.equal(recibidos[0].url, "/whatsapp/templates/waba-1/babylon_cuotas_vencidas/es_AR");
    responder(404, error(404, "NOT_FOUND"));
    assert.deepEqual(await ycloud().consultarPlantilla("waba-1", "babylon_cuotas_vencidas", "es_AR"), { ok: true, existe: false });
    responder(401, error(401, "UNAUTHORIZED"));
    const r = await ycloud().consultarPlantilla("waba-1", "x", "es_AR");
    assert.ok(!r.ok && r.motivo.includes("UNAUTHORIZED") && !r.motivo.includes(CLAVE));
  });

  test("crearPlantilla manda el cuerpo con la categoría, el idioma y un ejemplo por variable", async () => {
    responder(200, { name: "babylon_cuotas_vencidas", status: "PENDING" });
    const r = await ycloud().crearPlantilla("waba-1", { nombre: "babylon_cuotas_vencidas", idioma: "es_AR", categoria: "UTILITY", texto: "Hola {{1}}, {{2}}.", ejemplo: ["Marta", "de Tomás Pérez (2 cuotas)"] });
    assert.deepEqual(r, { ok: true, estado: "PENDING" });
    assert.equal(`${recibidos[0].metodo} ${recibidos[0].url}`, "POST /whatsapp/templates");
    assert.deepEqual(recibidos[0].cuerpo, {
      wabaId: "waba-1",
      name: "babylon_cuotas_vencidas",
      language: "es_AR",
      category: "UTILITY",
      components: [{ type: "BODY", text: "Hola {{1}}, {{2}}.", example: { body_text: [["Marta", "de Tomás Pérez (2 cuotas)"]] } }],
    });
    responder(400, error(400, "WHATSAPP_TEMPLATE_INVALID", `clave ${CLAVE}`));
    const mal = await ycloud().crearPlantilla("waba-1", { nombre: "x", idioma: "es_AR", categoria: "UTILITY", texto: "Hola", ejemplo: [] });
    assert.ok(!mal.ok && !mal.motivo.includes(CLAVE));
  });

  test("permiteEnviarA respeta la lista de números de prueba", () => {
    const m = ycloud({ modo: "solo-pruebas", soloA: ["5491155551234"] });
    assert.equal(m.permiteEnviarA("5491155551234"), true);
    assert.equal(m.permiteEnviarA("5493515550000"), false);
    assert.equal(ycloud().permiteEnviarA("5493515550000"), true);
  });
});

describe("elegirMensajero", () => {
  const e = (c: Partial<EntornoWhatsapp> = {}): EntornoWhatsapp => ({ soloA: [], enPausa: false, ...c });
  test("sin credenciales solo registra", () => {
    const m = elegirMensajero(e());
    assert.equal(m.modo, "sin-conectar");
    assert.ok(m instanceof MensajeroDeRegistro);
  });
  test("con credenciales y entorno producción está conectado a YCloud", () => {
    const m = elegirMensajero(e({ apiKey: CLAVE, remitente: REMITENTE, entorno: "produccion" }));
    assert.ok(m instanceof MensajeroYCloud);
    assert.equal(m.modo, "conectado");
    assert.equal(m.permiteEnviarA("5493515550000"), true);
  });
  test("con credenciales y otro entorno (o ninguno), solo a la lista de pruebas", () => {
    const m = elegirMensajero(e({ apiKey: CLAVE, remitente: REMITENTE, entorno: "staging", soloA: ["5491155551234"] }));
    assert.equal(m.modo, "solo-pruebas");
    assert.equal(m.permiteEnviarA("5491155551234"), true);
    assert.equal(m.permiteEnviarA("5493515550000"), false);
    assert.equal(elegirMensajero(e({ apiKey: CLAVE, remitente: REMITENTE })).modo, "solo-pruebas");
  });
});

describe("leerEntorno", () => {
  const leer = (env: Record<string, string>) => leerEntorno(env as NodeJS.ProcessEnv);
  test("sin nada: sin credenciales y sin números de prueba", () => {
    assert.deepEqual(leer({}), { apiKey: undefined, remitente: undefined, secretoWebhook: undefined, entorno: undefined, soloA: [], enPausa: true });
  });
  test("lee las variables, recorta espacios y trata un valor vacío como ausente", () => {
    const e = leer({ YCLOUD_API_KEY: ` ${CLAVE} `, YCLOUD_NUMERO_REMITENTE: REMITENTE, YCLOUD_WEBHOOK_SECRET: "whsec_x", WHATSAPP_ENTORNO: "produccion", WHATSAPP_SOLO_A: " 5491155551234 , 5493515550000 " });
    assert.deepEqual(e, { apiKey: CLAVE, remitente: REMITENTE, secretoWebhook: "whsec_x", entorno: "produccion", soloA: ["5491155551234", "5493515550000"], enPausa: true });
    assert.equal(leer({ YCLOUD_API_KEY: "  ", YCLOUD_NUMERO_REMITENTE: "" }).apiKey, undefined);
  });
  test("WhatsApp queda en pausa salvo WHATSAPP_EN_PAUSA=no; otro valor no deja arrancar", () => {
    assert.equal(leer({}).enPausa, true);
    assert.equal(leer({ WHATSAPP_EN_PAUSA: "" }).enPausa, true);
    assert.equal(leer({ WHATSAPP_EN_PAUSA: "si" }).enPausa, true);
    assert.equal(leer({ WHATSAPP_EN_PAUSA: " no " }).enPausa, false);
    assert.throws(() => leer({ WHATSAPP_EN_PAUSA: "false" }), /WHATSAPP_EN_PAUSA/);
  });
  test("una credencial sin la otra no deja arrancar", () => {
    assert.throws(() => leer({ YCLOUD_API_KEY: CLAVE }), /van juntas/);
    assert.throws(() => leer({ YCLOUD_NUMERO_REMITENTE: REMITENTE }), /van juntas/);
  });
  test("un remitente o un número de prueba mal escritos no dejan arrancar, sin mostrar la clave", () => {
    assert.throws(() => leer({ YCLOUD_API_KEY: CLAVE, YCLOUD_NUMERO_REMITENTE: "3584000000" }), /E\.164/);
    assert.throws(() => leer({ WHATSAPP_SOLO_A: "+5491155551234" }), /549 \+ 10 dígitos/);
    try {
      leer({ YCLOUD_API_KEY: CLAVE, YCLOUD_NUMERO_REMITENTE: "mal" });
    } catch (err) {
      assert.equal(String(err).includes(CLAVE), false);
    }
  });
});

describe("MensajeroDeRegistro y MensajeroFalso", () => {
  test("el de registro responde ok con un id de registro y no imprime el teléfono completo", async () => {
    const { resultado, salida } = await capturandoConsola(() => new MensajeroDeRegistro().enviarPlantilla(pedido));
    assert.equal(resultado.ok === true && resultado.mensajeId.startsWith("registro:"), true);
    assert.equal(salida.includes(pedido.destino), false);
    assert.ok(salida.includes("1234"));
    const texto = await capturandoConsola(() => new MensajeroDeRegistro().enviarTexto({ destino: pedido.destino, texto: "hola" }));
    assert.equal(texto.resultado.ok === true && texto.resultado.mensajeId.startsWith("registro:"), true);
    assert.equal(texto.salida.includes(pedido.destino), false);
  });
  test("el falso devuelve las respuestas en orden y guarda lo que recibió", async () => {
    const f = new MensajeroFalso([{ ok: true, mensajeId: "a" }, { ok: false, definitivo: true, motivo: "m" }]);
    assert.deepEqual(await f.enviarPlantilla(pedido), { ok: true, mensajeId: "a" });
    assert.deepEqual(await f.enviarPlantilla(pedido), { ok: false, definitivo: true, motivo: "m" });
    assert.equal(f.enviados.length, 2);
    const g = new MensajeroFalso((p) => ({ ok: true, mensajeId: `id-${p.destino}` }));
    assert.deepEqual(await g.enviarPlantilla(pedido), { ok: true, mensajeId: "id-5491155551234" });
  });
});

describe("motivoDeRed: la causa de un pedido que no llegó a YCloud", () => {
  test("usa el código de la causa que deja fetch de Node", () => {
    const error = new TypeError("fetch failed", { cause: Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }) });
    assert.equal(motivoDeRed(error), "No se pudo conectar con YCloud: ECONNRESET");
  });
  test("sin código de causa, el nombre del error (p. ej. el corte por tiempo)", () => {
    assert.equal(motivoDeRed(new DOMException("tardó", "TimeoutError")), "No se pudo conectar con YCloud: TimeoutError");
  });
  test("algo que no es un Error", () => {
    assert.equal(motivoDeRed("raro"), "No se pudo conectar con YCloud: error de red");
  });
});
