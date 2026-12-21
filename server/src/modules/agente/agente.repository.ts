import type { Repository } from "../../core/ports";
import type { AlumnoConClave } from "./agente.contexto";
import type { ConversacionAgente, MensajeAgente, UsoHerramientaAgente } from "./agente.entity";

export interface AgenteRepository extends Repository<ConversacionAgente> {
  guardarClaves(conversacionId: string, claves: AlumnoConClave[], tx?: unknown): Promise<void>;
  // Guarda el mensaje y mueve `ultimoMensajeEn` de la conversación.
  agregarMensaje(mensaje: MensajeAgente, tx?: unknown): Promise<MensajeAgente>;
  // Los últimos `cantidad` mensajes, del más viejo al más nuevo.
  ultimosMensajes(conversacionId: string, cantidad: number, tx?: unknown): Promise<MensajeAgente[]>;
  // La conversación más reciente de esa cuenta en ese rol y canal (la que se retoma al volver a entrar).
  ultimaDe(usuarioId: string, rol: ConversacionAgente["rol"], canal: ConversacionAgente["canal"], tx?: unknown): Promise<ConversacionAgente | null>;
  registrarUso(uso: UsoHerramientaAgente, tx?: unknown): Promise<void>;
  // Retención (tarea diaria): conversaciones sin mensajes desde `antesDe` (con sus mensajes) y auditoría anterior a la fecha.
  borrarConversacionesAntiguas(antesDe: Date, tx?: unknown): Promise<number>;
  borrarUsosAntiguos(antesDe: Date, tx?: unknown): Promise<number>;
}
