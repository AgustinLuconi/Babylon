import { Prisma, type PrismaClient } from "@prisma/client";
import { ConflictError, EntityNotFoundError } from "../../core/errors";
import type { Cambios } from "../../core/ports";
import { traducirErrorDeEscritura } from "../../core/adapters/prismaErrores";
import type { Nivel } from "./nivel.entity";
import type { NivelRepository } from "./nivel.repository";
import type { ColorDeNivel } from "./nivel.reglas";

type FilaNivel = Awaited<ReturnType<PrismaClient["nivel"]["findUniqueOrThrow"]>>;

function aEntidad(fila: FilaNivel): Nivel {
  return { ...fila, color: fila.color as ColorDeNivel };
}

const ORDENADOS = [{ orden: "asc" }, { nombre: "asc" }] as const;

export class PrismaNivelRepository implements NivelRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private client(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async findById(id: string, tx?: unknown): Promise<Nivel | null> {
    const fila = await this.client(tx).nivel.findUnique({ where: { id } });
    return fila ? aEntidad(fila) : null;
  }

  async findByIds(ids: string[], tx?: unknown): Promise<Nivel[]> {
    const filas = await this.client(tx).nivel.findMany({ where: { id: { in: ids } }, orderBy: [...ORDENADOS] });
    return filas.map(aEntidad);
  }

  async findAll(tx?: unknown): Promise<Nivel[]> {
    const filas = await this.client(tx).nivel.findMany({ orderBy: [...ORDENADOS] });
    return filas.map(aEntidad);
  }

  async create(entidad: Nivel, tx?: unknown): Promise<Nivel> {
    try {
      return aEntidad(await this.client(tx).nivel.create({ data: entidad }));
    } catch (error) {
      throw traducirErrorDeEscritura(error, "Nivel", entidad.id, "nivel");
    }
  }

  async update(id: string, entidad: Nivel, tx?: unknown): Promise<Nivel> {
    try {
      return aEntidad(await this.client(tx).nivel.update({ where: { id }, data: entidad }));
    } catch (error) {
      throw traducirErrorDeEscritura(error, "Nivel", id, "nivel");
    }
  }

  async actualizarParcial(id: string, cambios: Cambios<Nivel>, tx?: unknown): Promise<Nivel> {
    try {
      return aEntidad(await this.client(tx).nivel.update({ where: { id }, data: cambios }));
    } catch (error) {
      throw traducirErrorDeEscritura(error, "Nivel", id, "nivel");
    }
  }

  async delete(id: string, tx?: unknown): Promise<void> {
    try {
      await this.client(tx).nivel.delete({ where: { id } });
    } catch (error) {
      // La clave de Curso.nivelId es RESTRICT: un nivel con cursos no se puede borrar (se desactiva).
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        throw new ConflictError("Ese nivel tiene cursos: desactivalo en vez de borrarlo");
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") throw new EntityNotFoundError("Nivel", id);
      throw error;
    }
  }

  async contarCursosPorNivel(tx?: unknown): Promise<Map<string, number>> {
    const filas = await this.client(tx).curso.groupBy({ by: ["nivelId"], _count: { _all: true } });
    return new Map(filas.map((f) => [f.nivelId, f._count._all]));
  }

  async idsDeCursosDelNivel(id: string, tx?: unknown): Promise<string[]> {
    const filas = await this.client(tx).curso.findMany({ where: { nivelId: id }, select: { id: true } });
    return filas.map((f) => f.id);
  }

  async reordenar(ids: string[], tx?: unknown): Promise<void> {
    // De a una y en orden: dentro de una transacción las consultas se hacen en fila, y así un fallo corta ahí mismo.
    const escribir = async (c: Prisma.TransactionClient) => {
      for (const [i, id] of ids.entries()) await c.nivel.update({ where: { id }, data: { orden: i + 1 } });
    };
    if (tx) await escribir(tx as Prisma.TransactionClient);
    else await this.prisma.$transaction((c) => escribir(c));
  }

  async bloquear(tx?: unknown): Promise<void> {
    await this.client(tx).$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"niveles"}, 0))`;
  }
}
