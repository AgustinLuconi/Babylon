-- Tipo de contenido del archivo subido (formulario de inscripción y copia de DNI). La clave del archivo en disco va en "urlArchivo".
ALTER TABLE "Documento" ADD COLUMN "tipoArchivo" TEXT;
