import type { Cambios, Rol } from "../../core/ports";
import type { CodigoTelegram, CuentaDelChat, VinculoTelegram } from "./telegram.entity";

// Puerto del módulo. Todos los métodos aceptan la transacción en curso (`tx`), como el resto de los repositorios.
export interface TelegramRepository {
  vinculoDeCuenta(usuarioId: string, tx?: unknown): Promise<VinculoTelegram | null>;
  vinculoDeChat(chatId: string, tx?: unknown): Promise<VinculoTelegram | null>;
  // Guarda la conexión de la cuenta con el chat. Antes borra lo que hubiera de esa cuenta o de ese chat (una cuenta, un chat).
  // Devuelve los vínculos reemplazados, para avisarles.
  conectar(vinculo: VinculoTelegram, tx?: unknown): Promise<VinculoTelegram[]>;
  actualizarVinculo(usuarioId: string, cambios: Cambios<Pick<VinculoTelegram, "rolActivo" | "bloqueado">>, tx?: unknown): Promise<void>;
  // Devuelve el vínculo borrado (null si no había).
  desconectar(usuarioId: string, tx?: unknown): Promise<VinculoTelegram | null>;
  listarVinculos(tx?: unknown): Promise<VinculoTelegram[]>;

  crearCodigo(codigo: CodigoTelegram, tx?: unknown): Promise<void>;
  // Los códigos sin usar de la cuenta dejan de valer (se pidió uno nuevo).
  anularCodigosSinUsar(usuarioId: string, ahora: Date, tx?: unknown): Promise<void>;
  codigoPorHash(hash: string, tx?: unknown): Promise<CodigoTelegram | null>;
  codigoPorId(id: string, tx?: unknown): Promise<CodigoTelegram | null>;
  // Anota qué chat abrió el enlace, solo si todavía no lo había abierto otro.
  asignarChatAlCodigo(id: string, chatId: string, tx?: unknown): Promise<boolean>;
  // Marca el código usado solo si sigue sin usar y sin vencer (una sola vez aunque lleguen dos confirmaciones).
  usarCodigo(id: string, ahora: Date, tx?: unknown): Promise<boolean>;
  // El mensaje de confirmación con botones de un código (null cuando ya se los sacó).
  anotarMensajeDelCodigo(id: string, mensajeId: number | null, tx?: unknown): Promise<void>;
  // Códigos que vencieron o se anularon sin usarse y cuyo mensaje todavía tiene botones.
  codigosConBotonesVencidos(ahora: Date, tx?: unknown): Promise<CodigoTelegram[]>;
  // Borra los códigos usados o vencidos hace más de un día.
  limpiarCodigos(antesDe: Date, tx?: unknown): Promise<number>;

  cuenta(usuarioId: string, tx?: unknown): Promise<CuentaDelChat | null>;
  // Toma la cuenta para cambiar su conexión sin pisarse con otro pedido.
  bloquearCuenta(usuarioId: string, tx: unknown): Promise<void>;
}

export type { Rol };
