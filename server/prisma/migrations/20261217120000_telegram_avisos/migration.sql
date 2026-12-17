-- AlterTable
ALTER TABLE "Automatizacion" ADD COLUMN "avisarPorTelegram" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "PreferenciaTelegram" (
    "usuarioId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,

    CONSTRAINT "PreferenciaTelegram_pkey" PRIMARY KEY ("usuarioId","tipo")
);

-- CreateTable
CREATE TABLE "EnvioTelegram" (
    "id" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "alertaId" TEXT,
    "evaluacionId" TEXT,
    "usuarioId" TEXT NOT NULL,
    "alumnoId" TEXT NOT NULL,
    "nivel" INTEGER NOT NULL DEFAULT 0,
    "estado" TEXT NOT NULL,
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "proximoIntentoEn" TIMESTAMP(3) NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL,
    "enviadoEn" TIMESTAMP(3),
    "detalle" TEXT,
    "agrupadoCon" TEXT,

    CONSTRAINT "EnvioTelegram_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EnvioTelegram_clave_key" ON "EnvioTelegram"("clave");

-- CreateIndex
CREATE INDEX "EnvioTelegram_estado_proximoIntentoEn_idx" ON "EnvioTelegram"("estado", "proximoIntentoEn");

-- CreateIndex
CREATE INDEX "EnvioTelegram_usuarioId_tipo_estado_idx" ON "EnvioTelegram"("usuarioId", "tipo", "estado");

-- AddForeignKey
ALTER TABLE "PreferenciaTelegram" ADD CONSTRAINT "PreferenciaTelegram_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvioTelegram" ADD CONSTRAINT "EnvioTelegram_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
