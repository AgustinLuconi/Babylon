import type { ModoWhatsapp } from "./whatsapp.entity";
import type { Mensajero, PedidoDeEnvio, PedidoDeTexto, ResultadoDeEnvio } from "./whatsapp.mensajero";

export interface ConfigYCloud {
  apiKey: string;
  // Número del instituto en E.164 (+549…).
  remitente: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  modo: ModoWhatsapp;
  // null = cualquier número (producción); una lista = solo esos (pruebas).
  soloA: string[] | null;
}

const BASE_POR_DEFECTO = "https://api.ycloud.com/v2";
const TIMEOUT_MS = 15_000;
const LARGO_MAXIMO_DEL_MOTIVO = 200;

// Códigos de error de YCloud (docs.ycloud.com → Handle errors). Se decide por el código, nunca por el texto del mensaje.
const SIN_SALDO = "BALANCE_INSUFFICIENT";
// Los arregla alguien del instituto (credenciales, número, plantilla todavía sin aprobar, límites): el mensaje en sí está
// bien, así que se reintenta hasta agotar los intentos.
const TRANSITORIOS = new Set([
  "UNAUTHORIZED",
  "ACCOUNT_LIMITED",
  "ACCOUNT_RATE_LIMITED",
  "ACCOUNT_UNAVAILABLE",
  "FORBIDDEN",
  "SENDER_RATE_LIMITED",
  "TOO_MANY_REQUESTS",
  "INTERNAL_SERVER_ERROR",
  "SERVICE_UNAVAILABLE",
  "WHATSAPP_PHONE_NUMBER_UNAVAILABLE",
  "WHATSAPP_WABA_UNAVAILABLE",
  "WHATSAPP_TEMPLATE_UNAVAILABLE",
]);

interface ErrorDeYCloud {
  error?: { status?: number; code?: string; message?: string; requestId?: string };
}

// Lo que el script muestra de la cuenta de WhatsApp Business (nombres de campo de la doc de YCloud; los ids, solo si están).
export interface ResumenDeCuentaYCloud {
  accountReviewStatus: string | null;
  businessVerificationStatus: string | null;
  paymentMethodAttached: boolean | null;
  primaryFundingIdCargado: boolean;
  currency: string | null;
  whatsappBusinessManagerMessagingLimit: string | null;
  ownershipType: string | null;
  businessIdCargado: boolean;
  decision: string | null;
  banState: string | null;
  banDate: string | null;
  violationType: string | null;
  restricciones: { tipo: string | null; vence: string | null }[];
}

// Adaptador de la API de YCloud (proveedor oficial de Meta; el número está en coexistencia con la app WhatsApp Business).
// Usa el envío encolado (`POST /whatsapp/messages`): la respuesta solo dice que YCloud lo aceptó, lo demás llega por el webhook.
// Solo `fetch`, sin dependencias. Nunca se guarda ni se loguea la clave ni la respuesta completa.
export class MensajeroYCloud implements Mensajero {
  readonly modo: ModoWhatsapp;

  constructor(private readonly config: ConfigYCloud) {
    this.modo = config.modo;
  }

  permiteEnviarA(destino: string): boolean {
    return this.config.soloA === null || this.config.soloA.includes(destino);
  }

  enviarPlantilla(pedido: PedidoDeEnvio): Promise<ResultadoDeEnvio> {
    return this.enviar({
      ...this.base(pedido),
      type: "template",
      template: {
        name: pedido.plantilla,
        language: { code: pedido.idioma },
        ...(pedido.parametros.length > 0 && { components: [{ type: "body", parameters: pedido.parametros.map((text) => ({ type: "text", text })) }] }),
      },
    });
  }

  enviarTexto(pedido: PedidoDeTexto): Promise<ResultadoDeEnvio> {
    return this.enviar({ ...this.base(pedido), type: "text", text: { body: pedido.texto } });
  }

  // Saldo de la cuenta (`GET /balance`): para el script de prueba y para confirmar que la clave funciona.
  async consultarSaldo(): Promise<{ ok: true; monto: number; moneda: string } | { ok: false; motivo: string }> {
    try {
      const r = await this.pedir("/balance", { method: "GET" });
      const cuerpo = (await r.json().catch(() => ({}))) as { amount?: number; currency?: string } & ErrorDeYCloud;
      if (r.ok && typeof cuerpo.amount === "number") return { ok: true, monto: cuerpo.amount, moneda: cuerpo.currency ?? "" };
      return { ok: false, motivo: this.limpiar(`YCloud respondió ${r.status}${cuerpo.error?.code ? ` (${cuerpo.error.code})` : ""}`) };
    } catch (error) {
      return { ok: false, motivo: this.limpiar(motivoDeRed(error)) };
    }
  }

  // ── Plantillas (solo para el script de puesta en marcha: el sistema nunca crea plantillas solo) ─────────────
  // La cuenta de WhatsApp Business del número del instituto (`GET /whatsapp/phoneNumbers`): las plantillas son de la cuenta.
  async cuentaDelRemitente(): Promise<{ ok: true; wabaId: string } | { ok: false; motivo: string }> {
    const r = await this.leer("/whatsapp/phoneNumbers");
    if (!r.ok) return r;
    const items = (r.cuerpo as { items?: { phoneNumber?: string; wabaId?: string }[] }).items ?? [];
    const propio = items.find((n) => n.phoneNumber === this.config.remitente);
    return propio?.wabaId ? { ok: true, wabaId: propio.wabaId } : { ok: false, motivo: `La cuenta de YCloud no tiene el número ${this.config.remitente} (YCLOUD_NUMERO_REMITENTE)` };
  }

  // Estado de la cuenta de WhatsApp Business (`GET /whatsapp/businessAccounts/{id}`), solo para revisarlo a mano desde el script.
  // Devuelve únicamente campos que no son datos sensibles: ni nombres, ni números, ni el id de facturación (solo si tiene valor).
  async consultarCuenta(wabaId: string): Promise<{ ok: true; cuenta: ResumenDeCuentaYCloud } | { ok: false; motivo: string }> {
    const r = await this.leer(`/whatsapp/businessAccounts/${encodeURIComponent(wabaId)}`);
    if (!r.ok) return r;
    const c = r.cuerpo as Record<string, unknown>;
    const texto = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
    const restricciones = Array.isArray(c.restrictions)
      ? (c.restrictions as { restrictionType?: unknown; expiration?: unknown }[]).map((x) => ({ tipo: texto(x.restrictionType), vence: texto(x.expiration) }))
      : [];
    return {
      ok: true,
      cuenta: {
        accountReviewStatus: texto(c.accountReviewStatus),
        businessVerificationStatus: texto(c.businessVerificationStatus),
        paymentMethodAttached: typeof c.paymentMethodAttached === "boolean" ? c.paymentMethodAttached : null,
        primaryFundingIdCargado: texto(c.primaryFundingId) !== null,
        currency: texto(c.currency),
        whatsappBusinessManagerMessagingLimit: texto(c.whatsappBusinessManagerMessagingLimit),
        ownershipType: texto(c.ownershipType),
        businessIdCargado: texto(c.businessId) !== null,
        decision: texto(c.decision),
        banState: texto(c.banState),
        banDate: texto(c.banDate),
        violationType: texto(c.violationType),
        restricciones,
      },
    };
  }

  // Estado de una plantilla (`GET /whatsapp/templates/{wabaId}/{name}/{language}`): PENDING, APPROVED, REJECTED… y, si Meta la
  // rechazó, el motivo. `existe: false` si todavía no se creó.
  async consultarPlantilla(wabaId: string, nombre: string, idioma: string): Promise<{ ok: true; existe: false } | { ok: true; existe: true; estado: string; motivo: string | null; texto: string | null } | { ok: false; motivo: string }> {
    const r = await this.leer(`/whatsapp/templates/${encodeURIComponent(wabaId)}/${encodeURIComponent(nombre)}/${encodeURIComponent(idioma)}`, true);
    if (!r.ok) return r;
    if (r.cuerpo === null) return { ok: true, existe: false };
    const t = r.cuerpo as { status?: string; reason?: string; components?: { type?: string; text?: string }[] };
    return { ok: true, existe: true, estado: t.status ?? "desconocido", motivo: t.reason ?? null, texto: t.components?.find((c) => c.type === "BODY")?.text ?? null };
  }

  // Crea una plantilla de solo texto (`POST /whatsapp/templates`) con un ejemplo por variable, que Meta pide para revisarla. Queda
  // PENDING hasta que Meta la apruebe (puede tardar hasta 24 h).
  async crearPlantilla(wabaId: string, p: { nombre: string; idioma: string; categoria: string; texto: string; ejemplo: string[] }): Promise<{ ok: true; estado: string } | { ok: false; motivo: string }> {
    const cuerpo = {
      wabaId,
      name: p.nombre,
      language: p.idioma,
      category: p.categoria,
      components: [{ type: "BODY", text: p.texto, ...(p.ejemplo.length > 0 && { example: { body_text: [p.ejemplo] } }) }],
    };
    try {
      const r = await this.pedir("/whatsapp/templates", { method: "POST", body: JSON.stringify(cuerpo) });
      const datos = (await r.json().catch(() => ({}))) as { status?: string } & ErrorDeYCloud;
      if (r.ok) return { ok: true, estado: datos.status ?? "PENDING" };
      return { ok: false, motivo: this.limpiar(`YCloud rechazó la plantilla (${r.status}${datos.error?.code ? `, ${datos.error.code}` : ""}): ${datos.error?.message ?? "sin detalle"}`) };
    } catch (error) {
      return { ok: false, motivo: this.limpiar(motivoDeRed(error)) };
    }
  }

  // GET con el manejo de errores de siempre. Con `noEncontradoEsNull`, un 404 devuelve `cuerpo: null` en vez de un error.
  private async leer(ruta: string, noEncontradoEsNull = false): Promise<{ ok: true; cuerpo: unknown } | { ok: false; motivo: string }> {
    try {
      const r = await this.pedir(ruta, { method: "GET" });
      if (noEncontradoEsNull && r.status === 404) return { ok: true, cuerpo: null };
      const datos = (await r.json().catch(() => ({}))) as ErrorDeYCloud;
      if (r.ok) return { ok: true, cuerpo: datos };
      return { ok: false, motivo: this.limpiar(`YCloud respondió ${r.status}${datos.error?.code ? ` (${datos.error.code})` : ""}: ${datos.error?.message ?? "sin detalle"}`) };
    } catch (error) {
      return { ok: false, motivo: this.limpiar(motivoDeRed(error)) };
    }
  }

  private base(p: { destino: string; referencia?: string }) {
    return { from: this.config.remitente, to: `+${p.destino}`, ...(p.referencia && { externalId: p.referencia }) };
  }

  private pedir(ruta: string, init: RequestInit): Promise<Response> {
    return (this.config.fetchFn ?? fetch)(`${this.config.baseUrl ?? BASE_POR_DEFECTO}${ruta}`, {
      ...init,
      headers: { "X-API-Key": this.config.apiKey, Accept: "application/json", ...(init.body ? { "Content-Type": "application/json" } : {}) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  private async enviar(cuerpo: Record<string, unknown>): Promise<ResultadoDeEnvio> {
    let respuesta: Response;
    try {
      respuesta = await this.pedir("/whatsapp/messages", { method: "POST", body: JSON.stringify(cuerpo) });
    } catch (error) {
      return { ok: false, definitivo: false, motivo: this.limpiar(motivoDeRed(error)) };
    }

    let datos: { id?: string } & ErrorDeYCloud = {};
    try {
      datos = (await respuesta.json()) as typeof datos;
    } catch {
      // Un cuerpo que no es JSON se trata solo por su estado.
    }
    if (respuesta.ok) {
      return typeof datos.id === "string" && datos.id !== "" ? { ok: true, mensajeId: datos.id } : { ok: false, definitivo: false, motivo: "YCloud respondió sin el id del mensaje" };
    }

    const codigo = datos.error?.code;
    const motivo = this.limpiar(
      `YCloud rechazó el envío (${respuesta.status}${codigo ? `, ${codigo}` : ""}${datos.error?.requestId ? `, pedido ${datos.error.requestId}` : ""}): ${datos.error?.message ?? "sin detalle"}`,
    );
    const esperarMs = segundosDeEspera(respuesta.headers.get("retry-after"));
    if (codigo === SIN_SALDO) return { ok: false, definitivo: false, sinSaldo: true, motivo };
    const transitorio = respuesta.status === 408 || respuesta.status === 429 || respuesta.status >= 500 || (codigo !== undefined && TRANSITORIOS.has(codigo));
    return { ok: false, definitivo: !transitorio, motivo, ...(esperarMs !== undefined && { esperarMs }) };
  }

  // El motivo se guarda y se muestra: sin la clave, sin saltos de línea y de largo acotado.
  private limpiar(texto: string): string {
    return texto.split(this.config.apiKey).join("[clave]").replace(/\s+/g, " ").slice(0, LARGO_MAXIMO_DEL_MOTIVO);
  }
}

// `Retry-After` en segundos (la forma que usa YCloud). Cualquier otra cosa se ignora.
function segundosDeEspera(valor: string | null): number | undefined {
  if (!valor || !/^\d+$/.test(valor.trim())) return undefined;
  return Number(valor.trim()) * 1000;
}

// Motivo de un pedido que no llegó a YCloud. fetch de Node tira un TypeError genérico ("fetch failed") y la causa real
// (ECONNRESET, UND_ERR_CONNECT_TIMEOUT, ENOTFOUND…) viene en error.cause.code: solo se muestra ese código, nunca el pedido.
export function motivoDeRed(error: unknown): string {
  if (!(error instanceof Error)) return "No se pudo conectar con YCloud: error de red";
  const causa = (error as { cause?: { code?: unknown } }).cause;
  const codigo = typeof causa?.code === "string" ? causa.code : null;
  return `No se pudo conectar con YCloud: ${codigo ?? error.name}`;
}
