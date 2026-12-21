import { ServicioNoDisponibleError } from "./errors";

// Puerto del almacenamiento de archivos subidos (documentos de los alumnos).
// El adaptador concreto (disco) se elige en container.ts.
export interface AlmacenDeArchivos {
  guardar(clave: string, bytes: Uint8Array): Promise<void>;
  /** null si el archivo no existe. */
  leer(clave: string): Promise<Uint8Array | null>;
  /** No falla si el archivo no existe. */
  borrar(clave: string): Promise<void>;
}

/** Almacén por defecto de los services armados a mano (scripts): no guarda nada. */
export function sinAlmacen(): AlmacenDeArchivos {
  const noDisponible = () => new ServicioNoDisponibleError("El almacenamiento de archivos no está configurado.");
  return {
    async guardar() {
      throw noDisponible();
    },
    async leer() {
      throw noDisponible();
    },
    async borrar() {},
  };
}
