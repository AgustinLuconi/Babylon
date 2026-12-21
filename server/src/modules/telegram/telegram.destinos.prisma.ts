import type { Prisma, PrismaClient } from "@prisma/client";
import type { ConexionDeAviso, DestinoDeAviso } from "./telegram.avisos.entity";
import type { AusenciaParaBoton, CuotaParaBoton, DestinosDeTelegram, NotaParaBoton, ObservacionParaAviso } from "./telegram.destinos";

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

  async notaDeLaEvaluacion(evaluacionId: string, alumnoId: string): Promise<NotaParaBoton | null> {
    const evaluacion = await this.prisma.evaluacion.findUnique({ where: { id: evaluacionId }, select: { nombre: true, fecha: true, estado: true, cursoId: true } });
    if (!evaluacion || evaluacion.estado !== "publicada") return null;
    const nota = await this.prisma.calificacion.findUnique({ where: { evaluacionId_alumnoId: { evaluacionId, alumnoId } }, select: { nota: true } });
    if (!nota) return null;
    // Promedio de las notas numéricas publicadas del alumno en ese curso.
    const todas = await this.prisma.calificacion.findMany({ where: { alumnoId, evaluacion: { cursoId: evaluacion.cursoId, estado: "publicada" } }, select: { nota: true } });
    const numeros = todas.map((c) => Number(c.nota.replace(",", "."))).filter((n) => Number.isFinite(n));
    const promedio = numeros.length > 0 ? (numeros.reduce((t, n) => t + n, 0) / numeros.length).toFixed(2).replace(/\.?0+$/, "") : null;
    return { evaluacion: evaluacion.nombre, fecha: evaluacion.fecha, nota: nota.nota, promedio };
  }

  async cuotasVencidas(alumnoId: string): Promise<CuotaParaBoton[]> {
    const filas = await this.prisma.cuota.findMany({ where: { alumnoId, estado: "vencida" }, orderBy: [{ anio: "asc" }, { mes: "asc" }], select: { mes: true, anio: true, vencimiento: true, montoFinal: true } });
    return filas.map((f) => ({ mes: f.mes, anio: f.anio, vencimiento: f.vencimiento, monto: f.montoFinal }));
  }

  async ausenciasRecientes(alumnoId: string, limite: number): Promise<AusenciaParaBoton[]> {
    const filas = await this.prisma.asistencia.findMany({ where: { alumnoId, estado: "ausente" }, orderBy: { fecha: "desc" }, take: limite, select: { fecha: true, justificada: true, motivo: true } });
    return filas.map((f) => ({ fecha: f.fecha, justificada: f.justificada, motivo: f.motivo }));
  }

  async observacionDe(observacionId: string, tx?: unknown): Promise<ObservacionParaAviso | null> {
    const db = this.db(tx);
    const o = await db.observacion.findUnique({ where: { id: observacionId } });
    if (!o) return null;
    const emisor = await db.usuario.findUnique({ where: { id: o.emisorId }, select: { nombre: true } });
    return { alumnoId: o.alumnoId, fecha: o.fecha, categoria: o.categoria, autor: emisor?.nombre ?? "", autorRol: o.emisorRol, texto: o.texto };
  }
}
