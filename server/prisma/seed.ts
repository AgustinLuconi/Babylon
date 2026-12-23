import { Prisma, PrismaClient } from "@prisma/client";
import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";
import { nivelIdPorNombre } from "../scripts/_nivel";

const prisma = new PrismaClient();

async function main() {
  // El nivel se resuelve antes (nivelIdPorNombre pide el cliente completo; las migraciones ya lo traen) y todo lo demás va en
  // una sola transacción: si algo falla, no quedan datos a medias.
  const nivelId = await nivelIdPorNombre(prisma, "Adults B1");
  await prisma.$transaction((tx) => sembrar(tx, nivelId), { timeout: 30_000 });
}

// `prisma` es acá la transacción.
async function sembrar(prisma: Prisma.TransactionClient, nivelId: string) {
  const hash = (password: string) => bcrypt.hashSync(password, 10);

  const admin = await prisma.usuario.create({
    data: {
      id: randomUUID(),
      nombre: "Silvana Linares",
      email: "admin@babylon.test",
      passwordHash: hash("admin1234"),
      // Ejemplo de cuenta multi-rol: la dueña del instituto también dicta
      // clases. Al loguearse va a tener que elegir con cuál de los dos entra.
      roles: ["admin", "profesor"],
      estado: "activo",
      fechaCreacion: new Date(),
    },
  });

  const secretarioUsuario = await prisma.usuario.create({
    data: {
      id: randomUUID(),
      nombre: "Lucía Peralta",
      email: "secretario@babylon.test",
      passwordHash: hash("secretario1234"),
      roles: ["secretario"],
      estado: "activo",
      fechaCreacion: new Date(),
    },
  });

  const profesorUsuario = await prisma.usuario.create({
    data: {
      id: randomUUID(),
      nombre: "Martín Aristiaran",
      email: "profesor@babylon.test",
      passwordHash: hash("profesor1234"),
      roles: ["profesor"],
      estado: "activo",
      fechaCreacion: new Date(),
    },
  });

  const padreUsuario = await prisma.usuario.create({
    data: {
      id: randomUUID(),
      nombre: "Roberto Rodríguez",
      email: "padre@babylon.test",
      passwordHash: hash("padre1234"),
      roles: ["padre"],
      estado: "activo",
      fechaCreacion: new Date(),
    },
  });

  const profesor = await prisma.profesor.create({
    data: {
      id: randomUUID(),
      nombre: "Martín",
      apellido: "Aristiaran",
      dni: "22222222",
      email: profesorUsuario.email,
      usuarioId: profesorUsuario.id,
    },
  });

  // Silvana también dicta clases (cuenta multi-rol admin+profesor) — su
  // Profesor real, distinto del de Martín, vinculado a su mismo usuarioId.
  await prisma.profesor.create({
    data: {
      id: randomUUID(),
      nombre: "Silvana",
      apellido: "Linares",
      dni: "44444444",
      email: admin.email,
      usuarioId: admin.id,
    },
  });

  const padre = await prisma.padre.create({
    data: {
      id: randomUUID(),
      nombre: "Roberto",
      apellido: "Rodríguez",
      dni: "33333333",
      email: padreUsuario.email,
      usuarioId: padreUsuario.id,
    },
  });

  await prisma.ciclo.create({ data: { id: randomUUID(), anio: 2025, activo: false } });
  const ciclo = await prisma.ciclo.create({ data: { id: randomUUID(), anio: 2026, activo: true } });

  const curso = await prisma.curso.create({
    data: {
      id: randomUUID(),
      nombre: "Adults B1",
      nivelId,
      profesorId: profesor.id,
      cicloId: ciclo.id,
      cupo: 15,
      estado: "activo",
    },
  });

  await prisma.horario.create({
    data: {
      id: randomUUID(),
      cursoId: curso.id,
      diaSemana: "lunes",
      horaInicio: "18:00",
      horaFin: "19:30",
    },
  });

  const fechaInscripcion = new Date();
  const aplicaDescuentoHermanos = false;
  const alumno = await prisma.alumno.create({
    data: {
      id: randomUUID(),
      nombre: "Valentina",
      apellido: "Rodríguez",
      dni: "11111111",
      fechaNacimiento: new Date("2015-03-01"),
      fechaInscripcion,
      estado: "activo",
      padreId: padre.id,
      vinculoResponsable: "padre",
      cursoId: curso.id,
      aplicaDescuentoHermanos,
    },
  });

  await prisma.inscripcion.create({
    data: {
      id: randomUUID(),
      alumnoId: alumno.id,
      cursoId: curso.id,
      cicloId: ciclo.id,
      fecha: fechaInscripcion,
      aplicaDescuentoHermanos,
    },
  });

  await prisma.cuota.create({
    data: {
      id: randomUUID(),
      alumnoId: alumno.id,
      mes: 7,
      anio: 2026,
      montoBase: 20000,
      descuento: 0,
      montoFinal: 20000,
      vencimiento: new Date("2026-07-10"),
      estado: "vencida",
    },
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
