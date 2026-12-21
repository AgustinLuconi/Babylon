// Mismos nombres que en el server (no comparten código).
export type AccionDelAgente = { type: "navigate"; path: string } | { type: "tutorial"; id: string } | { type: "crear_cuenta"; clave: string } | { type: "propuesta"; id: string; resumen: string; venceEn: string };

// Una acción que el asistente propone (módulo acciones/ del server): se muestra con Confirmar / Cancelar y recién al confirmar se hace.
// `texto` es lo que dijo el servidor al resolverla (el resultado o por qué no se pudo).
export interface PropuestaDelAsistente {
  id: string;
  resumen: string;
  venceEn: string;
  estado: "pendiente" | "confirmada" | "fallida" | "cancelada" | "vencida" | "ya-no-sirve";
  texto?: string;
}

export interface PropuestaVisible {
  id: string;
  tipo: string;
  resumen: string;
  estado: "pendiente" | "ejecutando" | "confirmada" | "fallida" | "cancelada" | "vencida";
  venceEn: string;
}

export interface ResultadoDeAccion {
  estado: "confirmada" | "fallida" | "cancelada" | "ya-no-sirve";
  texto: string;
}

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
  // Lo que el asistente propone hacer con este mensaje (tarjeta con Confirmar / Cancelar).
  propuesta?: PropuestaDelAsistente;
}

export const MAX_MENSAJE_ASISTENTE = 1000;
