import { createHmac, timingSafeEqual } from "node:crypto";

export interface EstadoDeMeta {
  mensajeId: string;
  estado: "entregado" | "leido" | "fallido";
  motivo?: string;
}

const LARGO_MAXIMO_DEL_MOTIVO = 200;

// Meta firma cada pedido con HMAC-SHA256 del cuerpo crudo y el secreto de la app, en el encabezado `X-Hub-Signature-256` como
// `sha256=<hex>`. Sin secreto o sin encabezado, nunca es válida. La comparación no depende de dónde difieren los bytes.
export function firmaValida(cuerpoCrudo: Buffer, encabezado: string | undefined, appSecret: string | undefined): boolean {
  if (!appSecret || !encabezado || !encabezado.startsWith("sha256=")) return false;
  const recibida = Buffer.from(encabezado.slice("sha256=".length), "hex");
  const esperada = createHmac("sha256", appSecret).update(cuerpoCrudo).digest();
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}

const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const lista = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

// Los estados de entrega de un pedido de Meta: `entry[].changes[].value.statuses[]`. `sent` no interesa (el envío ya está
// `enviado`); cualquier cosa que no tenga el formato esperado se ignora.
export function estadosDeMeta(cuerpo: unknown): EstadoDeMeta[] {
  const resultado: EstadoDeMeta[] = [];
  if (!esObjeto(cuerpo)) return resultado;
  for (const entrada of lista(cuerpo.entry)) {
    if (!esObjeto(entrada)) continue;
    for (const cambio of lista(entrada.changes)) {
      if (!esObjeto(cambio) || !esObjeto(cambio.value)) continue;
      for (const s of lista(cambio.value.statuses)) {
        if (!esObjeto(s) || typeof s.id !== "string") continue;
        if (s.status === "delivered") resultado.push({ mensajeId: s.id, estado: "entregado" });
        else if (s.status === "read") resultado.push({ mensajeId: s.id, estado: "leido" });
        else if (s.status === "failed") {
          const error = esObjeto(lista(s.errors)[0]) ? (lista(s.errors)[0] as Record<string, unknown>) : null;
          const texto = error ? `Meta informó que no se entregó (código ${String(error.code ?? "?")}): ${String(error.title ?? error.message ?? "sin detalle")}` : "Meta informó que no se entregó";
          resultado.push({ mensajeId: s.id, estado: "fallido", motivo: texto.replace(/\s+/g, " ").slice(0, LARGO_MAXIMO_DEL_MOTIVO) });
        }
      }
    }
  }
  return resultado;
}
