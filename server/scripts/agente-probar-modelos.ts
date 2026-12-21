// Prueba modelos para el asistente: ¿piden la herramienta correcta, con argumentos válidos, contestan en español, breve y sin
// inventar? Usa SOLO datos inventados (agente-probar-modelos.casos.ts): nunca lee la base.
//
//   pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor groq --modelos openai/gpt-oss-120b,qwen/qwen3.8-27b
//   pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor zai --listar                     (ids que acepta Z.ai)
//   pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor fake --modelos x          (sin red: comprueba el script)
//
// Opciones: --repetir N (corre cada caso N veces), --pausa MS (entre llamadas, para no pasarse del límite gratuito; 2500 por
// defecto), --listar (muestra los ids de modelo que acepta el proveedor), --reintentos N (reintenta una llamada ante un 503 o un tiempo agotado, esperando 5, 10, 20 s…), --detalle (muestra
// cada respuesta). La clave sale del entorno: <PROVEEDOR>_API_KEY. Cada caso informa los tokens que gastó (entrada + salida de
// todas sus vueltas): es lo que cuenta contra el cupo por minuto de Groq (8.000).
import "dotenv/config";
import { setTimeout as esperar } from "node:timers/promises";
import { PROVEEDORES_LLM } from "../src/modules/agente/agente.entorno";
import { opcionesDeProveedor } from "../src/modules/agente/agente.llm.elegir";
import { LlmNoDisponibleError, type LlmClient, type MensajeLlm, type RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import { OpenAICompatibleLlmClient } from "../src/modules/agente/agente.llm.openai";
import { CASOS, ejecutarHerramientaDePrueba, evaluarCaso, HERRAMIENTAS_DE_PRUEBA, PROMPT_DE_PRUEBA, type EvaluacionDeCaso, type TrazaDeCaso } from "./agente-probar-modelos.casos";

const MAX_VUELTAS = 3;

function opcion(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function crearCliente(proveedor: string, modelo: string, timeoutMs: number): LlmClient {
  if (proveedor === "fake") return new FakeLlmClient([], "fake", { texto: "¡Hola! Soy una respuesta de prueba.", llamadas: [], modelo: "fake", fin: "texto" });
  if (!(proveedor in PROVEEDORES_LLM)) throw new Error(`Proveedor desconocido: ${proveedor} (groq, gemini, openrouter, zai o fake).`);
  const variable = `${proveedor.toUpperCase()}_API_KEY`;
  const apiKey = process.env[variable]?.trim();
  if (!apiKey) throw new Error(`Falta ${variable} en el entorno (server/.env).`);
  // Igual que en producción: OpenRouter solo a endpoints sin retención ni recolección de datos; Gemini con sus firmas.
  return new OpenAICompatibleLlmClient({ nombre: `${proveedor}/${modelo}`, baseURL: PROVEEDORES_LLM[proveedor as keyof typeof PROVEEDORES_LLM], apiKey, model: modelo, timeoutMs, ...opcionesDeProveedor(proveedor, modelo) });
}

// El mismo recorrido que hará el agente, en chico: hasta 3 vueltas ejecutando las herramientas falsas.
// Ante un 503 o un tiempo agotado (picos de demanda, típicos de Gemini) se reintenta la misma llamada: 5, 10, 20 s…
let reintentosHechos = 0;
async function chatConReintentos(llm: LlmClient, mensajes: MensajeLlm[], reintentos: number): Promise<RespuestaLlm> {
  for (let intento = 0; ; intento++) {
    try {
      return await llm.chat(mensajes, HERRAMIENTAS_DE_PRUEBA, { maxTokens: 400 });
    } catch (e) {
      const pasajero = e instanceof LlmNoDisponibleError && (e.motivo === "servidor" || e.motivo === "tiempo");
      if (!pasajero || intento >= reintentos) throw e;
      reintentosHechos++;
      await esperar(5000 * 2 ** intento);
    }
  }
}

// Además de lo que evalúa el caso: tokens de todas las vueltas y el pedido más grande (la última vuelta lleva todo el historial).
type Traza = TrazaDeCaso & { modeloReal: string | null; fin?: string; tokens: number; entradaMax: number };

async function correrCaso(llm: LlmClient, pregunta: string, pausaMs: number, reintentos: number): Promise<Traza> {
  const mensajes: MensajeLlm[] = [
    { rol: "sistema", texto: PROMPT_DE_PRUEBA },
    { rol: "usuario", texto: pregunta },
  ];
  const traza: Traza = { llamadas: [], respuesta: null, modeloReal: null, tokens: 0, entradaMax: 0 };
  try {
    for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
      if (vuelta > 0) await esperar(pausaMs);
      const r = await chatConReintentos(llm, mensajes, reintentos);
      traza.modeloReal = r.modelo;
      traza.fin = r.fin;
      if (r.uso) {
        traza.tokens += r.uso.entrada + r.uso.salida;
        traza.entradaMax = Math.max(traza.entradaMax, r.uso.entrada);
      }
      if (r.llamadas.length === 0) {
        traza.respuesta = r.texto?.trim() ?? null;
        return traza;
      }
      mensajes.push({ rol: "asistente", texto: r.texto, llamadas: r.llamadas });
      for (const l of r.llamadas) {
        const resultado = ejecutarHerramientaDePrueba(l.nombre, l.argumentos);
        traza.llamadas.push({ nombre: l.nombre, argumentosValidos: resultado.argumentosValidos });
        mensajes.push({ rol: "herramienta", llamadaId: l.id, contenido: resultado.contenido });
      }
    }
    traza.error = "sin respuesta final en 3 vueltas";
  } catch (e) {
    traza.error = e instanceof Error ? e.message : String(e);
  }
  return traza;
}

// Los ids que acepta el proveedor de verdad (GET /models), para no adivinar un nombre de modelo: p. ej. el de GLM-4.7-Flash,
// que la documentación de Z.ai solo nombra en la tabla de precios. No muestra la clave.
async function listarModelos(proveedor: string) {
  if (!(proveedor in PROVEEDORES_LLM)) throw new Error(`--listar necesita un proveedor directo (${Object.keys(PROVEEDORES_LLM).join(", ")}).`);
  const variable = `${proveedor.toUpperCase()}_API_KEY`;
  const apiKey = process.env[variable]?.trim();
  if (!apiKey) throw new Error(`Falta ${variable} en el entorno (server/.env).`);
  const base = PROVEEDORES_LLM[proveedor as keyof typeof PROVEEDORES_LLM].replace(/\/$/, "");
  const r = await fetch(`${base}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!r.ok) throw new Error(`${proveedor}: GET /models respondió ${r.status}`);
  const cuerpo = (await r.json()) as { data?: { id: string }[] };
  for (const id of (cuerpo.data ?? []).map((m) => m.id).sort()) console.log(id);
}

const marca = (v: boolean) => (v ? "sí" : "NO");

async function main() {
  const proveedor = opcion("proveedor");
  if (!proveedor) throw new Error("Indicá --proveedor (groq, gemini, openrouter, zai o fake).");
  const modelos = (opcion("modelos") ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  const repetir = Math.max(1, Number(opcion("repetir") ?? 1));
  const pausaMs = Math.max(0, Number(opcion("pausa") ?? (proveedor === "fake" ? 0 : 2500)));
  const reintentos = Math.max(0, Number(opcion("reintentos") ?? 0));
  const detalle = process.argv.includes("--detalle");
  if (process.argv.includes("--listar")) return listarModelos(proveedor);
  if (modelos.length === 0) throw new Error("Indicá --modelos a,b,c");

  const resumen: { modelo: string; aciertos: number; total: number; msTotal: number; errores: number; reales: Set<string>; tokens: number; entradaMax: number }[] = [];
  for (const modelo of modelos) {
    const llm = crearCliente(proveedor, modelo, 20_000);
    const fila = { modelo, aciertos: 0, total: 0, msTotal: 0, errores: 0, reales: new Set<string>(), tokens: 0, entradaMax: 0 };
    console.log(`\n== ${proveedor} / ${modelo}`);
    console.log("caso      herr  args  dato  esp   breve sinInv  ok    ms     tokens");
    for (let i = 0; i < repetir; i++) {
      for (const caso of CASOS) {
        const inicio = Date.now();
        const traza = await correrCaso(llm, caso.pregunta, pausaMs, reintentos);
        const ms = Date.now() - inicio;
        const e: EvaluacionDeCaso = evaluarCaso(caso, traza);
        fila.total++;
        fila.msTotal += ms;
        if (e.ok) fila.aciertos++;
        if (traza.error) fila.errores++;
        if (traza.modeloReal) fila.reales.add(traza.modeloReal);
        fila.tokens += traza.tokens;
        fila.entradaMax = Math.max(fila.entradaMax, traza.entradaMax);
        const celdas = [e.herramienta, e.argumentos, e.dato, e.espanol, e.breve, e.sinInventar, e.ok].map((v) => marca(v).padEnd(5));
        console.log(`${caso.id.padEnd(9)} ${celdas.join(" ")} ${String(ms).padStart(5)} ${String(traza.tokens || "—").padStart(6)}${traza.error ? `  ERROR: ${traza.error}` : ""}`);
        if (detalle) console.log(`          → [${traza.llamadas.map((l) => l.nombre).join(", ")}] ${traza.respuesta || `(sin respuesta; fin: ${traza.fin ?? "?"})`}`);
        await esperar(pausaMs);
      }
    }
    resumen.push(fila);
  }

  console.log("\n== Resumen");
  for (const f of resumen) {
    const pct = Math.round((100 * f.aciertos) / f.total);
    console.log(`${f.modelo}: ${f.aciertos}/${f.total} (${pct} %), ${Math.round(f.msTotal / f.total)} ms por caso, ${f.errores} errores, ${Math.round(f.tokens / f.total)} tokens por caso (pedido más grande: ${f.entradaMax} de entrada); respondió: ${[...f.reales].join(", ") || "—"}`);
  }
  if (reintentosHechos > 0) console.log(`(${reintentosHechos} llamada(s) reintentada(s) por 503 o tiempo agotado)`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
