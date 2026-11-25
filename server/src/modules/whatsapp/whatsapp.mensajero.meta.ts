import type { ModoWhatsapp } from "./whatsapp.entity";
import type { Mensajero, PedidoDeEnvio, ResultadoDeEnvio } from "./whatsapp.mensajero";

export interface ConfigMeta {
  token: string;
  phoneNumberId: string;
  version: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  modo: ModoWhatsapp;
  // null = cualquier número (producción); una lista = solo esos (pruebas).
  soloA: string[] | null;
}

const BASE_POR_DEFECTO = "https://graph.facebook.com";
const TIMEOUT_MS = 15_000;
const LARGO_MAXIMO_DEL_MOTIVO = 200;
// Códigos de Meta que significan "esperá y reintentá": límites de mensajes y de pedidos.
const CODIGOS_DE_LIMITE = new Set([4, 17, 32, 613, 80007, 130429, 131048, 131056]);
// Credenciales o permisos: lo arregla el administrador cargando un token nuevo, así que no es definitivo para el mensaje.
const CODIGOS_DE_CREDENCIALES = new Set([190, 10, 200]);

// Adaptador de la Cloud API de Meta (WhatsApp Business). Solo `fetch`, sin dependencias. Nunca se loguea el token ni la
// respuesta completa: del error se toma el mensaje y el código, recortado.
export class MensajeroMeta implements Mensajero {
  readonly modo: ModoWhatsapp;

  constructor(private readonly config: ConfigMeta) {
    this.modo = config.modo;
  }

  permiteEnviarA(destino: string): boolean {
    return this.config.soloA === null || this.config.soloA.includes(destino);
  }

  async enviarPlantilla(pedido: PedidoDeEnvio): Promise<ResultadoDeEnvio> {
    const { token, phoneNumberId, version } = this.config;
    const url = `${this.config.baseUrl ?? BASE_POR_DEFECTO}/${version}/${phoneNumberId}/messages`;
    let respuesta: Response;
    try {
      respuesta = await (this.config.fetchFn ?? fetch)(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: pedido.destino,
          type: "template",
          template: {
            name: pedido.plantilla,
            language: { code: pedido.idioma },
            components: [{ type: "body", parameters: pedido.parametros.map((text) => ({ type: "text", text })) }],
          },
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return { ok: false, definitivo: false, motivo: this.limpiar(`No se pudo conectar con Meta: ${error instanceof Error ? error.name : "error de red"}`) };
    }

    let cuerpo: { messages?: { id?: string }[]; error?: { message?: string; code?: number } } = {};
    try {
      cuerpo = (await respuesta.json()) as typeof cuerpo;
    } catch {
      // Un cuerpo que no es JSON se trata solo por su estado.
    }
    if (respuesta.ok) {
      const mensajeId = cuerpo.messages?.[0]?.id;
      return mensajeId ? { ok: true, mensajeId } : { ok: false, definitivo: false, motivo: "Meta respondió sin el id del mensaje" };
    }
    const codigo = cuerpo.error?.code;
    const motivo = this.limpiar(`Meta rechazó el envío (${respuesta.status}${codigo ? `, código ${codigo}` : ""}): ${cuerpo.error?.message ?? "sin detalle"}`);
    const transitorio =
      respuesta.status === 408 ||
      respuesta.status === 429 ||
      respuesta.status >= 500 ||
      respuesta.status === 401 ||
      (codigo !== undefined && (CODIGOS_DE_LIMITE.has(codigo) || CODIGOS_DE_CREDENCIALES.has(codigo)));
    return { ok: false, definitivo: !transitorio, motivo };
  }

  // El motivo se guarda y se muestra: sin el token, sin saltos de línea y de largo acotado.
  private limpiar(texto: string): string {
    return texto.split(this.config.token).join("[token]").replace(/\s+/g, " ").slice(0, LARGO_MAXIMO_DEL_MOTIVO);
  }
}
