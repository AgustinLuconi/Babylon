// cubre: documentos, alumnos
// Subida real de documentos: la familia sube la copia de DNI y la ve en una pestaña (blob:), el tope de 5 MB se frena en la
// pantalla sin pedido al servidor, la familia no puede reemplazar lo ya cargado, y administración reemplaza el archivo,
// marca un documento como recibido en papel y ve el aviso al querer verlo.
// Antes: _mundo-avisos.ts crear --sin-cuotas (el mundo trae a Tomasav con documentos pendientes). La API de pruebas guarda
// los archivos en ARCHIVOS_DIR=/tmp/babylon-archivos-pruebas (lo pone api.sh).
const { chromium } = require("playwright");
const fs = require("fs");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const email = (x) => `prueba-tmp-av-${x}@prueba.babylon.test`;
const ALUMNO = "prueba-tmp-av-hijo1";

const PDF = { name: "dni.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n") };
const PNG = {
  name: "dni.png",
  mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64"),
};
const GRANDE = { name: "grande.pdf", mimeType: "application/pdf", buffer: Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(6 * 1024 * 1024)]) };

async function entrar(b, quien) {
  const p = await (await b.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', email(quien));
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  return p;
}

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  try {
    // 1. La familia sube la copia de DNI.
    const p = await entrar(b, "padre");
    const puts = [];
    p.on("request", (r) => {
      if (r.method() === "PUT") puts.push(r.url());
    });
    await p.goto(`${BASE}/mis-hijos/documentacion`);
    await p.getByRole("button", { name: /Tomasav/ }).first().click();
    // El hijo elegido vive en la dirección (?hijo=): esperar a que cambie, o el selector de archivo todavía es el del otro hijo.
    await p.waitForURL((u) => u.searchParams.get("hijo") === ALUMNO);
    // Y a que la pantalla ya muestre a ese hijo (la dirección cambia un instante antes de que se redibuje).
    await p.getByRole("heading", { name: "Tomasav Pruebaav" }).first().waitFor();
    await p.locator('input[data-subir-documento="copia_dni"]').waitFor({ state: "attached" });
    await p.setInputFiles('input[data-subir-documento="copia_dni"]', PDF);
    let subio = true;
    try {
      await p.getByText(/Cargado el/).first().waitFor({ timeout: 8000 });
    } catch {
      subio = false;
    }
    ok("la familia subió el DNI", subio, true);

    // 2. "Ver" abre el archivo en una pestaña blob:.
    let esBlob = false;
    try {
      const [popup] = await Promise.all([p.waitForEvent("popup"), p.getByRole("button", { name: "Ver" }).first().click()]);
      await popup.waitForURL((u) => u.toString().startsWith("blob:"), { timeout: 8000 });
      esBlob = popup.url().startsWith("blob:");
    } catch {
      esBlob = false;
    }
    ok("Ver abre el archivo en una pestaña (blob:)", esBlob, true);

    // 3. Un archivo de 6 MB se frena en la pantalla, sin pedido.
    const antes = puts.length;
    await p.setInputFiles('input[data-subir-documento="formulario_inscripcion"]', GRANDE);
    let toast = false;
    try {
      await p.getByText("El archivo pesa más de 5 MB.").waitFor({ timeout: 4000 });
      toast = true;
    } catch {
      toast = false;
    }
    ok("aviso de más de 5 MB", toast, true);
    ok("ningún PUT por el archivo grande", puts.length - antes, 0);

    // 4. El formulario pendiente sigue ofreciendo subir; el DNI ya cargado, no.
    ok("el formulario pendiente sigue con el selector", await p.locator('input[data-subir-documento="formulario_inscripcion"]').count(), 1);
    ok("el DNI cargado ya no se puede reemplazar desde la familia", await p.locator('input[data-subir-documento="copia_dni"]').count(), 0);

    // 5. Administración reemplaza, marca recibido en papel y ve el aviso.
    const a = await entrar(b, "admin");
    await a.goto(`${BASE}/alumnos/${ALUMNO}?pestana=info`);
    await a.getByRole("button", { name: "Reemplazar archivo" }).first().waitFor();
    ok("el DNI dice Reemplazar archivo", await a.getByRole("button", { name: "Reemplazar archivo" }).count(), 1);
    const [resp] = await Promise.all([
      a.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("/archivo")),
      a.setInputFiles('input[data-subir-documento="copia_dni"]', PNG),
    ]);
    ok("el PUT fue al DNI del alumno correcto", new URL(resp.url()).pathname, `/api/documentos/alumnos/${ALUMNO}/copia_dni/archivo`);
    ok("el PUT respondió 200", resp.status(), 200);

    await a.getByRole("button", { name: "Marcar como recibido (sin archivo)" }).first().click();
    let cargado = true;
    try {
      await a.getByRole("button", { name: "Marcar como recibido (sin archivo)" }).waitFor({ state: "detached", timeout: 8000 });
    } catch {
      cargado = false;
    }
    ok("el formulario quedó Cargado", cargado, true);
    // El único "Subir archivo" que queda en pie es el de otro tipo; el formulario ahora ofrece "Subir archivo" (sin archivo) y "Ver".
    await a.getByRole("button", { name: "Ver" }).first().click();
    let aviso = true;
    try {
      await a.getByText("Se recibió en papel: no hay archivo para ver").waitFor({ timeout: 4000 });
    } catch {
      aviso = false;
    }
    ok("Ver sin archivo avisa que se recibió en papel", aviso, true);
  } finally {
    await b.close();
    fs.rmSync(`/tmp/babylon-archivos-pruebas/documentos/${ALUMNO}`, { recursive: true, force: true });
  }
})();
