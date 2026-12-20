import type { Rol } from "../../core/ports";
import type { Boton } from "./telegram.api";

// Lo que Telegram necesita del asistente de IA. Lo implementa `agente/agente.telegram.ts` y lo inyecta `container.ts`: telegram/ no
// conoce al agente ni a sus herramientas, y el agente no conoce a Telegram.
export interface RespuestaParaTelegram {
  texto: string;
  botones: Boton[][];
  // Lo que el asistente propone hacer (un mensaje al instituto…): cada una sale como mensaje aparte con «Confirmar» / «Cancelar».
  propuestas?: { id: string; resumen: string }[];
}

export interface AsistenteDeTelegram {
  // Una pregunta escrita por la cuenta (con el rol con el que trabaja en ese chat). Nunca lanza por un límite o una caída: devuelve un texto.
  conversar(usuarioId: string, rol: Rol, texto: string, ahora?: Date): Promise<RespuestaParaTelegram>;
  // «/nueva»: la próxima pregunta empieza una conversación sin historial.
  nuevaConversacion(usuarioId: string, rol: Rol): Promise<void>;
  // El botón «Ver observación»: el texto, solo si es de un hijo de esa cuenta; null si no existe o no es suya.
  verObservacion(usuarioId: string, rol: Rol, observacionId: string): Promise<string | null>;
}
