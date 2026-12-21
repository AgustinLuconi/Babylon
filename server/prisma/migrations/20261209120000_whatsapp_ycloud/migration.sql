-- WhatsApp por YCloud: el id del mensaje ya no es de Meta, precio por envío, pausa por falta de saldo, bandeja del webhook
-- y registro de mensajes entrantes, ecos y salientes de texto libre.
ALTER TYPE "TipoNotificacion" ADD VALUE 'whatsapp_sin_saldo';

ALTER TABLE "EnvioWhatsapp" RENAME COLUMN "mensajeIdMeta" TO "mensajeIdProveedor";
ALTER INDEX "EnvioWhatsapp_mensajeIdMeta_key" RENAME TO "EnvioWhatsapp_mensajeIdProveedor_key";
ALTER TABLE "EnvioWhatsapp" ADD COLUMN "precio" DOUBLE PRECISION,
ADD COLUMN "moneda" TEXT,
ADD COLUMN "categoriaDePrecio" TEXT;

ALTER TABLE "Configuracion" ADD COLUMN "whatsappSinSaldoDesde" TIMESTAMP(3);

CREATE TABLE "EventoWhatsapp" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "cuerpo" JSONB NOT NULL,
    "recibidoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "procesadoEn" TIMESTAMP(3),
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "EventoWhatsapp_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "EventoWhatsapp_procesadoEn_recibidoEn_idx" ON "EventoWhatsapp"("procesadoEn", "recibidoEn");

CREATE TABLE "MensajeWhatsapp" (
    "id" TEXT NOT NULL,
    "direccion" TEXT NOT NULL,
    "telefono" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "texto" TEXT,
    "momento" TIMESTAMP(3) NOT NULL,
    "estado" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MensajeWhatsapp_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MensajeWhatsapp_telefono_direccion_momento_idx" ON "MensajeWhatsapp"("telefono", "direccion", "momento");
