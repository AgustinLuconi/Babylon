import type { CodigoTelegram as FilaCodigo, Prisma, PrismaClient, VinculoTelegram as FilaVinculo } from "@prisma/client";
import { soloPresentes } from "../../core/cambios";
import type { Cambios } from "../../core/ports";
import type { CodigoTelegram, CuentaDelChat, VinculoTelegram } from "./telegram.entity";
import type { TelegramRepository } from "./telegram.repository";

const vinculo = (f: FilaVinculo): VinculoTelegram => ({ usuarioId: f.usuarioId, chatId: f.chatId, nombre: f.nombre, rolActivo: f.rolActivo, bloqueado: f.bloqueado, creadoEn: f.creadoEn });
const codigo = (f: FilaCodigo): CodigoTelegram => ({ id: f.id, hash: f.hash, usuarioId: f.usuarioId, creadoEn: f.creadoEn, venceEn: f.venceEn, usadoEn: f.usadoEn, chatId: f.chatId, mensajeId: f.mensajeId });

export class PrismaTelegramRepository implements TelegramRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private db(tx?: unknown): Prisma.TransactionClient | PrismaClient {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async vinculoDeCuenta(usuarioId: string, tx?: unknown): Promise<VinculoTelegram | null> {
    const f = await this.db(tx).vinculoTelegram.findUnique({ where: { usuarioId } });
    return f ? vinculo(f) : null;
  }

  async vinculoDeChat(chatId: string, tx?: unknown): Promise<VinculoTelegram | null> {
    const f = await this.db(tx).vinculoTelegram.findUnique({ where: { chatId } });
    return f ? vinculo(f) : null;
  }

  async conectar(v: VinculoTelegram, tx?: unknown): Promise<VinculoTelegram[]> {
    const db = this.db(tx);
    const previos = await db.vinculoTelegram.findMany({ where: { OR: [{ usuarioId: v.usuarioId }, { chatId: v.chatId }] } });
    await db.vinculoTelegram.deleteMany({ where: { OR: [{ usuarioId: v.usuarioId }, { chatId: v.chatId }] } });
    await db.vinculoTelegram.create({ data: v });
    return previos.map(vinculo);
  }

  async actualizarVinculo(usuarioId: string, cambios: Cambios<Pick<VinculoTelegram, "rolActivo" | "bloqueado">>, tx?: unknown): Promise<void> {
    await this.db(tx).vinculoTelegram.updateMany({ where: { usuarioId }, data: soloPresentes(cambios) as Prisma.VinculoTelegramUpdateManyMutationInput });
  }

  async desconectar(usuarioId: string, tx?: unknown): Promise<VinculoTelegram | null> {
    const db = this.db(tx);
    const f = await db.vinculoTelegram.findUnique({ where: { usuarioId } });
    if (!f) return null;
    await db.vinculoTelegram.deleteMany({ where: { usuarioId } });
    return vinculo(f);
  }

  async listarVinculos(tx?: unknown): Promise<VinculoTelegram[]> {
    return (await this.db(tx).vinculoTelegram.findMany({ orderBy: { creadoEn: "asc" } })).map(vinculo);
  }

  async crearCodigo(c: CodigoTelegram, tx?: unknown): Promise<void> {
    await this.db(tx).codigoTelegram.create({ data: c });
  }

  async anularCodigosSinUsar(usuarioId: string, ahora: Date, tx?: unknown): Promise<void> {
    await this.db(tx).codigoTelegram.updateMany({ where: { usuarioId, usadoEn: null, venceEn: { gt: ahora } }, data: { venceEn: ahora } });
  }

  async codigoPorHash(hash: string, tx?: unknown): Promise<CodigoTelegram | null> {
    const f = await this.db(tx).codigoTelegram.findUnique({ where: { hash } });
    return f ? codigo(f) : null;
  }

  async codigoPorId(id: string, tx?: unknown): Promise<CodigoTelegram | null> {
    const f = await this.db(tx).codigoTelegram.findUnique({ where: { id } });
    return f ? codigo(f) : null;
  }

  async asignarChatAlCodigo(id: string, chatId: string, tx?: unknown): Promise<boolean> {
    const r = await this.db(tx).codigoTelegram.updateMany({ where: { id, usadoEn: null, OR: [{ chatId: null }, { chatId }] }, data: { chatId } });
    return r.count === 1;
  }

  async usarCodigo(id: string, ahora: Date, tx?: unknown): Promise<boolean> {
    const r = await this.db(tx).codigoTelegram.updateMany({ where: { id, usadoEn: null, venceEn: { gt: ahora } }, data: { usadoEn: ahora } });
    return r.count === 1;
  }

  async anotarMensajeDelCodigo(id: string, mensajeId: number | null, tx?: unknown): Promise<void> {
    await this.db(tx).codigoTelegram.updateMany({ where: { id }, data: { mensajeId } });
  }

  async codigosConBotonesVencidos(ahora: Date, tx?: unknown): Promise<CodigoTelegram[]> {
    const filas = await this.db(tx).codigoTelegram.findMany({ where: { mensajeId: { not: null }, chatId: { not: null }, usadoEn: null, venceEn: { lte: ahora } }, take: 50 });
    return filas.map(codigo);
  }

  async limpiarCodigos(antesDe: Date, tx?: unknown): Promise<number> {
    const r = await this.db(tx).codigoTelegram.deleteMany({ where: { OR: [{ usadoEn: { lt: antesDe } }, { venceEn: { lt: antesDe } }] } });
    return r.count;
  }

  async cuenta(usuarioId: string, tx?: unknown): Promise<CuentaDelChat | null> {
    const u = await this.db(tx).usuario.findUnique({ where: { id: usuarioId }, select: { id: true, nombre: true, roles: true, estado: true } });
    return u ? { usuarioId: u.id, nombre: u.nombre, roles: u.roles, activa: u.estado === "activo" } : null;
  }

  // El mismo bloqueo que toman los cambios de la cuenta (UsuarioService): una conexión no se cruza con una desactivación.
  async bloquearCuenta(usuarioId: string, tx: unknown): Promise<void> {
    await this.db(tx).$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${usuarioId}, 0))`;
  }
}
