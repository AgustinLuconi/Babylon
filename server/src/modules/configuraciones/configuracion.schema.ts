import { z } from "zod";
import { borrable, emailSchema, texto } from "../../core/validacion";

export const actualizarConfiguracionSchema = z
  .object({
    valorCuota: z
      .number({ error: "El valor de la cuota tiene que ser un número" })
      .positive("El valor de la cuota debe ser mayor a cero")
      .max(10_000_000, "Valor demasiado alto")
      .optional(),
    diaVencimiento: z
      .number({ error: "El día de vencimiento tiene que estar entre 1 y 28" })
      .int("El día de vencimiento tiene que estar entre 1 y 28")
      .min(1, "El día de vencimiento tiene que estar entre 1 y 28")
      .max(28, "El día de vencimiento tiene que estar entre 1 y 28")
      .optional(),
    // Datos del instituto: ausente = no se toca; vacío o null = se borra.
    institutoDireccion: borrable(texto(150)),
    institutoTelefono: borrable(texto(60)),
    institutoHorario: borrable(texto(200)),
    institutoEmail: borrable(emailSchema),
  })
  .strict()
  .refine((datos) => Object.values(datos).some((v) => v !== undefined), "No hay nada para guardar");

export type ActualizarConfiguracionInput = z.infer<typeof actualizarConfiguracionSchema>;
