import type { ReactNode } from "react";
import type { NivelDeCurso } from "../types";

// La etiqueta de color de un nivel. Recibe el nivel que ya trae cada curso ({ nombre, color }): no consulta ninguna lista.
// Por defecto muestra el nombre del nivel; cada pantalla puede poner otro texto (por ejemplo el nombre del curso).
export function NivelPill({ nivel, children }: { nivel: Pick<NivelDeCurso, "nombre" | "color">; children?: ReactNode }) {
  return <span className={`level-pill nivel-${nivel.color}`}>{children ?? nivel.nombre}</span>;
}
