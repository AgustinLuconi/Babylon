-- CreateTable
CREATE TABLE "PropuestaDeAccion" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "rol" "Rol" NOT NULL,
    "canal" TEXT NOT NULL,
    "conversacionId" TEXT,
    "datos" JSONB NOT NULL,
    "resumen" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "creadaEn" TIMESTAMP(3) NOT NULL,
    "venceEn" TIMESTAMP(3) NOT NULL,
    "tomadaEn" TIMESTAMP(3),
    "resueltaEn" TIMESTAMP(3),
    "detalle" TEXT,
    "mensajeTelegramId" INTEGER,

    CONSTRAINT "PropuestaDeAccion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PropuestaDeAccion_usuarioId_estado_idx" ON "PropuestaDeAccion"("usuarioId", "estado");

-- CreateIndex
CREATE INDEX "PropuestaDeAccion_estado_venceEn_idx" ON "PropuestaDeAccion"("estado", "venceEn");
