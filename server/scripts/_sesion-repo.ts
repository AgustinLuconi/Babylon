// cubre: sesiones, usuarios
import { PrismaClient } from "@prisma/client";
import { PrismaSesionRepository } from "../src/modules/usuarios/sesion.repository.prisma";
import type { Sesion } from "../src/modules/usuarios/sesion.entity";
import { ok, si } from "./_check";

const prisma = new PrismaClient();
const repo = new PrismaSesionRepository(prisma);
const U = "prueba-tmp-sesiones";
const OTRO = "prueba-tmp-sesiones-otro";
const MIN = 60_000;
const DIA = 86_400_000;
const ahora = new Date();
const en = (ms: number) => new Date(ahora.getTime() + ms);
let n = 0;
const sesion = (c: Partial<Sesion> = {}): Sesion => ({
  id: `prueba-tmp-s${++n}`, usuarioId: U, dispositivo: "Chrome en Windows", ip: "10.0.0.1",
  creadaEn: ahora, ultimoUsoEn: ahora, expiraEn: en(8 * 3_600_000), cerradaEn: null, ...c,
});
const crearUsuario = (id: string) =>
  prisma.usuario.create({ data: { id, nombre: "Tmp", email: `${id}@x.test`, passwordHash: "x", roles: ["padre"], estado: "activo", fechaCreacion: new Date() } });
const limpiar = () => prisma.usuario.deleteMany({ where: { id: { in: [U, OTRO] } } }); // la cascada borra sus sesiones

(async () => {
  await limpiar(); await crearUsuario(U); await crearUsuario(OTRO);

  const a = await repo.create(sesion());
  ok("crear y leer", (await repo.findById(a.id))?.dispositivo, "Chrome en Windows");

  ok("sesión abierta es válida", si((await repo.buscarValida(a.id, U, ahora)) !== null), "sí");
  ok("la de otra cuenta no vale", si((await repo.buscarValida(a.id, OTRO, ahora)) === null), "sí");
  const vencida = await repo.create(sesion({ expiraEn: en(-MIN) }));
  ok("vencida no vale", si((await repo.buscarValida(vencida.id, U, ahora)) === null), "sí");
  const cerrada = await repo.create(sesion({ cerradaEn: en(-MIN) }));
  ok("cerrada no vale", si((await repo.buscarValida(cerrada.id, U, ahora)) === null), "sí");
  await prisma.usuario.update({ where: { id: U }, data: { estado: "inactivo" } });
  ok("cuenta desactivada con la sesión abierta no vale", si((await repo.buscarValida(a.id, U, ahora)) === null), "sí");
  await prisma.usuario.update({ where: { id: U }, data: { estado: "activo" } });

  ok("uso reciente no escribe", String(await repo.registrarUso(a.id, ahora, en(-5 * MIN))), "false");
  await prisma.sesion.update({ where: { id: a.id }, data: { ultimoUsoEn: en(-6 * MIN) } });
  const escrituras = await Promise.all(Array.from({ length: 10 }, () => repo.registrarUso(a.id, ahora, en(-5 * MIN))));
  ok("10 pedidos a la vez con el uso vencido: escrituras", escrituras.filter(Boolean).length, 1);
  await prisma.sesion.update({ where: { id: a.id }, data: { ultimoUsoEn: en(-3_600_000) } });
  await repo.tocar(a.id, ahora);
  ok("tocar deja la hora actual", si(Math.abs((await repo.findById(a.id))!.ultimoUsoEn.getTime() - ahora.getTime()) < 1000), "sí");

  ok("activas (excluye vencida y cerrada)", (await repo.findActivasByUsuario(U, ahora)).map((s) => s.id).join(), a.id);
  const b = await repo.create(sesion({ creadaEn: en(MIN) }));
  ok("activas, más reciente primero", (await repo.findActivasByUsuario(U, ahora)).map((s) => s.id).join(), `${b.id},${a.id}`);

  ok("cerrar la propia", String(await repo.cerrar(b.id, U, ahora)), "true");
  ok("cerrar otra vez", String(await repo.cerrar(b.id, U, ahora)), "false");
  ok("cerrar la de otra cuenta", String(await repo.cerrar(a.id, OTRO, ahora)), "false");
  ok("la ajena sigue abierta", si((await repo.buscarValida(a.id, U, ahora)) !== null), "sí");

  const c = await repo.create(sesion());
  const d = await repo.create(sesion());
  ok("cerrarTodas menos una: cantidad", await repo.cerrarTodas(U, ahora, c.id), 2); // a y d
  ok("la exceptuada sigue abierta", si((await repo.buscarValida(c.id, U, ahora)) !== null), "sí");
  ok("la otra quedó cerrada", si((await repo.buscarValida(d.id, U, ahora)) === null), "sí");

  const viejaCerrada = await repo.create(sesion({ cerradaEn: en(-91 * DIA), expiraEn: en(-90 * DIA) }));
  const viejaVencida = await repo.create(sesion({ expiraEn: en(-91 * DIA) }));
  const recienteCerrada = await repo.create(sesion({ cerradaEn: en(-89 * DIA), expiraEn: en(DIA) }));
  const recienteVencida = await repo.create(sesion({ expiraEn: en(-89 * DIA) }));
  ok("depurar: cantidad borrada", await repo.depurarTerminadasAntesDe(en(-90 * DIA)), 2);
  ok("hace 91 días cerrada: borrada", si((await repo.findById(viejaCerrada.id)) === null), "sí");
  ok("hace 91 días vencida: borrada", si((await repo.findById(viejaVencida.id)) === null), "sí");
  ok("hace 89 días cerrada: se conserva", si((await repo.findById(recienteCerrada.id)) !== null), "sí");
  ok("hace 89 días vencida: se conserva", si((await repo.findById(recienteVencida.id)) !== null), "sí");
  ok("activa: se conserva", si((await repo.findById(c.id)) !== null), "sí");

  await repo.create(sesion({ usuarioId: OTRO }));
  await prisma.usuario.delete({ where: { id: OTRO } });
  ok("borrar la cuenta borra sus sesiones", await prisma.sesion.count({ where: { usuarioId: OTRO } }), 0);

  await limpiar();
  ok("limpieza", await prisma.sesion.count({ where: { id: { startsWith: "prueba-tmp-s" } } }), 0);
  await prisma.$disconnect();
  process.exit(0);
})();
