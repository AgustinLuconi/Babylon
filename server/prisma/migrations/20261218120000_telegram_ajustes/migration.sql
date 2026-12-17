-- Ajustes de los avisos por Telegram que edita el administrador: franja horaria (hora de Argentina) y días mínimos entre avisos del mismo caso.
ALTER TABLE "Configuracion"
  ADD COLUMN "telegramHoraDesde" INTEGER NOT NULL DEFAULT 9,
  ADD COLUMN "telegramHoraHasta" INTEGER NOT NULL DEFAULT 20,
  ADD COLUMN "telegramDiasEntreAvisos" INTEGER NOT NULL DEFAULT 7;
