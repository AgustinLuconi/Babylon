-- AlterTable
ALTER TABLE "Automatizacion" ADD COLUMN     "avisarPorWhatsapp" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "diasEntreAvisos" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "maximoDeRecordatorios" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "recordarCadaDias" INTEGER;

-- AlterTable
ALTER TABLE "Configuracion" ADD COLUMN     "whatsappActivadoDesde" TIMESTAMP(3),
ADD COLUMN     "whatsappHoraDesde" INTEGER NOT NULL DEFAULT 9,
ADD COLUMN     "whatsappHoraHasta" INTEGER NOT NULL DEFAULT 20;

-- CreateTable
CREATE TABLE "EnvioWhatsapp" (
    "id" TEXT NOT NULL,
    "alertaId" TEXT NOT NULL,
    "numero" INTEGER NOT NULL DEFAULT 0,
    "regla" TEXT NOT NULL,
    "alumnoId" TEXT NOT NULL,
    "padreId" TEXT,
    "telefono" TEXT,
    "plantilla" TEXT NOT NULL,
    "parametros" JSONB NOT NULL,
    "estado" TEXT NOT NULL,
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "proximoIntentoEn" TIMESTAMP(3) NOT NULL,
    "mensajeIdMeta" TEXT,
    "detalle" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviadoEn" TIMESTAMP(3),

    CONSTRAINT "EnvioWhatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EnvioWhatsapp_mensajeIdMeta_key" ON "EnvioWhatsapp"("mensajeIdMeta");

-- CreateIndex
CREATE INDEX "EnvioWhatsapp_estado_proximoIntentoEn_idx" ON "EnvioWhatsapp"("estado", "proximoIntentoEn");

-- CreateIndex
CREATE UNIQUE INDEX "EnvioWhatsapp_alertaId_numero_key" ON "EnvioWhatsapp"("alertaId", "numero");

-- AddForeignKey
ALTER TABLE "EnvioWhatsapp" ADD CONSTRAINT "EnvioWhatsapp_alertaId_fkey" FOREIGN KEY ("alertaId") REFERENCES "AlertaAutomatica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
