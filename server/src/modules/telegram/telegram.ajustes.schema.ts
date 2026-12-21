import { z } from "zod";

const hora = (etiqueta: string) =>
  z.number({ error: `${etiqueta} tiene que ser un número` }).int(`${etiqueta} tiene que ser una hora entera`).min(0, `${etiqueta} tiene que estar entre 0 y 23`).max(23, `${etiqueta} tiene que estar entre 0 y 23`);

// Lo que el administrador edita de los avisos por Telegram: la franja (hora de Argentina, desde ≤ hora < hasta) y los días
// mínimos entre dos avisos del mismo caso. Cualquier subconjunto; la coherencia de la franja se comprueba contra lo guardado.
export const ajustesDeAvisosSchema = z
  .object({
    horaDesde: hora("La hora de inicio").optional(),
    horaHasta: hora("La hora de fin").optional(),
    diasEntreAvisos: z.number({ error: "Los días entre avisos tienen que ser un número" }).int("Los días entre avisos tienen que ser un número entero").min(1, "Los días entre avisos van de 1 a 90").max(90, "Los días entre avisos van de 1 a 90").optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, { message: "No hay nada para cambiar" })
  .refine((d) => d.horaDesde === undefined || d.horaHasta === undefined || d.horaDesde < d.horaHasta, { message: "La hora de inicio tiene que ser anterior a la de fin" });

export type AjustesDeAvisosInput = z.infer<typeof ajustesDeAvisosSchema>;
