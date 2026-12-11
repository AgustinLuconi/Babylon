import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { esTransitorio, LlmNoDisponibleError, type RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";

const texto = (t: string): RespuestaLlm => ({ texto: t, llamadas: [], modelo: "falso-1", fin: "texto" });

describe("FakeLlmClient", () => {
  test("devuelve el guion en orden y registra lo que recibió", async () => {
    const llm = new FakeLlmClient([texto("uno"), texto("dos")]);
    const herramientas = [{ nombre: "mis_alumnos", descripcion: "x", parametros: { type: "object", properties: {} } }];
    assert.equal((await llm.chat([{ rol: "usuario", texto: "hola" }], herramientas)).texto, "uno");
    assert.equal((await llm.chat([{ rol: "usuario", texto: "chau" }], [])).texto, "dos");
    assert.equal(llm.pedidos.length, 2);
    assert.deepEqual(llm.pedidos[0]!.mensajes, [{ rol: "usuario", texto: "hola" }]);
    assert.equal(llm.pedidos[0]!.herramientas[0]!.nombre, "mis_alumnos");
  });

  test("lanza los errores del guion", async () => {
    const llm = new FakeLlmClient([new LlmNoDisponibleError("limite", "sin cupo", { esperarMs: 5000 })]);
    await assert.rejects(llm.chat([], []), (e: unknown) => e instanceof LlmNoDisponibleError && e.motivo === "limite" && e.esperarMs === 5000);
  });

  test("con el guion agotado avisa en vez de inventar", async () => {
    const llm = new FakeLlmClient([]);
    await assert.rejects(llm.chat([], []), /guion agotado/);
  });
});

describe("esTransitorio", () => {
  test("solo límite, servidor, tiempo y red cambian de proveedor", () => {
    for (const m of ["limite", "servidor", "tiempo", "red"] as const) assert.equal(esTransitorio(new LlmNoDisponibleError(m, "x")), true, m);
    for (const m of ["pedido", "credenciales"] as const) assert.equal(esTransitorio(new LlmNoDisponibleError(m, "x")), false, m);
    assert.equal(esTransitorio(new Error("otra cosa")), false);
  });
});
