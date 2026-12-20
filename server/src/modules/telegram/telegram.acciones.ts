import type { Rol } from "../../core/ports";

// Lo que Telegram necesita del motor de acciones. Lo implementa `acciones/accion.telegram.ts` y lo inyecta `container.ts`: telegram/ no
// importa acciones/ y el motor no conoce a Telegram.
export interface PropuestaParaTelegram {
  id: string;
  // El texto que se muestra arriba de los botones Confirmar / Cancelar; lo arma el servidor.
  resumen: string;
}

export type ResultadoDePropuesta = { ok: true; propuesta: PropuestaParaTelegram } | { ok: false; texto: string };

export interface AccionesDeTelegram {
  // «Mandale este mensaje al instituto»: propone (no manda nada hasta que se confirme).
  proponerMensaje(usuarioId: string, rol: Rol, texto: string): Promise<ResultadoDePropuesta>;
  // Confirmar o cancelar con los botones; devuelve el texto con el que se reemplaza el mensaje.
  confirmar(usuarioId: string, rol: Rol, id: string): Promise<{ estado: string; texto: string }>;
  cancelar(usuarioId: string, rol: Rol, id: string): Promise<{ estado: string; texto: string }>;
  // El resumen que se mostró al proponer (null si la propuesta no es de esta cuenta): el mensaje lo conserva al confirmar, cancelar o vencer.
  resumenDe(usuarioId: string, id: string): Promise<string | null>;
  // Se anota el mensaje con los botones para poder sacárselos si la propuesta vence.
  anotarMensaje(id: string, mensajeId: number): Promise<void>;
}
