import type { EntornoWhatsapp } from "./whatsapp.entorno";
import type { ModoWhatsapp } from "./whatsapp.entity";
import { MensajeroDeRegistro } from "./whatsapp.mensajero.registro";
import { MensajeroYCloud } from "./whatsapp.mensajero.ycloud";

interface PedidoBase {
  // Número en el formato de WhatsApp (solo dígitos, 549…). El adaptador le agrega el + que pida el proveedor.
  destino: string;
  // Nuestro id del envío: viaja como referencia externa y vuelve en los estados del webhook.
  referencia?: string;
}

// Mensaje iniciado por el sistema: siempre con una plantilla aprobada por Meta.
export interface PedidoDeEnvio extends PedidoBase {
  plantilla: string;
  idioma: string;
  parametros: string[];
}

// Texto libre: solo vale con la ventana de 24 h abierta (la familia escribió en las últimas 24 h).
export interface PedidoDeTexto extends PedidoBase {
  texto: string;
}

// `definitivo`: reintentar no sirve (número bloqueado, datos inválidos). Uno transitorio (red, límite, 5xx) se reintenta;
// `esperarMs` es lo que pidió el proveedor (Retry-After). `sinSaldo`: no salió por falta de saldo; espera a que se cargue
// sin gastar intentos.
export type ResultadoDeEnvio =
  | { ok: true; mensajeId: string }
  | { ok: false; definitivo: boolean; motivo: string; sinSaldo?: boolean; esperarMs?: number };

// Puerto: lo único que el módulo sabe de WhatsApp. `container.ts` elige el adaptador.
export interface Mensajero {
  readonly modo: ModoWhatsapp;
  // Fuera de producción solo se manda a los números de la lista de pruebas; el resto se omite.
  permiteEnviarA(destino: string): boolean;
  enviarPlantilla(pedido: PedidoDeEnvio): Promise<ResultadoDeEnvio>;
  enviarTexto(pedido: PedidoDeTexto): Promise<ResultadoDeEnvio>;
}

// Sin credenciales solo se registra. Con credenciales, el envío real a cualquier número exige WHATSAPP_ENTORNO=produccion.
export function elegirMensajero(e: EntornoWhatsapp, fetchFn: typeof fetch = fetch, baseUrl?: string): Mensajero {
  if (!e.apiKey || !e.remitente) return new MensajeroDeRegistro();
  const produccion = e.entorno === "produccion";
  return new MensajeroYCloud({
    apiKey: e.apiKey,
    remitente: e.remitente,
    baseUrl,
    fetchFn,
    modo: produccion ? "conectado" : "solo-pruebas",
    soloA: produccion ? null : e.soloA,
  });
}
