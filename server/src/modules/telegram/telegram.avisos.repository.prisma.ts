import type { Prisma, PrismaClient } from "@prisma/client";
import type { EnvioTelegram, EstadoDeEnvio, TipoDeAviso } from "./telegram.avisos.entity";
import type { AvisosTelegramRepository } from "./telegram.avisos.repository";

const ARRIENDO_MS = 5 * 60_000;
type Fila = Awaited<ReturnType<PrismaClient["envioTelegram"]["findUniqueOrThrow"]>>;
const aEnvio = (f: Fila): EnvioTelegram => ({ ...f, tipo: f.tipo as TipoDeAviso, estado: f.estado as EstadoDeEnvio });

export class PrismaAvisosTelegramRepository implements AvisosTelegramRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private db(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async envioPorId(id: string, tx?: unknown): Promise<EnvioTelegram | null> {
    const f = await this.db(tx).envioTelegram.findUnique({ where: { id } });
    return f ? aEnvio(f) : null;
  }

  async crearSiNoExiste(envio: EnvioTelegram, tx?: unknown): Promise<boolean> {
    const { count } = await this.db(tx).envioTelegram.createMany({ data: [envio], skipDuplicates: true });
    return count === 1;
  }

  async ultimoAvisoDelCaso(tipo: TipoDeAviso, alumnoId: string, tx?: unknown): Promise<Date | null> {
    const f = await this.db(tx).envioTelegram.findFirst({ where: { tipo, alumnoId, estado: { in: ["enviado", "pendiente"] } }, orderBy: { creadoEn: "desc" }, select: { creadoEn: true } });
    return f?.creadoEn ?? null;
  }

  async reclamarPendientes(ahora: Date, limite: number, tx?: unknown): Promise<EnvioTelegram[]> {
    const db = this.db(tx);
    const arriendo = new Date(ahora.getTime() + ARRIENDO_MS);
    const tomados = await db.$queryRaw<{ id: string }[]>`
      UPDATE "EnvioTelegram" SET "proximoIntentoEn" = ${arriendo}, "intentos" = "intentos" + 1
      WHERE "id" IN (
        SELECT "id" FROM "EnvioTelegram"
        WHERE "estado" = 'pendiente' AND "proximoIntentoEn" <= ${ahora}
        ORDER BY "proximoIntentoEn", "id" LIMIT ${limite}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id"`;
    if (tomados.length === 0) return [];
    return (await db.envioTelegram.findMany({ where: { id: { in: tomados.map((t) => t.id) } }, orderBy: [{ creadoEn: "asc" }, { id: "asc" }] })).map(aEnvio);
  }

  async reclamarCompaneros(lider: EnvioTelegram, ahora: Date, limite: number, tx?: unknown): Promise<EnvioTelegram[]> {
    const db = this.db(tx);
    const arriendo = new Date(ahora.getTime() + ARRIENDO_MS);
    const tomados = await db.$queryRaw<{ id: string }[]>`
      UPDATE "EnvioTelegram" SET "proximoIntentoEn" = ${arriendo}, "intentos" = "intentos" + 1
      WHERE "id" IN (
        SELECT "id" FROM "EnvioTelegram"
        WHERE "estado" = 'pendiente' AND "proximoIntentoEn" <= ${ahora} AND "id" <> ${lider.id}
          AND "usuarioId" = ${lider.usuarioId} AND "tipo" = ${lider.tipo}
        ORDER BY "creadoEn", "id" LIMIT ${limite}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING "id"`;
    if (tomados.length === 0) return [];
    return (await db.envioTelegram.findMany({ where: { id: { in: tomados.map((t) => t.id) } }, orderBy: [{ creadoEn: "asc" }, { id: "asc" }] })).map(aEnvio);
  }

  async marcar(ids: string[], cambios: { estado: EstadoDeEnvio; detalle?: string | null; enviadoEn?: Date; agrupadoCon?: string | null }, tx?: unknown): Promise<void> {
    if (ids.length === 0) return;
    await this.db(tx).envioTelegram.updateMany({ where: { id: { in: ids } }, data: cambios });
  }

  async reprogramar(ids: string[], proximoIntentoEn: Date, detalle: string, tx?: unknown): Promise<void> {
    if (ids.length === 0) return;
    await this.db(tx).envioTelegram.updateMany({ where: { id: { in: ids } }, data: { estado: "pendiente", proximoIntentoEn, detalle } });
  }

  async cancelarPendientesDelTipo(tipo: TipoDeAviso, detalle: string, tx?: unknown): Promise<number> {
    const r = await this.db(tx).envioTelegram.updateMany({ where: { tipo, estado: "pendiente" }, data: { estado: "omitido", detalle } });
    return r.count;
  }

  async limpiar(antesDe: Date, tx?: unknown): Promise<number> {
    const r = await this.db(tx).envioTelegram.deleteMany({ where: { estado: { not: "pendiente" }, creadoEn: { lt: antesDe } } });
    return r.count;
  }

  async desactivadas(usuarioId: string, tx?: unknown): Promise<TipoDeAviso[]> {
    return (await this.db(tx).preferenciaTelegram.findMany({ where: { usuarioId } })).map((f) => f.tipo as TipoDeAviso);
  }

  async fijarPreferencia(usuarioId: string, tipo: TipoDeAviso, activa: boolean, tx?: unknown): Promise<void> {
    const db = this.db(tx);
    if (activa) await db.preferenciaTelegram.deleteMany({ where: { usuarioId, tipo } });
    else await db.preferenciaTelegram.createMany({ data: [{ usuarioId, tipo }], skipDuplicates: true });
  }

  async bloquearCuenta(usuarioId: string, tx: unknown): Promise<void> {
    await (tx as Prisma.TransactionClient).$queryRaw`SELECT "id" FROM "Usuario" WHERE "id" = ${usuarioId} FOR UPDATE`;
  }
}
