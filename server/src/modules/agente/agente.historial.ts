import type { MensajeAgente } from "./agente.entity";

export const MENSAJES_DE_HISTORIAL = 10;
export const CARACTERES_DE_HISTORIAL = 6_000;

// Qué parte de la conversación vuelve a viajar al modelo: los últimos mensajes de texto (nunca resultados de herramientas:
// los datos se vuelven a pedir, así no viajan viejos), hasta un tope de caracteres. Si un solo mensaje ya pasa el tope, no va.
export function recortarHistorial(mensajes: MensajeAgente[], maxMensajes = MENSAJES_DE_HISTORIAL, maxCaracteres = CARACTERES_DE_HISTORIAL): MensajeAgente[] {
  const elegidos: MensajeAgente[] = [];
  let total = 0;
  for (const m of mensajes.slice(-maxMensajes).reverse()) {
    if (total + m.texto.length > maxCaracteres) break;
    total += m.texto.length;
    elegidos.unshift(m);
  }
  // Que no arranque con una respuesta del asistente sin su pregunta.
  while (elegidos[0]?.autor === "asistente") elegidos.shift();
  return elegidos;
}
