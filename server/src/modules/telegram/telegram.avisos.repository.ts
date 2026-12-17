import type { EnvioTelegram, EstadoDeEnvio, TipoDeAviso } from "./telegram.avisos.entity";

// Buzón de salida de los avisos y preferencias de cada cuenta. Todos los métodos aceptan el `tx` de la transacción en curso.
export interface AvisosTelegramRepository {
  // Un envío por su id (para los botones del aviso); null si no existe.
  envioPorId(id: string, tx?: unknown): Promise<EnvioTelegram | null>;
  // Guarda el envío si no existe uno con esa clave; devuelve si lo creó (nunca aborta la transacción).
  crearSiNoExiste(envio: EnvioTelegram, tx?: unknown): Promise<boolean>;
  // Cuándo se creó el último aviso (enviado o por enviar) de ese tipo para ese alumno; null si nunca hubo.
  ultimoAvisoDelCaso(tipo: TipoDeAviso, alumnoId: string, tx?: unknown): Promise<Date | null>;
  // Toma (arrienda 5 minutos) hasta `limite` avisos pendientes que ya les toca, sin que dos enviadores tomen el mismo.
  reclamarPendientes(ahora: Date, limite: number, tx?: unknown): Promise<EnvioTelegram[]>;
  // Los demás pendientes de la misma cuenta y tipo que ya les toca (para mandarlos en un solo mensaje).
  reclamarCompaneros(lider: EnvioTelegram, ahora: Date, limite: number, tx?: unknown): Promise<EnvioTelegram[]>;
  marcar(ids: string[], cambios: { estado: EstadoDeEnvio; detalle?: string | null; enviadoEn?: Date; agrupadoCon?: string | null }, tx?: unknown): Promise<void>;
  // Un intento que falló pero se puede repetir: vuelve a pendiente para más tarde.
  reprogramar(ids: string[], proximoIntentoEn: Date, detalle: string, tx?: unknown): Promise<void>;
  // Los pendientes de un tipo dejan de salir (se apagó el aviso de la regla). Devuelve cuántos.
  cancelarPendientesDelTipo(tipo: TipoDeAviso, detalle: string, tx?: unknown): Promise<number>;
  // Borra lo viejo (ya enviado, omitido o con error).
  limpiar(antesDe: Date, tx?: unknown): Promise<number>;

  // Tipos que la cuenta eligió no recibir.
  desactivadas(usuarioId: string, tx?: unknown): Promise<TipoDeAviso[]>;
  fijarPreferencia(usuarioId: string, tipo: TipoDeAviso, activa: boolean, tx?: unknown): Promise<void>;
  // Toma la fila de la cuenta (el mismo bloqueo que su conexión) para que una preferencia no se cruce con otra.
  bloquearCuenta(usuarioId: string, tx: unknown): Promise<void>;
}
