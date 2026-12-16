// cubre: tutoriales, menu, agente
// tiempo-maximo: 900
// Tutoriales guiados: (1) los de cada rol se recorren completos desde el menú «Ayuda» a 1366 y a 390 px, cada globo entra en la
// pantalla y NINGUNO escribe en el servidor (cero pedidos que no sean GET); (2) la bienvenida de la primera entrada con «Saltar»,
// «No volver a mostrar» y terminarla; (3) en el celular el paso del menú abre el cajón y lo deja como estaba (al seguir y al
// saltar); (4) la ventana (modal): el primer Esc cierra solo el tutorial y el segundo cierra la ventana, y si la ventana se cierra
// en medio el tutorial termina solo; (5) el tutorial no le saca el foco al campo donde se escribe; (6) el asistente puede
// mostrar un tutorial (solo uno del rol de la cuenta). El modelo se simula: nunca se llama a un proveedor.
// Antes: _mundo-avisos.ts crear --sin-cuotas (cuentas prueba-tmp-av-*).
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const P = "prueba-tmp-av";
const email = (x) => `${P}-${x}@prueba.babylon.test`;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Los pasos que debe mostrar cada tutorial salen del propio catálogo del cliente (así la prueba no se desactualiza al sumar un paso):
// título de cada paso y si se saltea cuando su elemento no está. Los pasos son objetos sin llaves anidadas.
function pasosDelCatalogo() {
  const fuente = fs.readFileSync(path.join(__dirname, "../../client/src/features/tutoriales/catalogo.ts"), "utf8");
  const resultado = {};
  for (const bloque of fuente.split(/\n  \{\n    id: "/).slice(1)) {
    const id = bloque.slice(0, bloque.indexOf('"'));
    const pasos = bloque.slice(bloque.indexOf("pasos: ["));
    resultado[id] = [...pasos.matchAll(/\{[^{}]*?titulo: "([^"]+)"[^{}]*?\}/g)].map((m) => ({ titulo: m[1], saltea: /siNoEsta: "saltear"/.test(m[0]) }));
  }
  return resultado;
}
const CATALOGO = pasosDelCatalogo();

// Los títulos mostrados deben ser todos los del catálogo, en orden, salvo los pasos que se saltean cuando su elemento no está.
function pasosCompletos(id, mostrados) {
  const esperados = CATALOGO[id] ?? [];
  let j = 0;
  for (const paso of esperados) {
    if (mostrados[j] === paso.titulo) j++;
    else if (!paso.saltea) return `falta «${paso.titulo}» (se vieron: ${mostrados.join(" > ")})`;
  }
  return j === mostrados.length ? "completo" : `sobran pasos (se vieron: ${mostrados.join(" > ")})`;
}

// Cuenta → rol con el que entra y tutoriales que tiene (los ids del catálogo del cliente).
const CUENTAS = {
  profe: { rol: "profesor", tutoriales: ["tomar-asistencia", "crear-evaluacion", "publicar-notas", "escribir-observacion"] },
  secre: { rol: "secretario", tutoriales: ["registrar-pago", "inscribir-alumno", "revisar-legajo", "responder-familia"] },
  admin: {
    rol: "admin",
    tutoriales: ["registrar-pago", "inscribir-alumno", "revisar-legajo", "responder-familia", "configurar-cuota", "crear-usuario", "cargar-calendario", "avisos-automaticos", "ver-reportes"],
  },
  padre: { rol: "padre", tutoriales: ["ver-cuotas", "ver-notas", "escribir-administracion", "datos-personales"] },
};

const escritorio = { width: 1366, height: 768 };
const celular = { width: 390, height: 844, isMobile: true, hasTouch: true };

// `conBienvenida: false` deja la bienvenida de la cuenta como "ya vista" para que no se cruce con el tutorial que se prueba.
async function abrir(b, quien, viewport, { conBienvenida = false } = {}) {
  const contexto = await b.newContext({ viewport });
  // La bienvenida no sale en navegadores automatizados (`navigator.webdriver`): para probarla se desactiva esa marca.
  if (conBienvenida) await contexto.addInitScript(() => Object.defineProperty(navigator, "webdriver", { get: () => false }));
  if (!conBienvenida) {
    await contexto.addInitScript(([usuarioId, rol]) => {
      try {
        localStorage.setItem(`babylon-tutoriales:${usuarioId}:${rol}`, "visto");
      } catch {
        /* sin almacenamiento */
      }
    }, [`${P}-${quien}`, CUENTAS[quien].rol]);
  }
  const p = await contexto.newPage();
  p.escrituras = [];
  p.on("request", (r) => {
    if (r.method() !== "GET" && r.url().includes("/api/")) p.escrituras.push(`${r.method()} ${new URL(r.url()).pathname}`);
  });
  p.errores = [];
  p.on("pageerror", (e) => p.errores.push(e.message));
  // Pasos que el tutorial explicó sin señalar nada porque su elemento no apareció a tiempo.
  p.sinElemento = [];
  p.on("console", (m) => {
    const t = m.text();
    if (t.startsWith("[tutorial] no está en pantalla")) p.sinElemento.push(t.slice(31, 80));
  });
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', email(quien));
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  // Las escrituras del propio ingreso (la sesión) no cuentan: se cuentan desde acá.
  await p.waitForTimeout(600);
  p.escrituras.length = 0;
  return p;
}

const globo = (p) => p.locator(".driver-popover");
const hayGlobo = async (p) => (await globo(p).count()) > 0 && (await globo(p).first().isVisible());
const tituloDelGlobo = (p) => p.locator(".driver-popover-title").first().innerText();

// Espera un globo con otro título que `previo`; null si no aparece ninguno en `ms`.
async function esperarGlobo(p, previo, ms = 9000) {
  const limite = Date.now() + ms;
  while (Date.now() < limite) {
    if (await hayGlobo(p)) {
      const t = await tituloDelGlobo(p).catch(() => null);
      if (t && t !== previo) return t;
    }
    await espera(80);
  }
  return null;
}

async function abrirDesdeAyuda(p, id) {
  await p.click('button[aria-label="Ayuda"]');
  await p.click(`[data-tutorial="${id}"]`);
}

// Recorre un tutorial entero: devuelve cuántos pasos mostró y si todos los globos entraron en la pantalla.
async function recorrer(p, id) {
  await abrirDesdeAyuda(p, id);
  const vp = p.viewportSize();
  let previo = null;
  let pasos = 0;
  let entranTodos = true;
  let terminoConListo = false;
  const titulos = [];
  const progreso = [];
  for (let n = 0; n < 30; n++) {
    const titulo = await esperarGlobo(p, previo);
    if (titulo === null) break;
    pasos++;
    titulos.push(titulo);
    progreso.push(((await p.locator(".driver-popover-progress-text").first().innerText().catch(() => "")) || "").trim());
    previo = titulo;
    const caja = await globo(p).first().boundingBox();
    if (!caja || caja.x < -1 || caja.y < -1 || caja.x + caja.width > vp.width + 1 || caja.y + caja.height > vp.height + 1) {
      entranTodos = false;
      console.log(`   globo fuera de pantalla en «${titulo}»: ${JSON.stringify(caja)}`);
    }
    const siguiente = p.locator(".driver-popover-next-btn");
    if (await siguiente.isDisabled()) {
      await p.locator(".driver-active-element").first().click();
    } else {
      const esListo = (await siguiente.innerText()).trim() === "Listo";
      await siguiente.click();
      if (esListo) {
        terminoConListo = true;
        break;
      }
    }
  }
  await espera(500);
  const quedaGlobo = await hayGlobo(p);
  // Si quedó una ventana abierta (el tutorial la dejó a propósito), se cierra con Esc: de paso prueba el Esc del Modal.
  let modalCerradoConEsc = true;
  if ((await p.locator("[data-modal]").count()) > 0) {
    await p.keyboard.press("Escape");
    await espera(300);
    modalCerradoConEsc = (await p.locator("[data-modal]").count()) === 0;
  }
  return { titulos, progreso, url: p.url(), dialogo: await p.locator('[role="alertdialog"]').count(), pasos, entranTodos, terminoConListo, quedaGlobo, modalCerradoConEsc, escrituras: [...p.escrituras] };
}

async function tutorialesDelRol(b, quien, viewport, etiqueta) {
  const p = await abrir(b, quien, viewport);
  for (const id of CUENTAS[quien].tutoriales) {
    if (process.env.SOLO_TUTORIAL && process.env.SOLO_TUTORIAL !== id) continue;
    const r = await recorrer(p, id);
    if (!(r.terminoConListo && !r.quedaGlobo)) console.log(`   [${id}] pasos: ${r.titulos.join(" > ")} | url: ${r.url} | diálogo sin guardar: ${r.dialogo}`);
    ok(`${etiqueta} · ${quien} · ${id}: se recorre completo y termina`, r.terminoConListo && !r.quedaGlobo && r.pasos >= 2, true);
    ok(`${etiqueta} · ${quien} · ${id}: muestra todos sus pasos, del primero al último`, pasosCompletos(id, r.titulos), "completo");
    const n = r.titulos.length;
    ok(`${etiqueta} · ${quien} · ${id}: el contador va de 1 de ${n} a ${n} de ${n}`, r.progreso.join(", "), Array.from({ length: n }, (_, k) => `${k + 1} de ${n}`).join(", "));
    ok(`${etiqueta} · ${quien} · ${id}: todos los globos entran en la pantalla`, r.entranTodos, true);
    ok(`${etiqueta} · ${quien} · ${id}: no escribe nada en el servidor`, r.escrituras.join(", ") || "nada", "nada");
    ok(`${etiqueta} · ${quien} · ${id}: la ventana que dejó se cierra con Esc`, r.modalCerradoConEsc, true);
    p.escrituras.length = 0;
    // Cada tutorial arranca de cero (algunas pantallas, como Inscribir, preguntan antes de dejarlas).
    await p.goto(`${BASE}/dashboard`).catch(() => undefined);
  }
  ok(`${etiqueta} · ${quien}: sin errores en la página`, p.errores.join(" | ") || "ninguno", "ninguno");
  await p.context().close();
}

// «Publicar notas» a 390 px con toque, en cada estado de la pantalla (evaluación en borrador, ya publicada): el tutorial nunca se corta,
// y si un elemento no está explica el paso en vez de saltearlo. Las evaluaciones se crean con la API como la cuenta de prueba del
// profesor (se borran con el resto del mundo de prueba).
async function publicarNotasEnCadaEstado(b) {
  const p = await abrir(b, "profe", celular);
  const token = JSON.parse(await p.evaluate(() => sessionStorage.getItem("babylon-session"))).state.token;
  const api = (metodo, ruta, cuerpo) =>
    fetch(`http://${new URL(BASE).hostname}:4000${ruta}`, { method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: cuerpo ? JSON.stringify(cuerpo) : undefined }).then((r) => r.json());
  const cursos = await api("GET", "/api/cursos");
  const hoy = new Date().toISOString().slice(0, 10);
  const borrador = await api("POST", "/api/calificaciones/evaluaciones", { cursoId: cursos[0].id, nombre: "Pruebaav tutorial", tipo: "examen", fecha: hoy, periodo: "julio" });
  const publicada = await api("POST", "/api/calificaciones/evaluaciones", { cursoId: cursos[0].id, nombre: "Pruebaav tutorial pub", tipo: "examen", fecha: hoy, periodo: "julio" });
  await api("PATCH", `/api/calificaciones/evaluaciones/${publicada.id}/publicar`);
  const casos = [
    ["evaluación en borrador", borrador.id],
    ["evaluación ya publicada", publicada.id],
  ];
  for (const [estado, evaluacion] of casos) {
    await p.goto(`${BASE}/calificaciones?curso=${cursos[0].id}&evaluacion=${evaluacion}`);
    // Esperar a que la pantalla traiga sus datos (con la máquina cargada tarda más que una espera fija).
    await p.locator('[data-tour="calificaciones.notas"]').first().waitFor({ state: "visible", timeout: 15000 }).catch(() => undefined);
    if (estado === "evaluación en borrador") await p.locator('[data-tour="calificaciones.publicar"]').first().waitFor({ state: "visible", timeout: 15000 }).catch(() => undefined);
    const tieneBoton = (await p.locator('[data-tour="calificaciones.publicar"]').count()) > 0;
    p.sinElemento.length = 0;
    const r = await recorrer(p, "publicar-notas");
    if (estado === "evaluación en borrador") ok(`390 · publicar-notas (${estado}): el tutorial señala cada paso (ninguno quedó sin elemento)`, p.sinElemento.join(" | ") || "ninguno", "ninguno");
    ok(`390 · publicar-notas (${estado}): el botón Publicar ${estado === "evaluación en borrador" ? "está" : "no está"} en pantalla`, tieneBoton, estado === "evaluación en borrador");
    ok(`390 · publicar-notas (${estado}): muestra los 3 pasos y termina`, [r.titulos.join(" > "), r.terminoConListo, r.progreso.join(", ")].join(" | "), "Elegí el curso > Revisá las notas > Publicar | true | 1 de 3, 2 de 3, 3 de 3");
    ok(`390 · publicar-notas (${estado}): no escribe nada en el servidor`, r.escrituras.join(", ") || "nada", "nada");
  }
  await p.context().close();
}

// En el celular la búsqueda de alumnos es un ícono (no le saca lugar al asistente) y abre la barra sobre el encabezado.
async function busquedaEnCelular(b) {
  const p = await abrir(b, "admin", celular);
  const asistente = await p.locator('button[data-asistente="abrir"]').boundingBox();
  ok("celular: el botón del asistente se ve en el encabezado", Boolean(asistente && asistente.width >= 24 && asistente.x + asistente.width <= 390), true);
  ok("celular: la barra de búsqueda no ocupa el encabezado", await p.locator('input[placeholder^="Buscar alumnos"]:visible').count(), 0);
  await p.click('button[aria-label="Buscar alumnos"]');
  const campo = p.locator('input[placeholder^="Buscar alumnos"]:visible');
  ok("celular: tocar el ícono abre la búsqueda con el campo enfocado", await campo.evaluate((el) => el === document.activeElement), true);
  await campo.fill("Toma");
  await p.waitForTimeout(400);
  ok("celular: la búsqueda muestra resultados", (await p.getByRole("button", { name: /Tomás|Toma/ }).count()) > 0, true);
  await p.getByRole("button", { name: "Cancelar" }).click();
  ok("celular: «Cancelar» cierra la búsqueda", await campo.count(), 0);
  // El interruptor mantiene su forma.
  await p.goto(`${BASE}/configuracion`);
  await p.locator('[role="switch"]').first().waitFor({ state: "visible", timeout: 15000 }).catch(() => undefined);
  await p.waitForTimeout(300);
  const medidas = await p.locator('[role="switch"]').evaluateAll((els) => [...new Set(els.map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`))]);
  ok("celular: los interruptores de Configuración miden 30x18", medidas.join(","), "30x18");
  // Los botones de cada ciclo no se salen de la pantalla.
  const salen = await p.evaluate(() => [...document.querySelectorAll("button")].filter((b) => b.getBoundingClientRect().width > 0 && b.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length);
  ok("celular: ningún botón de Configuración se sale por la derecha", salen, 0);
  await p.context().close();
}

async function bienvenida(b) {
  // Terminarla da la bienvenida por vista (y no vuelve a salir al recargar).
  let p = await abrir(b, "secre", escritorio, { conBienvenida: true });
  ok("bienvenida: sale sola en la primera entrada", await esperarGlobo(p, null, 6000), "Bienvenido a Babylon");
  ok("bienvenida: tiene «Saltar» y «No volver a mostrar»", await p.locator(".tutorial-extra-boton").allInnerTexts(), "Saltar,No volver a mostrar");
  const titulos = [await tituloDelGlobo(p)];
  for (let i = 0; i < 3; i++) {
    await p.locator(".driver-popover-next-btn").click();
    titulos.push(await esperarGlobo(p, titulos.at(-1), 5000));
  }
  ok("bienvenida: cuatro pasos (menú, asistente, ayuda)", titulos.join(" / "), "Bienvenido a Babylon / El menú / El asistente / Ayuda");
  await p.locator(".driver-popover-next-btn").click();
  await espera(500);
  ok("bienvenida: al terminar no queda el globo", await hayGlobo(p), false);
  await p.reload();
  ok("bienvenida terminada: no vuelve a salir", await esperarGlobo(p, null, 3500), null);
  await p.context().close();

  // «Saltar» la pospone: no sale al recargar en esta pestaña, pero no la da por vista para siempre.
  p = await abrir(b, "secre", escritorio, { conBienvenida: true });
  await esperarGlobo(p, null, 6000);
  await p.getByRole("button", { name: "Saltar", exact: true }).click();
  await espera(400);
  ok("«Saltar»: el globo se va", await hayGlobo(p), false);
  await p.reload();
  ok("«Saltar»: no vuelve a salir al recargar", await esperarGlobo(p, null, 3500), null);
  ok("«Saltar»: no queda guardada como vista para siempre", await p.evaluate((k) => localStorage.getItem(k), `babylon-tutoriales:${P}-secre:secretario`), null);
  await p.context().close();

  // «No volver a mostrar» la da por vista para siempre.
  p = await abrir(b, "profe", escritorio, { conBienvenida: true });
  await esperarGlobo(p, null, 6000);
  await p.getByRole("button", { name: "No volver a mostrar" }).click();
  await espera(400);
  ok("«No volver a mostrar»: queda guardada", await p.evaluate((k) => localStorage.getItem(k), `babylon-tutoriales:${P}-profe:profesor`), "visto");
  await p.context().close();

  // Desde Ayuda se puede ver otra vez, aunque ya esté vista.
  p = await abrir(b, "profe", escritorio);
  await p.click('button[aria-label="Ayuda"]');
  await p.click('[data-tutorial="bienvenida"]');
  ok("«Ver la bienvenida otra vez» funciona aunque ya esté vista", await esperarGlobo(p, null, 5000), "Bienvenido a Babylon");
  await p.context().close();
}

async function cajonDelCelular(b) {
  const cajonAbierto = (p) => p.locator('button[aria-label="Cerrar menú"]').count();
  // Seguir: el paso del menú abre el cajón y el siguiente lo cierra.
  let p = await abrir(b, "secre", celular, { conBienvenida: true });
  ok("celular: la bienvenida arranca con el cajón cerrado", await cajonAbierto(p), 0);
  await esperarGlobo(p, null, 6000);
  await p.locator(".driver-popover-next-btn").click();
  ok("celular: el paso del menú aparece", await esperarGlobo(p, "Bienvenido a Babylon", 5000), "El menú");
  ok("celular: ese paso abre el cajón", await cajonAbierto(p), 1);
  await p.locator(".driver-popover-next-btn").click();
  ok("celular: el paso siguiente aparece", await esperarGlobo(p, "El menú", 5000), "El asistente");
  const caja = await p.locator(".driver-active-element").first().boundingBox();
  ok("celular: el paso «El asistente» señala un botón que se ve (no un recuadro vacío)", Boolean(caja && caja.width >= 24 && caja.height >= 24 && caja.x + caja.width <= 390), true);
  await espera(400);
  ok("celular: y el cajón se cerró", await cajonAbierto(p), 0);
  await p.context().close();

  // Saltar con el cajón abierto: se deja como estaba (cerrado).
  p = await abrir(b, "secre", celular, { conBienvenida: true });
  await esperarGlobo(p, null, 6000);
  await p.locator(".driver-popover-next-btn").click();
  await esperarGlobo(p, "Bienvenido a Babylon", 5000);
  ok("celular: cajón abierto en el paso del menú", await cajonAbierto(p), 1);
  await p.getByRole("button", { name: "Saltar", exact: true }).click();
  await espera(500);
  ok("celular: al saltar el cajón queda cerrado", await cajonAbierto(p), 0);
  ok("celular: al saltar no queda el globo", await hayGlobo(p), false);
  await p.context().close();

  // Esc también: se deja como estaba.
  p = await abrir(b, "secre", celular, { conBienvenida: true });
  await esperarGlobo(p, null, 6000);
  await p.locator(".driver-popover-next-btn").click();
  await esperarGlobo(p, "Bienvenido a Babylon", 5000);
  await p.keyboard.press("Escape");
  await espera(500);
  ok("celular: Esc con el cajón abierto lo deja cerrado", await cajonAbierto(p), 0);
  await p.context().close();
}

async function ventanaYTeclado(b) {
  const modales = (p) => p.locator("[data-modal]").count();
  // Hasta el paso del campo «Alumno» del cobro (dentro de la ventana).
  const hastaLaVentana = async (p) => {
    await abrirDesdeAyuda(p, "registrar-pago");
    let t = await esperarGlobo(p, null);
    while (t !== "El alumno") {
      const sig = p.locator(".driver-popover-next-btn");
      if (await sig.isDisabled()) await p.locator(".driver-active-element").first().click();
      else await sig.click();
      t = await esperarGlobo(p, t);
      if (t === null) throw new Error("no llegó al paso de la ventana");
    }
  };

  // El primer Esc cierra solo el tutorial; el segundo cierra la ventana como siempre.
  let p = await abrir(b, "secre", escritorio);
  await p.goto(`${BASE}/cuotas`);
  await hastaLaVentana(p);
  ok("modal: abierta con el tutorial encima", [await modales(p), await hayGlobo(p)].join(","), "1,true");
  await p.keyboard.press("Escape");
  await espera(400);
  ok("modal: el primer Esc cierra solo el tutorial", [await modales(p), await hayGlobo(p)].join(","), "1,false");
  await p.keyboard.press("Escape");
  await espera(400);
  ok("modal: el segundo Esc cierra la ventana", await modales(p), 0);
  await p.context().close();

  // Si se cierra la ventana en medio, el tutorial termina solo.
  p = await abrir(b, "secre", escritorio);
  await p.goto(`${BASE}/cuotas`);
  await hastaLaVentana(p);
  await p.evaluate(() => document.querySelector('[data-modal] button[aria-label="Cerrar"]').click());
  await espera(800);
  ok("modal: si la ventana se cierra, el tutorial termina solo", [await modales(p), await hayGlobo(p)].join(","), "0,false");
  await p.context().close();

  // El tutorial no le saca el foco al campo donde se escribe, y lo escrito entra.
  p = await abrir(b, "secre", escritorio);
  await p.goto(`${BASE}/cuotas`);
  await hastaLaVentana(p);
  const campo = p.locator('[data-tour="cuotas.buscar-alumno"] input');
  await campo.click();
  await p.keyboard.type("Toma");
  await espera(500);
  ok("foco: lo escrito entra en el campo", await campo.inputValue(), "Toma");
  ok("foco: el campo conserva el foco", await p.evaluate(() => document.activeElement?.closest('[data-tour="cuotas.buscar-alumno"]') !== null), true);
  ok("foco: el globo sigue ahí", await hayGlobo(p), true);
  await p.screenshot({ path: process.env.CAPTURA_TUTORIAL ?? "/tmp/tutorial-foco.png" });
  // Con teclado: Alt + flecha avanza y retrocede.
  const antes = await tituloDelGlobo(p);
  await p.keyboard.press("Alt+ArrowRight");
  const despues = await esperarGlobo(p, antes, 4000);
  ok("teclado: Alt + → avanza", despues !== null && despues !== antes, true);
  await p.keyboard.press("Alt+ArrowLeft");
  ok("teclado: Alt + ← retrocede", await esperarGlobo(p, despues, 4000), antes);
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await p.context().close();

  // Si la protección de cambios sin guardar frena la navegación del tutorial, el tutorial no queda colgado.
  p = await abrir(b, "secre", escritorio);
  await p.goto(`${BASE}/alumnos/inscribir`);
  await p.fill("#nombre", "Escrito sin guardar");
  await abrirDesdeAyuda(p, "registrar-pago");
  await p.getByText("Tenés cambios sin guardar").waitFor();
  await espera(1500);
  ok("sin guardar: el tutorial no arranca mientras la pregunta está abierta", await hayGlobo(p), false);
  await p.getByRole("button", { name: "Seguir editando" }).click();
  await espera(5000);
  ok("sin guardar: «Seguir editando» deja la pantalla y no hay tutorial colgado", [new URL(p.url()).pathname, await hayGlobo(p)].join(","), "/alumnos/inscribir,false");
  ok("sin guardar: lo escrito sigue ahí", await p.inputValue("#nombre"), "Escrito sin guardar");
  await p.context().close();

  // Esc en un paso común (sin ventana) cierra el tutorial.
  p = await abrir(b, "profe", escritorio);
  await abrirDesdeAyuda(p, "tomar-asistencia");
  await esperarGlobo(p, null);
  await p.keyboard.press("Escape");
  await espera(400);
  ok("Esc cierra el tutorial en un paso común", await hayGlobo(p), false);
  await p.context().close();
}

async function desdeElAsistente(b) {
  const simular = async (p, acciones) => {
    await p.route("**/api/agente/conversacion", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "null" }));
    await p.route("**/api/agente/chat", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversacionId: "c1", respuesta: "Te lo muestro paso a paso.", acciones }) }),
    );
  };
  const preguntar = async (p, texto) => {
    await p.click('button[data-asistente="abrir"]');
    await p.locator('[data-asistente="panel"] textarea').fill(texto);
    await p.keyboard.press("Enter");
  };

  let p = await abrir(b, "profe", escritorio);
  await simular(p, [{ type: "tutorial", id: "tomar-asistencia" }]);
  await preguntar(p, "¿Cómo tomo asistencia?");
  ok("asistente: arranca el tutorial de su rol", await esperarGlobo(p, null, 8000), "Elegí el curso");
  ok("asistente: el panel se cierra para dejar ver la pantalla", await p.locator('[data-asistente="panel"]').isVisible(), false);
  await p.context().close();

  // Un id que no es del rol (o que no existe) no hace nada.
  for (const id of ["registrar-pago", "bienvenida-profesor", "no-existe"]) {
    p = await abrir(b, "profe", escritorio);
    await simular(p, [{ type: "tutorial", id }]);
    await preguntar(p, "Mostrame");
    await p.locator('[data-asistente="panel"]').getByText("Te lo muestro paso a paso.").waitFor();
    await espera(1500);
    ok(`asistente: un tutorial que no es del rol («${id}») no arranca`, await hayGlobo(p), false);
    await p.context().close();
  }
}

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  try {
    if (!process.env.SOLO_TUTORIAL) {
      await bienvenida(b);
      await cajonDelCelular(b);
      await publicarNotasEnCadaEstado(b);
      await busquedaEnCelular(b);
      await ventanaYTeclado(b);
      await desdeElAsistente(b);
    }
    if (process.env.SOLO_TUTORIAL) {
      for (const quien of Object.keys(CUENTAS).filter((q) => CUENTAS[q].tutoriales.includes(process.env.SOLO_TUTORIAL))) await tutorialesDelRol(b, quien, process.env.SOLO_CELULAR ? celular : escritorio, "solo");
      return;
    }
    for (const quien of Object.keys(CUENTAS)) await tutorialesDelRol(b, quien, escritorio, "1366");
    for (const quien of Object.keys(CUENTAS)) await tutorialesDelRol(b, quien, celular, "390");
  } finally {
    await b.close();
  }
})();
