import { z } from "zod";

// Lo que se lee del entorno para el cliente de modelos (variables LLM_* y <PROVEEDOR>_*). Nada de esto se guarda en la base ni
// se manda a las pantallas.

// Proveedores admitidos. FreeLLMAPI es el proxy propio (docker-compose); los otros tres se llaman directo. Solo proveedores con
// un nivel gratuito real y clave de su consola oficial (ver §19 del diseño): Cerebras (prueba de 30 días) y Mistral (su plan
// gratis no incluye la API) quedaron afuera a propósito.
export const NOMBRES_DE_PROVEEDOR = ["freellmapi", "groq", "gemini", "openrouter"] as const;
export type ProveedorLlm = (typeof NOMBRES_DE_PROVEEDOR)[number];

// Direcciones OpenAI-compatibles de la documentación oficial de cada uno (verificadas el 2026-12-10).
export const PROVEEDORES_LLM: Record<Exclude<ProveedorLlm, "freellmapi">, string> = {
  groq: "https://api.groq.com/openai/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/",
  openrouter: "https://openrouter.ai/api/v1",
};

export interface ConexionLlm {
  proveedor: ProveedorLlm;
  baseURL: string;
  apiKey: string;
  model: string;
}

export type EntornoLlm =
  | { modo: "apagado" }
  | { modo: "fake" }
  | { modo: "freellmapi"; conexion: ConexionLlm; timeoutMs: number }
  | { modo: "fallback"; cadena: ConexionLlm[]; timeoutMs: number };

// Un texto vacío o de puros espacios cuenta como "no vino".
const opcional = z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined), z.string().optional());

const esquema = z.object({
  NODE_ENV: opcional,
  LLM_MODE: opcional.pipe(z.enum(["freellmapi", "fallback", "fake"], { message: "debe ser freellmapi, fallback o fake (o vacío)" }).optional()),
  LLM_BASE_URL: opcional.refine((v) => v === undefined || /^https?:\/\/\S+$/.test(v), "debe ser una dirección http:// o https://"),
  LLM_API_KEY: opcional,
  LLM_MODEL: opcional,
  LLM_TIMEOUT_MS: opcional.transform((v, ctx) => {
    if (v === undefined) return 12_000;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1_000 || n > 60_000) ctx.addIssue({ code: "custom", message: "debe ser un número entero de milisegundos entre 1000 y 60000" });
    return n;
  }),
  LLM_FALLBACK_ORDEN: opcional,
  GROQ_API_KEY: opcional,
  GROQ_MODEL: opcional,
  GEMINI_API_KEY: opcional,
  GEMINI_MODEL: opcional,
  OPENROUTER_API_KEY: opcional,
  OPENROUTER_MODEL: opcional,
});
type Leido = z.infer<typeof esquema>;

// Falla al arrancar si algo está mal cargado, con el nombre de la variable y nunca con su valor (puede ser una clave).
export function leerEntornoLlm(env: NodeJS.ProcessEnv = process.env): EntornoLlm {
  const r = esquema.safeParse(env);
  if (!r.success) fallar(r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  const e = r.data;
  const errores: string[] = [];

  // Clave y modelo de cada proveedor directo van juntos, se usen o no: una a medias es un error de carga.
  for (const p of ["GROQ", "GEMINI", "OPENROUTER"] as const) {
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
    case "freellmapi":
      return { modo: "freellmapi", conexion: conexion("freellmapi", e), timeoutMs: e.LLM_TIMEOUT_MS };
    case "fallback":
      return { modo: "fallback", cadena: ordenDeRespaldo(e.LLM_FALLBACK_ORDEN).map((p) => conexion(p, e)), timeoutMs: e.LLM_TIMEOUT_MS };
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

function conexion(p: ProveedorLlm, e: Leido): ConexionLlm {
  if (p === "freellmapi") {
    const faltan = (["LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"] as const).filter((v) => e[v] === undefined);
    if (faltan.length > 0) fallar(faltan.map((v) => `${v}: falta (FreeLLMAPI necesita LLM_BASE_URL, LLM_API_KEY y LLM_MODEL)`));
    return { proveedor: p, baseURL: e.LLM_BASE_URL!, apiKey: e.LLM_API_KEY!, model: e.LLM_MODEL! };
  }
  const P = p.toUpperCase() as "GROQ" | "GEMINI" | "OPENROUTER";
  const apiKey = e[`${P}_API_KEY`];
  const model = e[`${P}_MODEL`];
  if (apiKey === undefined || model === undefined) fallar([`${P}_API_KEY: falta (${p} está en LLM_FALLBACK_ORDEN y necesita ${P}_API_KEY y ${P}_MODEL)`]);
  return { proveedor: p, baseURL: PROVEEDORES_LLM[p], apiKey, model };
}

function fallar(detalle: string[]): never {
  throw new Error(`Configuración del asistente (LLM) inválida. ${detalle.join("; ")}`);
}
