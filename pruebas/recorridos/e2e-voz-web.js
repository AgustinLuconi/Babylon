// cubre: agente
// Dictado por voz en el asistente web: el botón de micrófono graba (micrófono simulado de Chrome), «Detener» manda el audio a
// POST /api/agente/voz y el texto va a la caja SIN enviarse solo; «Descartar» no manda nada; un audio dudoso o un error salen como
// una línea amable debajo de la caja; el micrófono se apaga al terminar. El servidor se simula interceptando /api/agente/voz y
// /api/agente/chat: nunca se llama a Groq ni a un modelo. Chrome se lanza con los flags del micrófono simulado.
const { chromium } = require("playwright");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const P = "prueba-tmp-av";
const email = (x) => `${P}-${x}@prueba.babylon.test`;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function entrar(p, quien) {
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', email(quien));
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
}

// Simula el servidor: la voz responde según el guion (en orden) y guarda lo que llegó; el chat cuenta cuántas preguntas se mandaron.
async function simular(p, guionDeVoz) {
  const voz = [];
  const chat = [];
  let n = 0;
  await p.route("**/api/agente/conversacion", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "null" }));
  await p.route("**/api/agente/voz**", async (route) => {
    const req = route.request();
    voz.push({ url: req.url(), tipo: req.headers()["content-type"], bytes: req.postDataBuffer()?.length ?? 0, auth: !!req.headers()["authorization"] });
    const paso = guionDeVoz[Math.min(n++, guionDeVoz.length - 1)];
    await route.fulfill({ status: paso.status ?? 200, contentType: "application/json", body: JSON.stringify(paso.cuerpo) });
  });
  await p.route("**/api/agente/chat", async (route) => {
    chat.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversacionId: "conv-1", respuesta: "Listo.", acciones: [] }) });
  });
  return { voz, chat };
}
const abrir = async (p) => {
  await p.locator('[data-asistente="abrir"]').click();
  await p.locator('[data-asistente="panel"]').waitFor({ state: "visible", timeout: 5000 });
};
const campo = (p) => p.locator('[data-asistente="campo"]');

(async () => {
  const b = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
  });
  try {
    // ── Responsable: grabar, detener, el texto aparece en la caja y no se envía ──
    {
      const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, permissions: ["microphone"] });
      const p = await ctx.newPage();
      // Guarda cada flujo del micrófono para comprobar que se apaga al terminar.
      await p.addInitScript(() => {
        window.__flujos = [];
        const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = async (c) => {
          const f = await original(c);
          window.__flujos.push(f);
          return f;
        };
      });
      await entrar(p, "padre");
      const { voz, chat } = await simular(p, [
        { cuerpo: { ok: true, texto: "¿cuánto debe Tomás de octubre?" } },
        { cuerpo: { ok: true, texto: "y de noviembre" } },
        { cuerpo: { ok: false, mensaje: "No te escuché bien, ¿lo repetís o me lo escribís?" } },
        { status: 500, cuerpo: { error: "Error interno" } },
      ]);
      await abrir(p);
      ok("hay botón de dictar", await p.locator('[data-asistente="dictar"]').count(), 1);

      await p.locator('[data-asistente="dictar"]').click();
      await p.locator('[data-asistente="grabando"]').waitFor({ timeout: 5000 });
      ok("grabando: se ve el reloj", /Grabando 0:0\d/.test(await p.locator('[data-asistente="reloj"]').innerText()), true);
      ok("grabando: están Detener y Descartar", `${await p.locator('[data-asistente="detener"]').count()} ${await p.locator('[data-asistente="descartar"]').count()}`, "1 1");
      await espera(2300);
      ok("el reloj avanza", /Grabando 0:0[2-9]/.test(await p.locator('[data-asistente="reloj"]').innerText()), true);
      await p.locator('[data-asistente="detener"]').click();
      await campo(p).waitFor({ timeout: 8000 });
      ok("el texto dictado está en la caja", await campo(p).inputValue(), "¿cuánto debe Tomás de octubre?");
      ok("no se envió solo (ninguna pregunta al chat)", chat.length, 0);
      ok("mandó un solo audio, con sesión, con tipo de audio y duración", `${voz.length} ${voz[0]?.auth} ${/^audio\/(webm|mp4|ogg)/.test(voz[0]?.tipo ?? "")} ${/duracion=[2-9]/.test(voz[0]?.url ?? "")}`, "1 true true true");
      ok("el audio no está vacío", (voz[0]?.bytes ?? 0) > 100, true);
      ok("la caja tiene el foco", await campo(p).evaluate((e) => e === document.activeElement), true);
      ok("el micrófono quedó apagado (ninguna pista viva)", await p.evaluate(() => window.__flujos.length > 0 && window.__flujos.every((f) => f.getTracks().every((t) => t.readyState === "ended"))), true);

      // Un segundo dictado se agrega al final de lo que ya estaba escrito.
      await p.locator('[data-asistente="dictar"]').click();
      await p.locator('[data-asistente="grabando"]').waitFor({ timeout: 5000 });
      await espera(1500);
      await p.locator('[data-asistente="detener"]').click();
      await campo(p).waitFor({ timeout: 8000 });
      ok("el segundo dictado se agrega con un espacio", await campo(p).inputValue(), "¿cuánto debe Tomás de octubre? y de noviembre");
      ok("sigue sin enviarse", chat.length, 0);

      // Descartar no manda nada.
      const antes = voz.length;
      await p.locator('[data-asistente="dictar"]').click();
      await p.locator('[data-asistente="grabando"]').waitFor({ timeout: 5000 });
      await espera(1500);
      await p.locator('[data-asistente="descartar"]').click();
      await campo(p).waitFor({ timeout: 5000 });
      await espera(500);
      ok("descartar no manda ningún audio", voz.length, antes);
      ok("descartar deja la caja como estaba", await campo(p).inputValue(), "¿cuánto debe Tomás de octubre? y de noviembre");

      // Cerrar el panel mientras se graba: el panel solo se oculta, así que tiene que descartar y apagar el micrófono.
      await p.locator('[data-asistente="dictar"]').click();
      await p.locator('[data-asistente="grabando"]').waitFor({ timeout: 5000 });
      await espera(1200);
      await p.locator('[data-asistente="cerrar"]').click();
      await espera(800);
      ok("cerrar el panel grabando no manda ningún audio", voz.length, antes);
      ok("cerrar el panel grabando apaga el micrófono", await p.evaluate(() => window.__flujos.every((f) => f.getTracks().every((t) => t.readyState === "ended"))), true);
      await p.locator('[data-asistente="abrir"]').click();
      await campo(p).waitFor({ timeout: 5000 });
      ok("al volver a abrir, la caja sigue igual", await campo(p).inputValue(), "¿cuánto debe Tomás de octubre? y de noviembre");

      // Un audio dudoso: línea amable debajo de la caja, la caja intacta.
      await p.locator('[data-asistente="dictar"]').click();
      await p.locator('[data-asistente="grabando"]').waitFor({ timeout: 5000 });
      await espera(1500);
      await p.locator('[data-asistente="detener"]').click();
      await p.locator('[data-asistente="error-de-voz"]').waitFor({ timeout: 8000 });
      ok("audio dudoso: aviso amable", await p.locator('[data-asistente="error-de-voz"]').innerText(), "No te escuché bien, ¿lo repetís o me lo escribís?");
      ok("el aviso no es un mensaje del chat", await p.locator('[data-asistente="mensaje-propio"], [data-asistente="mensaje"]').count(), 0);

      // Un error del servidor: texto amable, nunca el técnico.
      await p.locator('[data-asistente="dictar"]').click();
      await p.locator('[data-asistente="grabando"]').waitFor({ timeout: 5000 });
      await espera(1500);
      await p.locator('[data-asistente="detener"]').click();
      await p.locator('[data-asistente="error-de-voz"]').waitFor({ timeout: 8000 });
      const e500 = await p.locator('[data-asistente="error-de-voz"]').innerText();
      ok("error del servidor: texto amable sin detalles técnicos", `${e500} ${/Error interno|500/.test(e500)}`, "No pude entender el audio ahora, escribilo. false");

      // Recién ahora, a mano, se envía lo dictado.
      await campo(p).press("Enter");
      await p.locator('[data-asistente="mensaje"]', { hasText: "Listo." }).waitFor({ timeout: 5000 });
      ok("al apretar Enviar sí se manda, con lo dictado", chat[0]?.mensaje, "¿cuánto debe Tomás de octubre? y de noviembre");
      await ctx.close();
    }

    // ── Micrófono denegado: aviso para permitirlo ──
    {
      const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
      const p = await ctx.newPage();
      await entrar(p, "secre");
      await simular(p, [{ cuerpo: { ok: true, texto: "hola" } }]);
      await p.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denegado", "NotAllowedError"));
      });
      await p.reload();
      // No "networkidle": la conexión en vivo queda abierta siempre. Se espera el botón del asistente.
      await p.locator('[data-asistente="abrir"]').waitFor({ timeout: 15000 });
      await abrir(p);
      await p.locator('[data-asistente="dictar"]').click();
      await p.locator('[data-asistente="error-de-voz"]').waitFor({ timeout: 5000 });
      ok("micrófono denegado: pide permitirlo", await p.locator('[data-asistente="error-de-voz"]').innerText(), "Para dictar, permití el micrófono en el navegador.");
      ok("no quedó grabando", await p.locator('[data-asistente="grabando"]').count(), 0);
      await ctx.close();
    }

    // ── Sin MediaRecorder (navegador sin soporte): el botón está y explica por qué no graba ──
    {
      const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
      const p = await ctx.newPage();
      await p.addInitScript(() => {
        // eslint-disable-next-line no-undef
        delete window.MediaRecorder;
      });
      await entrar(p, "profe");
      await simular(p, [{ cuerpo: { ok: true, texto: "hola" } }]);
      await abrir(p);
      ok("sin MediaRecorder el botón de dictar sigue visible", await p.locator('[data-asistente="dictar"]').count(), 1);
      await p.locator('[data-asistente="dictar"]').click();
      await p.locator('[data-asistente="error-de-voz"]').waitFor({ timeout: 5000 });
      ok("y explica por qué no puede grabar", await p.locator('[data-asistente="error-de-voz"]').innerText(), "Este navegador no permite grabar audio. Probá con Chrome o Firefox, o escribí el mensaje.");
      ok("pero se puede escribir y enviar", await p.locator('[data-asistente="enviar"]').count(), 1);
      await ctx.close();
    }
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await b.close();
  }
})();
