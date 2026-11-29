// cubre: niveles, cursos, cambios-en-vivo, rutas
// Niveles (Task 4): la API de /api/niveles por HTTP. Quién lee y quién escribe, nombres repetidos (sin mirar mayúsculas ni
// tildes, también en pedidos simultáneos), colores, borrar con y sin cursos, reordenar todo o nada y los avisos en vivo.
// Requiere la API levantada en :4000 (mundo prueba-tmp-av). Los niveles que crea se llaman "Pruebaav …" y se borran al final.
import { PrismaClient } from "@prisma/client";
import { ok } from "./_check";
import { nivelIdPorNombre } from "./_nivel";
import { CLAVE, crearMundo, email, limpiarMundo, P } from "./_mundo-avisos";

const API = "http://localhost:4000";
const prisma = new PrismaClient();
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function login(quien: string): Promise<string> {
  const r = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email(quien), password: CLAVE }),
  });
  return ((await r.json()) as { token: string }).token;
}
interface Respuesta { status: number; d: any }
async function pedir(metodo: string, ruta: string, token: string | null, cuerpo?: unknown): Promise<Respuesta> {
  const r = await fetch(`${API}${ruta}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  return { status: r.status, d: texto ? JSON.parse(texto) : null };
}
const resumen = (rs: Respuesta[]) => {
  const cuenta: Record<number, number> = {};
  for (const r of rs) cuenta[r.status] = (cuenta[r.status] ?? 0) + 1;
  return Object.keys(cuenta).sort().map((s) => `${s}x${cuenta[Number(s)]}`).join(" ");
};
// Junta las señales `cambio` de una conexión en vivo.
function escuchar(token: string) {
  const cambios: { dato: string; accion: string; ids: Record<string, string[]> }[] = [];
  const control = new AbortController();
  let resto = "";
  void fetch(`${API}/api/tiempo-real`, { headers: { Authorization: `Bearer ${token}` }, signal: control.signal })
    .then(async (res) => {
      const dec = new TextDecoder();
      for await (const trozo of res.body!) {
        resto += dec.decode(trozo, { stream: true });
        let i;
        while ((i = resto.indexOf("\n\n")) >= 0) {
          const bloque = resto.slice(0, i);
          resto = resto.slice(i + 2);
          if (bloque.startsWith("event: cambio\n")) cambios.push(JSON.parse(bloque.split("data: ")[1]));
        }
      }
    })
    .catch(() => undefined);
  return { cambios, cerrar: () => control.abort() };
}

// El orden de los niveles reales al empezar: se restaura en el finally aunque la prueba se caiga a mitad de camino.
let ordenInicial: { id: string; orden: number }[] = [];

async function main() {
  const m = await crearMundo(prisma);
  ordenInicial = await prisma.nivel.findMany({ select: { id: true, orden: true } });
  const [admin, secre, profe, padre] = await Promise.all([login("admin"), login("secre"), login("profe"), login("padre")]);
  const lista = async (token = admin) => (await pedir("GET", "/api/niveles", token)).d as any[];

  // (1) Quién lee: administración y secretaría; profesores y familias no (ven el nivel de sus cursos, ya incluido).
  const comoAdmin = await pedir("GET", "/api/niveles", admin);
  ok("admin lee la lista", comoAdmin.status, 200);
  ok("admin: son al menos los 6 iniciales y vienen en orden", `${comoAdmin.d.length >= 6} ${comoAdmin.d.every((n: any, i: number) => i === 0 || n.orden >= comoAdmin.d[i - 1].orden)}`, "true true");
  ok("admin: cada nivel trae la cantidad de cursos", comoAdmin.d.every((n: any) => typeof n.cursos === "number"), true);
  const kids = comoAdmin.d.find((n: any) => n.nombre === "Kids");
  ok("admin: Kids cuenta los cursos del mundo de prueba", kids.cursos >= 2, true);
  const comoSecre = await pedir("GET", "/api/niveles", secre);
  ok("secretaría lee la lista", comoSecre.status, 200);
  ok("secretaría: sin la cantidad de cursos", comoSecre.d.every((n: any) => !("cursos" in n)), true);
  ok("profesor: 403", (await pedir("GET", "/api/niveles", profe)).status, 403);
  ok("familia: 403", (await pedir("GET", "/api/niveles", padre)).status, 403);
  ok("sin sesión: 401", (await pedir("GET", "/api/niveles", null)).status, 401);

  // (2) Crear: solo el administrador; nombre y color válidos; nombre único sin mirar mayúsculas ni tildes.
  const ultimo = Math.max(...comoAdmin.d.map((n: any) => n.orden));
  const creado = await pedir("POST", "/api/niveles", admin, { nombre: "Pruebaav Nivel A", color: "rosa" });
  ok("crear: 201", creado.status, 201);
  ok("crear: queda activo y al final del orden", `${creado.d?.activo} ${creado.d?.orden === ultimo + 1}`, "true true");
  const idA: string = creado.d.id;
  ok("crear: secretaría 403", (await pedir("POST", "/api/niveles", secre, { nombre: "Pruebaav Intruso", color: "rosa" })).status, 403);
  ok("crear: profesor 403", (await pedir("POST", "/api/niveles", profe, { nombre: "Pruebaav Intruso", color: "rosa" })).status, 403);
  ok("nombre repetido con otras mayúsculas: 409", (await pedir("POST", "/api/niveles", admin, { nombre: "PRUEBAAV NIVEL A", color: "rosa" })).status, 409);
  ok("nombre repetido con otra tilde: 409", (await pedir("POST", "/api/niveles", admin, { nombre: "Pruebaav Nível A", color: "rosa" })).status, 409);
  ok("nombre repetido con espacios de más: 409", (await pedir("POST", "/api/niveles", admin, { nombre: "  pruebaav   nivel a ", color: "rosa" })).status, 409);
  ok("nombre igual a uno de los iniciales: 409", (await pedir("POST", "/api/niveles", admin, { nombre: "kids", color: "rosa" })).status, 409);
  ok("color fuera de la paleta: 400", (await pedir("POST", "/api/niveles", admin, { nombre: "Pruebaav Color", color: "rojo" })).status, 400);
  ok("sin color: 400", (await pedir("POST", "/api/niveles", admin, { nombre: "Pruebaav Sin Color" })).status, 400);
  ok("nombre vacío: 400", (await pedir("POST", "/api/niveles", admin, { nombre: "   ", color: "rosa" })).status, 400);
  ok("nombre de más de 40 caracteres: 400", (await pedir("POST", "/api/niveles", admin, { nombre: `Pruebaav ${"x".repeat(40)}`, color: "rosa" })).status, 400);
  ok("campo desconocido: 400", (await pedir("POST", "/api/niveles", admin, { nombre: "Pruebaav Extra", color: "rosa", orden: 1 })).status, 400);
  const carrera = await Promise.all(
    ["Pruebaav Carrera", "PRUEBAAV CARRERA", "pruebaav  carrera", "Pruebaav Carréra", "Pruebaav Carrera ", " Pruebaav Carrera"].map((nombre) =>
      pedir("POST", "/api/niveles", admin, { nombre, color: "celeste" }),
    ),
  );
  ok("seis altas simultáneas del mismo nombre: una se crea y las demás son 409", resumen(carrera), "201x1 409x5");
  ok("…y quedó un solo nivel con ese nombre", (await lista()).filter((n) => n.nombre.toLowerCase().includes("carrera") && n.nombre.startsWith("Pruebaav")).length, 1);

  // (3) Editar: nombre, color y activo; sin chocar consigo mismo ni con otro nivel.
  const renombrado = await pedir("PATCH", `/api/niveles/${idA}`, admin, { nombre: "Pruebaav Nivel A2" });
  ok("renombrar: 200", `${renombrado.status} ${renombrado.d?.nombre}`, "200 Pruebaav Nivel A2");
  ok("cambiar solo la mayúscula del propio nombre: 200", (await pedir("PATCH", `/api/niveles/${idA}`, admin, { nombre: "PRUEBAAV NIVEL A2" })).status, 200);
  ok("cambiar el color: 200", (await pedir("PATCH", `/api/niveles/${idA}`, admin, { color: "turquesa" })).d?.color, "turquesa");
  ok("renombrar con el nombre de otro nivel: 409", (await pedir("PATCH", `/api/niveles/${idA}`, admin, { nombre: "Kids" })).status, 409);
  ok("color inválido: 400", (await pedir("PATCH", `/api/niveles/${idA}`, admin, { color: "verde" })).status, 400);
  ok("desactivar: 200", (await pedir("PATCH", `/api/niveles/${idA}`, admin, { activo: false })).d?.activo, false);
  ok("…la lista lo muestra desactivado", (await lista()).find((n) => n.id === idA)?.activo, false);
  await pedir("PATCH", `/api/niveles/${idA}`, admin, { activo: true });
  ok("id inexistente: 404", (await pedir("PATCH", "/api/niveles/no-existe", admin, { nombre: "Pruebaav X" })).status, 404);
  ok("editar: secretaría 403", (await pedir("PATCH", `/api/niveles/${idA}`, secre, { nombre: "Pruebaav Otro" })).status, 403);

  // (4) Borrar: solo sin cursos.
  await prisma.curso.create({ data: { id: `${P}-curso-nivelA`, nombre: "Pruebaav Con Nivel A", nivelId: idA, profesorId: m.profesorId, cicloId: m.cicloId, cupo: 5, estado: "activo" } });
  const conCursos = await pedir("DELETE", `/api/niveles/${idA}`, admin);
  ok("borrar un nivel con cursos: 409", conCursos.status, 409);
  ok("…el mensaje manda a desactivarlo", /desactiv/i.test(conCursos.d?.error ?? ""), true);
  ok("…el nivel sigue ahí", (await lista()).some((n) => n.id === idA), true);
  const paraBorrar = await pedir("POST", "/api/niveles", admin, { nombre: "Pruebaav Para Borrar", color: "pizarra" });
  ok("borrar: secretaría 403", (await pedir("DELETE", `/api/niveles/${paraBorrar.d.id}`, secre)).status, 403);
  ok("borrar un nivel sin cursos: 204", (await pedir("DELETE", `/api/niveles/${paraBorrar.d.id}`, admin)).status, 204);
  ok("…ya no está", (await lista()).some((n) => n.id === paraBorrar.d.id), false);
  ok("borrarlo otra vez: 404", (await pedir("DELETE", `/api/niveles/${paraBorrar.d.id}`, admin)).status, 404);

  // (5) Reordenar: todo o nada, solo el administrador.
  const antes = (await lista()).map((n) => n.id);
  const intercambiado = [antes[1], antes[0], ...antes.slice(2)];
  const reorden = await pedir("PUT", "/api/niveles/orden", admin, { ids: intercambiado });
  ok("reordenar con todos los ids: 200", reorden.status, 200);
  ok("…la lista refleja el orden nuevo", JSON.stringify((await lista()).map((n) => n.id)), JSON.stringify(intercambiado));
  ok("…y los valores de orden son 1, 2, 3…", (await lista()).every((n, i) => n.orden === i + 1), true);
  ok("con un id de menos: 400", (await pedir("PUT", "/api/niveles/orden", admin, { ids: antes.slice(1) })).status, 400);
  ok("con un id inventado: 400", (await pedir("PUT", "/api/niveles/orden", admin, { ids: [...antes, "no-existe"] })).status, 400);
  ok("con un id repetido: 400", (await pedir("PUT", "/api/niveles/orden", admin, { ids: [antes[0], antes[0], ...antes.slice(2)] })).status, 400);
  ok("un pedido inválido no cambió nada", JSON.stringify((await lista()).map((n) => n.id)), JSON.stringify(intercambiado));
  ok("reordenar: secretaría 403", (await pedir("PUT", "/api/niveles/orden", secre, { ids: antes })).status, 403);
  ok("reordenar sin ids: 400", (await pedir("PUT", "/api/niveles/orden", admin, {})).status, 400);
  await pedir("PUT", "/api/niveles/orden", admin, { ids: antes });
  ok("se restauró el orden original", JSON.stringify((await lista()).map((n) => n.id)), JSON.stringify(antes));

  // (6) En vivo: administración y secretaría reciben "niveles"; renombrar o recolorear un nivel que tiene cursos avisa también
  // (como cursos) a la familia y al profesor de esos cursos, y a nadie más.
  const idB = (await pedir("POST", "/api/niveles", admin, { nombre: "Pruebaav Señal", color: "indigo" })).d.id as string;
  await prisma.curso.update({ where: { id: m.cursoId }, data: { nivelId: idB } });
  const oyentes = { secre: escuchar(secre), padre: escuchar(padre), profe: escuchar(profe), ajeno: escuchar(await login("ajeno")) };
  await esperar(600);
  await pedir("PATCH", `/api/niveles/${idB}`, admin, { nombre: "Pruebaav Señal 2" });
  await esperar(900);
  const tiene = (o: { cambios: { dato: string; accion: string }[] }, dato: string, accion: string) => o.cambios.some((c) => c.dato === dato && c.accion === accion);
  ok("renombrar: secretaría recibe niveles/edicion", tiene(oyentes.secre, "niveles", "edicion"), true);
  ok("renombrar: la familia de un curso de ese nivel recibe cursos/edicion", tiene(oyentes.padre, "cursos", "edicion"), true);
  ok("renombrar: el profesor de ese curso recibe cursos/edicion", tiene(oyentes.profe, "cursos", "edicion"), true);
  ok("renombrar: la familia nunca recibe el dato niveles", tiene(oyentes.padre, "niveles", "edicion"), false);
  ok("renombrar: otra familia (sin cursos de ese nivel) no recibe nada de cursos", tiene(oyentes.ajeno, "cursos", "edicion"), false);
  const antesDeCrear = oyentes.padre.cambios.length;
  await pedir("PATCH", `/api/niveles/${idB}`, admin, { activo: false });
  await pedir("PUT", "/api/niveles/orden", admin, { ids: (await lista()).map((n) => n.id).reverse() });
  await pedir("PUT", "/api/niveles/orden", admin, { ids: antes.concat((await lista()).map((n) => n.id).filter((id) => !antes.includes(id))) });
  await esperar(900);
  ok("desactivar y reordenar no avisan a la familia", oyentes.padre.cambios.length, antesDeCrear);
  ok("desactivar y reordenar sí le avisan a secretaría", tiene(oyentes.secre, "niveles", "orden"), true);
  Object.values(oyentes).forEach((o) => o.cerrar());
  await prisma.curso.update({ where: { id: m.cursoId }, data: { nivelId: await nivelIdPorNombre(prisma, "Kids") } });
}

main()
  .catch((error) => {
    ok("sin excepciones", String(error), "ninguna");
    process.exitCode = 1;
  })
  .finally(async () => {
    await limpiarMundo(prisma);
    for (const n of ordenInicial) await prisma.nivel.updateMany({ where: { id: n.id }, data: { orden: n.orden } });
    await prisma.$disconnect();
  });
