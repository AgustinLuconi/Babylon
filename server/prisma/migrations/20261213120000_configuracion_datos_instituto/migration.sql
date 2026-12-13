-- Datos de contacto del instituto (los contesta el asistente de IA y los edita el administrador). Sin cargar = NULL.
ALTER TABLE "Configuracion" ADD COLUMN "institutoDireccion" TEXT,
ADD COLUMN "institutoTelefono" TEXT,
ADD COLUMN "institutoHorario" TEXT,
ADD COLUMN "institutoEmail" TEXT;
