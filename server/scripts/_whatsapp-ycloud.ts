// cubre: whatsapp, notificaciones, configuracion
// Lo propio de YCloud (siempre con un mensajero falso: nunca sale a la red): cada envío lleva su id como referencia; sin saldo el
// aviso no se pierde ni gasta intentos, la cola espera, el administrador recibe el aviso en la campana y al volver el saldo todo
// sigue solo; la bandeja del webhook guarda cada evento una sola vez y lo procesa después (estados, precio, un estado que se
// adelanta, sin saldo informado por el webhook); los mensajes de las familias abren la ventana de 24 h y los ecos no; el texto
// libre solo sale con la ventana abierta; el número también es de uso personal: lo de alguien que no es responsable (mensajes,
// ecos y estados de mensajes que no mandó el sistema) no se guarda en ningún lado y no se le escribe.
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { TableroDeAnuncios } from "../src/core/eventos";
import { container } from "../src/container";
import type { EventosDelSistema } from "../src/eventos";
import { PrismaAutomatizacionRepository } from "../src/modules/automatizaciones/automatizacion.repository.prisma";
import { PrismaConfiguracionRepository } from "../src/modules/configuraciones/configuracion.repository.prisma";
import { suscribirAvisos } from "../src/modules/notificaciones/notificacion.suscripciones";
import { PrismaDestinosDeAviso } from "../src/modules/whatsapp/whatsapp.destinos.prisma";
import type { Mensajero } from "../src/modules/whatsapp/whatsapp.mensajero";
import { MensajeroFalso } from "../src/modules/whatsapp/whatsapp.mensajero.falso";
import { PrismaEnvioWhatsappRepository } from "../src/modules/whatsapp/whatsapp.repository.prisma";
import { WhatsappService } from "../src/modules/whatsapp/whatsapp.service";
import { ok } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const uow = new PrismaUnitOfWork(prisma);
const repo = new PrismaEnvioWhatsappRepository(prisma);
const MIN = 60_000;
const DIA = 86_400_000;
// Las 12:00 de Argentina (dentro de la franja).
const MEDIODIA = new Date("2026-11-25T15:00:00Z");
// Teléfonos inventados (nunca de una familia real).
const TEL_FAMILIA = "5491100000001";
const TEL_SOLO_ECO = "5491100000002";
// Un contacto personal del dueño del número: no es el celular de ninguna ficha.
const TEL_PERSONAL = "5491100000009";
// El tablero real de los avisos: así se prueba también que quedarse sin saldo llega a la campana.
const tablero = new TableroDeAnuncios<EventosDelSistema>();
suscribirAvisos(tablero, container.notificacionService);
const servicioCon = (mensajero: Mensajero) =>
  new WhatsappService(repo, new PrismaAutomatizacionRepository(prisma), new PrismaConfiguracionRepository(prisma), new PrismaDestinosDeAviso(prisma), mensajero, uow, tablero);

(async () => {
  const inicio = new Date();
  const m = await crearMundo(prisma);
  const origen = await prisma.configuracion.findUnique({ where: { id: "instituto" } });
  const deudaOrigen = await prisma.automatizacion.findUnique({ where: { regla: "deuda_cuotas" } });
  try {
    let n = 0;
    await prisma.padre.update({ where: { id: m.padreId }, data: { telefono: "+5491155551234" } });
    await prisma.padre.update({ where: { id: m.padreAjenoId }, data: { telefono: `+${TEL_FAMILIA}` } });
    await prisma.padre.create({ data: { id: `${P}-padre-eco`, nombre: "Eco", apellido: "Pruebaav", telefono: `+${TEL_SOLO_ECO}` } });
    await prisma.automatizacion.updateMany({ where: { regla: "deuda_cuotas" }, data: { avisarPorWhatsapp: true } });
    await prisma.configuracion.upsert({
      where: { id: "instituto" },
      update: { whatsappActivadoDesde: new Date(MEDIODIA.getTime() - 60 * DIA), whatsappHoraDesde: 9, whatsappHoraHasta: 20, whatsappSinSaldoDesde: null },
      create: { id: "instituto", whatsappActivadoDesde: new Date(MEDIODIA.getTime() - 60 * DIA) },
    });
    const alerta = async (alumnoId: string) => {
      const id = `${P}-al${++n}`;
      await prisma.alertaAutomatica.updateMany({ where: { regla: "deuda_cuotas", alumnoId, cursoId: m.cursoId, resueltaEn: null }, data: { resueltaEn: MEDIODIA, motivoCierre: "resuelta" } });
      await prisma.alertaAutomatica.create({ data: { id, regla: "deuda_cuotas", alumnoId, cursoId: m.cursoId, nivel: 2, abiertaEn: new Date(MEDIODIA.getTime() - DIA) } });
      return id;
    };
    const envio = async (alertaId: string, alumnoId: string, extra: { estado?: string; mensajeIdProveedor?: string | null } = {}) => {
      const id = `${P}-env${++n}`;
      await prisma.envioWhatsapp.create({
        data: { id, alertaId, numero: 0, regla: "deuda_cuotas", alumnoId, padreId: m.padreId, telefono: "5491155551234", plantilla: "babylon_cuotas_vencidas", parametros: ["Marta", "Juan", "2"], estado: extra.estado ?? "pendiente", proximoIntentoEn: new Date(MEDIODIA.getTime() - MIN), creadoEn: new Date(MEDIODIA.getTime() - DIA / 2), mensajeIdProveedor: extra.mensajeIdProveedor ?? null, ...(extra.estado && extra.estado !== "pendiente" ? { enviadoEn: MEDIODIA } : {}) },
      });
      return id;
    };
    const fila = (id: string) => prisma.envioWhatsapp.findUniqueOrThrow({ where: { id } });
    const sinSaldoDesde = async () => (await prisma.configuracion.findUniqueOrThrow({ where: { id: "instituto" } })).whatsappSinSaldoDesde;
    const avisoDelAdmin = () => prisma.notificacion.findFirst({ where: { usuarioId: m.admin, rol: "admin", tipo: "whatsapp_sin_saldo" } });

    // (a) Cada envío viaja con su id como referencia (externalId)
    const e1 = await envio(await alerta(m.hijo1), m.hijo1);
    const falso = new MensajeroFalso([{ ok: true, mensajeId: `${P}-yc-1` }]);
    await servicioCon(falso).enviarPendientes(MEDIODIA);
    ok("el envío lleva su id como referencia", falso.enviados[0]?.referencia === e1, true);
    ok("y guarda el id de YCloud", (await fila(e1)).mensajeIdProveedor, `${P}-yc-1`);

    // (b) Sin saldo al enviar: vuelve a la cola sin gastar el intento, la cola espera y el administrador se entera
    const s1 = await envio(await alerta(m.hijo2), m.hijo2);
    const s2 = await envio(await alerta(m.hijo1), m.hijo1);
    const sinSaldo = new MensajeroFalso([{ ok: false, definitivo: false, sinSaldo: true, motivo: "YCloud rechazó el envío (403, BALANCE_INSUFFICIENT)" }]);
    await servicioCon(sinSaldo).enviarPendientes(MEDIODIA);
    ok("sin saldo: se probó un solo envío y la pasada se cortó", sinSaldo.enviados.length, 1);
    const tras = await fila(s1);
    ok("el envío sigue pendiente, sin gastar el intento", `${tras.estado} ${tras.intentos}`, "pendiente 0");
    ok("el otro tampoco se tocó", (await fila(s2)).estado, "pendiente");
    ok("queda marcado sin saldo desde ese momento", (await sinSaldoDesde())?.getTime(), MEDIODIA.getTime());
    ok("el administrador tiene el aviso en la campana", (await avisoDelAdmin())?.resueltaEn ?? "abierto", "abierto");
    ok("la secretaría no", await prisma.notificacion.count({ where: { usuarioId: m.secre, tipo: "whatsapp_sin_saldo" } }), 0);
    const mismoServicio = servicioCon(sinSaldo);
    await mismoServicio.enviarPendientes(new Date(MEDIODIA.getTime() + 20 * MIN));
    const antes = sinSaldo.enviados.length;
    await mismoServicio.enviarPendientes(new Date(MEDIODIA.getTime() + 21 * MIN));
    ok("mientras no hay saldo, la cola espera (no se prueba cada minuto)", sinSaldo.enviados.length, antes);

    // (c) Vuelve el saldo: sale, se borra la marca y el aviso de la campana se resuelve
    const conSaldo = new MensajeroFalso();
    await servicioCon(conSaldo).enviarPendientes(new Date(MEDIODIA.getTime() + 40 * MIN));
    ok("con saldo de nuevo, primero se prueba con uno solo", conSaldo.enviados.length, 1);
    ok("la marca de sin saldo se borra", await sinSaldoDesde(), null);
    ok("el aviso de la campana queda resuelto", (await avisoDelAdmin())?.resueltaEn !== null, true);
    await servicioCon(conSaldo).enviarPendientes(new Date(MEDIODIA.getTime() + 41 * MIN));
    ok("y en la pasada siguiente sale el resto", `${(await fila(s1)).estado} ${(await fila(s2)).estado}`, "enviado enviado");

    // (d) La bandeja del webhook guarda cada evento una sola vez y lo procesa después
    const servicio = servicioCon(new MensajeroFalso());
    const ycId = (await fila(e1)).mensajeIdProveedor as string;
    const entregado = { id: `${P}-evt-1`, type: "whatsapp.message.updated", apiVersion: "v2", createTime: MEDIODIA.toISOString(), whatsappMessage: { id: ycId, wabaId: "w", from: "+5493584000000", to: "+5491155551234", status: "delivered", externalId: e1, totalPrice: 0.026, currency: "USD", pricingCategory: "utility" } };
    await servicio.recibirEvento({ id: entregado.id, tipo: entregado.type, cuerpo: entregado });
    await servicio.recibirEvento({ id: entregado.id, tipo: entregado.type, cuerpo: entregado });
    ok("un evento repetido se guarda una sola vez", await prisma.eventoWhatsapp.count({ where: { id: entregado.id } }), 1);
    ok("guardar no procesa (el webhook responde enseguida)", (await fila(e1)).estado, "enviado");
    await servicio.procesarEventos();
    const e1b = await fila(e1);
    ok("al procesarlo: entregado, con el precio de YCloud", `${e1b.estado} ${e1b.precio} ${e1b.moneda} ${e1b.categoriaDePrecio}`, "entregado 0.026 USD utility");
    ok("y queda marcado como procesado", (await prisma.eventoWhatsapp.findUniqueOrThrow({ where: { id: entregado.id } })).procesadoEn !== null, true);
    await servicio.recibirEvento({ id: `${P}-evt-1b`, tipo: "whatsapp.message.updated", cuerpo: { ...entregado, id: `${P}-evt-1b`, whatsappMessage: { ...entregado.whatsappMessage, status: "failed", errorCode: "131026" } } });
    await servicio.procesarEventos();
    ok("un fallido informado después de entregado lo deja fallido (como con Meta)", (await fila(e1)).estado, "fallido");

    // (e) Un estado que se adelanta a que guardemos el id: se reintenta en la pasada siguiente
    const adelantado = await envio(await alerta(m.hijo2), m.hijo2);
    await prisma.envioWhatsapp.update({ where: { id: adelantado }, data: { proximoIntentoEn: new Date(Date.now() + DIA) } });
    const evAdelantado = { id: `${P}-evt-2`, type: "whatsapp.message.updated", whatsappMessage: { id: `${P}-yc-adelantado`, status: "delivered", externalId: adelantado } };
    await servicio.recibirEvento({ id: evAdelantado.id, tipo: evAdelantado.type, cuerpo: evAdelantado });
    await servicio.procesarEventos();
    const evFila = await prisma.eventoWhatsapp.findUniqueOrThrow({ where: { id: evAdelantado.id } });
    ok("si el envío todavía no figura como enviado, el evento queda para reintentar", `${evFila.procesadoEn === null} ${evFila.intentos}`, "true 1");
    await prisma.envioWhatsapp.update({ where: { id: adelantado }, data: { estado: "enviado", mensajeIdProveedor: `${P}-yc-adelantado`, enviadoEn: MEDIODIA } });
    await servicio.procesarEventos();
    ok("en la pasada siguiente se aplica", (await fila(adelantado)).estado, "entregado");

    // (f) Sin saldo informado por el webhook: el envío vuelve a la cola, no se da por perdido
    const porWebhook = await envio(await alerta(m.hijo1), m.hijo1, { estado: "enviado", mensajeIdProveedor: `${P}-yc-sin-saldo` });
    await servicio.recibirEvento({ id: `${P}-evt-3`, tipo: "whatsapp.message.updated", cuerpo: { id: `${P}-evt-3`, type: "whatsapp.message.updated", whatsappMessage: { id: `${P}-yc-sin-saldo`, status: "failed", errorCode: "BALANCE_INSUFFICIENT", externalId: porWebhook } } });
    await servicio.procesarEventos();
    const pw = await fila(porWebhook);
    ok("fallido por saldo en el webhook: vuelve a pendiente y sin el id viejo", `${pw.estado} ${pw.mensajeIdProveedor}`, "pendiente null");
    ok("y queda marcado sin saldo", (await sinSaldoDesde()) !== null, true);
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappSinSaldoDesde: null } });

    // (g) Mensajes de las familias, ecos del celular y la ventana de 24 h
    const ahora = new Date();
    await servicio.recibirEvento({ id: `${P}-evt-4`, tipo: "whatsapp.inbound_message.received", cuerpo: { id: `${P}-evt-4`, type: "whatsapp.inbound_message.received", whatsappInboundMessage: { id: `${P}-in-1`, from: `+${TEL_FAMILIA}`, type: "text", text: { body: "Hola" }, sendTime: new Date(ahora.getTime() - MIN).toISOString() } } });
    await servicio.recibirEvento({ id: `${P}-evt-5`, tipo: "whatsapp.smb.message.echoes", cuerpo: { id: `${P}-evt-5`, type: "whatsapp.smb.message.echoes", whatsappMessage: { id: `${P}-eco-1`, from: "+5493584000000", to: `+${TEL_SOLO_ECO}`, type: "text", text: { body: "Te esperamos" }, sendTime: ahora.toISOString() } } });
    // El número es de uso personal también: nada de esto es del instituto.
    const personales = [
      await servicio.recibirEvento({ id: `${P}-evt-6`, tipo: "contact.created", cuerpo: { id: `${P}-evt-6`, type: "contact.created", contactCreated: {} } }),
      await servicio.recibirEvento({ id: `${P}-evt-7`, tipo: "whatsapp.inbound_message.received", cuerpo: { id: `${P}-evt-7`, type: "whatsapp.inbound_message.received", whatsappInboundMessage: { id: `${P}-in-personal`, from: `+${TEL_PERSONAL}`, type: "text", text: { body: "¿Venís el sábado?" }, sendTime: ahora.toISOString() } } }),
      await servicio.recibirEvento({ id: `${P}-evt-8`, tipo: "whatsapp.smb.message.echoes", cuerpo: { id: `${P}-evt-8`, type: "whatsapp.smb.message.echoes", whatsappMessage: { id: `${P}-eco-personal`, from: "+5493584000000", to: `+${TEL_PERSONAL}`, type: "text", text: { body: "Sí, llevo algo" }, sendTime: ahora.toISOString() } } }),
      // Estado de un mensaje mandado desde la app (sin nuestra referencia).
      await servicio.recibirEvento({ id: `${P}-evt-9`, tipo: "whatsapp.message.updated", cuerpo: { id: `${P}-evt-9`, type: "whatsapp.message.updated", whatsappMessage: { id: `${P}-yc-personal`, to: `+${TEL_PERSONAL}`, status: "read" } } }),
    ];
    ok("lo que no es del instituto se descarta al llegar", personales.join(" "), "descartado descartado descartado descartado");
    ok("y no queda guardado en la bandeja", await prisma.eventoWhatsapp.count({ where: { id: { in: [`${P}-evt-6`, `${P}-evt-7`, `${P}-evt-8`, `${P}-evt-9`] } } }), 0);
    // Un evento que ya estaba en la bandeja (por ejemplo, de antes de que el celular dejara de ser de una ficha) tampoco se guarda al procesarlo.
    await prisma.eventoWhatsapp.create({ data: { id: `${P}-evt-10`, tipo: "whatsapp.inbound_message.received", cuerpo: { id: `${P}-evt-10`, type: "whatsapp.inbound_message.received", whatsappInboundMessage: { id: `${P}-in-personal-2`, from: `+${TEL_PERSONAL}`, type: "text", text: { body: "Hola" }, sendTime: ahora.toISOString() } } } });
    const textos = new MensajeroFalso();
    const conTextos = servicioCon(textos);
    await conTextos.procesarEventos();
    ok("el mensaje de la familia se guarda como entrante", (await prisma.mensajeWhatsapp.findUnique({ where: { id: `${P}-in-1` } }))?.direccion, "entrante");
    ok("lo que escribió el instituto desde el celular se guarda como eco", (await prisma.mensajeWhatsapp.findUnique({ where: { id: `${P}-eco-1` } }))?.direccion, "eco");
    ok("ningún mensaje personal quedó guardado", await prisma.mensajeWhatsapp.count({ where: { telefono: TEL_PERSONAL } }), 0);
    ok("el evento viejo de un número personal se da por procesado sin guardar el mensaje", (await prisma.eventoWhatsapp.findUniqueOrThrow({ where: { id: `${P}-evt-10` } })).procesadoEn !== null, true);
    ok("un celular argentino que llega sin el 9 se reconoce igual", await servicio.recibirEvento({ id: `${P}-evt-11`, tipo: "whatsapp.inbound_message.received", cuerpo: { id: `${P}-evt-11`, type: "whatsapp.inbound_message.received", whatsappInboundMessage: { id: `${P}-in-sin-9`, from: `+54${TEL_FAMILIA.slice(3)}`, type: "text", text: { body: "Hola" }, sendTime: new Date(ahora.getTime() - 2 * MIN).toISOString() } } }), "guardado");
    ok("nadie respondió solo a nada", `${textos.enviados.length} ${textos.textos.length}`, "0 0");
    ok("con un mensaje de la familia en las últimas 24 h: texto libre", await conTextos.formatoPara(TEL_FAMILIA), "texto");
    ok("un eco no abre la ventana: plantilla", await conTextos.formatoPara(TEL_SOLO_ECO), "plantilla");
    ok("pasadas 24 h, plantilla", await conTextos.formatoPara(TEL_FAMILIA, new Date(ahora.getTime() + DIA)), "plantilla");
    const r1 = await conTextos.enviarTextoLibre(TEL_FAMILIA, "Gracias, ya lo vemos.");
    ok("texto libre con la ventana abierta: sale y queda registrado", `${r1.ok} ${textos.textos.length} ${await prisma.mensajeWhatsapp.count({ where: { telefono: TEL_FAMILIA, direccion: "saliente" } })}`, "true 1 1");
    const r2 = await conTextos.enviarTextoLibre(TEL_SOLO_ECO, "Hola");
    ok("con la ventana cerrada no sale", `${r2.ok} ${textos.textos.length}`, "false 1");
    ok("el texto libre lleva nuestra referencia (así su estado se reconoce)", typeof textos.textos[0]?.referencia, "string");
    // Aunque tuviera la ventana abierta (un mensaje guardado a mano), a un número que no es de una ficha no se le escribe.
    await prisma.mensajeWhatsapp.create({ data: { id: `${P}-in-a-mano`, direccion: "entrante", telefono: TEL_PERSONAL, tipo: "text", texto: null, momento: ahora } });
    const r3 = await conTextos.enviarTextoLibre(TEL_PERSONAL, "Hola");
    ok("a un número que no es de un responsable no se le escribe", `${r3.ok} ${textos.textos.length}`, "false 1");

    // (h) Limpieza: los eventos procesados hace más de 30 días se borran; los pendientes nunca
    await prisma.eventoWhatsapp.update({ where: { id: entregado.id }, data: { procesadoEn: new Date(Date.now() - 31 * DIA) } });
    await prisma.eventoWhatsapp.create({ data: { id: `${P}-evt-viejo-pendiente`, tipo: "x", cuerpo: {}, recibidoEn: new Date(Date.now() - 40 * DIA), intentos: 10 } });
    await servicio.limpiarEventos();
    ok("se borra el evento procesado hace 31 días", await prisma.eventoWhatsapp.count({ where: { id: entregado.id } }), 0);
    ok("uno sin procesar queda (aunque sea viejo)", await prisma.eventoWhatsapp.count({ where: { id: `${P}-evt-viejo-pendiente` } }), 1);
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await prisma.eventoWhatsapp.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.mensajeWhatsapp.deleteMany({ where: { OR: [{ id: { startsWith: P } }, { telefono: { in: [TEL_FAMILIA, TEL_SOLO_ECO, TEL_PERSONAL] } }] } });
    await prisma.envioWhatsapp.deleteMany({ where: { OR: [{ id: { startsWith: P } }, { creadoEn: { gte: inicio } }] } });
    // El aviso de sin saldo pudo crearse también para los administradores reales: se borra el de esta prueba.
    await prisma.notificacion.deleteMany({ where: { tipo: "whatsapp_sin_saldo", creadaEn: { gte: inicio } } });
    await prisma.padre.deleteMany({ where: { id: `${P}-padre-eco` } });
    await limpiarMundo(prisma);
    await prisma.configuracion.updateMany({
      where: { id: "instituto" },
      data: { whatsappActivadoDesde: origen?.whatsappActivadoDesde ?? null, whatsappHoraDesde: origen?.whatsappHoraDesde ?? 9, whatsappHoraHasta: origen?.whatsappHoraHasta ?? 20, whatsappSinSaldoDesde: origen?.whatsappSinSaldoDesde ?? null },
    });
    await prisma.automatizacion.updateMany({ where: { regla: "deuda_cuotas" }, data: { avisarPorWhatsapp: deudaOrigen?.avisarPorWhatsapp ?? false } });
    await prisma.$disconnect();
    process.exit(0);
  }
})();
