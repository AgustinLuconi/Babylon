import { z } from "zod";

// Lo que se lee del entorno (variables YCLOUD_* y WHATSAPP_*). Nada de esto se guarda en la base ni se manda a las pantallas.
export interface EntornoWhatsapp {
  // Clave de la API de YCloud. Sin ella el sistema no manda nada: solo registra lo que mandaría.
  apiKey?: string;
  // Número del instituto conectado a YCloud, en E.164 (+549…): es el remitente de cada envío.
  remitente?: string;
  // Secreto de firma del webhook (el `whsec_…` que da YCloud al crear el endpoint). Sin él, el webhook rechaza todo.
  secretoWebhook?: string;
  // Solo `produccion` manda de verdad a cualquier número; cualquier otro valor (o ninguno) limita el envío a `soloA`.
  entorno?: string;
  // Números de prueba en el formato de WhatsApp (549 + 10 dígitos, sin +).
  soloA: string[];
}

// Un texto vacío o de puros espacios cuenta como "no vino".
const opcional = z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined), z.string().optional());

const esquema = z
  .object({
    YCLOUD_API_KEY: opcional,
    YCLOUD_NUMERO_REMITENTE: opcional.refine((v) => v === undefined || /^\+\d{8,15}$/.test(v), "debe estar en formato E.164, por ejemplo +5493584123456"),
    YCLOUD_WEBHOOK_SECRET: opcional,
    WHATSAPP_ENTORNO: opcional,
    WHATSAPP_SOLO_A: opcional.transform((v, ctx) => {
      const numeros = (v ?? "").split(",").map((n) => n.trim()).filter((n) => n !== "");
      for (const n of numeros) {
        if (!/^549\d{10}$/.test(n)) ctx.addIssue({ code: "custom", message: `"${n}" no es un celular argentino en formato 549 + 10 dígitos (sin + ni espacios)` });
      }
      return numeros;
    }),
  })
  .superRefine((e, ctx) => {
    // Con una sola de las dos credenciales el sistema no puede mandar: mejor no arrancar que creer que está conectado.
    if ((e.YCLOUD_API_KEY === undefined) !== (e.YCLOUD_NUMERO_REMITENTE === undefined)) {
      ctx.addIssue({ code: "custom", path: ["YCLOUD_NUMERO_REMITENTE"], message: "YCLOUD_API_KEY y YCLOUD_NUMERO_REMITENTE van juntas: cargá las dos o ninguna" });
    }
  });

// Falla al arrancar si algo está mal cargado, con el nombre de la variable y nunca con su valor (puede ser un secreto).
export function leerEntorno(env: NodeJS.ProcessEnv = process.env): EntornoWhatsapp {
  const r = esquema.safeParse(env);
  if (!r.success) {
    const detalle = r.error.issues.map((i) => `${i.path.join(".") || "WHATSAPP"}: ${i.message}`).join("; ");
    throw new Error(`Configuración de WhatsApp inválida. ${detalle}`);
  }
  const e = r.data;
  return {
    apiKey: e.YCLOUD_API_KEY,
    remitente: e.YCLOUD_NUMERO_REMITENTE,
    secretoWebhook: e.YCLOUD_WEBHOOK_SECRET,
    entorno: e.WHATSAPP_ENTORNO,
    soloA: e.WHATSAPP_SOLO_A,
  };
}
