import { z } from "zod";

const hora = (etiqueta: string) =>
  z.number({ error: `${etiqueta} tiene que ser un número` }).int(`${etiqueta} tiene que ser una hora entera`).min(0, `${etiqueta} tiene que estar entre 0 y 23`).max(23, `${etiqueta} tiene que estar entre 0 y 23`);

// La franja en que se mandan los mensajes (hora de Argentina): desde ≤ hora < hasta.
export const actualizarHorarioSchema = z
  .object({ horaDesde: hora("La hora de inicio"), horaHasta: hora("La hora de fin") })
  .strict()
  .refine((d) => d.horaDesde < d.horaHasta, { message: "La hora de inicio tiene que ser anterior a la de fin" });

export type ActualizarHorarioInput = z.infer<typeof actualizarHorarioSchema>;

export const listarEnviosSchema = z.object({ pagina: z.coerce.number({ error: "La página tiene que ser un número" }).int().min(1, "La página empieza en 1").default(1) });
