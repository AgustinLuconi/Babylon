// cubre: whatsapp, automatizaciones
// WhatsApp en pausa (WHATSAPP_EN_PAUSA): aunque el aviso de una regla haya quedado encendido en la base, abrir una alerta no deja
// nada en el buzón de salida (la alerta sí se abre); el enviador no manda ni toca lo que ya estaba en la cola; no se crean
// recordatorios; el texto libre se rechaza; no se fija la fecha de activación; y el aviso por WhatsApp de las reglas no se puede
// cambiar (409), mientras que encender y apagar la regla sigue andando. Arma sus propios services con la pausa puesta (la API
// de la batería corre sin pausa para seguir probando la lógica guardada). Siempre con un mensajero falso: nunca sale a la red.
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { TableroDeAnuncios } from "../src/core/eventos";
import type { EventosDelSistema } from "../src/eventos";
import { AutomatizacionService } from "../src/modules/automatizaciones/automatizacion.service";
import { PrismaAutomatizacionRepository } from "../src/modules/automatizaciones/automatizacion.repository.prisma";
import { PrismaEvaluadoresDeReglas } from "../src/modules/automatizaciones/automatizacion.evaluadores.prisma";
import { PrismaConfiguracionRepository } from "../src/modules/configuraciones/configuracion.repository.prisma";
import { PrismaDestinosDeAviso } from "../src/modules/whatsapp/whatsapp.destinos.prisma";
import { MensajeroFalso } from "../src/modules/whatsapp/whatsapp.mensajero.falso";
import { PrismaEnvioWhatsappRepository } from "../src/modules/whatsapp/whatsapp.repository.prisma";
import { MOTIVO_PAUSA, WhatsappService } from "../src/modules/whatsapp/whatsapp.service";
import { suscribirWhatsapp } from "../src/modules/whatsapp/whatsapp.suscripciones";
import { ok } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const uow = new PrismaUnitOfWork(prisma);
const DIA = 86_400_000;
// Las 12:00 de Argentina de hoy: dentro de la franja horaria.
const mediodia = () => {
  const d = new Date();
  d.setUTCHours(15, 0, 0, 0);
  return d;
};
// Teléfono inventado (nunca de una familia real).
const TEL = "5491100000071";

const mensajero = new MensajeroFalso();
const servicio = (enPausa: boolean, tablero?: TableroDeAnuncios<EventosDelSistema>) =>
  new WhatsappService(new PrismaEnvioWhatsappRepository(prisma), new PrismaAutomatizacionRepository(prisma), new PrismaConfiguracionRepository(prisma), new PrismaDestinosDeAviso(prisma), mensajero, uow, tablero, { enPausa });
const tablero = new TableroDeAnuncios<EventosDelSistema>();
const pausado = servicio(true, tablero);
suscribirWhatsapp(tablero, pausado);
const automatizaciones = new AutomatizacionService(new PrismaAutomatizacionRepository(prisma), new PrismaEvaluadoresDeReglas(prisma), uow, tablero, { whatsappEnPausa: true });
const revisar = () => uow.runInTransaction((tx) => automatizaciones.evaluar(["deuda_cuotas"], tx));
const status = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return "sin error";
  } catch (e) {
    return `${(e as { statusCode?: number }).statusCode ?? "?"}`;
  }
};

(async () => {
  const inicio = new Date();
  const m = await crearMundo(prisma);
  const origen = {
    deuda: await prisma.automatizacion.findUnique({ where: { regla: "deuda_cuotas" } }),
    conf: await prisma.configuracion.findUnique({ where: { id: "instituto" } }),
  };
  try {
    await prisma.padre.update({ where: { id: m.padreId }, data: { telefono: `+${TEL}` } });
    // El aviso quedó ENCENDIDO en la base (como si se hubiera activado antes de la pausa) y el sistema ya conectado.
    await prisma.automatizacion.upsert({ where: { regla: "deuda_cuotas" }, update: { activa: true, umbral: 2, avisarPorWhatsapp: true, diasEntreAvisos: 7, recordarCadaDias: 2, maximoDeRecordatorios: 3 }, create: { regla: "deuda_cuotas", activa: true, umbral: 2, avisarPorWhatsapp: true, recordarCadaDias: 2 } });
    await prisma.configuracion.upsert({ where: { id: "instituto" }, update: { whatsappActivadoDesde: new Date(Date.now() - 30 * DIA), whatsappHoraDesde: 0, whatsappHoraHasta: 23, whatsappSinSaldoDesde: null }, create: { id: "instituto", whatsappActivadoDesde: new Date(Date.now() - 30 * DIA), whatsappHoraDesde: 0, whatsappHoraHasta: 23 } });
    for (const i of [1, 2]) {
      await prisma.cuota.create({ data: { id: `${P}-pausa-q${i}`, alumnoId: m.hijo1, mes: i, anio: 2081, montoBase: 1000, descuento: 0, montoFinal: 1000, vencimiento: new Date("2081-03-10T00:00:00Z"), estado: "vencida" } });
    }

    // 1. La alerta se abre (la app avisa igual) pero no queda nada en el buzón de salida
    await revisar();
    const alerta = await prisma.alertaAutomatica.findFirst({ where: { regla: "deuda_cuotas", alumnoId: m.hijo1, resueltaEn: null } });
    ok("en pausa la alerta de deuda se abre igual", alerta !== null, true);
    ok("en pausa no se encola ningún aviso, aunque el aviso de la regla esté encendido en la base", await prisma.envioWhatsapp.count({ where: { alumnoId: m.hijo1 } }), 0);

    // 2. Lo que ya estaba en la cola (de antes de la pausa) no sale ni se toca
    await uow.runInTransaction((tx) => servicio(false).encolarAvisos([{ id: alerta!.id, regla: "deuda_cuotas", alumnoId: m.hijo1, cursoId: alerta!.cursoId, nivel: 2, abiertaEn: alerta!.abiertaEn }], tx));
    await prisma.envioWhatsapp.updateMany({ where: { alumnoId: m.hijo1 }, data: { proximoIntentoEn: new Date(Date.now() - 60_000) } });
    ok("(preparación) hay un aviso pendiente de antes de la pausa", await prisma.envioWhatsapp.count({ where: { alumnoId: m.hijo1, estado: "pendiente" } }), 1);
    ok("en pausa el enviador no manda nada", await pausado.enviarPendientes(mediodia()), 0);
    ok("…y no llama al proveedor", mensajero.enviados.length, 0);
    const enCola = await prisma.envioWhatsapp.findFirstOrThrow({ where: { alumnoId: m.hijo1 } });
    ok("…y el aviso de la cola queda como estaba (pendiente, sin intentos)", `${enCola.estado} ${enCola.intentos}`, "pendiente 0");

    // 3. Recordatorios: con un aviso ya enviado hace días y la regla recordando cada 2 días, en pausa no se crea ninguno
    await prisma.envioWhatsapp.updateMany({ where: { alumnoId: m.hijo1 }, data: { estado: "enviado", enviadoEn: new Date(Date.now() - 5 * DIA), creadoEn: new Date(Date.now() - 5 * DIA), mensajeIdProveedor: "falso:previo" } });
    ok("en pausa no se crean recordatorios", await pausado.crearRecordatorios(mediodia()), 0);
    ok("…ni queda ninguno en la cola", await prisma.envioWhatsapp.count({ where: { alumnoId: m.hijo1, numero: { gt: 0 } } }), 0);

    // 4. Texto libre y fecha de activación
    const texto = await pausado.enviarTextoLibre(TEL, "hola");
    ok("en pausa el texto libre se rechaza con el motivo de la pausa", texto.ok === false ? texto.motivo : "salió", MOTIVO_PAUSA);
    ok("…sin llamar al proveedor", mensajero.textos.length, 0);
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: null } });
    await pausado.fijarActivacionSiCorresponde();
    ok("en pausa no se fija la fecha de activación", (await prisma.configuracion.findUniqueOrThrow({ where: { id: "instituto" } })).whatsappActivadoDesde, null);
    ok("el estado informa la pausa", (await pausado.estado()).enPausa, true);

    // Control: sin pausa, el mismo enviador sí manda lo pendiente (la prueba de arriba no pasa por accidente)
    await prisma.envioWhatsapp.updateMany({ where: { alumnoId: m.hijo1 }, data: { estado: "pendiente", enviadoEn: null, mensajeIdProveedor: null, proximoIntentoEn: new Date(mediodia().getTime() - 60_000) } });
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: new Date(Date.now() - 30 * DIA) } });
    ok("control: sin pausa el mismo aviso sí sale", await servicio(false).enviarPendientes(mediodia()), 1);

    // 5. El aviso por WhatsApp de la regla no se puede cambiar; la regla sí se enciende y se apaga
    ok("en pausa apagar el aviso por WhatsApp es 409", await status(() => automatizaciones.actualizar("deuda_cuotas", { avisarPorWhatsapp: false })), "409");
    ok("en pausa encenderlo también es 409", await status(() => automatizaciones.actualizar("deuda_cuotas", { avisarPorWhatsapp: true })), "409");
    ok("en pausa cambiar los días o los recordatorios es 409", await status(() => automatizaciones.actualizar("deuda_cuotas", { diasEntreAvisos: 3 })), "409");
    ok("…y la configuración guardada no cambió", JSON.stringify(await prisma.automatizacion.findUniqueOrThrow({ where: { regla: "deuda_cuotas" }, select: { avisarPorWhatsapp: true, diasEntreAvisos: true } })), JSON.stringify({ avisarPorWhatsapp: true, diasEntreAvisos: 7 }));
    ok("apagar la regla sigue andando", await status(() => automatizaciones.actualizar("deuda_cuotas", { activa: false })), "sin error");
    ok("…y encenderla también", await status(() => automatizaciones.actualizar("deuda_cuotas", { activa: true })), "sin error");
    ok("la alerta reabierta tampoco encola nada", await prisma.envioWhatsapp.count({ where: { alumnoId: m.hijo1, creadoEn: { gte: inicio } } }), 0);
    ok("cambiar el número de la regla sigue andando", await status(() => automatizaciones.actualizar("deuda_cuotas", { umbral: 3 })), "sin error");

  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await prisma.envioWhatsapp.deleteMany({ where: { OR: [{ creadoEn: { gte: inicio } }, { alumnoId: { startsWith: P } }] } });
    await limpiarMundo(prisma);
    await prisma.alertaAutomatica.deleteMany({ where: { abiertaEn: { gte: inicio } } });
    await prisma.alertaAutomatica.updateMany({ where: { resueltaEn: { gte: inicio } }, data: { resueltaEn: null, motivoCierre: null } });
    const base = { activa: true, umbral: 2, avisarPorWhatsapp: false, diasEntreAvisos: 7, recordarCadaDias: null, maximoDeRecordatorios: 3 };
    const { regla: _r, ...restaurar } = origen.deuda ?? { regla: "deuda_cuotas", ...base };
    await prisma.automatizacion.upsert({ where: { regla: "deuda_cuotas" }, update: restaurar, create: { regla: "deuda_cuotas", ...restaurar } });
    await prisma.configuracion.updateMany({ where: { id: "instituto" }, data: { whatsappActivadoDesde: origen.conf?.whatsappActivadoDesde ?? null, whatsappHoraDesde: origen.conf?.whatsappHoraDesde ?? 9, whatsappHoraHasta: origen.conf?.whatsappHoraHasta ?? 20, whatsappSinSaldoDesde: origen.conf?.whatsappSinSaldoDesde ?? null } });
    await uow.runInTransaction((tx) => automatizaciones.evaluar(["deuda_cuotas"], tx));
    await prisma.$disconnect();
    process.exit(0);
  }
})();
