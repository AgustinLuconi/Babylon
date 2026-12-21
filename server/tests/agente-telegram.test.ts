// cubre: agente, telegram
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AsistenteParaTelegram, TEXTO_MUY_SEGUIDO } from "../src/modules/agente/agente.telegram";
import type { AgenteService } from "../src/modules/agente/agente.service";
import type { ObservacionService } from "../src/modules/observaciones/observacion.service";
import type { PadreService } from "../src/modules/padres/padre.service";
import type { ProfesorService } from "../src/modules/profesores/profesor.service";

// El asistente visto desde Telegram, con el agente y los services reemplazados: lo que se prueba es lo que decide este adaptador.
const AHORA = new Date("2030-01-03T15:00:00Z");

function armar(opciones: { ultima?: { conversacionId: string; ultimoMensajeEn: Date } | null; acciones?: unknown[] } = {}) {
  const pedidos: { quien: Record<string, unknown>; entrada: { conversacionId?: string; mensaje: string } }[] = [];
  const agente = {
    ultimaConversacion: async () => (opciones.ultima === undefined ? null : opciones.ultima),
    conversar: async (quien: Record<string, unknown>, entrada: { conversacionId?: string; mensaje: string }) => {
      pedidos.push({ quien, entrada });
      return { conversacionId: "c-1", respuesta: "Respuesta", acciones: opciones.acciones ?? [] };
    },
  } as unknown as AgenteService;
  const padres = { buscarPorUsuarioId: async () => ({ id: "pa-1" }) } as unknown as PadreService;
  const observaciones = {
    obtenerDeMiHijo: async (id: string, padreId: string) =>
      id === "ob-1" && padreId === "pa-1" ? { id, fecha: new Date(Date.UTC(2030, 0, 2)), categoria: "felicitacion", emisorNombre: "Lucía Peralta", emisorRol: "secretario", texto: "Muy buen trabajo." } : null,
  } as unknown as ObservacionService;
  const profesores = { buscarPorUsuarioId: async () => ({ id: "pr-1" }) } as unknown as ProfesorService;
  return { asistente: new AsistenteParaTelegram(agente, padres, observaciones, profesores, () => AHORA), pedidos };
}

describe("AsistenteParaTelegram", () => {
  test("quien pregunta sale de la cuenta (canal telegram, su ficha de responsable), no del mensaje", async () => {
    const { asistente, pedidos } = armar();
    const r = await asistente.conversar("u-1", "padre", "¿cuánto debo?");
    assert.equal(r.texto, "Respuesta");
    assert.deepEqual(pedidos[0].quien, { canal: "telegram", rol: "padre", usuarioId: "u-1", padreId: "pa-1" });
  });
  test("el profesor, la administración y la secretaría también consultan: quién pregunta sale de su cuenta", async () => {
    const { asistente, pedidos } = armar();
    for (const rol of ["admin", "secretario", "profesor"] as const) assert.equal((await asistente.conversar("u-1", rol, "hola")).texto, "Respuesta");
    assert.deepEqual(pedidos.map((p) => p.quien), [
      { canal: "telegram", rol: "admin", usuarioId: "u-1" },
      { canal: "telegram", rol: "secretario", usuarioId: "u-1" },
      { canal: "telegram", rol: "profesor", usuarioId: "u-1", profesorId: "pr-1" },
    ]);
  });
  test("sigue la conversación si es de hace menos de 2 horas; si no, empieza una nueva", async () => {
    const reciente = armar({ ultima: { conversacionId: "c-9", ultimoMensajeEn: new Date(AHORA.getTime() - 3_600_000) } });
    await reciente.asistente.conversar("u-1", "padre", "hola");
    assert.equal(reciente.pedidos[0].entrada.conversacionId, "c-9");
    const vieja = armar({ ultima: { conversacionId: "c-9", ultimoMensajeEn: new Date(AHORA.getTime() - 3 * 3_600_000) } });
    await vieja.asistente.conversar("u-1", "padre", "hola");
    assert.equal(vieja.pedidos[0].entrada.conversacionId, undefined);
  });
  test("/nueva: la próxima pregunta no arrastra el historial, y solo esa", async () => {
    const { asistente, pedidos } = armar({ ultima: { conversacionId: "c-9", ultimoMensajeEn: new Date(AHORA.getTime() - 60_000) } });
    await asistente.nuevaConversacion("u-1", "padre");
    await asistente.conversar("u-1", "padre", "una");
    await asistente.conversar("u-1", "padre", "dos");
    assert.deepEqual(pedidos.map((p) => p.entrada.conversacionId), [undefined, "c-9"]);
  });
  test("las acciones del agente se vuelven botones; el texto de la observación nunca viaja en ellos", async () => {
    const { asistente } = armar({ acciones: [{ type: "observaciones", items: [{ id: "ob-1", etiqueta: "Ver observación del 02/01 · felicitación" }] }, { type: "navigate", path: "/mis-hijos" }] });
    const r = await asistente.conversar("u-1", "padre", "¿observaciones?");
    assert.deepEqual(r.botones, [[{ texto: "Ver observación del 02/01 · felicitación", datos: "ob:ob-1" }]]);
  });
  test("20 preguntas cada 10 minutos por cuenta; después, un aviso sin llamar al modelo", async () => {
    const { asistente, pedidos } = armar();
    for (let i = 0; i < 20; i++) await asistente.conversar("u-1", "padre", "hola", AHORA);
    assert.equal((await asistente.conversar("u-1", "padre", "hola", AHORA)).texto, TEXTO_MUY_SEGUIDO);
    assert.equal(pedidos.length, 20);
    assert.equal((await asistente.conversar("u-2", "padre", "hola", AHORA)).texto, "Respuesta", "otra cuenta no se ve afectada");
    assert.equal((await asistente.conversar("u-1", "padre", "hola", new Date(AHORA.getTime() + 11 * 60_000))).texto, "Respuesta", "pasada la ventana vuelve a andar");
  });
  test("ver observación: solo la de un hijo de esa cuenta, con autor, fecha y tipo", async () => {
    const { asistente } = armar();
    assert.equal(await asistente.verObservacion("u-1", "padre", "ob-1"), "Observación del 02/01 · felicitación\nLucía Peralta · Secretaría\n\nMuy buen trabajo.");
    assert.equal(await asistente.verObservacion("u-1", "padre", "ob-ajena"), null);
    assert.equal(await asistente.verObservacion("u-1", "profesor", "ob-1"), null);
  });
});
