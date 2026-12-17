// Prueba real de los avisos de Telegram (T2) con tu bot, sobre el mundo de prueba `prueba-tmp-av-*`.
// Uso (desde server/, con `pnpm dev` andando para que el bot reciba tu /start):
//   pnpm exec tsx scripts/telegram-prueba-real.ts preparar       crea el mundo con las cuotas vencidas de Tomasav (y borra envíos viejos de prueba)
//   pnpm exec tsx scripts/telegram-prueba-real.ts avisar-deuda   enciende el aviso de deuda por Telegram, reabre la alerta de Tomasav y manda
//   pnpm exec tsx scripts/telegram-prueba-real.ts notas          publica una evaluación con una nota de Tomasav y manda «Hay notas nuevas»
//   pnpm exec tsx scripts/telegram-prueba-real.ts estado         muestra conexión, alertas y envíos de la prueba (sin chat ni token)
//   pnpm exec tsx scripts/telegram-prueba-real.ts limpiar        apaga el aviso de deuda por Telegram y borra todo el mundo de prueba
// Fuera de las 9 a 20: ponele delante TELEGRAM_IGNORAR_FRANJA=si (solo desarrollo; el servidor se niega con NODE_ENV=production), por ejemplo
//   TELEGRAM_IGNORAR_FRANJA=si pnpm exec tsx scripts/telegram-prueba-real.ts avisar-deuda
// Solo se manda a la cuenta prueba-tmp-av-padre. Se niega a encender el aviso si hay OTRA cuenta (real) conectada a Telegram,
// porque la revisión mira toda la base y podría avisarle por una alerta real. Los avisos salen dentro de la franja que se edita en Configuración (por defecto 9 a 20, Argentina).
import { PrismaClient } from "@prisma/client";
import { CLAVE, P, crearMundo, cargarCuotasDeDemostracion, email, limpiarMundo } from "./_mundo-avisos";

const prisma = new PrismaClient();
const REGLA = "deuda_cuotas";

async function conexionDelPadre() {
  return prisma.vinculoTelegram.findUnique({ where: { usuarioId: `${P}-padre` }, select: { creadoEn: true, bloqueado: true } });
}

async function borrarEnviosDePrueba() {
  await prisma.envioTelegram.deleteMany({ where: { usuarioId: { startsWith: P } } });
}

async function preparar() {
  await limpiarMundo(prisma);
  const m = await crearMundo(prisma);
  await cargarCuotasDeDemostracion(prisma, m.cicloId);
  console.log("Mundo de prueba creado.");
  console.log(`Entrá a la app con ${email("padre")} / ${CLAVE}  →  Mi cuenta → Telegram → «Conectar Telegram».`);
  console.log("Cuando el bot diga que quedó conectado, seguí con: avisar-deuda");
}

async function avisarDeuda() {
  if (!(await conexionDelPadre())) throw new Error("El padre de prueba todavía no conectó Telegram (Mi cuenta → Telegram).");
  const ajenas = await prisma.vinculoTelegram.count({ where: { NOT: { usuarioId: { startsWith: P } } } });
  if (ajenas > 0) throw new Error(`Hay ${ajenas} cuenta(s) reales conectadas a Telegram: la revisión podría avisarles. Desconectalas un rato o avisame.`);
  const { container } = await import("../src/container");
  await borrarEnviosDePrueba();
  // Si la alerta de Tomasav ya estaba abierta (la abrió una revisión anterior) no habría «alerta nueva»: se cierra para que se reabra.
  await prisma.alertaAutomatica.updateMany({ where: { regla: REGLA, alumnoId: `${P}-hijo1`, resueltaEn: null }, data: { resueltaEn: new Date(), motivoCierre: "ya-no-corresponde" } });
  await container.automatizacionService.actualizar(REGLA, { activa: true, avisarPorTelegram: true });
  await container.automatizacionService.evaluarTodas();
  const enviados = await container.avisosTelegramService.enviarPendientes();
  console.log(`Envíos hechos ahora: ${enviados}.`);
  await estado();
}

async function notas() {
  if (!(await conexionDelPadre())) throw new Error("El padre de prueba todavía no conectó Telegram.");
  const { container } = await import("../src/container");
  const profe = `${P}-profe`;
  const hoy = new Date();
  const ev = await container.calificacionService.crearEvaluacion({ cursoId: `${P}-curso`, nombre: "Pruebaav · nota de prueba", tipo: "examen", fecha: new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate())), periodo: "noviembre" } as never, profe);
  await container.calificacionService.publicarEvaluacion(ev.id, profe);
  await container.calificacionService.cargarCalificaciones(ev.id, { notas: [{ alumnoId: `${P}-hijo1`, nota: "8" }] } as never, profe);
  const enviados = await container.avisosTelegramService.enviarPendientes();
  console.log(`Envíos hechos ahora: ${enviados}.`);
  await estado();
}

async function estado() {
  const { container } = await import("../src/container");
  const aj = await container.avisosTelegramService.ajustes();
  console.log(`Franja de avisos: ${aj.horaDesde} a ${aj.horaHasta} hs, ${aj.diasEntreAvisos} días entre avisos${aj.ignorarFranja ? " — FRANJA IGNORADA (modo desarrollo)" : ""}`);
  const v = await conexionDelPadre();
  console.log(`Conexión del padre de prueba: ${v ? (v.bloqueado ? "bloqueada" : "conectada") : "no conectada"}`);
  const cfg = await prisma.automatizacion.findUnique({ where: { regla: REGLA } });
  console.log(`Regla ${REGLA}: activa=${cfg?.activa} avisarPorTelegram=${cfg?.avisarPorTelegram}`);
  const alertas = await prisma.alertaAutomatica.findMany({ where: { alumnoId: { startsWith: P } }, select: { regla: true, nivel: true, resueltaEn: true } });
  console.log(`Alertas del mundo: ${alertas.map((a) => `${a.regla}(nivel ${a.nivel}${a.resueltaEn ? ", cerrada" : ""})`).join(", ") || "ninguna"}`);
  const envios = await prisma.envioTelegram.findMany({ where: { usuarioId: { startsWith: P } }, select: { tipo: true, estado: true, intentos: true, detalle: true, proximoIntentoEn: true } });
  for (const e of envios) console.log(`Envío ${e.tipo}: ${e.estado} (intentos ${e.intentos})${e.detalle ? ` — ${e.detalle}` : ""}${e.estado === "pendiente" ? `, próximo intento ${e.proximoIntentoEn.toISOString()}` : ""}`);
  if (envios.length === 0) console.log("Sin envíos.");
}

async function limpiar() {
  const { container } = await import("../src/container");
  await borrarEnviosDePrueba();
  await container.automatizacionService.actualizar(REGLA, { avisarPorTelegram: false });
  await limpiarMundo(prisma);
  console.log("Aviso por Telegram apagado y mundo de prueba borrado.");
}

const acciones: Record<string, () => Promise<void>> = { preparar, "avisar-deuda": avisarDeuda, notas, estado, limpiar };
const accion = acciones[process.argv[2] ?? ""];
if (!accion) {
  console.error(`Uso: ${Object.keys(acciones).join(" | ")}`);
  process.exit(1);
}
accion()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect().then(() => process.exit()));
