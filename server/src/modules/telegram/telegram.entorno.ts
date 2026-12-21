import { z } from "zod";

// Lo que se lee del entorno (variables TELEGRAM_*). Nada de esto se guarda en la base ni se manda a las pantallas.
export interface EntornoTelegram {
  // Token del bot (lo da BotFather). Va dentro de la dirección de cada llamada: nunca se registra.
  token?: string;
  // Nombre de usuario del bot (termina en "bot"), para armar el enlace t.me/<bot>?start=<código>.
  usuarioDelBot?: string;
  // Cómo se reciben los mensajes: "polling" (desarrollo) o "webhook" (VPS). Vacío = el bot no recibe ni manda nada.
  modo?: "polling" | "webhook";
  // Secreto que Telegram manda en X-Telegram-Bot-Api-Secret-Token (solo con modo webhook).
  secretoWebhook?: string;
  // Dirección pública de la app (https), para el botón «Ver en la app» de los avisos. Sin ella los avisos van sin botón.
  urlApp?: string;
  // SOLO DESARROLLO: manda los avisos a cualquier hora, ignorando la franja. Prohibido con NODE_ENV=production.
  ignorarFranja: boolean;
}

const opcional = z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined), z.string().optional());

// Formatos de la documentación de la Bot API: el token es "<número>:<texto>" (ej. 123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11), el
// nombre del bot tiene de 5 a 32 caracteres latinos, números o guion bajo y termina en "bot", y el secreto del webhook de 1 a 256
// caracteres A-Z, a-z, 0-9, _ y -.
const esquema = z
  .object({
    TELEGRAM_BOT_TOKEN: opcional.refine((v) => v === undefined || /^\d+:[A-Za-z0-9_-]+$/.test(v), "no tiene la forma <número>:<texto> que da BotFather"),
    TELEGRAM_BOT_USUARIO: opcional.refine((v) => v === undefined || /^[A-Za-z0-9_]{2,29}bot$/i.test(v.replace(/^@/, "")), "tiene que ser el nombre de usuario del bot (termina en «bot»), sin la dirección"),
    TELEGRAM_MODO: opcional.refine((v) => v === undefined || v === "polling" || v === "webhook", 'tiene que ser "polling" o "webhook"'),
    TELEGRAM_URL_APP: opcional.refine((v) => v === undefined || /^https:\/\/[^\s/]+(\/[^\s?#]*)?$/.test(v), "tiene que ser una dirección https pública, sin parámetros (ej. https://babylon.ejemplo.com)"),
    TELEGRAM_IGNORAR_FRANJA: opcional.refine((v) => v === undefined || v === "si" || v === "no", 'tiene que ser "si" o "no"'),
    NODE_ENV: opcional,
    TELEGRAM_WEBHOOK_SECRET: opcional.refine((v) => v === undefined || /^[A-Za-z0-9_-]{1,256}$/.test(v), "tiene que tener de 1 a 256 caracteres A-Z, a-z, 0-9, _ o -"),
  })
  .superRefine((e, ctx) => {
    if (e.TELEGRAM_IGNORAR_FRANJA === "si" && e.NODE_ENV === "production") {
      ctx.addIssue({ code: "custom", path: ["TELEGRAM_IGNORAR_FRANJA"], message: "es solo para desarrollo: no se puede usar con NODE_ENV=production" });
    }
    if (e.TELEGRAM_MODO !== undefined && (e.TELEGRAM_BOT_TOKEN === undefined || e.TELEGRAM_BOT_USUARIO === undefined)) {
      ctx.addIssue({ code: "custom", path: ["TELEGRAM_MODO"], message: "con TELEGRAM_MODO hacen falta TELEGRAM_BOT_TOKEN y TELEGRAM_BOT_USUARIO" });
    }
    if (e.TELEGRAM_MODO === "webhook" && e.TELEGRAM_WEBHOOK_SECRET === undefined) {
      ctx.addIssue({ code: "custom", path: ["TELEGRAM_WEBHOOK_SECRET"], message: "el modo webhook necesita TELEGRAM_WEBHOOK_SECRET" });
    }
  });

// Falla al arrancar si algo está mal cargado, con el nombre de la variable y nunca con su valor (el token es un secreto).
export function leerEntornoTelegram(env: NodeJS.ProcessEnv = process.env): EntornoTelegram {
  const r = esquema.safeParse(env);
  if (!r.success) {
    const detalle = r.error.issues.map((i) => `${i.path.join(".") || "TELEGRAM"}: ${i.message}`).join("; ");
    throw new Error(`Configuración de Telegram inválida. ${detalle}`);
  }
  const e = r.data;
  return {
    token: e.TELEGRAM_BOT_TOKEN,
    usuarioDelBot: e.TELEGRAM_BOT_USUARIO?.replace(/^@/, ""),
    modo: e.TELEGRAM_MODO as EntornoTelegram["modo"],
    secretoWebhook: e.TELEGRAM_WEBHOOK_SECRET,
    urlApp: e.TELEGRAM_URL_APP?.replace(/\/$/, ""),
    ignorarFranja: e.TELEGRAM_IGNORAR_FRANJA === "si",
  };
}
