// Mismos nombres que en el server (no comparten código).
export type AccionDelAgente = { type: "navigate"; path: string } | { type: "tutorial"; id: string };

export interface RespuestaDelAsistente {
  conversacionId: string;
  respuesta: string;
  acciones: AccionDelAgente[];
}

export interface ConversacionDelAsistente {
  conversacionId: string;
  mensajes: { autor: "usuario" | "asistente"; texto: string }[];
}

export interface MensajeDelAsistente {
  id: number;
  autor: "usuario" | "asistente";
  texto: string;
  // Un mensaje del asistente que es un aviso de error (no una respuesta del modelo).
  error?: boolean;
}

export const MAX_MENSAJE_ASISTENTE = 1000;
