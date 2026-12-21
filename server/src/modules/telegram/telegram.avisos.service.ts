import { randomUUID } from "node:crypto";
import { sinAnuncios } from "../../core/eventos";
import { ValidationError } from "../../core/errors";
import type { Publicador, UnitOfWork } from "../../core/ports";
import type { AlertaRecienAbierta } from "../automatizaciones/automatizacion.eventos";
import type { EventosCambios } from "../cambios/cambio.eventos";
import { ID_CONFIGURACION } from "../configuraciones/configuracion.entity";
import type { ConfiguracionRepository } from "../configuraciones/configuracion.repository";
import type { ClienteTelegram } from "./telegram.api";
import type { FranjaHoraria } from "../whatsapp/whatsapp.entity";
import type { AjustesDeAvisosInput } from "./telegram.ajustes.schema";
import type { Rol } from "../../core/ports";
import { ETIQUETA_DE_AVISO, TIPO_DE_REGLA, TIPOS_DE_AVISO, type AccionDeBotonDeAviso, type BotonesDeAvisos, type DatosParaAccionDeAviso, type EnvioTelegram, type TipoDeAviso } from "./telegram.avisos.entity";
import type { AvisosTelegramRepository } from "./telegram.avisos.repository";
import {
  avisoRepetido,
  botonesDelAviso,
  claveDeAlerta,
  claveDeObservacion,
  dd_mm_de,
  observacionDeLaClave,
  textoDeDeuda,
  textoDeFaltas,
  textoDeNotas,
  textoDeObservacion,
  textoDeSilenciado,
  claveDeNotas,
  AREA_DEL_AUTOR,
  dentroDeLaFranja,
  esperaDeReintentoMs,
  proximoMomentoPermitido,
  reintentosAgotados,
  nombresDeMeses,
  RUTA_DEL_AVISO,
  textoDelAviso,
  VIDA_DE_UN_AVISO_MS,
  type AvisoDelMensaje,
} from "./telegram.avisos.reglas";
import type { DestinosDeTelegram } from "./telegram.destinos";

const DIA = 86_400_000;
const LOTE = 10;
// Tantos avisos de una misma familia pueden ir en un solo mensaje.
const MAX_POR_MENSAJE = 10;
const REGLA_DEL_TIPO: Partial<Record<TipoDeAviso, string>> = { deuda: "deuda_cuotas", faltas: "inasistencias_seguidas" };

// Lo único que se necesita de la configuración de una regla (la implementa el repositorio de automatizaciones).
export interface ConfiguracionDeRegla {
  obtenerConfig(regla: string, tx?: unknown): Promise<{ activa: boolean; avisarPorTelegram: boolean }>;
}

export interface AjustesDeAvisos {
  horaDesde: number;
  horaHasta: number;
  diasEntreAvisos: number;
  // Solo desarrollo: los avisos salen a cualquier hora (TELEGRAM_IGNORAR_FRANJA).
  ignorarFranja: boolean;
}

export interface PreferenciaDeAviso {
  tipo: TipoDeAviso;
  activa: boolean;
}

// Avisos a las familias por Telegram. Se encolan dentro de la transacción que abre la alerta (o publica las notas) y un
// enviador aparte los manda, fuera de cualquier transacción y de a un mensaje por familia y tipo. Solo le llegan a un responsable
// con cuenta activa y Telegram conectado que no apagó ese tipo de aviso; nada es retroactivo.
export class AvisosTelegramService implements BotonesDeAvisos {
  constructor(
    private readonly repo: AvisosTelegramRepository,
    private readonly destinos: DestinosDeTelegram,
    private readonly automatizaciones: ConfiguracionDeRegla,
    private readonly configuracion: ConfiguracionRepository,
    private readonly cliente: ClienteTelegram,
    private readonly unitOfWork: UnitOfWork,
    // ignorarFranja: SOLO DESARROLLO (TELEGRAM_IGNORAR_FRANJA); el entorno lo prohíbe en producción.
    private readonly opciones: { urlApp?: string; ignorarFranja?: boolean } = {},
    private readonly anuncios: Publicador<EventosCambios> = sinAnuncios(),
  ) {}

  // ── Ajustes que edita el administrador ──────────────────────────────────
  private async ajustesGuardados(tx?: unknown): Promise<{ franja: FranjaHoraria; diasEntreAvisos: number }> {
    const c = await this.configuracion.obtener(tx);
    return { franja: { horaDesde: c.telegramHoraDesde, horaHasta: c.telegramHoraHasta }, diasEntreAvisos: c.telegramDiasEntreAvisos };
  }

  private proximoMomento(ahora: Date, franja: FranjaHoraria): Date {
    return this.opciones.ignorarFranja ? ahora : proximoMomentoPermitido(ahora, franja);
  }

  async ajustes(): Promise<AjustesDeAvisos> {
    const { franja, diasEntreAvisos } = await this.ajustesGuardados();
    return { horaDesde: franja.horaDesde, horaHasta: franja.horaHasta, diasEntreAvisos, ignorarFranja: this.opciones.ignorarFranja === true };
  }

  async actualizarAjustes(cambios: AjustesDeAvisosInput): Promise<AjustesDeAvisos> {
    await this.unitOfWork.runInTransaction(async (tx) => {
      const actuales = await this.ajustesGuardados(tx);
      const horaDesde = cambios.horaDesde ?? actuales.franja.horaDesde;
      const horaHasta = cambios.horaHasta ?? actuales.franja.horaHasta;
      if (horaDesde >= horaHasta) throw new ValidationError("La hora de inicio tiene que ser anterior a la de fin");
      await this.configuracion.actualizarParcial(
        ID_CONFIGURACION,
        { telegramHoraDesde: horaDesde, telegramHoraHasta: horaHasta, telegramDiasEntreAvisos: cambios.diasEntreAvisos ?? actuales.diasEntreAvisos },
        tx,
      );
      await this.anuncios.publicar("datos.cambiaron", { dato: "telegram", accion: "edicion", ids: {} }, tx);
    });
    return this.ajustes();
  }

  // ── Encolar (dentro de la transacción de quien lo provoca) ──────────────
  async encolarAlertas(alertas: AlertaRecienAbierta[], tx: unknown): Promise<void> {
    if (this.cliente.modo !== "conectado") return;
    for (const alerta of alertas) {
      const tipo = TIPO_DE_REGLA[alerta.regla];
      if (!tipo || alerta.alumnoId === null) continue;
      const config = await this.automatizaciones.obtenerConfig(alerta.regla, tx);
      if (!config.activa || !config.avisarPorTelegram) continue;
      if (avisoRepetido(await this.repo.ultimoAvisoDelCaso(tipo, alerta.alumnoId, tx), alerta.abiertaEn, (await this.ajustesGuardados(tx)).diasEntreAvisos)) continue;
      await this.encolar({ clave: claveDeAlerta(alerta.id), tipo, alertaId: alerta.id, evaluacionId: null, alumnoId: alerta.alumnoId, cursoId: alerta.cursoId, nivel: alerta.nivel, ahora: alerta.abiertaEn }, tx);
    }
  }

  // «Hay notas nuevas»: al publicarse una evaluación (todos los que tienen nota) o al cargarse notas en una ya publicada (solo esos).
  async encolarNotas(evaluacionId: string, alumnoIds: string[] | null, tx: unknown, ahora: Date = new Date()): Promise<void> {
    if (this.cliente.modo !== "conectado") return;
    for (const alumnoId of await this.destinos.alumnosConNotaPublicada(evaluacionId, alumnoIds, tx)) {
      await this.encolar({ clave: claveDeNotas(evaluacionId, alumnoId), tipo: "notas", alertaId: null, evaluacionId, alumnoId, cursoId: null, nivel: 0, ahora }, tx);
    }
  }

  // «Observación nueva»: al crearse, a la familia del alumno (nunca el texto: se lee con el botón). Sin interruptor de administración.
  async encolarObservacion(observacionId: string, tx: unknown, ahora: Date = new Date()): Promise<void> {
    if (this.cliente.modo !== "conectado") return;
    const o = await this.destinos.observacionDe(observacionId, tx);
    if (!o) return;
    await this.encolar({ clave: claveDeObservacion(observacionId), tipo: "observaciones", alertaId: null, evaluacionId: null, alumnoId: o.alumnoId, cursoId: null, nivel: 0, ahora }, tx);
  }

  private async encolar(a: { clave: string; tipo: TipoDeAviso; alertaId: string | null; evaluacionId: string | null; alumnoId: string; cursoId: string | null; nivel: number; ahora: Date }, tx: unknown): Promise<void> {
    const destino = await this.destinos.destinoDe(a.alumnoId, a.cursoId, tx);
    // Quien no tiene cuenta, o no conectó Telegram, no recibe nada (y conectarlo después no manda lo de antes).
    if (!destino?.usuarioId) return;
    const conexion = await this.destinos.conexionDe(destino.usuarioId, tx);
    if (!conexion || conexion.bloqueado || !conexion.cuentaActiva || !conexion.esResponsable) return;
    if ((await this.repo.desactivadas(destino.usuarioId, tx)).includes(a.tipo)) return;
    const envio: EnvioTelegram = {
      id: randomUUID(),
      clave: a.clave,
      tipo: a.tipo,
      alertaId: a.alertaId,
      evaluacionId: a.evaluacionId,
      usuarioId: destino.usuarioId,
      alumnoId: a.alumnoId,
      nivel: a.nivel,
      estado: "pendiente",
      intentos: 0,
      proximoIntentoEn: this.proximoMomento(a.ahora, (await this.ajustesGuardados(tx)).franja),
      creadoEn: a.ahora,
      enviadoEn: null,
      detalle: null,
      agrupadoCon: null,
    };
    await this.repo.crearSiNoExiste(envio, tx);
  }

  // El administrador apagó el aviso de una regla (o la regla): lo que todavía no salió no sale. Corre dentro de la transacción.
  async alCambiarElAviso(regla: string, tx: unknown): Promise<void> {
    const tipo = TIPO_DE_REGLA[regla];
    if (!tipo) return;
    const config = await this.automatizaciones.obtenerConfig(regla, tx);
    if (!config.activa || !config.avisarPorTelegram) await this.repo.cancelarPendientesDelTipo(tipo, "Aviso por Telegram desactivado", tx);
  }

  // ── Enviar (fuera de las transacciones) ─────────────────────────────────
  async enviarPendientes(ahora: Date = new Date()): Promise<number> {
    let enviados = 0;
    for (let vuelta = 0; vuelta < 20; vuelta++) {
      const lideres = await this.repo.reclamarPendientes(ahora, LOTE);
      if (lideres.length === 0) break;
      // Los avisos de una misma familia y tipo salen juntos: los del lote y los que también les toca y no entraron en él.
      const grupos = new Map<string, EnvioTelegram[]>();
      for (const e of lideres) grupos.set(`${e.usuarioId}|${e.tipo}`, [...(grupos.get(`${e.usuarioId}|${e.tipo}`) ?? []), e]);
      for (const grupo of grupos.values()) {
        const mas = await this.repo.reclamarCompaneros(grupo[0], ahora, Math.max(0, MAX_POR_MENSAJE - grupo.length));
        if (await this.procesarGrupo([...grupo, ...mas], ahora)) enviados++;
      }
    }
    return enviados;
  }

  // Devuelve si salió un mensaje.
  private async procesarGrupo(grupo: EnvioTelegram[], ahora: Date): Promise<boolean> {
    const lider = grupo[0];
    const omitir = (envios: EnvioTelegram[], detalle: string) => this.repo.marcar(envios.map((e) => e.id), { estado: "omitido", detalle });

    // Nada retroactivo: lo que esperó demasiado (el bot caído, por ejemplo) ya no se manda.
    const vigentes = grupo.filter((e) => ahora.getTime() - e.creadoEn.getTime() <= VIDA_DE_UN_AVISO_MS);
    await omitir(grupo.filter((e) => !vigentes.includes(e)), "Venció antes de poder mandarse");
    if (vigentes.length === 0) return false;

    const saltar = async (detalle: string) => {
      await omitir(vigentes, detalle);
      return false;
    };

    if (this.cliente.modo !== "conectado") return saltar("Telegram sin conexión");
    const conexion = await this.destinos.conexionDe(lider.usuarioId);
    if (!conexion) return saltar("La cuenta ya no tiene Telegram conectado");
    if (conexion.bloqueado) return saltar("El usuario bloqueó al bot");
    if (!conexion.cuentaActiva || !conexion.esResponsable) return saltar("La cuenta no puede recibir avisos de familia");
    if ((await this.repo.desactivadas(lider.usuarioId)).includes(lider.tipo)) return saltar("La cuenta eligió no recibir este aviso");
    const regla = REGLA_DEL_TIPO[lider.tipo];
    if (regla) {
      const config = await this.automatizaciones.obtenerConfig(regla);
      if (!config.activa || !config.avisarPorTelegram) return saltar("Aviso por Telegram desactivado");
    }

    // Cada aviso se revisa por separado con lo de hoy: nombres, y si la alerta sigue abierta (y con qué número).
    const salen: { envio: EnvioTelegram; aviso: AvisoDelMensaje }[] = [];
    let responsable = "";
    for (const envio of vigentes) {
      let nivel = envio.nivel;
      let cursoId: string | null = null;
      if (envio.alertaId) {
        const alerta = await this.destinos.estadoDeAlerta(envio.alertaId);
        if (!alerta || !alerta.abierta) {
          await omitir([envio], "La alerta ya no corresponde");
          continue;
        }
        nivel = alerta.nivel;
        cursoId = alerta.cursoId;
      }
      const destino = await this.destinos.destinoDe(envio.alumnoId, cursoId);
      if (!destino || destino.usuarioId !== envio.usuarioId) {
        await omitir([envio], "El responsable cambió");
        continue;
      }
      responsable = destino.responsable;
      const meses = lider.tipo === "deuda" ? nombresDeMeses(await this.destinos.mesesVencidos(envio.alumnoId)) : [];
      let autor: string | undefined;
      let fecha: string | undefined;
      if (envio.tipo === "observaciones") {
        const obsId = observacionDeLaClave(envio.clave);
        const obs = obsId ? await this.destinos.observacionDe(obsId) : null;
        if (!obs || obs.alumnoId !== envio.alumnoId) {
          await omitir([envio], "La observación ya no existe");
          continue;
        }
        autor = AREA_DEL_AUTOR[obs.autorRol] ?? "el instituto";
        fecha = dd_mm_de(obs.fecha);
      }
      salen.push({ envio, aviso: { alumno: destino.alumno, propio: destino.propio, curso: destino.curso, nivel, meses, autor, fecha } });
    }
    if (salen.length === 0) return false;

    const ids = salen.map((s) => s.envio.id);
    // Fuera de la franja (los reintentos o una vuelta tarde) espera a la apertura.
    const { franja } = await this.ajustesGuardados();
    if (!this.opciones.ignorarFranja && !dentroDeLaFranja(ahora, franja)) {
      await this.repo.reprogramar(ids, proximoMomentoPermitido(ahora, franja), "Fuera del horario de avisos");
      return false;
    }

    const url = this.opciones.urlApp ? `${this.opciones.urlApp.replace(/\/$/, "")}${RUTA_DEL_AVISO[lider.tipo]}` : undefined;
    const r = await this.cliente.enviarMensaje({
      chatId: conexion.chatId,
      // Siempre en el mismo orden (por nombre), así el mensaje no depende de cuál se guardó primero.
      texto: textoDelAviso(lider.tipo, responsable, salen.map((s) => s.aviso).sort((a, b) => a.alumno.localeCompare(b.alumno, "es"))),
      botones: botonesDelAviso(
        lider.tipo,
        // En el mismo orden que el texto: por nombre (y por fecha dentro de un alumno).
        [...salen].sort((a, b) => a.aviso.alumno.localeCompare(b.aviso.alumno, "es") || (a.aviso.fecha ?? "").localeCompare(b.aviso.fecha ?? "")).map((s) => ({ envioId: s.envio.id, alumno: s.aviso.alumno, propio: s.aviso.propio, fecha: s.aviso.fecha })),
        url,
      ),
    });
    if (r.ok) {
      await this.repo.marcar([ids[0]], { estado: "enviado", enviadoEn: ahora, detalle: null });
      await this.repo.marcar(ids.slice(1), { estado: "enviado", enviadoEn: ahora, detalle: null, agrupadoCon: ids[0] });
      return true;
    }
    if (r.bloqueado) {
      await omitir(salen.map((s) => s.envio), "El usuario bloqueó al bot");
      return false;
    }
    const intentos = Math.max(...salen.map((s) => s.envio.intentos));
    const primero = new Date(Math.min(...salen.map((s) => s.envio.creadoEn.getTime())));
    // Mismo mensaje de error que el log del bot: el motivo nunca lleva el token ni el chat.
    console.warn(`[telegram] no se pudo mandar un aviso (${lider.tipo}): ${r.motivo}`);
    if (reintentosAgotados(intentos, primero, ahora)) {
      await this.repo.marcar(ids, { estado: "error", detalle: r.motivo.slice(0, 200) });
      return false;
    }
    await this.repo.reprogramar(ids, new Date(ahora.getTime() + Math.max(esperaDeReintentoMs(intentos), r.esperarMs ?? 0)), r.motivo.slice(0, 200));
    return false;
  }

  // ── Botones fijos bajo el aviso (lectura, sin modelo) ───────────────────
  // Solo el responsable al que se mandó el aviso, y solo mientras siga siéndolo y trabaje como responsable. Con los datos de hoy.
  async responder(usuarioId: string, rol: Rol, accion: AccionDeBotonDeAviso, envioId: string): Promise<string | null> {
    if (rol !== "padre") return null;
    const envio = await this.repo.envioPorId(envioId);
    if (!envio || envio.usuarioId !== usuarioId || envio.estado !== "enviado") return null;
    const destino = await this.destinos.destinoDe(envio.alumnoId, null);
    if (!destino || destino.usuarioId !== usuarioId) return null;
    const conexion = await this.destinos.conexionDe(usuarioId);
    if (!conexion || !conexion.cuentaActiva || !conexion.esResponsable) return null;
    const coincide: Record<AccionDeBotonDeAviso, TipoDeAviso | null> = { notas: "notas", deuda: "deuda", faltas: "faltas", observacion: "observaciones", silenciar: null, pague: "deuda", motivo: "faltas" };
    // «Ya pagué» y «Avisar el motivo» no leen nada: los resuelve `datosParaAccion`.
    if (accion === "pague" || accion === "motivo") return null;
    if (coincide[accion] !== null && coincide[accion] !== envio.tipo) return null;
    if (accion === "silenciar") {
      await this.fijarPreferencia(usuarioId, envio.tipo, false);
      return textoDeSilenciado(ETIQUETA_DE_AVISO[envio.tipo]);
    }
    if (accion === "notas") {
      const n = envio.evaluacionId ? await this.destinos.notaDeLaEvaluacion(envio.evaluacionId, envio.alumnoId) : null;
      return n ? textoDeNotas(destino.alumno, n) : null;
    }
    if (accion === "deuda") {
      const cuotas = await this.destinos.cuotasVencidas(envio.alumnoId);
      return cuotas.length > 0 ? textoDeDeuda(destino.alumno, cuotas) : `${destino.alumno} no tiene cuotas vencidas en este momento.`;
    }
    if (accion === "faltas") {
      const faltas = await this.destinos.ausenciasRecientes(envio.alumnoId, 5);
      return faltas.length > 0 ? textoDeFaltas(destino.alumno, faltas) : null;
    }
    const obsId = observacionDeLaClave(envio.clave);
    const obs = obsId ? await this.destinos.observacionDe(obsId) : null;
    return obs && obs.alumnoId === envio.alumnoId ? textoDeObservacion(obs) : null;
  }

  // «Ya pagué» (deuda) y «Avisar el motivo» (faltas): las mismas comprobaciones que los botones de lectura, y los datos de hoy.
  async datosParaAccion(usuarioId: string, rol: Rol, accion: "pague" | "motivo", envioId: string): Promise<DatosParaAccionDeAviso | null> {
    if (rol !== "padre") return null;
    const envio = await this.repo.envioPorId(envioId);
    if (!envio || envio.usuarioId !== usuarioId || envio.estado !== "enviado") return null;
    if (envio.tipo !== (accion === "pague" ? "deuda" : "faltas")) return null;
    const destino = await this.destinos.destinoDe(envio.alumnoId, null);
    if (!destino || destino.usuarioId !== usuarioId) return null;
    const conexion = await this.destinos.conexionDe(usuarioId);
    if (!conexion || !conexion.cuentaActiva || !conexion.esResponsable) return null;
    const meses = accion === "pague" ? nombresDeMeses(await this.destinos.mesesVencidos(envio.alumnoId)) : [];
    return { alumno: destino.alumno, propio: destino.propio, meses };
  }

  limpiar(ahora: Date = new Date()): Promise<number> {
    return this.repo.limpiar(new Date(ahora.getTime() - 30 * DIA));
  }

  // ── Preferencias de cada cuenta ─────────────────────────────────────────
  async preferencias(usuarioId: string): Promise<PreferenciaDeAviso[]> {
    const apagadas = await this.repo.desactivadas(usuarioId);
    return TIPOS_DE_AVISO.map((tipo) => ({ tipo, activa: !apagadas.includes(tipo) }));
  }

  async fijarPreferencia(usuarioId: string, tipo: TipoDeAviso, activa: boolean): Promise<void> {
    await this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.bloquearCuenta(usuarioId, tx);
      await this.repo.fijarPreferencia(usuarioId, tipo, activa, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "telegram", accion: "edicion", ids: { usuarioIds: [usuarioId] } }, tx);
    });
  }
}
