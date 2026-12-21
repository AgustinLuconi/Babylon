import { DomainError } from "../../core/errors";
import type { Rol } from "../../core/ports";
import type { PadreService } from "../padres/padre.service";
import type { AccionesDeTelegram, ResultadoDePropuesta } from "../telegram/telegram.acciones";
import type { AccionService } from "./accion.service";

// Las acciones vistas desde Telegram (lo conecta container.ts): quién actúa sale de la cuenta del chat, nunca del mensaje.
export class AccionesParaTelegram implements AccionesDeTelegram {
  constructor(
    private readonly acciones: AccionService,
    private readonly padres: PadreService,
  ) {}

  async proponerMensaje(usuarioId: string, rol: Rol, texto: string): Promise<ResultadoDePropuesta> {
    if (rol !== "padre") return { ok: false, texto: "Esa acción no está disponible para tu cuenta." };
    try {
      const padre = await this.padres.buscarPorUsuarioId(usuarioId);
      const p = await this.acciones.proponerMensajeAlInstituto({ usuarioId, padreId: padre.id, canal: "telegram", conversacionId: null }, texto);
      return { ok: true, propuesta: { id: p.id, resumen: p.resumen } };
    } catch (error) {
      if (error instanceof DomainError) return { ok: false, texto: error.message };
      throw error;
    }
  }

  async confirmar(usuarioId: string, rol: Rol, id: string): Promise<{ estado: string; texto: string }> {
    return this.acciones.confirmar(id, { usuarioId, rol, canal: "telegram" });
  }

  async cancelar(usuarioId: string, rol: Rol, id: string): Promise<{ estado: string; texto: string }> {
    return this.acciones.cancelar(id, { usuarioId, rol, canal: "telegram" });
  }

  async resumenDe(usuarioId: string, id: string): Promise<string | null> {
    try {
      return (await this.acciones.obtener(id, { usuarioId })).resumen;
    } catch {
      return null;
    }
  }

  anotarMensaje(id: string, mensajeId: number): Promise<void> {
    return this.acciones.anotarMensajeDeTelegram(id, mensajeId);
  }
}
