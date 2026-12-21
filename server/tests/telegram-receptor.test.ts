// cubre: telegram
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { iniciarLongPolling } from "../src/modules/telegram/telegram.receptor";
import type { ClienteTelegram } from "../src/modules/telegram/telegram.api";

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

function clienteQue(respuestas: Array<() => unknown>) {
  let n = 0;
  const llamadas: Array<number | undefined> = [];
  const cliente = {
    modo: "conectado",
    borrarWebhook: async () => ({ ok: true, valor: undefined }),
    obtenerActualizaciones: async (offset: number | undefined) => {
      llamadas.push(offset);
      const f = respuestas[Math.min(n++, respuestas.length - 1)]!;
      return f();
    },
  } as unknown as ClienteTelegram;
  return { cliente, llamadas };
}

describe("long polling: no se cae en silencio", () => {
  test("si el pedido lanza una excepción, se loguea y se reintenta", async () => {
    const recibidas: number[] = [];
    const { cliente } = clienteQue([
      () => { throw new Error("explotó"); },
      () => ({ ok: true, valor: [{ update_id: 7 }] }),
      () => new Promise(() => {}),
    ]);
    const errores: string[] = [];
    const original = console.error;
    console.error = (...a: unknown[]) => errores.push(a.join(" "));
    const r = iniciarLongPolling(cliente, { procesarActualizacion: async (u: { update_id: number }) => { recibidas.push(u.update_id); } } as never);
    await esperar(1500);
    r.detener();
    console.error = original;
    assert.deepEqual(recibidas, [7]);
    assert.ok(errores.some((e) => e.includes("error inesperado")));
  });

  test("un fallo de red se reintenta y, al volver, sigue con el offset correcto", async () => {
    const { cliente, llamadas } = clienteQue([
      () => ({ ok: false, motivo: "getUpdates: sin respuesta (TypeError ETIMEDOUT)" }),
      () => ({ ok: true, valor: [{ update_id: 10 }] }),
      () => new Promise(() => {}),
    ]);
    const original = console.error;
    console.error = () => {};
    const r = iniciarLongPolling(cliente, { procesarActualizacion: async () => {} } as never);
    await esperar(1500);
    r.detener();
    console.error = original;
    assert.deepEqual(llamadas, [undefined, undefined, 11]);
  });
});
