// La paleta cerrada de colores de un nivel (igual que `COLORES_DE_NIVEL` del server). Sin rojo ni verde: ya significan
// "vencido" y "pagado". Los valores de cada color (claro y oscuro) están en index.css (`--nivel-<clave>`).
export const COLORES_DE_NIVEL = [
  { clave: "celeste", etiqueta: "Celeste" },
  { clave: "violeta", etiqueta: "Violeta" },
  { clave: "naranja", etiqueta: "Naranja" },
  { clave: "ambar", etiqueta: "Ámbar" },
  { clave: "rosa", etiqueta: "Rosa" },
  { clave: "turquesa", etiqueta: "Turquesa" },
  { clave: "indigo", etiqueta: "Índigo" },
  { clave: "pizarra", etiqueta: "Pizarra" },
] as const;

export type ColorDeNivel = (typeof COLORES_DE_NIVEL)[number]["clave"];

// Un nivel de la lista que gestiona el administrador. `cursos` (la cantidad) solo lo recibe el administrador.
export interface Nivel {
  id: string;
  nombre: string;
  color: ColorDeNivel;
  orden: number;
  activo: boolean;
  cursos?: number;
}

// Lo que lleva embebido cada curso: alcanza para dibujar su etiqueta (nombre y color) sin pedir la lista de niveles.
export type NivelDeCurso = Pick<Nivel, "id" | "nombre" | "color">;

export interface CrearNivelInput {
  nombre: string;
  color: ColorDeNivel;
}

export interface ActualizarNivelInput {
  nombre?: string;
  color?: ColorDeNivel;
  activo?: boolean;
}
