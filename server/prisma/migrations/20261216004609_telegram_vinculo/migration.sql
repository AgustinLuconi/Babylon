-- CreateTable
CREATE TABLE "VinculoTelegram" (
    "usuarioId" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "rolActivo" "Rol",
    "bloqueado" BOOLEAN NOT NULL DEFAULT false,
    "creadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VinculoTelegram_pkey" PRIMARY KEY ("usuarioId")
);

-- CreateTable
CREATE TABLE "CodigoTelegram" (
    "id" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "usuarioId" TEXT NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL,
    "venceEn" TIMESTAMP(3) NOT NULL,
    "usadoEn" TIMESTAMP(3),
    "chatId" TEXT,

    CONSTRAINT "CodigoTelegram_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VinculoTelegram_chatId_key" ON "VinculoTelegram"("chatId");

-- CreateIndex
CREATE UNIQUE INDEX "CodigoTelegram_hash_key" ON "CodigoTelegram"("hash");

-- CreateIndex
CREATE INDEX "CodigoTelegram_usuarioId_idx" ON "CodigoTelegram"("usuarioId");

-- AddForeignKey
ALTER TABLE "VinculoTelegram" ADD CONSTRAINT "VinculoTelegram_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodigoTelegram" ADD CONSTRAINT "CodigoTelegram_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
