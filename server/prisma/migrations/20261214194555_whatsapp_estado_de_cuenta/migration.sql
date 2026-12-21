-- CreateTable
CREATE TABLE "EventoDeCuentaWhatsapp" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "evento" TEXT,
    "accountReviewStatus" TEXT,
    "decision" TEXT,
    "restricciones" JSONB NOT NULL DEFAULT '[]',
    "violationType" TEXT,
    "banState" TEXT,
    "banDate" TEXT,
    "momento" TIMESTAMP(3) NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventoDeCuentaWhatsapp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EventoDeCuentaWhatsapp_momento_idx" ON "EventoDeCuentaWhatsapp"("momento");
