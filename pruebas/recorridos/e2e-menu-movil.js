// cubre: menu
// Menú lateral en el celular (pantalla de 390 x 640): un solo logo, la lista se desplaza por dentro y llega hasta el último ítem
// y al bloque del usuario, y la pantalla de atrás no se mueve (ni se desplaza ni recibe el gesto cuando la lista llega al final).
// Usa el mundo de prueba (_mundo-avisos.ts crear). No deja nada creado.
const { chromium } = require("playwright");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const email = (x) => `prueba-tmp-av-${x}@prueba.babylon.test`;
const ALTO = 640;

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  const ctx = await b.newContext({ viewport: { width: 390, height: ALTO } });
  const p = await ctx.newPage();
  const cajon = p.locator("div.fixed.inset-0.z-50");
  const abrirMenu = () => p.locator("header button").first().click();
  const aLaVista = async (locator) => {
    const caja = await locator.boundingBox();
    return Boolean(caja && caja.y >= 0 && caja.y + caja.height <= ALTO);
  };
  try {
    await p.goto(`${BASE}/login`);
    await p.fill('input[name="email"]', email("admin"));
    await p.fill('input[name="password"]', "prueba1234");
    await p.click('button[type="submit"]');
    await p.waitForURL((u) => !u.pathname.startsWith("/login"));
    await p.goto(`${BASE}/dashboard`);
    await p.locator("header").waitFor();
    await p.waitForTimeout(800);
    ok("la pantalla de atrás tiene por donde desplazarse (si no, esta prueba no probaría nada)", (await p.evaluate(() => document.documentElement.scrollHeight)) > ALTO + 100, true);

    await abrirMenu();
    await cajon.waitFor();
    ok("el menú muestra un solo logo", await cajon.getByRole("img", { name: "Babylon Instituto de Inglés", exact: true }).count(), 1);
    const nav = cajon.locator("nav");
    ok("la lista del menú se desplaza por dentro (su contenido es más alto que el espacio que tiene)", await nav.evaluate((el) => el.scrollHeight > el.clientHeight), true);
    ok("el botón de cerrar sesión está siempre a la vista, sin desplazar nada", await aLaVista(cajon.getByTitle("Cerrar sesión")), true);
    ok("mientras el menú está abierto, la pantalla de atrás no se desplaza", await p.evaluate(() => getComputedStyle(document.body).overflow), "hidden");

    // La rueda sobre la lista: baja hasta el final y sigue empujando (en un celular, el gesto que "pasa" al fondo).
    await p.mouse.move(120, 320);
    for (let i = 0; i < 8; i++) {
      await p.mouse.wheel(0, 500);
      await p.waitForTimeout(120);
    }
    ok("la lista llegó hasta el final", await nav.evaluate((el) => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) < 2), true);
    ok("el último ítem de la lista (Mi cuenta) quedó a la vista", await aLaVista(nav.getByRole("link", { name: "Mi cuenta" })), true);
    ok("la pantalla de atrás no se movió", await p.evaluate(() => window.scrollY), 0);

    await cajon.getByRole("button", { name: "Cerrar menú" }).click();
    await cajon.waitFor({ state: "detached" });
    ok("al cerrar el menú, la pantalla de atrás vuelve a desplazarse", await p.evaluate(() => getComputedStyle(document.body).overflow !== "hidden"), true);

    await abrirMenu();
    await cajon.waitFor();
    await cajon.getByRole("link", { name: "Cursos", exact: true }).click();
    await p.waitForURL((u) => u.pathname === "/cursos-todos");
    await p.waitForTimeout(300);
    ok("al elegir una pantalla, el menú se cierra y navega", `${await cajon.count()} ${new URL(p.url()).pathname}`, "0 /cursos-todos");
    ok("…y la pantalla vuelve a desplazarse", await p.evaluate(() => getComputedStyle(document.body).overflow !== "hidden"), true);

    // Si con el menú abierto la pantalla pasa a ancho de escritorio (una tablet que se gira, una ventana que se agranda), el
    // cajón se cierra solo: el bloqueo de la pantalla no puede quedar puesto sin forma de sacarlo.
    await p.goto(`${BASE}/dashboard`);
    await p.locator("header").waitFor();
    await abrirMenu();
    await cajon.waitFor();
    await p.setViewportSize({ width: 1024, height: ALTO });
    await p.waitForTimeout(500);
    ok("al pasar a ancho de escritorio con el menú abierto, el cajón se cierra", await cajon.count(), 0);
    ok("…y la pantalla no queda bloqueada", await p.evaluate(() => getComputedStyle(document.body).overflow !== "hidden"), true);
  } catch (error) {
    ok("sin excepciones", String(error).split("\n")[0], "ninguna");
  } finally {
    await b.close();
  }
})();
