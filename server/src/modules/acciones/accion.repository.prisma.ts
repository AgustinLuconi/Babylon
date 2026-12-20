import type { Prisma, PrismaClient } from "@prisma/client";
import type { CanalDeAccion, EstadoDePropuesta, PropuestaDeAccion, QuienActua, VencidaConMensaje } from "./accion.entity";
import type { AccionRepository } from "./accion.repository";

type Fila = Awaited<ReturnType<PrismaClient["propuestaDeAccion"]["findUniqueOrThrow"]>>;
const aPropuesta = (f: Fila): PropuestaDeAccion => ({ ...f, canal: f.canal as CanalDeAccion, estado: f.estado as EstadoDePropuesta, datos: f.datos as Record<string, unknown> });

export class PrismaAccionRepository implements AccionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private db(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async bloquearCuenta(usuarioId: string, tx: unknown): Promise<void> {
    await (tx as Prisma.TransactionClient).$queryRaw`SELECT "id" FROM "Usuario" WHERE "id" = ${usuarioId} FOR UPDATE`;
  }

  async cancelarPendientesDe(usuarioId: string, ahora: Date, tx?: unknown): Promise<number> {
    return (await this.db(tx).propuestaDeAccion.updateMany({ where: { usuarioId, estado: "pendiente" }, data: { estado: "cancelada", resueltaEn: ahora } })).count;
  }

  async crear(p: PropuestaDeAccion, tx?: unknown): Promise<PropuestaDeAccion> {
    return aPropuesta(await this.db(tx).propuestaDeAccion.create({ data: { ...p, datos: p.datos as Prisma.InputJsonValue } }));
  }

  async buscar(id: string, tx?: unknown): Promise<PropuestaDeAccion | null> {
    const f = await this.db(tx).propuestaDeAccion.findUnique({ where: { id } });
    return f ? aPropuesta(f) : null;
  }

  async pendienteDe(q: QuienActua, ahora: Date, tx?: unknown): Promise<PropuestaDeAccion | null> {
    const f = await this.db(tx).propuestaDeAccion.findFirst({
      where: { usuarioId: q.usuarioId, rol: q.rol, canal: q.canal, estado: "pendiente", venceEn: { gt: ahora } },
      orderBy: { creadaEn: "desc" },
    });
    return f ? aPropuesta(f) : null;
  }

  async tomarParaEjecutar(id: string, q: QuienActua, ahora: Date, tx?: unknown): Promise<PropuestaDeAccion | null> {
    const { count } = await this.db(tx).propuestaDeAccion.updateMany({
      where: { id, usuarioId: q.usuarioId, rol: q.rol, canal: q.canal, estado: "pendiente", venceEn: { gt: ahora } },
      data: { estado: "ejecutando", tomadaEn: ahora },
    });
    return count === 1 ? this.buscar(id, tx) : null;
  }

  async marcarResultado(id: string, estado: "confirmada" | "fallida", detalle: string | null, ahora: Date, tx?: unknown): Promise<void> {
    await this.db(tx).propuestaDeAccion.updateMany({ where: { id, estado: "ejecutando" }, data: { estado, detalle, resueltaEn: ahora } });
  }

  async cancelar(id: string, q: QuienActua, ahora: Date, tx?: unknown): Promise<boolean> {
    const { count } = await this.db(tx).propuestaDeAccion.updateMany({
      where: { id, usuarioId: q.usuarioId, rol: q.rol, canal: q.canal, estado: "pendiente", venceEn: { gt: ahora } },
      data: { estado: "cancelada", resueltaEn: ahora },
    });
    return count === 1;
  }

  async contarConfirmadas(f: { usuarioId: string; canal?: CanalDeAccion; tipo?: string; desde: Date }, tx?: unknown): Promise<number> {
    return this.db(tx).propuestaDeAccion.count({
      where: { usuarioId: f.usuarioId, estado: "confirmada", resueltaEn: { gte: f.desde }, ...(f.canal ? { canal: f.canal } : {}), ...(f.tipo ? { tipo: f.tipo } : {}) },
    });
  }

  async vencerPendientes(ahora: Date, tx?: unknown): Promise<VencidaConMensaje[]> {
    const filas = await this.db(tx).$queryRaw<{ usuarioId: string; mensajeTelegramId: number | null; resumen: string }[]>`
      UPDATE "PropuestaDeAccion" SET "estado" = 'vencida', "resueltaEn" = ${ahora}
      WHERE "estado" = 'pendiente' AND "venceEn" <= ${ahora}
      RETURNING "usuarioId", "mensajeTelegramId", "resumen"`;
    return filas.filter((f): f is VencidaConMensaje => f.mensajeTelegramId !== null);
  }

  async darPorColgadas(limite: Date, ahora: Date, tx?: unknown): Promise<number> {
    return (await this.db(tx).propuestaDeAccion.updateMany({ where: { estado: "ejecutando", tomadaEn: { lt: limite } }, data: { estado: "fallida", detalle: "Quedó sin terminar", resueltaEn: ahora } })).count;
  }

  async anotarMensajeDeTelegram(id: string, mensajeId: number, tx?: unknown): Promise<void> {
    await this.db(tx).propuestaDeAccion.updateMany({ where: { id }, data: { mensajeTelegramId: mensajeId } });
  }

  async borrarAntiguas(antesDe: Date, tx?: unknown): Promise<number> {
    return (await this.db(tx).propuestaDeAccion.deleteMany({ where: { creadaEn: { lt: antesDe }, estado: { not: "pendiente" } } })).count;
  }
}
