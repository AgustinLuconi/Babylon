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
    ok("el mensaje de confirmación cambia a «conectado» sin botones", `${ultimoEditado(CHAT_A)?.texto}|${ultimoEditado(CHAT_A)?.botones ?? "sin"}`, `${TEXTOS.conectado("Pruebaav padre")}|sin`);
    ok("una cuenta de un solo rol no tiene que elegir rol", ultimo(CHAT_A)?.texto, TEXTOS.enConstruccion);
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
    const pedido = ultimo(CHAT_C);
    ok("una cuenta con dos roles tiene que elegir", pedido?.texto, TEXTOS.elegirRol);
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
  } finally {
    await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: CHATS } } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
