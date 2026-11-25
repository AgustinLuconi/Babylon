import type { EntornoWhatsapp } from "./whatsapp.entorno";
import type { ModoWhatsapp, PlantillaId } from "./whatsapp.entity";
import { MensajeroDeRegistro } from "./whatsapp.mensajero.registro";
import { MensajeroMeta } from "./whatsapp.mensajero.meta";

export interface PedidoDeEnvio {
  // Número en el formato de Meta (solo dígitos, 549…).
  destino: string;
  plantilla: PlantillaId;
  idioma: "es_AR";
  parametros: string[];
}

// `definitivo`: reintentar no sirve (número sin WhatsApp, plantilla rechazada). Un error transitorio (red, límite, 5xx) se reintenta.
export type ResultadoDeEnvio = { ok: true; mensajeId: string } | { ok: false; definitivo: boolean; motivo: string };

// Puerto: lo único que el módulo sabe de WhatsApp. `container.ts` elige el adaptador.
export interface Mensajero {
  readonly modo: ModoWhatsapp;
  // Fuera de producción solo se manda a los números de la lista de pruebas; el resto se omite.
  permiteEnviarA(destino: string): boolean;
  enviarPlantilla(pedido: PedidoDeEnvio): Promise<ResultadoDeEnvio>;
}

// Sin credenciales solo se registra. Con credenciales, el envío real a cualquier número exige WHATSAPP_ENTORNO=produccion.
export function elegirMensajero(e: EntornoWhatsapp, fetchFn: typeof fetch = fetch, baseUrl?: string): Mensajero {
  if (!e.token || !e.phoneNumberId) return new MensajeroDeRegistro();
  const produccion = e.entorno === "produccion";
  return new MensajeroMeta({
    token: e.token,
    phoneNumberId: e.phoneNumberId,
    version: e.versionGraph,
    baseUrl,
    fetchFn,
    modo: produccion ? "conectado" : "solo-pruebas",
    soloA: produccion ? null : e.soloA,
  });
}
