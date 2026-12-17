// El texto que la app y los avisos por Telegram le dicen a la familia sobre cómo se paga. Server y client no comparten código:
// `server/src/core/mediosDePago.ts` tiene la misma frase y `server/tests/medios-de-pago.test.ts` comprueba que sean idénticas.
export const TEXTO_MEDIOS_DE_PAGO = "El pago se realiza directamente en el instituto. Aceptamos efectivo, transferencia y Mercado Pago.";
