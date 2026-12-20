import type { Rol } from "../../core/ports";
import type { PadreService } from "../padres/padre.service";
import type { ProfesorService } from "../profesores/profesor.service";
import type { ObservacionService } from "../observaciones/observacion.service";
import type { Boton } from "../telegram/telegram.api";
import type { AsistenteDeTelegram, RespuestaParaTelegram } from "../telegram/telegram.asistente";
import { formatearFecha, textoPlanoParaTelegram } from "./agente.formato";
import { CATEGORIAS, etiquetaDeAutor } from "./agente.herramientas.catalogo";
import type { AgenteService, QuienPregunta } from "./agente.service";

export const TEXTO_MUY_SEGUIDO = "Estás preguntando muy seguido. Probá de nuevo en unos minutos.";

// Una conversación sin movimiento por tanto tiempo se da por terminada: la pregunta siguiente empieza una nueva (sin historial viejo).
const INACTIVIDAD_MS = 2 * 3_600_000;
const VENTANA_MS = 10 * 60_000;
const MAXIMO_POR_VENTANA = 20;

// El asistente visto desde Telegram: la misma conversación, herramientas y verificador que la web, con el canal `telegram`. Quién pregunta
// sale de la cuenta del chat (nunca del mensaje). Los límites por cuenta están en memoria (alcanza con un solo servidor).
export class AsistenteParaTelegram implements AsistenteDeTelegram {
  private readonly recientes = new Map<string, number[]>();
  private readonly empezarDeNuevo = new Set<string>();

  constructor(
    private readonly agente: AgenteService,
    private readonly padres: PadreService,
    private readonly observaciones: ObservacionService,
    private readonly profesores: ProfesorService,
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  private async quien(usuarioId: string, rol: Rol): Promise<QuienPregunta> {
    if (rol === "padre") return { canal: "telegram", rol, usuarioId, padreId: (await this.padres.buscarPorUsuarioId(usuarioId)).id };
    if (rol === "profesor") return { canal: "telegram", rol, usuarioId, profesorId: (await this.profesores.buscarPorUsuarioId(usuarioId)).id };
    return { canal: "telegram", rol, usuarioId };
  }

  private haceLugar(usuarioId: string, ahora: Date): boolean {
    const desde = ahora.getTime() - VENTANA_MS;
    const marcas = (this.recientes.get(usuarioId) ?? []).filter((t) => t > desde);
    if (marcas.length >= MAXIMO_POR_VENTANA) {
      this.recientes.set(usuarioId, marcas);
      return false;
    }
    marcas.push(ahora.getTime());
    this.recientes.set(usuarioId, marcas);
    return true;
  }

  async conversar(usuarioId: string, rol: Rol, texto: string, ahora: Date = this.ahora()): Promise<RespuestaParaTelegram> {
    const quien = await this.quien(usuarioId, rol);
    if (!this.haceLugar(usuarioId, ahora)) return { texto: TEXTO_MUY_SEGUIDO, botones: [] };
    const clave = `${usuarioId}:${rol}`;
    const ultima = this.empezarDeNuevo.has(clave) ? null : await this.agente.ultimaConversacion(quien);
    this.empezarDeNuevo.delete(clave);
    const reciente = ultima && ahora.getTime() - ultima.ultimoMensajeEn.getTime() < INACTIVIDAD_MS ? ultima.conversacionId : undefined;
    const r = await this.agente.conversar(quien, { ...(reciente ? { conversacionId: reciente } : {}), mensaje: texto });
    // El servidor arma los botones; el modelo nunca ve ni elige los ids.
    const botones: Boton[][] = [];
    for (const a of r.acciones) if (a.type === "observaciones") for (const i of a.items) botones.push([{ texto: i.etiqueta, datos: `ob:${i.id}` }]);
    // Lo que el asistente propone hacer sale aparte (con Confirmar / Cancelar): el texto del modelo no lo reemplaza.
    const propuestas = r.acciones.flatMap((a) => (a.type === "propuesta" ? [{ id: a.id, resumen: a.resumen }] : []));
    return { texto: textoPlanoParaTelegram(r.respuesta), botones, ...(propuestas.length > 0 ? { propuestas } : {}) };
  }

  async nuevaConversacion(usuarioId: string, rol: Rol): Promise<void> {
    this.empezarDeNuevo.add(`${usuarioId}:${rol}`);
  }

  async verObservacion(usuarioId: string, rol: Rol, observacionId: string): Promise<string | null> {
    if (rol !== "padre") return null;
    const padre = await this.padres.buscarPorUsuarioId(usuarioId);
    const o = await this.observaciones.obtenerDeMiHijo(observacionId, padre.id);
    if (!o) return null;
    return `Observación del ${formatearFecha(o.fecha)} · ${CATEGORIAS[o.categoria] ?? "otra"}\n${etiquetaDeAutor(o.emisorNombre, o.emisorRol)}\n\n${o.texto}`;
  }
}
