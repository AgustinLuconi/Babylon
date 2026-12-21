import { randomUUID } from "node:crypto";
import { EntityNotFoundError, ValidationError } from "../../core/errors";
import type { Publicador, UnitOfWork } from "../../core/ports";
import { soloPresentes } from "../../core/cambios";
import { sinAnuncios } from "../../core/eventos";
import { cicloSiempreAbierto, type VerificadorDeCiclo } from "../ciclos/ciclo.guarda";
import type { CicloRepository } from "../ciclos/ciclo.repository";
import type { ProfesorRepository } from "../profesores/profesor.repository";
import type { Nivel } from "../niveles/nivel.entity";
import type { NivelRepository } from "../niveles/nivel.repository";
import type { CursoRepository } from "./curso.repository";
import type { Curso } from "./curso.entity";
import type { Horario } from "./horario.entity";
import type { ActualizarCursoInput, CrearCursoInput } from "./curso.schema";
import type { EventosCambios } from "../cambios/cambio.eventos";
import type { EventosCursos } from "./curso.eventos";

export class CursoService {
  constructor(
    private readonly cursoRepo: CursoRepository,
    private readonly profesorRepo: ProfesorRepository,
    private readonly cicloRepo: CicloRepository,
    private readonly nivelRepo: NivelRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly anuncios: Publicador<EventosCursos & EventosCambios> = sinAnuncios(),
    private readonly verificador: VerificadorDeCiclo = cicloSiempreAbierto(),
  ) {}

  // El nivel que se elige para un curso tiene que existir y estar activo. (Un curso que ya tiene un nivel desactivado lo
  // conserva mientras no se lo cambie: ver `actualizarCurso`.)
  private async exigirNivelActivo(nivelId: string, tx: unknown): Promise<Nivel> {
    const nivel = await this.nivelRepo.findById(nivelId, tx);
    if (!nivel) {
      const mensaje = "El nivel elegido no existe";
      throw new ValidationError(mensaje, { nivelId: [mensaje] });
    }
    if (!nivel.activo) {
      const mensaje = `El nivel "${nivel.nombre}" está desactivado: elegí otro`;
      throw new ValidationError(mensaje, { nivelId: [mensaje] });
    }
    return nivel;
  }

  async listarCursos(): Promise<Curso[]> {
    return this.cursoRepo.findAll();
  }

  async listarPorProfesor(profesorId: string): Promise<Curso[]> {
    return this.cursoRepo.findByProfesorId(profesorId);
  }

  async listarPorCiclo(cicloId: string): Promise<Curso[]> {
    return this.cursoRepo.findByCicloId(cicloId);
  }

  async crearCurso(datos: CrearCursoInput): Promise<Curso> {
    const profesor = await this.profesorRepo.findById(datos.profesorId);
    if (!profesor) {
      throw new EntityNotFoundError("Profesor", datos.profesorId);
    }

    // Si no se especifica un ciclo (caso normal, alta desde la pantalla de
    // Admin), el curso nuevo queda asociado al ciclo activo. El import de
    // datos históricos es el único caso que manda `cicloId` explícito.
    let cicloId = datos.cicloId;
    if (!cicloId) {
      const activo = await this.cicloRepo.findActivo();
      if (!activo) {
        throw new EntityNotFoundError("Ciclo activo");
      }
      cicloId = activo.id;
    }

    // Atómico: el curso con sus horarios (antes podía quedar un curso sin horarios si fallaba a mitad de camino).
    return this.unitOfWork.runInTransaction(async (tx) => {
      await this.verificador.verificarCicloAbierto(cicloId, tx);
      const nivel = await this.exigirNivelActivo(datos.nivelId, tx);
      const curso: Curso = {
        id: randomUUID(),
        nombre: datos.nombre,
        nivelId: nivel.id,
        nivel: { id: nivel.id, nombre: nivel.nombre, color: nivel.color },
        profesorId: datos.profesorId,
        cicloId,
        aula: datos.aula,
        cupo: datos.cupo,
        estado: "activo",
      };
      await this.cursoRepo.create(curso, tx);
      for (const horario of datos.horarios) {
        await this.cursoRepo.agregarHorario({ id: randomUUID(), cursoId: curso.id, ...horario }, tx);
      }
      await this.anuncios.publicar("cursos.cambiaron", { cursoId: curso.id }, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "cursos", accion: "alta", ids: { cursoIds: [curso.id], profesorIds: [curso.profesorId] } }, tx);
      return curso;
    });
  }

  // Un curso con sus horarios (para el asistente: el horario de un alumno).
  async buscarConHorarios(id: string): Promise<{ curso: Curso; horarios: Horario[] } | null> {
    const curso = await this.cursoRepo.findById(id);
    return curso ? { curso, horarios: await this.cursoRepo.findHorariosByCursoId(id) } : null;
  }

  async listarHorarios(): Promise<Horario[]> {
    return this.cursoRepo.findAllHorarios();
  }

  async actualizarCurso(id: string, datos: ActualizarCursoInput): Promise<Curso> {
    return this.unitOfWork.runInTransaction(async (tx) => {
      const actual = await this.cursoRepo.findById(id, tx);
      if (!actual) {
        throw new EntityNotFoundError("Curso", id);
      }
      await this.verificador.verificarCicloAbierto(actual.cicloId, tx);
      // Solo si de verdad cambia de nivel: un curso con un nivel desactivado se puede editar sin tocar ese dato.
      if (datos.nivelId !== undefined && datos.nivelId !== actual.nivelId) await this.exigirNivelActivo(datos.nivelId, tx);
      if (datos.profesorId) {
        const profesor = await this.profesorRepo.findById(datos.profesorId, tx);
        if (!profesor) {
          throw new EntityNotFoundError("Profesor", datos.profesorId);
        }
      }

      // Solo las columnas que vinieron en el pedido: ausente no se toca, null borra. Los horarios no son una columna.
      const { horarios: _horarios, ...columnas } = datos;
      const actualizado = await this.cursoRepo.actualizarParcial(id, soloPresentes(columnas), tx);

      if (datos.horarios) {
        await this.cursoRepo.eliminarHorariosByCursoId(id, tx);
        for (const horario of datos.horarios) {
          await this.cursoRepo.agregarHorario({ id: randomUUID(), cursoId: id, ...horario }, tx);
        }
      }

      await this.anuncios.publicar("cursos.cambiaron", { cursoId: id }, tx);
      // El profesor anterior y el nuevo: al anterior le desaparece el curso.
      const profesorIds = [...new Set([actual.profesorId, actualizado.profesorId])];
      await this.anuncios.publicar("datos.cambiaron", { dato: "cursos", accion: "edicion", ids: { cursoIds: [id], profesorIds } }, tx);
      return actualizado;
    });
  }
}
