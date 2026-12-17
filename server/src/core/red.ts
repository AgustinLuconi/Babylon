import { setDefaultAutoSelectFamily, setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

// Node prueba las direcciones IPv6 e IPv4 de un servidor a la vez ("selección automática de familia") y da solo 250 ms a cada intento:
// con una conexión lenta (Telegram tarda ~0,6 a 2 s en conectar desde la red de desarrollo) todos los intentos se cortan y `fetch`
// falla con ETIMEDOUT aunque la red ande. Se le da más margen a cada intento (10 s).
export const MS_POR_INTENTO_DE_CONEXION = 10_000;

export interface AjustesDeRed {
  msPorIntento: number;
  autoseleccion: boolean;
}

// `RED_SIN_AUTOSELECCION_DE_FAMILIA=si` apaga la selección automática (Node usa la primera dirección que devuelve el DNS). Es solo
// para desarrollo: se probó en una red donde anda bien, pero no se sabe cómo se comporta el IPv6 del servidor de producción, así que
// con NODE_ENV=production se rechaza (el servidor no arranca) en vez de ignorarse en silencio.
export function ajustesDeRed(entorno: Record<string, string | undefined>): AjustesDeRed {
  const valor = (entorno.RED_SIN_AUTOSELECCION_DE_FAMILIA ?? "").trim().toLowerCase();
  if (valor !== "" && valor !== "si" && valor !== "no") throw new Error('RED_SIN_AUTOSELECCION_DE_FAMILIA: usar "si" o "no".');
  if (valor === "si" && entorno.NODE_ENV === "production") throw new Error("RED_SIN_AUTOSELECCION_DE_FAMILIA=si es solo para desarrollo: no se puede usar con NODE_ENV=production.");
  return { msPorIntento: MS_POR_INTENTO_DE_CONEXION, autoseleccion: valor !== "si" };
}

export function configurarRed(entorno: Record<string, string | undefined> = process.env): AjustesDeRed {
  const a = ajustesDeRed(entorno);
  setDefaultAutoSelectFamilyAttemptTimeout(a.msPorIntento);
  if (!a.autoseleccion) setDefaultAutoSelectFamily(false);
  return a;
}
