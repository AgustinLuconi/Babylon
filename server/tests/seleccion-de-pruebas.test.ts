import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
// @ts-expect-error: módulos .mjs de las herramientas de pruebas (sin tipos)
import { AREAS, AREAS_DE_FEATURE, AREAS_DE_MODULO, activaciones, leerEtiqueta, seleccionar } from "../../pruebas/bin/seleccion.mjs";
// @ts-expect-error: módulo .mjs de las herramientas de pruebas (sin tipos)
import { RAIZ, listarPruebas } from "../../pruebas/bin/pruebas-disponibles.mjs";

// El selector de pruebas (`bateria.sh --cambios`): qué corre según lo que cambió. Esta prueba también impide que se desactualice:
// falla si aparece un módulo sin tabla, una prueba sin etiqueta o con un área que no existe, o una prueba que la batería nunca corre.

const pruebas = listarPruebas() as { nombre: string; tipo: string; areas: string[] | null }[];

describe("etiquetas de las pruebas", () => {
  test("hay pruebas de las dos clases", () => {
    assert.ok(pruebas.some((p) => p.tipo === "script") && pruebas.some((p) => p.tipo === "recorrido"));
  });
  test("todas las pruebas declaran qué cubren (`// cubre: …` en las primeras líneas)", () => {
    assert.deepEqual(pruebas.filter((p) => !p.areas || p.areas.length === 0).map((p) => p.nombre), []);
  });
  test("ninguna etiqueta usa un área que no existe en el vocabulario", () => {
    const mal = pruebas.flatMap((p) => (p.areas ?? []).filter((a) => !AREAS.includes(a)).map((a) => `${p.nombre}: ${a}`));
    assert.deepEqual(mal, []);
  });
  test("la batería completa corre todas las pruebas (ninguna queda afuera sin que nadie lo note)", () => {
    const bateria = readFileSync(join(RAIZ, "pruebas", "bin", "bateria.sh"), "utf8");
    const afuera = pruebas.filter((p) => p.tipo === "script" && !new RegExp(`(^|[\\s/])${p.nombre}([\\s;.]|$)`, "m").test(bateria));
    assert.deepEqual(afuera.map((p) => p.nombre), []);
  });
});

describe("cada carpeta de módulo y de feature tiene su tabla de áreas", () => {
  test("módulos del servidor", () => {
    const carpetas = readdirSync(join(RAIZ, "server", "src", "modules"));
    assert.deepEqual(carpetas.filter((c) => !AREAS_DE_MODULO[c]), []);
  });
  test("features del client", () => {
    const carpetas = readdirSync(join(RAIZ, "client", "src", "features"));
    assert.deepEqual(carpetas.filter((c) => !AREAS_DE_FEATURE[c]), []);
  });
  test("las áreas de las tablas existen en el vocabulario", () => {
    const usadas = [...Object.values(AREAS_DE_MODULO), ...Object.values(AREAS_DE_FEATURE)].flat() as string[];
    assert.deepEqual(usadas.filter((a) => !AREAS.includes(a)), []);
  });
});

describe("leerEtiqueta", () => {
  test("lee las áreas, sin importar los espacios", () => assert.deepEqual(leerEtiqueta("// cubre:  alumnos ,cursos\nresto"), ["alumnos", "cursos"]));
  test("la encuentra aunque no sea la primera línea (pero sí en las primeras)", () => assert.deepEqual(leerEtiqueta("// Algo\n// cubre: chats\n"), ["chats"]));
  test("sin etiqueta devuelve null", () => assert.equal(leerEtiqueta("// Algo\nconst a = 1;\n"), null));
  test("una etiqueta lejos del comienzo no cuenta", () => assert.equal(leerEtiqueta("1\n2\n3\n4\n5\n6\n// cubre: chats\n"), null));
});

describe("qué activa cada archivo cambiado", () => {
  const caso = (ruta: string) => activaciones(ruta);
  test("un módulo del servidor activa sus áreas", () => assert.deepEqual(caso("server/src/modules/niveles/nivel.service.ts").areas, ["niveles"]));
  test("las cuentas activan usuarios y sesiones", () => assert.deepEqual(caso("server/src/modules/usuarios/usuario.service.ts").areas, ["usuarios", "sesiones"]));
  test("un archivo de rutas suma el área rutas", () => assert.deepEqual(caso("server/src/modules/cuotas/cuota.routes.ts").areas, ["cuotas", "rutas"]));
  test("una feature del client activa sus áreas", () => assert.deepEqual(caso("client/src/features/cuotas/pages/CuotasPage.tsx").areas, ["cuotas"]));
  test("el menú lateral activa el área menu", () => assert.deepEqual(caso("client/src/core/components/layout/AppLayout.tsx").areas, ["menu"]));
  test("lo compartido activa TODO", () => {
    for (const ruta of ["server/src/container.ts", "server/src/core/eventos.ts", "server/prisma/schema.prisma", "server/prisma/migrations/x/migration.sql", "client/src/index.css", "client/src/core/lib/apiClient.ts", "pruebas/bin/bateria.sh", "server/scripts/_mundo-avisos.ts"]) {
      assert.equal(caso(ruta).todo, true, ruta);
    }
  });
  test("lo que no se reconoce activa TODO y se marca como desconocido", () => {
    const a = caso("algo-que-no-existe/archivo.ts");
    assert.equal(a.todo && a.desconocido, true);
  });
  test("un módulo nuevo sin tabla activa TODO y se marca como desconocido", () => {
    const a = caso("server/src/modules/modulo-nuevo/x.ts");
    assert.equal(a.todo && a.desconocido, true);
  });
  test("documentación e infraestructura no activan nada", () => {
    for (const ruta of ["CLAUDE.md", "docs/despliegue.md", "deploy/deploy.sh", ".github/workflows/imagenes.yml", "server/Dockerfile", "client/Caddyfile", ".superpowers/x"]) {
      assert.equal(caso(ruta).nada, true, ruta);
    }
  });
  test("una prueba que cambia se corre a sí misma", () => {
    assert.equal(caso("server/scripts/_niveles-http.ts").prueba, "_niveles-http");
    assert.equal(caso("pruebas/recorridos/e2e-niveles.js").prueba, "e2e-niveles");
  });
  test("las pruebas puras no activan pruebas de la batería (se corren siempre)", () => assert.equal(caso("server/tests/niveles.test.ts").nada, true));
});

describe("seleccionar", () => {
  const catalogo = [
    { nombre: "_a", tipo: "script", areas: ["alumnos"] },
    { nombre: "_b", tipo: "script", areas: ["cuotas", "alumnos"] },
    { nombre: "_c", tipo: "script", areas: ["chats"] },
    { nombre: "e2e-d", tipo: "recorrido", areas: ["menu"] },
  ];
  test("elige las pruebas que cubren alguna área activada", () => {
    const r = seleccionar({ archivos: ["server/src/modules/alumnos/alumno.service.ts"], pruebas: catalogo });
    assert.equal(r.modo, "seleccion");
    assert.deepEqual(r.nombres, ["_a", "_b"]);
  });
  test("varios archivos suman áreas", () => {
    const r = seleccionar({ archivos: ["server/src/modules/chats/chat.service.ts", "client/src/core/components/layout/AppLayout.tsx"], pruebas: catalogo });
    assert.deepEqual(r.nombres, ["_c", "e2e-d"]);
  });
  test("algo compartido corre todo", () => {
    const r = seleccionar({ archivos: ["server/src/modules/chats/chat.service.ts", "server/src/container.ts"], pruebas: catalogo });
    assert.equal(r.modo, "todo");
    assert.equal(r.nombres.length, 4);
  });
  test("solo documentación no corre nada", () => {
    const r = seleccionar({ archivos: ["docs/x.md", "CLAUDE.md"], pruebas: catalogo });
    assert.equal(r.modo, "nada");
    assert.deepEqual(r.nombres, []);
  });
  test("sin archivos cambiados no corre nada", () => assert.equal(seleccionar({ archivos: [], pruebas: catalogo }).modo, "nada"));
  test("una prueba modificada se corre aunque no active áreas", () => {
    const r = seleccionar({ archivos: ["server/scripts/_c.ts"], pruebas: catalogo });
    assert.deepEqual(r.nombres, ["_c"]);
  });
  test("avisa del cliente solo si cambió algo del client", () => {
    assert.equal(seleccionar({ archivos: ["server/src/modules/chats/chat.service.ts"], pruebas: catalogo }).cliente, false);
    assert.equal(seleccionar({ archivos: ["client/src/features/chats/x.tsx"], pruebas: catalogo }).cliente, true);
  });
});
