-- CreateTable
CREATE TABLE "ConversacionAgente" (
    "id" TEXT NOT NULL,
    "canal" TEXT NOT NULL,
    "usuarioId" TEXT,
    "telefono" TEXT,
    "rol" "Rol" NOT NULL,
    "claves" JSONB NOT NULL DEFAULT '[]',
    "creadaEn" TIMESTAMP(3) NOT NULL,
    "ultimoMensajeEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversacionAgente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MensajeAgente" (
    "id" TEXT NOT NULL,
    "orden" SERIAL NOT NULL,
    "conversacionId" TEXT NOT NULL,
    "autor" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "modelo" TEXT,
    "creadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MensajeAgente_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsoHerramientaAgente" (
    "id" TEXT NOT NULL,
    "conversacionId" TEXT NOT NULL,
    "usuarioId" TEXT,
    "telefono" TEXT,
    "rol" "Rol" NOT NULL,
    "canal" TEXT NOT NULL,
    "herramienta" TEXT NOT NULL,
    "argumentos" JSONB NOT NULL,
    "resultado" TEXT NOT NULL,
    "detalle" TEXT,
    "duracionMs" INTEGER NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UsoHerramientaAgente_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ConversacionAgente_usuarioId_ultimoMensajeEn_idx" ON "ConversacionAgente"("usuarioId", "ultimoMensajeEn");

-- CreateIndex
CREATE INDEX "ConversacionAgente_ultimoMensajeEn_idx" ON "ConversacionAgente"("ultimoMensajeEn");

-- CreateIndex
CREATE INDEX "MensajeAgente_conversacionId_orden_idx" ON "MensajeAgente"("conversacionId", "orden");

-- CreateIndex
CREATE INDEX "UsoHerramientaAgente_creadoEn_idx" ON "UsoHerramientaAgente"("creadoEn");

-- CreateIndex
CREATE INDEX "UsoHerramientaAgente_usuarioId_idx" ON "UsoHerramientaAgente"("usuarioId");

-- AddForeignKey
ALTER TABLE "MensajeAgente" ADD CONSTRAINT "MensajeAgente_conversacionId_fkey" FOREIGN KEY ("conversacionId") REFERENCES "ConversacionAgente"("id") ON DELETE CASCADE ON UPDATE CASCADE;
