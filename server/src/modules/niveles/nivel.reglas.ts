// Reglas puras de los niveles de un curso (sin base de datos ni Express).

// Paleta cerrada de colores para un nivel. Sin rojo ni verde: ya significan "vencido" y "pagado" en el resto del sistema.
// El client tiene la misma lista con sus valores de color (y los del modo oscuro).
export const COLORES_DE_NIVEL = ["celeste", "violeta", "naranja", "ambar", "rosa", "turquesa", "indigo", "pizarra"] as const;
export type ColorDeNivel = (typeof COLORES_DE_NIVEL)[number];

// Para comparar nombres sin mirar mayúsculas, tildes ni espacios de más: "Teens  A1" y "teéns a1" son el mismo nombre.
export function claveDeNombre(nombre: string): string {
  return nombre.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
}

// El orden nuevo tiene que ser exactamente una permutación de los niveles que existen: ni uno de menos, ni uno inventado,
// ni uno repetido. Devuelve el mensaje del problema, o null si está bien.
export function validarOrden(ids: string[], existentes: string[]): string | null {
  const repetidos = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (repetidos.length > 0) return `Hay niveles repetidos en el orden: ${[...new Set(repetidos)].join(", ")}`;
  const conocidos = new Set(existentes);
  const inventados = ids.filter((id) => !conocidos.has(id));
  if (inventados.length > 0) return `Hay niveles que no existen en el orden: ${inventados.join(", ")}`;
  const enviados = new Set(ids);
  const faltantes = existentes.filter((id) => !enviados.has(id));
  if (faltantes.length > 0) return `Faltan niveles en el orden: ${faltantes.join(", ")}`;
  return null;
}
