import { randomUUID } from "node:crypto";
import { sinAnuncios } from "../../core/eventos";
import type { Cambios, Publicador, UnitOfWork } from "../../core/ports";
import type { ConfigDeRegla } from "../automatizaciones/automatizacion.entity";
import type { AutomatizacionRepository } from "../automatizaciones/automatizacion.repository";
import type { AlertaRecienAbierta } from "../automatizaciones/automatizacion.eventos";
import type { ConfiguracionRepository } from "../configuraciones/configuracion.repository";
import type { EventosCambios } from "../cambios/cambio.eventos";
import { ID_CONFIGURACION } from "../configuraciones/configuracion.entity";
import type { DestinosDeAviso } from "./whatsapp.destinos";
import type { EstadoDeMeta } from "./whatsapp.webhook";
import type { EnvioWhatsapp, EstadoEnvio, FranjaHoraria, ModoWhatsapp, PlantillaId, ReglaDeFamilia } from "./whatsapp.entity";
import type { Mensajero } from "./whatsapp.mensajero";
import {
  decidirAvisoInicial,
  dentroDeLaFranja,
  esperaDeReintentoMs,
  parametrosDePlantilla,
  plantillaPara,
  proximoMomentoPermitido,
  recordatorioCorresponde,
  reintentosAgotados,
  telefonoParaMeta,
} from "./whatsapp.reglas";
import type { EnvioWhatsappRepository } from "./whatsapp.repository";

const REGLAS_DE_FAMILIA: ReglaDeFamilia[] = ["deuda_cuotas", "inasistencias_seguidas"];
// Con 15 s de espera como máximo por mensaje, un lote de 10 termina mucho antes de que venza el arriendo de 5 minutos.
const LOTE_DE_ENVIO = 10;

// Qué estados pueden pasar a cuál por lo que informa Meta (nunca hacia atrás).
const PUEDE_PASAR: Record<"entregado" | "leido" | "fallido", EstadoEnvio[]> = {
  entregado: ["enviado"],
  leido: ["enviado", "entregado"],
  fallido: ["enviado", "entregado"],
};
const puedePasarA = (actual: EstadoEnvio, nuevo: "entregado" | "leido" | "fallido") => PUEDE_PASAR[nuevo].includes(actual);
const ENVIOS_POR_PAGINA = 20;

export interface EstadoWhatsapp {
  modo: ModoWhatsapp;
  activadoDesde: Date | null;
  horaDesde: number;
  horaHasta: number;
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
    private readonly anuncios: Publicador<EventosCambios> = sinAnuncios(),
  ) {}

  // Deja en el buzón de salida el aviso inicial de cada alerta recién abierta que corresponda. Corre DENTRO de la transacción que
  // abre la alerta (si algo falla, la alerta tampoco se abre) y no toma ningún bloqueo de regla. El momento de referencia de cada
  // alerta es el de la revisión que la abrió (`abiertaEn`).
  async encolarAvisos(alertas: AlertaRecienAbierta[], tx: unknown): Promise<void> {
    const conf = await this.configuracion.obtener(tx);
    const franja = { horaDesde: conf.whatsappHoraDesde, horaHasta: conf.whatsappHoraHasta };
    for (const alerta of alertas) {
      if (!esReglaDeFamilia(alerta.regla) || alerta.alumnoId === null) continue;
      const config = await this.automatizaciones.obtenerConfig(alerta.regla, tx);
      const ultimoEnvioDelCaso = await this.envios.ultimoEnvioDelCaso(alerta.regla, alerta.alumnoId, alerta.cursoId, tx);
      const decision = decidirAvisoInicial({ config, abiertaEn: alerta.abiertaEn, activadoDesde: conf.whatsappActivadoDesde, ultimoEnvioDelCaso, ahora: alerta.abiertaEn });
      if (!decision.crear) continue;

      const destino = await this.destinos.destinoDe(alerta.alumnoId, alerta.cursoId, tx);
      const telefono = telefonoParaMeta(destino?.telefono ?? null);
      const base = { id: randomUUID(), alertaId: alerta.id, numero: 0, regla: alerta.regla, alumnoId: alerta.alumnoId, padreId: destino?.padreId ?? null, intentos: 0, mensajeIdMeta: null, creadoEn: alerta.abiertaEn, enviadoEn: null };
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
    if (this.mensajero.modo === "sin-conectar") return;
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

  // Los estados de entrega que informa Meta (webhook). Solo avanzan: enviado → entregado → leído; un fallido pisa a enviado o
  // entregado pero nunca a un mensaje ya leído; un estado tardío no retrocede nada. Un id desconocido se ignora.
  async registrarEstadoDeMeta(cambios: EstadoDeMeta[]): Promise<void> {
    if (cambios.length === 0) return;
    await this.unitOfWork.runInTransaction(async (tx) => {
      let huboCambios = false;
      for (const c of cambios) {
        const envio = await this.envios.buscarPorMensajeIdMeta(c.mensajeId, tx);
        if (!envio || !puedePasarA(envio.estado, c.estado)) continue;
        await this.envios.actualizarParcial(envio.id, { estado: c.estado, detalle: c.estado === "fallido" ? (c.motivo ?? null) : envio.detalle }, tx);
        huboCambios = true;
      }
      if (huboCambios) await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
    });
  }

  async estado(): Promise<EstadoWhatsapp> {
    const conf = await this.configuracion.obtener();
    return { modo: this.mensajero.modo, activadoDesde: conf.whatsappActivadoDesde, horaDesde: conf.whatsappHoraDesde, horaHasta: conf.whatsappHoraHasta };
  }

  async actualizarHorario(franja: FranjaHoraria): Promise<EstadoWhatsapp> {
    await this.unitOfWork.runInTransaction(async (tx) => {
      await this.configuracion.actualizarParcial(ID_CONFIGURACION, { whatsappHoraDesde: franja.horaDesde, whatsappHoraHasta: franja.horaHasta }, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "edicion", ids: {} }, tx);
    });
    return this.estado();
  }

  // Los envíos más nuevos primero. Nunca devuelve el teléfono completo (solo cómo termina) ni el id de Meta.
  async listarEnvios(pagina: number): Promise<{ envios: EnvioDelListado[]; total: number; porPagina: number }> {
    const { filas, total } = await this.envios.listarRecientes(pagina, ENVIOS_POR_PAGINA);
    return {
      total,
      porPagina: ENVIOS_POR_PAGINA,
      envios: filas.map((f) => ({ id: f.id, numero: f.numero, regla: f.regla, plantilla: f.plantilla, estado: f.estado, detalle: f.detalle, alumnoNombre: f.alumnoNombre, responsableNombre: f.responsableNombre, telefonoFinal: f.telefono ? f.telefono.slice(-4) : null, registrado: f.mensajeIdMeta?.startsWith("registro:") ?? false, creadoEn: f.creadoEn, enviadoEn: f.enviadoEn })),
    };
  }

  // Manda lo pendiente cuyo momento llegó, siempre dentro de la franja horaria. Los envíos se arriendan antes de llamar a Meta
  // (dos enviadores nunca toman el mismo) y la llamada se hace sin ninguna transacción abierta. Devuelve cuántos salieron.
  async enviarPendientes(ahora: Date = new Date()): Promise<number> {
    // Un mismo enviador no se pisa a sí mismo (el minuto, el envío inmediato…): si ya hay una pasada en curso, esta no hace nada.
    if (this.enviando) return 0;
    this.enviando = true;
    try {
      const conf = await this.configuracion.obtener();
      const franja = { horaDesde: conf.whatsappHoraDesde, horaHasta: conf.whatsappHoraHasta };
      if (!dentroDeLaFranja(ahora, franja)) return 0;
      const lote = await this.envios.reclamarPendientes(ahora, LOTE_DE_ENVIO);
      let enviados = 0;
      for (const envio of lote) if (await this.enviarUno(envio, franja, conf.whatsappActivadoDesde, ahora)) enviados++;
      return enviados;
    } finally {
      this.enviando = false;
    }
  }

  private enviando = false;

  private async enviarUno(envio: EnvioWhatsapp, franja: FranjaHoraria, activadoDesde: Date | null, ahora: Date): Promise<boolean> {
    // Nada retroactivo: con el sistema conectado, lo que se encoló antes de la conexión (modo registro) no sale.
    if (this.mensajero.modo !== "sin-conectar" && activadoDesde !== null && envio.creadoEn.getTime() <= activadoDesde.getTime()) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "Anterior a la conexión con WhatsApp" });
      return false;
    }
    const alerta = await this.destinos.estadoDeAlerta(envio.alertaId);
    if (!alerta?.abierta) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "La alerta ya no estaba abierta" });
      return false;
    }
    // Si el administrador apagó el aviso (o los recordatorios) después de que el envío quedó en la cola, no sale.
    const config = await this.automatizaciones.obtenerConfig(envio.regla);
    if (!config.avisarPorWhatsapp) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "Aviso por WhatsApp desactivado" });
      return false;
    }
    if (envio.numero > 0 && config.recordarCadaDias === null) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "Recordatorios desactivados" });
      return false;
    }
    // Se manda al celular y al responsable de hoy, no a los de cuando se encoló: la secretaría pudo corregir un número mal cargado o
    // cambiar de responsable al alumno mientras el aviso esperaba.
    const destino = await this.destinos.destinoDe(envio.alumnoId, alerta.cursoId);
    const telefono = telefonoParaMeta(destino?.telefono ?? null);
    if (!destino || !telefono) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "El responsable ya no tiene un celular válido cargado" });
      return false;
    }
    if (envio.padreId !== null && destino.padreId !== envio.padreId) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "Cambió el responsable del alumno" });
      return false;
    }
    if (!this.mensajero.permiteEnviarA(telefono)) {
      await this.guardar(envio.id, { estado: "omitido", detalle: "entorno de prueba" });
      return false;
    }

    const resultado = await this.mensajero.enviarPlantilla({ destino: telefono, plantilla: envio.plantilla, idioma: "es_AR", parametros: envio.parametros });
    if (resultado.ok) {
      await this.guardar(envio.id, { estado: "enviado", mensajeIdMeta: resultado.mensajeId, enviadoEn: ahora, detalle: null, telefono });
      return true;
    }
    if (resultado.definitivo || reintentosAgotados(envio.intentos, envio.creadoEn, ahora)) {
      await this.guardar(envio.id, { estado: "error", detalle: resultado.motivo });
    } else {
      // `intentos` ya cuenta este (lo suma el arriendo): la espera crece con cada fallo y respeta la franja horaria.
      await this.guardar(envio.id, { proximoIntentoEn: proximoMomentoPermitido(new Date(ahora.getTime() + esperaDeReintentoMs(envio.intentos)), franja), detalle: resultado.motivo });
    }
    return false;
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
        const telefono = telefonoParaMeta(destino?.telefono ?? null);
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
          mensajeIdMeta: null,
          detalle: null,
          creadoEn: ahora,
          enviadoEn: null,
        };
        if (!(await this.envios.crearSiNoExiste(envio, tx))) return 0;
        await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
        return 1;
      });
    }
    return creados;
  }
}
