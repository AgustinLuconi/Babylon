import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { leerEntornoLlm } from "../src/modules/agente/agente.entorno";
import { elegirLlmClient, POLITICA_OPENROUTER, PROVEEDORES_LLM } from "../src/modules/agente/agente.llm.elegir";
import { PrivacidadLlmClient } from "../src/modules/agente/agente.llm.privacidad";
import { FallbackLlmClient } from "../src/modules/agente/agente.llm.fallback";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import { OpenAICompatibleLlmClient } from "../src/modules/agente/agente.llm.openai";

const FREE = { LLM_MODE: "freellmapi", LLM_BASE_URL: "http://freellmapi:3001/v1", LLM_API_KEY: "SECRETO-FREE", LLM_MODEL: "auto:babylon" };
const fallaCon = (env: NodeJS.ProcessEnv, variable: string) =>
  assert.throws(
    () => leerEntornoLlm(env),
    (e: unknown) => e instanceof Error && e.message.includes(variable) && !/SECRETO/.test(e.message),
  );

describe("leerEntornoLlm", () => {
  test("sin LLM_MODE (o vacío) el asistente queda apagado", () => {
    assert.deepEqual(leerEntornoLlm({}), { modo: "apagado" });
    assert.deepEqual(leerEntornoLlm({ LLM_MODE: "  " }), { modo: "apagado" });
  });

  test("freellmapi completo, con tiempo por defecto", () => {
    assert.deepEqual(leerEntornoLlm(FREE), {
      modo: "freellmapi",
      timeoutMs: 12_000,
      conexion: { proveedor: "freellmapi", baseURL: "http://freellmapi:3001/v1", apiKey: "SECRETO-FREE", model: "auto:babylon" },
    });
  });

  test("freellmapi exige base, clave y modelo", () => {
    fallaCon({ ...FREE, LLM_BASE_URL: "" }, "LLM_BASE_URL");
    fallaCon({ ...FREE, LLM_API_KEY: "" }, "LLM_API_KEY");
    fallaCon({ ...FREE, LLM_MODEL: "" }, "LLM_MODEL");
    fallaCon({ ...FREE, LLM_BASE_URL: "freellmapi:3001" }, "LLM_BASE_URL");
  });

  test("modo desconocido y tiempo fuera de rango", () => {
    fallaCon({ LLM_MODE: "chatgpt" }, "LLM_MODE");
    fallaCon({ ...FREE, LLM_TIMEOUT_MS: "500" }, "LLM_TIMEOUT_MS");
    fallaCon({ ...FREE, LLM_TIMEOUT_MS: "doce" }, "LLM_TIMEOUT_MS");
    assert.equal((leerEntornoLlm({ ...FREE, LLM_TIMEOUT_MS: "20000" }) as { timeoutMs: number }).timeoutMs, 20_000);
  });

  test("fallback arma la cadena en el orden pedido, con las direcciones fijas", () => {
    const e = leerEntornoLlm({
      ...FREE,
      LLM_MODE: "fallback",
      LLM_FALLBACK_ORDEN: "groq, freellmapi ,openrouter",
      GROQ_API_KEY: "SECRETO-GROQ",
      GROQ_MODEL: "llama-3.3-70b-versatile",
      OPENROUTER_API_KEY: "SECRETO-OR",
      OPENROUTER_MODEL: "x/y:free",
    });
    assert.equal(e.modo, "fallback");
    if (e.modo !== "fallback") return;
    assert.deepEqual(
      e.cadena.map((c) => [c.proveedor, c.baseURL, c.model]),
      [
        ["groq", PROVEEDORES_LLM.groq, "llama-3.3-70b-versatile"],
        ["freellmapi", "http://freellmapi:3001/v1", "auto:babylon"],
        ["openrouter", PROVEEDORES_LLM.openrouter, "x/y:free"],
      ],
    );
  });

  test("fallback: orden vacío, repetido o con un proveedor no admitido", () => {
    fallaCon({ LLM_MODE: "fallback" }, "LLM_FALLBACK_ORDEN");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "groq,groq", GROQ_API_KEY: "SECRETO", GROQ_MODEL: "m" }, "LLM_FALLBACK_ORDEN");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "mistral" }, "LLM_FALLBACK_ORDEN");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "cerebras" }, "LLM_FALLBACK_ORDEN");
  });

  test("fallback: cada proveedor del orden necesita su clave y su modelo", () => {
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "groq", GROQ_MODEL: "m" }, "GROQ_API_KEY");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "gemini", GEMINI_API_KEY: "SECRETO" }, "GEMINI_MODEL");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "freellmapi" }, "LLM_BASE_URL");
  });

  test("una clave sin su modelo (o al revés) es un error aunque no esté en el orden", () => {
    fallaCon({ ...FREE, GEMINI_API_KEY: "SECRETO" }, "GEMINI_MODEL");
    fallaCon({ ...FREE, GROQ_MODEL: "m" }, "GROQ_API_KEY");
  });

  test("el orden solo se usa con fallback", () => {
    fallaCon({ ...FREE, LLM_FALLBACK_ORDEN: "groq" }, "LLM_FALLBACK_ORDEN");
  });

  test("fake: sí en desarrollo, nunca en producción", () => {
    assert.deepEqual(leerEntornoLlm({ LLM_MODE: "fake" }), { modo: "fake" });
    fallaCon({ LLM_MODE: "fake", NODE_ENV: "production" }, "LLM_MODE");
  });
});

describe("elegirLlmClient", () => {
  test("apagado → null (el agente responde el texto fijo)", () => {
    assert.equal(elegirLlmClient({ modo: "apagado" }), null);
  });
  test("freellmapi → un cliente directo, sin cadena, detrás de la barrera de privacidad", () => {
    const c = elegirLlmClient(leerEntornoLlm(FREE));
    assert.ok(c instanceof PrivacidadLlmClient);
    assert.ok(c.interno instanceof OpenAICompatibleLlmClient);
    assert.equal(c.nombre, "freellmapi");
  });
  test("fallback → cadena en orden (groq, openrouter, gemini), detrás de la barrera de privacidad", () => {
    const c = elegirLlmClient(
      leerEntornoLlm({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "groq,openrouter,gemini", GROQ_API_KEY: "k", GROQ_MODEL: "m", OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "m:free", GEMINI_API_KEY: "k", GEMINI_MODEL: "m" }),
    );
    assert.ok(c instanceof PrivacidadLlmClient);
    assert.ok(c.interno instanceof FallbackLlmClient);
    assert.equal(c.nombre, "cadena(groq,openrouter,gemini)");
  });
  test("OpenRouter exige endpoints sin retención ni recolección de datos", () => {
    assert.deepEqual(POLITICA_OPENROUTER, { provider: { zdr: true, data_collection: "deny" } });
  });
  test("fake → el cliente falso con una respuesta fija", async () => {
    const c = elegirLlmClient({ modo: "fake" });
    assert.ok(c instanceof FakeLlmClient);
    assert.match((await c.chat([{ rol: "usuario", texto: "hola" }], [])).texto ?? "", /prueba/i);
  });
});
