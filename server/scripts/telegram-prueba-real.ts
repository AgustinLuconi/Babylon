// Prueba real de los avisos de Telegram (T2) con tu bot, sobre el mundo de prueba `prueba-tmp-av-*`.
// Uso (desde server/, con `pnpm dev` andando para que el bot reciba tu /start):
//   pnpm exec tsx scripts/telegram-prueba-real.ts preparar       crea el mundo con las cuotas vencidas de Tomasav (y borra envíos viejos de prueba)
//   pnpm exec tsx scripts/telegram-prueba-real.ts demo           como preparar, y además: una nota publicada y una observación de Tomasav, y 2 faltas de Lunaav (una justificada) — para probar al asistente (T3a)
//   pnpm exec tsx scripts/telegram-prueba-real.ts t3b            como demo, crea la ficha sin cuenta «Pruebaav Sincuenta» e imprime las cuentas de prueba y qué probar con cada una (T3b)
//   pnpm exec tsx scripts/telegram-prueba-real.ts t3b-avisos     con el padre ya conectado: manda de una vez los avisos de deuda, faltas, notas y observación, cada uno con sus botones
//   pnpm exec tsx scripts/telegram-prueba-real.ts avisar-deuda   enciende el aviso de deuda por Telegram, reabre la alerta de Tomasav y manda
//   pnpm exec tsx scripts/telegram-prueba-real.ts notas          publica una evaluación con una nota de Tomasav y manda «Hay notas nuevas»
//   pnpm exec tsx scripts/telegram-prueba-real.ts estado         muestra conexión, alertas y envíos de la prueba (sin chat ni token)
//   pnpm exec tsx scripts/telegram-prueba-real.ts limpiar        apaga los avisos de deuda y faltas por Telegram y borra todo el mundo de prueba (t3b no los vuelve a encender: lo hace t3b-avisos)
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

// El mundo de preparar + lo que el asistente puede consultar: cuotas (2 vencidas de Tomasav, 1 pendiente de Lunaav), una evaluación
// publicada con nota de Tomasav, una observación suya y 2 faltas de Lunaav (una justificada con motivo). Todo con id `prueba-tmp-av-*`.
async function demo() {
  await preparar();
  const m = await prisma.curso.findUniqueOrThrow({ where: { id: `${P}-curso` }, select: { id: true } });
  const { container } = await import("../src/container");
  const profe = `${P}-profe`;
  const hoy = new Date();
  const ev = await container.calificacionService.crearEvaluacion({ cursoId: m.id, nombre: "Pruebaav · Unit 3 test", tipo: "examen", fecha: new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate())), periodo: "noviembre" } as never, profe);
  await container.calificacionService.publicarEvaluacion(ev.id, profe);
  await container.calificacionService.cargarCalificaciones(ev.id, { notas: [{ alumnoId: `${P}-hijo1`, nota: "8" }] } as never, profe);
  await container.observacionService.crearObservacion({ alumnoId: `${P}-hijo1`, categoria: "felicitacion", texto: "Tomás participó muy bien en clase y ayudó a sus compañeros con el vocabulario nuevo. ¡Felicitaciones!" }, profe, "profesor");
  // Las dos clases (martes o jueves) más recientes anteriores a hoy, en hora de Argentina. Se guardan directo: es un mundo de prueba y no
  // hace falta que el calendario del ciclo activo las considere días de clases.
  const dias: Date[] = [];
  const d = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - 1);
  while (dias.length < 2) {
    if (d.getUTCDay() === 2 || d.getUTCDay() === 4) dias.push(new Date(d));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  const [reciente, anterior] = dias;
  await prisma.asistencia.create({ data: { id: `${P}-asis-1`, alumnoId: `${P}-hijo2`, cursoId: m.id, fecha: reciente, estado: "ausente", justificada: false } });
  await prisma.asistencia.create({ data: { id: `${P}-asis-2`, alumnoId: `${P}-hijo2`, cursoId: m.id, fecha: anterior, estado: "ausente", justificada: true, motivo: "Tenía turno con el pediatra" } });
  const fmt = (f: Date) => f.toISOString().slice(0, 10);
  console.log(`Cargado: nota 8 en «Unit 3 test» y una observación (felicitación) de Tomasav; faltas de Lunaav el ${fmt(reciente)} y el ${fmt(anterior)} (esta con motivo, justificada).`);
}

async function t3b() {
  await demo();
  // Una ficha de responsable SIN cuenta, para mostrar cómo la crea la administración (Usuarios → Sin cuenta → «Crear cuenta», o
  // pidiéndoselo al asistente: «creale la cuenta a Pruebaav Sincuenta»). Su id empieza con el prefijo: limpiar la borra.
  await prisma.padre.create({ data: { id: `${P}-sincuenta-demo`, nombre: "Pruebaav", apellido: "Sincuenta", email: email("sincuenta") } });
  console.log(`
Cuentas de prueba (contraseña ${CLAVE}):
  Padre       ${email("padre")}     hijos: Tomasav (curso Pruebaav Kids) y Lunaav
  Profesor    ${email("profe")}     dicta Pruebaav Kids (el curso de Tomasav). Su curso ajeno de prueba es «Pruebaav Multi», con Ajenoav: preguntale por él y tiene que negarse.
  Secretaría  ${email("secre")}
  Admin       ${email("admin")}
  Sin cuenta  Pruebaav Sincuenta (ficha de responsable sin acceso): para mostrar «Crear cuenta» con la cuenta de administración.
Cada cuenta conecta su Telegram desde Mi cuenta → Telegram. Un mismo chat solo puede estar con una cuenta a la vez (conectar otra desconecta la anterior, el bot avisa).
Pasos: 1) conectá el PADRE y corré t3b-avisos; 2) probá los botones; 3) conectá el PROFESOR y la SECRETARÍA (de a una) y hacé preguntas; 4) limpiar.`);
}

// Con el padre conectado: abre las alertas de deuda (Tomasav) y de faltas (Lunaav, 3 seguidas), publica una nota nueva y una observación nueva, y manda todo.
async function t3bAvisos() {
  if (!(await conexionDelPadre())) throw new Error("El padre de prueba todavía no conectó Telegram (Mi cuenta → Telegram).");
  const ajenas = await prisma.vinculoTelegram.count({ where: { NOT: { usuarioId: { startsWith: P } } } });
  if (ajenas > 0) throw new Error(`Hay ${ajenas} cuenta(s) reales conectadas a Telegram: la revisión podría avisarles. Desconectalas un rato o avisame.`);
  const { container } = await import("../src/container");
  const profe = `${P}-profe`;
  const hoyUtc = new Date();
  await borrarEnviosDePrueba();
  // Faltas de Lunaav: una justificada CORTA la racha, así que va la más vieja y las 3 más nuevas son sin justificar (3 seguidas = la regla).
  const dias: Date[] = [];
  const d = new Date(Date.UTC(hoyUtc.getUTCFullYear(), hoyUtc.getUTCMonth(), hoyUtc.getUTCDate()));
  while (dias.length < 4) {
    d.setUTCDate(d.getUTCDate() - 1);
    if (d.getUTCDay() === 2 || d.getUTCDay() === 4) dias.push(new Date(d));
  }
  if ((await prisma.asistencia.count({ where: { alumnoId: `${P}-hijo2`, estado: "ausente" } })) === 0) throw new Error("Corré primero el comando t3b.");
  await prisma.asistencia.deleteMany({ where: { alumnoId: `${P}-hijo2` } });
  const falta = (n: number, fecha: Date, justificada: boolean) =>
    prisma.asistencia.create({ data: { id: `${P}-asis-${n}`, alumnoId: `${P}-hijo2`, cursoId: `${P}-curso`, fecha, estado: "ausente", justificada, ...(justificada ? { motivo: "Tenía turno con el pediatra" } : {}) } });
  await falta(1, dias[0]!, false);
  await falta(3, dias[1]!, false);
  await falta(4, dias[2]!, false);
  await falta(2, dias[3]!, true);
  await prisma.alertaAutomatica.updateMany({ where: { alumnoId: { in: [`${P}-hijo1`, `${P}-hijo2`] }, resueltaEn: null }, data: { resueltaEn: new Date(), motivoCierre: "ya-no-corresponde" } });
  await container.automatizacionService.actualizar(REGLA, { activa: true, avisarPorTelegram: true });
  await container.automatizacionService.actualizar("inasistencias_seguidas", { activa: true, avisarPorTelegram: true });
  await container.automatizacionService.evaluarTodas();
  const hoy = new Date();
  const ev = await container.calificacionService.crearEvaluacion({ cursoId: `${P}-curso`, nombre: "Pruebaav · Unit 4 test", tipo: "examen", fecha: new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth(), hoy.getUTCDate())), periodo: "noviembre" } as never, profe);
  await container.calificacionService.publicarEvaluacion(ev.id, profe);
  await container.calificacionService.cargarCalificaciones(ev.id, { notas: [{ alumnoId: `${P}-hijo1`, nota: "9" }, { alumnoId: `${P}-hijo2`, nota: "7" }] } as never, profe);
  await container.observacionService.crearObservacion({ alumnoId: `${P}-hijo1`, categoria: "academico", texto: "Tomás terminó el trabajo práctico antes que el resto y lo explicó muy bien." }, profe, "profesor");
  const enviados = await container.avisosTelegramService.enviarPendientes();
  console.log(`Envíos hechos ahora: ${enviados}. Mirá tu Telegram: cada aviso trae sus botones (notas, detalle, faltas, observación, silenciar).`);
  await estado();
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
  await container.automatizacionService.actualizar("inasistencias_seguidas", { avisarPorTelegram: false });
  await limpiarMundo(prisma);
  console.log("Aviso por Telegram apagado y mundo de prueba borrado.");
}

const acciones: Record<string, () => Promise<void>> = { preparar, demo, t3b, "t3b-avisos": t3bAvisos, "avisar-deuda": avisarDeuda, notas, estado, limpiar };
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
