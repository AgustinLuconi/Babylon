import type { Prisma, PrismaClient } from "@prisma/client";
import { traducirErrorDeEscritura } from "../../core/adapters/prismaErrores";
import type { Cambios } from "../../core/ports";
import type { EnvioWhatsapp, EstadoEnvio, PlantillaId, ReglaDeFamilia } from "./whatsapp.entity";
import type { CandidatoARecordar, EnvioConNombres, EnvioWhatsappRepository } from "./whatsapp.repository";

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
  mensajeIdMeta: f.mensajeIdMeta,
  detalle: f.detalle,
  creadoEn: f.creadoEn,
  enviadoEn: f.enviadoEn,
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
          { OR: [{ mensajeIdMeta: null }, { NOT: { mensajeIdMeta: { startsWith: PREFIJO_DE_REGISTRO } } }] },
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

  async buscarPorMensajeIdMeta(mensajeId: string, tx?: unknown): Promise<EnvioWhatsapp | null> {
    const fila = await this.client(tx).envioWhatsapp.findUnique({ where: { mensajeIdMeta: mensajeId } });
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
      const reales = caso.filter((e) => !e.mensajeIdMeta?.startsWith(PREFIJO_DE_REGISTRO));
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
}
