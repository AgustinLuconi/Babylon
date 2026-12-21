import type { EntornoLlm, EsfuerzoDeRazonamiento } from "./agente.entorno";
import type { LlmClient } from "./agente.llm";
import { FallbackLlmClient } from "./agente.llm.fallback";
import { FakeLlmClient } from "./agente.llm.falso";
import { OpenAICompatibleLlmClient } from "./agente.llm.openai";
import { PrivacidadLlmClient } from "./agente.llm.privacidad";

export { PROVEEDORES_LLM } from "./agente.entorno";

// OpenRouter: solo endpoints sin retención de datos (ZDR) y que no recolectan lo enviado. Si un modelo :free deja de cumplirlo,
// OpenRouter rechaza el pedido en vez de mandarlo a otro lado (y la cadena pasa al siguiente proveedor).
export const POLITICA_OPENROUTER = { provider: { zdr: true, data_collection: "deny" } };

// Gemini 3 exige una firma de pensamiento en cada llamada a herramienta del turno (400 si falta). Las suyas se le devuelven
// tal cual; a una llamada que pidió otro proveedor de la cadena le va el relleno que documenta Google para ese caso.
export const RELLENO_FIRMA_GEMINI = { google: { thought_signature: "skip_thought_signature_validator" } };

// Piso del tope de tokens en OpenRouter: muse-ember razona antes de responder y con 400 tokens se cortaba sin contestar
// (2026-12-11). OpenRouter no tiene cupo por tokens (sí 50 pedidos por día), así que un piso alto no cuesta cupo.
export const MAX_TOKENS_MINIMO_OPENROUTER = 2000;
// Los gpt-oss razonan antes de contestar: con el tope de la pregunta (400) el razonamiento se come todo y la respuesta sale cortada.
export const MAX_TOKENS_MINIMO_GPT_OSS = 1000;

// Lo propio de cada proveedor que no cambia entre pedidos: un solo lugar para el sistema y para el script de modelos.
export function opcionesDeProveedor(proveedor: string, modelo = "", esfuerzoGptOss: EsfuerzoDeRazonamiento = "low"): {
  cuerpoExtra?: Record<string, unknown>;
  extraEnLlamadasAjenas?: Record<string, unknown>;
  maxTokensMinimo?: number;
  sinTemperatura?: boolean;
} {
  if (proveedor === "openrouter") return { cuerpoExtra: POLITICA_OPENROUTER, maxTokensMinimo: MAX_TOKENS_MINIMO_OPENROUTER };
  // Gemini 3.x: `temperature` en desuso (la API lo ignora y lo rechazará en próximas generaciones).
  if (proveedor === "gemini") return { extraEnLlamadasAjenas: RELLENO_FIRMA_GEMINI, sinTemperatura: true };
  if (/(^|\/)gpt-oss/.test(modelo)) {
    // Solo Groq documenta estos dos campos para gpt-oss 20B/120B: poco razonamiento y sin devolverlo (no se usa) = respuestas más rápidas.
    const groq = proveedor === "groq" ? { cuerpoExtra: { reasoning_effort: esfuerzoGptOss, include_reasoning: false } } : {};
    return { maxTokensMinimo: MAX_TOKENS_MINIMO_GPT_OSS, ...groq };
  }
  return {};
}

const avisarTapado = (n: number) => console.warn(`[agente] se taparon datos personales en ${n} mensaje(s) antes de mandarlos al modelo`);

// Qué cliente de modelos usa el sistema, según el entorno. `null` = no hay proveedor configurado: el agente responde su texto
// fijo ("El asistente no está disponible"). Todo cliente real va envuelto en `PrivacidadLlmClient` (última barrera).
export function elegirLlmClient(e: EntornoLlm): LlmClient | null {
  const cliente = clienteSegun(e);
  return cliente && e.modo !== "fake" ? new PrivacidadLlmClient(cliente, avisarTapado) : cliente;
}

function clienteSegun(e: EntornoLlm): LlmClient | null {
  switch (e.modo) {
    case "apagado":
      return null;
    case "fake":
      return new FakeLlmClient([], "fake", { texto: "Respuesta de prueba del asistente (LLM_MODE=fake).", llamadas: [], modelo: "fake", fin: "texto" });
    case "fallback":
      return new FallbackLlmClient(
        e.cadena.map(
          (c) =>
            new OpenAICompatibleLlmClient({
              // Proveedor y modelo: cada eslabón se distingue en los registros y en las firmas de Gemini.
              nombre: `${c.proveedor}/${c.model}`,
              baseURL: c.baseURL,
              apiKey: c.apiKey,
              model: c.model,
              timeoutMs: e.timeoutMs,
              ...opcionesDeProveedor(c.proveedor, c.model, e.esfuerzoGptOss),
            }),
        ),
        {
          // Cada intento queda en el registro con su motivo (el detalle ya es el mensaje propio, sin datos ni clave).
          maximoPorLlamadaMs: e.timeoutMs,
          alCambiar: (proveedor, motivo, detalle) => console.warn(`[agente] ${proveedor} no disponible (${motivo}) → ${detalle}: se prueba el siguiente`),
          alSaltear: (proveedor, porque) => console.warn(`[agente] ${proveedor} salteado: ${porque}`),
        },
      );
  }
}
