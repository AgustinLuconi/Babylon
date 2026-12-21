import { z } from "zod";

export const autorizarImagenSchema = z.object({ alumnoId: z.string().min(1) }).strict();

export type AutorizarImagenInput = z.infer<typeof autorizarImagenSchema>;

export const tipoConArchivoSchema = z.enum(["formulario_inscripcion", "copia_dni"]);

export const marcarCargadoSchema = z.object({ tipo: tipoConArchivoSchema }).strict();

export type MarcarCargadoInput = z.infer<typeof marcarCargadoSchema>;
