import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { leerEntorno, type EntornoWhatsapp } from "../src/modules/whatsapp/whatsapp.entorno";
import { elegirMensajero, type PedidoDeEnvio } from "../src/modules/whatsapp/whatsapp.mensajero";
import { MensajeroDeRegistro } from "../src/modules/whatsapp/whatsapp.mensajero.registro";
import { MensajeroFalso } from "../src/modules/whatsapp/whatsapp.mensajero.falso";
import { MensajeroMeta } from "../src/modules/whatsapp/whatsapp.mensajero.meta";

const TOKEN = "TOKEN-SECRETO";
const pedido: PedidoDeEnvio = { destino: "5491155551234", plantilla: "babylon_cuotas_vencidas", idioma: "es_AR", parametros: ["Marta", "Tomás Pérez", "3"] };

interface Recibido {
  metodo?: string;
  url?: string;
  autorizacion?: string;
  cuerpo: unknown;
}
let respuesta: { estado: number; cuerpo: unknown } = { estado: 200, cuerpo: {} };
let recibidos: Recibido[] = [];
let servidor: Server;
let baseUrl = "";

before(async () => {
  servidor = createServer((req: IncomingMessage, res) => {
    let datos = "";
    req.on("data", (c) => (datos += c));
    req.on("end", () => {
      recibidos.push({ metodo: req.method, url: req.url, autorizacion: req.headers.authorization, cuerpo: datos ? JSON.parse(datos) : null });
      res.writeHead(respuesta.estado, { "content-type": "application/json" });
      res.end(JSON.stringify(respuesta.cuerpo));
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  baseUrl = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
after(() => servidor.close());

const meta = (extra: Partial<ConstructorParameters<typeof MensajeroMeta>[0]> = {}) =>
  new MensajeroMeta({ token: TOKEN, phoneNumberId: "1234567890", version: "v99.0", baseUrl, modo: "conectado", soloA: null, ...extra });
const responder = (estado: number, cuerpo: unknown = {}) => {
  respuesta = { estado, cuerpo };
  recibidos = [];
};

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

describe("MensajeroMeta", () => {
  test("manda la plantilla con el token, el destino, el idioma y los parámetros en orden", async () => {
    responder(200, { messaging_product: "whatsapp", contacts: [{ input: "5491155551234", wa_id: "5491155551234" }], messages: [{ id: "wamid.ABC" }] });
    const r = await meta().enviarPlantilla(pedido);
    assert.deepEqual(r, { ok: true, mensajeId: "wamid.ABC" });
    assert.equal(recibidos.length, 1);
    assert.equal(recibidos[0].metodo, "POST");
    assert.equal(recibidos[0].url, "/v99.0/1234567890/messages");
    assert.equal(recibidos[0].autorizacion, `Bearer ${TOKEN}`);
    assert.deepEqual(recibidos[0].cuerpo, {
      messaging_product: "whatsapp",
      to: "5491155551234",
      type: "template",
      template: {
        name: "babylon_cuotas_vencidas",
        language: { code: "es_AR" },
        components: [{ type: "body", parameters: [{ type: "text", text: "Marta" }, { type: "text", text: "Tomás Pérez" }, { type: "text", text: "3" }] }],
      },
    });
  });

  test("límite de pedidos, error del servidor y conexión rechazada son transitorios", async () => {
    for (const estado of [429, 500, 503]) {
      responder(estado, { error: { message: "x", code: 130429 } });
      const r = await meta().enviarPlantilla(pedido);
      assert.equal(r.ok, false);
      assert.equal(r.ok === false && r.definitivo, false, `estado ${estado}`);
    }
    // Un código de límite de Meta con estado 400 también se reintenta.
    responder(400, { error: { message: "Rate limit hit", code: 130429 } });
    const limite = await meta().enviarPlantilla(pedido);
    assert.equal(limite.ok === false && limite.definitivo, false);
    // Credenciales rechazadas: lo arregla el administrador cargando un token nuevo, así que se reintenta.
    responder(401, { error: { message: "Invalid OAuth access token", code: 190 } });
    const sinPermiso = await meta().enviarPlantilla(pedido);
    assert.equal(sinPermiso.ok === false && sinPermiso.definitivo, false);
    const rechazada = await meta({ baseUrl: "http://127.0.0.1:1" }).enviarPlantilla(pedido);
    assert.equal(rechazada.ok === false && rechazada.definitivo, false);
  });

  test("número sin WhatsApp y plantilla inexistente son definitivos", async () => {
    responder(400, { error: { message: "Message undeliverable", code: 131026 } });
    const a = await meta().enviarPlantilla(pedido);
    assert.equal(a.ok === false && a.definitivo, true);
    responder(404, { error: { message: "Template name does not exist in the translation", code: 132001 } });
    const b = await meta().enviarPlantilla(pedido);
    assert.equal(b.ok === false && b.definitivo, true);
  });

  test("el token no aparece en el motivo ni en lo que se imprime, y el motivo es corto", async () => {
    responder(400, { error: { message: `Token ${TOKEN} inválido ${"x".repeat(500)}`, code: 100 } });
    const { resultado, salida } = await capturandoConsola(() => meta().enviarPlantilla(pedido));
    assert.equal(resultado.ok, false);
    const motivo = resultado.ok === false ? resultado.motivo : "";
    assert.equal(motivo.includes(TOKEN), false);
    assert.equal(salida.includes(TOKEN), false);
    assert.ok(motivo.length <= 200);
  });

  test("permiteEnviarA respeta la lista de números de prueba", () => {
    const m = meta({ modo: "solo-pruebas", soloA: ["5491155551234"] });
    assert.equal(m.permiteEnviarA("5491155551234"), true);
    assert.equal(m.permiteEnviarA("5493515550000"), false);
    assert.equal(meta().permiteEnviarA("5493515550000"), true);
  });
});

describe("elegirMensajero y leerEntorno", () => {
  const e = (c: Partial<EntornoWhatsapp> = {}): EntornoWhatsapp => ({ soloA: [], versionGraph: "v99.0", ...c });
  test("sin credenciales solo registra", () => {
    const m = elegirMensajero(e());
    assert.equal(m.modo, "sin-conectar");
    assert.ok(m instanceof MensajeroDeRegistro);
    assert.equal(elegirMensajero(e({ token: TOKEN })).modo, "sin-conectar");
  });
  test("con credenciales y entorno producción está conectado", () => {
    const m = elegirMensajero(e({ token: TOKEN, phoneNumberId: "1", entorno: "produccion" }));
    assert.equal(m.modo, "conectado");
    assert.equal(m.permiteEnviarA("5493515550000"), true);
  });
  test("con credenciales y otro entorno, solo a la lista de pruebas", () => {
    const m = elegirMensajero(e({ token: TOKEN, phoneNumberId: "1", entorno: "staging", soloA: ["5491155551234"] }));
    assert.equal(m.modo, "solo-pruebas");
    assert.equal(m.permiteEnviarA("5491155551234"), true);
    assert.equal(m.permiteEnviarA("5493515550000"), false);
    // Sin entorno declarado tampoco es producción.
    assert.equal(elegirMensajero(e({ token: TOKEN, phoneNumberId: "1" })).modo, "solo-pruebas");
  });
  test("leerEntorno parte la lista de números de prueba y recorta espacios", () => {
    const entorno = leerEntorno({ WHATSAPP_SOLO_A: "a, b ,c", WHATSAPP_TOKEN: TOKEN, WHATSAPP_ENTORNO: "produccion" } as NodeJS.ProcessEnv);
    assert.deepEqual(entorno.soloA, ["a", "b", "c"]);
    assert.equal(entorno.token, TOKEN);
    assert.equal(entorno.entorno, "produccion");
    assert.deepEqual(leerEntorno({} as NodeJS.ProcessEnv).soloA, []);
  });
});

describe("MensajeroDeRegistro y MensajeroFalso", () => {
  test("el de registro responde ok con un id de registro y no imprime el teléfono completo", async () => {
    const { resultado, salida } = await capturandoConsola(() => new MensajeroDeRegistro().enviarPlantilla(pedido));
    assert.equal(resultado.ok === true && resultado.mensajeId.startsWith("registro:"), true);
    assert.equal(salida.includes(pedido.destino), false);
    assert.ok(salida.includes("1234"));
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
