import type { Cambios, Repository } from "../../core/ports";
import type { Nivel } from "./nivel.entity";

export interface NivelRepository extends Repository<Nivel> {
  // `findAll` devuelve los niveles en el orden elegido por el administrador (`orden`).
  findByIds(ids: string[], tx?: unknown): Promise<Nivel[]>;
  // Escribe solo las columnas recibidas.
  actualizarParcial(id: string, cambios: Cambios<Nivel>, tx?: unknown): Promise<Nivel>;
  // Cantidad de cursos de cada nivel (los niveles sin cursos no aparecen en el mapa).
  contarCursosPorNivel(tx?: unknown): Promise<Map<string, number>>;
  idsDeCursosDelNivel(id: string, tx?: unknown): Promise<string[]>;
  // Deja `orden` = 1, 2, 3… según la lista recibida (todos los niveles, ya validada por `validarOrden`).
  reordenar(ids: string[], tx?: unknown): Promise<void>;
  // Bloqueo de la tabla de niveles hasta el fin de la transacción: crear, renombrar y reordenar se hacen de a uno.
  bloquear(tx?: unknown): Promise<void>;
}
