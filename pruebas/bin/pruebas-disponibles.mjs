// Las pruebas que hay en el repositorio, leídas del disco: los scripts del servidor (menos los ayudantes que usan todos) y los
// recorridos de navegador, cada uno con las áreas de su etiqueta `// cubre: …` (null si no la tiene).
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AYUDANTES, leerEtiqueta } from "./seleccion.mjs";

export const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function listarPruebas(raiz = RAIZ) {
  const pruebas = [];
  for (const archivo of readdirSync(join(raiz, "server", "scripts")).filter((f) => /^_.+\.ts$/.test(f))) {
    const nombre = archivo.replace(/\.ts$/, "");
    if (AYUDANTES.has(nombre)) continue;
    pruebas.push({ nombre, tipo: "script", archivo: `server/scripts/${archivo}`, areas: leerEtiqueta(readFileSync(join(raiz, "server", "scripts", archivo), "utf8")) });
  }
  for (const archivo of readdirSync(join(raiz, "pruebas", "recorridos")).filter((f) => /^e2e-.+\.js$/.test(f))) {
    pruebas.push({ nombre: archivo.replace(/\.js$/, ""), tipo: "recorrido", archivo: `pruebas/recorridos/${archivo}`, areas: leerEtiqueta(readFileSync(join(raiz, "pruebas", "recorridos", archivo), "utf8")) });
  }
  return pruebas;
}
