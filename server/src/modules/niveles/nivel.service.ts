import { randomUUID } from "node:crypto";
import { ConflictError, EntityNotFoundError, ValidationError } from "../../core/errors";
import { soloPresentes } from "../../core/cambios";
import { sinAnuncios } from "../../core/eventos";
import type { Publicador, UnitOfWork } from "../../core/ports";
import type { EventosCambios } from "../cambios/cambio.eventos";
import type { Nivel } from "./nivel.entity";
import type { NivelRepository } from "./nivel.repository";
import { claveDeNombre, validarOrden } from "./nivel.reglas";
import type { ActualizarNivelInput, CrearNivelInput } from "./nivel.schema";

export type NivelConCursos = Nivel & { cursos?: number };

export class NivelService {
  constructor(
    private readonly repo: NivelRepository,
    private readonly unitOfWork: UnitOfWork,
    private readonly anuncios: Publicador<EventosCambios> = sinAnuncios(),
  ) {}

  // La lista, en el orden elegido. Solo el administrador necesita (y recibe) la cantidad de cursos de cada nivel.
  async listar(conCursos: boolean): Promise<NivelConCursos[]> {
    const niveles = await this.repo.findAll();
    if (!conCursos) return niveles;
    const cuenta = await this.repo.contarCursosPorNivel();
    return niveles.map((n) => ({ ...n, cursos: cuenta.get(n.id) ?? 0 }));
  }

  // Todas las escrituras toman primero el bloqueo de la tabla: dos pedidos simultáneos se hacen de a uno (el segundo ve al
  // primero), así no se duplican nombres ni se mezcla el orden.
  async crear(datos: CrearNivelInput): Promise<Nivel> {
    return this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.bloquear(tx);
      const existentes = await this.repo.findAll(tx);
      this.exigirNombreLibre(datos.nombre, existentes, null);
      const nivel: Nivel = {
        id: randomUUID(),
        nombre: datos.nombre,
        color: datos.color,
        orden: Math.max(0, ...existentes.map((n) => n.orden)) + 1,
        activo: true,
      };
      await this.repo.create(nivel, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "niveles", accion: "alta", ids: { nivelIds: [nivel.id] } }, tx);
      return nivel;
    });
  }

  async actualizar(id: string, datos: ActualizarNivelInput): Promise<Nivel> {
    return this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.bloquear(tx);
      const actual = await this.repo.findById(id, tx);
      if (!actual) throw new EntityNotFoundError("Nivel", id);
      if (datos.nombre !== undefined) this.exigirNombreLibre(datos.nombre, await this.repo.findAll(tx), id);
      const cambios = soloPresentes(datos);
      if (Object.keys(cambios).length === 0) return actual;
      const actualizado = await this.repo.actualizarParcial(id, cambios, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "niveles", accion: "edicion", ids: { nivelIds: [id] } }, tx);
      // Renombrar o cambiar el color se ve en los cursos de ese nivel: profesores y familias los llevan embebidos, así que se
      // les avisa como a cualquier edición de curso (el mecanismo existente recorta los ids a lo que cada uno ve).
      const seNota = (datos.nombre !== undefined && datos.nombre !== actual.nombre) || (datos.color !== undefined && datos.color !== actual.color);
      if (seNota) {
        const cursoIds = await this.repo.idsDeCursosDelNivel(id, tx);
        if (cursoIds.length > 0) await this.anuncios.publicar("datos.cambiaron", { dato: "cursos", accion: "edicion", ids: { cursoIds } }, tx);
      }
      return actualizado;
    });
  }

  async eliminar(id: string): Promise<void> {
    return this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.bloquear(tx);
      const actual = await this.repo.findById(id, tx);
      if (!actual) throw new EntityNotFoundError("Nivel", id);
      const cursos = (await this.repo.contarCursosPorNivel(tx)).get(id) ?? 0;
      if (cursos > 0) {
        throw new ConflictError(`Ese nivel tiene ${cursos} ${cursos === 1 ? "curso" : "cursos"}: desactivalo en vez de borrarlo`);
      }
      await this.repo.delete(id, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "niveles", accion: "baja", ids: { nivelIds: [id] } }, tx);
    });
  }

  async reordenar(ids: string[]): Promise<void> {
    await this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.bloquear(tx);
      const existentes = (await this.repo.findAll(tx)).map((n) => n.id);
      const error = validarOrden(ids, existentes);
      if (error) throw new ValidationError(error, { ids: [error] });
      await this.repo.reordenar(ids, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "niveles", accion: "orden", ids: { nivelIds: ids } }, tx);
    });
  }

  // El nombre no puede repetirse sin mirar mayúsculas, tildes ni espacios de más (el propio nivel no cuenta contra sí mismo).
  private exigirNombreLibre(nombre: string, existentes: Nivel[], propioId: string | null): void {
    const clave = claveDeNombre(nombre);
    if (existentes.some((n) => n.id !== propioId && claveDeNombre(n.nombre) === clave)) {
      const mensaje = "Ya existe un nivel con ese nombre";
      throw new ConflictError(mensaje);
    }
  }
}
