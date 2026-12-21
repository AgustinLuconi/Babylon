import { pesos } from "../acciones/accion.instituto.reglas";
import { MESES, normalizar } from "./agente.formato";

// Reglas puras con las que el asistente arma las propuestas de secretaría y administración (tanda A3): leer lo que dijo la persona
// («Tomás: octubre, noviembre; Luna: todas») y escribir el resumen que se muestra antes de confirmar. Los montos nunca salen de acá:
// vienen de las cuotas del sistema. Con tabla en server/tests/acciones-instituto.test.ts.

const lista = (xs: string[], conjuncion = "y") => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} ${conjuncion} ${xs.at(-1)}`);

export interface EntradaDeCobro {
  alumno: string;
  meses: string;
}

// «Tomás: octubre, noviembre; Luna: todas» → una entrada por alumno. Sin «:» se lee igual lo que escribió el modelo («Tomás octubre y
// noviembre», «Tomás, octubre», «Tomás octubre $99999»): las palabras del final que son meses, «todas», relleno o importes son los meses y
// lo de adelante es el alumno. Solo el alumno queda con meses "" (se le pregunta qué meses).
export function separarCobro(texto: string): EntradaDeCobro[] {
  return texto
    .split(/[;\n]/)
    .map((parte) => parte.trim())
    .filter(Boolean)
    .map((parte) => {
      const i = parte.indexOf(":");
      return i < 0 ? separarSinDosPuntos(parte) : { alumno: parte.slice(0, i).trim(), meses: parte.slice(i + 1).trim() };
    })
    .filter((e) => e.alumno !== "");
}

const esImporte = (p: string) => /^\$/.test(p) || /^\d[\d.,]{2,}$/.test(p);

function separarSinDosPuntos(parte: string): EntradaDeCobro {
  const palabras = parte.split(/\s+/).filter(Boolean);
  const dePedido = (original: string) => {
    const p = normalizar(original).replace(/[,.;]+$/g, "");
    if (p === "") return true; // una coma suelta
    return esImporte(original.replace(/[,;]+$/g, "")) || PALABRAS_DE_TODAS.has(p) || RELLENO.has(p) || mesDe(p) !== null;
  };
  // Se recorre desde el final; la primera palabra nunca es de los meses (siempre queda algo como nombre).
  let corte = palabras.length;
  while (corte > 1 && dePedido(palabras[corte - 1]!)) corte--;
  // «y», «de»… pegados al nombre no son del nombre.
  while (corte > 1 && RELLENO.has(normalizar(palabras[corte - 1]!))) corte--;
  const alumno = palabras.slice(0, corte).join(" ").replace(/[,\s]+$/g, "").trim();
  return { alumno, meses: palabras.slice(corte).join(" ").trim() };
}

export interface MesesPedidos {
  // «todas», «lo que debe»: todas las vencidas.
  todas: boolean;
  meses: number[];
  // Lo que no se pudo leer como mes (se le pregunta a la persona).
  noEntendi: string[];
}

const PALABRAS_DE_TODAS = new Set(["todas", "todo", "debe", "vencidas", "vencida", "adeuda", "deuda"]);
const RELLENO = new Set(["de", "del", "la", "las", "el", "los", "mes", "meses", "cuota", "cuotas", "y", "e", "al", "a"]);
const NOMBRES_DE_MES = [...MESES.map((m) => normalizar(m)), "setiembre"];

// Un mes por nombre («octubre»), abreviado («oct») o por número del 1 al 12. Los importes («$35.000», «35000») se ignoran: el monto
// sale siempre del sistema.
function mesDe(palabra: string): number | null {
  if (/^\d{1,2}$/.test(palabra)) {
    const n = Number(palabra);
    return n >= 1 && n <= 12 ? n : null;
  }
  if (palabra.length < 3) return null;
  const i = NOMBRES_DE_MES.findIndex((m) => m.startsWith(palabra));
  return i < 0 ? null : (i === 12 ? 8 : i) + 1;
}

export function leerMeses(texto: string): MesesPedidos {
  const resultado: MesesPedidos = { todas: false, meses: [], noEntendi: [] };
  for (const token of texto.split(/[,;/]/)) {
    // Los importes («$35.000», «40000») se sacan: no cuentan como mes ni como palabra desconocida.
    const limpio = normalizar(token).replace(/\$\s*[\d.,]*/g, " ").replace(/\d[\d.,]{2,}/g, " ").trim();
    if (limpio === "") continue;
    const palabras = limpio.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (palabras.some((p) => PALABRAS_DE_TODAS.has(p))) {
      resultado.todas = true;
      continue;
    }
    for (const palabra of palabras) {
      if (RELLENO.has(palabra)) continue;
      const mes = mesDe(palabra);
      if (mes === null) resultado.noEntendi.push(palabra);
      else if (!resultado.meses.includes(mes)) resultado.meses.push(mes);
    }
  }
  return resultado;
}

export const nombreDeMes = (mes: number): string => MESES[mes - 1] ?? String(mes);

export interface FilaDeResumenDeCobro {
  nombre: string;
  cuotas: { mes: number; monto: number }[];
}

export function totalDeCobro(filas: FilaDeResumenDeCobro[]): number {
  return filas.reduce((suma, f) => suma + f.cuotas.reduce((s, c) => s + c.monto, 0), 0);
}

export function resumenDeCobro(medio: string, filas: FilaDeResumenDeCobro[]): string {
  return [
    `Registrar cobro — ${medio}, hoy:`,
    ...filas.map((f) => `${f.nombre}: ${f.cuotas.map((c) => `${nombreDeMes(c.mes)} ${pesos(c.monto)}`).join(", ")}`),
    `Total: ${pesos(totalDeCobro(filas))}`,
  ].join("\n");
}

export type EstadoDeCuentaDelResponsable = "activa" | "inactiva" | "sin-cuenta";

export function resumenDeMensajeAFamilia(responsable: string, alumnos: string[], texto: string, cuenta: EstadoDeCuentaDelResponsable): string {
  return [
    `Mensaje a ${responsable}${alumnos.length > 0 ? ` (responsable de ${lista(alumnos)})` : ""}:`,
    `«${texto}»`,
    ...(cuenta === "sin-cuenta" ? ["Todavía no entró al sistema: lo va a ver cuando tenga cuenta."] : cuenta === "inactiva" ? ["Su cuenta está desactivada."] : []),
  ].join("\n");
}

export const resumenDeObservacionDelInstituto = (alumno: string, categoria: string, texto: string) => `Escribir una observación para ${alumno} (${categoria}):\n«${texto}»\nLa familia la ve en la app.`;

export function resumenDeInscripcion(d: { alumno: string; curso: string; anio: number; responsable: string; vinculo: string; conDescuento: boolean; cuotaDelMes: string | null }): string {
  return [
    `Inscribir a ${d.alumno} en ${d.curso} (ciclo ${d.anio})`,
    `Responsable: ${d.responsable} (${d.vinculo})`,
    ...(d.conDescuento ? ["Tiene 10% de descuento por hermanos."] : []),
    ...(d.cuotaDelMes ? [`Se genera la cuota de ${d.cuotaDelMes}.`] : []),
  ].join("\n");
}

// «¿Tomás Pérez de Kids 1 o Tomás Gómez de Teens A2?»: para distinguir a dos alumnos con el mismo nombre.
export function preguntaDeAlumnos(alumnos: { nombre: string; apellido: string; curso?: string | null }[]): string {
  const mostrados = alumnos.slice(0, 4).map((a) => `${a.nombre.trim()} ${a.apellido.trim()}${a.curso ? ` de ${a.curso}` : ""}`);
  return `¿${lista(mostrados, "o")}${alumnos.length > 4 ? " u otro" : ""}?`;
}
