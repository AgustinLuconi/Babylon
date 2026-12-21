import { z } from "zod";
import { textoRequerido } from "../../core/validacion";

// Hasta 1.000 caracteres: cada pregunta viaja entera al modelo y cuenta contra el cupo de tokens por minuto.
// Largo máximo de un mensaje al asistente (también el de lo que se dicta por voz).
export const MAX_CARACTERES_DE_MENSAJE = 1000;

// `?duracion=` del dictado: segundos que declara el navegador (un número positivo; el tope real de 60 s lo pone la voz).
export const duracionDeAudioSchema = z.coerce.number().positive().max(600);

export const mensajeAlAsistenteSchema = z
  .object({
    conversacionId: z.string().min(1).max(64).optional(),
    mensaje: textoRequerido("El mensaje", MAX_CARACTERES_DE_MENSAJE),
  })
  .strict();

export type MensajeAlAsistenteInput = z.infer<typeof mensajeAlAsistenteSchema>;
