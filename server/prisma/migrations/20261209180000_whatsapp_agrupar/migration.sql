-- Un mensaje por familia: los avisos de hermanos (misma regla) salen juntos; el que no lleva el id de YCloud apunta al que sí.
ALTER TABLE "EnvioWhatsapp" ADD COLUMN "agrupadoCon" TEXT;
CREATE INDEX "EnvioWhatsapp_agrupadoCon_idx" ON "EnvioWhatsapp"("agrupadoCon");
