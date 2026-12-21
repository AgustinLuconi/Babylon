// cubre: niveles, cursos, alumnos, reportes
// Niveles (Task 3): los cursos apuntan a una tabla de niveles y cada respuesta que menciona un curso trae su nivel ya
// incluido. Cubre la migración (los 6 niveles iniciales), crear/editar cursos con nivel (activo, desactivado, inexistente) y
// que alumnos/mios y reportes traigan el nivel como objeto. Requiere la API levantada en :4000 (mundo prueba-tmp-av).
import { PrismaClient } from "@prisma/client";
import { ok } from "./_check";
import { nivelIdPorNombre } from "./_nivel";
import { CLAVE, crearMundo, email, limpiarMundo, P } from "./_mundo-avisos";
import { ValidationError } from "../src/core/errors";
import { PrismaCursoRepository } from "../src/modules/cursos/curso.repository.prisma";

const API = "http://localhost:4000";
const prisma = new PrismaClient();

async function login(quien: string): Promise<string> {
  const r = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email(quien), password: CLAVE }),
  });
  return ((await r.json()) as { token: string }).token;
}
interface Respuesta<T = any> { status: number; d: T }
async function pedir<T = any>(metodo: string, ruta: string, token: string, cuerpo?: unknown): Promise<Respuesta<T>> {
  const r = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  return { status: r.status, d: texto ? JSON.parse(texto) : null };
}

const INICIALES: [string, string, number][] = [
  ["Kids", "celeste", 1],
  ["Teens A1", "violeta", 2],
  ["Teens A2", "violeta", 3],
  ["Adults B1", "naranja", 4],
  ["Adults B2", "naranja", 5],
  ["Cambridge Prep", "ambar", 6],
];

async function main() {
  const m = await crearMundo(prisma);
  const admin = await login("admin");
  const profe = await login("profe");
  const padre = await login("padre");
  const kids = await nivelIdPorNombre(prisma, "Kids");
  const apagado = await prisma.nivel.create({ data: { id: `${P}-nivel-off`, nombre: "Pruebaav Inactivo", color: "rosa", orden: 990, activo: false } });
  const apagado2 = await prisma.nivel.create({ data: { id: `${P}-nivel-off2`, nombre: "Pruebaav Inactivo 2", color: "indigo", orden: 991, activo: false } });

  // (1) La migración dejó los seis niveles iniciales con su color y su orden.
  const niveles = await prisma.nivel.findMany();
  const esperados = INICIALES.map(([n, c, o]) => `${n}:${c}:${o}`).join(" ");
  const reales = INICIALES.map(([n]) => niveles.find((x) => x.nombre === n)).map((x) => (x ? `${x.nombre}:${x.color}:${x.orden}` : "falta")).join(" ");
  ok("los 6 niveles iniciales, con su color y su orden", reales, esperados);

  // (2) Cada curso que ve un rol trae su nivel ya incluido: { id, nombre, color } y también nivelId.
  const cursosAdmin = await pedir("GET", "/api/cursos", admin);
  const delMundo = cursosAdmin.d.find((c: any) => c.id === m.cursoId);
  ok("admin: el curso trae nivelId", delMundo?.nivelId, kids);
  ok("admin: el curso trae el nivel embebido", JSON.stringify(delMundo?.nivel), JSON.stringify({ id: kids, nombre: "Kids", color: "celeste" }));
  const cursosProfe = await pedir("GET", "/api/cursos", profe);
  ok("profesor: sus cursos traen el nivel embebido", cursosProfe.d.find((c: any) => c.id === m.cursoId)?.nivel?.nombre, "Kids");

  // (3) Crear un curso: nivelId obligatorio, existente y activo.
  const base = { nombre: "Pruebaav Curso Nivel", profesorId: m.profesorId, cupo: 10 };
  ok("crear sin nivelId: 400", (await pedir("POST", "/api/cursos", admin, base)).status, 400);
  const inexistente = await pedir("POST", "/api/cursos", admin, { ...base, nivelId: "no-existe" });
  ok("crear con un nivel que no existe: 400 en nivelId", `${inexistente.status} ${Boolean(inexistente.d?.details && "nivelId" in inexistente.d.details)}`, "400 true");
  ok("crear con un nivel desactivado: 400", (await pedir("POST", "/api/cursos", admin, { ...base, nivelId: apagado.id })).status, 400);
  const creado = await pedir("POST", "/api/cursos", admin, { ...base, nivelId: kids });
  ok("crear con un nivel activo: 201", creado.status, 201);
  ok("crear: la respuesta trae el nivel embebido", creado.d?.nivel?.nombre, "Kids");

  // (4) Editar: un curso con un nivel desactivado lo conserva; no se puede pasar a otro desactivado ni inexistente.
  await prisma.curso.create({ data: { id: `${P}-curso-off`, nombre: "Pruebaav Con Nivel Apagado", nivelId: apagado.id, profesorId: m.profesorId, cicloId: m.cicloId, cupo: 5, estado: "activo" } });
  const renombrar = await pedir("PATCH", `/api/cursos/${P}-curso-off`, admin, { nombre: "Pruebaav Renombrado" });
  ok("editar solo el nombre de un curso con nivel desactivado: 200", renombrar.status, 200);
  ok("…y conserva su nivel", (await prisma.curso.findUniqueOrThrow({ where: { id: `${P}-curso-off` } })).nivelId, apagado.id);
  ok("pasarlo a otro nivel desactivado: 400", (await pedir("PATCH", `/api/cursos/${P}-curso-off`, admin, { nivelId: apagado2.id })).status, 400);
  ok("pasarlo a un nivel que no existe: 400", (await pedir("PATCH", `/api/cursos/${P}-curso-off`, admin, { nivelId: "no-existe" })).status, 400);
  const aActivo = await pedir("PATCH", `/api/cursos/${P}-curso-off`, admin, { nivelId: kids });
  ok("pasarlo a un nivel activo: 200 y cambia el nivel embebido", `${aActivo.status} ${aActivo.d?.nivel?.nombre}`, "200 Kids");
  ok("mandar el mismo nivelId que ya tiene no se valida de nuevo", (await pedir("PATCH", `/api/cursos/${P}-curso-off`, admin, { nivelId: kids })).status, 200);

  // (3b) Carrera: el nivel se borra entre que se valida y que se escribe el curso. La clave foránea lo frena y el repositorio lo
  // traduce a un error de dominio (400), no a un error crudo de la base (500).
  const sinNivel = await new PrismaCursoRepository(prisma)
    .create({ id: `${P}-curso-sin-nivel`, nombre: "Pruebaav Sin Nivel", nivelId: "no-existe", nivel: { id: "no-existe", nombre: "x", color: "rosa" }, profesorId: m.profesorId, cicloId: m.cicloId, cupo: 5, estado: "activo" })
    .then(() => null, (error: unknown) => error);
  ok("crear un curso con un nivel que ya no existe: error de dominio (400) y no un error crudo de la base", sinNivel instanceof ValidationError, true);

  // (5) La familia ve el nivel del curso de su hijo, ya incluido (nunca pide la lista de niveles).
  const hijos = await pedir("GET", "/api/alumnos/mios", padre);
  const hijo = hijos.d.find((h: any) => h.id === m.hijo1);
  ok("familia: el hijo trae cursoNivel como objeto", JSON.stringify(hijo?.cursoNivel), JSON.stringify({ id: kids, nombre: "Kids", color: "celeste" }));

  // (6) Reportes: composición por nivel indexada por id de nivel; cursoNivel es objeto o null, nunca texto.
  const resumen = await pedir("GET", "/api/reportes/dashboard", admin);
  const idsDeNivel = new Set((await prisma.nivel.findMany({ select: { id: true } })).map((n) => n.id));
  const claves = Object.keys(resumen.d.composicionPorNivel);
  ok("dashboard: las claves de la composición son ids de nivel", claves.every((c) => idsDeNivel.has(c)), true);
  ok("dashboard: los alumnos del mundo cuentan en Kids", resumen.d.composicionPorNivel[kids] >= 3, true);
  // Sin ciclo elegido cuenta solo los activos: nunca más que la tarjeta "Alumnos activos" (antes sumaba bajas y egresados).
  const sumaDeLaComposicion = Object.values(resumen.d.composicionPorNivel as Record<string, number>).reduce((t, n) => t + n, 0);
  ok("dashboard: la composición no suma más que los alumnos activos", sumaDeLaComposicion <= resumen.d.alumnosActivos, true);
  const filas = [...resumen.d.cuotasVencidas, ...resumen.d.proximasEvaluaciones];
  ok("dashboard: cursoNivel nunca es un texto", filas.every((f: any) => f.cursoNivel === null || typeof f.cursoNivel === "object"), true);
  const reporte = await pedir("GET", "/api/reportes/alumnos", admin);
  ok("reporte de alumnos: cursoNivel nunca es un texto", reporte.d.every((f: any) => f.cursoNivel === null || typeof f.cursoNivel === "object"), true);

  await prisma.curso.deleteMany({ where: { id: `${P}-curso-off` } });
}

main()
  .catch((error) => {
    ok("sin excepciones", String(error), "ninguna");
    process.exitCode = 1;
  })
  .finally(async () => {
    await limpiarMundo(prisma);
    await prisma.nivel.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.$disconnect();
  });
