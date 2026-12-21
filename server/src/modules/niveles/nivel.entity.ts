import type { ColorDeNivel } from "./nivel.reglas";

// Clasificación gruesa de un curso (color, filtros y gráfico del Resumen). La gestiona el administrador.
export interface Nivel {
  id: string;
  nombre: string;
  color: ColorDeNivel;
  orden: number;
  activo: boolean;
}

// Lo que lleva embebido cada curso: alcanza para dibujar su etiqueta (nombre y color) sin pedir la lista de niveles.
export type NivelDeCurso = Pick<Nivel, "id" | "nombre" | "color">;
