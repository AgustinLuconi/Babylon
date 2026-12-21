import { z } from "zod";
import type { Rol } from "../../core/ports";
import type { ChatService } from "../chats/chat.service";
import type { PadreService } from "../padres/padre.service";
import type { CanalDeAccion, PropuestaDeAccion } from "./accion.entity";

// Cada tipo de acción dice quién puede proponerla, cómo se vuelve a comprobar antes de ejecutar y qué caso de uso de siempre llama.
// Los tipos reciben los services por constructor (los arma container.ts): nunca Prisma.
export interface DefinicionDeAccion {
  tipo: string;
  roles: Rol[];
  canales: CanalDeAccion[];
  // Tope de confirmaciones por hora por cuenta (opcional), con el texto que se le da a la persona.
  topePorHora?: { maximo: number; texto: string };
  // null si todavía vale; si no, el motivo (se le muestra «mientras tanto cambió algo: pedímelo de nuevo»).
  reverificar(propuesta: PropuestaDeAccion): Promise<string | null>;
  // Ejecuta con el caso de uso de siempre (ya dentro de `ejecutarComo` de la cuenta). Devuelve el texto del resultado.
  ejecutar(propuesta: PropuestaDeAccion): Promise<string>;
}

export const TIPO_MENSAJE_AL_INSTITUTO = "mensaje_al_instituto";
// Un responsable manda como mucho 5 mensajes por hora al instituto por la vía del asistente (la pantalla Mensajes no tiene este tope).
export const MAX_MENSAJES_AL_INSTITUTO_POR_HORA = 5;

export const datosDeMensajeSchema = z.object({ padreId: z.string().min(1), texto: z.string().min(1).max(2000) }).strict();
export type DatosDeMensajeAlInstituto = z.infer<typeof datosDeMensajeSchema>;

// El responsable le escribe al instituto: queda en Mensajes como si lo hubiera escrito en la pantalla (mismo caso de uso).
export function accionMensajeAlInstituto(chats: ChatService, padres: PadreService): DefinicionDeAccion {
  return {
    tipo: TIPO_MENSAJE_AL_INSTITUTO,
    roles: ["padre"],
    canales: ["web", "telegram"],
    topePorHora: { maximo: MAX_MENSAJES_AL_INSTITUTO_POR_HORA, texto: "Ya mandaste varios mensajes en la última hora. Escribí desde Mensajes en la app." },
    async reverificar(p) {
      const datos = datosDeMensajeSchema.safeParse(p.datos);
      if (!datos.success) return "La propuesta no es válida";
      try {
        return (await padres.buscarPorUsuarioId(p.usuarioId)).id === datos.data.padreId ? null : "La ficha de la cuenta cambió";
      } catch {
        return "La cuenta ya no tiene una ficha de responsable";
      }
    },
    async ejecutar(p) {
      const { padreId, texto } = datosDeMensajeSchema.parse(p.datos);
      const chat = await chats.miConversacion(padreId);
      await chats.enviarMensaje(chat.id, texto, p.usuarioId, "padre", padreId);
      return "Listo: mensaje enviado al instituto.";
    },
  };
}

export class RegistroDeAcciones {
  private readonly porTipo = new Map<string, DefinicionDeAccion>();
  constructor(definiciones: DefinicionDeAccion[]) {
    for (const d of definiciones) this.porTipo.set(d.tipo, d);
  }
  get(tipo: string): DefinicionDeAccion | undefined {
    return this.porTipo.get(tipo);
  }
}
