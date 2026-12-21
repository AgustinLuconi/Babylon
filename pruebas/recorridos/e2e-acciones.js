// cubre: agente, acciones
// Acciones del asistente para la familia (web): el modelo propone y aparece una tarjeta con el resumen y «Confirmar» / «Cancelar».
// Confirmar llama a POST /api/acciones/:id/confirmar y deja el resultado en la tarjeta (sin botones); Cancelar la cierra sin ejecutar;
// una propuesta vencida se ve como «Venció»; el celular. El modelo y el motor de acciones se simulan interceptando las rutas del
// navegador: nunca se llama a un proveedor ni se manda nada de verdad. (No se corre en la batería automática: necesita la web levantada.)
const { chromium } = require("playwright");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const email = "prueba-tmp-av-padre@prueba.babylon.test";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function entrar(p) {
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', email);
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
}

const propuesta = (id, venceEn) => ({ type: "propuesta", id, resumen: "Voy a mandar este mensaje al instituto:\n«Llego tarde mañana»", venceEn });

async function preparar(p, { venceEn, confirmar }) {
  const llamadas = { confirmar: 0, cancelar: 0 };
  await p.route("**/api/agente/conversacion", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "null" }));
  await p.route("**/api/acciones/pendiente", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "null" }));
  await p.route("**/api/agente/chat", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ conversacionId: "conv-a", respuesta: "Te preparé el mensaje. Tocá Confirmar para enviarlo.", acciones: [propuesta("p1", venceEn)] }) }),
  );
  await p.route("**/api/acciones/p1/confirmar", (r) => {
    llamadas.confirmar++;
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(confirmar ?? { estado: "confirmada", texto: "Listo: mensaje enviado al instituto." }) });
  });
  await p.route("**/api/acciones/p1/cancelar", (r) => {
    llamadas.cancelar++;
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ estado: "cancelada", texto: "Cancelado: no se envió nada." }) });
  });
  return llamadas;
}
const abrirYPreguntar = async (p) => {
  await p.locator('[data-asistente="abrir"]').click();
  await p.locator('[data-asistente="panel"]').waitFor({ state: "visible", timeout: 5000 });
  await p.locator('[data-asistente="campo"]').fill("Mandale un mensaje al instituto: llego tarde mañana");
  await p.keyboard.press("Enter");
  await p.locator('[data-asistente="propuesta"]').waitFor({ timeout: 5000 });
};
const enFuturo = () => new Date(Date.now() + 5 * 60_000).toISOString();

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  try {
    // Confirmar
    {
      const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
      await entrar(p);
      const llamadas = await preparar(p, { venceEn: enFuturo() });
      await abrirYPreguntar(p);
      ok("la tarjeta muestra el resumen con el texto", (await p.locator('[data-asistente="propuesta"]').innerText()).includes("Llego tarde mañana"), true);
      ok("hasta confirmar no se llamó a nada", `${llamadas.confirmar} ${llamadas.cancelar}`, "0 0");
      ok("Confirmar es el último botón", (await p.locator('[data-asistente="propuesta"] button').last().getAttribute("data-asistente")), "propuesta-confirmar");
      await p.locator('[data-asistente="propuesta-confirmar"]').click();
      await p.locator('[data-asistente="propuesta-resultado"]').waitFor({ timeout: 5000 });
      ok("al confirmar se llama una vez y se ve el resultado", `${llamadas.confirmar} ${(await p.locator('[data-asistente="propuesta-resultado"]').innerText()).trim()}`, "1 Listo: mensaje enviado al instituto.");
      ok("la tarjeta ya no tiene botones", await p.locator('[data-asistente="propuesta-confirmar"]').count(), 0);
      await p.close();
    }
    // Cancelar
    {
      const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
      await entrar(p);
      const llamadas = await preparar(p, { venceEn: enFuturo() });
      await abrirYPreguntar(p);
      await p.locator('[data-asistente="propuesta-cancelar"]').click();
      await p.locator('[data-asistente="propuesta-resultado"]').waitFor({ timeout: 5000 });
      ok("Cancelar no confirma nada", `${llamadas.confirmar} ${llamadas.cancelar}`, "0 1");
      await p.close();
    }
    // Vencida: el servidor dice que ya no sirve
    {
      const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
      await entrar(p);
      await preparar(p, { venceEn: enFuturo(), confirmar: { estado: "ya-no-sirve", texto: "Esta propuesta ya no sirve (venció, ya se usó o se canceló)." } });
      await abrirYPreguntar(p);
      await p.locator('[data-asistente="propuesta-confirmar"]').click();
      await p.locator('[data-asistente="propuesta-resultado"]').waitFor({ timeout: 5000 });
      ok("una propuesta que ya no sirve se explica", (await p.locator('[data-asistente="propuesta-resultado"]').innerText()).includes("ya no sirve"), true);
      await p.close();
    }
    // Celular
    {
      const p = await b.newPage({ viewport: { width: 390, height: 800 } });
      await entrar(p);
      await preparar(p, { venceEn: enFuturo() });
      await abrirYPreguntar(p);
      await espera(300);
      const caja = await p.locator('[data-asistente="propuesta-confirmar"]').boundingBox();
      ok("en el celular el botón Confirmar entra en la pantalla", !!caja && caja.x >= 0 && caja.x + caja.width <= 390, true);
      await p.close();
    }
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await b.close();
  }
})();
