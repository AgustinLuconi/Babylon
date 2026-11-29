// cubre: sesiones
import { PrismaClient } from "@prisma/client";
import { PrismaSesionRepository } from "../src/modules/usuarios/sesion.repository.prisma";
import { crearValidadorDeSesion } from "../src/modules/usuarios/sesion.validador";
import { MIN_ENTRE_REGISTROS_DE_USO_MS } from "../src/modules/usuarios/sesion.entity";
import { ok, si } from "./_check";

const prisma = new PrismaClient();
const real = new PrismaSesionRepository(prisma);
const U = "prueba-tmp-uso";
let escrituras = 0;
let retraso = 0;
// Cuenta las escrituras efectivas de registrarUso y permite demorarlas, para comprobar que no frenan el pedido.
const repo = new Proxy(real, {
  get(obj, prop, rec) {
    const v = Reflect.get(obj, prop, rec);
    if (typeof v !== "function") return v;
    if (prop === "registrarUso") {
      return async (...args: unknown[]) => {
        if (retraso) await new Promise((r) => setTimeout(r, retraso));
        const escribio = await (v as (...a: unknown[]) => Promise<boolean>).apply(obj, args);
        if (escribio) escrituras++;
        return escribio;
      };
    }
    return v.bind(obj);
  },
}) as PrismaSesionRepository;
const validar = crearValidadorDeSesion(repo);
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hace = (ms: number) => new Date(Date.now() - ms);

(async () => {
  await prisma.usuario.deleteMany({ where: { id: U } });
  await prisma.usuario.create({ data: { id: U, nombre: "Tmp", email: `${U}@x.test`, passwordHash: "x", roles: ["padre"], estado: "activo", fechaCreacion: new Date() } });
  const sesion = (id: string, c: Record<string, unknown> = {}) =>
    prisma.sesion.create({ data: { id, usuarioId: U, dispositivo: "x", ip: null, creadaEn: new Date(), ultimoUsoEn: new Date(), expiraEn: new Date(Date.now() + 3_600_000), ...c } });
  const ultimo = async (id: string) => (await prisma.sesion.findUniqueOrThrow({ where: { id } })).ultimoUsoEn.getTime();

  await sesion("prueba-tmp-u1");
  for (let i = 0; i < 20; i++) await validar("prueba-tmp-u1", U);
  await espera(300);
  ok("20 pedidos seguidos con el uso reciente: escrituras", escrituras, 0);

  await prisma.sesion.update({ where: { id: "prueba-tmp-u1" }, data: { ultimoUsoEn: hace(MIN_ENTRE_REGISTROS_DE_USO_MS + 60_000) } });
  await Promise.all(Array.from({ length: 10 }, () => validar("prueba-tmp-u1", U)));
  await espera(400);
  ok("10 pedidos a la vez con el uso vencido: escrituras", escrituras, 1);
  ok("el uso quedó con la hora actual", si(Date.now() - (await ultimo("prueba-tmp-u1")) < 5_000), "sí");
  await validar("prueba-tmp-u1", U);
  await espera(300);
  ok("un pedido más enseguida: escrituras", escrituras, 1);

  await sesion("prueba-tmp-u2", { cerradaEn: new Date(), ultimoUsoEn: hace(MIN_ENTRE_REGISTROS_DE_USO_MS + 60_000) });
  ok("sesión cerrada: el validador responde", String(await validar("prueba-tmp-u2", U)), "false");
  await espera(300);
  ok("sesión cerrada con el uso vencido: escrituras", escrituras, 1);

  await prisma.sesion.update({ where: { id: "prueba-tmp-u1" }, data: { ultimoUsoEn: hace(MIN_ENTRE_REGISTROS_DE_USO_MS + 60_000) } });
  retraso = 500;
  const t0 = Date.now();
  const valida = await validar("prueba-tmp-u1", U);
  const ms = Date.now() - t0;
  ok("la escritura demorada no frena el pedido", si(valida && ms < 150), "sí");
  await espera(900);
  ok("y se completa después: escrituras", escrituras, 2);

  await prisma.usuario.deleteMany({ where: { id: U } });
  await prisma.$disconnect();
  process.exit(0);
})();
