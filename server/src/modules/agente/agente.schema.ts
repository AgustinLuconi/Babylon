import { z } from "zod";
import { textoRequerido } from "../../core/validacion";

// Hasta 1.000 caracteres: cada pregunta viaja entera al modelo y cuenta contra el cupo de tokens por minuto.
export const mensajeAlAsistenteSchema = z
  .object({
    conversacionId: z.string().min(1).max(64).optional(),
    mensaje: textoRequerido("El mensaje", 1000),
  })
  .strict();

export type MensajeAlAsistenteInput = z.infer<typeof mensajeAlAsistenteSchema>;
