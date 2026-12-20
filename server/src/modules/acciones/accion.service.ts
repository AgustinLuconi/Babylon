import { AuthorizationError, DemasiadosPedidosError, DomainError, EntityNotFoundError, ValidationError } from "../../core/errors";
import { ejecutarComo } from "../../core/autoria";
import type { Rol, UnitOfWork } from "../../core/ports";
import type { UsuarioRepository } from "../usuarios/usuario.repository";
import type { CanalDeAccion, PropuestaDeAccion, PropuestaVisible, QuienActua, ResultadoDeAccion, VencidaConMensaje } from "./accion.entity";
import {
  estadoVisible,
  haceUnaHora,
  inicioDelDiaEnArgentina,
  limiteDeColgada,
  nuevoIdDePropuesta,
  puedeProponer,
  resumenDeMensajeAlInstituto,
  TEXTO_CANCELADA,
  TEXTO_TOPE_DIARIO,
  TEXTO_YA_NO_SIRVE,
  topeDiarioAlcanzado,
  topePorHoraAlcanzado,
  venceEnDe,
  DIAS_DE_CONSERVACION,
} from "./accion.reglas";
import type { AccionRepository } from "./accion.repository";
import { RegistroDeAcciones, TIPO_MENSAJE_AL_INSTITUTO } from "./accion.tipos";

// Cada confirmación (o intento) queda en la misma auditoría que las herramientas del asistente: ids y tipos, nunca textos.
export interface AuditoriaDeAcciones {
  registrar(u: { conversacionId: string; usuarioId: string; rol: Rol; canal: CanalDeAccion; herramienta: string; argumentos: Record<string, unknown>; resultado: "ok" | "denegado" | "error"; detalle: string | null; ahora: Date }): Promise<void>;
}

export interface EntradaDePropuesta {
  tipo: string;
  usuarioId: string;
  rol: Rol;
  canal: CanalDeAccion;
  conversacionId: string | null;
  datos: Record<string, unknown>;
  resumen: string;
}

const HERRAMIENTA_DE_AUDITORIA = "confirmar_propuesta";
const TEXTO_CAMBIO_ALGO = "Mientras tanto cambió algo: pedímelo de nuevo.";
const TEXTO_SIN_ACCESO = "No se hizo nada: tu cuenta ya no tiene acceso para esto.";
const TEXTO_FALLO = "No pude hacerlo ahora. Probá de nuevo desde la app.";

// El motor de acciones: el modelo solo propone; la persona confirma con un botón y recién ahí se ejecuta el caso de uso de siempre,
// con los permisos de su cuenta y a su nombre. Una propuesta se toma una sola vez, vence a los 5 minutos y deja auditoría.
export class AccionService {
  constructor(
    private readonly repo: AccionRepository,
    private readonly registro: RegistroDeAcciones,
    private readonly usuarios: UsuarioRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly auditoria: AuditoriaDeAcciones,
    private readonly nuevoId: () => string = nuevoIdDePropuesta,
  ) {}

  // Una propuesta nueva cancela la anterior de la cuenta. En Telegram respeta el tope diario; cada tipo puede tener su tope por hora.
  async proponer(entrada: EntradaDePropuesta, ahora: Date = new Date()): Promise<PropuestaDeAccion> {
    const tipo = this.registro.get(entrada.tipo);
    if (!tipo || !puedeProponer(tipo.roles, tipo.canales, entrada.rol, entrada.canal)) throw new AuthorizationError("Esa acción no está disponible para tu cuenta");
    if (entrada.canal === "telegram") {
      const hoy = await this.repo.contarConfirmadas({ usuarioId: entrada.usuarioId, canal: "telegram", desde: inicioDelDiaEnArgentina(ahora) });
      if (topeDiarioAlcanzado(hoy)) throw new DemasiadosPedidosError(TEXTO_TOPE_DIARIO);
    }
    if (tipo.topePorHora) {
      const enLaHora = await this.repo.contarConfirmadas({ usuarioId: entrada.usuarioId, tipo: tipo.tipo, desde: haceUnaHora(ahora) });
      if (topePorHoraAlcanzado(enLaHora, tipo.topePorHora.maximo)) throw new DemasiadosPedidosError(tipo.topePorHora.texto);
    }
    const propuesta: PropuestaDeAccion = {
      id: this.nuevoId(),
      tipo: entrada.tipo,
      usuarioId: entrada.usuarioId,
      rol: entrada.rol,
      canal: entrada.canal,
      conversacionId: entrada.conversacionId,
      datos: entrada.datos,
      resumen: entrada.resumen,
      estado: "pendiente",
      creadaEn: ahora,
      venceEn: venceEnDe(ahora),
      tomadaEn: null,
      resueltaEn: null,
      detalle: null,
      mensajeTelegramId: null,
    };
    return this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.bloquearCuenta(entrada.usuarioId, tx);
      await this.repo.cancelarPendientesDe(entrada.usuarioId, ahora, tx);
      return this.repo.crear(propuesta, tx);
    });
  }

  // «Mandale un mensaje al instituto: …»: el texto va tal cual y el resumen lo arma el servidor.
  async proponerMensajeAlInstituto(quien: { usuarioId: string; padreId: string; canal: CanalDeAccion; conversacionId: string | null }, texto: string, ahora: Date = new Date()): Promise<PropuestaDeAccion> {
    const limpio = texto.trim();
    if (limpio === "" || limpio.length > 2000) throw new ValidationError("El mensaje tiene que tener entre 1 y 2000 caracteres");
    return this.proponer(
      { tipo: TIPO_MENSAJE_AL_INSTITUTO, usuarioId: quien.usuarioId, rol: "padre", canal: quien.canal, conversacionId: quien.conversacionId, datos: { padreId: quien.padreId, texto: limpio }, resumen: resumenDeMensajeAlInstituto(limpio) },
      ahora,
    );
  }

  async confirmar(id: string, quien: QuienActua, ahora: Date = new Date()): Promise<ResultadoDeAccion> {
    const previa = await this.repo.buscar(id);
    // Una propuesta de otra cuenta es como si no existiera: no se le dice nada de ella.
    const propia = previa && previa.usuarioId === quien.usuarioId ? previa : null;
    const tomada = await this.repo.tomarParaEjecutar(id, quien, ahora);
    if (!tomada) {
      await this.auditar(propia, quien, id, "denegado", propia ? `no se pudo tomar (${estadoVisible(propia, ahora)})` : "no es una propuesta de esta cuenta", ahora);
      return { estado: "ya-no-sirve", texto: TEXTO_YA_NO_SIRVE };
    }
    const terminar = async (estado: "confirmada" | "fallida", detalle: string | null, texto: string, resultado: "ok" | "denegado" | "error"): Promise<ResultadoDeAccion> => {
      await this.repo.marcarResultado(id, estado, detalle, ahora);
      await this.auditar(tomada, quien, id, resultado, detalle, ahora);
      return { estado, texto };
    };
    const tipo = this.registro.get(tomada.tipo);
    if (!tipo) return terminar("fallida", "tipo desconocido", TEXTO_FALLO, "error");
    // La cuenta tiene que seguir activa y con ese rol.
    const cuenta = await this.usuarios.findById(quien.usuarioId);
    if (!cuenta || cuenta.estado !== "activo" || !cuenta.roles.includes(quien.rol)) return terminar("fallida", "cuenta sin acceso", TEXTO_SIN_ACCESO, "denegado");
    const motivo = await tipo.reverificar(tomada);
    if (motivo) return terminar("fallida", motivo.slice(0, 120), TEXTO_CAMBIO_ALGO, "denegado");
    try {
      // A nombre de quien confirma: sin esto lo que entra por Telegram saldría en las pantallas como «el sistema».
      const texto = await ejecutarComo({ usuarioId: quien.usuarioId, rol: quien.rol }, () => tipo.ejecutar(tomada));
      return await terminar("confirmada", null, texto, "ok");
    } catch (error) {
      // Solo qué falló: nunca el texto de un mensaje.
      const dominio = error instanceof DomainError;
      return terminar("fallida", error instanceof Error ? error.name : "error", dominio ? error.message : TEXTO_FALLO, "error");
    }
  }

  async cancelar(id: string, quien: QuienActua, ahora: Date = new Date()): Promise<ResultadoDeAccion> {
    return (await this.repo.cancelar(id, quien, ahora)) ? { estado: "cancelada", texto: TEXTO_CANCELADA } : { estado: "ya-no-sirve", texto: TEXTO_YA_NO_SIRVE };
  }

  // Solo la dueña; otra cuenta recibe un 404.
  async obtener(id: string, quien: { usuarioId: string }, ahora: Date = new Date()): Promise<PropuestaVisible> {
    const p = await this.repo.buscar(id);
    if (!p || p.usuarioId !== quien.usuarioId) throw new EntityNotFoundError("Propuesta", id);
    return visible(p, ahora);
  }

  async pendiente(quien: QuienActua, ahora: Date = new Date()): Promise<PropuestaVisible | null> {
    const p = await this.repo.pendienteDe(quien, ahora);
    return p ? visible(p, ahora) : null;
  }

  // Cada minuto: las pendientes que vencieron y las que quedaron colgadas. Devuelve las que tenían botones en Telegram.
  async cerrarVencidas(ahora: Date = new Date()): Promise<VencidaConMensaje[]> {
    await this.repo.darPorColgadas(limiteDeColgada(ahora), ahora);
    return this.repo.vencerPendientes(ahora);
  }

  anotarMensajeDeTelegram(id: string, mensajeId: number): Promise<void> {
    return this.repo.anotarMensajeDeTelegram(id, mensajeId);
  }

  borrarAntiguas(ahora: Date = new Date()): Promise<number> {
    return this.repo.borrarAntiguas(new Date(ahora.getTime() - DIAS_DE_CONSERVACION * 86_400_000));
  }

  private auditar(p: PropuestaDeAccion | null, quien: QuienActua, id: string, resultado: "ok" | "denegado" | "error", detalle: string | null, ahora: Date) {
    return this.auditoria.registrar({
      conversacionId: p?.conversacionId ?? "sin-conversacion",
      usuarioId: quien.usuarioId,
      rol: quien.rol,
      canal: quien.canal,
      herramienta: HERRAMIENTA_DE_AUDITORIA,
      argumentos: { propuestaId: id, tipo: p?.tipo ?? null },
      resultado,
      detalle,
      ahora,
    });
  }
}

const visible = (p: PropuestaDeAccion, ahora: Date): PropuestaVisible => ({ id: p.id, tipo: p.tipo, resumen: p.resumen, estado: estadoVisible(p, ahora), venceEn: p.venceEn, detalle: p.estado === "fallida" ? p.detalle : null });
