// cubre: formularios, cursos, menu
// Mientras hay una ventana (modal) abierta la página de atrás no se desplaza, en escritorio y en celular: no salta de posición al
// abrir ni al cerrar, el contenido de la ventana sí se desplaza si es largo, y con dos ventanas apiladas («¿Salir igual?» sobre
// «Editar curso») el bloqueo sigue al cerrar la de arriba y se levanta con la última. También el menú del celular y el asistente a
// pantalla completa bloquean la página. Antes: _mundo-avisos.ts crear --sin-cuotas (cuentas prueba-tmp-av-*).
// Crea sus propios cursos de prueba (para que la lista tenga desplazamiento con cualquier base) y los borra al terminar.
const { execSync } = require("node:child_process");
const { chromium } = require("playwright");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const P = "prueba-tmp-av";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (sql) => execSync(`docker exec babylon-postgres psql -U babylon -d babylon -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const CURSOS = `${P}-scroll-`;
const borrarCursos = () => q(`delete from "Curso" where id like '${CURSOS}%'`);
// Copias del curso del mundo: su profesor de prueba, su nivel y el ciclo activo.
const crearCursos = () => q(`insert into "Curso" (id, nombre, "nivelId", "profesorId", "cicloId", cupo, estado) select '${CURSOS}' || n, 'Pruebaav Scroll ' || n, "nivelId", "profesorId", "cicloId", cupo, estado from "Curso", generate_series(1, 20) n where id = '${P}-curso'`);

const escritorio = { width: 1366, height: 560 };
const celular = { width: 390, height: 560, isMobile: true, hasTouch: true };

async function entrar(b, viewport) {
  const ctx = await b.newContext({ viewport });
  await ctx.addInitScript(() => localStorage.setItem("babylon-tutoriales:prueba-tmp-av-admin:admin", "visto"));
  const p = await ctx.newPage();
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', `${P}-admin@prueba.babylon.test`);
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  p.cdp = await ctx.newCDPSession(p);
  return p;
}

// Un gesto de desplazamiento real sobre el punto dado (rueda: el gesto de dedo de Chrome sin pantalla no desplaza ni sin bloqueo).
async function desplazar(p, x, y, dy) {
  await p.cdp.send("Input.synthesizeScrollGesture", { x, y, yDistance: -dy, speed: 1200, gestureSourceType: "mouse" });
  await espera(400);
}
const scrollY = (p) => p.evaluate(() => Math.round(window.scrollY));
const overflow = (p) => p.evaluate(() => `${getComputedStyle(document.documentElement).overflow}/${getComputedStyle(document.body).overflow}`);

async function probar(b, viewport, etiqueta) {
  const p = await entrar(b, viewport);
  await p.goto(`${BASE}/cursos-todos`);
  // La página solo tiene desplazamiento cuando ya cargaron las filas: se espera por el alto de la página, no por un tiempo fijo.
  await p.waitForFunction(() => document.documentElement.scrollHeight > window.innerHeight + 400, null, { timeout: 15000 });
  await p.evaluate((y) => window.scrollTo(0, y), viewport.isMobile ? 220 : 100);
  await espera(300);
  const y0 = await scrollY(p);
  const contenido = () => p.evaluate(() => { const r = document.querySelector("main > div").getBoundingClientRect(); return `${Math.round(r.left)}:${Math.round(r.width)}`; });
  const caja0 = await contenido();
  ok(`${etiqueta}: la página tiene desplazamiento (punto de partida)`, y0 > 0, true);

  const editar = viewport.isMobile ? p.locator("button:visible", { hasText: /^\s*Editar\s*$/ }).first() : p.locator('button[title="Editar"]:visible').first();
  // Clic sin que Playwright mueva la página antes (el salto que hace al "mostrar" el botón no es del sistema).
  await editar.evaluate((el) => el.click());
  await p.locator("[data-modal]").waitFor();
  await espera(300);
  ok(`${etiqueta}: con la ventana abierta la página queda bloqueada`, await overflow(p), "hidden/hidden");
  ok(`${etiqueta}: la página no saltó de posición al abrir`, await scrollY(p), y0);
  ok(`${etiqueta}: el contenido no se corrió al abrir (barra de desplazamiento)`, await contenido(), caja0);

  // Un gesto sobre el fondo oscuro no mueve la página.
  await desplazar(p, 6, 300, 250);
  ok(`${etiqueta}: desplazar sobre el fondo no mueve la página`, await scrollY(p), y0);

  // El contenido de la ventana, si es largo, se desplaza.
  const alto = await p.evaluate(() => { const c = document.querySelector("[data-modal] .overflow-y-auto"); return c.scrollHeight - c.clientHeight; });
  if (alto > 20) {
    const caja = await p.locator("[data-modal] .overflow-y-auto").boundingBox();
    await desplazar(p, caja.x + caja.width / 2, caja.y + caja.height / 2, 200);
    ok(`${etiqueta}: el contenido largo de la ventana se desplaza`, await p.evaluate(() => document.querySelector("[data-modal] .overflow-y-auto").scrollTop > 0), true);
    ok(`${etiqueta}: y la página de atrás sigue quieta`, await scrollY(p), y0);
  } else {
    console.log(`   (la ventana entra entera a ${viewport.width}x${viewport.height}: no hay contenido para desplazar)`);
  }

  // Dos ventanas: «¿Salir igual?» sobre «Editar curso».
  await p.locator("[data-modal] input").first().fill("Nombre cambiado");
  await p.locator('[data-modal] button[aria-label="Cerrar"]').click();
  await p.getByText("Tenés cambios sin guardar").waitFor();
  ok(`${etiqueta}: con la pregunta encima sigue bloqueada`, await overflow(p), "hidden/hidden");
  await p.getByRole("button", { name: "Seguir editando" }).click();
  await espera(300);
  ok(`${etiqueta}: al cerrar la de arriba la página sigue bloqueada`, [await overflow(p), await p.locator("[data-modal]").count()].join(" "), "hidden/hidden 1");
  await desplazar(p, 6, 300, 250);
  ok(`${etiqueta}: y sigue sin moverse`, await scrollY(p), y0);

  // Cerrar la última la libera, en la misma posición.
  await p.locator('[data-modal] button[aria-label="Cerrar"]').click();
  await p.getByRole("button", { name: "Salir sin guardar" }).click();
  await espera(400);
  ok(`${etiqueta}: al cerrar todo se restaura el desplazamiento`, await overflow(p), "visible/visible");
  ok(`${etiqueta}: la página sigue en la misma posición`, await scrollY(p), y0);
  ok(`${etiqueta}: el contenido no se corrió al cerrar`, await contenido(), caja0);
  await desplazar(p, viewport.isMobile ? 200 : 800, 300, 120);
  ok(`${etiqueta}: la página vuelve a desplazarse`, (await scrollY(p)) !== y0, true);
  await p.context().close();
}

async function menuYAsistente(b) {
  const p = await entrar(b, celular);
  await p.goto(`${BASE}/cursos-todos`);
  await p.waitForTimeout(1000);
  await p.click('button[aria-label="Abrir menú"]');
  await espera(300);
  ok("celular: con el menú abierto la página queda bloqueada", await overflow(p), "hidden/hidden");
  await p.click('button[aria-label="Cerrar menú"]');
  await espera(300);
  ok("celular: al cerrar el menú se restaura", await overflow(p), "visible/visible");
  await p.click('button[data-asistente="abrir"]');
  await espera(300);
  ok("celular: con el asistente a pantalla completa la página queda bloqueada", await overflow(p), "hidden/hidden");
  await p.click('button[data-asistente="cerrar"]');
  await espera(300);
  ok("celular: al cerrar el asistente se restaura", await overflow(p), "visible/visible");
  await p.context().close();

  // En escritorio el asistente es un panel al costado: la página se sigue usando.
  const d = await entrar(b, escritorio);
  await d.goto(`${BASE}/cursos-todos`);
  await d.waitForTimeout(1000);
  await d.click('button[data-asistente="abrir"]');
  await espera(300);
  ok("escritorio: con el asistente de costado la página no se bloquea", await overflow(d), "visible/visible");
  await d.context().close();
}

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  try {
    borrarCursos();
    crearCursos();
    await probar(b, escritorio, "1366");
    await probar(b, celular, "390");
    await menuYAsistente(b);
  } finally {
    await b.close();
    borrarCursos();
  }
})();
