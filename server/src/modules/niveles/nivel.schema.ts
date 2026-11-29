import { z } from "zod";
import { textoRequerido } from "../../core/validacion";
import { COLORES_DE_NIVEL } from "./nivel.reglas";

const nombreSchema = textoRequerido("El nombre", 40);
const colorSchema = z.enum(COLORES_DE_NIVEL, { error: "Elegí un color de la lista" });

export const crearNivelSchema = z.object({ nombre: nombreSchema, color: colorSchema }).strict();
export type CrearNivelInput = z.infer<typeof crearNivelSchema>;

export const actualizarNivelSchema = z
  .object({ nombre: nombreSchema.optional(), color: colorSchema.optional(), activo: z.boolean({ error: "Activo tiene que ser verdadero o falso" }).optional() })
  .strict();
export type ActualizarNivelInput = z.infer<typeof actualizarNivelSchema>;

// El orden nuevo: todos los niveles, en el orden elegido (la validación de que sean exactamente los que existen la hace el service).
export const ordenarNivelesSchema = z.object({ ids: z.array(z.string().min(1), { error: "Mandá la lista de ids en el orden nuevo" }) }).strict();
