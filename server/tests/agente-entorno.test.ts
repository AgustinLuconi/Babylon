import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { leerEntornoLlm } from "../src/modules/agente/agente.entorno";
import { elegirLlmClient, opcionesDeProveedor, MAX_TOKENS_MINIMO_OPENROUTER, MAX_TOKENS_MINIMO_GPT_OSS, POLITICA_OPENROUTER, PROVEEDORES_LLM, RELLENO_FIRMA_GEMINI } from "../src/modules/agente/agente.llm.elegir";
import { PrivacidadLlmClient } from "../src/modules/agente/agente.llm.privacidad";
import { FallbackLlmClient } from "../src/modules/agente/agente.llm.fallback";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import { OpenAICompatibleLlmClient } from "../src/modules/agente/agente.llm.openai";

const GROQ = { LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "groq", GROQ_API_KEY: "SECRETO-GROQ", GROQ_MODEL: "openai/gpt-oss-120b" };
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

  test("fallback con un proveedor, con tiempo por defecto", () => {
    assert.deepEqual(leerEntornoLlm(GROQ), {
      modo: "fallback",
      timeoutMs: 12_000,
      esfuerzoGptOss: "low",
      cadena: [{ proveedor: "groq", baseURL: PROVEEDORES_LLM.groq, apiKey: "SECRETO-GROQ", model: "openai/gpt-oss-120b" }],
    });
  });

  test("FreeLLMAPI ya no es un modo ni un proveedor (descartado por privacidad)", () => {
    fallaCon({ LLM_MODE: "freellmapi" }, "LLM_MODE");
    fallaCon({ ...GROQ, LLM_FALLBACK_ORDEN: "groq,freellmapi" }, "LLM_FALLBACK_ORDEN");
  });

  test("modo desconocido y tiempo fuera de rango", () => {
    fallaCon({ LLM_MODE: "chatgpt" }, "LLM_MODE");
    fallaCon({ ...GROQ, LLM_TIMEOUT_MS: "500" }, "LLM_TIMEOUT_MS");
    fallaCon({ ...GROQ, LLM_TIMEOUT_MS: "doce" }, "LLM_TIMEOUT_MS");
    assert.equal((leerEntornoLlm({ ...GROQ, LLM_TIMEOUT_MS: "20000" }) as { timeoutMs: number }).timeoutMs, 20_000);
  });

  test("fallback arma la cadena en el orden pedido, con las direcciones fijas", () => {
    const e = leerEntornoLlm({
      ...GROQ,
      LLM_FALLBACK_ORDEN: "groq, openrouter ,gemini",
      OPENROUTER_API_KEY: "SECRETO-OR",
      OPENROUTER_MODEL: "x/y:free",
      GEMINI_API_KEY: "SECRETO-GE",
      GEMINI_MODEL: "gemini-3.8-flash",
    });
    assert.equal(e.modo, "fallback");
    if (e.modo !== "fallback") return;
    assert.deepEqual(
      e.cadena.map((c) => [c.proveedor, c.baseURL, c.model]),
      [
        ["groq", PROVEEDORES_LLM.groq, "openai/gpt-oss-120b"],
        ["openrouter", PROVEEDORES_LLM.openrouter, "x/y:free"],
        ["gemini", PROVEEDORES_LLM.gemini, "gemini-3.8-flash"],
      ],
    );
  });

  test("varios modelos de un mismo proveedor: cada uno es un eslabón aparte, en el lugar de su proveedor", () => {
    const e = leerEntornoLlm({
      ...GROQ,
      LLM_FALLBACK_ORDEN: "groq,openrouter",
      GROQ_MODEL: "openai/gpt-oss-120b, qwen/qwen3.8-27b",
      OPENROUTER_API_KEY: "k",
      OPENROUTER_MODEL: "x/y:free",
    });
    assert.ok(e.modo === "fallback");
    assert.deepEqual(
      e.cadena.map((c) => [c.proveedor, c.model, c.apiKey]),
      [
        ["groq", "openai/gpt-oss-120b", "SECRETO-GROQ"],
        ["groq", "qwen/qwen3.8-27b", "SECRETO-GROQ"],
        ["openrouter", "x/y:free", "k"],
      ],
    );
    fallaCon({ ...GROQ, GROQ_MODEL: "a,a" }, "GROQ_MODEL");
    fallaCon({ ...GROQ, GROQ_MODEL: " , " }, "GROQ_MODEL");
  });

  test("Z.ai como proveedor: dirección general (no la del Coding Plan) y clave + modelo juntos", () => {
    assert.equal(PROVEEDORES_LLM.zai, "https://api.z.ai/api/paas/v4/");
    const e = leerEntornoLlm({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "groq,zai", GROQ_API_KEY: "k", GROQ_MODEL: "m", ZAI_API_KEY: "SECRETO-ZAI", ZAI_MODEL: "glm-x" });
    assert.ok(e.modo === "fallback");
    assert.deepEqual(e.cadena.map((c) => [c.proveedor, c.baseURL, c.model]), [["groq", PROVEEDORES_LLM.groq, "m"], ["zai", PROVEEDORES_LLM.zai, "glm-x"]]);
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "zai", ZAI_API_KEY: "SECRETO" }, "ZAI_MODEL");
  });

  test("fallback: orden vacío, repetido o con un proveedor no admitido", () => {
    fallaCon({ LLM_MODE: "fallback" }, "LLM_FALLBACK_ORDEN");
    fallaCon({ ...GROQ, LLM_FALLBACK_ORDEN: "groq,groq" }, "LLM_FALLBACK_ORDEN");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "mistral" }, "LLM_FALLBACK_ORDEN");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "cerebras" }, "LLM_FALLBACK_ORDEN");
  });

  test("fallback: cada proveedor del orden necesita su clave y su modelo", () => {
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "groq", GROQ_MODEL: "m" }, "GROQ_API_KEY");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "gemini", GEMINI_API_KEY: "SECRETO" }, "GEMINI_MODEL");
    fallaCon({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "gemini" }, "GEMINI_API_KEY");
  });

  test("una clave sin su modelo (o al revés) es un error aunque no esté en el orden", () => {
    fallaCon({ ...GROQ, GEMINI_API_KEY: "SECRETO" }, "GEMINI_MODEL");
    fallaCon({ ...GROQ, OPENROUTER_MODEL: "m" }, "OPENROUTER_API_KEY");
  });

  test("el orden solo se usa con fallback", () => {
    fallaCon({ LLM_MODE: "fake", LLM_FALLBACK_ORDEN: "groq" }, "LLM_FALLBACK_ORDEN");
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
  test("fallback → cadena en orden (groq, openrouter, gemini), detrás de la barrera de privacidad", () => {
    const c = elegirLlmClient(
      leerEntornoLlm({ LLM_MODE: "fallback", LLM_FALLBACK_ORDEN: "groq,openrouter,gemini", GROQ_API_KEY: "k", GROQ_MODEL: "m", OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "m:free", GEMINI_API_KEY: "k", GEMINI_MODEL: "m" }),
    );
    assert.ok(c instanceof PrivacidadLlmClient);
    assert.ok(c.interno instanceof FallbackLlmClient);
    assert.equal(c.nombre, "cadena(groq/m,openrouter/m:free,gemini/m)");
  });
  test("dos modelos de Groq son dos clientes distintos (cada uno con su cupo y su enfriamiento)", () => {
    const c = elegirLlmClient(leerEntornoLlm({ ...GROQ, GROQ_MODEL: "openai/gpt-oss-120b,qwen/qwen3.8-27b" }));
    assert.ok(c instanceof PrivacidadLlmClient);
    assert.equal(c.nombre, "cadena(groq/openai/gpt-oss-120b,groq/qwen/qwen3.8-27b)");
  });
  test("OpenRouter exige endpoints sin retención ni recolección de datos", () => {
    assert.deepEqual(POLITICA_OPENROUTER, { provider: { zdr: true, data_collection: "deny" } });
  });
  test("opciones por proveedor: ZDR a OpenRouter, relleno de firma a Gemini, nada a Groq", () => {
    assert.deepEqual(opcionesDeProveedor("openrouter"), { cuerpoExtra: POLITICA_OPENROUTER, maxTokensMinimo: MAX_TOKENS_MINIMO_OPENROUTER });
    assert.deepEqual(opcionesDeProveedor("gemini"), { extraEnLlamadasAjenas: RELLENO_FIRMA_GEMINI, sinTemperatura: true });
    assert.deepEqual(RELLENO_FIRMA_GEMINI, { google: { thought_signature: "skip_thought_signature_validator" } });
    assert.deepEqual(opcionesDeProveedor("groq"), {});
    assert.deepEqual(opcionesDeProveedor("groq", "qwen/qwen3.8-27b"), {});
    // Solo los gpt-oss de Groq llevan poco razonamiento y sin devolverlo (más rápido); qwen y los demás no.
    const rapido = { maxTokensMinimo: MAX_TOKENS_MINIMO_GPT_OSS, cuerpoExtra: { reasoning_effort: "low", include_reasoning: false } };
    assert.deepEqual(opcionesDeProveedor("groq", "openai/gpt-oss-120b"), rapido);
    assert.deepEqual(opcionesDeProveedor("groq", "openai/gpt-oss-20b"), rapido);
    assert.deepEqual(opcionesDeProveedor("groq", "openai/gpt-oss-120b", "high"), { ...rapido, cuerpoExtra: { reasoning_effort: "high", include_reasoning: false } });
    assert.deepEqual(opcionesDeProveedor("openrouter", "openai/gpt-oss-120b:free"), { cuerpoExtra: POLITICA_OPENROUTER, maxTokensMinimo: MAX_TOKENS_MINIMO_OPENROUTER });
  });
  test("LLM_GPT_OSS_ESFUERZO: low por defecto; medium y high se aceptan; otro valor falla nombrando la variable", () => {
    assert.equal((leerEntornoLlm({ ...GROQ, LLM_GPT_OSS_ESFUERZO: "high" }) as { esfuerzoGptOss: string }).esfuerzoGptOss, "high");
    assert.equal((leerEntornoLlm({ ...GROQ, LLM_GPT_OSS_ESFUERZO: " " }) as { esfuerzoGptOss: string }).esfuerzoGptOss, "low");
    fallaCon({ ...GROQ, LLM_GPT_OSS_ESFUERZO: "mucho" }, "LLM_GPT_OSS_ESFUERZO");
  });
  test("fake → el cliente falso con una respuesta fija", async () => {
    const c = elegirLlmClient({ modo: "fake" });
    assert.ok(c instanceof FakeLlmClient);
    assert.match((await c.chat([{ rol: "usuario", texto: "hola" }], [])).texto ?? "", /prueba/i);
  });
});
