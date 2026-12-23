// cubre: agente
// El asistente en la web (Fase 3): el botón de la barra superior abre el panel lateral, preguntar muestra "Pensando…" y luego la
// respuesta, la conversación sigue (misma conversacionId) y sobrevive a cerrar el panel y a cambiar de pantalla, "Nueva
// conversación" la reinicia, una acción `navigate` lleva a la pantalla solo si está en la lista del rol (si no, se ignora), y los
// errores salen amables (sin texto técnico). El modelo se simula interceptando `POST /api/agente/chat`: nunca se llama a un proveedor.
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

// Respuestas simuladas, en orden; cada una puede demorar. Guarda los cuerpos que mandó el navegador.
// `ultima`: lo que el servidor devuelve como la última conversación de la cuenta (null = nunca preguntó). "Nueva conversación"
// (POST /api/agente/conversacion) se cuenta en `pedidos.nuevas` y devuelve una vacía. `creaciones` dice cómo responde cada uno,
// en orden (demora, status e id; sin nada, enseguida con "conv-nueva").
async function simular(p, guion, ultima = null, creaciones = []) {
  const pedidos = [];
  pedidos.nuevas = 0;
  let n = 0;
  await p.route("**/api/agente/conversacion", async (route) => {
    if (route.request().method() === "POST") {
      const creacion = creaciones[pedidos.nuevas++] ?? {};
      if (creacion.demora) await espera(creacion.demora);
      return route.fulfill({ status: creacion.status ?? 200, contentType: "application/json", body: JSON.stringify({ conversacionId: creacion.id ?? "conv-nueva", mensajes: [] }) });
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(ultima) });
  });
  await p.route("**/api/agente/chat", async (route) => {
    pedidos.push(route.request().postDataJSON());
    const paso = guion[Math.min(n++, guion.length - 1)];
    if (paso.demora) await espera(paso.demora);
    await route.fulfill({ status: paso.status ?? 200, contentType: "application/json", body: JSON.stringify(paso.cuerpo) });
  });
  return pedidos;
}
const respuesta = (texto, acciones = [], conversacionId = "conv-1") => ({ cuerpo: { conversacionId, respuesta: texto, acciones } });
const abrir = async (p) => {
  await p.locator('[data-asistente="abrir"]').click();
  await p.locator('[data-asistente="panel"]').waitFor({ state: "visible", timeout: 5000 });
};
const preguntar = async (p, texto) => {
  await p.locator('[data-asistente="campo"]').fill(texto);
  await p.keyboard.press("Enter");
};
const textos = (p, tipo) => p.locator(`[data-asistente="${tipo}"]`).allInnerTexts();

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  try {
    // ── Familia: abrir, preguntar, "Pensando…", seguir la conversación y navegar ──
    {
      const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
      await entrar(p, "padre");
      ok("padre: el panel arranca cerrado", await p.locator('[data-asistente="panel"]').isVisible(), false);
      const pedidos = await simular(p, [
        { ...respuesta("Sofía debe noviembre: $25.000."), demora: 700 },
        respuesta("Te llevo a las cuotas.", [{ type: "navigate", path: "/mis-hijos/cuotas" }]),
        respuesta("No puedo llevarte ahí.", [{ type: "navigate", path: "/usuarios" }]),
        respuesta("Listo.", [{ type: "navigate", path: "https://ejemplo.com" }]),
        { status: 429, cuerpo: { error: "Demasiados pedidos", detalle: "límite" } },
        { status: 500, cuerpo: { error: "Error interno: TypeError en agente.service.ts" } },
        respuesta("Hola de nuevo.", [], "conv-2"),
      ]);
      await abrir(p);
      ok("padre: con el panel abierto se ve la bienvenida", await p.locator('[data-asistente="bienvenida"]').isVisible(), true);

      await preguntar(p, "¿Debo algo?");
      await p.locator('[data-asistente="pensando"]').waitFor({ timeout: 3000 });
      ok("padre: mientras espera dice «Pensando…»", (await p.locator('[data-asistente="pensando"]').innerText()).trim(), "Pensando…");
      ok("padre: no se puede enviar otra mientras piensa", await p.locator('[data-asistente="enviar"]').isDisabled(), true);
      await p.locator('[data-asistente="pensando"]').waitFor({ state: "detached", timeout: 5000 });
      ok("padre: aparece su pregunta y la respuesta", `${(await textos(p, "mensaje-propio")).join("|")} / ${(await textos(p, "mensaje")).join("|")}`.replace(/\s/g, " "), "¿Debo algo? / Sofía debe noviembre: $25.000.");
      ok("padre: la primera pregunta no manda conversacionId", JSON.stringify(pedidos[0]), JSON.stringify({ mensaje: "¿Debo algo?" }));

      await preguntar(p, "Llevame a las cuotas");
      await p.waitForURL((u) => u.pathname === "/mis-hijos/cuotas", { timeout: 8000 });
      ok("padre: la segunda sigue la misma conversación", pedidos[1].conversacionId, "conv-1");
      ok("padre: navegar_a lleva a la pantalla de la lista", new URL(p.url()).pathname, "/mis-hijos/cuotas");
      ok("padre: en escritorio el panel sigue abierto después de navegar", await p.locator('[data-asistente="panel"]').isVisible(), true);

      await preguntar(p, "Llevame a usuarios");
      await p.locator('[data-asistente="mensaje"]', { hasText: "No puedo llevarte ahí." }).waitFor({ timeout: 5000 });
      await espera(400);
      ok("padre: una ruta que no es de su rol se ignora (no navega)", new URL(p.url()).pathname, "/mis-hijos/cuotas");
      await preguntar(p, "Abrí un sitio");
      await p.locator('[data-asistente="mensaje"]', { hasText: "Listo." }).waitFor({ timeout: 5000 });
      await espera(400);
      ok("padre: una dirección externa se ignora (sigue en el sistema)", new URL(p.url()).origin + new URL(p.url()).pathname, `${BASE}/mis-hijos/cuotas`);

      await preguntar(p, "Otra");
      await p.locator('[data-asistente="error"]').first().waitFor({ timeout: 5000 });
      ok("padre: el límite de pedidos se explica con amabilidad", (await textos(p, "error"))[0], "Estás preguntando muy seguido. Esperá unos minutos y probá de nuevo.");
      await preguntar(p, "Y otra");
      await p.locator('[data-asistente="error"]').nth(1).waitFor({ timeout: 5000 });
      const errores = await textos(p, "error");
      ok("padre: un error del servidor no muestra texto técnico", `${errores[1]} ${/TypeError|agente\.service|Error interno/.test(errores.join(" "))}`, "No pude responder en este momento. Probá de nuevo en un rato. false");

      // Cerrar y volver a abrir conserva la conversación; cambiar de pantalla también
      await p.keyboard.press("Escape");
      ok("padre: Escape cierra el panel", await p.locator('[data-asistente="panel"]').isVisible(), false);
      await p.getByRole("link", { name: /Asistencia|Resumen/ }).first().click();
      await abrir(p);
      ok("padre: al volver a abrirlo la conversación sigue ahí", (await textos(p, "mensaje-propio")).length, 6);

      // Nueva conversación
      await p.locator('[data-asistente="nueva"]').click();
      ok("padre: «Nueva conversación» vacía el hilo", `${(await textos(p, "mensaje-propio")).length} ${await p.locator('[data-asistente="bienvenida"]').isVisible()}`, "0 true");
      await preguntar(p, "Hola");
      await p.locator('[data-asistente="mensaje"]', { hasText: "Hola de nuevo." }).waitFor({ timeout: 5000 });
      ok("padre: «Nueva conversación» también la abre en el servidor", pedidos.nuevas, 1);
      ok("padre: la primera pregunta de la nueva conversación sigue la nueva, no la anterior", JSON.stringify(pedidos.at(-1)), JSON.stringify({ mensaje: "Hola", conversacionId: "conv-nueva" }));
      ok("padre: sin texto no se puede enviar", await p.locator('[data-asistente="enviar"]').isDisabled(), true);
      await p.close();
    }

    // ── Preguntar antes de que termine de crearse la conversación nueva: la pregunta la espera ──
    for (const caso of [
      { nombre: "creación demorada", creacion: { demora: 1500 }, esperado: { mensaje: "Hola", conversacionId: "conv-nueva" } },
      { nombre: "la creación falla", creacion: { demora: 1500, status: 500 }, esperado: { mensaje: "Hola" } },
    ]) {
      const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
      await entrar(p, "padre");
      const pedidos = await simular(p, [respuesta("Primera respuesta."), respuesta("Hola de nuevo.", [], "conv-nueva")], null, [caso.creacion]);
      await abrir(p);
      // "Nueva conversación" solo se habilita con algo en el hilo.
      await preguntar(p, "¿Debo algo?");
      await p.locator('[data-asistente="mensaje"]', { hasText: "Primera respuesta." }).waitFor({ timeout: 5000 });
      await p.locator('[data-asistente="nueva"]').click();
      await preguntar(p, "Hola");
      await p.locator('[data-asistente="pensando"]').waitFor({ timeout: 500 });
      ok(`${caso.nombre}: la pregunta y «Pensando…» se ven enseguida, sin mandarla todavía`, `${(await textos(p, "mensaje-propio")).join("|")} ${pedidos.length}`, "Hola 1");
      await p.locator('[data-asistente="mensaje"]', { hasText: "Hola de nuevo." }).waitFor({ timeout: 8000 });
      ok(`${caso.nombre}: la pregunta sale con lo que corresponde y se responde`, JSON.stringify(pedidos[1]), JSON.stringify(caso.esperado));
      await p.close();
    }

    // ── Volver a entrar: se retoma la última conversación guardada en el servidor ──
    {
      const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
      await entrar(p, "padre");
      const pedidos = await simular(
        p,
        [respuesta("Sigo con la conversación.", [], "conv-vieja"), respuesta("Hola de nuevo.", [], "conv-nueva")],
        { conversacionId: "conv-vieja", mensajes: [{ autor: "usuario", texto: "¿Debo algo?" }, { autor: "asistente", texto: "Lunaav no debe nada." }] },
      );
      await p.reload();
      await p.waitForURL((u) => !u.pathname.startsWith("/login"));
      await abrir(p);
      await p.locator('[data-asistente="mensaje"]', { hasText: "Lunaav no debe nada." }).waitFor({ timeout: 5000 });
      ok("volver a entrar: aparece la conversación anterior (sin bienvenida)", `${(await textos(p, "mensaje-propio")).join("|")} / ${(await textos(p, "mensaje")).join("|")} / ${await p.locator('[data-asistente="bienvenida"]').isVisible()}`, "¿Debo algo? / Lunaav no debe nada. / false");
      await preguntar(p, "Y ahora");
      await p.locator('[data-asistente="mensaje"]', { hasText: "Sigo con la conversación." }).waitFor({ timeout: 5000 });
      ok("volver a entrar: la pregunta sigue esa conversación", pedidos[0].conversacionId, "conv-vieja");
      await p.locator('[data-asistente="nueva"]').click();
      ok("volver a entrar: «Nueva conversación» vacía el hilo y avisa al servidor", `${(await textos(p, "mensaje-propio")).length} ${pedidos.nuevas}`, "0 1");
      await p.close();
    }

    // ── Secretaría: puede abrir un legajo (/alumnos/<id>) y la pantalla de Alumnos ──
    {
      const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
      await entrar(p, "secre");
      await simular(p, [respuesta("Abro el legajo.", [{ type: "navigate", path: "/alumnos/prueba-tmp-av-inexistente" }]), respuesta("Voy a configuración.", [{ type: "navigate", path: "/configuracion" }])]);
      await abrir(p);
      await preguntar(p, "Abrí el legajo");
      await p.waitForURL((u) => u.pathname === "/alumnos/prueba-tmp-av-inexistente", { timeout: 8000 });
      ok("secretaría: un legajo está permitido", new URL(p.url()).pathname, "/alumnos/prueba-tmp-av-inexistente");
      await preguntar(p, "Llevame a configuración");
      await p.locator('[data-asistente="mensaje"]', { hasText: "Voy a configuración." }).waitFor({ timeout: 5000 });
      await espera(400);
      ok("secretaría: Configuración es solo de administración y no navega", new URL(p.url()).pathname, "/alumnos/prueba-tmp-av-inexistente");
      await p.close();
    }

    // ── Celular: el panel ocupa la pantalla y se cierra al llevarte a otra ──
    {
      const p = await b.newPage({ viewport: { width: 390, height: 800 } });
      await entrar(p, "padre");
      await simular(p, [respuesta("Te llevo.", [{ type: "navigate", path: "/mis-hijos/asistencia" }])]);
      await abrir(p);
      const ancho = await p.locator('[data-asistente="panel"]').evaluate((e) => e.getBoundingClientRect().width);
      ok("celular: el panel ocupa todo el ancho", ancho, 390);
      await preguntar(p, "Llevame a asistencia");
      await p.waitForURL((u) => u.pathname === "/mis-hijos/asistencia", { timeout: 8000 });
      await p.locator('[data-asistente="panel"]').waitFor({ state: "hidden", timeout: 5000 });
      ok("celular: después de navegar el panel se cierra para ver la pantalla", await p.locator('[data-asistente="panel"]').isVisible(), false);
      await p.close();
    }

    // ── Mensajes del padre (/chat): ocupa todo el ancho disponible, como el resto de las pantallas ──
    {
      const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
      await entrar(p, "padre");
      await p.goto(`${BASE}/chat`);
      const tarjeta = p.locator("main .card-hl").first();
      await tarjeta.waitFor({ timeout: 8000 });
      const { ancho, contenedor, alto } = await tarjeta.evaluate((e) => ({ ancho: e.getBoundingClientRect().width, contenedor: e.parentElement.getBoundingClientRect().width - parseFloat(getComputedStyle(e.parentElement).paddingLeft) - parseFloat(getComputedStyle(e.parentElement).paddingRight), alto: e.getBoundingClientRect().height }));
      ok("chat del padre: ocupa todo el ancho del contenido", Math.abs(ancho - contenedor) < 2, true);
      ok("chat del padre: usa el alto de la pantalla", alto > 600, true);
      await p.close();
    }

    // ── Una cuenta nueva no hereda la conversación de otra ──
    {
      const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
      await entrar(p, "profe");
      await simular(p, [respuesta("Tenés 1 asistencia pendiente.")]);
      await abrir(p);
      await preguntar(p, "¿Qué me falta?");
      await p.locator('[data-asistente="mensaje"]', { hasText: "asistencia pendiente" }).waitFor({ timeout: 5000 });
      ok("docente: responde y muestra los ejemplos de su rol", `${(await textos(p, "mensaje")).length} ${(await p.locator('[data-asistente="hilo"]').innerText()).includes("¿Qué me falta?")}`, "1 true");
      await p.close();
    }
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await b.close();
  }
})();
