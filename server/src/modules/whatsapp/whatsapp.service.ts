import { randomUUID } from "node:crypto";
import { sinAnuncios } from "../../core/eventos";
import type { Cambios, Publicador, UnitOfWork } from "../../core/ports";
import type { ConfigDeRegla } from "../automatizaciones/automatizacion.entity";
import type { AutomatizacionRepository } from "../automatizaciones/automatizacion.repository";
import type { AlertaRecienAbierta } from "../automatizaciones/automatizacion.eventos";
import type { ConfiguracionRepository } from "../configuraciones/configuracion.repository";
import type { EventosCambios } from "../cambios/cambio.eventos";
import type { EventosWhatsapp } from "./whatsapp.eventos";
import { ID_CONFIGURACION } from "../configuraciones/configuracion.entity";
import type { DestinoDeAviso, DestinosDeAviso } from "./whatsapp.destinos";
import { interpretarEvento, type EstadoInformado, type EventoInterpretado } from "./whatsapp.webhook";
import type { EnvioWhatsapp, EstadoEnvio, EventoDeCuentaWhatsapp, FranjaHoraria, MensajeWhatsapp, ModoWhatsapp, PlantillaId, ReglaDeFamilia } from "./whatsapp.entity";
import type { Mensajero } from "./whatsapp.mensajero";
import {
  claveDeGrupo,
  decidirAvisoInicial,
  dentroDeLaFranja,
  mesEnArgentina,
  ESPERA_SIN_SALDO_MS,
  esperaDeReintentoMs,
  formatoPosible,
  parametrosDelMensaje,
  parametrosDePlantilla,
  plantillaPara,
  proximoMomentoPermitido,
  puedeProbarConSaldo,
  recordatorioCorresponde,
  reintentosAgotados,
  telefonoParaWhatsapp,
} from "./whatsapp.reglas";
import type { EnvioWhatsappRepository, GastoDeWhatsapp } from "./whatsapp.repository";

const REGLAS_DE_FAMILIA: ReglaDeFamilia[] = ["deuda_cuotas", "inasistencias_seguidas"];
// Con 15 s de espera como máximo por mensaje, un lote de 10 termina mucho antes de que venza el arriendo de 5 minutos.
const LOTE_DE_ENVIO = 10;
// Hermanos en un mismo mensaje como máximo (el cuerpo de una plantilla admite 1024 caracteres): más que eso sale en otro mensaje.
const MAX_AVISOS_POR_MENSAJE = 10;

// Qué estados pueden pasar a cuál por lo que informa el webhook (nunca hacia atrás).
const PUEDE_PASAR: Record<EstadoInformado, EstadoEnvio[]> = {
  entregado: ["enviado"],
  leido: ["enviado", "entregado"],
  fallido: ["enviado", "entregado"],
};
const puedePasarA = (actual: EstadoEnvio, nuevo: EstadoInformado) => PUEDE_PASAR[nuevo].includes(actual);
const ENVIOS_POR_PAGINA = 20;
// Bandeja del webhook: de a cuántos eventos se procesa, cuántas veces se reintenta uno que falla y cuánto se guardan los ya
// procesados (para poder revisar qué llegó).
const LOTE_DE_EVENTOS = 50;
const MAX_INTENTOS_DE_EVENTO = 10;
const DIAS_DE_EVENTOS = 30;
const LARGO_MAXIMO_DEL_ERROR = 200;
// Lo que un envío nuevo todavía no tiene: el precio (lo informa el webhook) ni el mensaje con el que salió.
const SIN_PRECIO = { precio: null, moneda: null, categoriaDePrecio: null, agrupadoCon: null } as const;

export interface EstadoWhatsapp {
  modo: ModoWhatsapp;
  activadoDesde: Date | null;
  // Desde cuándo YCloud rechaza los envíos por falta de saldo (null = hay saldo).
  sinSaldoDesde: Date | null;
  horaDesde: number;
  horaHasta: number;
  // Lo que salió este mes (mes calendario de Argentina): mensajes, avisos que llevaban y lo que costaron según YCloud.
  mes: GastoDeWhatsapp & { desde: Date };
  // Lo último que se sabe de la cuenta de WhatsApp por los avisos de YCloud (ver `resumirCuenta`).
  cuenta: CuentaDeWhatsapp;
  // WhatsApp en pausa (`WHATSAPP_EN_PAUSA`): no se encola ni se manda nada y el aviso de las reglas no se puede cambiar.
  enPausa: boolean;
}

export const MOTIVO_PAUSA = "WhatsApp está en pausa (en desarrollo): no se envía nada";

// El último estado conocido de la cuenta, armado con los avisos que fueron llegando. Un campo en null es "todavía no llegó ningún
// aviso que lo diga", no "está bien".
export interface CuentaDeWhatsapp {
  // Cuándo llegó el último aviso; null si nunca llegó uno.
  ultimoAvisoEn: Date | null;
  // El último estado de revisión informado (PENDING, APPROVED…) y la última decisión (APPROVED / REJECTED).
  revision: { estado: string | null; decision: string | null; desde: Date | null };
  // Las restricciones del último aviso de restricción, con la marca de si siguen vigentes hoy.
  restricciones: { tipo: string; vence: Date | null; vigente: boolean }[];
  violacion: string | null;
  baneo: { estado: string; fecha: string | null } | null;
  // Los últimos avisos, el más nuevo primero.
  avisos: { id: string; tipo: string; evento: string | null; momento: Date; resumen: string }[];
}

const AVISOS_DE_CUENTA_A_MIRAR = 50;
const AVISOS_DE_CUENTA_A_MOSTRAR = 8;

// Resume los avisos (del más nuevo al más viejo) en lo último que se sabe de cada cosa. Pura.
export function resumirCuenta(eventos: EventoDeCuentaWhatsapp[], ahora: Date): CuentaDeWhatsapp {
  const conEstado = eventos.find((e) => e.accountReviewStatus !== null);
  const conDecision = eventos.find((e) => e.decision !== null);
  const conRestricciones = eventos.find((e) => e.evento === "ACCOUNT_RESTRICTION");
  const conViolacion = eventos.find((e) => e.violationType !== null);
  const conBaneo = eventos.find((e) => e.banState !== null);
  return {
    ultimoAvisoEn: eventos[0]?.momento ?? null,
    revision: { estado: conEstado?.accountReviewStatus ?? null, decision: conDecision?.decision ?? null, desde: (conDecision ?? conEstado)?.momento ?? null },
    restricciones: (conRestricciones?.restricciones ?? []).map((r) => ({ tipo: r.tipo, vence: r.vence, vigente: r.vence === null || r.vence.getTime() > ahora.getTime() })),
    violacion: conViolacion?.violationType ?? null,
    baneo: conBaneo?.banState ? { estado: conBaneo.banState, fecha: conBaneo.banDate } : null,
    avisos: eventos.slice(0, AVISOS_DE_CUENTA_A_MOSTRAR).map((e) => ({
      id: e.id,
      tipo: e.tipo,
      evento: e.evento,
      momento: e.momento,
      resumen: [e.decision && `decisión ${e.decision}`, e.accountReviewStatus && `revisión ${e.accountReviewStatus}`, e.violationType && `infracción ${e.violationType}`, e.banState && `baneo ${e.banState}`, e.restricciones.length > 0 && `${e.restricciones.length} restricción(es)`].filter(Boolean).join(" · "),
    })),
  };
}

export interface EnvioDelListado {
  id: string;
  numero: number;
  regla: ReglaDeFamilia;
  plantilla: PlantillaId;
  estado: EstadoEnvio;
  detalle: string | null;
  alumnoNombre: string | null;
  responsableNombre: string | null;
  telefonoFinal: string | null;
  // true: no salió nada de verdad (el sistema no estaba conectado y solo se registró).
  registrado: boolean;
  // true: salió en el mismo mensaje que el aviso de un hermano (el precio está en ese).
  agrupado: boolean;
  precio: number | null;
  moneda: string | null;
  creadoEn: Date;
  enviadoEn: Date | null;
}
const esReglaDeFamilia = (regla: string): regla is ReglaDeFamilia => (REGLAS_DE_FAMILIA as string[]).includes(regla);

export class WhatsappService {
  constructor(
    private readonly envios: EnvioWhatsappRepository,
    private readonly automatizaciones: AutomatizacionRepository,
    private readonly configuracion: ConfiguracionRepository,
    private readonly destinos: DestinosDeAviso,
    private readonly mensajero: Mensajero,
    private readonly unitOfWork: UnitOfWork,
    private readonly anuncios: Publicador<EventosCambios & EventosWhatsapp> = sinAnuncios(),
    // En pausa nada sale ni entra a la cola (ver `EntornoWhatsapp.enPausa`). Por defecto no: los scripts que arman el servicio a
    // mano prueban la lógica que queda guardada para cuando se retome. La pausa la decide `container.ts` con el entorno.
    private readonly opciones: { enPausa?: boolean } = {},
  ) {}

  get enPausa(): boolean {
    return this.opciones.enPausa === true;
  }

  // Deja en el buzón de salida el aviso inicial de cada alerta recién abierta que corresponda. Corre DENTRO de la transacción que
  // abre la alerta (si algo falla, la alerta tampoco se abre) y no toma ningún bloqueo de regla. El momento de referencia de cada
  // alerta es el de la revisión que la abrió (`abiertaEn`).
  async encolarAvisos(alertas: AlertaRecienAbierta[], tx: unknown): Promise<void> {
    // En pausa no se encola nada: la alerta se abre igual (y avisa en la app), pero no queda un mensaje esperando para salir
    // el día que se retome WhatsApp (nada retroactivo).
    if (this.enPausa) return;
    const conf = await this.configuracion.obtener(tx);
    const franja = { horaDesde: conf.whatsappHoraDesde, horaHasta: conf.whatsappHoraHasta };
    for (const alerta of alertas) {
      if (!esReglaDeFamilia(alerta.regla) || alerta.alumnoId === null) continue;
      const config = await this.automatizaciones.obtenerConfig(alerta.regla, tx);
      const ultimoEnvioDelCaso = await this.envios.ultimoEnvioDelCaso(alerta.regla, alerta.alumnoId, alerta.cursoId, tx);
      const decision = decidirAvisoInicial({ config, abiertaEn: alerta.abiertaEn, activadoDesde: conf.whatsappActivadoDesde, ultimoEnvioDelCaso, ahora: alerta.abiertaEn });
      if (!decision.crear) continue;

      const destino = await this.destinos.destinoDe(alerta.alumnoId, alerta.cursoId, tx);
      const telefono = telefonoParaWhatsapp(destino?.telefono ?? null);
      const base = { id: randomUUID(), alertaId: alerta.id, numero: 0, regla: alerta.regla, alumnoId: alerta.alumnoId, padreId: destino?.padreId ?? null, intentos: 0, mensajeIdProveedor: null, creadoEn: alerta.abiertaEn, enviadoEn: null, ...SIN_PRECIO };
      const plantilla = plantillaPara(alerta.regla, 0);
      const envio: EnvioWhatsapp =
        destino && telefono
          ? { ...base, telefono, plantilla, parametros: parametrosDePlantilla({ regla: alerta.regla, responsable: destino.responsable, alumno: destino.alumno, nivel: alerta.nivel, curso: destino.curso }), estado: "pendiente", proximoIntentoEn: proximoMomentoPermitido(alerta.abiertaEn, franja), detalle: null }
          : { ...base, telefono: null, plantilla, parametros: [], estado: "sin-telefono", proximoIntentoEn: alerta.abiertaEn, detalle: destino ? "El responsable no tiene un celular válido cargado" : "El alumno no tiene responsable" };
      if (await this.envios.crearSiNoExiste(envio, tx)) {
        await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
      }
    }
  }

  // Si el sistema ya está conectado de verdad (hay credenciales) y todavía no se había fijado, desde ahora cuenta como activado:
  // lo que se registró antes de conectar (modo registro) queda como historia y nunca genera recordatorios reales.
  async fijarActivacionSiCorresponde(ahora: Date = new Date(), txActual?: unknown): Promise<void> {
    if (this.mensajero.modo === "sin-conectar" || this.enPausa) return;
    const fijar = async (tx: unknown) => {
      const conf = await this.configuracion.obtener(tx);
      if (conf.whatsappActivadoDesde === null) await this.configuracion.actualizarParcial(ID_CONFIGURACION, { whatsappActivadoDesde: ahora }, tx);
    };
    if (txActual !== undefined) await fijar(txActual);
    else await this.unitOfWork.runInTransaction(fijar);
  }

  // El administrador cambió el aviso por WhatsApp de una regla (o la encendió o apagó): los recordatorios pendientes que ya no
  // corresponden se cancelan, y al encender el aviso con el sistema conectado queda fijada la fecha de activación. Corre dentro
  // de la transacción del cambio.
  async alCambiarElAviso(regla: string, tx: unknown): Promise<void> {
    if (!esReglaDeFamilia(regla)) return;
    const config = await this.automatizaciones.obtenerConfig(regla, tx);
    // Apagar el aviso (o la regla) frena todo lo que todavía no salió; dejar de recordar frena solo los recordatorios.
    const cancelados = !config.activa || !config.avisarPorWhatsapp
      ? await this.envios.cancelarPendientesDeRegla(regla, "Aviso por WhatsApp desactivado", tx)
      : config.recordarCadaDias === null
        ? await this.envios.cancelarRecordatoriosPendientes(regla, "Recordatorios desactivados", tx)
        : 0;
    if (cancelados > 0) await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
    if (config.activa && config.avisarPorWhatsapp) await this.fijarActivacionSiCorresponde(new Date(), tx);
  }

  // ── Webhook de YCloud ────────────────────────────────────────────────────
  // Guarda un evento ya verificado (firma válida) en la bandeja de entrada, solo si es del instituto (ver `esDelInstituto`): lo
  // demás no se escribe en ningún lado, ni por un rato. Uno repetido (YCloud reintenta) no es un error: cuenta como recibido. Lo
  // procesa `procesarEventos`, fuera del pedido: así el webhook responde enseguida.
  async recibirEvento(evento: { id: string; tipo: string; cuerpo: unknown }): Promise<"guardado" | "descartado"> {
    const interpretado = interpretarEvento(evento.tipo, evento.cuerpo);
    // Un aviso de Meta sobre la cuenta (revisión, restricción, baneo) no trae datos de nadie: alcanza con que la firma fuera válida.
    // Se guarda ya recortado (sin el id de la cuenta ni el nombre del negocio, que sí traería el cuerpo crudo de la bandeja) y no
    // pasa por la bandeja: no hay nada más que procesar.
    if (interpretado.tipo === "cuenta") {
      await this.guardarAvisoDeCuenta(interpretado.evento);
      return "guardado";
    }
    if (!(await this.esDelInstituto(interpretado))) return "descartado";
    await this.envios.guardarEvento(evento);
    return "guardado";
  }

  private async guardarAvisoDeCuenta(aviso: EventoDeCuentaWhatsapp): Promise<void> {
    await this.unitOfWork.runInTransaction(async (tx) => {
      if (!(await this.envios.registrarEventoDeCuenta(aviso, tx))) return; // YCloud reintentó uno que ya estaba
      const detalle = [aviso.evento ?? aviso.tipo, aviso.accountReviewStatus && `revisión ${aviso.accountReviewStatus}`, aviso.decision && `decisión ${aviso.decision}`].filter(Boolean).join(", ");
      console.warn(`[whatsapp] aviso de YCloud sobre la cuenta: ${detalle}`);
      await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
      await this.anuncios.publicar(
        "whatsapp.cuentaAvisada",
        { avisoId: aviso.id, evento: aviso.evento, accountReviewStatus: aviso.accountReviewStatus, decision: aviso.decision, restricciones: aviso.restricciones.length, violationType: aviso.violationType, banState: aviso.banState },
        tx,
      );
    });
  }

  // El número del instituto también se usa para conversaciones personales (coexistencia con la app del celular), y YCloud manda
  // todo lo que pasa por él. Solo es del instituto:
  //  - un mensaje (de alguien o un eco del celular) con el celular de la ficha de un responsable;
  //  - un estado de un mensaje que mandó el sistema: todos llevan nuestra referencia (`externalId`); los de la app no.
  // Una futura respuesta automática (o un agente) tiene que pasar por la misma puerta.
  private async esDelInstituto(evento: EventoInterpretado, tx?: unknown): Promise<boolean> {
    if (evento.tipo === "mensaje") return this.envios.esTelefonoDeResponsable(evento.mensaje.telefono, tx);
    if (evento.tipo === "estado") return evento.referencia !== null;
    return false;
  }

  // Procesa los eventos pendientes de la bandeja, de a uno y cada uno en su transacción: uno que falla se reintenta en la pasada
  // siguiente (hasta MAX_INTENTOS_DE_EVENTO) sin frenar a los demás. `soloNuevos` (lo que dispara el webhook) no reintenta los
  // que ya fallaron: esos quedan para la tarea del minuto, así una ráfaga de pedidos no gasta sus intentos en segundos.
  // Devuelve cuántos procesó bien.
  async procesarEventos(opciones: { soloNuevos?: boolean; ahora?: () => Date } = {}): Promise<number> {
    const ahora = opciones.ahora ?? (() => new Date());
    // Si ya hay una pasada en curso, se le pide otra vuelta al terminar: el evento que acaba de llegar pudo guardarse después de
    // que esa pasada leyó la bandeja, y no tiene que esperar a la tarea del minuto.
    if (this.procesando) {
      this.otraVuelta = true;
      return 0;
    }
    this.procesando = true;
    try {
      let procesados = 0;
      let soloNuevos = opciones.soloNuevos ?? false;
      do {
        this.otraVuelta = false;
        procesados += await this.procesarLote(ahora, soloNuevos);
        soloNuevos = true;
      } while (this.otraVuelta);
      return procesados;
    } finally {
      this.procesando = false;
    }
  }

  private procesando = false;
  private otraVuelta = false;

  private async procesarLote(ahora: () => Date, soloNuevos: boolean): Promise<number> {
    let procesados = 0;
    for (const evento of await this.envios.eventosPendientes(LOTE_DE_EVENTOS, MAX_INTENTOS_DE_EVENTO, soloNuevos)) {
      try {
        await this.unitOfWork.runInTransaction(async (tx) => {
          await this.aplicarEvento(interpretarEvento(evento.tipo, evento.cuerpo), tx);
          await this.envios.marcarEventoProcesado(evento.id, ahora(), tx);
        });
        procesados++;
      } catch (error) {
        const motivo = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, LARGO_MAXIMO_DEL_ERROR);
        console.error(`[whatsapp] no se pudo procesar el evento ${evento.id} (${evento.tipo}):`, motivo);
        await this.envios.marcarEventoConError(evento.id, motivo, evento.intentos + 1 >= MAX_INTENTOS_DE_EVENTO, ahora());
      }
    }
    return procesados;
  }

  // Lo que se procesó hace más de DIAS_DE_EVENTOS se borra (la tarea diaria). Devuelve cuántos.
  limpiarEventos(ahora: Date = new Date()): Promise<number> {
    return this.envios.borrarEventosProcesadosAntesDe(new Date(ahora.getTime() - DIAS_DE_EVENTOS * 24 * 60 * 60 * 1000));
  }

  private async aplicarEvento(evento: EventoInterpretado, tx: unknown): Promise<void> {
    // Se vuelve a mirar al procesar: entre que llegó y ahora pudo cambiar el celular de la ficha.
    if (!(await this.esDelInstituto(evento, tx))) return;
    // Un mensaje de una familia o un eco del celular del instituto solo se guardan: el sistema nunca responde solo.
    if (evento.tipo === "mensaje") {
      await this.envios.registrarMensaje(evento.mensaje, tx);
      return;
    }
    if (evento.tipo !== "estado") return;

    // Primero por nuestro id (`externalId`): llega aunque el estado se adelante a que guardemos el id de YCloud.
    const envio = (evento.referencia ? await this.envios.findById(evento.referencia, tx) : null) ?? (await this.envios.buscarPorMensajeIdProveedor(evento.mensajeId, tx));
    if (!envio) {
      // Puede ser un texto libre que mandó el sistema; si no, es un mensaje que no salió de acá y se ignora.
      await this.envios.actualizarEstadoDeMensaje(evento.mensajeId, evento.estado, tx);
      return;
    }
    if (envio.mensajeIdProveedor !== null && envio.mensajeIdProveedor !== evento.mensajeId) return;
    // El estado se adelantó a que guardemos el resultado del envío: el evento se reintenta en la pasada siguiente.
    if (envio.estado === "pendiente" && envio.mensajeIdProveedor === null) throw new Error("El envío todavía no figura como enviado");

    // No salió por falta de saldo: vuelve a la cola (no se pierde) y la cola entera espera a que haya saldo.
    if (evento.sinSaldo && envio.estado === "enviado") {
      const proximo = new Date(Date.now() + ESPERA_SIN_SALDO_MS);
      const detalle = "Sin saldo en YCloud: se vuelve a intentar cuando haya saldo";
      await this.envios.actualizarParcial(envio.id, { estado: "pendiente", mensajeIdProveedor: null, enviadoEn: null, intentos: Math.max(0, envio.intentos - 1), proximoIntentoEn: proximo, detalle }, tx);
      await this.envios.devolverAgrupadosALaCola(envio.id, proximo, detalle, tx);
      await this.marcarSinSaldo(new Date(), tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
      return;
    }
    if (!puedePasarA(envio.estado, evento.estado)) return;
    await this.envios.actualizarParcial(
      envio.id,
      {
        estado: evento.estado,
        detalle: evento.estado === "fallido" ? evento.motivo : envio.detalle,
        ...(evento.precio !== null && { precio: evento.precio, moneda: evento.moneda, categoriaDePrecio: evento.categoriaDePrecio }),
      },
      tx,
    );
    // Los avisos de hermanos que fueron en el mismo mensaje siguen su estado (el precio queda solo en este: es un mensaje).
    await this.envios.reflejarEnAgrupados(envio.id, { estado: evento.estado, detalle: evento.estado === "fallido" ? evento.motivo : null }, tx);
    await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
  }

  // ── Saldo ────────────────────────────────────────────────────────────────
  private async marcarSinSaldo(ahora: Date, tx: unknown): Promise<void> {
    const conf = await this.configuracion.obtener(tx);
    if (conf.whatsappSinSaldoDesde !== null) return;
    await this.configuracion.actualizarParcial(ID_CONFIGURACION, { whatsappSinSaldoDesde: ahora }, tx);
    console.warn("[whatsapp] YCloud rechazó un envío por falta de saldo: la cola queda en espera hasta que se cargue saldo");
    await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
  }

  private async volvioElSaldo(tx: unknown): Promise<void> {
    const conf = await this.configuracion.obtener(tx);
    if (conf.whatsappSinSaldoDesde === null) return;
    await this.configuracion.actualizarParcial(ID_CONFIGURACION, { whatsappSinSaldoDesde: null }, tx);
    await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
  }

  // ── Texto libre (ventana de 24 h) ────────────────────────────────────────
  // ¿Qué se le puede mandar hoy a ese teléfono? Texto libre solo si la familia escribió en las últimas 24 h; si no, una plantilla.
  // Solo se guardan los mensajes de los responsables, así que para cualquier otro número la ventana nunca figura abierta.
  async formatoPara(telefono: string, ahora: Date = new Date()): Promise<"texto" | "plantilla"> {
    return formatoPosible(await this.envios.ultimoEntrante(telefono), ahora);
  }

  // Manda un texto libre, solo con la ventana abierta y a un número permitido en este entorno. Queda registrado como saliente.
  // Nunca se usa para responder solo a un mensaje: lo pide una persona (o, más adelante, un caso de uso explícito).
  async enviarTextoLibre(telefono: string, texto: string, ahora: Date = new Date()): Promise<{ ok: true; mensajeId: string } | { ok: false; motivo: string }> {
    if (this.enPausa) return { ok: false, motivo: MOTIVO_PAUSA };
    // El sistema solo le escribe a responsables: el resto de las conversaciones del número son personales.
    if (!(await this.envios.esTelefonoDeResponsable(telefono))) return { ok: false, motivo: "Ese número no es el celular de ningún responsable" };
    if ((await this.formatoPara(telefono, ahora)) !== "texto") return { ok: false, motivo: "La ventana de 24 h está cerrada: solo se puede mandar una plantilla" };
    if (!this.mensajero.permiteEnviarA(telefono)) return { ok: false, motivo: "entorno de prueba: ese número no está en WHATSAPP_SOLO_A" };
    // Con referencia, como los avisos: así sus estados se reconocen como del instituto (ver `esDelInstituto`).
    const resultado = await this.mensajero.enviarTexto({ destino: telefono, texto, referencia: randomUUID() });
    if (!resultado.ok) return { ok: false, motivo: resultado.motivo };
    const mensaje: MensajeWhatsapp = { id: resultado.mensajeId, direccion: "saliente", telefono, tipo: "text", texto, momento: ahora, estado: "enviado" };
    await this.envios.registrarMensaje(mensaje);
    return { ok: true, mensajeId: resultado.mensajeId };
  }

  async estado(ahora: Date = new Date()): Promise<EstadoWhatsapp> {
    const conf = await this.configuracion.obtener();
    const { desde, hasta } = mesEnArgentina(ahora);
    const gasto = await this.envios.gastoEntre(desde, hasta);
    const cuenta = resumirCuenta(await this.envios.ultimosEventosDeCuenta(AVISOS_DE_CUENTA_A_MIRAR), ahora);
    return { modo: this.mensajero.modo, activadoDesde: conf.whatsappActivadoDesde, sinSaldoDesde: conf.whatsappSinSaldoDesde, horaDesde: conf.whatsappHoraDesde, horaHasta: conf.whatsappHoraHasta, mes: { desde, ...gasto }, cuenta, enPausa: this.enPausa };
  }

  async actualizarHorario(franja: FranjaHoraria): Promise<EstadoWhatsapp> {
    await this.unitOfWork.runInTransaction(async (tx) => {
      await this.configuracion.actualizarParcial(ID_CONFIGURACION, { whatsappHoraDesde: franja.horaDesde, whatsappHoraHasta: franja.horaHasta }, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "edicion", ids: {} }, tx);
    });
    return this.estado();
  }

  // Los envíos más nuevos primero. Nunca devuelve el teléfono completo (solo cómo termina) ni el id del proveedor.
  async listarEnvios(pagina: number): Promise<{ envios: EnvioDelListado[]; total: number; porPagina: number }> {
    const { filas, total } = await this.envios.listarRecientes(pagina, ENVIOS_POR_PAGINA);
    return {
      total,
      porPagina: ENVIOS_POR_PAGINA,
      envios: filas.map((f) => ({ id: f.id, numero: f.numero, regla: f.regla, plantilla: f.plantilla, estado: f.estado, detalle: f.detalle, alumnoNombre: f.alumnoNombre, responsableNombre: f.responsableNombre, telefonoFinal: f.telefono ? f.telefono.slice(-4) : null, registrado: f.mensajeIdProveedor?.startsWith("registro:") ?? false, agrupado: f.agrupadoCon !== null, precio: f.precio, moneda: f.moneda, creadoEn: f.creadoEn, enviadoEn: f.enviadoEn })),
    };
  }

  // Manda lo pendiente cuyo momento llegó, siempre dentro de la franja horaria. Los envíos se arriendan antes de llamar a YCloud
  // (dos enviadores nunca toman el mismo) y la llamada se hace sin ninguna transacción abierta. Los avisos de hermanos que salen a
  // la vez van en un solo mensaje (`claveDeGrupo`): cada mensaje se cobra. Sin saldo, cada ESPERA_SIN_SALDO_MS se prueba con un
  // solo mensaje: si sale, la cola sigue normal. Devuelve cuántos mensajes salieron.
  async enviarPendientes(ahora: Date = new Date()): Promise<number> {
    // Un mismo enviador no se pisa a sí mismo (el minuto, el envío inmediato…): si ya hay una pasada en curso, esta no hace nada.
    if (this.enviando || this.enPausa) return 0;
    this.enviando = true;
    try {
      const conf = await this.configuracion.obtener();
      const franja = { horaDesde: conf.whatsappHoraDesde, horaHasta: conf.whatsappHoraHasta };
      if (!dentroDeLaFranja(ahora, franja)) return 0;
      const sinSaldo = conf.whatsappSinSaldoDesde !== null;
      if (sinSaldo && !puedeProbarConSaldo(conf.whatsappSinSaldoDesde, this.ultimaPruebaDeSaldo, ahora)) return 0;
      if (sinSaldo) this.ultimaPruebaDeSaldo = ahora;
      const lote = await this.envios.reclamarPendientes(ahora, sinSaldo ? 1 : LOTE_DE_ENVIO);
      const tomados = new Set<string>();
      let enviados = 0;
      for (const envio of lote) {
        if (tomados.has(envio.id)) continue;
        // Los hermanos que ya están en el lote y los que todavía no (se arriendan ahora, igual que el lote).
        const clave = claveDeGrupo(envio);
        const delLote = clave === null ? [] : lote.filter((otro) => otro.id !== envio.id && !tomados.has(otro.id) && claveDeGrupo(otro) === clave);
        const grupo = [envio, ...delLote];
        if (clave !== null) grupo.push(...(await this.envios.reclamarCompaneros(envio, ahora, MAX_AVISOS_POR_MENSAJE - grupo.length)));
        for (const g of grupo) tomados.add(g.id);
        const r = await this.enviarGrupo(grupo, franja, conf.whatsappActivadoDesde, ahora);
        enviados += r.enviados;
        if (r.sinSaldo) break;
      }
      return enviados;
    } finally {
      this.enviando = false;
    }
  }

  private enviando = false;
  // En memoria: un reinicio solo hace que se pruebe antes. Con un solo servidor alcanza.
  private ultimaPruebaDeSaldo: Date | null = null;

  // Revisa cada aviso del grupo (los que ya no corresponden quedan omitidos, cada uno con su motivo) y manda un mensaje por
  // celular con los que quedan: todos son del mismo responsable, así que normalmente es uno solo.
  private async enviarGrupo(grupo: EnvioWhatsapp[], franja: FranjaHoraria, activadoDesde: Date | null, ahora: Date): Promise<{ enviados: number; sinSaldo: boolean }> {
    const listos: { envio: EnvioWhatsapp; destino: DestinoDeAviso; telefono: string }[] = [];
    for (const envio of grupo) {
      const listo = await this.revisarAntesDeMandar(envio, activadoDesde);
      if (listo) listos.push({ envio, ...listo });
    }
    let enviados = 0;
    for (const telefono of new Set(listos.map((l) => l.telefono))) {
      const r = await this.mandarMensaje(listos.filter((l) => l.telefono === telefono), telefono, franja, ahora);
      if (r === "sin-saldo") return { enviados, sinSaldo: true };
      if (r === "enviado") enviados++;
    }
    return { enviados, sinSaldo: false };
  }

  // null = no sale (y ya quedó omitido con su motivo); si no, a quién y a qué celular de hoy.
  private async revisarAntesDeMandar(envio: EnvioWhatsapp, activadoDesde: Date | null): Promise<{ destino: DestinoDeAviso; telefono: string } | null> {
    // Nada retroactivo: con el sistema conectado, lo que se encoló antes de la conexión (modo registro) no sale.
    if (this.mensajero.modo !== "sin-conectar" && activadoDesde !== null && envio.creadoEn.getTime() <= activadoDesde.getTime()) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "Anterior a la conexión con WhatsApp" });
      return null;
    }
    const alerta = await this.destinos.estadoDeAlerta(envio.alertaId);
    if (!alerta?.abierta) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "La alerta ya no estaba abierta" });
      return null;
    }
    // Si el administrador apagó el aviso (o los recordatorios) después de que el envío quedó en la cola, no sale.
    const config = await this.automatizaciones.obtenerConfig(envio.regla);
    if (!config.avisarPorWhatsapp) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "Aviso por WhatsApp desactivado" });
      return null;
    }
    if (envio.numero > 0 && config.recordarCadaDias === null) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "Recordatorios desactivados" });
      return null;
    }
    // Se manda al celular y al responsable de hoy, no a los de cuando se encoló: la secretaría pudo corregir un número mal cargado o
    // cambiar de responsable al alumno mientras el aviso esperaba.
    const destino = await this.destinos.destinoDe(envio.alumnoId, alerta.cursoId);
    const telefono = telefonoParaWhatsapp(destino?.telefono ?? null);
    if (!destino || !telefono) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "El responsable ya no tiene un celular válido cargado" });
      return null;
    }
    if (envio.padreId !== null && destino.padreId !== envio.padreId) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "Cambió el responsable del alumno" });
      return null;
    }
    if (!this.mensajero.permiteEnviarA(telefono)) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "entorno de prueba" });
      return null;
    }
    return { destino, telefono };
  }

  // Un solo mensaje con los avisos de `listos` (mismo responsable, regla y tipo). El primero es el que lleva el id de YCloud, el
  // precio y nuestra referencia; los demás quedan "agrupados" con él y siguen su estado.
  private async mandarMensaje(listos: { envio: EnvioWhatsapp; destino: DestinoDeAviso }[], telefono: string, franja: FranjaHoraria, ahora: Date): Promise<"enviado" | "no" | "sin-saldo"> {
    const [lider, ...resto] = listos;
    const [, detalle] = parametrosDelMensaje(lider.envio.regla, listos.map((l) => ({ parametros: l.envio.parametros, propio: l.destino.propio })));
    const resultado = await this.mensajero.enviarPlantilla({ destino: telefono, plantilla: lider.envio.plantilla, idioma: "es_AR", parametros: [lider.destino.responsable, detalle], referencia: lider.envio.id });
    if (resultado.ok) {
      // Sin conexión, cada uno queda con su propia marca de "solo registrado": así ninguno cuenta como aviso que salió.
      const registrado = resultado.mensajeId.startsWith("registro:");
      await this.unitOfWork.runInTransaction(async (tx) => {
        await this.envios.actualizarParcial(lider.envio.id, { estado: "enviado", mensajeIdProveedor: resultado.mensajeId, enviadoEn: ahora, detalle: null, telefono }, tx);
        for (const { envio } of resto) {
          await this.envios.actualizarParcial(envio.id, { estado: "enviado", mensajeIdProveedor: registrado ? `registro:${randomUUID()}` : null, agrupadoCon: lider.envio.id, enviadoEn: ahora, detalle: null, telefono }, tx);
        }
        await this.volvioElSaldo(tx);
        await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
      });
      return "enviado";
    }
    if (resultado.sinSaldo) {
      // No se pierde ni gasta un intento: vuelve a la cola y la cola entera espera a que haya saldo.
      await this.unitOfWork.runInTransaction(async (tx) => {
        for (const { envio } of listos) {
          await this.envios.actualizarParcial(envio.id, { intentos: Math.max(0, envio.intentos - 1), proximoIntentoEn: proximoMomentoPermitido(new Date(ahora.getTime() + ESPERA_SIN_SALDO_MS), franja), detalle: "Sin saldo en YCloud: se vuelve a intentar cuando haya saldo" }, tx);
        }
        await this.marcarSinSaldo(ahora, tx);
        await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
      });
      return "sin-saldo";
    }
    for (const { envio } of listos) {
      if (resultado.definitivo || reintentosAgotados(envio.intentos, envio.creadoEn, ahora)) {
        await this.guardar(envio.id, { estado: "error", detalle: resultado.motivo });
      } else {
        // `intentos` ya cuenta este (lo suma el arriendo): la espera crece con cada fallo y respeta la franja horaria.
        const espera = Math.max(esperaDeReintentoMs(envio.intentos), resultado.esperarMs ?? 0);
        await this.guardar(envio.id, { proximoIntentoEn: proximoMomentoPermitido(new Date(ahora.getTime() + espera), franja), detalle: resultado.motivo });
      }
    }
    return "no";
  }

  private async guardar(envioId: string, cambios: Cambios<EnvioWhatsapp>): Promise<void> {
    await this.unitOfWork.runInTransaction(async (tx) => {
      await this.envios.actualizarParcial(envioId, cambios, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
    });
  }

  // Los recordatorios los dispara el tiempo, no un anuncio: en cada pasada se buscan las alertas abiertas a las que ya les toca
  // el siguiente y se deja en el buzón. La unicidad de (alerta, número) hace que dos pasadas a la vez no creen el mismo. Solo
  // lee el estado de las alertas: no toma el bloqueo de ninguna regla. Devuelve cuántos creó.
  async crearRecordatorios(ahora: Date = new Date()): Promise<number> {
    if (this.enPausa) return 0;
    const conf = await this.configuracion.obtener();
    const franja = { horaDesde: conf.whatsappHoraDesde, horaHasta: conf.whatsappHoraHasta };
    const configs = new Map<ReglaDeFamilia, ConfigDeRegla>();
    let creados = 0;
    for (const c of await this.envios.candidatosARecordar(REGLAS_DE_FAMILIA)) {
      if (!configs.has(c.regla)) configs.set(c.regla, await this.automatizaciones.obtenerConfig(c.regla));
      const config = configs.get(c.regla) as ConfigDeRegla;
      if (!recordatorioCorresponde({ config, abiertaEn: c.abiertaEn, activadoDesde: conf.whatsappActivadoDesde, ultimo: c.ultimo, inicialEnviado: c.inicialEnviado, recordatoriosHechos: c.recordatoriosHechos, hayPendiente: c.hayPendiente, ahora })) continue;

      creados += await this.unitOfWork.runInTransaction(async (tx) => {
        // Se vuelve a mirar dentro de la transacción: la alerta pudo cerrarse mientras tanto y el nivel es el de hoy.
        const alerta = await this.destinos.estadoDeAlerta(c.alertaId, tx);
        if (!alerta?.abierta) return 0;
        const destino = await this.destinos.destinoDe(c.alumnoId, c.cursoId, tx);
        const telefono = telefonoParaWhatsapp(destino?.telefono ?? null);
        if (!destino || !telefono) return 0;
        const envio: EnvioWhatsapp = {
          id: randomUUID(),
          alertaId: c.alertaId,
          numero: c.siguienteNumero,
          regla: c.regla,
          alumnoId: c.alumnoId,
          padreId: destino.padreId,
          telefono,
          plantilla: plantillaPara(c.regla, c.siguienteNumero),
          parametros: parametrosDePlantilla({ regla: c.regla, responsable: destino.responsable, alumno: destino.alumno, nivel: alerta.nivel, curso: destino.curso }),
          estado: "pendiente",
          intentos: 0,
          proximoIntentoEn: proximoMomentoPermitido(ahora, franja),
          mensajeIdProveedor: null,
          detalle: null,
          creadoEn: ahora,
          enviadoEn: null,
          ...SIN_PRECIO,
        };
        if (!(await this.envios.crearSiNoExiste(envio, tx))) return 0;
        await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
        return 1;
      });
    }
    return creados;
  }
}
