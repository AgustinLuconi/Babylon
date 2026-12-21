// cubre: telegram, automatizaciones, calificaciones
// Telegram, Fase T2: avisos a las familias (deuda de cuotas, faltas seguidas y «hay notas nuevas»). El aviso se guarda en la misma
// transacción que lo provoca, solo para un responsable con cuenta activa y Telegram conectado que no lo apagó, una vez por
// alerta, sin repetir en una semana, un solo mensaje por familia, fuera de la franja espera, con reintentos, sin retroactivos y
// sin datos de otra familia. Arma su propio servicio con un cliente falso y alertas escritas a mano: nunca revisa la base ni sale
// a la red. Usa las cuentas del mundo prueba-tmp-av (las crea y las borra).
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { TableroDeAnuncios } from "../src/core/eventos";
import type { EventosDelSistema } from "../src/eventos";
import { PrismaConfiguracionRepository } from "../src/modules/configuraciones/configuracion.repository.prisma";
import { PrismaAutomatizacionRepository } from "../src/modules/automatizaciones/automatizacion.repository.prisma";
import { ClienteTelegramDeRegistro, ClienteTelegramFalso } from "../src/modules/telegram/telegram.api";
import { PrismaAvisosTelegramRepository } from "../src/modules/telegram/telegram.avisos.repository.prisma";
import { AvisosTelegramService } from "../src/modules/telegram/telegram.avisos.service";
import { PrismaDestinosDeTelegram } from "../src/modules/telegram/telegram.destinos.prisma";
import { suscribirAvisosTelegram } from "../src/modules/telegram/telegram.suscripciones";
import { ok } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const uow = new PrismaUnitOfWork(prisma);
const tablero = new TableroDeAnuncios<EventosDelSistema>();
const cliente = new ClienteTelegramFalso();
const repo = new PrismaAvisosTelegramRepository(prisma);
const destinos = new PrismaDestinosDeTelegram(prisma);
const automatizaciones = new PrismaAutomatizacionRepository(prisma);
const configuracion = new PrismaConfiguracionRepository(prisma);
const avisos = new AvisosTelegramService(repo, destinos, automatizaciones, configuracion, cliente, uow, { urlApp: "https://babylon.test" }, tablero);
suscribirAvisosTelegram(tablero, avisos);

const CHAT_PADRE = "990000000021";
const CHAT_AJENO = "990000000022";
// 15:00 en Argentina (dentro de la franja de avisos); las alertas se abren una hora antes.
const AHORA = new Date(Date.UTC(2030, 0, 3, 18, 0));
const ABIERTA = new Date(AHORA.getTime() - 3_600_000);
const HORA = 3_600_000;
const HOLA = "Hola, Pruebaav 👋 Te escribimos desde Babylon Instituto de Inglés.";
const PAGO = "El pago se realiza directamente en el instituto. Aceptamos efectivo, transferencia y Mercado Pago.";
const PIE_DEUDA = "Si ya las pagaste, no tengas en cuenta este mensaje.";
let n = 0;

const envios = (donde: Record<string, unknown> = {}) => prisma.envioTelegram.findMany({ where: donde, orderBy: { creadoEn: "asc" } });
const aChat = (chat: string) => cliente.enviados.filter((e) => e.chatId === chat);
const limpiarEnvios = async () => {
  await prisma.envioTelegram.deleteMany({});
  cliente.enviados.length = 0;
};

// Escribe una alerta como la dejaría una revisión y publica el anuncio de que se abrió, en una transacción.
async function abrirAlerta(regla: "deuda_cuotas" | "inasistencias_seguidas", alumnoId: string, cursoId: string | null, nivel: number, abiertaEn = ABIERTA, falla = false): Promise<string> {
  const id = `${P}-al-${++n}`;
  // Hay a lo sumo una alerta abierta por regla, alumno y curso: la anterior se cierra, como lo haría la revisión.
  await prisma.alertaAutomatica.updateMany({ where: { regla, alumnoId, cursoId, resueltaEn: null }, data: { resueltaEn: abiertaEn, motivoCierre: "resuelta" } });
  await prisma.alertaAutomatica.create({ data: { id, regla, alumnoId, cursoId, nivel, abiertaEn } });
  await uow
    .runInTransaction(async (tx) => {
      await tablero.publicar("alertas.abiertas", { alertas: [{ id, regla, alumnoId, cursoId, nivel, abiertaEn }] }, tx);
      if (falla) throw new Error("se deshace");
    })
    .catch(() => undefined);
  return id;
}
const config = (regla: string, avisarPorTelegram: boolean, activa = true) =>
  prisma.automatizacion.upsert({ where: { regla }, update: { avisarPorTelegram, activa }, create: { regla, activa, umbral: regla === "deuda_cuotas" ? 2 : 3, avisarPorTelegram } });
const conectar = (usuarioId: string, chatId: string) => prisma.vinculoTelegram.create({ data: { usuarioId, chatId, nombre: "Pruebaav", creadoEn: new Date() } });

(async () => {
  const m = await crearMundo(prisma);
  const ajustesOriginales = await prisma.configuracion.findUnique({ where: { id: "instituto" }, select: { telegramHoraDesde: true, telegramHoraHasta: true, telegramDiasEntreAvisos: true } });
  const origen = [await prisma.automatizacion.findUnique({ where: { regla: "deuda_cuotas" } }), await prisma.automatizacion.findUnique({ where: { regla: "inasistencias_seguidas" } })];
  try {
    await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: [CHAT_PADRE, CHAT_AJENO] } } });
    await conectar(m.padre, CHAT_PADRE);
    await conectar(m.ajeno, CHAT_AJENO);
    await prisma.envioTelegram.deleteMany({});

    // 1. Con el aviso apagado la alerta se abre y no se guarda ningún aviso
    await config("deuda_cuotas", false);
    await config("inasistencias_seguidas", true);
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2);
    ok("aviso apagado: no se guarda nada", (await envios()).length, 0);

    // 2. Encendido: un aviso por alerta, aunque se publique dos veces
    await config("deuda_cuotas", true);
    const a1 = await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2);
    const e1 = await envios();
    ok("encendido: un aviso pendiente para la cuenta del responsable", `${e1.length} ${e1[0]?.estado} ${e1[0]?.usuarioId === m.padre} ${e1[0]?.tipo} ${e1[0]?.clave}`, `1 pendiente true deuda alerta:${a1}`);
    await uow.runInTransaction((tx) => tablero.publicar("alertas.abiertas", { alertas: [{ id: a1, regla: "deuda_cuotas", alumnoId: m.hijo1, cursoId: m.cursoId, nivel: 2, abiertaEn: ABIERTA }] }, tx));
    ok("la misma alerta publicada dos veces no repite el aviso", (await envios()).length, 1);

    // 3. Mínimo entre avisos: otra alerta del mismo caso dentro de la semana no avisa
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 3, new Date(ABIERTA.getTime() + HORA));
    ok("otra alerta del mismo alumno y tipo dentro de la semana no avisa", (await envios()).length, 1);
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 3, new Date(ABIERTA.getTime() + 8 * 24 * HORA));
    ok("pasada la semana sí", (await envios()).length, 2);
    await prisma.envioTelegram.deleteMany({ where: { alertaId: { not: a1 } } });
    await prisma.alertaAutomatica.deleteMany({ where: { alumnoId: m.hijo1, regla: "deuda_cuotas", id: { not: a1 } } });
    await prisma.alertaAutomatica.update({ where: { id: a1 }, data: { resueltaEn: null, motivoCierre: null } });

    // 4. Un mensaje por familia: los hermanos salen juntos, sin montos ni datos personales, con el botón a la app
    await prisma.alertaAutomatica.updateMany({ where: { id: a1 }, data: { nivel: 2 } });
    const a2 = await abrirAlerta("deuda_cuotas", m.hijo2, m.cursoId, 1);
    ok("dos hermanos con deuda: dos avisos guardados", (await envios()).length, 2);
    ok("…y al mandar sale un solo mensaje", await avisos.enviarPendientes(AHORA), 1);
    const msj = aChat(CHAT_PADRE);
    ok("el mensaje va al chat del responsable, uno solo", msj.length, 1);
    ok("…con los dos hermanos, solo nombres de pila y cantidades", msj[0]?.texto, `${HOLA}\n\nLunaav tiene 1 cuota vencida y Tomasav tiene 2 cuotas vencidas. ${PAGO}\n\n${PIE_DEUDA}`);
    const despues = await envios();
    const idDe = (alumnoId: string) => despues.find((e) => e.alumnoId === alumnoId)!.id;
    ok(
      "…con un «Ver detalle» y un «Ya pagué» por hermano, «Silenciar este tipo» y el botón «Ver en la app» a las cuotas",
      JSON.stringify(msj[0]?.botones),
      JSON.stringify([
        [{ texto: "Ver detalle de Lunaav", datos: `b:d:${idDe(m.hijo2)}` }],
        [{ texto: "Ver detalle de Tomasav", datos: `b:d:${idDe(m.hijo1)}` }],
        [{ texto: "Ya pagué de Lunaav", datos: `b:y:${idDe(m.hijo2)}` }],
        [{ texto: "Ya pagué de Tomasav", datos: `b:y:${idDe(m.hijo1)}` }],
        [{ texto: "Silenciar este tipo", datos: (msj[0]?.botones as any)?.[4]?.[0]?.datos }],
        [{ texto: "Ver en la app", url: "https://babylon.test/mis-hijos/cuotas" }],
      ]),
    );
    ok("el botón de silenciar lleva el id de uno de los dos envíos", despues.some((e) => `b:s:${e.id}` === (msj[0]?.botones as any)?.[4]?.[0]?.datos), true);
    ok("los dos avisos quedan enviados, el segundo agrupado con el primero", `${despues.map((e) => e.estado).join(",")} ${despues[1]?.agrupadoCon === despues[0]?.id}`, "enviado,enviado true");
    ok("no vuelve a mandarse", await avisos.enviarPendientes(AHORA), 0);
    ok("otra familia no recibió nada", aChat(CHAT_AJENO).length, 0);

    // 5. Faltas seguidas, con el curso
    await limpiarEnvios();
    await abrirAlerta("inasistencias_seguidas", m.hijo1, m.cursoId, 3);
    await avisos.enviarPendientes(AHORA);
    ok("faltas: el texto lleva el alumno, la cantidad y el curso", aChat(CHAT_PADRE)[0]?.texto, `${HOLA}\n\nTe avisamos que Tomasav faltó a las últimas 3 clases de Pruebaav Kids. Si hubo algún motivo, contanos por Mensajes en la app.`);

    // 6. Cada responsable recibe lo suyo
    await limpiarEnvios();
    await abrirAlerta("deuda_cuotas", m.alumnoAjeno, m.cursoMultiId, 2);
    await avisos.enviarPendientes(AHORA);
    ok("la otra familia recibe lo suyo", aChat(CHAT_AJENO)[0]?.texto, `${HOLA}\n\nAjenoav tiene 2 cuotas vencidas. ${PAGO}\n\n${PIE_DEUDA}`);
    ok("…y la primera nada", aChat(CHAT_PADRE).length, 0);

    // 7. La alerta se cerró antes de mandar: no sale
    await limpiarEnvios();
    const a3 = await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2);
    await prisma.alertaAutomatica.update({ where: { id: a3 }, data: { resueltaEn: AHORA, motivoCierre: "resuelta" } });
    ok("alerta cerrada antes de mandar: no sale nada", await avisos.enviarPendientes(AHORA), 0);
    const cerrada = (await envios())[0];
    ok("…y queda omitido con el motivo", `${cerrada?.estado} ${cerrada?.detalle}`, "omitido La alerta ya no corresponde");

    // 8. Al mandar se usa el número de hoy
    await limpiarEnvios();
    const a4 = await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2);
    await prisma.alertaAutomatica.update({ where: { id: a4 }, data: { nivel: 4 } });
    // Las cuotas vencidas reales dan los meses del mensaje (sin montos).
    for (const mes of [1, 2, 3, 4]) await prisma.cuota.create({ data: { id: `${P}-qm${mes}`, alumnoId: m.hijo1, mes, anio: 2080, montoBase: 1000, descuento: 0, montoFinal: 1000, vencimiento: new Date("2080-03-10T00:00:00Z"), estado: "vencida" } });
    await avisos.enviarPendientes(AHORA);
    ok("el mensaje lleva la cantidad actual y los meses vencidos", aChat(CHAT_PADRE)[0]?.texto, `${HOLA}\n\nTomasav tiene 4 cuotas vencidas (enero, febrero, marzo y abril). ${PAGO}\n\n${PIE_DEUDA}`);
    ok("…sin montos", /\$|1000/.test(aChat(CHAT_PADRE)[0]?.texto ?? ""), false);
    await prisma.cuota.deleteMany({ where: { id: { startsWith: `${P}-qm` } } });

    // 9. Preferencias de la cuenta
    await limpiarEnvios();
    ok("por defecto recibe los cuatro tipos", JSON.stringify(await avisos.preferencias(m.padre)), JSON.stringify([{ tipo: "deuda", activa: true }, { tipo: "faltas", activa: true }, { tipo: "notas", activa: true }, { tipo: "observaciones", activa: true }]));
    await avisos.fijarPreferencia(m.padre, "faltas", false);
    ok("apagar un tipo queda guardado", JSON.stringify((await avisos.preferencias(m.padre)).map((p) => p.activa)), "[true,false,true,true]");
    await abrirAlerta("inasistencias_seguidas", m.hijo2, m.cursoId, 3);
    ok("con las faltas apagadas no se guarda el aviso", (await envios()).length, 0);
    await abrirAlerta("deuda_cuotas", m.hijo2, m.cursoId, 2);
    ok("…pero la deuda sí", (await envios()).length, 1);
    await avisos.fijarPreferencia(m.padre, "deuda", false);
    ok("apagar el tipo antes de que salga lo omite", `${await avisos.enviarPendientes(AHORA)} ${(await envios())[0]?.estado}`, "0 omitido");
    await avisos.fijarPreferencia(m.padre, "faltas", true);
    await avisos.fijarPreferencia(m.padre, "deuda", true);
    ok("volver a encender lo deja como estaba", JSON.stringify((await avisos.preferencias(m.padre)).map((p) => p.activa)), "[true,true,true,true]");

    // 10. Nada retroactivo ni para quien no puede recibirlo
    await limpiarEnvios();
    await prisma.vinculoTelegram.delete({ where: { usuarioId: m.padre } });
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2, new Date(ABIERTA.getTime() + 20 * 24 * HORA));
    await conectar(m.padre, CHAT_PADRE);
    ok("sin Telegram conectado no se guarda nada, y conectarlo después no manda lo de antes", (await envios()).length + (await avisos.enviarPendientes(AHORA)), 0);
    await prisma.vinculoTelegram.update({ where: { usuarioId: m.padre }, data: { bloqueado: true } });
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2, new Date(ABIERTA.getTime() + 40 * 24 * HORA));
    ok("con el bot bloqueado no se guarda nada", (await envios()).length, 0);
    await prisma.vinculoTelegram.update({ where: { usuarioId: m.padre }, data: { bloqueado: false } });
    await prisma.usuario.update({ where: { id: m.padre }, data: { estado: "inactivo" } });
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2, new Date(ABIERTA.getTime() + 60 * 24 * HORA));
    ok("con la cuenta desactivada no se guarda nada", (await envios()).length, 0);
    await prisma.usuario.update({ where: { id: m.padre }, data: { estado: "activo" } });

    // 11. Apagar el aviso de la regla cancela lo pendiente
    await limpiarEnvios();
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2, new Date(ABIERTA.getTime() + 80 * 24 * HORA));
    ok("quedó un aviso pendiente", (await envios())[0]?.estado, "pendiente");
    await config("deuda_cuotas", false);
    await uow.runInTransaction((tx) => tablero.publicar("alertas.avisoConfigurado", { regla: "deuda_cuotas" }, tx));
    ok("apagar el aviso de la regla cancela lo pendiente", `${(await envios())[0]?.estado} ${(await envios())[0]?.detalle}`, "omitido Aviso por Telegram desactivado");
    await config("deuda_cuotas", true);

    // 12. Fuera de la franja espera a la mañana
    await limpiarEnvios();
    const noche = new Date(Date.UTC(2030, 0, 4, 2, 0)); // 23:00 del día 3 en Argentina
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2, noche);
    const nocturno = (await envios())[0];
    ok("abierta de noche, espera a las 9 de la mañana", nocturno?.proximoIntentoEn.toISOString(), new Date(Date.UTC(2030, 0, 4, 12, 0)).toISOString());
    ok("de noche no sale", await avisos.enviarPendientes(noche), 0);
    ok("a la mañana sale", await avisos.enviarPendientes(new Date(Date.UTC(2030, 0, 4, 12, 5))), 1);

    // 13. Reintentos: un error pasajero se repite; un bot bloqueado no
    await limpiarEnvios();
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2);
    const original = cliente.enviarMensaje.bind(cliente);
    const avisosLog: string[] = [];
    const warn = console.warn;
    console.warn = (...a: unknown[]) => void avisosLog.push(a.join(" "));
    cliente.enviarMensaje = async () => ({ ok: false, motivo: "sendMessage: 500 Internal Server Error" });
    await avisos.enviarPendientes(AHORA);
    const reint = (await envios())[0];
    ok("un error pasajero lo deja pendiente para más tarde", `${reint?.estado} ${reint?.intentos} ${(reint?.proximoIntentoEn.getTime() ?? 0) > AHORA.getTime()}`, "pendiente 1 true");
    ok("…y el motivo queda en el log, sin el chat", `${avisosLog.some((l) => l.includes("500 Internal Server Error"))} ${avisosLog.some((l) => l.includes(CHAT_PADRE))}`, "true false");
    cliente.enviarMensaje = original;
    ok("al reintentar sale", await avisos.enviarPendientes(new Date(AHORA.getTime() + 3 * HORA)), 1);
    await limpiarEnvios();
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2, new Date(ABIERTA.getTime() + 100 * 24 * HORA));
    cliente.bloqueados.add(CHAT_PADRE);
    await avisos.enviarPendientes(new Date(AHORA.getTime() + 100 * 24 * HORA));
    cliente.bloqueados.delete(CHAT_PADRE);
    console.warn = warn;
    ok("si el usuario bloqueó al bot queda omitido, no se reintenta", `${(await envios())[0]?.estado} ${(await envios())[0]?.detalle}`, "omitido El usuario bloqueó al bot");

    // 14. Lo que esperó demasiado ya no sale
    await limpiarEnvios();
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2, new Date(ABIERTA.getTime() + 120 * 24 * HORA));
    ok("un aviso con más de 3 días de espera no se manda", await avisos.enviarPendientes(new Date(AHORA.getTime() + 124 * 24 * HORA)), 0);
    ok("…queda omitido", (await envios())[0]?.estado, "omitido");

    // 15. Sin conexión con Telegram (modo registro) no se encola nada
    await limpiarEnvios();
    const sinBot = new AvisosTelegramService(repo, destinos, automatizaciones, configuracion, new ClienteTelegramDeRegistro(), uow, {}, tablero);
    await uow.runInTransaction((tx) => sinBot.encolarAlertas([{ id: `${P}-al-reg`, regla: "deuda_cuotas", alumnoId: m.hijo1, cursoId: m.cursoId, nivel: 2, abiertaEn: new Date(ABIERTA.getTime() + 140 * 24 * HORA) }], tx));
    ok("sin conexión con Telegram no se guarda nada", (await envios()).length, 0);

    // 16. Si la operación se deshace, tampoco queda el aviso
    await abrirAlerta("deuda_cuotas", m.hijo2, m.cursoId, 2, new Date(ABIERTA.getTime() + 160 * 24 * HORA), true);
    ok("rollback: no queda el aviso", (await envios()).length, 0);

    // 17. «Hay notas nuevas»
    await limpiarEnvios();
    const evaluacion = (id: string, estado: "borrador" | "publicada") =>
      prisma.evaluacion.create({ data: { id, cursoId: m.cursoId, nombre: "Pruebaav examen", tipo: "examen", fecha: new Date("2030-01-03T00:00:00Z"), periodo: "julio", estado } });
    await evaluacion(`${P}-ev-b`, "borrador");
    await prisma.calificacion.create({ data: { id: `${P}-cal-b`, evaluacionId: `${P}-ev-b`, alumnoId: m.hijo1, nota: "8" } });
    await uow.runInTransaction((tx) => tablero.publicar("calificaciones.cargadas", { evaluacionId: `${P}-ev-b`, alumnoIds: [m.hijo1] }, tx));
    ok("notas de una evaluación en borrador: no se avisa", (await envios()).length, 0);
    await evaluacion(`${P}-ev-p`, "publicada");
    await prisma.calificacion.create({ data: { id: `${P}-cal-p1`, evaluacionId: `${P}-ev-p`, alumnoId: m.hijo1, nota: "9" } });
    await prisma.calificacion.create({ data: { id: `${P}-cal-p2`, evaluacionId: `${P}-ev-p`, alumnoId: m.alumnoAjeno, nota: "6" } });
    await uow.runInTransaction((tx) => tablero.publicar("evaluacion.publicada", { evaluacionId: `${P}-ev-p` }, tx));
    ok("al publicar se guarda un aviso por alumno con nota", JSON.stringify((await envios()).map((e) => e.tipo + ":" + e.alumnoId.slice(P.length + 1)).sort()), JSON.stringify(["notas:alumno-ajeno", "notas:hijo1"]));
    await uow.runInTransaction((tx) => tablero.publicar("calificaciones.cargadas", { evaluacionId: `${P}-ev-p`, alumnoIds: [m.hijo1] }, tx));
    ok("cargar otra vez la nota no repite el aviso", (await envios()).length, 2);
    // Los avisos de notas se crean con la hora real: se los lleva a la hora de la prueba.
    await prisma.envioTelegram.updateMany({ data: { creadoEn: ABIERTA, proximoIntentoEn: ABIERTA } });
    await avisos.enviarPendientes(AHORA);
    ok("el aviso de notas no lleva la nota, solo el nombre", aChat(CHAT_PADRE)[0]?.texto, `${HOLA}\n\nYa están publicadas notas nuevas de Tomasav en la app de Babylon.`);
    ok("…y cada familia recibe el suyo", aChat(CHAT_AJENO)[0]?.texto, `${HOLA}\n\nYa están publicadas notas nuevas de Ajenoav en la app de Babylon.`);
    const envioNotas = (await envios({ alumnoId: m.hijo1, tipo: "notas" }))[0]!;
    ok(
      "…con «Ver notas», «Silenciar este tipo» y el botón a la app",
      JSON.stringify(aChat(CHAT_PADRE)[0]?.botones),
      JSON.stringify([[{ texto: "Ver notas", datos: `b:n:${envioNotas.id}` }], [{ texto: "Silenciar este tipo", datos: `b:s:${envioNotas.id}` }], [{ texto: "Ver en la app", url: "https://babylon.test/mis-hijos/calificaciones" }]]),
    );
    // Una nota cargada después en una evaluación ya publicada avisa solo por ese alumno
    await prisma.calificacion.create({ data: { id: `${P}-cal-p3`, evaluacionId: `${P}-ev-p`, alumnoId: m.hijo2, nota: "7" } });
    await uow.runInTransaction((tx) => tablero.publicar("calificaciones.cargadas", { evaluacionId: `${P}-ev-p`, alumnoIds: [m.hijo2] }, tx));
    ok("una nota cargada después avisa solo de ese alumno", (await envios({ alumnoId: m.hijo2 })).length, 1);
    await avisos.fijarPreferencia(m.padre, "notas", false);
    await prisma.calificacion.create({ data: { id: `${P}-cal-p4`, evaluacionId: `${P}-ev-p`, alumnoId: m.hijo1, nota: "5", observacion: "otra" } }).catch(() => undefined);
    ok("la preferencia de notas apagada se respeta", (await avisos.preferencias(m.padre))[2]?.activa, false);

    // 17b. Los botones fijos de los avisos: de lectura, con los datos de hoy y solo para la cuenta a la que se mandó el aviso
    await avisos.fijarPreferencia(m.padre, "notas", true);
    const respuesta = (usuario: string, rol: "padre" | "profesor" | "admin", accion: Parameters<typeof avisos.responder>[2], envioId: string) => avisos.responder(usuario, rol, accion, envioId);
    const notas = await respuesta(m.padre, "padre", "notas", envioNotas.id);
    ok("«Ver notas»: la evaluación, la fecha, la nota y el promedio", notas, "Notas de Tomasav\n\nPruebaav examen (03/01): 9\nPromedio en el curso: 9");
    ok("otra familia no ve nada con ese mismo botón", await respuesta(m.ajeno, "padre", "notas", envioNotas.id), null);
    ok("una cuenta que trabaja con otro rol tampoco", await respuesta(m.padre, "profesor", "notas", envioNotas.id), null);
    ok("un botón de otro tipo no sirve para este aviso", await respuesta(m.padre, "padre", "deuda", envioNotas.id), null);
    ok("un aviso que no existe: nada", await respuesta(m.padre, "padre", "notas", "no-existe"), null);
    // Deuda: mes, vencimiento y monto de hoy
    await limpiarEnvios();
    await prisma.cuota.createMany({
      data: [
        { id: `${P}-cu-1`, alumnoId: m.hijo1, mes: 10, anio: 2029, montoBase: 35000, descuento: 0, montoFinal: 35000, vencimiento: new Date("2029-10-10T00:00:00Z"), estado: "vencida" },
        { id: `${P}-cu-2`, alumnoId: m.hijo1, mes: 11, anio: 2029, montoBase: 35000, descuento: 0, montoFinal: 35000, vencimiento: new Date("2029-11-10T00:00:00Z"), estado: "vencida" },
      ],
    });
    await config("deuda_cuotas", true);
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2);
    await avisos.enviarPendientes(AHORA);
    const envioDeuda = (await envios({ tipo: "deuda" }))[0]!;
    ok("«Ver detalle»: cada cuota con su vencimiento y monto, el total y los medios de pago", await respuesta(m.padre, "padre", "deuda", envioDeuda.id), `Cuotas vencidas de Tomasav\n\n• octubre: $35.000 (venció el 10/10)\n• noviembre: $35.000 (venció el 10/11)\n\nTotal: $70.000\n\n${PAGO}`);
    // Faltas: fechas, justificada y motivo
    await prisma.asistencia.createMany({
      data: [
        { id: `${P}-as-1`, alumnoId: m.hijo1, cursoId: m.cursoId, fecha: new Date("2030-01-02T00:00:00Z"), estado: "ausente", justificada: false },
        { id: `${P}-as-2`, alumnoId: m.hijo1, cursoId: m.cursoId, fecha: new Date("2029-12-28T00:00:00Z"), estado: "ausente", justificada: true, motivo: "Turno médico" },
      ],
    });
    await prisma.envioTelegram.create({ data: { id: `${P}-env-f`, clave: `${P}-clave-f`, tipo: "faltas", usuarioId: m.padre, alumnoId: m.hijo1, nivel: 2, estado: "enviado", proximoIntentoEn: AHORA, creadoEn: AHORA, enviadoEn: AHORA } });
    ok("«Ver faltas»: las últimas, con el motivo de la justificada", await respuesta(m.padre, "padre", "faltas", `${P}-env-f`), "Últimas faltas de Tomasav\n\n• 02/01 — sin justificar\n• 28/12 — justificada: Turno médico");
    // Observación nueva: el aviso no lleva el texto; el botón sí
    await limpiarEnvios();
    await prisma.observacion.create({ data: { id: `${P}-obs-t`, alumnoId: m.hijo1, emisorId: m.secre, emisorRol: "secretario", fecha: new Date("2030-01-03T00:00:00Z"), texto: "Texto reservado de la observación.", categoria: "felicitacion" } });
    await uow.runInTransaction((tx) => tablero.publicar("observacion.creada", { observacionId: `${P}-obs-t` }, tx));
    ok("una observación nueva guarda un aviso para la familia", (await envios({ tipo: "observaciones" })).length, 1);
    await prisma.envioTelegram.updateMany({ data: { creadoEn: ABIERTA, proximoIntentoEn: ABIERTA } });
    await avisos.enviarPendientes(AHORA);
    const avisoObs = aChat(CHAT_PADRE)[0];
    ok("el aviso dice que hay una observación nueva y de quién, sin el texto", avisoObs?.texto, `${HOLA}\n\nTe avisamos que Tomasav tiene una observación nueva de Secretaría. Podés leerla con el botón de abajo.`);
    const envioObs = (await envios({ tipo: "observaciones" }))[0]!;
    ok("…con «Ver observación del 03/01», «Silenciar este tipo» y el botón a la app", JSON.stringify(avisoObs?.botones), JSON.stringify([[{ texto: "Ver observación del 03/01", datos: `b:o:${envioObs.id}` }], [{ texto: "Silenciar este tipo", datos: `b:s:${envioObs.id}` }], [{ texto: "Ver en la app", url: "https://babylon.test/mis-hijos" }]]));
    ok("«Ver observación»: autor, fecha, tipo y texto", await respuesta(m.padre, "padre", "observacion", envioObs.id), "Observación del 03/01 · felicitación\nPruebaav secre · Secretaría\n\nTexto reservado de la observación.");
    ok("la otra familia no la ve", await respuesta(m.ajeno, "padre", "observacion", envioObs.id), null);
    // Silenciar
    ok("«Silenciar este tipo» apaga ese aviso y lo dice", await respuesta(m.padre, "padre", "silenciar", envioObs.id), "Listo: no te mando más avisos de «Observaciones nuevas». Podés volver a activarlos en Mi cuenta → Telegram, en la app.");
    ok("…la preferencia queda apagada", (await avisos.preferencias(m.padre)).find((p) => p.tipo === "observaciones")?.activa, false);
    await uow.runInTransaction((tx) => tablero.publicar("observacion.creada", { observacionId: `${P}-obs-t` }, tx));
    ok("…y una observación nueva ya no avisa", (await envios({ tipo: "observaciones", estado: "pendiente" })).length, 0);
    await avisos.fijarPreferencia(m.padre, "observaciones", true);
    await prisma.observacion.deleteMany({ where: { id: `${P}-obs-t` } });
    await prisma.cuota.deleteMany({ where: { id: { startsWith: `${P}-cu-` } } });
    await prisma.asistencia.deleteMany({ where: { id: { startsWith: `${P}-as-` } } });
    await limpiarEnvios();
    await avisos.fijarPreferencia(m.padre, "notas", false);

    // 18. Ajustes que edita el administrador: días entre avisos y franja (y la opción solo de desarrollo que ignora la franja)
    const DIAS200 = 200 * 24 * HORA;
    await prisma.vinculoTelegram.deleteMany({ where: { usuarioId: m.padre } });
    await conectar(m.padre, CHAT_PADRE);
    await config("deuda_cuotas", true);
    await config("inasistencias_seguidas", true);
    await avisos.actualizarAjustes({ horaDesde: 9, horaHasta: 20, diasEntreAvisos: 7 });
    ok("ajustes por defecto", JSON.stringify(await avisos.ajustes()), JSON.stringify({ horaDesde: 9, horaHasta: 20, diasEntreAvisos: 7, ignorarFranja: false }));
    const rechaza = (p: Promise<unknown>) => p.then(() => "aceptó", (e) => (e as Error).constructor.name);
    ok("una franja al revés se rechaza", await rechaza(avisos.actualizarAjustes({ horaDesde: 12, horaHasta: 11 })), "ValidationError");
    ok("un inicio posterior al fin guardado se rechaza", await rechaza(avisos.actualizarAjustes({ horaDesde: 21 })), "ValidationError");
    ok("un fin anterior al inicio guardado se rechaza", await rechaza(avisos.actualizarAjustes({ horaHasta: 9 })), "ValidationError");
    ok("…y no se guardó nada", JSON.stringify(await avisos.ajustes()), JSON.stringify({ horaDesde: 9, horaHasta: 20, diasEntreAvisos: 7, ignorarFranja: false }));

    // 18a. Días entre avisos
    await limpiarEnvios();
    const base = new Date(ABIERTA.getTime() + DIAS200);
    const ahora200 = new Date(AHORA.getTime() + DIAS200);
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 2, base);
    ok("sale el primer aviso", await avisos.enviarPendientes(ahora200), 1);
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 3, new Date(base.getTime() + 3 * 24 * HORA));
    ok("con 7 días de mínimo, a los 3 días no hay otro aviso", (await envios()).length, 1);
    await avisos.actualizarAjustes({ diasEntreAvisos: 2 });
    await abrirAlerta("deuda_cuotas", m.hijo1, m.cursoId, 4, new Date(base.getTime() + 3 * 24 * HORA));
    ok("con 2 días de mínimo, a los 3 días sí", (await envios()).length, 2);
    await avisos.actualizarAjustes({ diasEntreAvisos: 7 });

    // 18b. Franja configurada
    await limpiarEnvios();
    await avisos.actualizarAjustes({ horaDesde: 16, horaHasta: 18 });
    const base2 = new Date(ABIERTA.getTime() + 10 * 24 * HORA + DIAS200);
    await abrirAlerta("deuda_cuotas", m.hijo2, m.cursoId, 2, base2);
    const dia2 = new Date(AHORA.getTime() + 10 * 24 * HORA + DIAS200);
    const apertura = new Date(Date.UTC(dia2.getUTCFullYear(), dia2.getUTCMonth(), dia2.getUTCDate(), 19, 0)); // 16:00 en Argentina
    ok("con franja 16–18 el aviso espera a las 16", (await envios())[0]?.proximoIntentoEn.toISOString(), apertura.toISOString());
    ok("a las 15 no sale", await avisos.enviarPendientes(dia2), 0);
    ok("a las 16:30 sí sale", await avisos.enviarPendientes(new Date(apertura.getTime() + 30 * 60_000)), 1);

    // 18c. Solo desarrollo: ignorar la franja
    await limpiarEnvios();
    const avisosSinFranja = new AvisosTelegramService(repo, destinos, automatizaciones, configuracion, cliente, uow, { ignorarFranja: true }, tablero);
    ok("el servicio avisa que ignora la franja", (await avisosSinFranja.ajustes()).ignorarFranja, true);
    const base3 = new Date(ABIERTA.getTime() + 20 * 24 * HORA + DIAS200);
    const idF = `${P}-al-franja`;
    await prisma.alertaAutomatica.updateMany({ where: { regla: "inasistencias_seguidas", alumnoId: m.hijo1, cursoId: m.cursoId, resueltaEn: null }, data: { resueltaEn: base3, motivoCierre: "resuelta" } });
    await prisma.alertaAutomatica.create({ data: { id: idF, regla: "inasistencias_seguidas", alumnoId: m.hijo1, cursoId: m.cursoId, nivel: 3, abiertaEn: base3 } });
    await uow.runInTransaction((tx) => avisosSinFranja.encolarAlertas([{ id: idF, regla: "inasistencias_seguidas", alumnoId: m.hijo1, cursoId: m.cursoId, nivel: 3, abiertaEn: base3 }], tx));
    ok("sin franja el aviso queda para ya", (await envios())[0]?.proximoIntentoEn.toISOString(), base3.toISOString());
    ok("…y sale a las 15 aunque la franja sea 16–18", await avisosSinFranja.enviarPendientes(new Date(AHORA.getTime() + 20 * 24 * HORA + DIAS200)), 1);
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await prisma.envioTelegram.deleteMany({});
    await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: [CHAT_PADRE, CHAT_AJENO] } } });
    await limpiarMundo(prisma);
    for (const [regla, fila] of [["deuda_cuotas", origen[0]], ["inasistencias_seguidas", origen[1]]] as const) {
      if (fila) {
        const { regla: _r, ...restaurar } = fila;
        await prisma.automatizacion.update({ where: { regla }, data: restaurar });
      } else {
        await prisma.automatizacion.deleteMany({ where: { regla } });
      }
    }
    if (ajustesOriginales) await prisma.configuracion.update({ where: { id: "instituto" }, data: ajustesOriginales });
    await prisma.$disconnect();
    process.exit(0);
  }
})();
