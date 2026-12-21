import type { TonoNotificacion } from "./notificacion.entity";
import type { AvisoDeCuentaDeWhatsapp } from "./notificacion.criterios";

// Qué le dice al administrador un aviso de YCloud sobre la cuenta de WhatsApp. null: no merece un aviso (por ejemplo, una revisión
// que solo informa que sigue pendiente). Pura, con su tabla en `server/tests/notificacion-cuenta.test.ts`.
export function textoDeAvisoDeCuenta(a: AvisoDeCuentaDeWhatsapp): { tono: TonoNotificacion; texto: string } | null {
  if (a.decision === "APPROVED") return { tono: "info", texto: "Meta aprobó la cuenta de WhatsApp. Ya se pueden enviar los avisos a las familias." };
  if (a.decision === "REJECTED") return { tono: "danger", texto: "Meta rechazó la revisión de la cuenta de WhatsApp: los avisos a las familias no se van a poder enviar. Revisalo en la consola de YCloud." };
  if (a.evento === "DISABLED_UPDATE") {
    return a.banState === "REINSTATE"
      ? { tono: "info", texto: "Meta restableció la cuenta de WhatsApp." }
      : { tono: "danger", texto: "Meta deshabilitó la cuenta de WhatsApp: no se pueden enviar mensajes. Revisalo en la consola de YCloud." };
  }
  if (a.evento === "ACCOUNT_RESTRICTION") {
    const cuantas = a.restricciones === 1 ? "una restricción" : `${a.restricciones} restricciones`;
    return { tono: "danger", texto: `Meta restringió la cuenta de WhatsApp (${a.restricciones > 0 ? cuantas : "sin detalle"}). Mirá el estado en Configuración → Automatizaciones.` };
  }
  if (a.evento === "ACCOUNT_VIOLATION") return { tono: "danger", texto: "Meta informó una infracción en la cuenta de WhatsApp. Mirá el estado en Configuración → Automatizaciones." };
  return null;
}
