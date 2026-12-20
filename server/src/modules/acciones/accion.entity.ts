import type { Rol } from "../../core/ports";

export type CanalDeAccion = "web" | "telegram";
export type EstadoDePropuesta = "pendiente" | "ejecutando" | "confirmada" | "fallida" | "cancelada" | "vencida";

// Lo que el asistente propone y la persona confirma con un botón. `datos` es exactamente lo que se ejecuta (ids y textos
// guardados al proponer): nunca lo que el modelo diga después.
export interface PropuestaDeAccion {
  id: string;
  tipo: string;
  usuarioId: string;
  rol: Rol;
  canal: CanalDeAccion;
  conversacionId: string | null;
  datos: Record<string, unknown>;
  // Lo que se le muestra a la persona antes de confirmar; lo arma el servidor.
  resumen: string;
  estado: EstadoDePropuesta;
  creadaEn: Date;
  venceEn: Date;
  tomadaEn: Date | null;
  resueltaEn: Date | null;
  // Por qué falló (corto, nunca el texto de un mensaje).
  detalle: string | null;
  mensajeTelegramId: number | null;
}

// Quién confirma o cancela: siempre sale de la sesión o del chat conectado, nunca de lo que diga el modelo.
export interface QuienActua {
  usuarioId: string;
  rol: Rol;
  canal: CanalDeAccion;
}

// Lo que ve el cliente de una propuesta (sin `datos`).
export interface PropuestaVisible {
  id: string;
  tipo: string;
  resumen: string;
  estado: EstadoDePropuesta;
  venceEn: Date;
  detalle: string | null;
}

export interface ResultadoDeAccion {
  estado: "confirmada" | "fallida" | "cancelada" | "ya-no-sirve";
  // Lo que se le muestra a la persona.
  texto: string;
}

// Una propuesta vencida que tenía su botón en Telegram: hay que sacárselo.
export interface VencidaConMensaje {
  usuarioId: string;
  mensajeTelegramId: number;
  // Lo que se mostró al proponer: el mensaje de Telegram lo conserva al vencer.
  resumen: string;
}
