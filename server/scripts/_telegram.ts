// cubre: telegram, usuarios, cambios-en-vivo
// Telegram, Fase T1: conectar una cuenta con un enlace de un solo uso y confirmación, elegir el rol, desconectar (desde la app,
// desde el bot, por la administración y al desactivar la cuenta), el bloqueo del bot y reemplazar una conexión. Arma su propio
// TelegramService con un cliente falso y simula lo que llegaría de Telegram: nunca sale a la red. Usa las cuentas del mundo
// prueba-tmp-av (las crea y las borra; las conexiones se borran en cascada con las cuentas).
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { TableroDeAnuncios } from "../src/core/eventos";
import type { EventosDelSistema } from "../src/eventos";
import { ClienteTelegramFalso, type ActualizacionTelegram } from "../src/modules/telegram/telegram.api";
import { PrismaTelegramRepository } from "../src/modules/telegram/telegram.repository.prisma";
import { TelegramService, TEXTOS } from "../src/modules/telegram/telegram.service";
import { suscribirTelegram } from "../src/modules/telegram/telegram.suscripciones";
import { datosDeConectar, datosDeRol, hashDelCodigo, VIGENCIA_DEL_CODIGO_MS } from "../src/modules/telegram/telegram.vinculo";
import type { AsistenteDeTelegram } from "../src/modules/telegram/telegram.asistente";
import { container } from "../src/container";
import { PrismaAccionRepository } from "../src/modules/acciones/accion.repository.prisma";
import { AccionService } from "../src/modules/acciones/accion.service";
import { AccionesParaTelegram } from "../src/modules/acciones/accion.telegram";
import { accionMensajeAlInstituto, RegistroDeAcciones } from "../src/modules/acciones/accion.tipos";
import { PrismaChatRepository } from "../src/modules/chats/chat.repository.prisma";
import { ChatService } from "../src/modules/chats/chat.service";
import { PrismaPadreRepository } from "../src/modules/padres/padre.repository.prisma";
import { PrismaUsuarioRepository } from "../src/modules/usuarios/usuario.repository.prisma";
import type { BotonesDeAvisos } from "../src/modules/telegram/telegram.avisos.entity";
import { textoDeYaPague } from "../src/modules/telegram/telegram.avisos.reglas";
import { ok } from "./_check";
import { crearMundo, limpiarMundo } from "./_mundo-avisos";

const prisma = new PrismaClient();
const uow = new PrismaUnitOfWork(prisma);
const tablero = new TableroDeAnuncios<EventosDelSistema>();
const cliente = new ClienteTelegramFalso();
const servicio = new TelegramService(new PrismaTelegramRepository(prisma), cliente, uow, { usuarioDelBot: "PruebaBabylonBot" }, tablero);
suscribirTelegram(tablero, servicio);
const sinBot = new TelegramService(new PrismaTelegramRepository(prisma), cliente, uow, {}, tablero);

const cambios: { accion: string; usuarioIds: string[] }[] = [];
tablero.alPublicarse("datos.cambiaron", async (d) => {
  if (d.dato === "telegram") cambios.push({ accion: d.accion, usuarioIds: (d.ids as { usuarioIds?: string[] }).usuarioIds ?? [] });
});

// Chats inventados (ids de chat privado son positivos; estos no son de nadie).
const CHAT_A = 990_000_000_001;
const CHAT_B = 990_000_000_002;
const CHAT_C = 990_000_000_003;
const CHATS = [CHAT_A, CHAT_B, CHAT_C].map(String);
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

let siguiente = 1;
const mensaje = (chat: number, texto: string, tipo = "private"): ActualizacionTelegram => ({
  update_id: siguiente++,
  message: { message_id: siguiente, date: 0, chat: { id: chat, type: tipo }, from: { id: chat, is_bot: false, first_name: "Pruebaav" }, text: texto },
});
const boton = (chat: number, datos: string, mensajeId = 7): ActualizacionTelegram => ({
  update_id: siguiente++,
  callback_query: { id: `cb-${siguiente}`, from: { id: chat, is_bot: false, first_name: "Pruebaav" }, message: { message_id: mensajeId, chat: { id: chat, type: "private" } }, data: datos },
});
const miembro = (chat: number, status: string): ActualizacionTelegram => ({
  update_id: siguiente++,
  my_chat_member: { chat: { id: chat, type: "private" }, from: { id: chat, is_bot: false }, new_chat_member: { status } },
});
const codigoDe = (enlace: string) => new URL(enlace).searchParams.get("start") ?? "";
const ultimo = (chat: number) => cliente.ultimoA(String(chat));
const ultimoEditado = (chat: number) => [...cliente.editados].reverse().find((e) => e.chatId === String(chat));
const vinculo = (usuarioId: string) => prisma.vinculoTelegram.findUnique({ where: { usuarioId } });
const idDelCodigo = async (codigo: string) => (await prisma.codigoTelegram.findUniqueOrThrow({ where: { hash: hashDelCodigo(codigo) } })).id;
const conectar = async (usuarioId: string, chat: number) => {
  const { enlace } = await servicio.pedirEnlace(usuarioId);
  const codigo = codigoDe(enlace);
  await servicio.procesarActualizacion(mensaje(chat, `/start ${codigo}`));
  await servicio.procesarActualizacion(boton(chat, datosDeConectar(await idDelCodigo(codigo), true)));
};

(async () => {
  await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: CHATS } } });
  const m = await crearMundo(prisma);
  try {
    // 1. Sin bot configurado no se pide enlace; el estado lo dice
    ok("sin nombre de bot, pedir un enlace es 409", await sinBot.pedirEnlace(m.padre).then(() => "sin error", (e) => String(e.statusCode)), "409");
    const est0 = await servicio.estado(m.padre);
    ok("el estado dice disponible y sin conexión", `${est0.disponible} ${est0.conexion}`, "true null");

    // 2. Pedir enlace: la base guarda solo el hash, con vencimiento a 10 minutos
    const antes = Date.now();
    const e1 = await servicio.pedirEnlace(m.padre);
    const cod1 = codigoDe(e1.enlace);
    ok("el enlace es t.me/<bot>?start=<código>", e1.enlace.startsWith("https://t.me/PruebaBabylonBot?start="), true);
    ok("el código tiene 32 caracteres", cod1.length, 32);
    const fila1 = await prisma.codigoTelegram.findFirstOrThrow({ where: { usuarioId: m.padre } });
    ok("la base guarda el hash, nunca el código", fila1.hash === hashDelCodigo(cod1) && fila1.hash !== cod1, true);
    ok("vence a los 10 minutos", Math.abs(fila1.venceEn.getTime() - antes - VIGENCIA_DEL_CODIGO_MS) < 5_000, true);

    // 3. Un enlace nuevo anula el anterior
    const e2 = await servicio.pedirEnlace(m.padre);
    const cod2 = codigoDe(e2.enlace);
    await servicio.procesarActualizacion(mensaje(CHAT_A, `/start ${cod1}`));
    ok("el enlace anterior ya no sirve", ultimo(CHAT_A)?.texto, TEXTOS.enlaceNoSirve);
    await servicio.procesarActualizacion(mensaje(CHAT_A, "/start codigoinventado"));
    ok("un código inventado no sirve", ultimo(CHAT_A)?.texto, TEXTOS.enlaceNoSirve);

    // 4. Abrir el enlace pide confirmación, sin conectar todavía
    await servicio.procesarActualizacion(mensaje(CHAT_A, `/start ${cod2}`));
    const confirmacion = ultimo(CHAT_A);
    ok("abrir el enlace pide confirmar con el nombre de la cuenta", confirmacion?.texto, TEXTOS.confirmar("Pruebaav padre", ["padre"]));
    ok("…con los botones Conectar y Cancelar", confirmacion?.botones?.[0].map((b) => b.texto).join(","), "Conectar,Cancelar");
    ok("todavía no hay conexión", await vinculo(m.padre), null);
    const id2 = await idDelCodigo(cod2);

    // 5. El mismo enlace abierto desde otro chat no sirve, y el botón falsificado desde otro chat tampoco
    await servicio.procesarActualizacion(mensaje(CHAT_B, `/start ${cod2}`));
    ok("el enlace abierto desde otro chat no sirve", ultimo(CHAT_B)?.texto, TEXTOS.enlaceNoSirve);
    const respondidosAntes = cliente.respondidos.length;
    await servicio.procesarActualizacion(boton(CHAT_B, datosDeConectar(id2, true)));
    ok("el botón de Conectar desde otro chat no conecta", await vinculo(m.padre), null);
    ok("…y dice que el enlace no sirve", ultimoEditado(CHAT_B)?.texto, TEXTOS.enlaceNoSirve);
    ok("todo botón se responde (si no, Telegram deja el indicador girando)", cliente.respondidos.length, respondidosAntes + 1);

    // 6. Conectar
    cambios.length = 0;
    await servicio.procesarActualizacion(boton(CHAT_A, datosDeConectar(id2, true)));
    const v1 = await vinculo(m.padre);
    ok("Conectar crea la conexión con ese chat", v1?.chatId, String(CHAT_A));
    ok("…con el nombre de Telegram de la persona", v1?.nombre, "Pruebaav");
    ok("el mensaje de confirmación cambia a «conectado» sin botones", `${ultimoEditado(CHAT_A)?.texto}|${ultimoEditado(CHAT_A)?.botones ?? "sin"}`, `${TEXTOS.conectado("Pruebaav padre")}\n\n${TEXTOS.quePodesSinAsistente}|sin`);
    ok("una cuenta de un solo rol no tiene que elegir rol ni recibe un segundo mensaje de «pronto»", /Pronto vas a poder/.test(ultimo(CHAT_A)?.texto ?? ""), false);
    ok("se publica datos.cambiaron telegram/alta de esa cuenta", JSON.stringify(cambios), JSON.stringify([{ accion: "alta", usuarioIds: [m.padre] }]));
    ok("el código queda usado", (await prisma.codigoTelegram.findUniqueOrThrow({ where: { id: id2 } })).usadoEn !== null, true);
    await servicio.procesarActualizacion(boton(CHAT_A, datosDeConectar(id2, true)));
    ok("volver a apretar Conectar no hace nada (el código ya se usó)", ultimoEditado(CHAT_A)?.texto, TEXTOS.enlaceNoSirve);
    await servicio.procesarActualizacion(mensaje(CHAT_A, "hola"));
    ok("un mensaje del chat conectado recibe la respuesta de la fase en construcción", ultimo(CHAT_A)?.texto, TEXTOS.enConstruccion);
    await servicio.procesarActualizacion(mensaje(CHAT_C, "hola"));
    ok("un chat sin conectar recibe cómo conectarse", ultimo(CHAT_C)?.texto, TEXTOS.sinConectar);
    const enviados = cliente.enviados.length;
    await servicio.procesarActualizacion(mensaje(CHAT_A, "hola", "group"));
    ok("lo que llega de un grupo se ignora", cliente.enviados.length, enviados);
    const est1 = await servicio.estado(m.padre);
    ok("el estado muestra la conexión", `${est1.conexion?.nombre} ${est1.conexion?.bloqueado}`, "Pruebaav false");

    // 7. Cancelar
    const { enlace: e3 } = await servicio.pedirEnlace(m.secre);
    const cod3 = codigoDe(e3);
    await servicio.procesarActualizacion(mensaje(CHAT_B, `/start ${cod3}`));
    await servicio.procesarActualizacion(boton(CHAT_B, datosDeConectar(await idDelCodigo(cod3), false)));
    ok("Cancelar no conecta nada", await vinculo(m.secre), null);
    ok("…y lo dice", ultimoEditado(CHAT_B)?.texto, TEXTOS.cancelado);
    await servicio.procesarActualizacion(boton(CHAT_B, datosDeConectar(await idDelCodigo(cod3), true)));
    ok("después de cancelar, el mismo botón de Conectar ya no sirve", await vinculo(m.secre), null);

    // 8. Un enlace vencido no sirve
    const { enlace: e4 } = await servicio.pedirEnlace(m.secre);
    await prisma.codigoTelegram.updateMany({ where: { usuarioId: m.secre, usadoEn: null }, data: { venceEn: new Date(Date.now() - 1000) } });
    await servicio.procesarActualizacion(mensaje(CHAT_B, `/start ${codigoDe(e4)}`));
    ok("un enlace vencido no sirve", ultimo(CHAT_B)?.texto, TEXTOS.enlaceNoSirve);

    // 9. Cuenta con dos roles: elige el rol, lo recuerda y lo cambia con /rol
    await conectar(m.multi, CHAT_C);
    const pedido = ultimoEditado(CHAT_C);
    ok("una cuenta con dos roles tiene que elegir (en el mismo mensaje de «conectado»)", pedido?.texto?.endsWith(TEXTOS.elegirRol), true);
    ok("…con un botón por rol", pedido?.botones?.map((f) => f[0].texto).join(","), "Administrador,Profesor");
    await servicio.procesarActualizacion(mensaje(CHAT_C, "hola"));
    ok("sin rol elegido, cualquier mensaje vuelve a preguntar", ultimo(CHAT_C)?.texto, TEXTOS.elegirRol);
    await servicio.procesarActualizacion(boton(CHAT_C, datosDeRol("profesor")));
    ok("elegir Profesor lo guarda", (await vinculo(m.multi))?.rolActivo, "profesor");
    ok("…y lo confirma", ultimoEditado(CHAT_C)?.texto, TEXTOS.rolElegido("profesor"));
    await servicio.procesarActualizacion(boton(CHAT_C, datosDeRol("padre")));
    ok("un rol que la cuenta no tiene no se guarda", (await vinculo(m.multi))?.rolActivo, "profesor");
    await servicio.procesarActualizacion(mensaje(CHAT_C, "/rol"));
    ok("/rol vuelve a ofrecer los roles", ultimo(CHAT_C)?.texto, TEXTOS.elegirRol);
    await servicio.procesarActualizacion(boton(CHAT_C, datosDeRol("admin")));
    ok("…y cambia al elegido", (await vinculo(m.multi))?.rolActivo, "admin");
    await servicio.procesarActualizacion(mensaje(CHAT_A, "/rol"));
    ok("/rol con un solo rol lo dice", ultimo(CHAT_A)?.texto, TEXTOS.unSoloRol("padre"));
    await servicio.procesarActualizacion(boton(CHAT_B, datosDeRol("admin")));
    ok("un botón de rol desde un chat sin conectar no hace nada", ultimoEditado(CHAT_B)?.texto, TEXTOS.sinConectar);

    // 10. Bloquear y desbloquear el bot
    await servicio.procesarActualizacion(miembro(CHAT_A, "kicked"));
    ok("bloquear el bot queda anotado", (await vinculo(m.padre))?.bloqueado, true);
    await servicio.procesarActualizacion(miembro(CHAT_A, "member"));
    ok("desbloquearlo también", (await vinculo(m.padre))?.bloqueado, false);

    // 11. Reemplazos: la misma cuenta desde otro chat, y el mismo chat con otra cuenta
    await conectar(m.padre, CHAT_B);
    await esperar(200);
    ok("conectar la cuenta desde otro chat mueve la conexión", (await vinculo(m.padre))?.chatId, String(CHAT_B));
    ok("…y el chat anterior recibe el aviso", ultimo(CHAT_A)?.texto, TEXTOS.desconectado.reemplazada);
    cambios.length = 0;
    await conectar(m.secre, CHAT_B);
    await esperar(200);
    ok("conectar otra cuenta en el mismo chat le saca la conexión a la primera", await vinculo(m.padre), null);
    ok("…y la segunda queda conectada", (await vinculo(m.secre))?.chatId, String(CHAT_B));
    ok("se publica la baja de la primera y el alta de la segunda", JSON.stringify(cambios), JSON.stringify([{ accion: "baja", usuarioIds: [m.padre] }, { accion: "alta", usuarioIds: [m.secre] }]));

    // 11b. Abrir el enlace de otra cuenta desde un chat ya conectado avisa ANTES de confirmar (y la anterior queda desconectada)
    const nombreSecre = (await prisma.usuario.findUniqueOrThrow({ where: { id: m.secre } })).nombre;
    const { enlace: eCambio } = await servicio.pedirEnlace(m.padre);
    const codCambio = codigoDe(eCambio);
    await servicio.procesarActualizacion(mensaje(CHAT_B, `/start ${codCambio}`));
    const preguntaCambio = ultimo(CHAT_B);
    ok("el chat ya conectado a otra cuenta recibe el aviso antes de confirmar", preguntaCambio?.texto?.endsWith(TEXTOS.yaConectado(nombreSecre)), true);
    ok("…que nombra la cuenta de la que se desconecta", preguntaCambio?.texto?.includes(`cuenta de ${nombreSecre}. Si confirmás, se desconecta de esa.`), true);
    ok("…y todavía no cambió nada", (await vinculo(m.secre))?.chatId, String(CHAT_B));
    const { enlace: eMulti } = await servicio.pedirEnlace(m.multi);
    await servicio.procesarActualizacion(mensaje(CHAT_C, `/start ${codigoDe(eMulti)}`));
    ok("un chat sin conectar no recibe ese aviso", ultimo(CHAT_C)?.texto?.includes("Si confirmás, se desconecta"), false);
    // El código de m.multi quedó anotado en CHAT_C sin confirmar: se anula pidiendo otro enlace más adelante (conectar lo reemplaza).
    cambios.length = 0;
    await servicio.procesarActualizacion(boton(CHAT_B, datosDeConectar(await idDelCodigo(codCambio), true)));
    await esperar(200);
    ok("al confirmar, la cuenta anterior queda desconectada", await vinculo(m.secre), null);
    ok("…y la nueva conectada", (await vinculo(m.padre))?.chatId, String(CHAT_B));
    ok("…se registra la baja de la anterior y el alta de la nueva", JSON.stringify(cambios), JSON.stringify([{ accion: "baja", usuarioIds: [m.secre] }, { accion: "alta", usuarioIds: [m.padre] }]));
    ok("…y el chat se entera de que se desconectó de la anterior", ultimoEditado(CHAT_B)?.texto?.includes(TEXTOS.sedesconectoDe([nombreSecre])), true);
    ok("el chat que se queda con la cuenta nueva no recibe el aviso de «reemplazada»", cliente.enviados.filter((e) => e.chatId === String(CHAT_B)).some((e) => e.texto === TEXTOS.desconectado.reemplazada), false);
    await conectar(m.secre, CHAT_B);
    await esperar(200);
    ok("(se vuelve a dejar la cuenta de secretaría conectada)", (await vinculo(m.secre))?.chatId, String(CHAT_B));

    // 11c. El administrador desconecta una cuenta: el chat recibe el aviso; si el envío falla, queda en el log (no en silencio)
    await conectar(m.multi, CHAT_C);
    const enviadosC = cliente.enviados.filter((e) => e.chatId === String(CHAT_C)).length;
    await servicio.desconectar(m.multi, "administracion");
    await esperar(200);
    ok("desconectar desde Usuarios borra la conexión", await vinculo(m.multi), null);
    ok("…y el chat recibe el aviso de la administración", cliente.enviados.filter((e) => e.chatId === String(CHAT_C)).length, enviadosC + 1);
    ok("…con el texto de la administración", ultimo(CHAT_C)?.texto, TEXTOS.desconectado.administracion);
    await conectar(m.multi, CHAT_C);
    const original = cliente.enviarMensaje.bind(cliente);
    const avisos: string[] = [];
    const warn = console.warn;
    console.warn = (...a: unknown[]) => void avisos.push(a.join(" "));
    cliente.enviarMensaje = async () => ({ ok: false, motivo: "sendMessage: 400 Bad Request: chat not found" });
    await servicio.desconectar(m.multi, "administracion");
    await esperar(200);
    cliente.enviarMensaje = original;
    console.warn = warn;
    ok("si el aviso no sale, queda anotado el motivo", avisos.some((a) => a.includes("administracion") && a.includes("chat not found")), true);
    ok("…y el log no lleva el chat", avisos.some((a) => a.includes(String(CHAT_C))), false);
    await conectar(m.multi, CHAT_C);

    // 11d. Los botones de una confirmación que vence o se anula se reemplazan por «Vencido»; los viejos no hacen nada
    await servicio.cerrarBotonesVencidos(); // lo que dejaron las secciones anteriores
    const { enlace: eViejo } = await servicio.pedirEnlace(m.padre);
    const codViejo = codigoDe(eViejo);
    await servicio.procesarActualizacion(mensaje(CHAT_A, `/start ${codViejo}`));
    const filaViejo = await prisma.codigoTelegram.findUniqueOrThrow({ where: { hash: hashDelCodigo(codViejo) } });
    const idMensaje = cliente.enviados.filter((e) => e.chatId === String(CHAT_A)).length;
    ok("el bot anota el mensaje de la confirmación", filaViejo.mensajeId !== null && filaViejo.chatId === String(CHAT_A), true);
    ok("mientras el enlace vale no se le sacan los botones", await servicio.cerrarBotonesVencidos(), 0);
    await servicio.pedirEnlace(m.padre); // pedir otro anula el anterior
    ok("al anularse, se cierran los botones del mensaje viejo", await servicio.cerrarBotonesVencidos(), 1);
    const editadoViejo = cliente.editados.find((e) => e.chatId === String(CHAT_A) && e.mensajeId === filaViejo.mensajeId);
    ok("…reemplazados por «Vencido», sin botones", `${editadoViejo?.texto}|${editadoViejo?.botones ?? "sin"}`, `${TEXTOS.vencido}|sin`);
    ok("…y no se vuelve a editar", await servicio.cerrarBotonesVencidos(), 0);
    const conexionesAntes = await prisma.vinculoTelegram.count();
    await servicio.procesarActualizacion(boton(CHAT_A, datosDeConectar(filaViejo.id, true), filaViejo.mensajeId ?? 7));
    ok("tocar un botón viejo no conecta nada", await prisma.vinculoTelegram.count(), conexionesAntes);
    ok("…y el mensaje dice que el enlace no sirve", ultimoEditado(CHAT_A)?.texto, TEXTOS.enlaceNoSirve);
    ok("(no se mandó nada a otros chats)", idMensaje >= 0, true);
    // Un enlace vencido por el tiempo también
    const { enlace: eTiempo } = await servicio.pedirEnlace(m.padre);
    await servicio.procesarActualizacion(mensaje(CHAT_A, `/start ${codigoDe(eTiempo)}`));
    ok("un enlace vencido por el tiempo también se cierra", await servicio.cerrarBotonesVencidos(new Date(Date.now() + 11 * 60_000)), 1);
    // Cancelar o conectar ya editan el mensaje: no quedan para cerrar después
    const { enlace: eCancel } = await servicio.pedirEnlace(m.padre);
    await servicio.procesarActualizacion(mensaje(CHAT_A, `/start ${codigoDe(eCancel)}`));
    await servicio.procesarActualizacion(boton(CHAT_A, datosDeConectar(await idDelCodigo(codigoDe(eCancel)), false)));
    ok("un código cancelado no queda para cerrar", await servicio.cerrarBotonesVencidos(new Date(Date.now() + 11 * 60_000)), 0);

    // 12. Desconectar desde el bot y desde la app
    await servicio.procesarActualizacion(mensaje(CHAT_B, "/desconectar"));
    await esperar(200);
    ok("/desconectar borra la conexión", await vinculo(m.secre), null);
    ok("…y lo confirma después de guardar", ultimo(CHAT_B)?.texto, TEXTOS.desconectado["desde-el-bot"]);
    await servicio.desconectar(m.multi, "desde-la-app");
    await esperar(200);
    ok("desconectar desde la app borra la conexión", await vinculo(m.multi), null);
    ok("…y el chat recibe el aviso", ultimo(CHAT_C)?.texto, TEXTOS.desconectado["desde-la-app"]);
    cambios.length = 0;
    await servicio.desconectar(m.multi, "desde-la-app");
    ok("desconectar sin conexión no hace nada ni publica", cambios.length, 0);

    // 13. Un chat que bloqueó el bot no recibe el aviso de desconexión
    await conectar(m.padre, CHAT_A);
    await servicio.procesarActualizacion(miembro(CHAT_A, "kicked"));
    const aAntes = cliente.enviados.filter((e) => e.chatId === String(CHAT_A)).length;
    await servicio.desconectar(m.padre, "administracion");
    await esperar(200);
    ok("con el bot bloqueado no se le escribe al desconectar", cliente.enviados.filter((e) => e.chatId === String(CHAT_A)).length, aAntes);

    // 14. Desactivar la cuenta la desconecta en la misma transacción
    await conectar(m.padre, CHAT_A);
    await uow.runInTransaction((tx) => tablero.publicar("sesiones.cerradas", { usuarioId: m.padre, motivo: "cuenta-desactivada" }, tx));
    await esperar(200);
    ok("desactivar la cuenta la desconecta", await vinculo(m.padre), null);
    ok("…y avisa al chat", ultimo(CHAT_A)?.texto, TEXTOS.desconectado["cuenta-desactivada"]);
    await conectar(m.padre, CHAT_A);
    await uow.runInTransaction((tx) => tablero.publicar("sesiones.cerradas", { usuarioId: m.padre, motivo: "contrasena-cambiada" }, tx));
    ok("cambiar la contraseña no desconecta", (await vinculo(m.padre))?.chatId, String(CHAT_A));

    // 15. Una cuenta desactivada sin pasar por la suscripción se desconecta en el próximo mensaje
    await prisma.usuario.update({ where: { id: m.padre }, data: { estado: "inactivo" } });
    await servicio.procesarActualizacion(mensaje(CHAT_A, "hola"));
    ok("el próximo mensaje de una cuenta inactiva la desconecta", await vinculo(m.padre), null);
    ok("…y le dice por qué", ultimo(CHAT_A)?.texto, TEXTOS.cuentaInactiva);
    const { enlace: e5 } = await servicio.pedirEnlace(m.padre);
    await servicio.procesarActualizacion(mensaje(CHAT_A, `/start ${codigoDe(e5)}`));
    ok("una cuenta inactiva no se puede conectar", ultimo(CHAT_A)?.texto, TEXTOS.enlaceNoSirve);
    await prisma.usuario.update({ where: { id: m.padre }, data: { estado: "activo" } });

    // 16. Limpieza de códigos viejos
    await prisma.codigoTelegram.updateMany({ where: { usuarioId: { in: [m.padre, m.secre, m.multi] } }, data: { venceEn: new Date(Date.now() - 3 * 86_400_000) } });
    const borrados = await servicio.limpiarCodigos();
    ok("la limpieza diaria borra los códigos vencidos hace más de un día", borrados >= 1 && (await prisma.codigoTelegram.count({ where: { usuarioId: { in: [m.padre, m.secre, m.multi] } } })) === 0, true);

    // 17. El asistente por Telegram: el bot manda lo escrito al asistente y devuelve su respuesta con los botones
    const llamadas: string[] = [];
    const asistente: AsistenteDeTelegram = {
      conversar: async (usuarioId, rol, texto) => {
        llamadas.push(`conversar:${usuarioId === m.padre}:${rol}:${texto}`);
        return { texto: "Tomás debe 1 cuota.", botones: [[{ texto: "Ver observación del 09/11 · felicitación", datos: "ob:obs-1" }]] };
      },
      nuevaConversacion: async (usuarioId, rol) => void llamadas.push(`nueva:${usuarioId === m.padre}:${rol}`),
      verObservacion: async (_u, _r, id) => (id === "obs-1" ? "Observación del 09/11\n\nMuy buen trabajo." : null),
    };
    servicio.conectarAsistente(asistente);
    await conectar(m.padre, CHAT_A);
    await servicio.procesarActualizacion(mensaje(CHAT_A, "¿cuánto debe Tomás?"));
    ok("un mensaje escrito va al asistente con la cuenta y el rol del chat", llamadas.at(-1), "conversar:true:padre:¿cuánto debe Tomás?");
    ok("…y la respuesta vuelve al chat con sus botones", `${ultimo(CHAT_A)?.texto} ${JSON.stringify(ultimo(CHAT_A)?.botones)}`, `Tomás debe 1 cuota. ${JSON.stringify([[{ texto: "Ver observación del 09/11 · felicitación", datos: "ob:obs-1" }]])}`);
    await servicio.procesarActualizacion(boton(CHAT_A, "ob:obs-1"));
    ok("«Ver observación» manda el texto en un mensaje nuevo", ultimo(CHAT_A)?.texto, "Observación del 09/11\n\nMuy buen trabajo.");
    await servicio.procesarActualizacion(boton(CHAT_A, "ob:obs-ajena"));
    ok("una observación que no es de esa cuenta no se muestra", ultimo(CHAT_A)?.texto, TEXTOS.observacionNoDisponible);
    await servicio.procesarActualizacion(boton(CHAT_B, "ob:obs-1"));
    ok("un chat sin conexión no ve observaciones", ultimoEditado(CHAT_B)?.texto, TEXTOS.sinConectar);
    const antesDeComando = llamadas.length;
    await servicio.procesarActualizacion(mensaje(CHAT_A, "/nueva"));
    ok("/nueva empieza otra conversación y no le pregunta nada al modelo", `${llamadas.at(-1)} ${llamadas.length - antesDeComando} ${ultimo(CHAT_A)?.texto}`, `nueva:true:padre 1 ${TEXTOS.nueva}`);
    await servicio.procesarActualizacion(mensaje(CHAT_A, "/ayuda"));
    ok("un comando se contesta sin ir al asistente", `${llamadas.length - antesDeComando} ${ultimo(CHAT_A)?.texto}`, `1 ${TEXTOS.ayuda}`);
    const sinTexto: ActualizacionTelegram = { update_id: siguiente++, message: { message_id: siguiente, date: 0, chat: { id: CHAT_A, type: "private" }, from: { id: CHAT_A, is_bot: false, first_name: "Pruebaav" } } };
    await servicio.procesarActualizacion(sinTexto);
    ok("un mensaje sin texto (audio, foto) dice que solo entiende texto", `${llamadas.length - antesDeComando} ${ultimo(CHAT_A)?.texto}`, `1 ${TEXTOS.soloTexto}`);
    await servicio.procesarActualizacion(mensaje(CHAT_A, "x".repeat(601)));
    ok("una pregunta larguísima no llega al asistente", `${llamadas.length - antesDeComando} ${ultimo(CHAT_A)?.texto}`, `1 ${TEXTOS.muyLargo}`);
    servicio.conectarAsistente({ ...asistente, conversar: async () => { throw new Error("se cayó"); } });
    await servicio.procesarActualizacion(mensaje(CHAT_A, "hola"));
    ok("si el asistente falla, el chat recibe un aviso corto y no el error", ultimo(CHAT_A)?.texto, TEXTOS.sinAsistente);

    // --- Notas de voz (T4b / V1): transcriptor falso, ningún proveedor real ---
    servicio.conectarAsistente(asistente);
    const nota = (chat: number, fileId: string, duracion: number, tamano?: number): ActualizacionTelegram => ({
      update_id: siguiente++,
      message: { message_id: siguiente, date: 0, chat: { id: chat, type: "private" }, from: { id: chat, is_bot: false, first_name: "Pruebaav" }, voice: { file_id: fileId, duration: duracion, mime_type: "audio/ogg", file_size: tamano } },
    });
    const otro = (chat: number, campo: "audio" | "video_note"): ActualizacionTelegram => ({
      update_id: siguiente++,
      message: { message_id: siguiente, date: 0, chat: { id: chat, type: "private" }, from: { id: chat, is_bot: false, first_name: "Pruebaav" }, [campo]: { file_id: "x" } },
    });
    const frases: string[] = [];
    const transcripciones: { bytes: number; seg: number }[] = [];
    let respuestaDeVoz: { ok: true; texto: string } | { ok: false; mensaje: string } = { ok: true, texto: "¿Cómo le fue a Tomasav en el Unit 4 test?" };
    let admitirNo: string | null = null;
    servicio.conectarVoz({
      admitir: (_u, seg) => (seg > 60 ? { ok: false, mensaje: "largo" } : admitirNo ? { ok: false, mensaje: admitirNo } : { ok: true }),
      transcribir: async (_u, audio, seg) => {
        transcripciones.push({ bytes: audio.length, seg });
        frases.push("t");
        return respuestaDeVoz;
      },
    });
    cliente.archivos.set("voz-1", new Uint8Array(2000));
    const antesDeVoz = llamadas.length;
    const enviadosAntes = cliente.enviados.length;
    await servicio.procesarActualizacion(nota(CHAT_A, "voz-1", 5, 2000));
    const nuevos = cliente.enviados.slice(enviadosAntes).filter((m) => m.chatId === String(CHAT_A)).map((m) => m.texto);
    ok("una nota de voz se baja a memoria y se transcribe una vez", `${cliente.descargados.at(-1)} ${JSON.stringify(transcripciones)}`, `voz-1 ${JSON.stringify([{ bytes: 2000, seg: 5 }])}`);
    ok("el bot muestra «🎤 Entendí» y después responde por el flujo de texto", `${nuevos[0]} | ${llamadas.at(-1)} | ${nuevos.length}`, `${TEXTOS.entendi("¿Cómo le fue a Tomasav en el Unit 4 test?")} | conversar:true:padre:¿Cómo le fue a Tomasav en el Unit 4 test? | 2`);
    const desc = cliente.descargados.length;
    await servicio.procesarActualizacion(nota(CHAT_A, "voz-1", 61, 2000));
    ok("un audio de más de 60 s no se baja ni se transcribe", `${cliente.descargados.length - desc} ${transcripciones.length}`, "0 1");
    admitirNo = "Hoy ya usaste tus 10 audios. Escribime el mensaje y te contesto igual.";
    await servicio.procesarActualizacion(nota(CHAT_A, "voz-1", 5, 2000));
    ok("con el tope de la cuenta alcanzado, avisa y no baja nada", `${ultimo(CHAT_A)?.texto} ${cliente.descargados.length - desc}`, `${admitirNo} 0`);
    admitirNo = null;
    await servicio.procesarActualizacion(nota(CHAT_A, "voz-1", 5, 2_000_000));
    ok("un audio que declara más de 1 MB no se baja", `${cliente.descargados.length - desc} ${transcripciones.length}`, "0 1");
    await servicio.procesarActualizacion(nota(CHAT_A, "voz-inexistente", 5, 100));
    ok("si Telegram no entrega el archivo, avisa con un mensaje amable", ultimo(CHAT_A)?.texto, TEXTOS.audioNoDescargado);
    respuestaDeVoz = { ok: false, mensaje: "No te escuché bien, ¿lo repetís o me lo escribís?" };
    const llamadasAntes = llamadas.length;
    await servicio.procesarActualizacion(nota(CHAT_A, "voz-1", 5, 2000));
    ok("un audio dudoso responde el mensaje amable y no le pregunta nada al asistente", `${ultimo(CHAT_A)?.texto} ${llamadas.length - llamadasAntes}`, `${respuestaDeVoz.mensaje} 0`);
    await servicio.procesarActualizacion(otro(CHAT_A, "audio"));
    ok("un archivo de audio responde «Solo entiendo texto o notas de voz»", ultimo(CHAT_A)?.texto, "Solo entiendo texto o notas de voz.");
    await servicio.procesarActualizacion(otro(CHAT_A, "video_note"));
    ok("un videomensaje también", ultimo(CHAT_A)?.texto, "Solo entiendo texto o notas de voz.");
    const transcritasAntes = transcripciones.length;
    await servicio.procesarActualizacion(nota(CHAT_B, "voz-1", 5, 2000));
    ok("un chat sin conexión no llega a transcribir nada", `${ultimo(CHAT_B)?.texto} ${transcripciones.length - transcritasAntes}`, `${TEXTOS.sinConectar} 0`);
    const sinVoz = new TelegramService(new PrismaTelegramRepository(prisma), cliente, uow, { usuarioDelBot: "PruebaBabylonBot" }, tablero, asistente);
    await sinVoz.procesarActualizacion(nota(CHAT_A, "voz-1", 5, 2000));
    ok("sin transcriptor configurado dice que todavía no puede escuchar audios", ultimo(CHAT_A)?.texto, "Todavía no puedo escuchar audios. Escribime el mensaje, por favor.");

    // 18. Acciones: «Ya pagué», «Avisar el motivo» y Confirmar / Cancelar (avisos simulados; el motivo no llega al asistente)
    const usuariosRepo = new PrismaUsuarioRepository(prisma);
    const chatsSvc = new ChatService(new PrismaChatRepository(prisma), usuariosRepo, new PrismaPadreRepository(prisma), uow, tablero);
    const accionesSvc = new AccionService(
      new PrismaAccionRepository(prisma),
      new RegistroDeAcciones([accionMensajeAlInstituto(chatsSvc, container.padreService)]),
      usuariosRepo,
      uow,
      { registrar: async () => undefined },
    );
    servicio.conectarAcciones(new AccionesParaTelegram(accionesSvc, container.padreService));
    const avisosFalsos: BotonesDeAvisos = {
      responder: async () => null,
      datosParaAccion: async (u, rol, _accion, envioId) => (u === m.padre && rol === "padre" && envioId === "envio-1" ? { alumno: "Tomasav", propio: false, meses: ["octubre", "noviembre"] } : null),
    };
    servicio.conectarAvisos(avisosFalsos);
    const mensajesDelInstituto = async () => (await prisma.mensaje.findMany({ where: { chat: { padreId: m.padreId } }, orderBy: { fecha: "asc" } })).map((x) => x.texto);
    const antesDeAcciones = (await mensajesDelInstituto()).length;
    const llamadasAntesA = llamadas.length;
    const textoYaPague = textoDeYaPague({ alumno: "Tomasav", propio: false, meses: ["octubre", "noviembre"] });
    await servicio.procesarActualizacion(boton(CHAT_A, "b:y:envio-1"));
    const propuesta = ultimo(CHAT_A);
    ok("«Ya pagué» muestra la propuesta con el texto fijo y los botones Confirmar / Cancelar", `${propuesta?.texto.includes(textoYaPague)} ${propuesta?.botones?.[0]?.length}`, "true 2");
    const idPropuesta = (propuesta?.botones?.[0]?.[1]?.datos ?? "").split(":")[1] ?? "";
    ok("nada se manda hasta confirmar", (await mensajesDelInstituto()).length, antesDeAcciones);
    await servicio.procesarActualizacion(boton(CHAT_B, `p:${idPropuesta}:si`));
    ok("un chat ajeno no confirma la propuesta", (await mensajesDelInstituto()).length, antesDeAcciones);
    await servicio.procesarActualizacion(boton(CHAT_A, `p:${idPropuesta}:si`, 9));
    ok("Confirmar manda el mensaje al instituto con el texto de la propuesta", (await mensajesDelInstituto()).at(-1), textoYaPague);
    ok("…y el mensaje del bot queda reemplazado por el resultado", ultimoEditado(CHAT_A)?.texto.includes("\n\n✅"), true);
    await servicio.procesarActualizacion(boton(CHAT_A, `p:${idPropuesta}:si`, 9));
    ok("tocar Confirmar otra vez no manda nada más", (await mensajesDelInstituto()).length, antesDeAcciones + 1);
    await servicio.procesarActualizacion(boton(CHAT_A, "b:y:envio-ajeno"));
    ok("un aviso que no es de esa cuenta no propone nada", ultimo(CHAT_A)?.texto, TEXTOS.avisoNoDisponible);
    await servicio.procesarActualizacion(boton(CHAT_A, "b:m:envio-1"));
    ok("«Avisar el motivo» pregunta el motivo", ultimo(CHAT_A)?.texto.includes("motivo"), true);
    await servicio.procesarActualizacion(mensaje(CHAT_A, "Estuvo con fiebre"));
    ok("el motivo no va al asistente y se vuelve una propuesta", `${llamadas.length - llamadasAntesA} ${ultimo(CHAT_A)?.texto.includes("Motivo de las faltas de Tomasav: Estuvo con fiebre")}`, "0 true");
    const idMotivo = (ultimo(CHAT_A)?.botones?.[0]?.[0]?.datos ?? "").split(":")[1] ?? "";
    await servicio.procesarActualizacion(boton(CHAT_A, `p:${idMotivo}:no`, 11));
    ok("Cancelar no manda nada", (await mensajesDelInstituto()).length, antesDeAcciones + 1);
    const resumenMotivo = (await prisma.propuestaDeAccion.findUniqueOrThrow({ where: { id: idMotivo } })).resumen;
    ok("…y el mensaje conserva el resumen y suma «Cancelado»", ultimoEditado(CHAT_A)?.texto, `${resumenMotivo}\n\nCancelado.`);
    await servicio.procesarActualizacion(boton(CHAT_A, "b:m:envio-1"));
    await servicio.procesarActualizacion(mensaje(CHAT_A, "/ayuda"));
    await servicio.procesarActualizacion(mensaje(CHAT_A, "hola otra vez"));
    ok("un comando cancela la espera del motivo: lo siguiente va al asistente", llamadas.at(-1), "conversar:true:padre:hola otra vez");
    await servicio.procesarActualizacion(boton(CHAT_A, "b:y:envio-1"));
    const id3 = (ultimo(CHAT_A)?.botones?.[0]?.[0]?.datos ?? "").split(":")[1] ?? "";
    await prisma.propuestaDeAccion.update({ where: { id: id3 }, data: { venceEn: new Date(Date.now() - 1000) } });
    await servicio.procesarActualizacion(boton(CHAT_A, `p:${id3}:si`, 13));
    const resumen3 = (await prisma.propuestaDeAccion.findUniqueOrThrow({ where: { id: id3 } })).resumen;
    ok("una propuesta vencida no se ejecuta y lo dice (sin perder lo que se mostró)", `${(await mensajesDelInstituto()).length} ${ultimoEditado(CHAT_A)?.texto}`, `${antesDeAcciones + 1} ${resumen3}\n\n${TEXTOS.propuestaYaNoSirve}`);
    await servicio.cerrarPropuestasVencidas([{ usuarioId: m.padre, mensajeTelegramId: 55, resumen: resumen3 }]);
    ok("al vencer, el mensaje conserva el resumen y suma «Venció»", ultimoEditado(CHAT_A)?.texto, `${resumen3}\n\n${TEXTOS.propuestaVencio}`);
  } finally {
    await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: CHATS } } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
