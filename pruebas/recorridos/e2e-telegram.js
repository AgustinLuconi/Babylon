// cubre: telegram, usuarios
// Mi cuenta → Telegram (Fase T1): sin conectar ofrece «Conectar Telegram»; el enlace abre t.me/<bot>?start=<código> en otra
// pestaña y dice cuándo vence; la base guarda solo el hash del código; con la cuenta conectada muestra el nombre de Telegram,
// desde cuándo y si el bot está bloqueado, nunca el chat; «Desconectar» pide confirmación (Esc no desconecta) y la borra. En el
// celular no se desborda. La conexión desde el bot se simula escribiendo en la base (el bot de la batería no habla con nadie).
// Antes: _mundo-avisos.ts crear, y la API con TELEGRAM_BOT_USUARIO=PruebaBabylonBot (la batería lo pone).
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const { createHash } = require("crypto");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const P = "prueba-tmp-av";
const CHAT = "990000000021";
const q = (sql) => execSync(`docker exec babylon-postgres psql -U babylon -d babylon -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const email = (x) => `${P}-${x}@prueba.babylon.test`;

async function entrar(b, quien, ancho = 1366) {
  const p = await (await b.newContext({ viewport: { width: ancho, height: ancho > 500 ? 768 : 844 } })).newPage();
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', email(quien));
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  await p.goto(`${BASE}/mi-cuenta`);
  await p.locator("[data-telegram]").waitFor();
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
    ok("dice cuándo vence", /vence a las \d\d:\d\d/.test(await p.locator("[data-telegram]").innerText()), true);
    const hash = createHash("sha256").update(codigo).digest("hex");
    ok("la base guarda el hash del código, no el código", q(`SELECT count(*) FROM "CodigoTelegram" WHERE "usuarioId" = '${P}-padre' AND hash = '${hash}'`), "1");
    ok("…y nunca el código en sí", q(`SELECT count(*) FROM "CodigoTelegram" WHERE hash = '${codigo}'`), "0");

    // 2. En el celular no se desborda
    const cel = await entrar(b, "padre", 390);
    await cel.click("[data-telegram-conectar]");
    await cel.locator("[data-telegram-enlace]").waitFor();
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
  } finally {
    q(`DELETE FROM "VinculoTelegram" WHERE "chatId" = '${CHAT}'`);
    await b.close();
  }
})();
