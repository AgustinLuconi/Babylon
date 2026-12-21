import type { EntornoTelegram } from "./telegram.entorno";

// Lo que el módulo usa de la Bot API (core.telegram.org/bots/api, verificado el 2026-12-15). Tipos propios y mínimos: solo los
// campos que se leen. Solo este archivo conoce la dirección de Telegram.

export interface UsuarioTelegram {
  id: number;
  is_bot?: boolean;
  first_name?: string;
}

export interface ChatTelegram {
  // Hasta 52 bits significativos (la doc): cabe en un number de JavaScript sin perder precisión.
  id: number;
  type: string;
}

export interface MensajeTelegram {
  message_id: number;
  from?: UsuarioTelegram;
  chat: ChatTelegram;
  date: number;
  text?: string;
  // Nota de voz (OGG con Opus). Lo que declara quien envía: se vuelve a comprobar con los bytes reales.
  voice?: { file_id: string; duration: number; mime_type?: string; file_size?: number };
  // Otros contenidos que el bot no entiende (solo se detecta que existen).
  audio?: unknown;
  video_note?: unknown;
}

export interface BotonPulsado {
  id: string;
  from: UsuarioTelegram;
  // Puede ser un mensaje inaccesible (date 0): de él solo se usan chat y message_id.
  message?: { message_id: number; chat: ChatTelegram };
  data?: string;
}

export interface CambioDeMiembro {
  chat: ChatTelegram;
  from: UsuarioTelegram;
  new_chat_member: { status: string };
}

export interface ActualizacionTelegram {
  update_id: number;
  message?: MensajeTelegram;
  callback_query?: BotonPulsado;
  my_chat_member?: CambioDeMiembro;
}

// Un botón lleva datos para el bot (1 a 64 bytes) o una dirección que abre.
export type Boton = { texto: string; datos: string } | { texto: string; url: string };

export interface PedidoDeMensaje {
  chatId: string;
  texto: string;
  // Filas de botones.
  botones?: Boton[][];
}

// `bloqueado`: el usuario bloqueó al bot (o el chat ya no existe): no sirve reintentar. `esperarMs`: Telegram pidió esperar
// (retry_after, límite de mensajes).
// `reintentable`: falló la red (sin respuesta, tiempo agotado) o Telegram pidió esperar / estaba caído (429, 5xx): vale la pena probar de nuevo.
export type ResultadoTelegram<T = void> = { ok: true; valor: T } | { ok: false; motivo: string; bloqueado?: boolean; esperarMs?: number; reintentable?: boolean };

// Puerto: lo único que el módulo sabe de Telegram. `container.ts` elige el adaptador.
export interface ClienteTelegram {
  // "conectado" llama de verdad a Telegram; "registro" no sale a la red (sin TELEGRAM_MODO o en pruebas).
  readonly modo: "conectado" | "registro";
  enviarMensaje(pedido: PedidoDeMensaje): Promise<ResultadoTelegram<{ mensajeId: number | null }>>;
  // Reemplaza el texto de un mensaje propio y le saca los botones (o le pone otros).
  editarMensaje(chatId: string, mensajeId: number, texto: string, botones?: Boton[][]): Promise<ResultadoTelegram>;
  // Hay que responder cada botón pulsado (la doc: el cliente muestra un indicador de progreso hasta que se responde).
  responderBoton(id: string, texto?: string): Promise<ResultadoTelegram>;
  obtenerActualizaciones(offset: number | undefined, esperaSegundos: number, senal?: AbortSignal): Promise<ResultadoTelegram<ActualizacionTelegram[]>>;
  borrarWebhook(): Promise<ResultadoTelegram>;
  // Baja un archivo (una nota de voz) a memoria; nunca a disco. Falla si pesa más de `maxBytes`.
  descargarArchivo(fileId: string, maxBytes: number): Promise<ResultadoTelegram<Uint8Array>>;
}

// Los tipos de actualización que el bot pide: mensajes, botones y el bloqueo/desbloqueo de un chat privado.
export const ACTUALIZACIONES_PEDIDAS = ["message", "callback_query", "my_chat_member"];

const teclado = (botones?: Boton[][]) =>
  botones === undefined ? undefined : { inline_keyboard: botones.map((fila) => fila.map((b) => ("datos" in b ? { text: b.texto, callback_data: b.datos } : { text: b.texto, url: b.url }))) };

interface RespuestaApi<T> {
  ok: boolean;
  result?: T;
  description?: string;
  error_code?: number;
  parameters?: { retry_after?: number };
}

// Adaptador real: POST con JSON a https://api.telegram.org/bot<token>/<método> (la forma de la doc). La dirección lleva el token,
// así que nunca se registra ni se devuelve: un error de red se informa solo con el método y un motivo corto.
export class ClienteTelegramHttp implements ClienteTelegram {
  readonly modo = "conectado" as const;

  constructor(
    private readonly token: string,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly baseUrl = "https://api.telegram.org",
    // Esperas entre los intentos de una descarga (3 intentos en total). Se cambian en las pruebas.
    private readonly esperasDeDescarga: number[] = [500, 1500],
  ) {}

  private async llamar<T>(metodo: string, cuerpo: Record<string, unknown>, senal?: AbortSignal, esperaMs = 15_000): Promise<ResultadoTelegram<T>> {
    let respuesta: Response;
    try {
      respuesta = await this.fetchFn(`${this.baseUrl}/bot${this.token}/${metodo}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
        signal: senal ? AbortSignal.any([senal, AbortSignal.timeout(esperaMs)]) : AbortSignal.timeout(esperaMs),
      });
    } catch (error) {
      // "fetch failed" no dice nada: el código de la causa (ETIMEDOUT, ENOTFOUND…) sí. Nunca lleva la dirección ni el token.
      const nombre = error instanceof Error ? error.name : "error";
      const causa = error instanceof Error ? (error.cause as { code?: unknown } | undefined)?.code : undefined;
      return { ok: false, motivo: `${metodo}: sin respuesta (${nombre}${typeof causa === "string" ? ` ${causa}` : ""})`, reintentable: true };
    }
    let datos: RespuestaApi<T>;
    try {
      datos = (await respuesta.json()) as RespuestaApi<T>;
    } catch {
      return { ok: false, motivo: `${metodo}: respuesta ilegible (HTTP ${respuesta.status})` };
    }
    if (datos.ok) return { ok: true, valor: datos.result as T };
    const codigo = datos.error_code ?? respuesta.status;
    // La descripción de Telegram no trae el token; igual se recorta.
    const motivo = `${metodo}: ${codigo} ${(datos.description ?? "").slice(0, 120)}`.trim();
    // La doc no dice el código exacto de un bot bloqueado: cualquier 403 se trata como bloqueado.
    return { ok: false, motivo, bloqueado: codigo === 403, reintentable: codigo === 429 || codigo >= 500, esperarMs: datos.parameters?.retry_after !== undefined ? datos.parameters.retry_after * 1000 : undefined };
  }

  async enviarMensaje(p: PedidoDeMensaje): Promise<ResultadoTelegram<{ mensajeId: number | null }>> {
    const r = await this.llamar<{ message_id?: number }>("sendMessage", { chat_id: p.chatId, text: p.texto, link_preview_options: { is_disabled: true }, ...(p.botones && { reply_markup: teclado(p.botones) }) });
    return r.ok ? { ok: true, valor: { mensajeId: r.valor?.message_id ?? null } } : r;
  }

  async editarMensaje(chatId: string, mensajeId: number, texto: string, botones: Boton[][] = []): Promise<ResultadoTelegram> {
    const r = await this.llamar("editMessageText", { chat_id: chatId, message_id: mensajeId, text: texto, link_preview_options: { is_disabled: true }, reply_markup: teclado(botones) });
    return r.ok ? { ok: true, valor: undefined } : r;
  }

  async responderBoton(id: string, texto?: string): Promise<ResultadoTelegram> {
    const r = await this.llamar("answerCallbackQuery", { callback_query_id: id, ...(texto && { text: texto.slice(0, 200) }) });
    return r.ok ? { ok: true, valor: undefined } : r;
  }

  obtenerActualizaciones(offset: number | undefined, esperaSegundos: number, senal?: AbortSignal): Promise<ResultadoTelegram<ActualizacionTelegram[]>> {
    // La espera del pedido tiene que ser mayor que la del long polling.
    return this.llamar<ActualizacionTelegram[]>("getUpdates", { ...(offset !== undefined && { offset }), timeout: esperaSegundos, allowed_updates: ACTUALIZACIONES_PEDIDAS }, senal, (esperaSegundos + 15) * 1000);
  }

  // getFile da la ruta; el archivo se baja de /file/bot<token>/<ruta> (la doc: hasta 20 MB, enlace válido 1 hora). La dirección lleva el
  // token: nunca se registra.
  async descargarArchivo(fileId: string, maxBytes: number): Promise<ResultadoTelegram<Uint8Array>> {
    // La conexión con Telegram falla de a ratos desde algunas redes: se reintenta (getFile y la bajada, juntos) ante errores de red.
    let r = await this.descargarUnaVez(fileId, maxBytes);
    for (let i = 0; !r.ok && r.reintentable && i < this.esperasDeDescarga.length; i++) {
      console.warn(`[voz] la descarga falló (${r.motivo}); reintento ${i + 2} de ${this.esperasDeDescarga.length + 1}`);
      await new Promise((resolver) => setTimeout(resolver, this.esperasDeDescarga[i]));
      r = await this.descargarUnaVez(fileId, maxBytes);
    }
    return r;
  }

  private async descargarUnaVez(fileId: string, maxBytes: number): Promise<ResultadoTelegram<Uint8Array>> {
    const info = await this.llamar<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
    if (!info.ok) return info;
    const ruta = info.valor?.file_path;
    if (!ruta || !/^[\w./-]+$/.test(ruta)) return { ok: false, motivo: "getFile: sin ruta de archivo" };
    if ((info.valor?.file_size ?? 0) > maxBytes) return { ok: false, motivo: "archivo demasiado grande" };
    try {
      const r = await this.fetchFn(`${this.baseUrl}/file/bot${this.token}/${ruta}`, { signal: AbortSignal.timeout(20_000) });
      if (!r.ok) return { ok: false, motivo: `descarga: HTTP ${r.status}`, reintentable: r.status === 429 || r.status >= 500 };
      const bytes = new Uint8Array(await r.arrayBuffer());
      return bytes.length > maxBytes ? { ok: false, motivo: "archivo demasiado grande" } : { ok: true, valor: bytes };
    } catch (error) {
      const nombre = error instanceof Error ? error.name : "error";
      const causa = error instanceof Error ? (error.cause as { code?: unknown } | undefined)?.code : undefined;
      return { ok: false, motivo: `descarga: sin respuesta (${nombre}${typeof causa === "string" ? ` ${causa}` : ""})`, reintentable: true };
    }
  }

  async borrarWebhook(): Promise<ResultadoTelegram> {
    // Sin drop_pending_updates: lo que llegó mientras tanto no se pierde.
    const r = await this.llamar("deleteWebhook", {});
    return r.ok ? { ok: true, valor: undefined } : r;
  }
}

// Sin TELEGRAM_MODO (o en pruebas que no lo necesitan): no sale a la red. Deja una constancia corta, sin el texto completo.
export class ClienteTelegramDeRegistro implements ClienteTelegram {
  readonly modo = "registro" as const;
  async enviarMensaje(p: PedidoDeMensaje): Promise<ResultadoTelegram<{ mensajeId: number | null }>> {
    console.log(`[telegram] (sin conexión) mensaje a un chat: ${p.texto.slice(0, 40)}…`);
    return { ok: true, valor: { mensajeId: null } };
  }
  async editarMensaje(): Promise<ResultadoTelegram> {
    return { ok: true, valor: undefined };
  }
  async responderBoton(): Promise<ResultadoTelegram> {
    return { ok: true, valor: undefined };
  }
  async obtenerActualizaciones(): Promise<ResultadoTelegram<ActualizacionTelegram[]>> {
    return { ok: true, valor: [] };
  }
  async borrarWebhook(): Promise<ResultadoTelegram> {
    return { ok: true, valor: undefined };
  }
  async descargarArchivo(): Promise<ResultadoTelegram<Uint8Array>> {
    return { ok: false, motivo: "sin conexión" };
  }
}

// Para las pruebas: guarda todo lo que el bot hubiera mandado.
export class ClienteTelegramFalso implements ClienteTelegram {
  readonly modo = "conectado" as const;
  readonly enviados: PedidoDeMensaje[] = [];
  readonly editados: { chatId: string; mensajeId: number; texto: string; botones?: Boton[][] }[] = [];
  readonly respondidos: { id: string; texto?: string }[] = [];
  private siguienteId = 1;
  // Chats que "bloquearon al bot": enviarles devuelve 403.
  readonly bloqueados = new Set<string>();

  async enviarMensaje(p: PedidoDeMensaje): Promise<ResultadoTelegram<{ mensajeId: number | null }>> {
    if (this.bloqueados.has(p.chatId)) return { ok: false, motivo: "sendMessage: 403 Forbidden: bot was blocked by the user", bloqueado: true };
    this.enviados.push(p);
    return { ok: true, valor: { mensajeId: this.siguienteId++ } };
  }
  async editarMensaje(chatId: string, mensajeId: number, texto: string, botones?: Boton[][]): Promise<ResultadoTelegram> {
    this.editados.push({ chatId, mensajeId, texto, botones });
    return { ok: true, valor: undefined };
  }
  async responderBoton(id: string, texto?: string): Promise<ResultadoTelegram> {
    this.respondidos.push({ id, texto });
    return { ok: true, valor: undefined };
  }
  async obtenerActualizaciones(): Promise<ResultadoTelegram<ActualizacionTelegram[]>> {
    return { ok: true, valor: [] };
  }
  async borrarWebhook(): Promise<ResultadoTelegram> {
    return { ok: true, valor: undefined };
  }
  // Archivos que `descargarArchivo` puede entregar (por file_id) y los que se pidieron.
  readonly archivos = new Map<string, Uint8Array>();
  readonly descargados: string[] = [];
  async descargarArchivo(fileId: string, maxBytes: number): Promise<ResultadoTelegram<Uint8Array>> {
    this.descargados.push(fileId);
    const a = this.archivos.get(fileId);
    if (!a) return { ok: false, motivo: "getFile: 400 file not found" };
    return a.length > maxBytes ? { ok: false, motivo: "archivo demasiado grande" } : { ok: true, valor: a };
  }
  ultimoA(chatId: string): PedidoDeMensaje | undefined {
    return [...this.enviados].reverse().find((m) => m.chatId === chatId);
  }
}

// Solo con TELEGRAM_MODO el bot habla con Telegram de verdad; sin él (o sin token) solo registra.
export function elegirClienteTelegram(e: EntornoTelegram, fetchFn: typeof fetch = fetch): ClienteTelegram {
  if (!e.modo || !e.token) return new ClienteTelegramDeRegistro();
  return new ClienteTelegramHttp(e.token, fetchFn);
}
