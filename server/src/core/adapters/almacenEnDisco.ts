import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { AlmacenDeArchivos } from "../archivos";

/** Ruta absoluta de una clave dentro de la carpeta base; lanza si la clave se escapa de ella. */
export function rutaDentroDe(base: string, clave: string): string {
  if (!clave || path.isAbsolute(clave)) throw new Error("Clave de archivo inválida");
  const raiz = path.resolve(base);
  const ruta = path.resolve(raiz, clave);
  if (!ruta.startsWith(raiz + path.sep)) throw new Error("Clave de archivo inválida");
  return ruta;
}

export class AlmacenEnDisco implements AlmacenDeArchivos {
  private readonly base: string;

  constructor(base: string) {
    this.base = path.resolve(base);
  }

  /** Crea la carpeta base y comprueba que se pueda escribir; si no, avisa en el log y sigue. */
  async prepararCarpeta(): Promise<void> {
    try {
      await mkdir(this.base, { recursive: true });
      const prueba = path.join(this.base, ".prueba-escritura");
      await writeFile(prueba, "ok");
      await rm(prueba, { force: true });
    } catch (e) {
      console.error(`[archivos] No se puede escribir en la carpeta de archivos (${this.base}):`, e instanceof Error ? e.message : e);
    }
  }

  async guardar(clave: string, bytes: Uint8Array): Promise<void> {
    const ruta = rutaDentroDe(this.base, clave);
    await mkdir(path.dirname(ruta), { recursive: true });
    // Se escribe a un temporal y se renombra: nunca queda un archivo a medias con el nombre final.
    const temporal = `${ruta}.tmp-${randomUUID()}`;
    try {
      await writeFile(temporal, bytes);
      await rename(temporal, ruta);
    } catch (e) {
      await rm(temporal, { force: true });
      throw e;
    }
  }

  async leer(clave: string): Promise<Uint8Array | null> {
    try {
      return new Uint8Array(await readFile(rutaDentroDe(this.base, clave)));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  }

  async borrar(clave: string): Promise<void> {
    await rm(rutaDentroDe(this.base, clave), { force: true });
  }
}
