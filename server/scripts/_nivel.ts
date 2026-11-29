// Ayudante de scripts y baterías: el id de un nivel por su NOMBRE. Si no existe lo crea (color por defecto "pizarra", al
// final del orden): así un script no se rompe si el administrador renombró o borró un nivel (por ejemplo el importador del
// ciclo 2025, que se corre sobre una base ya en uso).
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { claveDeNombre, type ColorDeNivel } from "../src/modules/niveles/nivel.reglas";

// Las claves de antes (el tipo fijo que ya no existe) y el nombre del nivel que las reemplazó. Los archivos del importador y los
// datos de prueba siguen nombrando el nivel con la clave histórica ("kids", "teens_a2"…) y se traduce acá.
export const NOMBRE_DE_NIVEL = {
  kids: "Kids",
  teens_a1: "Teens A1",
  teens_a2: "Teens A2",
  adults_b1: "Adults B1",
  adults_b2: "Adults B2",
  cambridge_prep: "Cambridge Prep",
} as const;

export async function nivelIdPorNombre(prisma: PrismaClient, nombre: string, color: ColorDeNivel = "pizarra"): Promise<string> {
  const clave = claveDeNombre(nombre);
  const existente = (await prisma.nivel.findMany()).find((n) => claveDeNombre(n.nombre) === clave);
  if (existente) return existente.id;
  const ultimo = await prisma.nivel.aggregate({ _max: { orden: true } });
  const creado = await prisma.nivel.create({ data: { id: randomUUID(), nombre, color, orden: (ultimo._max.orden ?? 0) + 1, activo: true } });
  return creado.id;
}
