import type { Rol } from "../../core/ports";
import type { AlumnoConClave, CanalAgente } from "./agente.contexto";

// Una conversación con el asistente. Web: de una cuenta en un rol; WhatsApp (Fase 4): de un teléfono.
export interface ConversacionAgente {
  id: string;
  canal: CanalAgente;
  usuarioId: string | null;
  telefono: string | null;
  rol: Rol;
  // Para el instituto: los alumnos que encontró `buscar_alumno` en esta conversación, con su clave (a1, a2…). Para un
  // responsable queda vacío: sus claves se arman en cada pedido desde sus alumnos.
  claves: AlumnoConClave[];
  creadaEn: Date;
  ultimoMensajeEn: Date;
}

export type AutorMensajeAgente = "usuario" | "asistente";

export interface MensajeAgente {
  id: string;
  conversacionId: string;
  autor: AutorMensajeAgente;
  texto: string;
  // Qué eslabón de la cadena respondió (p. ej. "groq/openai/gpt-oss-120b"); null en los mensajes del usuario y en las
  // respuestas fijas.
  modelo: string | null;
  creadoEn: Date;
}

// `descartado`: no es una herramienta sino el verificador (`herramienta` = "verificador_de_respuesta"): la respuesta de un
// modelo traía datos que no salieron de ninguna herramienta y se le preguntó al siguiente.
export type ResultadoDeUso = "ok" | "denegado" | "error" | "descartado";

// Auditoría: una fila por herramienta pedida. Sin textos de la conversación y con claves cortas, nunca ids ni datos personales.
export interface UsoHerramientaAgente {
  id: string;
  conversacionId: string;
  usuarioId: string | null;
  telefono: string | null;
  rol: Rol;
  canal: CanalAgente;
  herramienta: string;
  argumentos: Record<string, unknown>;
  resultado: ResultadoDeUso;
  detalle: string | null;
  duracionMs: number;
  creadoEn: Date;
}
