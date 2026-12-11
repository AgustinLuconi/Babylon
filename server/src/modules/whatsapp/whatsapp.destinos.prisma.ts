import type { Prisma, PrismaClient } from "@prisma/client";
import type { DestinoDeAviso, DestinosDeAviso } from "./whatsapp.destinos";

export class PrismaDestinosDeAviso implements DestinosDeAviso {
  constructor(private readonly prisma: PrismaClient) {}

  private client(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async destinoDe(alumnoId: string, cursoId: string | null, tx?: unknown): Promise<DestinoDeAviso | null> {
    const db = this.client(tx);
    const alumno = await db.alumno.findUnique({ where: { id: alumnoId }, include: { padre: { select: { id: true, nombre: true, telefono: true } } } });
    if (!alumno) return null;
    const curso = cursoId ? await db.curso.findUnique({ where: { id: cursoId }, select: { nombre: true } }) : null;
    return {
      padreId: alumno.padre?.id ?? null,
      responsable: alumno.padre?.nombre ?? "familia",
      telefono: alumno.padre?.telefono ?? null,
      alumno: `${alumno.nombre} ${alumno.apellido}`,
      propio: alumno.vinculoResponsable === "propio",
      curso: curso?.nombre ?? null,
    };
  }

  async estadoDeAlerta(alertaId: string, tx?: unknown): Promise<{ abierta: boolean; nivel: number; cursoId: string | null } | null> {
    const alerta = await this.client(tx).alertaAutomatica.findUnique({ where: { id: alertaId }, select: { resueltaEn: true, nivel: true, cursoId: true } });
    return alerta ? { abierta: alerta.resueltaEn === null, nivel: alerta.nivel, cursoId: alerta.cursoId } : null;
  }
}
