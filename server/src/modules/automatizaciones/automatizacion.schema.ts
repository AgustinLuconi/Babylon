import { z } from "zod";

// El rango del número depende de la regla: lo valida el service con el catálogo.
export const actualizarAutomatizacionSchema = z
  .object({
    activa: z.boolean({ error: "El interruptor tiene que ser verdadero o falso" }).optional(),
    umbral: z.number({ error: "El número tiene que ser un número" }).int("El número tiene que ser entero").optional(),
    // Aviso por WhatsApp a la familia (solo las reglas que le avisan a la familia; el rango lo valida el service).
    avisarPorWhatsapp: z.boolean({ error: "El aviso por WhatsApp tiene que ser verdadero o falso" }).optional(),
    diasEntreAvisos: z.number({ error: "Los días entre avisos tienen que ser un número" }).int("Los días entre avisos tienen que ser un número entero").optional(),
    recordarCadaDias: z.number({ error: "Los días entre recordatorios tienen que ser un número o estar vacíos" }).int("Los días entre recordatorios tienen que ser un número entero").nullable().optional(),
    // Aviso por Telegram a la familia (solo las reglas que le avisan a la familia).
    avisarPorTelegram: z.boolean({ error: "El aviso por Telegram tiene que ser verdadero o falso" }).optional(),
    maximoDeRecordatorios: z.number({ error: "El máximo de recordatorios tiene que ser un número" }).int("El máximo de recordatorios tiene que ser un número entero").optional(),
  })
  .strict()
  .refine((d) => Object.values(d).some((v) => v !== undefined), { message: "Indicá qué querés cambiar" });

export type ActualizarAutomatizacionInput = z.infer<typeof actualizarAutomatizacionSchema>;

export const historialDeAutomatizacionSchema = z.object({ pagina: z.coerce.number({ error: "La página tiene que ser un número" }).int().min(1, "La página empieza en 1").default(1) });
