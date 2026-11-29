// cubre: usuarios, sesiones, profesores
import bcrypt from "bcrypt";
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { PrismaProfesorRepository } from "../src/modules/profesores/profesor.repository.prisma";
import { PrismaSesionRepository } from "../src/modules/usuarios/sesion.repository.prisma";
import { PrismaUsuarioRepository } from "../src/modules/usuarios/usuario.repository.prisma";
import { UsuarioService } from "../src/modules/usuarios/usuario.service";
import { ok, si } from "./_check";

const prisma = new PrismaClient();
const U = "prueba-tmp-menores";
const EMAIL = "prueba-tmp-menores@x.test";
const ctx = { dispositivo: "x", ip: null };
const sesionRepo = new PrismaSesionRepository(prisma);
const servicio = new UsuarioService(new PrismaUsuarioRepository(prisma), sesionRepo, new PrismaProfesorRepository(prisma), {} as never, {} as never, {} as never, new PrismaUnitOfWork(prisma));
const abiertas = () => prisma.sesion.findMany({ where: { usuarioId: U, cerradaEn: null, expiraEn: { gt: new Date() } }, orderBy: { ultimoUsoEn: "asc" } });
const MIN = 60_000;

(async () => {
  await prisma.usuario.deleteMany({ where: { id: U } });
  await prisma.usuario.create({ data: { id: U, nombre: "Tmp", email: EMAIL, passwordHash: await bcrypt.hash("ClaveVieja1234", 10), roles: ["padre"], estado: "activo", fechaCreacion: new Date() } });
  const nueva = (id: string, haceMin: number, extra: Record<string, unknown> = {}) =>
    prisma.sesion.create({ data: { id, usuarioId: U, dispositivo: "x", ip: null, creadaEn: new Date(Date.now() - haceMin * MIN), ultimoUsoEn: new Date(Date.now() - haceMin * MIN), expiraEn: new Date(Date.now() + 3_600_000), ...extra } });

  // F) tope de sesiones abiertas por cuenta: al llegar al tope se cierra la menos usada
  for (let i = 1; i <= 10; i++) await nueva(`prueba-tmp-m${i}`, 100 - i); // m1 es la menos usada
  await servicio.autenticar({ email: EMAIL, password: "ClaveVieja1234" }, ctx);
  const ab = await abiertas();
  ok("F: sesiones abiertas tras el login número 11", ab.length, 10);
  ok("F: se cerró la menos usada", si((await prisma.sesion.findUniqueOrThrow({ where: { id: "prueba-tmp-m1" } })).cerradaEn !== null), "sí");
  ok("F: la segunda menos usada sigue abierta", si(ab.some((s) => s.id === "prueba-tmp-m2")), "sí");

  // G) los métodos del repositorio respetan la transacción que se les pasa
  await prisma.$transaction(async (tx) => {
    await sesionRepo.create({ id: "prueba-tmp-g1", usuarioId: U, dispositivo: "x", ip: null, creadaEn: new Date(), ultimoUsoEn: new Date(Date.now() - 10 * MIN), expiraEn: new Date(Date.now() + 3_600_000), cerradaEn: null }, tx);
    ok("G: buscarValida ve la sesión de la transacción", si((await sesionRepo.buscarValida("prueba-tmp-g1", U, new Date(), tx)) !== null), "sí");
    ok("G: registrarUso dentro de la transacción", String(await sesionRepo.registrarUso("prueba-tmp-g1", new Date(), new Date(Date.now() - 5 * MIN), tx)), "true");
    await sesionRepo.tocar("prueba-tmp-g1", new Date(), tx);
    await sesionRepo.create({ id: "prueba-tmp-g2", usuarioId: U, dispositivo: "x", ip: null, creadaEn: new Date(), ultimoUsoEn: new Date(), expiraEn: new Date(Date.now() - 200 * 86_400_000), cerradaEn: null }, tx);
    ok("G: depurar dentro de la transacción", await sesionRepo.depurarTerminadasAntesDe(new Date(Date.now() - 90 * 86_400_000), tx), 1);
  });

  await prisma.usuario.deleteMany({ where: { id: U } });
  ok("limpieza", await prisma.sesion.count({ where: { id: { startsWith: "prueba-tmp-m" } } }) + (await prisma.sesion.count({ where: { id: "prueba-tmp-g1" } })), 0);
  await prisma.$disconnect();
  process.exit(0);
})();
