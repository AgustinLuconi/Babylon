// cubre: telegram
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import { ClienteTelegramDeRegistro, ClienteTelegramHttp, elegirClienteTelegram } from "../src/modules/telegram/telegram.api";
import { leerEntornoTelegram } from "../src/modules/telegram/telegram.entorno";
import {
  bloqueoSegun,
  datosDeConectar,
  datosDeRol,
  enlaceDeConexion,
  estadoDelCodigo,
  generarCodigo,
  hashDelCodigo,
  leerBoton,
  leerComando,
  rolEfectivo,
} from "../src/modules/telegram/telegram.vinculo";

const TOKEN = "123456:TOKEN-SECRETO_de-prueba";

describe("código de conexión", () => {
  test("32 caracteres de los que admite el parámetro de start (A-Z a-z 0-9 _ -), distinto cada vez", () => {
    const a = generarCodigo();
    assert.match(a, /^[A-Za-z0-9_-]{32}$/);
    assert.notEqual(a, generarCodigo());
  });
  test("el hash no es el código y es siempre el mismo para el mismo código", () => {
    assert.notEqual(hashDelCodigo("abc"), "abc");
    assert.equal(hashDelCodigo("abc"), hashDelCodigo("abc"));
  });
  test("el enlace tiene la forma de la doc", () => assert.equal(enlaceDeConexion("BabylonBot", "xyz"), "https://t.me/BabylonBot?start=xyz"));
  test("válido, usado o vencido", () => {
    const ahora = new Date("2026-12-15T12:00:00Z");
    assert.equal(estadoDelCodigo({ usadoEn: null, venceEn: new Date("2026-12-15T12:05:00Z") }, ahora), "valido");
    assert.equal(estadoDelCodigo({ usadoEn: null, venceEn: ahora }, ahora), "vencido");
    assert.equal(estadoDelCodigo({ usadoEn: ahora, venceEn: new Date("2026-12-15T12:05:00Z") }, ahora), "usado");
  });
});

describe("comandos y botones", () => {
  test("comandos con y sin argumento, con mención al bot, y texto común", () => {
    assert.deepEqual(leerComando("/start abc_-1"), { comando: "start", argumento: "abc_-1" });
    assert.deepEqual(leerComando("/START"), { comando: "start", argumento: "" });
    assert.deepEqual(leerComando("/rol@BabylonBot"), { comando: "rol", argumento: "" });
    assert.equal(leerComando("hola /rol"), null);
    assert.equal(leerComando(undefined), null);
  });
  test("los datos de los botones caben en 64 bytes y se leen de vuelta", () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e";
    for (const d of [datosDeConectar(id, true), datosDeConectar(id, false), datosDeRol("secretario")]) assert.ok(Buffer.byteLength(d) <= 64, d);
    assert.deepEqual(leerBoton(datosDeConectar(id, true)), { tipo: "conectar", codigoId: id, acepta: true });
    assert.deepEqual(leerBoton(datosDeConectar(id, false)), { tipo: "conectar", codigoId: id, acepta: false });
    assert.deepEqual(leerBoton("r:profesor"), { tipo: "rol", rol: "profesor" });
    const obs = "0f8fad5b-d9cb-469f-a165-70867728950e";
    assert.ok(Buffer.byteLength(`ob:${obs}`) <= 64);
    assert.deepEqual(leerBoton(`ob:${obs}`), { tipo: "observacion", id: obs });
  });
  test("un botón inventado no se acepta", () => {
    for (const d of ["r:root", "c:x:quizas", "c::si", "ob:", "ob:con espacio", `ob:${"x".repeat(61)}`, "algo", "", undefined]) assert.equal(leerBoton(d), null, String(d));
  });
});

describe("rol con el que trabaja el bot", () => {
  test("el elegido si la cuenta lo tiene; uno solo, ese; si no, preguntar", () => {
    assert.equal(rolEfectivo("profesor", ["admin", "profesor"]), "profesor");
    assert.equal(rolEfectivo(null, ["padre"]), "padre");
    assert.equal(rolEfectivo(null, ["admin", "profesor"]), null);
    // Le quitaron el rol elegido: si le queda uno, ese; si le quedan varios, se vuelve a preguntar.
    assert.equal(rolEfectivo("profesor", ["admin"]), "admin");
    assert.equal(rolEfectivo("profesor", ["admin", "secretario"]), null);
  });
  test("bloquear y desbloquear al bot", () => {
    assert.equal(bloqueoSegun("kicked"), true);
    assert.equal(bloqueoSegun("left"), true);
    assert.equal(bloqueoSegun("member"), false);
    assert.equal(bloqueoSegun("administrator"), null);
  });
});

describe("entorno de Telegram", () => {
  const leer = (env: Record<string, string>) => leerEntornoTelegram(env as NodeJS.ProcessEnv);
  test("sin nada: apagado", () => assert.deepEqual(leer({}), { token: undefined, usuarioDelBot: undefined, modo: undefined, secretoWebhook: undefined, urlApp: undefined, ignorarFranja: false }));
  test("lee las variables y saca la @ del nombre del bot", () => {
    assert.deepEqual(leer({ TELEGRAM_BOT_TOKEN: ` ${TOKEN} `, TELEGRAM_BOT_USUARIO: "@BabylonInstitutoBot", TELEGRAM_MODO: "polling" }), { token: TOKEN, usuarioDelBot: "BabylonInstitutoBot", modo: "polling", secretoWebhook: undefined, urlApp: undefined, ignorarFranja: false });
  });
  test("valores mal cargados no dejan arrancar, sin mostrar el token", () => {
    assert.throws(() => leer({ TELEGRAM_MODO: "polling" }), /TELEGRAM_BOT_TOKEN/);
    assert.throws(() => leer({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_BOT_USUARIO: "Babylon", TELEGRAM_MODO: "polling" }), /bot/);
    assert.throws(() => leer({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_BOT_USUARIO: "BabylonBot", TELEGRAM_MODO: "webhook" }), /TELEGRAM_WEBHOOK_SECRET/);
    assert.throws(() => leer({ TELEGRAM_MODO: "otro" }), /polling/);
    try {
      leer({ TELEGRAM_BOT_TOKEN: "sin-dos-puntos-" + TOKEN });
      assert.fail("debió fallar");
    } catch (e) {
      assert.equal(String(e).includes(TOKEN), false);
    }
  });
  test("sin TELEGRAM_MODO el cliente no sale a la red", () => {
    assert.ok(elegirClienteTelegram({ token: TOKEN, usuarioDelBot: "BabylonBot" }) instanceof ClienteTelegramDeRegistro);
    assert.ok(elegirClienteTelegram({ token: TOKEN, usuarioDelBot: "BabylonBot", modo: "polling" }) instanceof ClienteTelegramHttp);
  });
});

describe("ClienteTelegramHttp (contra un servidor local, nunca contra Telegram)", () => {
  let servidor: Server;
  let base = "";
  const pedidos: { url: string; cuerpo: Record<string, unknown> }[] = [];
  let respuesta: { status: number; cuerpo: unknown } = { status: 200, cuerpo: { ok: true, result: { message_id: 7 } } };
  const leerCuerpo = (req: IncomingMessage) => new Promise<string>((r) => {
    let d = "";
    req.on("data", (c) => (d += c));
    req.on("end", () => r(d));
  });
  before(async () => {
    servidor = createServer(async (req, res) => {
      pedidos.push({ url: req.url ?? "", cuerpo: JSON.parse((await leerCuerpo(req)) || "{}") });
      res.writeHead(respuesta.status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(respuesta.cuerpo));
    });
    await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
    base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  });
  after(() => servidor.close());

  test("sendMessage: POST JSON a /bot<token>/sendMessage, con botones y sin vista previa", async () => {
    const cliente = new ClienteTelegramHttp(TOKEN, fetch, base);
    const r = await cliente.enviarMensaje({ chatId: "123", texto: "hola", botones: [[{ texto: "Sí", datos: "c:1:si" }, { texto: "App", url: "https://x.test" }]] });
    assert.deepEqual(r, { ok: true, valor: { mensajeId: 7 } });
    const p = pedidos.at(-1)!;
    assert.equal(p.url, `/bot${TOKEN}/sendMessage`);
    assert.deepEqual(p.cuerpo, { chat_id: "123", text: "hola", link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: [[{ text: "Sí", callback_data: "c:1:si" }, { text: "App", url: "https://x.test" }]] } });
  });
  test("getUpdates pide solo mensajes, botones y bloqueos, con el offset", async () => {
    respuesta = { status: 200, cuerpo: { ok: true, result: [{ update_id: 5 }] } };
    const r = await new ClienteTelegramHttp(TOKEN, fetch, base).obtenerActualizaciones(5, 1);
    assert.equal(r.ok && r.valor.length, 1);
    assert.deepEqual(pedidos.at(-1)!.cuerpo, { offset: 5, timeout: 1, allowed_updates: ["message", "callback_query", "my_chat_member"] });
  });
  test("un 403 es bloqueado; un 429 trae la espera; el motivo nunca lleva el token", async () => {
    respuesta = { status: 403, cuerpo: { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" } };
    const bloq = await new ClienteTelegramHttp(TOKEN, fetch, base).enviarMensaje({ chatId: "1", texto: "x" });
    assert.equal(bloq.ok === false && bloq.bloqueado, true);
    respuesta = { status: 429, cuerpo: { ok: false, error_code: 429, description: "Too Many Requests: retry after 3", parameters: { retry_after: 3 } } };
    const lim = await new ClienteTelegramHttp(TOKEN, fetch, base).enviarMensaje({ chatId: "1", texto: "x" });
    assert.equal(lim.ok === false && lim.esperarMs, 3000);
    assert.equal(lim.ok === false && lim.motivo.includes(TOKEN), false);
  });
  test("sin red: el motivo dice el método, nunca la dirección con el token", async () => {
    const r = await new ClienteTelegramHttp(TOKEN, fetch, "http://127.0.0.1:1").enviarMensaje({ chatId: "1", texto: "x" });
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.motivo.startsWith("sendMessage:"), true);
    assert.equal(!r.ok && r.motivo.includes(TOKEN), false);
  });
});
