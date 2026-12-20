import { setDefaultAutoSelectFamily, setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";

// Node prueba las direcciones IPv6 e IPv4 de un servidor a la vez ("selección automática de familia") y da solo 250 ms a cada intento:
// con una conexión lenta (Telegram tarda ~0,6 a 2 s en conectar desde la red de desarrollo) todos los intentos se cortan y `fetch`
// falla con ETIMEDOUT aunque la red ande. Se le da más margen a cada intento, pero no demasiado: si la dirección IPv6 no responde (en la
// red de desarrollo falla ~4 de cada 10 veces mientras IPv4 anda siempre), Node espera este tiempo antes de probar IPv4, y el connect
// timeout de undici (10 s, no configurable en el `fetch` global) corta todo el pedido con UND_ERR_CONNECT_TIMEOUT. Con 10 s por intento
// fallaban 2 de 14 pedidos; con 3 s, 0 de 14 (medido 2026-12-19). 3 s alcanza para conectar con Telegram (0,3 a 2 s) y deja a IPv4 7 s de margen.
export const MS_POR_INTENTO_DE_CONEXION = 3_000;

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
