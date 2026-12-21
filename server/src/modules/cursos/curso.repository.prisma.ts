import type { Prisma, PrismaClient } from "@prisma/client";
import { EntityNotFoundError } from "../../core/errors";
import type { Cambios } from "../../core/ports";
import { traducirErrorDeEscritura } from "../../core/adapters/prismaErrores";
import type { CursoRepository } from "./curso.repository";
import type { Curso } from "./curso.entity";
import type { Horario } from "./horario.entity";
import type { ColorDeNivel } from "../niveles/nivel.reglas";

// Todas las lecturas traen el nivel (nombre y color) embebido en el curso.
const CON_NIVEL = { nivel: true } as const;
type FilaCurso = Prisma.CursoGetPayload<{ include: typeof CON_NIVEL }>;

function aEntidad(fila: FilaCurso): Curso {
  const { nivel, aula, ...resto } = fila;
  return { ...resto, aula: aula ?? undefined, nivel: { id: nivel.id, nombre: nivel.nombre, color: nivel.color as ColorDeNivel } };
}

// Solo las columnas: el nivel embebido no se escribe (se escribe `nivelId`).
function columnas<T extends { nivel?: unknown }>(entidad: T): Omit<T, "nivel"> {
  const { nivel: _nivel, ...resto } = entidad;
  return resto;
}

export class PrismaCursoRepository implements CursoRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private client(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async findById(id: string, tx?: unknown): Promise<Curso | null> {
    const fila = await this.client(tx).curso.findUnique({ where: { id }, include: CON_NIVEL });
    return fila ? aEntidad(fila) : null;
  }

  async findByProfesorId(profesorId: string, tx?: unknown): Promise<Curso[]> {
    const filas = await this.client(tx).curso.findMany({ where: { profesorId }, include: CON_NIVEL });
    return filas.map(aEntidad);
  }

  async findByCicloId(cicloId: string, tx?: unknown): Promise<Curso[]> {
    const filas = await this.client(tx).curso.findMany({ where: { cicloId }, include: CON_NIVEL });
    return filas.map(aEntidad);
  }

  async findAll(tx?: unknown): Promise<Curso[]> {
    const filas = await this.client(tx).curso.findMany({ include: CON_NIVEL });
    return filas.map(aEntidad);
  }

  async create(entidad: Curso, tx?: unknown): Promise<Curso> {
    try {
      const fila = await this.client(tx).curso.create({ data: columnas(entidad), include: CON_NIVEL });
      return aEntidad(fila);
    } catch (error) {
      // Por ejemplo, el nivel se borró entre que se validó y que se escribió el curso (FK): error de dominio, no un 500.
      throw traducirErrorDeEscritura(error, "Curso", entidad.id, "curso");
    }
  }

  async update(id: string, entidad: Curso, tx?: unknown): Promise<Curso> {
    try {
      const fila = await this.client(tx).curso.update({ where: { id }, data: columnas(entidad), include: CON_NIVEL });
      return aEntidad(fila);
    } catch {
      throw new EntityNotFoundError("Curso", id);
    }
  }

  async actualizarParcial(id: string, cambios: Cambios<Curso>, tx?: unknown): Promise<Curso> {
    try {
      const fila = await this.client(tx).curso.update({ where: { id }, data: columnas(cambios), include: CON_NIVEL });
      return aEntidad(fila);
    } catch (error) {
      throw traducirErrorDeEscritura(error, "Curso", id);
    }
  }

  async delete(id: string, tx?: unknown): Promise<void> {
    try {
      await this.client(tx).curso.delete({ where: { id } });
    } catch {
      throw new EntityNotFoundError("Curso", id);
    }
  }

  async agregarHorario(horario: Horario, tx?: unknown): Promise<Horario> {
    return this.client(tx).horario.create({ data: horario });
  }

  async findHorariosByCursoId(cursoId: string, tx?: unknown): Promise<Horario[]> {
    return this.client(tx).horario.findMany({ where: { cursoId } });
  }

  async findAllHorarios(tx?: unknown): Promise<Horario[]> {
    return this.client(tx).horario.findMany();
  }

  async eliminarHorariosByCursoId(cursoId: string, tx?: unknown): Promise<void> {
    await this.client(tx).horario.deleteMany({ where: { cursoId } });
  }
}
