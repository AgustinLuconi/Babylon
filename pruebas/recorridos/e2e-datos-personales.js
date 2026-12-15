// cubre: alumnos, agente
// "Datos personales" del responsable (solo lectura): está en el menú, muestra los datos del hijo elegido, dice "Sin cargar" en
// lo que falta y no tiene ningún campo para editar. Otra familia no ve a estos alumnos.
// Antes: _mundo-avisos.ts crear (el mundo trae a Tomasav con domicilio y observaciones médicas de prueba; Lunaav sin ellos).
const { chromium } = require("playwright");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const email = (x) => `prueba-tmp-av-${x}@prueba.babylon.test`;

async function entrar(b, quien) {
  const p = await (await b.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', email(quien));
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  return p;
}
const valor = (p, etiqueta) => p.locator("[data-datos-personales] > div", { hasText: etiqueta }).locator("dd").innerText();

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  try {
    const p = await entrar(b, "padre");
    await p.click('a[href="/mis-hijos/datos"]');
    await p.waitForURL((u) => u.pathname === "/mis-hijos/datos");
    await p.locator("[data-datos-personales]").waitFor();
    ok("el título de la pantalla", await p.locator("header h1, header p").first().innerText(), "Datos personales");
    await p.getByRole("button", { name: /Tomasav/ }).first().click();
    await p.waitForTimeout(500);
    ok("DNI de Tomasav", await valor(p, "DNI"), "99400011");
    ok("domicilio de Tomasav", await valor(p, "Domicilio"), "Calle de Prueba 123");
    ok("observaciones médicas", await valor(p, "Observaciones médicas"), "Alergia al polen (dato de prueba)");
    await p.getByRole("button", { name: /Lunaav/ }).first().click();
    await p.waitForTimeout(500);
    ok("a Lunaav le falta el domicilio: Sin cargar", await valor(p, "Domicilio"), "Sin cargar");
    ok("solo lectura: ningún campo para escribir", await p.locator("[data-datos-personales] input, [data-datos-personales] textarea").count(), 0);

    const ajeno = await entrar(b, "ajeno");
    await ajeno.goto(`${BASE}/mis-hijos/datos`);
    await ajeno.locator("[data-datos-personales]").waitFor();
    ok("otra familia no ve a Tomasav ni a Lunaav", /Tomasav|Lunaav|99400011/.test(await ajeno.locator("main").innerText()), false);
  } finally {
    await b.close();
  }
})();
