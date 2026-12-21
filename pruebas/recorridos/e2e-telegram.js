// cubre: telegram, usuarios
// Mi cuenta → Telegram (Fase T1): sin conectar ofrece «Conectar Telegram»; el enlace abre t.me/<bot>?start=<código> en otra
// pestaña y dice cuándo vence; la base guarda solo el hash del código; con la cuenta conectada muestra el nombre de Telegram,
// desde cuándo y si el bot está bloqueado, nunca el chat; «Desconectar» pide confirmación (Esc no desconecta) y la borra. En el
// celular no se desborda. En la compu el enlace trae un código QR (que codifica exactamente el enlace); en el celular no; además «Abrir en Telegram Web» (web.telegram.org/k/#?tgaddr=<tg://resolve codificado>).
// Usuarios (administrador): la columna «Telegram» muestra quién lo tiene conectado y lo desconecta con confirmación. La conexión desde el bot se simula escribiendo en la base (el bot de la batería no habla con nadie).
// Antes: _mundo-avisos.ts crear, y la API con TELEGRAM_BOT_USUARIO=PruebaBabylonBot (la batería lo pone).
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { createHash } = require("crypto");
const path = require("path");
// La misma librería del client, para comprobar qué codifica el QR (se genera igual con el mismo texto).
const leanQr = path.join(__dirname, "../../client/node_modules/lean-qr");
const { generate } = require(leanQr);
const { toSvgDataURL } = require(path.join(leanQr, "extras/svg.js"));
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const P = "prueba-tmp-av";
const CHAT = "990000000021";
const q = (sql) => execSync(`docker exec babylon-postgres psql -U babylon -d babylon -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const email = (x) => `${P}-${x}@prueba.babylon.test`;

async function entrar(b, quien, ancho = 1366, destino = "/mi-cuenta") {
  const p = await (await b.newContext({ viewport: { width: ancho, height: ancho > 500 ? 768 : 844 } })).newPage();
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', email(quien));
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  await p.goto(`${BASE}${destino}`);
  if (destino === "/mi-cuenta") await p.locator("[data-telegram]").waitFor();
  return p;
}
const estado = (p) => p.locator("[data-telegram-estado]").getAttribute("data-telegram-estado");

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  q(`DELETE FROM "VinculoTelegram" WHERE "chatId" = '${CHAT}'`);
  try {
    const p = await entrar(b, "padre");
    await p.locator("[data-telegram-estado]").waitFor();
    ok("sin conectar", await estado(p), "sin-conectar");
    ok("nombra al bot del instituto", (await p.locator("[data-telegram]").innerText()).includes("@PruebaBabylonBot"), true);

    // 1. Pedir el enlace
    await p.click("[data-telegram-conectar]");
    const enlace = p.locator("[data-telegram-enlace]");
    await enlace.waitFor();
    const href = await enlace.getAttribute("href");
    const codigo = new URL(href).searchParams.get("start") ?? "";
    ok("el enlace es t.me/<bot>?start=<código de 32>", `${href.startsWith("https://t.me/PruebaBabylonBot?start=")} ${codigo.length}`, "true 32");
    ok("se abre en otra pestaña", await enlace.getAttribute("target"), "_blank");
    const web = p.locator("[data-telegram-enlace-web]");
    const hrefWeb = (await web.getAttribute("href")) ?? "";
    ok("«Abrir en Telegram Web» va a web.telegram.org/k/ con el tgaddr", hrefWeb.startsWith("https://web.telegram.org/k/#?tgaddr="), true);
    ok("…y su tgaddr es el mismo bot y el mismo código", new URLSearchParams(hrefWeb.split("#?")[1] ?? "").get("tgaddr"), `tg://resolve?domain=PruebaBabylonBot&start=${codigo}`);
    ok("…se abre en otra pestaña", await web.getAttribute("target"), "_blank");
    ok("avisa que Telegram Web pide una cuenta de Telegram", (await p.locator("[data-telegram-nota-web]").innerText()).includes("cuenta de Telegram"), true);
    const qr = p.locator("[data-telegram-qr]");
    ok("en la compu muestra el código QR", await qr.isVisible(), true);
    ok("el QR codifica exactamente el enlace", (await qr.getAttribute("src")) === toSvgDataURL(generate(href), { on: "black", off: "white", pad: 2 }), true);
    ok("dice cuándo vence", /vence a las \d\d:\d\d/.test(await p.locator("[data-telegram]").innerText()), true);
    const hash = createHash("sha256").update(codigo).digest("hex");
    ok("la base guarda el hash del código, no el código", q(`SELECT count(*) FROM "CodigoTelegram" WHERE "usuarioId" = '${P}-padre' AND hash = '${hash}'`), "1");
    ok("…y nunca el código en sí", q(`SELECT count(*) FROM "CodigoTelegram" WHERE hash = '${codigo}'`), "0");

    // 2. En el celular no se desborda
    const cel = await entrar(b, "padre", 390);
    await cel.click("[data-telegram-conectar]");
    await cel.locator("[data-telegram-enlace]").waitFor();
    ok("en el celular no muestra el QR (se toca el enlace)", await cel.locator("[data-telegram-qr]").isVisible(), false);
    ok("a 390 px no hay desplazamiento horizontal", await cel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await cel.context().close();

    // 3. Conectado (simulado desde la base, como lo dejaría el bot)
    q(`INSERT INTO "VinculoTelegram" ("usuarioId", "chatId", nombre, "rolActivo", bloqueado, "creadoEn") VALUES ('${P}-padre', '${CHAT}', 'Pruebaav Tele', NULL, false, now())`);
    await p.reload();
    await p.locator('[data-telegram-estado="conectado"]').waitFor();
    const texto = await p.locator("[data-telegram]").innerText();
    ok("conectado muestra el nombre de Telegram", texto.includes("Pruebaav Tele"), true);
    ok("…y nunca el id del chat", texto.includes(CHAT), false);
    ok("sin bot bloqueado no hay aviso", await p.getByText("Bot bloqueado").count(), 0);
    q(`UPDATE "VinculoTelegram" SET bloqueado = true, "rolActivo" = 'padre' WHERE "chatId" = '${CHAT}'`);
    await p.reload();
    await p.locator('[data-telegram-estado="conectado"]').waitFor();
    ok("con el bot bloqueado lo avisa", await p.getByText("Bot bloqueado").count(), 1);
    ok("muestra el rol con el que trabaja", (await p.locator("[data-telegram]").innerText()).includes("Responsable"), true);

    // 4. Desconectar con confirmación
    await p.click("[data-telegram-desconectar]");
    await p.locator("[data-telegram-confirmar-desconexion]").waitFor();
    await p.keyboard.press("Escape");
    await p.waitForTimeout(300);
    ok("Esc cierra la confirmación sin desconectar", `${await p.locator("[data-telegram-confirmar-desconexion]").count()} ${q(`SELECT count(*) FROM "VinculoTelegram" WHERE "chatId" = '${CHAT}'`)}`, "0 1");
    await p.click("[data-telegram-desconectar]");
    await p.click("[data-telegram-confirmar-desconexion]");
    await p.locator('[data-telegram-estado="sin-conectar"]').waitFor({ timeout: 5000 });
    ok("confirmar desconecta y vuelve a «Conectar Telegram»", await p.locator("[data-telegram-conectar]").count(), 1);
    ok("…y la conexión se borró", q(`SELECT count(*) FROM "VinculoTelegram" WHERE "chatId" = '${CHAT}'`), "0");

    // 5. Usuarios (administrador): columna «Telegram» y desconectar con confirmación
    q(`INSERT INTO "VinculoTelegram" ("usuarioId", "chatId", nombre, "rolActivo", bloqueado, "creadoEn") VALUES ('${P}-padre', '${CHAT}', 'Pruebaav Tele', NULL, false, now())`);
    const adm = await entrar(b, "admin", 1366, "/usuarios");
    const fila = adm.locator(`tr[data-cuenta="${P}-padre"]`);
    await fila.locator(`[data-telegram-cuenta="${P}-padre"]`).waitFor();
    ok("Usuarios tiene la columna «Telegram»", await adm.locator("thead th", { hasText: "Telegram" }).count(), 1);
    ok("la cuenta conectada dice «Conectado»", (await fila.locator("[data-telegram-cuenta]").innerText()).includes("Conectado"), true);
    ok("una cuenta sin Telegram muestra «—»", await adm.locator(`tr[data-cuenta="${P}-secre"] [data-telegram-cuenta="sin-conectar"]`).count(), 1);
    ok("…y la tabla nunca muestra el chat", (await adm.locator("table").innerText()).includes(CHAT), false);
    await fila.locator("[data-telegram-desconectar-cuenta]").click();
    await adm.locator("[data-telegram-confirmar-desconexion-cuenta]").waitFor();
    await adm.keyboard.press("Escape");
    await adm.waitForTimeout(300);
    ok("Esc cierra sin desconectar", `${await adm.locator("[data-telegram-confirmar-desconexion-cuenta]").count()} ${q(`SELECT count(*) FROM "VinculoTelegram" WHERE "chatId" = '${CHAT}'`)}`, "0 1");
    await fila.locator("[data-telegram-desconectar-cuenta]").click();
    await adm.click("[data-telegram-confirmar-desconexion-cuenta]");
    await fila.locator('[data-telegram-cuenta="sin-conectar"]').waitFor({ timeout: 5000 });
    ok("confirmar la desconecta y la fila pasa a «—»", q(`SELECT count(*) FROM "VinculoTelegram" WHERE "chatId" = '${CHAT}'`), "0");
    await adm.context().close();
  } finally {
    q(`DELETE FROM "VinculoTelegram" WHERE "chatId" = '${CHAT}'`);
    await b.close();
  }
})();
