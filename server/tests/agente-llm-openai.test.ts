import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, describe, test } from "node:test";
import { LlmNoDisponibleError } from "../src/modules/agente/agente.llm";
import { OpenAICompatibleLlmClient, tipoDeLimite } from "../src/modules/agente/agente.llm.openai";
import { opcionesDeProveedor } from "../src/modules/agente/agente.llm.elegir";

const CLAVE = "CLAVE-SECRETA-DEL-PROVEEDOR";

// Un servidor HTTP local hace de proveedor: las pruebas nunca salen a la red.
let respuesta: { estado: number; cuerpo: unknown; cabeceras?: Record<string, string>; demoraMs?: number } = { estado: 200, cuerpo: {} };
let recibidos: { url?: string; autorizacion?: string; cuerpo: Record<string, unknown> }[] = [];
let servidor: Server;
let baseURL = "";

before(async () => {
  servidor = createServer((req, res) => {
    let datos = "";
    req.on("data", (c) => (datos += c));
    req.on("end", () => {
      recibidos.push({ url: req.url, autorizacion: req.headers.authorization, cuerpo: datos ? JSON.parse(datos) : {} });
      const r = respuesta;
      const enviar = () => {
        if (res.destroyed) return;
        res.writeHead(r.estado, { "content-type": "application/json", ...(r.cabeceras ?? {}) });
        res.end(JSON.stringify(r.cuerpo));
      };
      if (r.demoraMs) setTimeout(enviar, r.demoraMs);
      else enviar();
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  baseURL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/v1`;
});
after(() => {
  servidor.closeAllConnections();
  servidor.close();
});
beforeEach(() => {
  recibidos = [];
});

const cliente = (timeoutMs = 2000) => new OpenAICompatibleLlmClient({ nombre: "prueba", baseURL, apiKey: CLAVE, model: "modelo-x", timeoutMs });

const completado = (mensaje: Record<string, unknown>, fin: string) => ({
  id: "c1",
  object: "chat.completion",
  created: 1,
  model: "modelo-real-7b",
  choices: [{ index: 0, message: { role: "assistant", ...mensaje }, finish_reason: fin }],
});

describe("OpenAICompatibleLlmClient: pedido y respuesta", () => {
  test("manda clave, modelo, herramientas y el historial con llamadas; lee un texto", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "Hola, ¿en qué te ayudo?" }, "stop") };
    const r = await cliente().chat(
      [
        { rol: "sistema", texto: "Sos el asistente." },
        { rol: "usuario", texto: "¿Debo algo?" },
        { rol: "asistente", texto: null, llamadas: [{ id: "ll1", nombre: "cuotas_del_alumno", argumentos: '{"alumno":"a1"}' }] },
        { rol: "herramienta", llamadaId: "ll1", contenido: '{"cuotas":[]}' },
      ],
      [{ nombre: "cuotas_del_alumno", descripcion: "Cuotas", parametros: { type: "object", properties: { alumno: { type: "string" } } } }],
      { maxTokens: 300 },
    );
    assert.deepEqual(r, { texto: "Hola, ¿en qué te ayudo?", llamadas: [], modelo: "modelo-real-7b", fin: "texto", eslabon: "prueba" });
    const p = recibidos[0]!;
    assert.equal(p.url, "/v1/chat/completions");
    assert.equal(p.autorizacion, `Bearer ${CLAVE}`);
    assert.equal(p.cuerpo.model, "modelo-x");
    assert.equal(p.cuerpo.max_tokens, 300);
    assert.deepEqual(p.cuerpo.tools, [
      { type: "function", function: { name: "cuotas_del_alumno", description: "Cuotas", parameters: { type: "object", properties: { alumno: { type: "string" } } } } },
    ]);
    assert.deepEqual(p.cuerpo.messages, [
      { role: "system", content: "Sos el asistente." },
      { role: "user", content: "¿Debo algo?" },
      { role: "assistant", content: null, tool_calls: [{ id: "ll1", type: "function", function: { name: "cuotas_del_alumno", arguments: '{"alumno":"a1"}' } }] },
      { role: "tool", tool_call_id: "ll1", content: '{"cuotas":[]}' },
    ]);
  });

  test("el cuerpo extra del proveedor viaja en el pedido", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "ok" }, "stop") };
    const c = new OpenAICompatibleLlmClient({ nombre: "openrouter", baseURL, apiKey: CLAVE, model: "m:free", timeoutMs: 2000, cuerpoExtra: { provider: { zdr: true, data_collection: "deny" } } });
    await c.chat([{ rol: "usuario", texto: "hola" }], []);
    assert.deepEqual(recibidos[0]!.cuerpo.provider, { zdr: true, data_collection: "deny" });
    assert.equal(recibidos[0]!.cuerpo.model, "m:free");
  });

  test("el pedido a un gpt-oss de Groq lleva reasoning_effort e include_reasoning; qwen no", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "ok" }, "stop") };
    for (const [modelo, lleva] of [["openai/gpt-oss-120b", true], ["qwen/qwen3.8-27b", false]] as const) {
      recibidos = [];
      const c = new OpenAICompatibleLlmClient({ nombre: `groq/${modelo}`, baseURL, apiKey: CLAVE, model: modelo, timeoutMs: 2000, ...opcionesDeProveedor("groq", modelo) });
      await c.chat([{ rol: "usuario", texto: "hola" }], []);
      assert.equal(recibidos[0]!.cuerpo.reasoning_effort, lleva ? "low" : undefined, modelo);
      assert.equal(recibidos[0]!.cuerpo.include_reasoning, lleva ? false : undefined, modelo);
    }
  });

  test("tope mínimo de tokens del proveedor: sube el pedido si es menor, no lo baja si es mayor", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "ok" }, "stop") };
    const c = new OpenAICompatibleLlmClient({ nombre: "openrouter", baseURL, apiKey: CLAVE, model: "m:free", timeoutMs: 2000, maxTokensMinimo: 1500 });
    await c.chat([{ rol: "usuario", texto: "hola" }], [], { maxTokens: 400 });
    await c.chat([{ rol: "usuario", texto: "hola" }], [], { maxTokens: 3000 });
    await c.chat([{ rol: "usuario", texto: "hola" }], []);
    assert.equal(recibidos[0]!.cuerpo.max_tokens, 1500);
    assert.equal(recibidos[1]!.cuerpo.max_tokens, 3000);
    assert.equal("max_tokens" in recibidos[2]!.cuerpo, false);
  });

  test("informa los tokens usados si el proveedor los dice", async () => {
    respuesta = { estado: 200, cuerpo: { ...completado({ content: "ok" }, "stop"), usage: { prompt_tokens: 812, completion_tokens: 45, total_tokens: 857 } } };
    const r = await cliente().chat([{ rol: "usuario", texto: "hola" }], []);
    assert.deepEqual(r.uso, { entrada: 812, salida: 45 });
  });

  test("la temperatura viaja y nunca se manda tool_choice; el eslabón que respondió vuelve en la respuesta", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "ok" }, "stop") };
    const h = [{ nombre: "mis_alumnos", descripcion: "x", parametros: { type: "object", properties: {} } }];
    const r = await cliente().chat([{ rol: "usuario", texto: "hola" }], h, { temperatura: 0.1 });
    assert.equal(recibidos[0]!.cuerpo.temperature, 0.1);
    assert.equal("tool_choice" in recibidos[0]!.cuerpo, false);
    assert.equal(r.eslabon, "prueba");
    // Sin temperatura pedida no se manda.
    await cliente().chat([{ rol: "usuario", texto: "hola" }], []);
    assert.equal("tool_choice" in recibidos[1]!.cuerpo, false);
    assert.equal("temperature" in recibidos[1]!.cuerpo, false);
  });

  test("`sinTemperatura` (Gemini 3.x) no la manda aunque se pida", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "ok" }, "stop") };
    const c = new OpenAICompatibleLlmClient({ nombre: "gemini/x", baseURL, apiKey: CLAVE, model: "x", timeoutMs: 2000, sinTemperatura: true });
    await c.chat([{ rol: "usuario", texto: "hola" }], [], { temperatura: 0.1 });
    assert.equal("temperature" in recibidos[0]!.cuerpo, false);
  });

  test("salteado en esta pregunta: no llama al proveedor", async () => {
    await assert.rejects(cliente().chat([{ rol: "usuario", texto: "hola" }], [], { saltear: new Set(["prueba"]) }), LlmNoDisponibleError);
    assert.equal(recibidos.length, 0);
  });

  test("sin herramientas no manda `tools`", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "ok" }, "stop") };
    await cliente().chat([{ rol: "usuario", texto: "hola" }], []);
    assert.equal("tools" in recibidos[0]!.cuerpo, false);
  });

  test("lee las llamadas a herramientas", async () => {
    respuesta = {
      estado: 200,
      cuerpo: completado({ content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "mis_alumnos", arguments: "{}" } }] }, "tool_calls"),
    };
    const r = await cliente().chat([{ rol: "usuario", texto: "¿quiénes son mis hijos?" }], []);
    assert.deepEqual(r.llamadas, [{ id: "t1", nombre: "mis_alumnos", argumentos: "{}" }]);
    assert.equal(r.fin, "herramientas");
    assert.equal(r.texto, null);
  });

  test("guarda los datos del proveedor de una llamada (firma de Gemini 3) y se los devuelve al mismo proveedor", async () => {
    const extra = { google: { thought_signature: "FIRMA-OPACA" } };
    respuesta = {
      estado: 200,
      cuerpo: completado({ content: null, tool_calls: [{ id: "t1", type: "function", function: { name: "mis_alumnos", arguments: "{}" }, extra_content: extra }] }, "tool_calls"),
    };
    const r = await cliente().chat([{ rol: "usuario", texto: "¿mis hijos?" }], []);
    assert.deepEqual(r.llamadas[0].datosDelProveedor, { proveedor: "prueba", datos: extra });

    respuesta = { estado: 200, cuerpo: completado({ content: "Tenés a Sofía." }, "stop") };
    await cliente().chat([{ rol: "usuario", texto: "¿mis hijos?" }, { rol: "asistente", texto: null, llamadas: r.llamadas }, { rol: "herramienta", llamadaId: "t1", contenido: "[]" }], []);
    const enviada = (recibidos.at(-1)!.cuerpo.messages as { tool_calls?: Record<string, unknown>[] }[])[1].tool_calls![0];
    assert.deepEqual(enviada.extra_content, extra);
  });

  test("los datos de otro proveedor no viajan (a Groq una firma de Gemini le daría error)", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "ok" }, "stop") };
    const llamada = { id: "t1", nombre: "mis_alumnos", argumentos: "{}", datosDelProveedor: { proveedor: "gemini", datos: { google: { thought_signature: "X" } } } };
    await cliente().chat([{ rol: "usuario", texto: "x" }, { rol: "asistente", texto: null, llamadas: [llamada] }, { rol: "herramienta", llamadaId: "t1", contenido: "[]" }], []);
    const enviada = (recibidos.at(-1)!.cuerpo.messages as { tool_calls?: Record<string, unknown>[] }[])[1].tool_calls![0];
    assert.equal("extra_content" in enviada, false);
  });

  test("con `extraEnLlamadasAjenas`, una llamada sin datos propios lleva el relleno (Gemini tras un cambio de proveedor)", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "ok" }, "stop") };
    const relleno = { google: { thought_signature: "skip_thought_signature_validator" } };
    const gemini = new OpenAICompatibleLlmClient({ nombre: "gemini", baseURL, apiKey: CLAVE, model: "m", timeoutMs: 2000, extraEnLlamadasAjenas: relleno });
    const deGroq = { id: "t1", nombre: "mis_alumnos", argumentos: "{}", datosDelProveedor: { proveedor: "groq", datos: { otra: 1 } } };
    const propia = { id: "t2", nombre: "mis_alumnos", argumentos: "{}", datosDelProveedor: { proveedor: "gemini", datos: { google: { thought_signature: "REAL" } } } };
    await gemini.chat([{ rol: "usuario", texto: "x" }, { rol: "asistente", texto: null, llamadas: [deGroq, propia] }], []);
    const enviadas = (recibidos.at(-1)!.cuerpo.messages as { tool_calls?: Record<string, unknown>[] }[])[1].tool_calls!;
    assert.deepEqual(enviadas[0].extra_content, relleno);
    assert.deepEqual(enviadas[1].extra_content, { google: { thought_signature: "REAL" } });
  });

  test("corte por largo", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "Una respuesta cor" }, "length") };
    assert.equal((await cliente().chat([{ rol: "usuario", texto: "x" }], [])).fin, "largo");
  });
});

describe("OpenAICompatibleLlmClient: errores", () => {
  const motivo = async (c: OpenAICompatibleLlmClient) => {
    try {
      await c.chat([{ rol: "usuario", texto: "x" }], []);
    } catch (e) {
      assert.ok(e instanceof LlmNoDisponibleError, `no es LlmNoDisponibleError: ${String(e)}`);
      assert.ok(!e.message.includes(CLAVE), "el mensaje no puede llevar la clave");
      assert.equal(e.proveedor, "prueba");
      return e;
    }
    assert.fail("tenía que fallar");
  };

  test("429 → límite, con el Retry-After", async () => {
    respuesta = { estado: 429, cuerpo: { error: { message: `Rate limit for key ${CLAVE}` } }, cabeceras: { "retry-after": "7" } };
    const e = await motivo(cliente());
    assert.equal(e.motivo, "limite");
    assert.equal(e.esperarMs, 7000);
  });
  test("429 de Groq: el motivo dice qué límite fue (por minuto, por día…) sin repetir el mensaje del proveedor", async () => {
    const casos: [string, string][] = [
      ["Rate limit reached for model `openai/gpt-oss-120b` in organization `org_SECRETA` on tokens per minute (TPM): Limit 8000, Used 7500, Requested 2800.", "límite de pedidos (429, tokens por minuto)"],
      ["Rate limit reached for model `x` on tokens per day (TPD): Limit 200000, Used 199000.", "límite de pedidos (429, tokens por día)"],
      ["Rate limit reached for model `x` on requests per day (RPD): Limit 1000, Used 1000.", "límite de pedidos (429, pedidos por día)"],
      ["Too many requests", "límite de pedidos (429)"],
    ];
    for (const [mensaje, esperado] of casos) {
      respuesta = { estado: 429, cuerpo: { error: { message: mensaje } } };
      const e = await motivo(cliente());
      assert.equal(e.message, `prueba: ${esperado}`);
      assert.ok(!e.message.includes("org_SECRETA") && !e.message.includes("8000"), "nunca el texto del proveedor");
    }
  });
  test("503 → servidor", async () => {
    respuesta = { estado: 503, cuerpo: { error: { message: "caído" } } };
    assert.equal((await motivo(cliente())).motivo, "servidor");
  });
  test("401 → credenciales", async () => {
    respuesta = { estado: 401, cuerpo: { error: { message: `bad key ${CLAVE}` } } };
    assert.equal((await motivo(cliente())).motivo, "credenciales");
  });
  test("400 → pedido", async () => {
    respuesta = { estado: 400, cuerpo: { error: { message: "tools not supported" } } };
    assert.equal((await motivo(cliente())).motivo, "pedido");
  });
  test("sin respuesta a tiempo → tiempo", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "tarde" }, "stop"), demoraMs: 800 };
    assert.equal((await motivo(cliente(200))).motivo, "tiempo");
  });
  test("puerto cerrado → red", async () => {
    const c = new OpenAICompatibleLlmClient({ nombre: "prueba", baseURL: "http://127.0.0.1:1/v1", apiKey: CLAVE, model: "m", timeoutMs: 2000 });
    assert.equal((await motivo(c)).motivo, "red");
  });
  test("la cancelación del que llama se propaga como cancelación, no como falla del proveedor", async () => {
    respuesta = { estado: 200, cuerpo: completado({ content: "tarde" }, "stop"), demoraMs: 800 };
    const control = new AbortController();
    setTimeout(() => control.abort(), 50);
    await assert.rejects(cliente().chat([{ rol: "usuario", texto: "x" }], [], { signal: control.signal }), (e: unknown) => !(e instanceof LlmNoDisponibleError));
  });
});

describe("tipoDeLimite", () => {
  test("reconoce los identificadores de Groq y devuelve solo una frase fija", () => {
    assert.equal(tipoDeLimite("… on tokens per minute (TPM): Limit 8000"), "tokens por minuto");
    assert.equal(tipoDeLimite("… (RPM) …"), "pedidos por minuto");
    assert.equal(tipoDeLimite("…tokens per day (TPD)…"), "tokens por día");
    assert.equal(tipoDeLimite("…requests per day (RPD)…"), "pedidos por día");
    assert.equal(tipoDeLimite("… TPH …"), "tokens por hora");
    assert.equal(tipoDeLimite("… audio seconds per hour (ASH) …"), "audio por hora");
    assert.equal(tipoDeLimite("Too many requests"), null);
    assert.equal(tipoDeLimite(undefined), null);
  });
});
