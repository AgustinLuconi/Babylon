import { createHmac, timingSafeEqual } from "node:crypto";
import type { EventoDeCuentaWhatsapp, MensajeWhatsapp, RestriccionDeCuenta } from "./whatsapp.entity";

const LARGO_MAXIMO_DEL_MOTIVO = 200;
const LARGO_MAXIMO_DEL_TEXTO = 4096;
// Tolerancia del reloj para la firma: política nuestra (no un plazo de YCloud) para que un pedido capturado no se pueda repetir
// más tarde. YCloud reintenta un evento con un timestamp nuevo.
export const TOLERANCIA_DE_FIRMA_MS = 5 * 60_000;

// YCloud firma cada pedido en el encabezado `YCloud-Signature: t=<unix segundos>,s=<hex>`: HMAC-SHA256 con el secreto del endpoint
// sobre `<t>.<cuerpo crudo>`. Sin secreto, sin encabezado o fuera de la tolerancia, nunca es válida. La comparación no depende
// de dónde difieren los bytes.
export function firmaValida(cuerpoCrudo: Buffer, encabezado: string | undefined, secreto: string | undefined, ahoraMs: number = Date.now()): boolean {
  if (!secreto || !encabezado) return false;
  const campos = encabezado.split(",").map((parte) => parte.trim().split("="));
  const tiempos = campos.filter(([k]) => k === "t").map(([, v]) => v);
  const firmas = campos.filter(([k]) => k === "s").map(([, v]) => v);
  if (tiempos.length !== 1 || !/^\d+$/.test(tiempos[0] ?? "")) return false;
  const t = tiempos[0] as string;
  if (Math.abs(ahoraMs - Number(t) * 1000) > TOLERANCIA_DE_FIRMA_MS) return false;
  const esperada = createHmac("sha256", secreto).update(`${t}.`).update(cuerpoCrudo).digest();
  return firmas.some((f) => typeof f === "string" && /^[a-fA-F0-9]{64}$/.test(f) && timingSafeEqual(esperada, Buffer.from(f, "hex")));
}

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const texto = (x: unknown): string | null => (typeof x === "string" && x !== "" ? x : null);

// El sobre común de todo evento: `id` (para no procesar dos veces el mismo) y `type`.
export function sobreDelEvento(cuerpo: unknown): { id: string; tipo: string } | null {
  if (!esObjeto(cuerpo)) return null;
  const id = texto(cuerpo.id);
  const tipo = texto(cuerpo.type);
  return id && tipo && id.length <= 128 ? { id, tipo } : null;
}

// Celular de WhatsApp en E.164 (+549…) → solo dígitos (549…), el formato en que se guarda.
// Solo dígitos, con el mismo formato que guardamos (`549` + 10 dígitos para un celular argentino). Si un celular argentino llega
// sin el 9 de los móviles (`54` + 10 dígitos), se le agrega: así se compara bien contra el celular de la ficha del responsable.
export const telefonoDeEvento = (e164: unknown): string | null => {
  const t = texto(e164);
  if (!t || !/^\+?\d{8,15}$/.test(t)) return null;
  const digitos = t.replace(/^\+/, "");
  return /^54[1-8]\d{9}$/.test(digitos) ? `549${digitos.slice(2)}` : digitos;
};

const fecha = (...candidatos: unknown[]): Date | null => {
  for (const c of candidatos) {
    if (typeof c !== "string") continue;
    const d = new Date(c);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
};

// El texto de un mensaje, si lo tiene (los de texto y las respuestas a botones). El resto (fotos, audios…) queda sin texto.
function textoDelMensaje(m: Record<string, unknown>): string | null {
  const cuerpo = esObjeto(m.text) ? texto(m.text.body) : esObjeto(m.button) ? texto(m.button.text) : null;
  return cuerpo ? cuerpo.slice(0, LARGO_MAXIMO_DEL_TEXTO) : null;
}

// `updateEvent` que cuentan algo del estado de la cuenta; el resto (precios internacionales, capacidades…) no interesa.
const EVENTOS_DE_CUENTA = ["ACCOUNT_RESTRICTION", "ACCOUNT_VIOLATION", "DISABLED_UPDATE"];
const corto = (x: unknown, max: number): string | null => {
  const t = texto(x);
  return t ? t.replace(/\s+/g, " ").slice(0, max) : null;
};

// Los avisos de la cuenta (formato de la documentación de YCloud): los datos van dentro de `whatsappBusinessAccount`. Se toma solo
// lo que describe el estado; el id de la cuenta y el nombre del negocio no se guardan.
function interpretarEventoDeCuenta(tipo: EventoDeCuentaWhatsapp["tipo"], cuerpo: Record<string, unknown>): EventoInterpretado {
  const id = texto(cuerpo.id);
  const cuenta = cuerpo.whatsappBusinessAccount;
  if (!id || id.length > 128 || !esObjeto(cuenta)) return { tipo: "ignorar" };
  const evento = tipo === "whatsapp.business_account.updated" ? corto(cuenta.updateEvent, 60) : null;
  if (tipo === "whatsapp.business_account.updated" && (!evento || !EVENTOS_DE_CUENTA.includes(evento))) return { tipo: "ignorar" };
  const restricciones: RestriccionDeCuenta[] = Array.isArray(cuenta.restrictions)
    ? cuenta.restrictions.filter(esObjeto).flatMap((r) => {
        const t = corto(r.restrictionType, 80);
        return t ? [{ tipo: t, vence: fecha(r.expiration) }] : [];
      })
    : [];
  const decision = texto(cuenta.decision);
  return {
    tipo: "cuenta",
    evento: {
      id,
      tipo,
      evento,
      accountReviewStatus: corto(cuenta.accountReviewStatus, 30),
      decision: decision === "APPROVED" || decision === "REJECTED" ? decision : null,
      restricciones,
      violationType: corto(cuenta.violationType, 80),
      banState: corto(cuenta.banState, 30),
      banDate: corto(cuenta.banDate, 40),
      momento: fecha(cuerpo.createTime) ?? new Date(),
    },
  };
}

export type EstadoInformado = "entregado" | "leido" | "fallido";

export type EventoInterpretado =
  | {
      tipo: "estado";
      // Id de YCloud del mensaje y nuestra referencia (`externalId`, el id del envío), si la mandamos.
      mensajeId: string;
      referencia: string | null;
      estado: EstadoInformado;
      motivo: string | null;
      // El mensaje no salió por falta de saldo: se vuelve a encolar en vez de darlo por perdido.
      sinSaldo: boolean;
      precio: number | null;
      moneda: string | null;
      categoriaDePrecio: string | null;
    }
  | { tipo: "mensaje"; mensaje: MensajeWhatsapp }
  | { tipo: "cuenta"; evento: EventoDeCuentaWhatsapp }
  | { tipo: "ignorar" };

// Qué significa un evento para el sistema. Cualquier cosa que no tenga el formato esperado se ignora (no es un error: YCloud
// puede sumar tipos y campos).
//  - `whatsapp.message.updated`: estado de un mensaje nuestro. `accepted` y `sent` no cambian nada (el envío ya figura como
//    enviado); el precio se toma solo cuando es definitivo (entregado o leído).
//  - `whatsapp.inbound_message.received`: una familia escribió (abre la ventana de 24 h). Se guarda; nunca se responde solo.
//  - `whatsapp.business_account.updated` / `.reviewed`: avisos de Meta sobre la cuenta (revisión, restricciones, baneo). Se guardan
//    para que el administrador vea el último estado conocido; no disparan nada.
//  - `whatsapp.smb.message.echoes`: lo que el instituto escribió a mano desde la app del celular. Se guarda como eco y no
//    dispara nada: el sistema nunca le contesta a un eco.
export function interpretarEvento(tipo: string, cuerpo: unknown): EventoInterpretado {
  if (!esObjeto(cuerpo)) return { tipo: "ignorar" };

  if (tipo === "whatsapp.business_account.updated" || tipo === "whatsapp.business_account.reviewed") return interpretarEventoDeCuenta(tipo, cuerpo);

  if (tipo === "whatsapp.message.updated" && esObjeto(cuerpo.whatsappMessage)) {
    const m = cuerpo.whatsappMessage;
    const mensajeId = texto(m.id);
    const estado = m.status === "delivered" ? "entregado" : m.status === "read" ? "leido" : m.status === "failed" ? "fallido" : null;
    if (!mensajeId || !estado) return { tipo: "ignorar" };
    const codigo = texto(m.errorCode);
    const final = estado !== "fallido";
    return {
      tipo: "estado",
      mensajeId,
      referencia: texto(m.externalId),
      estado,
      motivo: estado === "fallido" ? `WhatsApp informó que no se entregó${codigo ? ` (${codigo})` : ""}: ${texto(m.errorMessage) ?? "sin detalle"}`.replace(/\s+/g, " ").slice(0, LARGO_MAXIMO_DEL_MOTIVO) : null,
      sinSaldo: estado === "fallido" && codigo === "BALANCE_INSUFFICIENT",
      precio: final && typeof m.totalPrice === "number" && Number.isFinite(m.totalPrice) ? m.totalPrice : null,
      moneda: final ? texto(m.currency) : null,
      categoriaDePrecio: final ? texto(m.pricingCategory) : null,
    };
  }

  if (tipo === "whatsapp.inbound_message.received" && esObjeto(cuerpo.whatsappInboundMessage)) {
    const m = cuerpo.whatsappInboundMessage;
    const id = texto(m.id);
    const telefono = telefonoDeEvento(m.from);
    const momento = fecha(m.sendTime, cuerpo.createTime);
    // Los mensajes de grupos no son de una familia en particular.
    if (!id || !telefono || !momento || texto(m.groupId)) return { tipo: "ignorar" };
    return { tipo: "mensaje", mensaje: { id, direccion: "entrante", telefono, tipo: texto(m.type) ?? "desconocido", texto: textoDelMensaje(m), momento, estado: null } };
  }

  if (tipo === "whatsapp.smb.message.echoes" && esObjeto(cuerpo.whatsappMessage)) {
    const m = cuerpo.whatsappMessage;
    const id = texto(m.id);
    const telefono = telefonoDeEvento(m.to);
    const momento = fecha(m.sendTime, m.createTime, cuerpo.createTime);
    if (!id || !telefono || !momento) return { tipo: "ignorar" };
    return { tipo: "mensaje", mensaje: { id, direccion: "eco", telefono, tipo: texto(m.type) ?? "desconocido", texto: textoDelMensaje(m), momento, estado: texto(m.status) } };
  }

  return { tipo: "ignorar" };
}
