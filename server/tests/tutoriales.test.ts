// cubre: agente, tutoriales
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, test } from "node:test";
import { RUTAS_PERMITIDAS } from "../../client/src/features/agente/rutasPermitidas";
import { TUTORIALES, bienvenidaDelRol, idsDeTutorialesDelRol, tutorialesDelRol, type RolDeTutorial } from "../../client/src/features/tutoriales/catalogo";
import { esTutorialDelRol, explicacionesDeTutoriales, idsDeTutoriales, respuestaDeTutorial, TUTORIALES_POR_ROL } from "../src/modules/agente/agente.tutoriales";
import { EXPLICACIONES_DE_TUTORIALES } from "../src/modules/agente/agente.tutoriales.explicaciones";

const ROLES: RolDeTutorial[] = ["admin", "secretario", "profesor", "padre"];
const RAIZ_CLIENTE = resolve(__dirname, "../../client/src");

// Todo el código del cliente, para comprobar que cada elemento que señala un tutorial existe de verdad en alguna pantalla.
function fuentes(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return fuentes(ruta);
    return /\.(tsx|ts)$/.test(nombre) && !ruta.endsWith(join("tutoriales", "catalogo.ts")) ? [readFileSync(ruta, "utf8")] : [];
  });
}
const CODIGO = fuentes(RAIZ_CLIENTE).join("\n");
// `data-tour="x"`, `tour="x"` o una condición: `data-tour={cond ? "x" : undefined}`.
const marcado = (tour: string) => new RegExp(`tour=(\\{[^}]*)?"${tour.replace(".", "\\.")}"`).test(CODIGO);

// Los únicos elementos que un tutorial pide apretar: botones que ABREN algo. Nunca uno que guarde, cree, envíe o publique.
const BOTONES_QUE_ABREN = new Set(["calificaciones.nueva-evaluacion", "cuotas.registrar", "alumnos.ver-legajo", "usuarios.crear", "config.agregar-pausa"]);

describe("tutoriales guiados: catálogo", () => {
  test("los ids del servidor y los del cliente coinciden, rol por rol", () => {
    for (const rol of ROLES) assert.deepEqual([...idsDeTutoriales(rol)].sort(), [...idsDeTutorialesDelRol(rol)].sort(), rol);
  });

  test("sin ids repetidos, cada tutorial tiene rol y texto, y cada rol tiene su bienvenida", () => {
    const ids = TUTORIALES.map((t) => t.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const t of TUTORIALES) {
      assert.ok(t.roles.length > 0, t.id);
      assert.ok(t.titulo && t.descripcion && t.pasos.length > 0, t.id);
      for (const p of t.pasos) assert.ok(p.titulo.trim() && p.texto.trim(), `${t.id}: paso sin texto`);
    }
    for (const rol of ROLES) assert.ok(bienvenidaDelRol(rol), `bienvenida de ${rol}`);
    for (const rol of ROLES) assert.ok(TUTORIALES_POR_ROL[rol].every((t) => t.que.trim()), rol);
  });

  test("cada tutorial arranca en una pantalla a la que su rol puede entrar", () => {
    for (const t of TUTORIALES.filter((x) => !x.bienvenida))
      for (const rol of t.roles) assert.ok((RUTAS_PERMITIDAS[rol] as readonly string[]).includes(t.ruta), `${t.id} (${rol}): ${t.ruta}`);
  });

  test("cada elemento que señala un paso está marcado con data-tour en alguna pantalla", () => {
    for (const t of TUTORIALES)
      for (const p of t.pasos) {
        if (!p.tour) continue;
        assert.match(p.tour, /^[a-z-]+\.[a-z-]+$/, `${t.id}: ${p.tour}`);
        assert.ok(marcado(p.tour), `${t.id}: nadie marca data-tour="${p.tour}"`);
      }
  });

  test("los tutoriales nunca guardan: solo se pide apretar botones que abren algo", () => {
    for (const t of TUTORIALES)
      for (const p of t.pasos) if (p.pideClic) assert.ok(p.tour && BOTONES_QUE_ABREN.has(p.tour), `${t.id}: pide apretar ${p.tour}`);
  });

  test("un paso dentro de una ventana va después de un paso que pide abrirla", () => {
    for (const t of TUTORIALES) {
      const primeroEnModal = t.pasos.findIndex((p) => p.enModal);
      if (primeroEnModal === -1) continue;
      assert.ok(t.pasos.slice(0, primeroEnModal).some((p) => p.pideClic), `${t.id}: ventana sin paso que la abra`);
    }
  });

  test("lo que se ofrece desde el menú Ayuda no incluye la bienvenida", () => {
    for (const rol of ROLES) assert.ok(tutorialesDelRol(rol).every((t) => !t.bienvenida), rol);
  });
});

describe("tutoriales guiados: herramienta del asistente", () => {
  test("solo vale un tutorial del rol que pregunta", () => {
    assert.ok(esTutorialDelRol("profesor", "tomar-asistencia"));
    assert.ok(!esTutorialDelRol("profesor", "registrar-pago"));
    assert.ok(!esTutorialDelRol("padre", "configurar-cuota"));
    assert.ok(esTutorialDelRol("admin", "ver-reportes"));
    assert.ok(!esTutorialDelRol("secretario", "ver-reportes"));
    for (const raro of ["bienvenida-admin", "constructor", "__proto__", "", null, undefined, 3, ["registrar-pago"]]) assert.ok(!esTutorialDelRol("admin", raro), String(raro));
  });
});

describe("lo que responde el asistente al abrir un tutorial", () => {
  test("la copia del servidor es la del catálogo del cliente (si falla: pnpm exec tsx scripts/generar-explicaciones-de-tutoriales.ts)", () => {
    assert.deepEqual(EXPLICACIONES_DE_TUTORIALES, explicacionesDeTutoriales(TUTORIALES));
  });
  test("cada tutorial que el asistente ofrece tiene su texto; los de las familias, también el de quien estudia solo", () => {
    for (const rol of ROLES)
      for (const id of idsDeTutoriales(rol)) {
        const e = EXPLICACIONES_DE_TUTORIALES[id];
        assert.ok(e && e.enElChat.trim().length > 40, id);
        if (rol === "padre") assert.ok((e.enElChatPropio ?? "").trim().length > 40, `${id} sin enElChatPropio`);
        for (const t of [e.enElChat, e.enElChatPropio ?? ""]) assert.doesNotMatch(t, /tutorial/i, id);
      }
  });
  test("arranca diciendo qué tutorial abrió y elige la versión de quien estudia solo", () => {
    const e = { titulo: "Ver las notas", enElChat: "Entrá a Calificaciones.", enElChatPropio: "Entrá a Mis notas." };
    assert.equal(respuestaDeTutorial(e, false), "Te abrí el tutorial «Ver las notas». En resumen: Entrá a Calificaciones.");
    assert.equal(respuestaDeTutorial(e, true), "Te abrí el tutorial «Ver las notas». En resumen: Entrá a Mis notas.");
    assert.equal(respuestaDeTutorial({ titulo: "Publicar notas", enElChat: "Entrá a Calificaciones." }, true), "Te abrí el tutorial «Publicar notas». En resumen: Entrá a Calificaciones.");
  });
});
