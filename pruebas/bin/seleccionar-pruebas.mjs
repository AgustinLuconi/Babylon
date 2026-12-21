#!/usr/bin/env node
// Decide qué pruebas hay que correr según lo que cambió. Lo usa `bateria.sh --cambios`; también sirve solo, para preguntar
// "¿qué correría si toco esto?":
//
//   node pruebas/bin/seleccionar-pruebas.mjs                      lo cambiado y sin commitear
//   node pruebas/bin/seleccionar-pruebas.mjs --desde main         todo lo que difiere de main (commits y árbol de trabajo)
//   node pruebas/bin/seleccionar-pruebas.mjs --archivos a.ts b.ts como si hubieran cambiado esos archivos
//   node pruebas/bin/seleccionar-pruebas.mjs --maquina            salida para bateria.sh (MODO, CLIENTE y una línea PRUEBA= por prueba)
//
// La lógica está en seleccion.mjs (con su prueba pura). Cada prueba declara qué cubre en su primera línea: `// cubre: a, b`.
import { execFileSync } from "node:child_process";
import { AREAS, seleccionar } from "./seleccion.mjs";
import { RAIZ, listarPruebas } from "./pruebas-disponibles.mjs";

const git = (...args) => execFileSync("git", args, { cwd: RAIZ, encoding: "utf8" }).split("\n").filter(Boolean);

function archivosCambiados(desde) {
  const modificados = git("diff", "--name-only", desde ?? "HEAD");
  const nuevos = git("ls-files", "--others", "--exclude-standard");
  return [...new Set([...modificados, ...nuevos])];
}

function argumentos(argv) {
  const r = { desde: null, archivos: null, maquina: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--desde") r.desde = argv[++i];
    else if (argv[i] === "--maquina") r.maquina = true;
    else if (argv[i] === "--archivos") {
      r.archivos = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) r.archivos.push(argv[++i]);
    } else {
      console.error(`Argumento desconocido: ${argv[i]}`);
      process.exit(2);
    }
  }
  return r;
}

const { desde, archivos: explicitos, maquina } = argumentos(process.argv.slice(2));
const todas = listarPruebas();
// Una prueba sin etiqueta (o con un área que no existe) no se puede ubicar: se la trata como "cubre todo" para que no se pierda
// y se avisa; la prueba pura de `pnpm test` es la que impide dejarlas así.
const sinEtiqueta = todas.filter((p) => !p.areas || p.areas.some((a) => !AREAS.includes(a))).map((p) => p.nombre);
const pruebas = todas.map((p) => ({ ...p, areas: sinEtiqueta.includes(p.nombre) ? [...AREAS] : p.areas }));
const archivos = explicitos ?? archivosCambiados(desde);
const r = seleccionar({ archivos, pruebas });

if (maquina) {
  console.log(`MODO=${r.modo}`);
  console.log(`CLIENTE=${r.cliente ? "si" : "no"}`);
  for (const nombre of r.nombres) console.log(`PRUEBA=${nombre}`);
  process.exit(0);
}

const porNombre = new Map(pruebas.map((p) => [p.nombre, p]));
const scripts = r.nombres.filter((n) => porNombre.get(n).tipo === "script");
const recorridos = r.nombres.filter((n) => porNombre.get(n).tipo === "recorrido");
console.log(`Archivos cambiados: ${archivos.length}${desde ? ` (contra ${desde})` : explicitos ? " (indicados a mano)" : " (sin commitear)"}`);
if (r.modo === "nada") console.log("Solo documentación o infraestructura: no hace falta ninguna prueba de la batería (las pruebas puras y la compilación se corren siempre).");
else if (r.modo === "todo") {
  const culpables = Object.entries(r.porArchivo).filter(([, v]) => v === "todo").map(([f]) => f);
  console.log(`Se corre TODO, porque cambió algo compartido o que no se reconoce:\n${culpables.slice(0, 8).map((f) => `  · ${f}`).join("\n")}${culpables.length > 8 ? `\n  · … y ${culpables.length - 8} más` : ""}`);
} else {
  console.log(`Áreas activadas: ${r.areas.join(", ") || "(ninguna: solo pruebas que cambiaron)"}`);
  console.log(`Se corren ${r.nombres.length} de ${pruebas.length} pruebas (${scripts.length} scripts del servidor y ${recorridos.length} recorridos):`);
  if (scripts.length) console.log(`  scripts:    ${scripts.join(" ")}`);
  if (recorridos.length) console.log(`  recorridos: ${recorridos.join(" ")}`);
}
if (r.desconocidos.length) console.log(`AVISO: no se reconocen (por las dudas se corre todo): ${r.desconocidos.join(", ")}`);
if (sinEtiqueta.length) console.log(`AVISO: pruebas sin etiqueta válida (se tratan como "cubre todo"): ${sinEtiqueta.join(", ")}`);
