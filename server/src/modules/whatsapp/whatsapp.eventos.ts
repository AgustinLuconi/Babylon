// Anuncios del módulo de WhatsApp (los demás módulos se suscriben sin conocerlo).
export interface EventosWhatsapp {
  // YCloud avisó un cambio en la cuenta de WhatsApp (revisión de Meta, restricción, infracción o baneo). Lleva solo lo que describe
  // el aviso (nunca datos de nadie); lo atiende `notificaciones/` para avisarle al administrador.
  "whatsapp.cuentaAvisada": {
    avisoId: string;
    evento: string | null;
    accountReviewStatus: string | null;
    decision: string | null;
    restricciones: number;
    violationType: string | null;
    banState: string | null;
  };
}
