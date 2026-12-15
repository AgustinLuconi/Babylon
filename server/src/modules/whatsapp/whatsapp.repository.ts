import type { Cambios, Repository } from "../../core/ports";
import type { EnvioWhatsapp, EstadoEnvio, EventoDeCuentaWhatsapp, MensajeWhatsapp, ReglaDeFamilia } from "./whatsapp.entity";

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

// Un evento del webhook todavía sin procesar.
export interface GastoDeWhatsapp {
  mensajes: number;
  avisos: number;
  costos: { moneda: string; total: number }[];
  sinPrecio: number;
}

export interface EventoPendiente {
  id: string;
  tipo: string;
  cuerpo: unknown;
  intentos: number;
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
  // Arrienda (como `reclamarPendientes`) los avisos de hermanos que salen en el mismo mensaje que `lider`: pendientes y con su
  // momento llegado, del mismo responsable, regla y tipo (aviso inicial o recordatorio).
  reclamarCompaneros(lider: EnvioWhatsapp, ahora: Date, limite: number, tx?: unknown): Promise<EnvioWhatsapp[]>;
  // Lo que el webhook informa del mensaje (`liderId` es el envío que lleva el id de YCloud) vale también para los que salieron con él.
  reflejarEnAgrupados(liderId: string, cambios: { estado: EstadoEnvio; detalle: string | null }, tx?: unknown): Promise<number>;
  // El mensaje no salió por falta de saldo: los que iban con él vuelven a la cola (sin gastar el intento) y dejan de estar agrupados.
  devolverAgrupadosALaCola(liderId: string, proximoIntentoEn: Date, detalle: string, tx?: unknown): Promise<number>;
  // Mensajes que salieron entre `desde` y `hasta` (uno por mensaje, no por aviso), cuántos avisos llevaban, lo que costaron según
  // YCloud (por moneda) y cuántos todavía no tienen precio. Lo que solo se registró sin conexión no cuenta.
  gastoEntre(desde: Date, hasta: Date, tx?: unknown): Promise<GastoDeWhatsapp>;
  actualizarParcial(id: string, cambios: Cambios<EnvioWhatsapp>, tx?: unknown): Promise<EnvioWhatsapp>;
  buscarPorMensajeIdProveedor(mensajeId: string, tx?: unknown): Promise<EnvioWhatsapp | null>;
  // Los recordatorios (número > 0) pendientes de esa regla pasan a omitido con ese motivo. Devuelve cuántos.
  cancelarRecordatoriosPendientes(regla: ReglaDeFamilia, detalle: string, tx?: unknown): Promise<number>;
  // Todos los envíos pendientes de esa regla (avisos iniciales y recordatorios) pasan a omitido con ese motivo. Devuelve cuántos.
  cancelarPendientesDeRegla(regla: ReglaDeFamilia, detalle: string, tx?: unknown): Promise<number>;
  candidatosARecordar(reglas: ReglaDeFamilia[], tx?: unknown): Promise<CandidatoARecordar[]>;
  listarRecientes(pagina: number, porPagina: number, tx?: unknown): Promise<{ filas: EnvioConNombres[]; total: number }>;

  // ── Bandeja del webhook (entidad secundaria `EventoWhatsapp`) ──
  // Guarda el evento si no estaba (por su id). true si es nuevo; uno repetido no es un error.
  guardarEvento(evento: { id: string; tipo: string; cuerpo: unknown }, tx?: unknown): Promise<boolean>;
  // Los más viejos sin procesar que todavía no agotaron sus intentos.
  // Con `soloNuevos`, solo los que todavía no fallaron nunca.
  eventosPendientes(limite: number, maxIntentos: number, soloNuevos: boolean, tx?: unknown): Promise<EventoPendiente[]>;
  marcarEventoProcesado(id: string, ahora: Date, tx?: unknown): Promise<void>;
  // Suma un intento y guarda el error; con `abandonar` queda como procesado (no se vuelve a intentar) pero conserva el error.
  marcarEventoConError(id: string, error: string, abandonar: boolean, ahora: Date, tx?: unknown): Promise<void>;
  borrarEventosProcesadosAntesDe(limite: Date, tx?: unknown): Promise<number>;

  // ── Estado de la cuenta (entidad secundaria `EventoDeCuentaWhatsapp`) ──
  // Guarda el aviso si no estaba (por su id). true si es nuevo.
  registrarEventoDeCuenta(evento: EventoDeCuentaWhatsapp, tx?: unknown): Promise<boolean>;
  // Los más nuevos primero.
  ultimosEventosDeCuenta(limite: number, tx?: unknown): Promise<EventoDeCuentaWhatsapp[]>;

  // ── Mensajes fuera del buzón (entidad secundaria `MensajeWhatsapp`) ──
  // Guarda el mensaje si no estaba (por su id). true si es nuevo.
  registrarMensaje(mensaje: MensajeWhatsapp, tx?: unknown): Promise<boolean>;
  // Cambia el estado de un mensaje saliente de texto libre. false si no existe.
  actualizarEstadoDeMensaje(id: string, estado: string, tx?: unknown): Promise<boolean>;
  // Cuándo escribió por última vez la familia de ese teléfono (solo los entrantes: un eco no abre la ventana).
  ultimoEntrante(telefono: string, tx?: unknown): Promise<Date | null>;
  // ¿Es el celular de la ficha de algún responsable? (`549…`, sin el `+`). Es la puerta de todo lo que llega por WhatsApp: el
  // número del instituto también es de uso personal, y una conversación con alguien que no es del instituto no se guarda.
  esTelefonoDeResponsable(telefono: string, tx?: unknown): Promise<boolean>;
}
