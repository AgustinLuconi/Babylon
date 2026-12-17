// cubre: telegram, usuarios, cambios-en-vivo, rutas
// Telegram por HTTP: cada cuenta ve y maneja solo su conexión; la lista de conexiones y desconectar la de otro son del
// administrador; la respuesta nunca trae el chat ni el hash del código; desactivar una cuenta (PATCH …/estado) la desconecta; y
// las señales en vivo `telegram` llegan al dueño y al administrador, no a otra cuenta. Requiere la API de la batería en :4000
// (con TELEGRAM_BOT_USUARIO de mentira y sin token: el bot no habla con nadie). Las conexiones se escriben directo en la base
// con chats inventados.
import { PrismaClient } from "@prisma/client";
import { ok } from "./_check";
import { CLAVE, crearMundo, email, limpiarMundo } from "./_mundo-avisos";

const API = "http://localhost:4000";
const prisma = new PrismaClient();
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const CHATS = ["990000000011", "990000000012"];

async function login(quien: string): Promise<string> {
  const r = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email(quien), password: CLAVE }) });
  return ((await r.json()) as { token: string }).token;
}
interface Respuesta { status: number; d: any }
async function pedir(metodo: string, ruta: string, token: string | null, cuerpo?: unknown): Promise<Respuesta> {
  const r = await fetch(`${API}${ruta}`, { method: metodo, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const texto = await r.text();
  return { status: r.status, d: texto ? JSON.parse(texto) : null };
}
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
const conectarEnLaBase = (usuarioId: string, chatId: string) =>
  prisma.vinculoTelegram.create({ data: { usuarioId, chatId, nombre: "Pruebaav", creadoEn: new Date() } });

async function main() {
  await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: CHATS } } });
  const m = await crearMundo(prisma);
  const [admin, secre, padre] = await Promise.all([login("admin"), login("secre"), login("padre")]);
  const oyentes = { admin: escuchar(admin), secre: escuchar(secre), padre: escuchar(padre) };
  try {
    await esperar(300);
    // 1. Sin sesión, nada
    ok("sin sesión, el estado es 401", (await pedir("GET", "/api/telegram/estado", null)).status, 401);
    ok("sin sesión, pedir un enlace es 401", (await pedir("POST", "/api/telegram/vinculo", null)).status, 401);

    // 2. Estado y enlace propios
    const est = await pedir("GET", "/api/telegram/estado", padre);
    ok("el padre ve su estado", `${est.status} ${est.d.disponible} ${est.d.usuarioDelBot} ${est.d.conexion}`, "200 true PruebaBabylonBot null");
    const enl = await pedir("POST", "/api/telegram/vinculo", padre);
    ok("pedir un enlace es 201 con el enlace y su vencimiento", `${enl.status} ${String(enl.d.enlace).startsWith("https://t.me/PruebaBabylonBot?start=")} ${typeof enl.d.venceEn}`, "201 true string");
    ok("la respuesta solo trae enlace y vencimiento (ni hash ni id)", Object.keys(enl.d).sort().join(","), "enlace,venceEn");

    // 3. Conectado: el estado lo muestra sin el chat
    await conectarEnLaBase(m.padre, CHATS[0]);
    const est2 = await pedir("GET", "/api/telegram/estado", padre);
    ok("con conexión, el estado trae nombre, desde, rol y bloqueo", Object.keys(est2.d.conexion).sort().join(","), "bloqueado,desde,nombre,rolActivo");
    ok("…y nunca el id del chat", JSON.stringify(est2.d).includes(CHATS[0]), false);
    ok("otra cuenta no ve esa conexión en su estado", (await pedir("GET", "/api/telegram/estado", secre)).d.conexion, null);

    // 4. Lista de conexiones: solo el administrador
    ok("la secretaría no lista conexiones", (await pedir("GET", "/api/telegram/conexiones", secre)).status, 403);
    ok("el padre no lista conexiones", (await pedir("GET", "/api/telegram/conexiones", padre)).status, 403);
    const lista = await pedir("GET", "/api/telegram/conexiones", admin);
    const fila = lista.d.find((c: any) => c.usuarioId === m.padre);
    ok("el administrador ve la conexión del padre", `${lista.status} ${fila?.nombre}`, "200 Pruebaav");
    ok("…sin el id del chat", JSON.stringify(lista.d).includes(CHATS[0]), false);

    // 5. Desconectar la de otro: solo el administrador
    ok("la secretaría no desconecta la de otro", (await pedir("DELETE", `/api/telegram/conexiones/${m.padre}`, secre)).status, 403);
    ok("el padre no desconecta la de otro", (await pedir("DELETE", `/api/telegram/conexiones/${m.admin}`, padre)).status, 403);
    for (const o of Object.values(oyentes)) o.cambios.length = 0;
    ok("el administrador la desconecta (204)", (await pedir("DELETE", `/api/telegram/conexiones/${m.padre}`, admin)).status, 204);
    ok("…y queda borrada", await prisma.vinculoTelegram.findUnique({ where: { usuarioId: m.padre } }), null);
    await esperar(500);
    const tg = (o: { cambios: { dato: string; accion: string }[] }) => o.cambios.filter((c) => c.dato === "telegram").map((c) => c.accion).join(",");
    ok("el padre recibe la señal telegram/baja", tg(oyentes.padre), "baja");
    ok("el administrador también", tg(oyentes.admin), "baja");
    ok("la secretaría no (no es su cuenta)", tg(oyentes.secre), "");

    // 6. Desconectar la propia desde la app
    await conectarEnLaBase(m.padre, CHATS[0]);
    ok("el padre desconecta la suya (204)", (await pedir("DELETE", "/api/telegram/vinculo", padre)).status, 204);
    ok("…y queda borrada", await prisma.vinculoTelegram.findUnique({ where: { usuarioId: m.padre } }), null);
    ok("desconectar sin conexión también es 204", (await pedir("DELETE", "/api/telegram/vinculo", padre)).status, 204);

    // 7. Desactivar la cuenta por la vía real la desconecta
    await conectarEnLaBase(m.secre, CHATS[1]);
    const des = await pedir("PATCH", `/api/auth/usuarios/${m.secre}/estado`, admin, { estado: "inactivo" });
    ok("desactivar la cuenta (200)", des.status, 200);
    ok("…la desconecta de Telegram", await prisma.vinculoTelegram.findUnique({ where: { usuarioId: m.secre } }), null);
    await pedir("PATCH", `/api/auth/usuarios/${m.secre}/estado`, admin, { estado: "activo" });

    // 8. Preferencias de avisos (de cada cuenta) y el aviso por Telegram de una regla (solo administrador)
    const pref = await pedir("GET", "/api/telegram/preferencias", padre);
    ok("preferencias: 200 con los cuatro tipos, todos activos", [pref.status, pref.d.map((p: any) => `${p.tipo}:${p.activa}`).sort().join(",")], [200, "deuda:true,faltas:true,notas:true,observaciones:true"]);
    ok("apagar «notas» (204)", (await pedir("PATCH", "/api/telegram/preferencias/notas", padre, { activa: false })).status, 204);
    ok("…queda apagada solo para esa cuenta", [(await pedir("GET", "/api/telegram/preferencias", padre)).d.find((p: any) => p.tipo === "notas").activa, (await pedir("GET", "/api/telegram/preferencias", admin)).d.find((p: any) => p.tipo === "notas").activa], [false, true]);
    ok("un tipo inexistente es 400", (await pedir("PATCH", "/api/telegram/preferencias/otro", padre, { activa: true })).status, 400);
    ok("un campo de más es 400", (await pedir("PATCH", "/api/telegram/preferencias/notas", padre, { activa: true, x: 1 })).status, 400);
    ok("sin sesión es 401", (await pedir("GET", "/api/telegram/preferencias", null)).status, 401);
    await pedir("PATCH", "/api/telegram/preferencias/notas", padre, { activa: true });
    const antes = (await pedir("GET", "/api/automatizaciones", admin)).d.find((r: any) => r.id === "deuda_cuotas").avisarPorTelegram;
    ok("la regla de deuda trae avisarPorTelegram (booleano)", typeof antes, "boolean");
    ok("el padre no puede cambiar la regla (403)", (await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", padre, { avisarPorTelegram: true })).status, 403);
    const cambio = await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", admin, { avisarPorTelegram: !antes });
    ok("el administrador cambia el aviso por Telegram (200)", [cambio.status, cambio.d.avisarPorTelegram], [200, !antes]);
    await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", admin, { avisarPorTelegram: antes });
    ok("…y lo deja como estaba", (await pedir("GET", "/api/automatizaciones", admin)).d.find((r: any) => r.id === "deuda_cuotas").avisarPorTelegram, antes);

    // 9. Ajustes de los avisos (franja y días entre avisos): solo el administrador
    const aj = await pedir("GET", "/api/telegram/avisos/ajustes", admin);
    ok("el administrador lee los ajustes", [aj.status, typeof aj.d.horaDesde, typeof aj.d.diasEntreAvisos, aj.d.ignorarFranja], [200, "number", "number", false]);
    ok("el padre no los lee (403)", (await pedir("GET", "/api/telegram/avisos/ajustes", padre)).status, 403);
    ok("la secretaría no los cambia (403)", (await pedir("PATCH", "/api/telegram/avisos/ajustes", await login("secre"), { diasEntreAvisos: 3 })).status, 403);
    ok("sin sesión es 401", (await pedir("GET", "/api/telegram/avisos/ajustes", null)).status, 401);
    ok("una franja al revés es 400", (await pedir("PATCH", "/api/telegram/avisos/ajustes", admin, { horaDesde: 20, horaHasta: 9 })).status, 400);
    ok("un inicio posterior al fin guardado es 400", (await pedir("PATCH", "/api/telegram/avisos/ajustes", admin, { horaDesde: 23 })).status, 400);
    ok("días fuera de rango es 400", (await pedir("PATCH", "/api/telegram/avisos/ajustes", admin, { diasEntreAvisos: 200 })).status, 400);
    ok("sin nada para cambiar es 400", (await pedir("PATCH", "/api/telegram/avisos/ajustes", admin, {})).status, 400);
    const nuevoAj = await pedir("PATCH", "/api/telegram/avisos/ajustes", admin, { horaDesde: aj.d.horaDesde, horaHasta: aj.d.horaHasta, diasEntreAvisos: aj.d.diasEntreAvisos === 5 ? 6 : 5 });
    ok("el administrador cambia los días (200)", [nuevoAj.status, nuevoAj.d.diasEntreAvisos], [200, aj.d.diasEntreAvisos === 5 ? 6 : 5]);
    await pedir("PATCH", "/api/telegram/avisos/ajustes", admin, { diasEntreAvisos: aj.d.diasEntreAvisos });
    ok("…y lo deja como estaba", (await pedir("GET", "/api/telegram/avisos/ajustes", admin)).d.diasEntreAvisos, aj.d.diasEntreAvisos);
  } finally {
    for (const o of Object.values(oyentes)) o.cerrar();
    await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: CHATS } } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
