import type { Cambios, Repository } from "../../core/ports";
import type { EnvioWhatsapp, EstadoEnvio, ReglaDeFamilia } from "./whatsapp.entity";

export type EnvioConNombres = EnvioWhatsapp & { alumnoNombre: string | null; responsableNombre: string | null };

// Una alerta abierta con lo que hace falta saber de sus envíos para decidir si toca un recordatorio.
export interface CandidatoARecordar {
  alertaId: string;
  regla: ReglaDeFamilia;
  alumnoId: string;
  cursoId: string | null;
  nivel: number;
  abiertaEn: Date;
  ultimo: { estado: EstadoEnvio; creadoEn: Date; enviadoEn: Date | null } | null;
  inicialEnviado: boolean;
  recordatoriosHechos: number;
  // El número del próximo envío de la alerta: uno más que el mayor usado (los omitidos también ocupan su número).
  siguienteNumero: number;
  hayPendiente: boolean;
}

export interface EnvioWhatsappRepository extends Repository<EnvioWhatsapp> {
  // Crea el envío si no existe ya uno para (alerta, número); no falla ni aborta la transacción si existe. true si lo creó.
  crearSiNoExiste(envio: EnvioWhatsapp, tx?: unknown): Promise<boolean>;
  // Cuándo se creó el último envío (inicial o recordatorio) de ese caso que salió o va a salir (pendiente, enviado, entregado
  // o leído): cubre las alertas que se reabren al apagar y prender la regla.
  ultimoEnvioDelCaso(regla: ReglaDeFamilia, alumnoId: string, cursoId: string | null, tx?: unknown): Promise<Date | null>;
  // Toma hasta `limite` envíos pendientes cuyo momento llegó (FOR UPDATE SKIP LOCKED) y los arrienda 5 minutos: corre
  // `proximoIntentoEn` adelante y suma un intento, así otro enviador no los toma, y si este muere vuelven a estar disponibles.
  reclamarPendientes(ahora: Date, limite: number, tx?: unknown): Promise<EnvioWhatsapp[]>;
  actualizarParcial(id: string, cambios: Cambios<EnvioWhatsapp>, tx?: unknown): Promise<EnvioWhatsapp>;
  buscarPorMensajeIdMeta(mensajeId: string, tx?: unknown): Promise<EnvioWhatsapp | null>;
  // Los recordatorios (número > 0) pendientes de esa regla pasan a omitido con ese motivo. Devuelve cuántos.
  cancelarRecordatoriosPendientes(regla: ReglaDeFamilia, detalle: string, tx?: unknown): Promise<number>;
  // Todos los envíos pendientes de esa regla (avisos iniciales y recordatorios) pasan a omitido con ese motivo. Devuelve cuántos.
  cancelarPendientesDeRegla(regla: ReglaDeFamilia, detalle: string, tx?: unknown): Promise<number>;
  candidatosARecordar(reglas: ReglaDeFamilia[], tx?: unknown): Promise<CandidatoARecordar[]>;
  listarRecientes(pagina: number, porPagina: number, tx?: unknown): Promise<{ filas: EnvioConNombres[]; total: number }>;
}
