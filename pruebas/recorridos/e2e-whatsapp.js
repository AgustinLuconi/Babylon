// cubre: whatsapp, automatizaciones, telegram
// Avisos por WhatsApp (administración): el interruptor aparece solo en las reglas que le avisan a la familia, la configuración del
// aviso y del recordatorio se guarda (Enter guarda), un valor fuera de rango no se guarda, la lista de envíos distingue aviso
// de recordatorio y nunca muestra el teléfono completo, el horario se edita, un cambio hecho en otra sesión se ve solo, y en pausa (WHATSAPP_EN_PAUSA) el interruptor queda deshabilitado con «En desarrollo».
// Requiere la API (:4000, sin credenciales de Meta: modo "sin conectar"), Vite (:5173) y el mundo de prueba (_mundo-avisos.ts crear).
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const API = "http://localhost:4000";
const P = "prueba-tmp-av";
const q = (sql) => execSync(`docker exec babylon-postgres psql -U babylon -d babylon -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const email = (x) => `${P}-${x}@prueba.babylon.test`;
async function entrar(p, quien) {
  await p.goto(`${BASE}/login`);
  await p.fill('input[name="email"]', email(quien));
  await p.fill('input[name="password"]', "prueba1234");
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
}
async function token(quien) {
  const r = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email(quien), password: "prueba1234" }) });
  return (await r.json()).token;
}
const regla = (id) => q(`select "avisarPorWhatsapp"||'|'||"diasEntreAvisos"||'|'||coalesce("recordarCadaDias"::text,'null')||'|'||"maximoDeRecordatorios" from "Automatizacion" where regla='${id}'`);

(async () => {
  const inicio = q("select now()");
  const origenReglas = q(`select string_agg(regla||':'||"avisarPorWhatsapp"||':'||"diasEntreAvisos"||':'||coalesce("recordarCadaDias"::text,'null')||':'||"maximoDeRecordatorios", ',') from "Automatizacion"`);
  const origenConf = q(`select coalesce("whatsappActivadoDesde"::text,'null')||'|'||"whatsappHoraDesde"||'|'||"whatsappHoraHasta" from "Configuracion" where id='instituto'`);
  q(`insert into "Automatizacion" (regla, activa, umbral) values ('deuda_cuotas', true, 2), ('inasistencias_seguidas', true, 3), ('evaluacion_sin_notas', true, 7), ('alumno_en_riesgo', true, 1) on conflict (regla) do update set activa = true`);
  q(`update "Automatizacion" set "avisarPorWhatsapp"=false, "diasEntreAvisos"=7, "recordarCadaDias"=null, "maximoDeRecordatorios"=3`);
  q(`update "Configuracion" set "whatsappHoraDesde"=9, "whatsappHoraHasta"=20 where id='instituto'`);
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  const admin = await b.newPage({ viewport: { width: 1280, height: 1600 } });
  const secre = await b.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await entrar(admin, "admin");
    await entrar(secre, "secre");
    await admin.goto(`${BASE}/configuracion`);
    const deuda = admin.locator('[data-regla="deuda_cuotas"]');
    await deuda.waitFor({ timeout: 10000 });

    // 1. El interruptor solo en las reglas que le avisan a la familia
    for (const [id, esperado] of [["deuda_cuotas", 1], ["inasistencias_seguidas", 1], ["evaluacion_sin_notas", 0], ["alumno_en_riesgo", 0]]) {
      ok(`${id}: interruptor "Avisar a la familia por WhatsApp"`, await admin.locator(`[data-regla="${id}"]`).getByRole("switch", { name: "Avisar a la familia por WhatsApp" }).count(), esperado);
    }
    ok("sin conexión aclara que solo se registrará", await admin.getByText(/solo se registrar/).first().isVisible(), true);

    // 2. Encender y configurar
    const interruptor = deuda.getByRole("switch", { name: "Avisar a la familia por WhatsApp" });
    ok("el aviso nace apagado", await interruptor.getAttribute("aria-checked"), "false");
    await interruptor.click();
    await admin.waitForFunction(() => document.querySelector('[data-regla="deuda_cuotas"] [aria-label="Avisar a la familia por WhatsApp"]').getAttribute("aria-checked") === "true", null, { timeout: 8000 });
    ok("encender guarda el interruptor", regla("deuda_cuotas"), "true|7|null|3");
    await deuda.getByLabel("No repetir el aviso antes de (días)").fill("5");
    await deuda.getByLabel("Recordar cada (días; vacío = no recordar)").fill("4");
    const maximo = deuda.getByLabel("Máximo de recordatorios");
    await maximo.fill("2");
    await maximo.press("Enter");
    await admin.waitForFunction(() => true);
    for (let i = 0; i < 20 && regla("deuda_cuotas") !== "true|5|4|2"; i++) await admin.waitForTimeout(300);
    ok("Enter guarda los tres campos", regla("deuda_cuotas"), "true|5|4|2");
    await admin.reload();
    await admin.locator('[data-regla="deuda_cuotas"]').waitFor();
    ok("al recargar quedan los valores", [await admin.locator('[data-regla="deuda_cuotas"]').getByLabel("No repetir el aviso antes de (días)").inputValue(), await admin.locator('[data-regla="deuda_cuotas"]').getByLabel("Recordar cada (días; vacío = no recordar)").inputValue(), await admin.locator('[data-regla="deuda_cuotas"]').getByLabel("Máximo de recordatorios").inputValue()].join(","), "5,4,2");

    // 3. Vaciar "Recordar cada" guarda null; un valor fuera de rango no se guarda
    const d2 = admin.locator('[data-regla="deuda_cuotas"]');
    const recordar = d2.getByLabel("Recordar cada (días; vacío = no recordar)");
    await recordar.fill("");
    await recordar.press("Enter");
    for (let i = 0; i < 20 && regla("deuda_cuotas") !== "true|5|null|2"; i++) await admin.waitForTimeout(300);
    ok("vaciar el recordatorio guarda null", regla("deuda_cuotas"), "true|5|null|2");
    const dias = d2.getByLabel("No repetir el aviso antes de (días)");
    await dias.fill("100");
    ok("fuera de rango: avisa y el botón queda deshabilitado", `${await d2.getByText(/entre 1 y 90/).first().isVisible()} ${await d2.getByRole("button", { name: "Guardar aviso" }).isDisabled()}`, "true true");
    await dias.press("Enter");
    await admin.waitForTimeout(800);
    ok("fuera de rango: no se guardó", regla("deuda_cuotas"), "true|5|null|2");
    await dias.fill("5");

    // 4. Lista de envíos: aviso y recordatorio, sin el teléfono completo
    q(`insert into "AlertaAutomatica" (id, regla, "alumnoId", "cursoId", nivel, "abiertaEn") values ('${P}-alw', 'deuda_cuotas', '${P}-hijo1', '${P}-curso', 2, now())`);
    const envio = (id, numero, estado, extra = "") =>
      q(`insert into "EnvioWhatsapp" (id, "alertaId", numero, regla, "alumnoId", "padreId", telefono, plantilla, parametros, estado, "proximoIntentoEn", "creadoEn" ${extra ? ", " + extra.split("=")[0] : ""}) values ('${P}-${id}', '${P}-alw', ${numero}, 'deuda_cuotas', '${P}-hijo1', '${P}-padre', '5491155551234', 'babylon_cuotas_vencidas', '[]', '${estado}', now() + interval '99 days', now() ${extra ? ", " + extra.split("=")[1] : ""})`);
    envio("e0", 0, "enviado");
    envio("e1", 1, "pendiente");
    await admin.reload();
    const seccion = admin.locator('[data-seccion="envios-whatsapp"]');
    await seccion.waitFor({ timeout: 10000 });
    await seccion.getByText("Recordatorio 1").waitFor({ timeout: 8000 });
    ok("la lista distingue aviso de recordatorio", `${await seccion.getByText("Aviso", { exact: true }).count()} ${await seccion.getByText("Recordatorio 1").count()}`, "1 1");
    ok("muestra los estados", `${await seccion.getByText("Enviado", { exact: true }).count()} ${await seccion.getByText("Pendiente", { exact: true }).count()}`, "1 1");
    ok("nunca muestra el teléfono completo", `${(await admin.locator("body").innerText()).includes("5491155551234")} ${await seccion.getByText("1234").first().isVisible()}`, "false true");
    // Un mensaje por familia: el aviso de un hermano que salió en el mismo mensaje, y el costo del mensaje (solo en el primero)
    q(`insert into "AlertaAutomatica" (id, regla, "alumnoId", "cursoId", nivel, "abiertaEn") values ('${P}-alw2', 'deuda_cuotas', '${P}-hijo2', '${P}-curso', 2, now())`);
    q(`insert into "EnvioWhatsapp" (id, "alertaId", numero, regla, "alumnoId", "padreId", telefono, plantilla, parametros, estado, "proximoIntentoEn", "creadoEn", "agrupadoCon") values ('${P}-eg', '${P}-alw2', 0, 'deuda_cuotas', '${P}-hijo2', '${P}-padre', '5491155551234', 'babylon_cuotas_vencidas', '[]', 'enviado', now() + interval '99 days', now(), '${P}-e0')`);
    q(`update "EnvioWhatsapp" set precio = 0.0261, moneda = 'USD' where id = '${P}-e0'`);
    await admin.reload();
    await seccion.getByText("En el mensaje de un hermano").waitFor({ timeout: 8000 });
    ok("el costo del mensaje y el hermano agrupado", `${await seccion.getByText("0,0261 USD").count()} ${await seccion.getByText("En el mensaje de un hermano").count()}`, "1 1");
    ok("muestra el gasto del mes", (await admin.locator('[data-seccion="gasto-whatsapp"]').innerText()).includes("Este mes"), true);

    // 5. Horario
    const desde = seccion.getByLabel("Desde (hora)");
    const hasta = seccion.getByLabel("Hasta (hora)");
    ok("la franja por defecto", `${await desde.inputValue()}-${await hasta.inputValue()}`, "9-20");
    await desde.fill("21");
    ok("desde posterior a hasta: avisa y no deja guardar", `${await seccion.getByText(/anterior/).first().isVisible()} ${await seccion.getByRole("button", { name: "Guardar horario" }).isDisabled()}`, "true true");
    await desde.fill("10");
    await hasta.fill("21");
    await hasta.press("Enter");
    for (let i = 0; i < 20 && q(`select "whatsappHoraDesde"||'-'||"whatsappHoraHasta" from "Configuracion" where id='instituto'`) !== "10-21"; i++) await admin.waitForTimeout(300);
    ok("el horario se guarda", q(`select "whatsappHoraDesde"||'-'||"whatsappHoraHasta" from "Configuracion" where id='instituto'`), "10-21");

    // 6. Un cambio hecho en otra sesión se ve solo (señal en vivo "whatsapp")
    envio("e2", 2, "omitido");
    const t = await token("admin");
    const r = await fetch(`${API}/api/whatsapp/horario`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` }, body: JSON.stringify({ horaDesde: 11, horaHasta: 19 }) });
    ok("el cambio desde otra sesión se aplicó", r.status, 200);
    await admin.waitForFunction(() => document.querySelector('[data-seccion="envios-whatsapp"]')?.innerText.includes("Recordatorio 2"), null, { timeout: 8000 });
    ok("la lista se actualizó sola con el envío nuevo", await seccion.getByText("Recordatorio 2").count(), 1);
    // El estado (horario y gasto del mes) se pide aparte de la lista: se espera a que llegue, no se lee a mitad de camino.
    await admin
      .waitForFunction(() => document.querySelector("#whatsapp-desde")?.value === "11" && document.querySelector("#whatsapp-hasta")?.value === "19", null, { timeout: 8000 })
      .catch(() => {});
    ok("y el horario también", `${await desde.inputValue()}-${await hasta.inputValue()}`, "11-19");

    // 8. WhatsApp en pausa (WHATSAPP_EN_PAUSA). La API de la batería corre sin pausa, así que se simula la respuesta del estado:
    // con el aviso de deuda encendido en la base, el interruptor se ve apagado y deshabilitado, con el cartel "En desarrollo".
    await admin.route("**/api/whatsapp/estado", async (ruta) => {
      const r = await ruta.fetch();
      await ruta.fulfill({ response: r, json: { ...(await r.json()), enPausa: true } });
    });
    await admin.goto(`${BASE}/configuracion`);
    await deuda.waitFor({ timeout: 10000 });
    await deuda.locator('[data-cartel="en-desarrollo"]').waitFor({ timeout: 8000 });
    ok("(preparación) el aviso de deuda está encendido en la base", regla("deuda_cuotas").split("|")[0], "true");
    const pausado = deuda.getByRole("switch", { name: "Avisar a la familia por WhatsApp" });
    ok("en pausa: el interruptor está deshabilitado", await pausado.isDisabled(), true);
    ok("en pausa: el interruptor se ve apagado (no sale nada)", await pausado.getAttribute("aria-checked"), "false");
    ok("en pausa: cartel «En desarrollo» en cada regla que avisa a la familia", await admin.locator('[data-aviso-whatsapp] [data-cartel="en-desarrollo"]').count(), 2);
    ok("en pausa: cartel también en Envíos de WhatsApp", await admin.locator('[data-seccion="envios-whatsapp"] [data-cartel="en-desarrollo"]').count(), 1);
    ok("en pausa: explica que las alertas siguen en la app", await deuda.getByText("Las alertas siguen apareciendo en la app").isVisible(), true);
    ok("en pausa: no se muestran los días ni los recordatorios", await deuda.getByLabel("No repetir el aviso antes de (días)").count(), 0);
    await pausado.click({ force: true }).catch(() => {});
    await admin.waitForTimeout(800);
    ok("en pausa: tocar el interruptor no cambia nada", regla("deuda_cuotas").split("|")[0], "true");
    await admin.unroute("**/api/whatsapp/estado");

    // 6b. Avisos por Telegram: franja y días entre avisos (la administración los edita; Enter guarda; una franja al revés no se guarda)
    const tg = admin.locator('[data-seccion="ajustes-telegram"]');
    await tg.waitFor({ timeout: 10000 });
    const antes = q(`select "telegramHoraDesde" || ',' || "telegramHoraHasta" || ',' || "telegramDiasEntreAvisos" from "Configuracion" where id = 'instituto'`);
    await tg.locator("#telegram-dias").fill("12");
    ok("con un cambio se habilita Guardar", await tg.getByRole("button", { name: "Guardar" }).isEnabled(), true);
    await tg.locator("#telegram-dias").press("Enter");
    await admin.waitForFunction(() => document.querySelector("#telegram-dias")?.value === "12", null, { timeout: 5000 });
    await admin.waitForTimeout(800);
    ok("los días se guardan con Enter", q(`select "telegramDiasEntreAvisos" from "Configuracion" where id = 'instituto'`), "12");
    await tg.locator("#telegram-desde").fill("21");
    ok("una franja al revés no se puede guardar", await tg.getByRole("button", { name: "Guardar" }).isDisabled(), true);
    ok("…y lo explica", (await tg.innerText()).includes("anterior a la de fin"), true);
    await tg.locator("#telegram-desde").fill("8");
    await tg.locator("#telegram-hasta").fill("19");
    await tg.getByRole("button", { name: "Guardar" }).click();
    await admin.waitForTimeout(800);
    ok("la franja se guarda", q(`select "telegramHoraDesde" || ',' || "telegramHoraHasta" from "Configuracion" where id = 'instituto'`), "8,19");
    const [d0, h0, n0] = antes.split(",");
    q(`update "Configuracion" set "telegramHoraDesde" = ${d0}, "telegramHoraHasta" = ${h0}, "telegramDiasEntreAvisos" = ${n0} where id = 'instituto'`);

    // 7. Secretaría no ve el panel
    await secre.goto(`${BASE}/configuracion`);
    await secre.waitForTimeout(1500);
    ok("secretaría no ve la sección de WhatsApp ni las automatizaciones", `${await secre.locator('[data-seccion="envios-whatsapp"]').count()} ${await secre.locator("[data-regla]").count()}`, "0 0");
  } catch (e) {
    ok("sin excepciones", String(e).slice(0, 300), "ninguna");
  } finally {
    q(`delete from "EnvioWhatsapp" where id like '${P}-%' or "creadoEn" >= '${inicio}'`);
    for (const f of origenReglas.split(",")) {
      const [id, avisar, dias, recordar, max] = f.split(":");
      q(`update "Automatizacion" set "avisarPorWhatsapp"=${avisar}, "diasEntreAvisos"=${dias}, "recordarCadaDias"=${recordar}, "maximoDeRecordatorios"=${max} where regla='${id}'`);
    }
    const [act, hd, hh] = origenConf.split("|");
    q(`update "Configuracion" set "whatsappActivadoDesde"=${act === "null" ? "null" : `'${act}'`}, "whatsappHoraDesde"=${hd}, "whatsappHoraHasta"=${hh} where id='instituto'`);
    await b.close();
  }
})();
