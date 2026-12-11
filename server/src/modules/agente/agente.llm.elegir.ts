import type { EntornoLlm } from "./agente.entorno";
import type { LlmClient } from "./agente.llm";
import { FallbackLlmClient } from "./agente.llm.fallback";
import { FakeLlmClient } from "./agente.llm.falso";
import { OpenAICompatibleLlmClient } from "./agente.llm.openai";
import { PrivacidadLlmClient } from "./agente.llm.privacidad";

export { PROVEEDORES_LLM } from "./agente.entorno";

// OpenRouter: solo endpoints sin retención de datos (ZDR) y que no recolectan lo enviado. Si un modelo :free deja de cumplirlo,
// OpenRouter rechaza el pedido en vez de mandarlo a otro lado (y la cadena pasa al siguiente proveedor).
export const POLITICA_OPENROUTER = { provider: { zdr: true, data_collection: "deny" } };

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
    case "freellmapi":
      return new OpenAICompatibleLlmClient({ nombre: "freellmapi", ...e.conexion, timeoutMs: e.timeoutMs });
    case "fallback":
      return new FallbackLlmClient(
        e.cadena.map(
          (c) =>
            new OpenAICompatibleLlmClient({
              nombre: c.proveedor,
              baseURL: c.baseURL,
              apiKey: c.apiKey,
              model: c.model,
              timeoutMs: e.timeoutMs,
              ...(c.proveedor === "openrouter" ? { cuerpoExtra: POLITICA_OPENROUTER } : {}),
            }),
        ),
        { alCambiar: (proveedor, motivo) => console.warn(`[agente] ${proveedor} no disponible (${motivo}): se prueba el siguiente`) },
      );
  }
}
