import { descripcionDeDestinos, destinosDelRol, rutaDeDestino, rutaDeLegajo } from "./agente.rutas";
import type { Herramienta } from "./agente.herramientas";

// Llevan al usuario a una pantalla del sistema. El modelo nunca ve la ruta: solo recibe "listo" y la acción viaja aparte, al
// cliente, que la vuelve a comprobar. Solo web (por WhatsApp no hay pantalla a la que llevar).

const navegarA: Herramienta = {
  nombre: "navegar_a",
  descripcion: "Lleva al usuario a una de sus pantallas (solo si lo pide). Si la que pide no está en la lista, no tiene acceso.",
  roles: ["admin", "secretario", "profesor", "padre"],
  canales: ["web"],
  conAlumno: false,
  // Las claves son las del rol que pregunta: otro rol nunca las ve.
  parametros: (ctx) => ({ destino: { type: "string", enum: destinosDelRol(ctx.rol), description: descripcionDeDestinos(ctx.rol) } }),
  validar: (args, ctx) => (typeof args.destino === "string" && rutaDeDestino(ctx.rol, args.destino) ? null : "Ese destino no existe."),
  async ejecutar(ctx, args) {
    const path = rutaDeDestino(ctx.rol, String(args.destino));
    if (!path) throw new Error("destino inexistente");
    return { datos: { listo: true }, acciones: [{ type: "navigate", path }] };
  },
};

// Solo con un alumno que `buscar_alumno` devolvió en esta conversación (por eso conAlumno: sin claves no se ofrece).
const abrirLegajo: Herramienta = {
  nombre: "abrir_legajo",
  descripcion: "Abre el legajo de un alumno ya buscado.",
  roles: ["admin", "secretario"],
  canales: ["web"],
  conAlumno: true,
  async ejecutar(_ctx, args) {
    return { datos: { listo: true }, acciones: [{ type: "navigate", path: rutaDeLegajo(args.alumno!.id) }] };
  },
};

export const HERRAMIENTAS_DE_NAVEGACION: Herramienta[] = [navegarA, abrirLegajo];
