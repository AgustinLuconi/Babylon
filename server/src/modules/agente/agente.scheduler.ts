import { programarTareaDiaria } from "../../core/tareaDiaria";
import type { AgenteRepository } from "./agente.repository";

const DIA_MS = 24 * 60 * 60 * 1000;
// Conversaciones: 90 días sin mensajes. Auditoría (sin textos): 1 año.
export const DIAS_DE_CONVERSACION = 90;
export const DIAS_DE_AUDITORIA = 365;

export async function limpiarAgente(repo: AgenteRepository, ahora: Date = new Date()): Promise<{ conversaciones: number; usos: number }> {
  const conversaciones = await repo.borrarConversacionesAntiguas(new Date(ahora.getTime() - DIAS_DE_CONVERSACION * DIA_MS));
  const usos = await repo.borrarUsosAntiguos(new Date(ahora.getTime() - DIAS_DE_AUDITORIA * DIA_MS));
  return { conversaciones, usos };
}

export function iniciarLimpiezaDelAgente(repo: AgenteRepository): void {
  programarTareaDiaria("agente-limpieza", async () => {
    await limpiarAgente(repo);
  });
}
