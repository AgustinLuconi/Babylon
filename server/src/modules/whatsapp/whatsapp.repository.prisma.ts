import type { Prisma, PrismaClient } from "@prisma/client";
import { traducirErrorDeEscritura } from "../../core/adapters/prismaErrores";
import type { Cambios } from "../../core/ports";
import type { DireccionMensaje, EnvioWhatsapp, EstadoEnvio, EventoDeCuentaWhatsapp, MensajeWhatsapp, PlantillaId, ReglaDeFamilia } from "./whatsapp.entity";
import type { CandidatoARecordar, EnvioConNombres, EnvioWhatsappRepository, EventoPendiente, GastoDeWhatsapp } from "./whatsapp.repository";

type Fila = Awaited<ReturnType<PrismaClient["envioWhatsapp"]["findUniqueOrThrow"]>>;
const aEnvio = (f: Fila): EnvioWhatsapp => ({
  id: f.id,
  alertaId: f.alertaId,
  numero: f.numero,
  regla: f.regla as ReglaDeFamilia,
  alumnoId: f.alumnoId,
  padreId: f.padreId,
  telefono: f.telefono,
  plantilla: f.plantilla as PlantillaId,
  parametros: f.parametros as string[],
  estado: f.estado as EstadoEnvio,
  intentos: f.intentos,
  proximoIntentoEn: f.proximoIntentoEn,
  mensajeIdProveedor: f.mensajeIdProveedor,
  detalle: f.detalle,
  creadoEn: f.creadoEn,
  enviadoEn: f.enviadoEn,
  precio: f.precio,
  moneda: f.moneda,
  categoriaDePrecio: f.categoriaDePrecio,
  agrupadoCon: f.agrupadoCon,
});
const aDatos = (e: EnvioWhatsapp) => ({ ...e, parametros: e.parametros as Prisma.InputJsonValue });

const ARRIENDO_MS = 5 * 60_000;
const ENVIADOS: EstadoEnvio[] = ["enviado", "entregado", "leido"];
// El mensajero de registro (sin conexión con Meta) deja ids que empiezan así: nunca salió nada de verdad.
const PREFIJO_DE_REGISTRO = "registro:";

export class PrismaEnvioWhatsappRepository implements EnvioWhatsappRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private client(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async findById(id: string, tx?: unknown): Promise<EnvioWhatsapp | null> {
    const fila = await this.client(tx).envioWhatsapp.findUnique({ where: { id } });
    return fila ? aEnvio(fila) : null;
  }

  async findAll(tx?: unknown): Promise<EnvioWhatsapp[]> {
    return (await this.client(tx).envioWhatsapp.findMany({ orderBy: { creadoEn: "desc" } })).map(aEnvio);
  }

  async create(envio: EnvioWhatsapp, tx?: unknown): Promise<EnvioWhatsapp> {
    try {
      return aEnvio(await this.client(tx).envioWhatsapp.create({ data: aDatos(envio) }));
    } catch (error) {
      throw traducirErrorDeEscritura(error, "EnvioWhatsapp", envio.id, "envío");
    }
  }

  async update(id: string, envio: EnvioWhatsapp, tx?: unknown): Promise<EnvioWhatsapp> {
    try {
      return aEnvio(await this.client(tx).envioWhatsapp.update({ where: { id }, data: aDatos(envio) }));
    } catch (error) {
      throw traducirErrorDeEscritura(error, "EnvioWhatsapp", id, "envío");
    }
  }

  async delete(id: string, tx?: unknown): Promise<void> {
    try {
      await this.client(tx).envioWhatsapp.delete({ where: { id } });
    } catch (error) {
      throw traducirErrorDeEscritura(error, "EnvioWhatsapp", id, "envío");
    }
  }

  async actualizarParcial(id: string, cambios: Cambios<EnvioWhatsapp>, tx?: unknown): Promise<EnvioWhatsapp> {
    try {
      const { parametros, ...resto } = cambios;
      return aEnvio(await this.client(tx).envioWhatsapp.update({ where: { id }, data: { ...resto, ...(parametros && { parametros: parametros as Prisma.InputJsonValue }) } }));
    } catch (error) {
      throw traducirErrorDeEscritura(error, "EnvioWhatsapp", id, "envío");
    }
  }

  async crearSiNoExiste(envio: EnvioWhatsapp, tx?: unknown): Promise<boolean> {
    const { count } = await this.client(tx).envioWhatsapp.createMany({ data: [aDatos(envio)], skipDuplicates: true });
    return count === 1;
  }

  async ultimoEnvioDelCaso(regla: ReglaDeFamilia, alumnoId: string, cursoId: string | null, tx?: unknown): Promise<Date | null> {
    // Cuenta lo que salió, o lo que va a salir: un pendiente solo si su alerta sigue abierta (si se cerró va a quedar omitido y no
    // tiene que bloquear al aviso de la alerta reabierta). Lo que solo se registró (sin conexión) no es un aviso que salió.
    const fila = await this.client(tx).envioWhatsapp.findFirst({
      where: {
        regla,
        alumnoId,
        alerta: { cursoId },
        AND: [
          { OR: [{ estado: { in: ENVIADOS } }, { estado: "pendiente", alerta: { resueltaEn: null } }] },
          { OR: [{ mensajeIdProveedor: null }, { NOT: { mensajeIdProveedor: { startsWith: PREFIJO_DE_REGISTRO } } }] },
        ],
      },
      orderBy: { creadoEn: "desc" },
      select: { creadoEn: true },
    });
    return fila?.creadoEn ?? null;
  }

  async reclamarPendientes(ahora: Date, limite: number, tx?: unknown): Promise<EnvioWhatsapp[]> {
    const db = this.client(tx);
    const arriendo = new Date(ahora.getTime() + ARRIENDO_MS);
    const tomados = await db.$queryRaw<{ id: string }[]>`
      UPDATE "EnvioWhatsapp" SET "proximoIntentoEn" = ${arriendo}, "intentos" = "intentos" + 1
      WHERE "id" IN (
        SELECT "id" FROM "EnvioWhatsapp"
        WHERE "estado" = 'pendiente' AND "proximoIntentoEn" <= ${ahora}
        ORDER BY "proximoIntentoEn", "id" LIMIT ${limite}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id"`;
    if (tomados.length === 0) return [];
    const filas = await db.envioWhatsapp.findMany({ where: { id: { in: tomados.map((t) => t.id) } }, orderBy: [{ creadoEn: "asc" }, { id: "asc" }] });
    return filas.map(aEnvio);
  }

  async reclamarCompaneros(lider: EnvioWhatsapp, ahora: Date, limite: number, tx?: unknown): Promise<EnvioWhatsapp[]> {
    if (lider.padreId === null) return [];
    const db = this.client(tx);
    const arriendo = new Date(ahora.getTime() + ARRIENDO_MS);
    const inicial = lider.numero === 0;
    const tomados = await db.$queryRaw<{ id: string }[]>`
      UPDATE "EnvioWhatsapp" SET "proximoIntentoEn" = ${arriendo}, "intentos" = "intentos" + 1
      WHERE "id" IN (
        SELECT "id" FROM "EnvioWhatsapp"
        WHERE "estado" = 'pendiente' AND "proximoIntentoEn" <= ${ahora} AND "id" <> ${lider.id}
          AND "padreId" = ${lider.padreId} AND "regla" = ${lider.regla} AND ((${inicial} AND "numero" = 0) OR (NOT ${inicial} AND "numero" > 0))
        ORDER BY "proximoIntentoEn", "id" LIMIT ${limite}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id"`;
    if (tomados.length === 0) return [];
    const filas = await db.envioWhatsapp.findMany({ where: { id: { in: tomados.map((t) => t.id) } }, orderBy: [{ creadoEn: "asc" }, { id: "asc" }] });
    return filas.map(aEnvio);
  }

  async reflejarEnAgrupados(liderId: string, cambios: { estado: EstadoEnvio; detalle: string | null }, tx?: unknown): Promise<number> {
    const { count } = await this.client(tx).envioWhatsapp.updateMany({ where: { agrupadoCon: liderId }, data: cambios });
    return count;
  }

  async devolverAgrupadosALaCola(liderId: string, proximoIntentoEn: Date, detalle: string, tx?: unknown): Promise<number> {
    const { count } = await this.client(tx).envioWhatsapp.updateMany({
      where: { agrupadoCon: liderId },
      data: { estado: "pendiente", agrupadoCon: null, mensajeIdProveedor: null, enviadoEn: null, intentos: { decrement: 1 }, proximoIntentoEn, detalle },
    });
    return count;
  }

  async gastoEntre(desde: Date, hasta: Date, tx?: unknown): Promise<GastoDeWhatsapp> {
    const db = this.client(tx);
    const salieron = {
      enviadoEn: { gte: desde, lt: hasta },
      estado: { in: [...ENVIADOS, "fallido"] },
      OR: [{ mensajeIdProveedor: null }, { NOT: { mensajeIdProveedor: { startsWith: PREFIJO_DE_REGISTRO } } }],
    } satisfies Prisma.EnvioWhatsappWhereInput;
    const mensaje = { ...salieron, agrupadoCon: null } satisfies Prisma.EnvioWhatsappWhereInput;
    const [mensajes, avisos, porMoneda, sinPrecio] = await Promise.all([
      db.envioWhatsapp.count({ where: mensaje }),
      db.envioWhatsapp.count({ where: salieron }),
      db.envioWhatsapp.groupBy({ by: ["moneda"], where: { ...mensaje, precio: { not: null }, moneda: { not: null } }, _sum: { precio: true } }),
      // Meta no cobra un mensaje que no se entregó: uno fallido no queda "sin precio".
      db.envioWhatsapp.count({ where: { ...mensaje, estado: { in: ENVIADOS }, precio: null } }),
    ]);
    return {
      mensajes,
      avisos,
      costos: porMoneda.map((g) => ({ moneda: g.moneda as string, total: Math.round((g._sum.precio ?? 0) * 10_000) / 10_000 })).sort((a, b) => a.moneda.localeCompare(b.moneda)),
      sinPrecio,
    };
  }

  async buscarPorMensajeIdProveedor(mensajeId: string, tx?: unknown): Promise<EnvioWhatsapp | null> {
    const fila = await this.client(tx).envioWhatsapp.findUnique({ where: { mensajeIdProveedor: mensajeId } });
    return fila ? aEnvio(fila) : null;
  }

  async cancelarRecordatoriosPendientes(regla: ReglaDeFamilia, detalle: string, tx?: unknown): Promise<number> {
    const { count } = await this.client(tx).envioWhatsapp.updateMany({ where: { regla, estado: "pendiente", numero: { gt: 0 } }, data: { estado: "omitido", detalle } });
    return count;
  }

  async cancelarPendientesDeRegla(regla: ReglaDeFamilia, detalle: string, tx?: unknown): Promise<number> {
    const { count } = await this.client(tx).envioWhatsapp.updateMany({ where: { regla, estado: "pendiente" }, data: { estado: "omitido", detalle } });
    return count;
  }

  // Se mira el CASO (regla, alumno, curso), no solo la alerta: una alerta que se reabre (por apagar y prender la regla, o porque el
  // alumno vuelve a faltar) no reinicia el máximo de recordatorios ni pierde el aviso inicial que ya salió para ese caso. Lo que
  // solo se registró (sin conexión) no cuenta. Un recordatorio que falló o se omitió cuenta igual: el siguiente espera el mismo plazo.
  async candidatosARecordar(reglas: ReglaDeFamilia[], tx?: unknown): Promise<CandidatoARecordar[]> {
    const db = this.client(tx);
    const alertas = await db.alertaAutomatica.findMany({ where: { regla: { in: reglas }, resueltaEn: null, alumnoId: { not: null } } });
    if (alertas.length === 0) return [];
    const envios = await db.envioWhatsapp.findMany({
      where: { regla: { in: reglas }, alumnoId: { in: alertas.map((a) => a.alumnoId as string) } },
      include: { alerta: { select: { cursoId: true } } },
      orderBy: [{ creadoEn: "asc" }, { numero: "asc" }],
    });
    const delCaso = (regla: string, alumnoId: string, cursoId: string | null) => envios.filter((e) => e.regla === regla && e.alumnoId === alumnoId && e.alerta.cursoId === cursoId);
    return alertas.map((a) => {
      const caso = delCaso(a.regla, a.alumnoId as string, a.cursoId);
      const reales = caso.filter((e) => !e.mensajeIdProveedor?.startsWith(PREFIJO_DE_REGISTRO));
      const propios = envios.filter((e) => e.alertaId === a.id);
      const conPlazo = reales.filter((e) => e.estado !== "sin-telefono");
      const ultimo = conPlazo.length > 0 ? conPlazo[conPlazo.length - 1] : null;
      return {
        alertaId: a.id,
        regla: a.regla as ReglaDeFamilia,
        alumnoId: a.alumnoId as string,
        cursoId: a.cursoId,
        nivel: a.nivel,
        abiertaEn: a.abiertaEn,
        ultimo: ultimo && { estado: ultimo.estado as EstadoEnvio, creadoEn: ultimo.creadoEn, enviadoEn: ultimo.enviadoEn },
        inicialEnviado: reales.some((e) => e.numero === 0 && ENVIADOS.includes(e.estado as EstadoEnvio)),
        recordatoriosHechos: reales.filter((e) => e.numero > 0).length,
        // Nunca un número 0 (sería un aviso inicial): una alerta reabierta sin aviso propio arranca en el recordatorio 1.
        siguienteNumero: Math.max(1, propios.reduce((mayor, e) => Math.max(mayor, e.numero), -1) + 1),
        hayPendiente: propios.some((e) => e.estado === "pendiente"),
      };
    });
  }

  async listarRecientes(pagina: number, porPagina: number, tx?: unknown): Promise<{ filas: EnvioConNombres[]; total: number }> {
    const db = this.client(tx);
    const [total, filas] = await Promise.all([
      db.envioWhatsapp.count(),
      db.envioWhatsapp.findMany({ orderBy: [{ creadoEn: "desc" }, { id: "desc" }], skip: (Math.max(1, pagina) - 1) * porPagina, take: porPagina }),
    ]);
    const [alumnos, padres] = await Promise.all([
      db.alumno.findMany({ where: { id: { in: filas.map((f) => f.alumnoId) } }, select: { id: true, nombre: true, apellido: true } }),
      db.padre.findMany({ where: { id: { in: filas.flatMap((f) => (f.padreId ? [f.padreId] : [])) } }, select: { id: true, nombre: true, apellido: true } }),
    ]);
    const nombre = (x?: { nombre: string; apellido: string }) => (x ? `${x.nombre} ${x.apellido}` : null);
    return {
      total,
      filas: filas.map((f) => ({ ...aEnvio(f), alumnoNombre: nombre(alumnos.find((a) => a.id === f.alumnoId)), responsableNombre: nombre(padres.find((p) => p.id === f.padreId)) })),
    };
  }

  async guardarEvento(evento: { id: string; tipo: string; cuerpo: unknown }, tx?: unknown): Promise<boolean> {
    const { count } = await this.client(tx).eventoWhatsapp.createMany({ data: [{ id: evento.id, tipo: evento.tipo, cuerpo: evento.cuerpo as Prisma.InputJsonValue }], skipDuplicates: true });
    return count === 1;
  }

  async eventosPendientes(limite: number, maxIntentos: number, soloNuevos: boolean, tx?: unknown): Promise<EventoPendiente[]> {
    const filas = await this.client(tx).eventoWhatsapp.findMany({
      where: { procesadoEn: null, intentos: soloNuevos ? 0 : { lt: maxIntentos } },
      orderBy: [{ recibidoEn: "asc" }, { id: "asc" }],
      take: limite,
    });
    return filas.map((f) => ({ id: f.id, tipo: f.tipo, cuerpo: f.cuerpo, intentos: f.intentos }));
  }

  async marcarEventoProcesado(id: string, ahora: Date, tx?: unknown): Promise<void> {
    await this.client(tx).eventoWhatsapp.update({ where: { id }, data: { procesadoEn: ahora } });
  }

  async marcarEventoConError(id: string, error: string, abandonar: boolean, ahora: Date, tx?: unknown): Promise<void> {
    await this.client(tx).eventoWhatsapp.update({ where: { id }, data: { intentos: { increment: 1 }, error, ...(abandonar && { procesadoEn: ahora }) } });
  }

  async borrarEventosProcesadosAntesDe(limite: Date, tx?: unknown): Promise<number> {
    const { count } = await this.client(tx).eventoWhatsapp.deleteMany({ where: { procesadoEn: { lt: limite } } });
    return count;
  }

  async registrarEventoDeCuenta(e: EventoDeCuentaWhatsapp, tx?: unknown): Promise<boolean> {
    const restricciones = e.restricciones.map((r) => ({ tipo: r.tipo, vence: r.vence ? r.vence.toISOString() : null }));
    const { count } = await this.client(tx).eventoDeCuentaWhatsapp.createMany({
      data: [{ id: e.id, tipo: e.tipo, evento: e.evento, accountReviewStatus: e.accountReviewStatus, decision: e.decision, restricciones, violationType: e.violationType, banState: e.banState, banDate: e.banDate, momento: e.momento }],
      skipDuplicates: true,
    });
    return count === 1;
  }

  async ultimosEventosDeCuenta(limite: number, tx?: unknown): Promise<EventoDeCuentaWhatsapp[]> {
    const filas = await this.client(tx).eventoDeCuentaWhatsapp.findMany({ orderBy: [{ momento: "desc" }, { creadoEn: "desc" }], take: limite });
    return filas.map((f) => ({
      id: f.id,
      tipo: f.tipo as EventoDeCuentaWhatsapp["tipo"],
      evento: f.evento,
      accountReviewStatus: f.accountReviewStatus,
      decision: f.decision,
      restricciones: (Array.isArray(f.restricciones) ? f.restricciones : []).flatMap((r) => {
        const o = r as { tipo?: unknown; vence?: unknown };
        return typeof o.tipo === "string" ? [{ tipo: o.tipo, vence: typeof o.vence === "string" ? new Date(o.vence) : null }] : [];
      }),
      violationType: f.violationType,
      banState: f.banState,
      banDate: f.banDate,
      momento: f.momento,
    }));
  }

  async registrarMensaje(m: MensajeWhatsapp, tx?: unknown): Promise<boolean> {
    const { count } = await this.client(tx).mensajeWhatsapp.createMany({ data: [m], skipDuplicates: true });
    return count === 1;
  }

  async actualizarEstadoDeMensaje(id: string, estado: string, tx?: unknown): Promise<boolean> {
    const { count } = await this.client(tx).mensajeWhatsapp.updateMany({ where: { id, direccion: "saliente" satisfies DireccionMensaje }, data: { estado } });
    return count === 1;
  }

  async ultimoEntrante(telefono: string, tx?: unknown): Promise<Date | null> {
    const fila = await this.client(tx).mensajeWhatsapp.findFirst({
      where: { telefono, direccion: "entrante" satisfies DireccionMensaje },
      orderBy: { momento: "desc" },
      select: { momento: true },
    });
    return fila?.momento ?? null;
  }

  async esTelefonoDeResponsable(telefono: string, tx?: unknown): Promise<boolean> {
    // Las fichas guardan el celular como `+549` + 10 dígitos (`normalizarCelular`).
    return (await this.client(tx).padre.findFirst({ where: { telefono: `+${telefono}` }, select: { id: true } })) !== null;
  }
}
