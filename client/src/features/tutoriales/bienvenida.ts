// Qué cuentas ya vieron la bienvenida, guardado en el navegador (no en el servidor: es una ayuda, no un dato del instituto).
// «No volver a mostrar» y terminarla la dan por vista para siempre; «Saltar» solo la pospone hasta la próxima sesión.
interface Cuenta {
  usuarioId: string;
  rol: string;
}

const clave = (c: Cuenta) => `babylon-tutoriales:${c.usuarioId}:${c.rol}`;

const leer = (almacen: () => Storage, c: Cuenta): boolean => {
  try {
    return almacen().getItem(clave(c)) === "visto";
  } catch {
    // Almacenamiento bloqueado (navegación privada, políticas): la bienvenida no se repite en esta pestaña igual.
    return false;
  }
};

const escribir = (almacen: () => Storage, c: Cuenta) => {
  try {
    almacen().setItem(clave(c), "visto");
  } catch {
    // Sin almacenamiento no se puede recordar: la bienvenida volverá a salir, sin romper nada.
  }
};

export const bienvenidaVista = (c: Cuenta) => leer(() => localStorage, c) || leer(() => sessionStorage, c);
export const marcarBienvenidaVista = (c: Cuenta) => escribir(() => localStorage, c);
export const marcarBienvenidaSaltada = (c: Cuenta) => escribir(() => sessionStorage, c);
