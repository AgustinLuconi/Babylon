#!/usr/bin/env node
// Sugiere la etiqueta `// cubre: …` de las pruebas que todavía no la tienen (o de todas con --todas), mirando lo que cada una usa:
// los módulos que importa, las rutas de la API que llama y las pantallas que abre. Es solo una SUGERENCIA para revisar: lo que
// una prueba ejercita de verdad lo decide quien la escribe (el ayudante `crearMundo` crea alumnos y cursos en casi todas, por
// eso no se cuenta). Uso: node pruebas/bin/sugerir-etiquetas.mjs [--todas]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AREAS_DE_MODULO } from "./seleccion.mjs";
import { RAIZ, listarPruebas } from "./pruebas-disponibles.mjs";

// Primer tramo de una ruta de la API → áreas.
const AREAS_DE_RUTA = {
  auth: ["usuarios", "sesiones"], alumnos: ["alumnos"], cursos: ["cursos"], niveles: ["niveles"], cuotas: ["cuotas"],
  asistencia: ["asistencia"], calificaciones: ["calificaciones"], observaciones: ["observaciones"], chats: ["chats"],
  notificaciones: ["notificaciones"], automatizaciones: ["automatizaciones"], whatsapp: ["whatsapp"], ciclos: ["ciclos"],
  padres: ["padres"], profesores: ["profesores"], documentos: ["documentos"], reportes: ["reportes"],
  configuracion: ["configuracion"], "tiempo-real": ["tiempo-real"],
};
// Pantalla del client → áreas.
const AREAS_DE_PANTALLA = {
  alumnos: ["alumnos"], cuotas: ["cuotas"], "cursos-todos": ["cursos"], cursos: ["cursos"], niveles: ["niveles"], chats: ["chats"],
  chat: ["chats"], asistencia: ["asistencia"], calificaciones: ["calificaciones"], observaciones: ["observaciones"],
  reportes: ["reportes"], usuarios: ["usuarios"], profesores: ["profesores"], configuracion: ["configuracion"],
  notificaciones: ["notificaciones"], "mis-hijos": ["alumnos"], "mi-cuenta": ["sesiones"], dashboard: ["reportes"], login: ["sesiones"],
  ciclos: ["ciclos"],
};

const todas = process.argv.includes("--todas");
for (const p of listarPruebas()) {
  if (p.areas && !todas) continue;
  const texto = readFileSync(join(RAIZ, p.archivo), "utf8");
  const areas = new Set();
  for (const m of texto.matchAll(/modules\/([a-z]+)\//g)) (AREAS_DE_MODULO[m[1]] ?? []).forEach((a) => areas.add(a));
  for (const m of texto.matchAll(/\/api\/([a-z-]+)/g)) (AREAS_DE_RUTA[m[1]] ?? []).forEach((a) => areas.add(a));
  if (p.tipo === "recorrido") for (const m of texto.matchAll(/BASE\}\/([a-z-]+)/g)) (AREAS_DE_PANTALLA[m[1]] ?? []).forEach((a) => areas.add(a));
  const cabecera = texto.split("\n").find((l) => l.startsWith("//") && !/cubre:/.test(l))?.replace(/^\/\/\s*/, "") ?? "";
  console.log(`${p.nombre} | ${[...areas].sort().join(", ") || "—"} | ${cabecera.slice(0, 130)}`);
}
