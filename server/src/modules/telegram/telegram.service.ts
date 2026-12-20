import { randomUUID } from "node:crypto";
import { ConflictError } from "../../core/errors";
import { sinAnuncios } from "../../core/eventos";
import type { Publicador, Rol, UnitOfWork } from "../../core/ports";
import type { EventosCambios } from "../cambios/cambio.eventos";
import type { ActualizacionTelegram, Boton, BotonPulsado, ClienteTelegram, MensajeTelegram } from "./telegram.api";
import type { CuentaDelChat, EstadoTelegram, VinculoTelegram } from "./telegram.entity";
import type { AsistenteDeTelegram } from "./telegram.asistente";
import type { AccionesDeTelegram, PropuestaParaTelegram } from "./telegram.acciones";
import { MAX_BYTES_DE_VOZ, type VozDeTelegram } from "./telegram.voz";
import type { BotonesDeAvisos } from "./telegram.avisos.entity";
import { preguntaDelMotivo, textoDeMotivo, textoDeYaPague } from "./telegram.avisos.reglas";
import type { EventosTelegram, MotivoDesconexion } from "./telegram.eventos";
import type { TelegramRepository } from "./telegram.repository";
import {
  bloqueoSegun,
  datosDeAccion,
  datosDeConectar,
  datosDeRol,
  enlaceDeConexion,
  estadoDelCodigo,
  ETIQUETA_DE_ROL,
  generarCodigo,
  hashDelCodigo,
  leerBoton,
  leerComando,
  rolEfectivo,
  VIGENCIA_DEL_CODIGO_MS,
} from "./telegram.vinculo";

const DIA = 86_400_000;
// Una consulta al asistente es corta; más que esto casi seguro es otra cosa pegada.
const MAX_LARGO_DE_PREGUNTA = 600;
// «Avisar el motivo»: el bot espera el motivo (escrito o hablado) este tiempo; un comando lo cancela.
const ESPERA_DEL_MOTIVO_MS = 10 * 60_000;

// Textos del bot. Ninguno lleva datos de alumnos.
export const TEXTOS = {
  sinConectar: "Hola. Para usar este bot, conectá tu cuenta desde la app de Babylon: Mi cuenta → Telegram → «Conectar Telegram».",
  enlaceNoSirve: "Este enlace ya no sirve (venció o ya se usó). Pedí uno nuevo desde la app: Mi cuenta → Telegram.",
  cuentaInactiva: "Tu cuenta de Babylon no está activa, así que este Telegram se desconectó. Si es un error, hablá con la administración.",
  cancelado: "Cancelado: no se conectó nada.",
  vencido: "Vencido: este enlace ya no sirve. Si todavía querés conectar este Telegram, pedí uno nuevo desde la app: Mi cuenta → Telegram.",
  elegirRol: "Tu cuenta tiene más de un rol. ¿Con cuál querés trabajar desde acá? (Lo podés cambiar cuando quieras con /rol)",
  unSoloRol: (rol: Rol) => `Tu cuenta tiene un solo rol: ${ETIQUETA_DE_ROL[rol]}.`,
  rolElegido: (rol: Rol) => `Listo: desde acá trabajás como ${ETIQUETA_DE_ROL[rol]}. Para cambiarlo, /rol.`,
  // Sin asistente (modelos sin configurar) el bot solo conecta y manda avisos.
  enConstruccion: "El asistente no está disponible en este momento, pero seguís recibiendo los avisos de Babylon por acá. Comandos: /rol para cambiar de rol, /desconectar para desconectar este Telegram.",
  // Lo que se agrega al «conectado» (en el mismo mensaje) cuando la cuenta tiene un solo rol.
  quePodes: "Desde acá vas a recibir los avisos de Babylon y podés escribirme tus consultas (por ejemplo «¿cuánto debe Tomás?»). Comandos: /nueva para empezar una conversación nueva, /desconectar para desconectar este Telegram.",
  quePodesSinAsistente: "Desde acá vas a recibir los avisos de Babylon. Comandos: /desconectar para desconectar este Telegram.",
  ayuda: "Escribime tu consulta (por ejemplo «¿cuánto debe Tomás?» o «¿cómo le fue en el último examen?»). Comandos: /nueva para empezar una conversación nueva, /rol para elegir con qué rol trabajar, /desconectar para desconectar este Telegram de tu cuenta.",
  soloTexto: "Solo entiendo texto o notas de voz.",
  entendi: (texto: string) => `🎤 Entendí: «${texto}»`,
  audioNoDescargado: "No pude bajar el audio ahora, probá de nuevo o escribime el mensaje.",
  muyLargo: "Tu mensaje es muy largo: escribilo más corto, por favor.",
  nueva: "Listo: empezamos una conversación nueva.",
  propuestaYaNoSirve: "Esta propuesta ya no sirve (venció, ya se usó o se canceló).",
  propuestaVencio: "Venció. Si todavía querés hacerlo, pedímelo de nuevo.",
  esperandoMotivo: "Escribime el motivo (o mandame un audio) cuando quieras: lo espero 10 minutos.",
  observacionNoDisponible: "No pude mostrar esa observación.",
  avisoNoDisponible: "No pude mostrar eso: el aviso ya no corresponde. Probá desde la app de Babylon.",
  sinAsistente: "El asistente no está disponible en este momento.",
  confirmar: (nombre: string, roles: Rol[]) => `Vas a conectar este Telegram con la cuenta de ${nombre} (${roles.map((r) => ETIQUETA_DE_ROL[r]).join(", ")}). ¿Confirmás?`,
  conectado: (nombre: string) => `Listo: este Telegram quedó conectado con la cuenta de ${nombre}.`,
  yaConectado: (nombre: string) => `Este Telegram ya está conectado a la cuenta de ${nombre}. Si confirmás, se desconecta de esa.`,
  sedesconectoDe: (nombres: string[]) => `Se desconectó de la cuenta de ${nombres.join(" y ")}.`,
  desconectado: {
    "desde-la-app": "Este Telegram se desconectó de tu cuenta de Babylon (desde la app).",
    "desde-el-bot": "Listo: este Telegram se desconectó de tu cuenta. Para volver a conectarlo, pedí un enlace nuevo desde la app.",
    administracion: "La administración desconectó este Telegram de tu cuenta de Babylon.",
    "cuenta-desactivada": "Tu cuenta de Babylon se desactivó, así que este Telegram se desconectó.",
    reemplazada: "Este Telegram se desconectó: la cuenta se conectó desde otro Telegram, o este Telegram se conectó a otra cuenta.",
  } satisfies Record<MotivoDesconexion, string>,
};

export interface EnlaceDeConexion {
  enlace: string;
  venceEn: Date;
}

export interface ConexionDelListado {
  usuarioId: string;
  nombre: string;
  desde: Date;
  bloqueado: boolean;
}

// Conectar y desconectar Telegram, y atender lo que llega al bot. La conexión se escribe en una transacción con el bloqueo de la
// cuenta (el mismo de UsuarioService: una conexión no se cruza con una desactivación) y publica `datos.cambiaron` `telegram`.
// Los mensajes al chat salen siempre fuera de la transacción.
export class TelegramService {
  constructor(
    private readonly repo: TelegramRepository,
    private readonly cliente: ClienteTelegram,
    private readonly unitOfWork: UnitOfWork,
    private readonly config: { usuarioDelBot?: string },
    private readonly anuncios: Publicador<EventosCambios & EventosTelegram> = sinAnuncios(),
    // Quien contesta las consultas escritas; sin él el bot solo conecta y manda avisos.
    private asistente: AsistenteDeTelegram | null = null,
  ) {}

  // El asistente se arma después (container.ts crea el agente más abajo): se conecta una sola vez al armar el sistema.
  // Quien resuelve los botones fijos de los avisos (los avisos se arman aparte: container.ts los conecta).
  private avisos: BotonesDeAvisos | null = null;
  conectarAvisos(avisos: BotonesDeAvisos): void {
    this.avisos = avisos;
  }

  // Quien entiende las notas de voz; sin él el bot responde que todavía no puede escuchar audios.
  private voz: VozDeTelegram | null = null;
  conectarVoz(voz: VozDeTelegram): void {
    this.voz = voz;
  }

  conectarAsistente(asistente: AsistenteDeTelegram): void {
    this.asistente = asistente;
  }

  // El motor de acciones (propuestas con Confirmar / Cancelar); sin él los botones de acción no hacen nada.
  private acciones: AccionesDeTelegram | null = null;
  conectarAcciones(acciones: AccionesDeTelegram): void {
    this.acciones = acciones;
  }

  // Chats que están por mandar el motivo de unas faltas («Avisar el motivo»): en memoria, como los límites (un solo servidor).
  private readonly esperasDeMotivo = new Map<string, { usuarioId: string; rol: Rol; alumno: string; propio: boolean; venceEn: number }>();

  // ── Desde la app ────────────────────────────────────────────────────────
  async estado(usuarioId: string): Promise<EstadoTelegram> {
    const v = await this.repo.vinculoDeCuenta(usuarioId);
    return {
      disponible: this.config.usuarioDelBot !== undefined,
      usuarioDelBot: this.config.usuarioDelBot ?? null,
      conexion: v ? { nombre: v.nombre, desde: v.creadoEn, rolActivo: v.rolActivo, bloqueado: v.bloqueado } : null,
    };
  }

  // Un enlace nuevo de un solo uso (los anteriores sin usar de la cuenta dejan de valer). Solo se guarda el hash del código.
  async pedirEnlace(usuarioId: string, ahora: Date = new Date()): Promise<EnlaceDeConexion> {
    const bot = this.config.usuarioDelBot;
    if (!bot) throw new ConflictError("Telegram todavía no está configurado en el sistema");
    const codigo = generarCodigo();
    const venceEn = new Date(ahora.getTime() + VIGENCIA_DEL_CODIGO_MS);
    await this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.anularCodigosSinUsar(usuarioId, ahora, tx);
      await this.repo.crearCodigo({ id: randomUUID(), hash: hashDelCodigo(codigo), usuarioId, creadoEn: ahora, venceEn, usadoEn: null, chatId: null, mensajeId: null }, tx);
    });
    return { enlace: enlaceDeConexion(bot, codigo), venceEn };
  }

  async desconectar(usuarioId: string, motivo: MotivoDesconexion): Promise<void> {
    await this.unitOfWork.runInTransaction((tx) => this.desconectarEn(usuarioId, motivo, tx));
  }

  // Solo el administrador: quién tiene Telegram conectado (para desconectar el de un celular perdido).
  async listarConexiones(): Promise<ConexionDelListado[]> {
    return (await this.repo.listarVinculos()).map((v) => ({ usuarioId: v.usuarioId, nombre: v.nombre, desde: v.creadoEn, bloqueado: v.bloqueado }));
  }

  // Dentro de la transacción de quien lo pide (también de la desactivación de una cuenta).
  async desconectarEn(usuarioId: string, motivo: MotivoDesconexion, tx: unknown): Promise<void> {
    await this.repo.bloquearCuenta(usuarioId, tx);
    const previo = await this.repo.desconectar(usuarioId, tx);
    if (!previo) return;
    await this.anuncios.publicar("datos.cambiaron", { dato: "telegram", accion: "baja", ids: { usuarioIds: [usuarioId] } }, tx);
    if (!previo.bloqueado) await this.anuncios.publicar("telegram.desconectado", { chatId: previo.chatId, motivo }, tx);
  }

  // Después de confirmar la desconexión: se le avisa al chat. Si falla no pasa nada (es solo un aviso).
  async avisarDesconexion(chatId: string, motivo: MotivoDesconexion): Promise<void> {
    const r = await this.cliente.enviarMensaje({ chatId, texto: TEXTOS.desconectado[motivo] });
    // No se reintenta (es solo un aviso), pero que no falle en silencio: el motivo nunca lleva el token ni el chat.
    if (!r.ok) console.warn(`[telegram] no se pudo avisar la desconexión (${motivo}): ${r.motivo}`);
  }

  limpiarCodigos(ahora: Date = new Date()): Promise<number> {
    return this.repo.limpiarCodigos(new Date(ahora.getTime() - DIA));
  }

  // ── Lo que llega al bot ─────────────────────────────────────────────────
  // Solo chats privados; lo que llega de un grupo, de otro bot o sin remitente se ignora sin guardar nada.
  async procesarActualizacion(a: ActualizacionTelegram, ahora: Date = new Date()): Promise<void> {
    if (a.message) return this.alRecibirMensaje(a.message, ahora);
    if (a.callback_query) return this.alPulsarBoton(a.callback_query, ahora);
    if (a.my_chat_member && a.my_chat_member.chat.type === "private") {
      const bloqueado = bloqueoSegun(a.my_chat_member.new_chat_member.status);
      if (bloqueado === null) return;
      const v = await this.repo.vinculoDeChat(String(a.my_chat_member.chat.id));
      if (!v || v.bloqueado === bloqueado) return;
      await this.unitOfWork.runInTransaction(async (tx) => {
        await this.repo.actualizarVinculo(v.usuarioId, { bloqueado }, tx);
        await this.anuncios.publicar("datos.cambiaron", { dato: "telegram", accion: "edicion", ids: { usuarioIds: [v.usuarioId] } }, tx);
      });
    }
  }

  private responder(chatId: string, texto: string, botones?: Boton[][]): Promise<unknown> {
    return this.cliente.enviarMensaje({ chatId, texto, botones });
  }

  // La cuenta del chat, comprobada en cada mensaje: si se desactivó, se desconecta (por si la suscripción no llegó a hacerlo).
  private async cuentaVigente(v: VinculoTelegram): Promise<CuentaDelChat | null> {
    const cuenta = await this.repo.cuenta(v.usuarioId);
    if (cuenta && cuenta.activa) return cuenta;
    await this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.bloquearCuenta(v.usuarioId, tx);
      await this.repo.desconectar(v.usuarioId, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "telegram", accion: "baja", ids: { usuarioIds: [v.usuarioId] } }, tx);
    });
    await this.responder(v.chatId, TEXTOS.cuentaInactiva);
    return null;
  }

  private botonesDeRol(roles: Rol[]): Boton[][] {
    return roles.map((rol) => [{ texto: ETIQUETA_DE_ROL[rol], datos: datosDeRol(rol) }]);
  }

  private async alRecibirMensaje(m: MensajeTelegram, ahora: Date): Promise<void> {
    if (m.chat.type !== "private" || !m.from || m.from.is_bot) return;
    const chatId = String(m.chat.id);
    const comando = leerComando(m.text);
    // Un comando (/nueva, /rol…) cancela la espera del motivo.
    if (comando) this.esperasDeMotivo.delete(chatId);
    if (comando?.comando === "start" && comando.argumento !== "") return this.abrirEnlace(chatId, comando.argumento, ahora);

    const v = await this.repo.vinculoDeChat(chatId);
    if (!v) {
      await this.responder(chatId, TEXTOS.sinConectar);
      return;
    }
    const cuenta = await this.cuentaVigente(v);
    if (!cuenta) return;

    if (comando?.comando === "desconectar") {
      // La confirmación al chat sale con el anuncio (TEXTOS.desconectado["desde-el-bot"]), después de confirmar.
      await this.unitOfWork.runInTransaction((tx) => this.desconectarEn(v.usuarioId, "desde-el-bot", tx));
      return;
    }
    if (comando?.comando === "rol") {
      if (cuenta.roles.length === 1) await this.responder(chatId, TEXTOS.unSoloRol(cuenta.roles[0]));
      else await this.responder(chatId, TEXTOS.elegirRol, this.botonesDeRol(cuenta.roles));
      return;
    }
    if (comando?.comando === "ayuda" || comando?.comando === "help") {
      await this.responder(chatId, TEXTOS.ayuda);
      return;
    }
    const rol = rolEfectivo(v.rolActivo, cuenta.roles);
    if (rol === null) {
      await this.responder(chatId, TEXTOS.elegirRol, this.botonesDeRol(cuenta.roles));
      return;
    }
    // «Avisar el motivo»: lo que llega (texto o voz) NO va al asistente: es el motivo de las faltas y se propone como mensaje al instituto.
    const espera = this.esperasDeMotivo.get(chatId);
    if (espera && !comando) {
      if (espera.venceEn <= ahora.getTime() || espera.usuarioId !== v.usuarioId || espera.rol !== rol) this.esperasDeMotivo.delete(chatId);
      else return this.recibirMotivo(chatId, v.usuarioId, rol, espera, m, ahora);
    }
    if (!this.asistente) {
      await this.responder(chatId, TEXTOS.enConstruccion);
      return;
    }
    if (comando?.comando === "nueva") {
      await this.asistente.nuevaConversacion(v.usuarioId, rol);
      await this.responder(chatId, TEXTOS.nueva);
      return;
    }
    // Un comando que no conocemos, un audio, una foto: se explica qué sí se puede.
    if (comando) {
      await this.responder(chatId, TEXTOS.ayuda);
      return;
    }
    const texto = await this.leerTexto(m, chatId, v.usuarioId, ahora);
    if (texto === null) return;
    try {
      const r = await this.asistente.conversar(v.usuarioId, rol, texto, ahora);
      await this.responder(chatId, r.texto, r.botones.length > 0 ? r.botones : undefined);
      // Lo que el asistente propone hacer sale aparte, con sus botones: nada se hace hasta que la persona confirma.
      for (const p of r.propuestas ?? []) await this.mostrarPropuesta(chatId, p);
    } catch (error) {
      // Nunca el contenido de la pregunta ni de la respuesta: solo qué falló.
      console.error("[telegram] el asistente falló:", error instanceof Error ? error.name : "error");
      await this.responder(chatId, TEXTOS.sinAsistente);
    }
  }

  // El texto del mensaje: escrito, o una nota de voz ya transcripta (se muestra «🎤 Entendí: …»). null si ya se le explicó a la persona
  // por qué no se puede usar (vacío, sin texto, muy largo o el audio no se pudo entender).
  private async leerTexto(m: MensajeTelegram, chatId: string, usuarioId: string, ahora: Date): Promise<string | null> {
    let texto = m.text?.trim();
    if (!texto && m.voice) {
      const entendido = await this.entenderNotaDeVoz(chatId, usuarioId, m.voice, ahora);
      if (entendido === null) return null;
      texto = entendido;
      await this.responder(chatId, TEXTOS.entendi(texto));
    }
    if (!texto) {
      // Audios de archivo, videomensajes, fotos, stickers…
      await this.responder(chatId, TEXTOS.soloTexto);
      return null;
    }
    if (texto.length > MAX_LARGO_DE_PREGUNTA) {
      await this.responder(chatId, TEXTOS.muyLargo);
      return null;
    }
    return texto;
  }

  // El motivo de las faltas llegó: se arma «Motivo de las faltas de {alumno}: {texto tal cual}» y se propone. No justifica la falta.
  private async recibirMotivo(chatId: string, usuarioId: string, rol: Rol, espera: { alumno: string; propio: boolean }, m: MensajeTelegram, ahora: Date): Promise<void> {
    const motivo = await this.leerTexto(m, chatId, usuarioId, ahora);
    // Si no se pudo leer (muy largo, sin texto), se sigue esperando: la persona puede mandarlo de nuevo.
    if (motivo === null) return;
    this.esperasDeMotivo.delete(chatId);
    await this.proponerMensaje(chatId, usuarioId, rol, textoDeMotivo(espera, motivo));
  }

  // Propone un mensaje al instituto y lo muestra con los botones; un tope o un error se le explica a la persona.
  private async proponerMensaje(chatId: string, usuarioId: string, rol: Rol, texto: string): Promise<void> {
    if (!this.acciones) return void (await this.responder(chatId, TEXTOS.avisoNoDisponible));
    try {
      const r = await this.acciones.proponerMensaje(usuarioId, rol, texto);
      if (r.ok) await this.mostrarPropuesta(chatId, r.propuesta);
      else await this.responder(chatId, r.texto);
    } catch (error) {
      console.error("[telegram] no se pudo preparar la propuesta:", error instanceof Error ? error.name : "error");
      await this.responder(chatId, TEXTOS.avisoNoDisponible);
    }
  }

  // El resumen armado por el servidor con «Confirmar» / «Cancelar»; se anota el mensaje para sacarle los botones si vence.
  private async mostrarPropuesta(chatId: string, p: PropuestaParaTelegram): Promise<void> {
    const enviado = await this.cliente.enviarMensaje({
      chatId,
      texto: p.resumen,
      botones: [
        [
          { texto: "Confirmar", datos: datosDeAccion(p.id, true) },
          { texto: "Cancelar", datos: datosDeAccion(p.id, false) },
        ],
      ],
    });
    if (enviado.ok && enviado.valor.mensajeId !== null) await this.acciones?.anotarMensaje(p.id, enviado.valor.mensajeId);
  }

  // Las propuestas vencidas con botones en Telegram (cada minuto, desde server.ts): se reemplazan por «Venció…».
  async cerrarPropuestasVencidas(vencidas: { usuarioId: string; mensajeTelegramId: number; resumen: string }[]): Promise<void> {
    for (const x of vencidas) {
      const v = await this.repo.vinculoDeCuenta(x.usuarioId);
      if (v && !v.bloqueado) await this.cliente.editarMensaje(v.chatId, x.mensajeTelegramId, `${x.resumen}\n\n${TEXTOS.propuestaVencio}`);
    }
  }

  // Nota de voz → texto. Los topes se miran con lo que declara Telegram antes de bajar nada y con los bytes reales después. El audio
  // vive en memoria solo durante esta llamada. Devuelve null si ya se le explicó a la persona qué pasó.
  private async entenderNotaDeVoz(chatId: string, usuarioId: string, voice: NonNullable<MensajeTelegram["voice"]>, ahora: Date): Promise<string | null> {
    if (!this.voz) {
      await this.responder(chatId, "Todavía no puedo escuchar audios. Escribime el mensaje, por favor.");
      return null;
    }
    const permiso = this.voz.admitir(usuarioId, voice.duration, ahora);
    if (!permiso.ok) {
      await this.responder(chatId, permiso.mensaje);
      return null;
    }
    if ((voice.file_size ?? 0) > MAX_BYTES_DE_VOZ) {
      await this.responder(chatId, "Ese audio es muy pesado. Mandame uno más corto o escribime el mensaje.");
      return null;
    }
    const archivo = await this.cliente.descargarArchivo(voice.file_id, MAX_BYTES_DE_VOZ);
    if (!archivo.ok) {
      console.warn(`[voz] no se pudo bajar el audio: ${archivo.motivo}`);
      await this.responder(chatId, TEXTOS.audioNoDescargado);
      return null;
    }
    const r = await this.voz.transcribir(usuarioId, archivo.valor, voice.duration, ahora);
    if (!r.ok) {
      await this.responder(chatId, r.mensaje);
      return null;
    }
    return r.texto.length > MAX_LARGO_DE_PREGUNTA ? (await this.responder(chatId, TEXTOS.muyLargo), null) : r.texto;
  }

  // "/start <código>": el chat que abre el enlace queda anotado en el código (solo él puede confirmar) y se pide confirmación,
  // mostrando de quién es la cuenta. Todavía no se conecta nada.
  private async abrirEnlace(chatId: string, codigo: string, ahora: Date): Promise<void> {
    const c = await this.repo.codigoPorHash(hashDelCodigo(codigo));
    if (!c || estadoDelCodigo(c, ahora) !== "valido" || !(await this.repo.asignarChatAlCodigo(c.id, chatId))) {
      await this.responder(chatId, TEXTOS.enlaceNoSirve);
      return;
    }
    const cuenta = await this.repo.cuenta(c.usuarioId);
    if (!cuenta || !cuenta.activa) {
      await this.responder(chatId, TEXTOS.enlaceNoSirve);
      return;
    }
    // Si este Telegram ya está conectado a otra cuenta, se avisa antes de confirmar: conectar la desconecta de esa.
    const actual = await this.repo.vinculoDeChat(chatId);
    const anterior = actual && actual.usuarioId !== c.usuarioId ? await this.repo.cuenta(actual.usuarioId) : null;
    const aviso = anterior ? `\n\n${TEXTOS.yaConectado(anterior.nombre)}` : "";
    const enviado = await this.cliente.enviarMensaje({
      chatId,
      texto: TEXTOS.confirmar(cuenta.nombre, cuenta.roles) + aviso,
      botones: [
        [
          { texto: "Conectar", datos: datosDeConectar(c.id, true) },
          { texto: "Cancelar", datos: datosDeConectar(c.id, false) },
        ],
      ],
    });
    // Se anota el mensaje para sacarle los botones si el enlace vence o se anula sin usarse.
    if (enviado.ok && enviado.valor.mensajeId !== null) await this.repo.anotarMensajeDelCodigo(c.id, enviado.valor.mensajeId);
  }

  // Los botones de una confirmación vencida o anulada se reemplazan por «Vencido» (cada minuto; ver telegram.scheduler.ts).
  async cerrarBotonesVencidos(ahora: Date = new Date()): Promise<number> {
    const codigos = await this.repo.codigosConBotonesVencidos(ahora);
    for (const c of codigos) {
      if (c.chatId && c.mensajeId !== null) await this.cliente.editarMensaje(c.chatId, c.mensajeId, TEXTOS.vencido);
      await this.repo.anotarMensajeDelCodigo(c.id, null);
    }
    return codigos.length;
  }

  private async alPulsarBoton(b: BotonPulsado, ahora: Date): Promise<void> {
    // Siempre se responde el botón (la doc: el cliente muestra un indicador hasta que se responde).
    const chat = b.message?.chat;
    const mensajeId = b.message?.message_id;
    const boton = leerBoton(b.data);
    if (!chat || chat.type !== "private" || mensajeId === undefined || !boton) {
      await this.cliente.responderBoton(b.id);
      return;
    }
    const chatId = String(chat.id);
    const terminar = async (texto: string, botones?: Boton[][]) => {
      await this.cliente.responderBoton(b.id);
      await this.cliente.editarMensaje(chatId, mensajeId, texto, botones);
    };

    if (boton.tipo === "conectar") {
      const c = await this.repo.codigoPorId(boton.codigoId);
      // El botón solo vale en el chat que abrió el enlace; se lo use o no, el mensaje queda sin botones (terminar lo edita).
      if (c?.mensajeId != null && c.chatId === chatId) await this.repo.anotarMensajeDelCodigo(c.id, null);
      if (!c || c.chatId !== chatId || estadoDelCodigo(c, ahora) !== "valido") return terminar(TEXTOS.enlaceNoSirve);
      if (!boton.acepta) {
        await this.repo.usarCodigo(c.id, ahora);
        return terminar(TEXTOS.cancelado);
      }
      const nombre = (b.from.first_name ?? "").trim().slice(0, 60) || "Telegram";
      const resultado = await this.unitOfWork.runInTransaction(async (tx) => {
        await this.repo.bloquearCuenta(c.usuarioId, tx);
        const cuenta = await this.repo.cuenta(c.usuarioId, tx);
        if (!cuenta || !cuenta.activa || !(await this.repo.usarCodigo(c.id, ahora, tx))) return null;
        const cuentasDejadas: string[] = [];
        const reemplazados = await this.repo.conectar({ usuarioId: c.usuarioId, chatId, nombre, rolActivo: null, bloqueado: false, creadoEn: ahora }, tx);
        for (const r of reemplazados) {
          // Otro chat de esta cuenta, u otra cuenta de este chat: se les avisa a los que quedaron afuera.
          if (r.usuarioId !== c.usuarioId) {
            await this.anuncios.publicar("datos.cambiaron", { dato: "telegram", accion: "baja", ids: { usuarioIds: [r.usuarioId] } }, tx);
            const dejada = await this.repo.cuenta(r.usuarioId, tx);
            if (dejada) cuentasDejadas.push(dejada.nombre);
          }
          if (r.chatId !== chatId && !r.bloqueado) await this.anuncios.publicar("telegram.desconectado", { chatId: r.chatId, motivo: "reemplazada" }, tx);
        }
        await this.anuncios.publicar("datos.cambiaron", { dato: "telegram", accion: "alta", ids: { usuarioIds: [c.usuarioId] } }, tx);
        return { ...cuenta, cuentasDejadas };
      });
      if (!resultado) return terminar(TEXTOS.enlaceNoSirve);
      // Un solo mensaje: lo conectado, de qué cuenta se desconectó (si hubo) y qué se puede hacer (o la pregunta del rol, con sus botones).
      const base = TEXTOS.conectado(resultado.nombre) + (resultado.cuentasDejadas.length ? `\n${TEXTOS.sedesconectoDe(resultado.cuentasDejadas)}` : "");
      if (resultado.roles.length > 1) return terminar(`${base}\n\n${TEXTOS.elegirRol}`, this.botonesDeRol(resultado.roles));
      return terminar(`${base}\n\n${this.asistente ? TEXTOS.quePodes : TEXTOS.quePodesSinAsistente}`);
    }

    // Lo demás exige un chat conectado a una cuenta activa.
    const v = await this.repo.vinculoDeChat(chatId);
    if (!v) return terminar(TEXTOS.sinConectar);
    const cuenta = await this.cuentaVigente(v);
    if (!cuenta) {
      await this.cliente.responderBoton(b.id);
      return;
    }

    // Confirmar / Cancelar una propuesta del asistente: el servicio solo la toma si es de esta cuenta, con este rol y desde Telegram,
    // vigente y sin usar; un botón viejo o reenviado a otra persona responde «ya no sirve» y no hace nada.
    if (boton.tipo === "accion") {
      const rolActual = rolEfectivo(v.rolActivo, cuenta.roles);
      if (!this.acciones || !rolActual) return terminar(TEXTOS.propuestaYaNoSirve);
      try {
        // Lo que se mostró se conserva: el resultado se agrega debajo (sin propuesta de esta cuenta, queda solo el resultado).
        const resumen = await this.acciones.resumenDe(v.usuarioId, boton.id);
        const conResumen = (t: string) => (resumen ? `${resumen}\n\n${t}` : t);
        const r = boton.acepta ? await this.acciones.confirmar(v.usuarioId, rolActual, boton.id) : await this.acciones.cancelar(v.usuarioId, rolActual, boton.id);
        return terminar(conResumen(r.estado === "confirmada" ? `✅ ${r.texto}` : r.texto));
      } catch (error) {
        console.error("[telegram] la acción falló:", error instanceof Error ? error.name : "error");
        return terminar(TEXTOS.avisoNoDisponible);
      }
    }

    // «Ya pagué» y «Avisar el motivo» (bajo los avisos de deuda y de faltas): preparan un mensaje al instituto. Mismas comprobaciones que
    // los botones de lectura; nada se manda hasta que la persona confirma.
    if (boton.tipo === "aviso" && (boton.accion === "pague" || boton.accion === "motivo")) {
      await this.cliente.responderBoton(b.id);
      const rolActual = rolEfectivo(v.rolActivo, cuenta.roles);
      const datos = this.avisos && rolActual ? await this.avisos.datosParaAccion(v.usuarioId, rolActual, boton.accion, boton.envioId) : null;
      if (!datos || !rolActual) return void (await this.responder(chatId, TEXTOS.avisoNoDisponible));
      if (boton.accion === "pague") return this.proponerMensaje(chatId, v.usuarioId, rolActual, textoDeYaPague(datos));
      this.esperasDeMotivo.set(chatId, { usuarioId: v.usuarioId, rol: rolActual, alumno: datos.alumno, propio: datos.propio, venceEn: ahora.getTime() + ESPERA_DEL_MOTIVO_MS });
      return void (await this.responder(chatId, preguntaDelMotivo(datos)));
    }

    // «Ver observación»: un mensaje nuevo (el de la respuesta queda con sus otros botones). El servidor vuelve a comprobar que el alumno
    // sea de esta cuenta: un botón reenviado a otra persona no le muestra nada.
    if (boton.tipo === "observacion") {
      await this.cliente.responderBoton(b.id);
      const rolActual = rolEfectivo(v.rolActivo, cuenta.roles);
      const texto = this.asistente && rolActual ? await this.asistente.verObservacion(v.usuarioId, rolActual, boton.id) : null;
      await this.responder(chatId, texto ?? TEXTOS.observacionNoDisponible);
      return;
    }

    // Botones fijos de un aviso: de lectura, un mensaje nuevo. El aviso tiene que ser de esta cuenta (un botón reenviado a otra persona no muestra nada).
    if (boton.tipo === "aviso") {
      await this.cliente.responderBoton(b.id);
      const rolActual = rolEfectivo(v.rolActivo, cuenta.roles);
      const texto = this.avisos && rolActual ? await this.avisos.responder(v.usuarioId, rolActual, boton.accion, boton.envioId) : null;
      await this.responder(chatId, texto ?? TEXTOS.avisoNoDisponible);
      return;
    }

    // Elegir el rol: solo un rol que la cuenta tiene.
    if (!cuenta.roles.includes(boton.rol)) return terminar(TEXTOS.elegirRol, this.botonesDeRol(cuenta.roles));
    await this.unitOfWork.runInTransaction(async (tx) => {
      await this.repo.actualizarVinculo(v.usuarioId, { rolActivo: boton.rol }, tx);
      await this.anuncios.publicar("datos.cambiaron", { dato: "telegram", accion: "edicion", ids: { usuarioIds: [v.usuarioId] } }, tx);
    });
    await terminar(TEXTOS.rolElegido(boton.rol));
  }
}
