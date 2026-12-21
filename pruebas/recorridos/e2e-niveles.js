// cubre: niveles, cursos, reportes, menu, cambios-en-vivo, alumnos
// Niveles (Task 7): la pantalla "Niveles" del administrador. El menú (arriba de Cursos), quién la ve, crear con color, nombre
// repetido, ordenar con las flechas, el cambio de color en vivo en otra cuenta, el panel del Resumen, desactivar (no se ofrece
// para cursos nuevos pero un curso que ya lo tiene lo conserva) y borrar (deshabilitado con cursos). Usa el mundo de prueba
// (_mundo-avisos.ts crear) y deja los niveles tal como estaban: lo que crea lleva "Pruebaav" y se borra al terminar.
const { chromium } = require("playwright");
const { execSync } = require("child_process");
const ok = (e, r, x) => console.log(`${e}: ${r} (esperado ${x})`);
const BASE = "http://localhost:5173";
const email = (x) => `prueba-tmp-av-${x}@prueba.babylon.test`;
const P = "prueba-tmp-av";
const q = (sql) => execSync(`docker exec babylon-postgres psql -U babylon -d babylon -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();
const NOMBRE = "Pruebaav Nivel Rosa";

(async () => {
  const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
  const nuevaPagina = async (quien) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 1100 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/login`);
    await page.fill('input[name="email"]', email(quien));
    await page.fill('input[name="password"]', "prueba1234");
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.startsWith("/login"));
    return page;
  };
  const fila = (page, nombre) => page.locator("tr", { hasText: nombre }).first();
  const ordenEnBase = () => q(`select string_agg(nombre, '|' order by orden) from "Nivel"`).split("|");
  try {
    const p = await nuevaPagina("admin");

    // 1. El menú: "Niveles" existe y está arriba de "Cursos".
    await p.goto(`${BASE}/dashboard`);
    await p.locator('a[href="/niveles"]').first().waitFor();
    const arribaDeCursos = await p.evaluate(() => {
      const n = document.querySelector('a[href="/niveles"]');
      const c = document.querySelector('a[href="/cursos-todos"]');
      return Boolean(n && c && n.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    ok("el administrador ve Niveles en el menú, arriba de Cursos", arribaDeCursos, true);

    // 2. Los demás roles no la ven ni pueden entrar por la dirección.
    for (const [quien, nombre] of [["secre", "secretaría"], ["profe", "profesor"], ["padre", "familia"]]) {
      const o = await nuevaPagina(quien);
      ok(`${nombre}: no ve Niveles en el menú`, await o.locator('a[href="/niveles"]').count(), 0);
      await o.goto(`${BASE}/niveles`);
      // Espera a que la pantalla lo saque de /niveles (con la máquina cargada tarda más de 1 s); si no sale, la comprobación falla.
      await o.waitForURL((u) => u.pathname !== "/niveles", { timeout: 10_000 }).catch(() => undefined);
      ok(`${nombre}: /niveles no lo deja entrar`, `${new URL(o.url()).pathname !== "/niveles"} ${!(await o.textContent("body")).includes("Nuevo nivel")}`, "true true");
      await o.context().close();
    }

    // 3. Crear un nivel con color.
    await p.goto(`${BASE}/niveles`);
    await p.getByRole("button", { name: "Nuevo nivel" }).click();
    await p.getByLabel("Nombre").fill(NOMBRE);
    await p.getByRole("button", { name: "Rosa", exact: true }).click();
    await p.getByRole("button", { name: "Guardar", exact: true }).click();
    await fila(p, NOMBRE).waitFor();
    ok("crear: queda en la lista", await fila(p, NOMBRE).count(), 1);
    ok("crear: se guardó con el color elegido y activo", q(`select color||' '||activo from "Nivel" where nombre='${NOMBRE}'`), "rosa true");
    const idNivel = q(`select id from "Nivel" where nombre='${NOMBRE}'`);

    // 4. El mismo nombre (otras mayúsculas y tilde) no se acepta.
    await p.getByRole("button", { name: "Nuevo nivel" }).click();
    await p.getByLabel("Nombre").fill("PRUEBAAV Nível ROSA");
    await p.getByRole("button", { name: "Celeste", exact: true }).click();
    await p.getByRole("button", { name: "Guardar", exact: true }).click();
    await p.getByText("Ya existe un nivel con ese nombre").waitFor();
    ok("nombre repetido: muestra el error", true, true);
    await p.getByRole("button", { name: "Cancelar", exact: true }).click();
    ok("nombre repetido: no se creó otro", q(`select count(*) from "Nivel" where nombre ilike 'pruebaav%'`), 1);

    // 5. Ordenar con las flechas y que se conserve al recargar. Antes de la prueba el nuevo es el último.
    const antes = ordenEnBase();
    ok("ordenar: el nuevo nivel nace al final", antes[antes.length - 1], NOMBRE);
    await fila(p, NOMBRE).getByTitle("Subir").click();
    await p.waitForTimeout(900);
    const subido = ordenEnBase();
    ok("ordenar: Subir lo pasa un lugar arriba", subido[subido.length - 2], NOMBRE);
    await p.reload();
    await fila(p, NOMBRE).waitFor();
    const filas = await p.locator("tbody tr").allTextContents();
    ok("ordenar: recargar conserva el orden", filas.findIndex((t) => t.includes(NOMBRE)) === filas.length - 2, true);
    await fila(p, NOMBRE).getByTitle("Bajar").click();
    await p.waitForTimeout(900);
    ok("ordenar: Bajar lo devuelve al final (el orden original queda como estaba)", JSON.stringify(ordenEnBase()), JSON.stringify(antes));

    // 5b. La lista de la pantalla quedó vieja (alguien creó un nivel sin que llegara el aviso en vivo): un reordenamiento rechazado
    // por eso vuelve a pedir la lista solo, en vez de seguir dando error con cada flecha.
    q(`insert into "Nivel" (id, nombre, color, orden, activo) values ('${P}-nivel-oculto', 'Pruebaav Oculto', 'pizarra', (select max(orden)+1 from "Nivel"), true)`);
    ok("lista vieja: el nivel nuevo todavía no está en pantalla", await fila(p, "Pruebaav Oculto").count(), 0);
    await fila(p, "Teens A1").getByTitle("Subir").click();
    await fila(p, "Pruebaav Oculto").waitFor({ timeout: 8000 }).catch(() => undefined);
    ok("reordenar con la lista vieja: el error recarga la lista (aparece el nivel nuevo)", await fila(p, "Pruebaav Oculto").count(), 1);
    q(`delete from "Nivel" where id='${P}-nivel-oculto'`);

    // 6. Cambio de color en vivo: la secretaría mira Alumnos (el curso del mundo lleva este nivel) y no recarga.
    q(`update "Curso" set "nivelId"='${idNivel}' where id='${P}-curso'`);
    const s = await nuevaPagina("secre");
    await s.goto(`${BASE}/alumnos`);
    await s.getByPlaceholder("Buscar por nombre, apellido o DNI…").fill("Tomasav");
    await s.locator(".level-pill.nivel-rosa", { hasText: "Pruebaav Kids" }).first().waitFor({ timeout: 10000 });
    ok("en vivo: la secretaría ve el curso con la etiqueta rosa", true, true);
    await p.reload();
    await fila(p, NOMBRE).getByTitle("Editar").click();
    await p.getByRole("button", { name: "Índigo", exact: true }).click();
    await p.getByRole("button", { name: "Guardar", exact: true }).click();
    await s.locator(".level-pill.nivel-indigo", { hasText: "Pruebaav Kids" }).first().waitFor({ timeout: 10000 });
    ok("en vivo: sin recargar, la etiqueta pasa a índigo", await s.locator(".level-pill.nivel-rosa", { hasText: "Pruebaav Kids" }).count(), 0);
    await s.context().close();

    // 7. El Resumen del administrador dibuja un nivel por barra (y el que tiene alumnos aparece aunque se desactive).
    await p.goto(`${BASE}/dashboard`);
    await p.getByText("Composición por nivel").waitFor();
    await p.waitForTimeout(700);
    const cuerpo = await p.textContent("body");
    ok("resumen: la leyenda tiene los niveles activos", ["Kids", "Teens A1", "Cambridge Prep"].every((n) => cuerpo.includes(n)), true);
    ok("resumen: el nivel con alumnos aparece", cuerpo.includes(NOMBRE), true);

    // 8. Desactivar: sigue visible en la lista, deja de ofrecerse para cursos nuevos, y un curso que ya lo tiene lo conserva.
    await p.goto(`${BASE}/niveles`);
    await fila(p, NOMBRE).getByTitle("Desactivar").click();
    await fila(p, NOMBRE).getByText("Desactivado").waitFor();
    ok("desactivar: se guardó", q(`select activo from "Nivel" where nombre='${NOMBRE}'`), "f");
    // El selector del FORMULARIO (tiene el "Elegir…"): el filtro "Todos los niveles" de arriba lista todos, también los desactivados.
    const selectorDeNivel = () => p.locator("select").filter({ has: p.locator("option", { hasText: "Elegir…" }) }).filter({ has: p.locator("option", { hasText: "Kids" }) }).first();
    await p.goto(`${BASE}/cursos-todos`);
    await p.getByRole("button", { name: "Nuevo curso" }).click();
    const opcionesNuevo = await selectorDeNivel().locator("option").allTextContents();
    ok("desactivado: no se ofrece para un curso nuevo", opcionesNuevo.some((t) => t.includes(NOMBRE)), false);
    ok("desactivado: los activos sí", opcionesNuevo.some((t) => t.includes("Kids")), true);
    await p.getByRole("button", { name: "Cancelar", exact: true }).click();
    await p.getByPlaceholder("Buscar curso o profesor…").fill("Pruebaav Kids");
    await p.locator("tr", { hasText: "Pruebaav Kids" }).getByTitle("Editar").first().click();
    await p.getByText("Editar curso").first().waitFor();
    const sel = selectorDeNivel();
    ok("un curso con un nivel desactivado lo conserva (queda elegido y a la vista)", `${await sel.inputValue()} ${(await sel.locator("option").allTextContents()).some((t) => t.includes(NOMBRE))}`, `${idNivel} true`);
    await p.getByRole("button", { name: "Cancelar", exact: true }).click();

    // 9. Sin alumnos el nivel desactivado sale del Resumen.
    q(`update "Curso" set "nivelId"=(select id from "Nivel" where nombre='Kids') where id='${P}-curso'`);
    await p.goto(`${BASE}/dashboard`);
    await p.getByText("Composición por nivel").waitFor();
    await p.waitForTimeout(700);
    ok("resumen: un nivel desactivado sin alumnos no aparece", (await p.textContent("body")).includes(NOMBRE), false);

    // 10. Borrar: deshabilitado con cursos; con la confirmación, sin cursos, lo elimina.
    q(`update "Curso" set "nivelId"='${idNivel}' where id='${P}-curso-multi'`);
    await p.goto(`${BASE}/niveles`);
    await fila(p, NOMBRE).waitFor();
    ok("borrar: con cursos el botón está deshabilitado", await fila(p, NOMBRE).getByTitle("Borrar nivel").isDisabled(), true);
    q(`update "Curso" set "nivelId"=(select id from "Nivel" where nombre='Kids') where id='${P}-curso-multi'`);
    await p.reload();
    await fila(p, NOMBRE).waitFor();
    ok("borrar: sin cursos el botón se habilita", await fila(p, NOMBRE).getByTitle("Borrar nivel").isDisabled(), false);
    await fila(p, NOMBRE).getByTitle("Borrar nivel").click();
    await p.getByRole("button", { name: "Sí, borrar", exact: true }).click();
    await p.waitForTimeout(900);
    ok("borrar: ya no está en la lista", await fila(p, NOMBRE).count(), 0);
    ok("borrar: ya no está en la base", q(`select count(*) from "Nivel" where nombre='${NOMBRE}'`), 0);

    // 11. Si la lista de niveles no carga, el panel "Composición por nivel" del Resumen lo dice (no queda en blanco).
    const caido = await nuevaPagina("admin");
    await caido.context().route("**/api/niveles", (r) => r.abort());
    await caido.goto(`${BASE}/dashboard`);
    await caido.getByText("No se pudieron cargar los niveles").waitFor({ timeout: 30000 }).catch(() => undefined);
    ok("resumen: si la lista de niveles no carga, el panel lo avisa", await caido.getByText("No se pudieron cargar los niveles").count(), 1);
    await caido.context().close();
  } catch (error) {
    ok("sin excepciones", String(error).split("\n")[0], "ninguna");
  } finally {
    // Deja todo como estaba, aunque la prueba haya fallado a mitad de camino.
    q(`update "Curso" set "nivelId"=(select id from "Nivel" where nombre='Kids') where id in ('${P}-curso','${P}-curso-multi')`);
    q(`delete from "Nivel" where nombre ilike 'pruebaav%'`);
    await b.close();
  }
})();
