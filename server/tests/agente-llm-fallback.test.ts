import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LlmNoDisponibleError, type RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FallbackLlmClient } from "../src/modules/agente/agente.llm.fallback";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";

const ok = (t: string): RespuestaLlm => ({ texto: t, llamadas: [], modelo: t, fin: "texto" });
const err = (motivo: ConstructorParameters<typeof LlmNoDisponibleError>[0], esperarMs?: number) => new LlmNoDisponibleError(motivo, motivo, { esperarMs });
const pedir = (c: FallbackLlmClient) => c.chat([{ rol: "usuario", texto: "hola" }], []);

function reloj(inicio = 1_000_000) {
  let t = inicio;
  return { ahora: () => t, avanzar: (ms: number) => (t += ms) };
}

describe("FallbackLlmClient", () => {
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
