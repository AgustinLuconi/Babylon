import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LlmNoDisponibleError, type RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FallbackLlmClient, tiempoParaEslabon } from "../src/modules/agente/agente.llm.fallback";
import type { LlmClient, OpcionesChat } from "../src/modules/agente/agente.llm";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";

const ok = (t: string): RespuestaLlm => ({ texto: t, llamadas: [], modelo: t, fin: "texto" });
const err = (motivo: ConstructorParameters<typeof LlmNoDisponibleError>[0], esperarMs?: number) => new LlmNoDisponibleError(motivo, motivo, { esperarMs });
const pedir = (c: FallbackLlmClient) => c.chat([{ rol: "usuario", texto: "hola" }], []);

function reloj(inicio = 1_000_000) {
  let t = inicio;
  return { ahora: () => t, avanzar: (ms: number) => (t += ms) };
}

describe("FallbackLlmClient", () => {
  test("cupoLleno: no prueba los eslabones sin lugar (sin enfriarlos) y sigue con el siguiente", async () => {
    const g1 = new FakeLlmClient([ok("g1")], "groq/uno");
    const g2 = new FakeLlmClient([ok("g2")], "groq/dos");
    const o = new FakeLlmClient([ok("o"), ok("o2")], "openrouter/modelo:free");
    const saltos: string[] = [];
    const c = new FallbackLlmClient([g1, g2, o], { alSaltear: (n, porque) => saltos.push(`${n}: ${porque}`) });
    assert.equal((await c.chat([{ rol: "usuario", texto: "hola" }], [], { cupoLleno: (e) => e === "groq/uno" })).texto, "g2");
    assert.deepEqual(saltos, ["groq/uno: su cupo por minuto está lleno"]);
    assert.equal(g1.pedidos.length, 0);
    // Sin la función, el primero vuelve a responder (no quedó en espera).
    assert.equal((await pedir(c)).texto, "g1");
  });

  test("cupoLleno: si no queda ningún eslabón falla como cuando todos están en espera", async () => {
    const c = new FallbackLlmClient([new FakeLlmClient([ok("a")], "groq/uno"), new FakeLlmClient([ok("b")], "groq/dos")]);
    await assert.rejects(() => c.chat([{ rol: "usuario", texto: "hola" }], [], { cupoLleno: () => true }), (e: unknown) => e instanceof LlmNoDisponibleError && e.motivo === "limite");
  });

  test("usa el primero si anda", async () => {
    const a = new FakeLlmClient([ok("a")], "a");
    const b = new FakeLlmClient([], "b");
    assert.equal((await pedir(new FallbackLlmClient([a, b]))).texto, "a");
    assert.equal(b.pedidos.length, 0);
  });

  for (const motivo of ["limite", "servidor", "tiempo", "red"] as const) {
    test(`ante "${motivo}" pasa al siguiente`, async () => {
      const cambios: string[] = [];
      const c = new FallbackLlmClient([new FakeLlmClient([err(motivo)], "a"), new FakeLlmClient([ok("b")], "b")], { alCambiar: (n, m) => cambios.push(`${n}:${m}`) });
      assert.equal((await pedir(c)).texto, "b");
      assert.deepEqual(cambios, [`a:${motivo}`]);
    });
  }

  test("credenciales rotas no pasan al siguiente: se propagan", async () => {
    const b = new FakeLlmClient([ok("b")], "b");
    const c = new FallbackLlmClient([new FakeLlmClient([err("credenciales")], "a"), b]);
    await assert.rejects(pedir(c), (e: unknown) => e instanceof LlmNoDisponibleError && e.motivo === "credenciales");
    assert.equal(b.pedidos.length, 0);
  });

  test("un pedido rechazado (400) prueba con el siguiente sin enfriar al que lo rechazó", async () => {
    const a = new FakeLlmClient([err("pedido"), ok("a2")], "a");
    const b = new FakeLlmClient([ok("b")], "b");
    const c = new FallbackLlmClient([a, b]);
    assert.equal((await pedir(c)).texto, "b");
    assert.equal((await pedir(c)).texto, "a2"); // no quedó enfriado
  });

  test("si todos rechazan el pedido, se informa como pedido (no como caída)", async () => {
    const c = new FallbackLlmClient([new FakeLlmClient([err("pedido")], "a"), new FakeLlmClient([err("pedido")], "b")]);
    await assert.rejects(pedir(c), (e: unknown) => e instanceof LlmNoDisponibleError && e.motivo === "pedido");
  });

  test("la cancelación del que llama no pasa al siguiente ni enfría", async () => {
    const cancelacion = Object.assign(new Error("aborted"), { name: "AbortError" });
    const a = new FakeLlmClient([cancelacion, ok("a2")], "a");
    const b = new FakeLlmClient([], "b");
    const c = new FallbackLlmClient([a, b]);
    await assert.rejects(pedir(c), /aborted/);
    assert.equal(b.pedidos.length, 0);
    assert.equal((await pedir(c)).texto, "a2");
  });

  test("el enfriado se saltea hasta que pasa el tiempo por defecto", async () => {
    const r = reloj();
    const a = new FakeLlmClient([err("servidor"), ok("a-de-nuevo")], "a");
    const b = new FakeLlmClient([ok("b1"), ok("b2")], "b");
    const c = new FallbackLlmClient([a, b], { enfriamientoMs: 60_000, ahora: r.ahora });
    assert.equal((await pedir(c)).texto, "b1");
    r.avanzar(59_999);
    assert.equal((await pedir(c)).texto, "b2");
    assert.equal(a.pedidos.length, 1);
    r.avanzar(1);
    assert.equal((await pedir(c)).texto, "a-de-nuevo");
  });

  test("respeta el Retry-After, con tope", async () => {
    const r = reloj();
    const a = new FakeLlmClient([err("limite", 5_000), err("limite", 3_600_000), ok("a")], "a");
    const b = new FakeLlmClient([ok("b1"), ok("b2"), ok("b3"), ok("b4")], "b");
    const c = new FallbackLlmClient([a, b], { enfriamientoMs: 60_000, maxEnfriamientoMs: 600_000, ahora: r.ahora });
    await pedir(c); // a enfriado 5 s
    r.avanzar(5_000);
    await pedir(c); // a vuelve a probarse y pide 1 h: queda en 10 min
    r.avanzar(599_999);
    assert.equal((await pedir(c)).texto, "b3");
    r.avanzar(1);
    assert.equal((await pedir(c)).texto, "a");
  });

  test("todos enfriados: falla al instante sin llamar a nadie", async () => {
    const r = reloj();
    const a = new FakeLlmClient([err("limite")], "a");
    const b = new FakeLlmClient([err("servidor")], "b");
    const c = new FallbackLlmClient([a, b], { ahora: r.ahora });
    await assert.rejects(pedir(c), (e: unknown) => e instanceof LlmNoDisponibleError && e.motivo === "servidor");
    await assert.rejects(pedir(c), (e: unknown) => e instanceof LlmNoDisponibleError && e.motivo === "limite");
    assert.equal(a.pedidos.length + b.pedidos.length, 2);
  });

  test("con un solo cliente se comporta igual", async () => {
    const r = reloj();
    const c = new FallbackLlmClient([new FakeLlmClient([err("tiempo"), ok("a")], "a")], { enfriamientoMs: 1_000, ahora: r.ahora });
    await assert.rejects(pedir(c), (e: unknown) => e instanceof LlmNoDisponibleError && e.motivo === "tiempo");
    r.avanzar(1_000);
    assert.equal((await pedir(c)).texto, "a");
  });

  test("informa el eslabón que respondió y saltea los pedidos sin enfriarlos", async () => {
    const a = new FakeLlmClient([ok("a1"), ok("a2")], "a");
    const b = new FakeLlmClient([ok("b")], "b");
    const c = new FallbackLlmClient([a, b]);
    assert.equal((await pedir(c)).eslabon, "a");
    const r = await c.chat([{ rol: "usuario", texto: "hola" }], [], { saltear: new Set(["a"]) });
    assert.deepEqual([r.texto, r.eslabon], ["b", "b"]);
    // "a" no quedó enfriado: la pregunta siguiente lo vuelve a usar.
    assert.equal((await pedir(c)).texto, "a2");
  });

  test("todos salteados: falla sin llamar a nadie", async () => {
    const a = new FakeLlmClient([], "a");
    await assert.rejects(new FallbackLlmClient([a]).chat([], [], { saltear: new Set(["a"]) }), LlmNoDisponibleError);
    assert.equal(a.pedidos.length, 0);
  });

  test("sin clientes no se puede construir", () => {
    assert.throws(() => new FallbackLlmClient([]), /al menos un cliente/);
  });
});

// Un cliente que tarda `demora` ms o hasta su `timeoutMs`, lo que ocurra primero (como el SDK con su `timeout` por pedido).
class Lento implements LlmClient {
  tiempos: Array<number | undefined> = [];
  constructor(readonly nombre: string, private readonly demora: number, private readonly texto = "ok") {}
  async chat(_m: unknown, _h: unknown, o?: OpcionesChat): Promise<RespuestaLlm> {
    this.tiempos.push(o?.timeoutMs);
    const espera = Math.min(this.demora, o?.timeoutMs ?? Infinity);
    await new Promise((r) => setTimeout(r, espera));
    if (this.demora > (o?.timeoutMs ?? Infinity)) throw new LlmNoDisponibleError("tiempo", `${this.nombre}: no respondió a tiempo`, { proveedor: this.nombre });
    return ok(this.texto);
  }
}

describe("tiempoParaEslabon", () => {
  const base = { maximoMs: 12_000, minimoMs: 4_000 };
  test("reparte lo que queda entre los eslabones que faltan, con tope y piso", () => {
    assert.equal(tiempoParaEslabon({ ...base, restanteMs: 25_000, eslabonesQueQuedan: 4 }), 6_250);
    assert.equal(tiempoParaEslabon({ ...base, restanteMs: 25_000, eslabonesQueQuedan: 1 }), 12_000);
    assert.equal(tiempoParaEslabon({ ...base, restanteMs: 25_000, eslabonesQueQuedan: 10 }), 4_000);
    assert.equal(tiempoParaEslabon({ ...base, restanteMs: 25_000, eslabonesQueQuedan: 2 }), 12_000);
  });
  test("con menos del mínimo se intenta con lo que queda, sin pasarse", () => {
    assert.equal(tiempoParaEslabon({ ...base, restanteMs: 2_500, eslabonesQueQuedan: 3 }), 2_500);
    assert.equal(tiempoParaEslabon({ ...base, restanteMs: 0, eslabonesQueQuedan: 1 }) >= 1, true);
  });
});

describe("FallbackLlmClient con tiempo adaptable", () => {
  test("con tres eslabones lentos y uno rápido al final, el rápido llega a responder (escala 1:100)", async () => {
    // 25 s → 250 ms; máximo 12 s → 120 ms; mínimo 4 s → 40 ms. Los lentos tardarían 1 s cada uno.
    const lentos = [new Lento("l1", 1_000), new Lento("l2", 1_000), new Lento("l3", 1_000)];
    const rapido = new Lento("rapido", 5, "rapido");
    const c = new FallbackLlmClient([...lentos, rapido], { maximoPorLlamadaMs: 120, minimoPorLlamadaMs: 40 });
    const r = await c.chat([{ rol: "usuario", texto: "hola" }], [], { venceEn: Date.now() + 250 });
    assert.equal(r.texto, "rapido");
    for (const l of lentos) assert.ok((l.tiempos[0] ?? 0) <= 70, `${l.nombre} recibió ${l.tiempos[0]} ms`);
  });

  test("sin venceEn no se pone tiempo por llamada", async () => {
    const a = new Lento("a", 1);
    await new FallbackLlmClient([a]).chat([{ rol: "usuario", texto: "hola" }], []);
    assert.deepEqual(a.tiempos, [undefined]);
  });

  test("los eslabones salteados o enfriados no cuentan para repartir el tiempo", async () => {
    const a = new Lento("a", 1);
    const b = new Lento("b", 1);
    await new FallbackLlmClient([a, b], { maximoPorLlamadaMs: 1_000, minimoPorLlamadaMs: 10 }).chat([{ rol: "usuario", texto: "hola" }], [], { venceEn: Date.now() + 600, saltear: new Set(["b"]) });
    assert.ok((a.tiempos[0] ?? 0) > 500);
  });
});
