import type { CanalDeAccion, PropuestaDeAccion, QuienActua, VencidaConMensaje } from "./accion.entity";

// Todos los métodos aceptan el `tx` de la transacción en curso.
export interface AccionRepository {
  // Toma la fila de la cuenta (el mismo bloqueo que su conexión) para que dos propuestas simultáneas no queden las dos pendientes.
  bloquearCuenta(usuarioId: string, tx: unknown): Promise<void>;
  // Cancela las pendientes de la cuenta (una propuesta nueva reemplaza a la anterior). Devuelve cuántas.
  cancelarPendientesDe(usuarioId: string, ahora: Date, tx?: unknown): Promise<number>;
  crear(propuesta: PropuestaDeAccion, tx?: unknown): Promise<PropuestaDeAccion>;
  buscar(id: string, tx?: unknown): Promise<PropuestaDeAccion | null>;
  // La pendiente (todavía vigente) de la cuenta en ese rol y canal; null si no hay.
  pendienteDe(quien: QuienActua, ahora: Date, tx?: unknown): Promise<PropuestaDeAccion | null>;
  // Pasa de «pendiente» a «ejecutando» en una sola sentencia que exige que no haya vencido y que sea de esa cuenta, rol y canal:
  // dos toques simultáneos la toman una sola vez. Devuelve la propuesta tomada, o null si no se pudo.
  tomarParaEjecutar(id: string, quien: QuienActua, ahora: Date, tx?: unknown): Promise<PropuestaDeAccion | null>;
  marcarResultado(id: string, estado: "confirmada" | "fallida", detalle: string | null, ahora: Date, tx?: unknown): Promise<void>;
  // Cancela una pendiente de esa cuenta, rol y canal; devuelve si lo hizo.
  cancelar(id: string, quien: QuienActua, ahora: Date, tx?: unknown): Promise<boolean>;
  // Confirmadas desde `desde` (de una cuenta; opcionalmente de un canal o de un tipo).
  contarConfirmadas(filtro: { usuarioId: string; canal?: CanalDeAccion; tipo?: string; desde: Date }, tx?: unknown): Promise<number>;
  // Las pendientes que ya vencieron pasan a «vencida». Devuelve las que tenían su mensaje en Telegram.
  vencerPendientes(ahora: Date, tx?: unknown): Promise<VencidaConMensaje[]>;
  // Las «ejecutando» desde antes de `limite` pasan a «fallida». Devuelve cuántas.
  darPorColgadas(limite: Date, ahora: Date, tx?: unknown): Promise<number>;
  anotarMensajeDeTelegram(id: string, mensajeId: number, tx?: unknown): Promise<void>;
  borrarAntiguas(antesDe: Date, tx?: unknown): Promise<number>;
}
