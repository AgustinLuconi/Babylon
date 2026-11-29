// cubre: sesiones, usuarios
import { PrismaClient } from "@prisma/client";
import { container } from "../src/container";
import { msHastaProximaCorrida } from "../src/core/tareaDiaria";
import { ok, si } from "./_check";

const prisma = new PrismaClient();
const U = "prueba-tmp-depuracion";
const DIA = 86_400_000;
const ahora = new Date();
const en = (ms: number) => new Date(ahora.getTime() + ms);
const min = (iso: string) => Math.round(msHastaProximaCorrida(new Date(iso)) / 60_000);

(async () => {
  // La hora de corrida es las 03:00 de Argentina (UTC-3), sin importar la zona del servidor.
  ok("00:00 AR", min("2026-10-01T03:00:00Z"), 180);
  ok("02:59 AR", min("2026-10-01T05:59:00Z"), 1);
  ok("03:00 AR (ya pasó: mañana)", min("2026-10-01T06:00:00Z"), 1440);
  ok("15:30 AR", min("2026-10-01T18:30:00Z"), 690);

  await prisma.usuario.deleteMany({ where: { id: U } });
  await prisma.usuario.create({ data: { id: U, nombre: "Tmp", email: `${U}@x.test`, passwordHash: "x", roles: ["padre"], estado: "activo", fechaCreacion: new Date() } });
  const sesion = (id: string, c: Record<string, unknown>) =>
    prisma.sesion.create({ data: { id: `prueba-tmp-d-${id}`, usuarioId: U, dispositivo: "x", ip: null, creadaEn: ahora, ultimoUsoEn: ahora, expiraEn: en(DIA), cerradaEn: null, ...c } });
  await sesion("cerrada91", { cerradaEn: en(-91 * DIA), expiraEn: en(-90 * DIA) });
  await sesion("vencida91", { expiraEn: en(-91 * DIA) });
  await sesion("cerrada89", { cerradaEn: en(-89 * DIA) });
  await sesion("vencida89", { expiraEn: en(-89 * DIA) });
  await sesion("activa", {});
  await sesion("activa-vieja", { creadaEn: en(-200 * DIA), expiraEn: en(DIA) }); // inicio viejo pero sigue abierta

  const borradas = await container.usuarioService.depurarSesionesTerminadas(ahora);
  ok("sesiones borradas", borradas, 2);
  const existe = async (id: string) => (await prisma.sesion.count({ where: { id: `prueba-tmp-d-${id}` } })) === 1;
  ok("cerrada hace 91 días: borrada", si(!(await existe("cerrada91"))), "sí");
  ok("vencida hace 91 días: borrada", si(!(await existe("vencida91"))), "sí");
  ok("cerrada hace 89 días: se conserva", si(await existe("cerrada89")), "sí");
  ok("vencida hace 89 días: se conserva", si(await existe("vencida89")), "sí");
  ok("activa: se conserva", si(await existe("activa")), "sí");
  ok("activa con inicio viejo: se conserva", si(await existe("activa-vieja")), "sí");

  await prisma.usuario.deleteMany({ where: { id: U } });
  await prisma.$disconnect();
  process.exit(0);
})();
