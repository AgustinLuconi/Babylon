// Lo que se lee del entorno (variables WHATSAPP_*). Nada de esto se guarda en la base ni se manda a las pantallas.
export interface EntornoWhatsapp {
  token?: string;
  phoneNumberId?: string;
  // Solo `produccion` manda de verdad a cualquier número; cualquier otro valor (o ninguno) limita el envío a `soloA`.
  entorno?: string;
  soloA: string[];
  appSecret?: string;
  verifyToken?: string;
  versionGraph: string;
}

// Versión de la Graph API: la vigente al implementar; se cambia sin tocar código con WHATSAPP_GRAPH_VERSION.
export const VERSION_GRAPH_POR_DEFECTO = "v26.0";

const sinVacios = (v: string | undefined): string | undefined => (v && v.trim() !== "" ? v.trim() : undefined);

export function leerEntorno(env: NodeJS.ProcessEnv = process.env): EntornoWhatsapp {
  return {
    token: sinVacios(env.WHATSAPP_TOKEN),
    phoneNumberId: sinVacios(env.WHATSAPP_PHONE_NUMBER_ID),
    entorno: sinVacios(env.WHATSAPP_ENTORNO),
    soloA: (env.WHATSAPP_SOLO_A ?? "").split(",").map((n) => n.trim()).filter((n) => n !== ""),
    appSecret: sinVacios(env.WHATSAPP_APP_SECRET),
    verifyToken: sinVacios(env.WHATSAPP_VERIFY_TOKEN),
    versionGraph: sinVacios(env.WHATSAPP_GRAPH_VERSION) ?? VERSION_GRAPH_POR_DEFECTO,
  };
}
