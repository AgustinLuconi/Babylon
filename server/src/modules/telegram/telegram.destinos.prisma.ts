import type { Prisma, PrismaClient } from "@prisma/client";
import type { ConexionDeAviso, DestinoDeAviso } from "./telegram.avisos.entity";
import type { DestinosDeTelegram } from "./telegram.destinos";

export class PrismaDestinosDeTelegram implements DestinosDeTelegram {
  constructor(private readonly prisma: PrismaClient) {}

  private db(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async destinoDe(alumnoId: string, cursoId: string | null, tx?: unknown): Promise<DestinoDeAviso | null> {
    const db = this.db(tx);
    const alumno = await db.alumno.findUnique({ where: { id: alumnoId }, include: { padre: { select: { nombre: true, usuarioId: true } } } });
    if (!alumno) return null;
    const curso = cursoId ? await db.curso.findUnique({ where: { id: cursoId }, select: { nombre: true } }) : null;
    return { usuarioId: alumno.padre?.usuarioId ?? null, responsable: alumno.padre?.nombre ?? "familia", alumno: alumno.nombre, propio: alumno.vinculoResponsable === "propio", curso: curso?.nombre ?? null };
  }

  async mesesVencidos(alumnoId: string, tx?: unknown): Promise<{ mes: number; anio: number }[]> {
    return this.db(tx).cuota.findMany({ where: { alumnoId, estado: "vencida" }, orderBy: [{ anio: "asc" }, { mes: "asc" }], select: { mes: true, anio: true } });
  }

  async conexionDe(usuarioId: string, tx?: unknown): Promise<ConexionDeAviso | null> {
    const v = await this.db(tx).vinculoTelegram.findUnique({ where: { usuarioId }, include: { usuario: { select: { estado: true, roles: true } } } });
    if (!v) return null;
    return { chatId: v.chatId, bloqueado: v.bloqueado, cuentaActiva: v.usuario.estado === "activo", esResponsable: v.usuario.roles.includes("padre") };
  }

  async estadoDeAlerta(alertaId: string, tx?: unknown): Promise<{ abierta: boolean; nivel: number; cursoId: string | null } | null> {
    const a = await this.db(tx).alertaAutomatica.findUnique({ where: { id: alertaId }, select: { resueltaEn: true, nivel: true, cursoId: true } });
    return a ? { abierta: a.resueltaEn === null, nivel: a.nivel, cursoId: a.cursoId } : null;
  }

  async alumnosConNotaPublicada(evaluacionId: string, alumnoIds: string[] | null, tx?: unknown): Promise<string[]> {
    const db = this.db(tx);
    const evaluacion = await db.evaluacion.findUnique({ where: { id: evaluacionId }, select: { estado: true } });
    if (!evaluacion || evaluacion.estado !== "publicada") return [];
    const filas = await db.calificacion.findMany({ where: { evaluacionId, ...(alumnoIds ? { alumnoId: { in: alumnoIds } } : {}) }, select: { alumnoId: true } });
    return filas.map((f) => f.alumnoId);
  }
}
