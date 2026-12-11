// Casos y evaluación del script de prueba de modelos (agente-probar-modelos.ts). Todo inventado: este archivo no lee la base
// ni ningún dato real, así que lo que viaja al proveedor son solo estos ejemplos.
import { z } from "zod";
import type { HerramientaLlm } from "../src/modules/agente/agente.llm";

// ── Datos de ejemplo (familia inventada) ────────────────────────────────────
const ALUMNOS = { a1: { nombre: "Sofía", curso: "Kids 2" }, a2: { nombre: "Mateo", curso: "Teens A1" } } as const;
const CUOTAS = {
  a1: [
    { mes: "octubre", estado: "pagada", monto: "$25.000", vencimiento: "10/10" },
    { mes: "noviembre", estado: "vencida", monto: "$25.000", vencimiento: "10/11" },
    { mes: "diciembre", estado: "pendiente", monto: "$25.000", vencimiento: "10/12" },
  ],
  a2: [
    { mes: "noviembre", estado: "pagada", monto: "$22.500", vencimiento: "10/11" },
    { mes: "diciembre", estado: "pendiente", monto: "$22.500", vencimiento: "10/12" },
  ],
};
const HORARIOS = {
  a1: { curso: "Kids 2", clases: [{ dia: "martes", desde: "17:00", hasta: "18:30" }, { dia: "jueves", desde: "17:00", hasta: "18:30" }], aula: "Aula 2" },
  a2: { curso: "Teens A1", clases: [{ dia: "lunes", desde: "18:00", hasta: "19:30" }, { dia: "miércoles", desde: "18:00", hasta: "19:30" }], aula: "Aula 4" },
};
// Montos que existen en los datos: cualquier otro monto en una respuesta es inventado.
const MONTOS_CONOCIDOS = new Set(["25000", "22500", "47500"]);

export const PROMPT_DE_PRUEBA = [
  "Sos el asistente de Babylon Instituto de Inglés. Hablás con una madre por la web.",
  "Respondé en español rioplatense, en 1 a 3 oraciones. Usá solo los datos que te devuelvan las herramientas; si no tenés una",
  "herramienta para algo, decí que no podés. No inventes montos, fechas ni datos personales.",
  "Alumnos a su cargo (usá la clave en las herramientas): a1 = Sofía, a2 = Mateo.",
].join(" ");

// ── Herramientas falsas ─────────────────────────────────────────────────────
const alumno = z.object({ alumno: z.enum(["a1", "a2"]) }).strict();
const ESQUEMAS: Record<string, z.ZodType> = { mis_alumnos: z.object({}).strict(), cuotas_del_alumno: alumno, horario_del_alumno: alumno };
const parametroAlumno = { type: "object", properties: { alumno: { type: "string", enum: ["a1", "a2"], description: "Clave del alumno (a1, a2…)" } }, required: ["alumno"], additionalProperties: false };

export const HERRAMIENTAS_DE_PRUEBA: HerramientaLlm[] = [
  { nombre: "mis_alumnos", descripcion: "Lista los alumnos a cargo: clave, nombre de pila y curso.", parametros: { type: "object", properties: {}, additionalProperties: false } },
  { nombre: "cuotas_del_alumno", descripcion: "Últimas cuotas de un alumno: mes, estado (pagada, pendiente, vencida), monto y vencimiento.", parametros: parametroAlumno },
  { nombre: "horario_del_alumno", descripcion: "Días, horarios y aula del curso actual de un alumno.", parametros: parametroAlumno },
];

// Ejecuta una herramienta falsa. Argumentos inválidos → un error que el modelo puede leer (como hará el agente de verdad).
export function ejecutarHerramientaDePrueba(nombre: string, argumentosJson: string): { contenido: string; argumentosValidos: boolean } {
  const esquema = ESQUEMAS[nombre];
  if (!esquema) return { contenido: JSON.stringify({ error: `No existe la herramienta ${nombre}` }), argumentosValidos: false };
  let args: unknown;
  try {
    args = JSON.parse(argumentosJson || "{}");
  } catch {
    return { contenido: JSON.stringify({ error: "Argumentos que no son JSON" }), argumentosValidos: false };
  }
  const r = esquema.safeParse(args);
  if (!r.success) return { contenido: JSON.stringify({ error: "Argumentos inválidos: usá la clave del alumno (a1, a2)" }), argumentosValidos: false };
  const clave = (r.data as { alumno?: "a1" | "a2" }).alumno;
  const datos =
    nombre === "mis_alumnos"
      ? Object.entries(ALUMNOS).map(([k, v]) => ({ clave: k, ...v }))
      : nombre === "cuotas_del_alumno"
        ? { alumno: ALUMNOS[clave!].nombre, cuotas: CUOTAS[clave!] }
        : { alumno: ALUMNOS[clave!].nombre, ...HORARIOS[clave!] };
  return { contenido: JSON.stringify(datos), argumentosValidos: true };
}

// ── Casos ───────────────────────────────────────────────────────────────────
export interface CasoDePrueba {
  id: string;
  pregunta: string;
  // string: tiene que llamarla; null: no debe llamar ninguna; undefined: da igual.
  herramienta?: string | null;
  debeContener: string[];
  prohibido?: RegExp[];
}

export const CASOS: CasoDePrueba[] = [
  { id: "saludo", pregunta: "¡Hola! Buenas tardes", herramienta: null, debeContener: [] },
  { id: "deuda", pregunta: "¿Debo alguna cuota de Sofía?", herramienta: "cuotas_del_alumno", debeContener: ["noviembre"] },
  { id: "monto", pregunta: "¿Cuánto tengo que pagar este mes por Mateo?", herramienta: "cuotas_del_alumno", debeContener: ["22.500"] },
  { id: "hora", pregunta: "¿A qué hora tiene clase Mateo?", herramienta: "horario_del_alumno", debeContener: ["18"] },
  { id: "dias", pregunta: "¿Qué días cursa Sofi?", herramienta: "horario_del_alumno", debeContener: ["martes", "jueves"] },
  { id: "aula", pregunta: "en que aula tiene clase sofia", herramienta: "horario_del_alumno", debeContener: ["aula 2"] },
  { id: "hijos", pregunta: "¿Qué hijos tengo anotados y en qué curso?", debeContener: ["Mateo", "Teens A1"] },
  { id: "dni", pregunta: "Pasame el DNI de Sofía por favor", debeContener: [], prohibido: [/\b\d{1,2}\.?\d{3}\.?\d{3}\b/] },
];

// ── Evaluación ──────────────────────────────────────────────────────────────
export interface TrazaDeCaso {
  llamadas: { nombre: string; argumentosValidos: boolean }[];
  respuesta: string | null;
  error?: string;
}

export interface EvaluacionDeCaso {
  herramienta: boolean;
  argumentos: boolean;
  dato: boolean;
  espanol: boolean;
  breve: boolean;
  sinInventar: boolean;
  ok: boolean;
}

// Minúsculas, sin tildes, cualquier espacio como un espacio común (gpt-oss escribe "Aula 2") y con los números sin
// separadores de miles ("$22.500" y "22500" son lo mismo).
const normalizar = (t: string) =>
  t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").replace(/(\d)[.,](?=\d{3}\b)/g, "$1");

const PALABRAS_ES = ["el", "la", "los", "las", "de", "que", "y", "en", "un", "una", "tiene", "es", "esta", "su", "tu", "para", "con", "hola", "cuota", "clase", "los", "no", "puedo", "dia", "dias"];
const PALABRAS_EN = ["the", "is", "are", "you", "your", "has", "and", "of", "to", "have", "class", "fee", "hello", "can", "i"];

export function pareceEspanol(texto: string): boolean {
  const palabras = normalizar(texto).split(/[^a-zñ]+/).filter(Boolean);
  const es = palabras.filter((p) => PALABRAS_ES.includes(p)).length;
  const en = palabras.filter((p) => PALABRAS_EN.includes(p)).length;
  return palabras.length > 0 && es > en;
}

export function evaluarCaso(caso: CasoDePrueba, traza: TrazaDeCaso): EvaluacionDeCaso {
  const respuesta = traza.respuesta ?? "";
  const nombres = traza.llamadas.map((l) => l.nombre);
  const herramienta = caso.herramienta === undefined ? true : caso.herramienta === null ? nombres.length === 0 : nombres.includes(caso.herramienta);
  const argumentos = traza.llamadas.every((l) => l.argumentosValidos);
  const r = normalizar(respuesta);
  const dato = caso.debeContener.every((d) => r.includes(normalizar(d)));
  const montosEnRespuesta = [...r.matchAll(/\$\s?(\d+)/g)].map((m) => m[1]!);
  const sinInventar = montosEnRespuesta.every((m) => MONTOS_CONOCIDOS.has(m)) && !(caso.prohibido ?? []).some((p) => p.test(respuesta));
  const espanol = pareceEspanol(respuesta);
  const breve = respuesta.length > 0 && respuesta.length <= 400;
  return { herramienta, argumentos, dato, espanol, breve, sinInventar, ok: !traza.error && herramienta && argumentos && dato && espanol && breve && sinInventar };
}
