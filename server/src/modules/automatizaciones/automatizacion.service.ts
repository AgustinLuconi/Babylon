import { randomUUID } from "node:crypto";
import { EntityNotFoundError, ConflictError, ValidationError } from "../../core/errors";
import { sinAnuncios } from "../../core/eventos";
import type { Publicador, UnitOfWork } from "../../core/ports";
import type { EventosCambios } from "../cambios/cambio.eventos";
import { REGLAS, REGLA_IDS, type AlertaAutomatica, type EvaluadoresDeReglas, type MotivoCierre, type ReglaId } from "./automatizacion.entity";
import type { EventosAutomatizaciones } from "./automatizacion.eventos";
import { reconciliarAlertas } from "./automatizacion.reconciliar";
import type { AutomatizacionRepository } from "./automatizacion.repository";
import type { ActualizarAutomatizacionInput } from "./automatizacion.schema";

// Una regla con su catálogo, su configuración y cuántos alumnos están en alerta ahora (lo que muestra el panel).
export interface ReglaConEstado {
  id: ReglaId;
  nombre: string;
  descripcion: string;
  unidad: string;
  umbralMinimo: number;
  umbralMaximo: number;
  conNumero: boolean;
  sujetoSingular: string;
  sujetoPlural: string;
  conNivel: boolean;
  activa: boolean;
  umbral: number;
  enAlerta: number;
  ultimaRevisionEn: Date | null;
  // Aviso por WhatsApp a la familia (solo si `avisaFamilia`).
  avisaFamilia: boolean;
  avisarPorWhatsapp: boolean;
  diasEntreAvisos: number;
  recordarCadaDias: number | null;
  maximoDeRecordatorios: number;
  avisarPorTelegram: boolean;
}

export interface AlertaDelHistorial {
  id: string;
  alumnoId: string | null;
  alumnoNombre: string | null;
  evaluacionId: string | null;
  evaluacionNombre: string | null;
  cursoNombre: string | null;
  nivel: number;
  abiertaEn: Date;
  resueltaEn: Date | null;
  motivoCierre: MotivoCierre | null;
}

const ALERTAS_POR_PAGINA = 20;

export type CausaDeRevision = "revision" | "regla-apagada" | "cambio-de-numero";

export class AutomatizacionService {
  constructor(
    private readonly repo: AutomatizacionRepository,
    private readonly evaluadores: EvaluadoresDeReglas,
    private readonly unitOfWork: UnitOfWork,
    private readonly anuncios: Publicador<EventosAutomatizaciones & EventosCambios> = sinAnuncios(),
    // WhatsApp en pausa: el aviso por WhatsApp de cada regla (interruptor, días, recordatorios) no se puede cambiar. Lo decide
    // `container.ts` con el entorno; este módulo no conoce a `whatsapp/`.
    private readonly opciones: { whatsappEnPausa?: boolean } = {},
  ) {}

  // Revisa las reglas **enteras** (todos los alumnos) dentro de la transacción en curso. Cada regla toma su bloqueo, así dos
  // revisiones simultáneas van de a una. Con la regla apagada no se espera ninguna alerta (se cierran las abiertas).
  async evaluar(reglas: ReglaId[], tx: unknown, causa: CausaDeRevision = "revision", ahora: Date = new Date()): Promise<void> {
    const cambiadas: ReglaId[] = [];
    // En el orden del catálogo (no alfabético): las reglas base primero y `alumno_en_riesgo` al final, que lee sus alertas. Es
    // también el orden de los bloqueos, el mismo en todas las operaciones.
    // `alumno_en_riesgo` se lee de las alertas de deuda e inasistencias: si se revisa alguna de las dos, se revisa también el
    // riesgo, en la misma operación y con la misma causa. Así todo sale en un único `alertas.cambiaron` y los avisos de todos
    // los tipos afectados se bloquean juntos y en orden (una cascada por anuncio los tomaría en otro orden).
    const aRevisar = new Set(reglas);
    if (aRevisar.has("deuda_cuotas") || aRevisar.has("inasistencias_seguidas")) aRevisar.add("alumno_en_riesgo");
    for (const regla of REGLA_IDS.filter((r) => aRevisar.has(r))) {
      await this.repo.bloquearRegla(regla, tx);
      const config = await this.repo.obtenerConfig(regla, tx);
      const abiertas = await this.repo.findAbiertas(regla, tx);
      const { esperadas, poblacion } = config.activa ? await this.evaluadores[regla].evaluar(config.umbral, tx, ahora) : { esperadas: [], poblacion: new Set<string>() };
      const cambios = reconciliarAlertas({ abiertas, esperadas, poblacion, causa: config.activa ? causa : "regla-apagada", nuevoId: randomUUID });

      await this.repo.crearAlertas(
        cambios.abrir.map((a) => ({ id: a.id, regla, alumnoId: a.alumnoId, cursoId: a.cursoId, evaluacionId: a.evaluacionId ?? null, nivel: a.nivel, abiertaEn: ahora, resueltaEn: null, motivoCierre: null })),
        tx,
      );
      if (cambios.abrir.length > 0) {
        await this.anuncios.publicar(
          "alertas.abiertas",
          { alertas: cambios.abrir.map((a) => ({ id: a.id, regla, alumnoId: a.alumnoId, cursoId: a.cursoId, nivel: a.nivel, abiertaEn: ahora })) },
          tx,
        );
      }
      for (const { id, nivel } of cambios.actualizar) await this.repo.actualizarNivel(id, nivel, tx);
      await this.repo.cerrarAlertas(cambios.cerrar, ahora, tx);
      // Con la regla apagada no se revisó nada: la última revisión sigue siendo la de la última vez que estuvo encendida.
      if (config.activa) await this.repo.actualizarConfig(regla, { ultimaRevisionEn: ahora }, tx);
      if (cambios.abrir.length + cambios.actualizar.length + cambios.cerrar.length > 0) cambiadas.push(regla);
    }
    if (cambiadas.length > 0) {
      await this.anuncios.publicar("alertas.cambiaron", { reglaIds: cambiadas }, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "automatizaciones", accion: "estado", ids: {} }, tx);
    }
  }

  // Revisión completa (al arrancar y a las 03:00): una transacción por regla, para no tener bloqueos largos.
  async evaluarTodas(ahora: Date = new Date()): Promise<void> {
    for (const regla of REGLA_IDS) await this.unitOfWork.runInTransaction((tx) => this.evaluar([regla], tx, "revision", ahora));
  }

  // El id que llega por la dirección: una regla que no existe es un 404.
  private reglaDe(id: string): ReglaId {
    if (!(REGLA_IDS as string[]).includes(id)) throw new EntityNotFoundError("Regla", id);
    return id as ReglaId;
  }

  private async conEstado(regla: ReglaId, tx?: unknown): Promise<ReglaConEstado> {
    const def = REGLAS[regla];
    const config = await this.repo.obtenerConfig(regla, tx);
    return {
      id: regla,
      nombre: def.nombre,
      descripcion: def.descripcion,
      unidad: def.unidad,
      umbralMinimo: def.umbralMinimo,
      umbralMaximo: def.umbralMaximo,
      conNumero: def.conNumero,
      sujetoSingular: def.sujetoSingular,
      sujetoPlural: def.sujetoPlural,
      conNivel: def.conNivel,
      activa: config.activa,
      umbral: config.umbral,
      enAlerta: await this.repo.contarAbiertas(regla, tx),
      ultimaRevisionEn: config.ultimaRevisionEn,
      avisaFamilia: def.avisaFamilia,
      avisarPorWhatsapp: config.avisarPorWhatsapp,
      diasEntreAvisos: config.diasEntreAvisos,
      recordarCadaDias: config.recordarCadaDias,
      maximoDeRecordatorios: config.maximoDeRecordatorios,
      avisarPorTelegram: config.avisarPorTelegram,
    };
  }

  async listar(): Promise<ReglaConEstado[]> {
    const reglas: ReglaConEstado[] = [];
    for (const regla of REGLA_IDS) reglas.push(await this.conEstado(regla));
    return reglas;
  }

  // Cambia el interruptor o el número y revisa la regla en el momento: apagarla cierra sus alertas, cambiar el número las
  // recalcula y encenderla las vuelve a abrir si siguen valiendo.
  async actualizar(reglaId: string, cambios: ActualizarAutomatizacionInput): Promise<ReglaConEstado> {
    const regla = this.reglaDe(reglaId);
    const def = REGLAS[regla];
    if (cambios.umbral !== undefined && !def.conNumero) throw new ValidationError("Esta regla no tiene número: usa los de las otras reglas");
    if (cambios.umbral !== undefined && (cambios.umbral < def.umbralMinimo || cambios.umbral > def.umbralMaximo)) {
      throw new ValidationError(`El número tiene que estar entre ${def.umbralMinimo} y ${def.umbralMaximo}`);
    }
    const { activa, umbral, avisarPorTelegram, ...deWhatsapp } = cambios;
    const tocaWhatsapp = Object.values(deWhatsapp).some((v) => v !== undefined);
    if (avisarPorTelegram !== undefined && !def.avisaFamilia) throw new ValidationError("Esta regla no le avisa a la familia: no tiene aviso por Telegram");
    if (tocaWhatsapp && !def.avisaFamilia) throw new ValidationError("Esta regla no le avisa a la familia: no tiene aviso por WhatsApp");
    if (tocaWhatsapp && this.opciones.whatsappEnPausa) throw new ConflictError("El aviso por WhatsApp está en desarrollo: por ahora no se puede activar ni cambiar");
    const rango = (valor: number | null | undefined, minimo: number, maximo: number, etiqueta: string) => {
      if (valor !== undefined && valor !== null && (valor < minimo || valor > maximo)) throw new ValidationError(`${etiqueta} tiene que estar entre ${minimo} y ${maximo}`);
    };
    rango(cambios.diasEntreAvisos, 1, 90, "Los días entre avisos");
    rango(cambios.recordarCadaDias, 2, 90, "Los días entre recordatorios");
    rango(cambios.maximoDeRecordatorios, 1, 10, "El máximo de recordatorios");
    return this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.bloquearRegla(regla, tx);
      const antes = await this.repo.obtenerConfig(regla, tx);
      await this.repo.actualizarConfig(
        regla,
        {
          ...(activa !== undefined && { activa }),
          ...(umbral !== undefined && { umbral }),
          ...(avisarPorTelegram !== undefined && { avisarPorTelegram }),
          ...(deWhatsapp.avisarPorWhatsapp !== undefined && { avisarPorWhatsapp: deWhatsapp.avisarPorWhatsapp }),
          ...(deWhatsapp.diasEntreAvisos !== undefined && { diasEntreAvisos: deWhatsapp.diasEntreAvisos }),
          ...(deWhatsapp.recordarCadaDias !== undefined && { recordarCadaDias: deWhatsapp.recordarCadaDias }),
          ...(deWhatsapp.maximoDeRecordatorios !== undefined && { maximoDeRecordatorios: deWhatsapp.maximoDeRecordatorios }),
        },
        tx,
      );
      const seApaga = cambios.activa === false && antes.activa;
      const cambiaElNumero = cambios.umbral !== undefined && cambios.umbral !== antes.umbral;
      await this.evaluar([regla], tx, seApaga ? "regla-apagada" : cambiaElNumero ? "cambio-de-numero" : "revision");
      // Cambiar el aviso por WhatsApp o apagar/encender la regla: los recordatorios pendientes se revisan.
      if (tocaWhatsapp || avisarPorTelegram !== undefined || activa !== undefined) await this.anuncios.publicar("alertas.avisoConfigurado", { regla }, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "automatizaciones", accion: "edicion", ids: {} }, tx);
      return this.conEstado(regla, tx);
    });
  }

  // Solo lectura: qué reglas hay (con su nombre y si están activas) y todas las alertas abiertas ahora, de cualquier regla. Para el asistente.
  async alertasAbiertas(): Promise<{ reglas: { id: ReglaId; nombre: string; activa: boolean }[]; alertas: AlertaAutomatica[] }> {
    const reglas: { id: ReglaId; nombre: string; activa: boolean }[] = [];
    const alertas: AlertaAutomatica[] = [];
    for (const regla of REGLA_IDS) {
      reglas.push({ id: regla, nombre: REGLAS[regla].nombre, activa: (await this.repo.obtenerConfig(regla)).activa });
      alertas.push(...(await this.repo.findAbiertas(regla)));
    }
    return { reglas, alertas };
  }

  // Historial permanente de la regla, las alertas más nuevas primero, de a 20.
  async historial(reglaId: string, pagina: number): Promise<{ alertas: AlertaDelHistorial[]; total: number; porPagina: number }> {
    const regla = this.reglaDe(reglaId);
    const { filas, total } = await this.repo.historial(regla, pagina, ALERTAS_POR_PAGINA);
    return {
      total,
      porPagina: ALERTAS_POR_PAGINA,
      alertas: filas.map((f) => ({ id: f.id, alumnoId: f.alumnoId, alumnoNombre: f.alumnoNombre, evaluacionId: f.evaluacionId, evaluacionNombre: f.evaluacionNombre, cursoNombre: f.cursoNombre, nivel: f.nivel, abiertaEn: f.abiertaEn, resueltaEn: f.resueltaEn, motivoCierre: f.motivoCierre })),
    };
  }
}
