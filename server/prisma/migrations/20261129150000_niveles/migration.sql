-- Niveles gestionables desde la aplicación: la lista fija NivelCurso pasa a ser una tabla (Nivel) y cada curso apunta a un
-- nivel (Curso.nivelId). Los seis niveles de antes se conservan como las primeras filas y cada curso conserva el suyo.

-- CreateTable
CREATE TABLE "Nivel" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "Nivel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Nivel_nombre_key" ON "Nivel"("nombre");

-- Los seis niveles iniciales (en cualquier base, también en una vacía): los colores son los de las familias de antes.
INSERT INTO "Nivel" ("id", "nombre", "color", "orden", "activo") VALUES
    (gen_random_uuid()::text, 'Kids', 'celeste', 1, true),
    (gen_random_uuid()::text, 'Teens A1', 'violeta', 2, true),
    (gen_random_uuid()::text, 'Teens A2', 'violeta', 3, true),
    (gen_random_uuid()::text, 'Adults B1', 'naranja', 4, true),
    (gen_random_uuid()::text, 'Adults B2', 'naranja', 5, true),
    (gen_random_uuid()::text, 'Cambridge Prep', 'ambar', 6, true);

-- AlterTable: primero nulo, se rellena y recién después se vuelve obligatorio.
ALTER TABLE "Curso" ADD COLUMN "nivelId" TEXT;

UPDATE "Curso" c
SET "nivelId" = n."id"
FROM "Nivel" n
WHERE n."nombre" = CASE c."nivel"::text
    WHEN 'kids' THEN 'Kids'
    WHEN 'teens_a1' THEN 'Teens A1'
    WHEN 'teens_a2' THEN 'Teens A2'
    WHEN 'adults_b1' THEN 'Adults B1'
    WHEN 'adults_b2' THEN 'Adults B2'
    WHEN 'cambridge_prep' THEN 'Cambridge Prep'
END;

-- Si algún curso quedó sin nivel, la migración entera se deshace (nada a medias).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM "Curso" WHERE "nivelId" IS NULL) THEN
        RAISE EXCEPTION 'Niveles: hay cursos que quedaron sin nivel después de la migración';
    END IF;
END $$;

ALTER TABLE "Curso" ALTER COLUMN "nivelId" SET NOT NULL;

-- AddForeignKey
ALTER TABLE "Curso" ADD CONSTRAINT "Curso_nivelId_fkey" FOREIGN KEY ("nivelId") REFERENCES "Nivel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ya no hace falta la lista fija.
ALTER TABLE "Curso" DROP COLUMN "nivel";
DROP TYPE "NivelCurso";
