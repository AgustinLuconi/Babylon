import { z } from "zod";

// Lo que se lee del entorno para el cliente de modelos (variables LLM_* y <PROVEEDOR>_*). Nada de esto se guarda en la base ni
// se manda a las pantallas.

// Proveedores admitidos, todos llamados directo (FreeLLMAPI se descartó por privacidad: ver docs/agente-ia.md). Solo
// proveedores con un nivel gratuito real y clave de su consola oficial (ver §19 del diseño): Cerebras (prueba de 30 días) y
// Mistral (su plan gratis no incluye la API) quedaron afuera a propósito; DeepSeek y Qwen directo, por decisión.
export const NOMBRES_DE_PROVEEDOR = ["groq", "gemini", "openrouter", "zai"] as const;
export type ProveedorLlm = (typeof NOMBRES_DE_PROVEEDOR)[number];

// Direcciones OpenAI-compatibles de la documentación oficial de cada uno (verificadas el 2026-12-10).
export const PROVEEDORES_LLM: Record<ProveedorLlm, string> = {
  groq: "https://api.groq.com/openai/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/",
  openrouter: "https://openrouter.ai/api/v1",
  // La dirección general de la API (docs.z.ai, verificada el 2026-12-11), no la del GLM Coding Plan (/api/coding/paas/v4),
  // que sus condiciones limitan a las herramientas de programación admitidas.
  zai: "https://api.z.ai/api/paas/v4/",
};

export interface ConexionLlm {
  proveedor: ProveedorLlm;
  baseURL: string;
  apiKey: string;
  model: string;
}

// Cada eslabón de la cadena es un modelo: dos modelos del mismo proveedor (`GROQ_MODEL="a,b"`) son dos eslabones, cada uno
// con su propio cupo y su propio enfriamiento.
export type EsfuerzoDeRazonamiento = "low" | "medium" | "high";
export type EntornoLlm = { modo: "apagado" } | { modo: "fake" } | { modo: "fallback"; cadena: ConexionLlm[]; timeoutMs: number; esfuerzoGptOss: EsfuerzoDeRazonamiento };

// Un texto vacío o de puros espacios cuenta como "no vino".
const opcional = z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined), z.string().optional());

const esquema = z.object({
  NODE_ENV: opcional,
  LLM_MODE: opcional.pipe(z.enum(["fallback", "fake"], { message: "debe ser fallback o fake (o vacío)" }).optional()),
  LLM_TIMEOUT_MS: opcional.transform((v, ctx) => {
    if (v === undefined) return 12_000;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1_000 || n > 60_000) ctx.addIssue({ code: "custom", message: "debe ser un número entero de milisegundos entre 1000 y 60000" });
    return n;
  }),
  LLM_FALLBACK_ORDEN: opcional,
  // Cuánto razonan los gpt-oss de Groq antes de contestar: menos razonamiento es una respuesta más rápida (por defecto, low).
  LLM_GPT_OSS_ESFUERZO: opcional.pipe(z.enum(["low", "medium", "high"], { message: "debe ser low, medium o high (o vacío)" }).optional()),
  GROQ_API_KEY: opcional,
  GROQ_MODEL: opcional,
  GEMINI_API_KEY: opcional,
  GEMINI_MODEL: opcional,
  OPENROUTER_API_KEY: opcional,
  OPENROUTER_MODEL: opcional,
  ZAI_API_KEY: opcional,
  ZAI_MODEL: opcional,
});
type Leido = z.infer<typeof esquema>;

// Falla al arrancar si algo está mal cargado, con el nombre de la variable y nunca con su valor (puede ser una clave).
export function leerEntornoLlm(env: NodeJS.ProcessEnv = process.env): EntornoLlm {
  const r = esquema.safeParse(env);
  if (!r.success) fallar(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  const e = r.data;
  const errores: string[] = [];

  // Clave y modelo de cada proveedor directo van juntos, se usen o no: una a medias es un error de carga.
  for (const p of ["GROQ", "GEMINI", "OPENROUTER", "ZAI"] as const) {
    const clave = e[`${p}_API_KEY`];
    const modelo = e[`${p}_MODEL`];
    if (clave !== undefined && modelo === undefined) errores.push(`${p}_MODEL: falta (va junto con ${p}_API_KEY)`);
    if (modelo !== undefined && clave === undefined) errores.push(`${p}_API_KEY: falta (va junto con ${p}_MODEL)`);
  }
  if (e.LLM_FALLBACK_ORDEN !== undefined && e.LLM_MODE !== "fallback") errores.push("LLM_FALLBACK_ORDEN: solo se usa con LLM_MODE=fallback");
  if (e.LLM_MODE === "fake" && e.NODE_ENV === "production") errores.push("LLM_MODE: fake no se puede usar en producción");
  if (errores.length > 0) fallar(errores);

  switch (e.LLM_MODE) {
    case undefined:
      return { modo: "apagado" };
    case "fake":
      return { modo: "fake" };
    case "fallback":
      return { modo: "fallback", cadena: ordenDeRespaldo(e.LLM_FALLBACK_ORDEN).flatMap((p) => conexiones(p, e)), timeoutMs: e.LLM_TIMEOUT_MS, esfuerzoGptOss: e.LLM_GPT_OSS_ESFUERZO ?? "low" };
  }
}

function ordenDeRespaldo(texto: string | undefined): ProveedorLlm[] {
  const nombres = (texto ?? "").split(",").map((n) => n.trim()).filter((n) => n !== "");
  if (nombres.length === 0) fallar(["LLM_FALLBACK_ORDEN: falta (lista separada por comas, p. ej. groq,openrouter)"]);
  const errores: string[] = [];
  for (const n of nombres) {
    if (!(NOMBRES_DE_PROVEEDOR as readonly string[]).includes(n)) errores.push(`LLM_FALLBACK_ORDEN: "${n}" no es un proveedor admitido (${NOMBRES_DE_PROVEEDOR.join(", ")})`);
  }
  if (new Set(nombres).size !== nombres.length) errores.push("LLM_FALLBACK_ORDEN: un proveedor está repetido");
  if (errores.length > 0) fallar(errores);
  return nombres as ProveedorLlm[];
}

// Un eslabón por modelo de `<PROVEEDOR>_MODEL` (lista separada por comas), en ese orden y con la misma clave.
function conexiones(p: ProveedorLlm, e: Leido): ConexionLlm[] {
  const P = p.toUpperCase() as "GROQ" | "GEMINI" | "OPENROUTER" | "ZAI";
  const apiKey = e[`${P}_API_KEY`];
  const lista = e[`${P}_MODEL`];
  if (apiKey === undefined || lista === undefined) fallar([`${P}_API_KEY: falta (${p} está en LLM_FALLBACK_ORDEN y necesita ${P}_API_KEY y ${P}_MODEL)`]);
  const modelos = lista.split(",").map((m) => m.trim()).filter((m) => m !== "");
  if (modelos.length === 0) fallar([`${P}_MODEL: falta (uno o más modelos separados por comas)`]);
  if (new Set(modelos).size !== modelos.length) fallar([`${P}_MODEL: un modelo está repetido`]);
  return modelos.map((model) => ({ proveedor: p, baseURL: PROVEEDORES_LLM[p], apiKey, model }));
}

function fallar(detalle: string[]): never {
  throw new Error(`Configuración del asistente (LLM) inválida. ${detalle.join("; ")}`);
}
