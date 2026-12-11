// Prueba modelos para el asistente: ¿piden la herramienta correcta, con argumentos válidos, contestan en español, breve y sin
// inventar? Usa SOLO datos inventados (agente-probar-modelos.casos.ts): nunca lee la base.
//
//   pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor freellmapi --modelos auto:babylon
//   pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor groq --modelos llama-3.3-70b-versatile,openai/gpt-oss-120b
//   pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor fake --modelos x          (sin red: comprueba el script)
//
// Opciones: --repetir N (corre cada caso N veces), --pausa MS (entre llamadas, para no pasarse del límite gratuito; 2500 por
// defecto), --detalle (muestra cada respuesta). La clave sale del entorno: LLM_API_KEY (freellmapi) o <PROVEEDOR>_API_KEY.
import "dotenv/config";
import { setTimeout as esperar } from "node:timers/promises";
import { PROVEEDORES_LLM } from "../src/modules/agente/agente.entorno";
import { POLITICA_OPENROUTER } from "../src/modules/agente/agente.llm.elegir";
import type { LlmClient, MensajeLlm } from "../src/modules/agente/agente.llm";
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
  if (proveedor === "freellmapi") {
    const baseURL = process.env.LLM_BASE_URL?.trim();
    const apiKey = process.env.LLM_API_KEY?.trim();
    if (!baseURL || !apiKey) throw new Error("Faltan LLM_BASE_URL y LLM_API_KEY en el entorno (server/.env).");
    return new OpenAICompatibleLlmClient({ nombre: "freellmapi", baseURL, apiKey, model: modelo, timeoutMs });
  }
  if (!(proveedor in PROVEEDORES_LLM)) throw new Error(`Proveedor desconocido: ${proveedor} (freellmapi, groq, gemini, openrouter o fake).`);
  const variable = `${proveedor.toUpperCase()}_API_KEY`;
  const apiKey = process.env[variable]?.trim();
  if (!apiKey) throw new Error(`Falta ${variable} en el entorno (server/.env).`);
  // Igual que en producción: OpenRouter solo a endpoints sin retención ni recolección de datos.
  const cuerpoExtra = proveedor === "openrouter" ? POLITICA_OPENROUTER : undefined;
  return new OpenAICompatibleLlmClient({ nombre: proveedor, baseURL: PROVEEDORES_LLM[proveedor as keyof typeof PROVEEDORES_LLM], apiKey, model: modelo, timeoutMs, cuerpoExtra });
}

// El mismo recorrido que hará el agente, en chico: hasta 3 vueltas ejecutando las herramientas falsas.
async function correrCaso(llm: LlmClient, pregunta: string, pausaMs: number): Promise<TrazaDeCaso & { modeloReal: string | null }> {
  const mensajes: MensajeLlm[] = [
    { rol: "sistema", texto: PROMPT_DE_PRUEBA },
    { rol: "usuario", texto: pregunta },
  ];
  const traza: TrazaDeCaso & { modeloReal: string | null } = { llamadas: [], respuesta: null, modeloReal: null };
  try {
    for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
      if (vuelta > 0) await esperar(pausaMs);
      const r = await llm.chat(mensajes, HERRAMIENTAS_DE_PRUEBA, { maxTokens: 400 });
      traza.modeloReal = r.modelo;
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

const marca = (v: boolean) => (v ? "sí" : "NO");

async function main() {
  const proveedor = opcion("proveedor") ?? "freellmapi";
  const modelos = (opcion("modelos") ?? "").split(",").map((m) => m.trim()).filter(Boolean);
  const repetir = Math.max(1, Number(opcion("repetir") ?? 1));
  const pausaMs = Math.max(0, Number(opcion("pausa") ?? (proveedor === "fake" ? 0 : 2500)));
  const detalle = process.argv.includes("--detalle");
  if (modelos.length === 0) throw new Error("Indicá --modelos a,b,c");

  const resumen: { modelo: string; aciertos: number; total: number; msTotal: number; errores: number; reales: Set<string> }[] = [];
  for (const modelo of modelos) {
    const llm = crearCliente(proveedor, modelo, 20_000);
    const fila = { modelo, aciertos: 0, total: 0, msTotal: 0, errores: 0, reales: new Set<string>() };
    console.log(`\n== ${proveedor} / ${modelo}`);
    console.log("caso      herr  args  dato  esp   breve sinInv  ok    ms");
    for (let i = 0; i < repetir; i++) {
      for (const caso of CASOS) {
        const inicio = Date.now();
        const traza = await correrCaso(llm, caso.pregunta, pausaMs);
        const ms = Date.now() - inicio;
        const e: EvaluacionDeCaso = evaluarCaso(caso, traza);
        fila.total++;
        fila.msTotal += ms;
        if (e.ok) fila.aciertos++;
        if (traza.error) fila.errores++;
        if (traza.modeloReal) fila.reales.add(traza.modeloReal);
        const celdas = [e.herramienta, e.argumentos, e.dato, e.espanol, e.breve, e.sinInventar, e.ok].map((v) => marca(v).padEnd(5));
        console.log(`${caso.id.padEnd(9)} ${celdas.join(" ")} ${String(ms).padStart(5)}${traza.error ? `  ERROR: ${traza.error}` : ""}`);
        if (detalle) console.log(`          → [${traza.llamadas.map((l) => l.nombre).join(", ")}] ${traza.respuesta ?? "(sin respuesta)"}`);
        await esperar(pausaMs);
      }
    }
    resumen.push(fila);
  }

  console.log("\n== Resumen");
  for (const f of resumen) {
    const pct = Math.round((100 * f.aciertos) / f.total);
    console.log(`${f.modelo}: ${f.aciertos}/${f.total} (${pct} %), ${Math.round(f.msTotal / f.total)} ms por caso, ${f.errores} errores; respondió: ${[...f.reales].join(", ") || "—"}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
