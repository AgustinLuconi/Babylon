// cubre: whatsapp, configuracion
// El enviador de WhatsApp (siempre con un mensajero falso: nunca sale a la red): manda lo pendiente dentro de la franja horaria,
// omite lo que ya no corresponde, reintenta lo transitorio, no manda dos veces con dos enviadores a la vez, y crea los
// recordatorios sin pasarse del máximo, sin la alerta cerrada y sin reiniciar la cuenta al reabrir una alerta.
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { PrismaAutomatizacionRepository } from "../src/modules/automatizaciones/automatizacion.repository.prisma";
import { PrismaConfiguracionRepository } from "../src/modules/configuraciones/configuracion.repository.prisma";
import type { EnvioWhatsapp } from "../src/modules/whatsapp/whatsapp.entity";
import { PrismaDestinosDeAviso } from "../src/modules/whatsapp/whatsapp.destinos.prisma";
import type { Mensajero, ResultadoDeEnvio } from "../src/modules/whatsapp/whatsapp.mensajero";
import { MensajeroDeRegistro } from "../src/modules/whatsapp/whatsapp.mensajero.registro";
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
// Las 12:00 de Argentina (dentro de la franja) y las 03:00 (fuera).
const MEDIODIA = new Date("2026-11-25T15:00:00Z");
const MADRUGADA = new Date("2026-11-25T06:00:00Z");
const servicioCon = (mensajero: Mensajero) =>
  new WhatsappService(repo, new PrismaAutomatizacionRepository(prisma), new PrismaConfiguracionRepository(prisma), new PrismaDestinosDeAviso(prisma), mensajero, uow);

(async () => {
  const inicio = new Date();
  const m = await crearMundo(prisma);
  const origen = {
    deuda: await prisma.automatizacion.findUnique({ where: { regla: "deuda_cuotas" } }),
    conf: await prisma.configuracion.findUnique({ where: { id: "instituto" } }),
  };
  try {
    let n = 0;
    await prisma.padre.update({ where: { id: m.padreId }, data: { telefono: "+5491155551234" } });
    await prisma.automatizacion.upsert({ where: { regla: "deuda_cuotas" }, update: { activa: true, avisarPorWhatsapp: true, diasEntreAvisos: 7, recordarCadaDias: null, maximoDeRecordatorios: 3 }, create: { regla: "deuda_cuotas", activa: true, umbral: 2, avisarPorWhatsapp: true } });
    await prisma.configuracion.upsert({ where: { id: "instituto" }, update: { whatsappActivadoDesde: new Date(MEDIODIA.getTime() - 60 * DIA), whatsappHoraDesde: 9, whatsappHoraHasta: 20 }, create: { id: "instituto", whatsappActivadoDesde: new Date(MEDIODIA.getTime() - 60 * DIA) } });
    // Hay a lo sumo una alerta abierta por regla, alumno y curso: las que no se miran como abiertas nacen cerradas.
    const alerta = async (alumnoId: string, c: { abierta?: boolean; abiertaHace?: number; nivel?: number; cursoId?: string | null } = {}) => {
      const id = `${P}-al${++n}`;
      const abiertaEn = new Date(MEDIODIA.getTime() - (c.abiertaHace ?? 10 * DIA));
      const cursoId = c.cursoId === undefined ? m.cursoId : c.cursoId;
      // Abrir una nueva cierra la anterior del mismo alumno y curso (a lo sumo una abierta).
      if (c.abierta !== false) await prisma.alertaAutomatica.updateMany({ where: { regla: "deuda_cuotas", alumnoId, cursoId, resueltaEn: null }, data: { resueltaEn: abiertaEn, motivoCierre: "resuelta" } });
      await prisma.alertaAutomatica.create({ data: { id, regla: "deuda_cuotas", alumnoId, cursoId, nivel: c.nivel ?? 2, abiertaEn, ...(c.abierta === false ? { resueltaEn: abiertaEn, motivoCierre: "resuelta" } : {}) } });
      return id;
    };
    const envio = async (alertaId: string, c: Partial<EnvioWhatsapp> = {}) => {
      const e: EnvioWhatsapp = {
        id: `${P}-env${++n}`,
        alertaId,
        numero: 0,
        regla: "deuda_cuotas",
        alumnoId: m.hijo1,
        padreId: m.padreId,
        telefono: "5491155551234",
        plantilla: "babylon_cuotas_vencidas",
        parametros: ["Marta", `Alumno${n}`, "2"],
        estado: "pendiente",
        intentos: 0,
        proximoIntentoEn: new Date(MEDIODIA.getTime() - MIN),
        mensajeIdProveedor: null,
        detalle: null,
        creadoEn: new Date(MEDIODIA.getTime() - MIN),
        enviadoEn: null,
        precio: null,
        moneda: null,
        categoriaDePrecio: null,
        agrupadoCon: null,
        ...c,
      };
      await repo.crearSiNoExiste(e);
      return e.id;
    };
    const fila = (id: string) => prisma.envioWhatsapp.findUniqueOrThrow({ where: { id } });
    // También los que crea el propio servicio (ids al azar): se reconocen por la alerta de prueba a la que pertenecen.
    const limpiarEnvios = () => prisma.envioWhatsapp.deleteMany({ where: { OR: [{ id: { startsWith: P } }, { alertaId: { startsWith: P } }] } });

    // (a) Manda lo pendiente: pasa a enviado con el id de Meta y la hora
    const falso = new MensajeroFalso([{ ok: true, mensajeId: "wamid.UNO" }]);
    const a1 = await alerta(m.hijo1);
    const id1 = await envio(a1);
    ok("enviarPendientes manda 1", await servicioCon(falso).enviarPendientes(MEDIODIA), 1);
    const f1 = await fila(id1);
    ok("queda enviado con el id de Meta y la hora de envío", `${f1.estado} ${f1.mensajeIdProveedor} ${f1.enviadoEn !== null}`, "enviado wamid.UNO true");
    ok("el mensajero recibió el pedido con la plantilla, el destino y el idioma", `${falso.enviados[0].plantilla} ${falso.enviados[0].destino} ${falso.enviados[0].idioma}`, "babylon_cuotas_vencidas 5491155551234 es_AR");

    // (b) Fuera de la franja no manda
    const idNoche = await envio(await alerta(m.hijo2));
    const falsoNoche = new MensajeroFalso();
    ok("de madrugada (03:00 de Argentina) no manda nada", await servicioCon(falsoNoche).enviarPendientes(MADRUGADA), 0);
    ok("y el envío sigue pendiente", (await fila(idNoche)).estado, "pendiente");
    await limpiarEnvios();

    // (c) Alerta cerrada antes de enviar: omitido, sin llamar a Meta
    const cerrada = await alerta(m.hijo1, { abierta: false });
    const idCerrada = await envio(cerrada);
    const falsoCerrada = new MensajeroFalso();
    ok("alerta cerrada: no se manda", await servicioCon(falsoCerrada).enviarPendientes(MEDIODIA), 0);
    ok("alerta cerrada: queda omitido con motivo y el mensajero no recibió nada", `${(await fila(idCerrada)).estado} ${Boolean((await fila(idCerrada)).detalle)} ${falsoCerrada.enviados.length}`, "omitido true 0");
    await limpiarEnvios();

    // Fuera de producción solo a la lista de pruebas
    const idPrueba = await envio(await alerta(m.hijo2));
    const falsoPruebas = new MensajeroFalso(undefined, "solo-pruebas", ["5493510000000"]);
    await servicioCon(falsoPruebas).enviarPendientes(MEDIODIA);
    ok("número fuera de la lista de pruebas: omitido por entorno de prueba y sin llamar", `${(await fila(idPrueba)).estado} ${(await fila(idPrueba)).detalle} ${falsoPruebas.enviados.length}`, "omitido entorno de prueba 0");
    await limpiarEnvios();

    // (d) Transitorio reintenta con espera creciente y a los 6 intentos queda en error; definitivo no reintenta
    const transitorio: ResultadoDeEnvio = { ok: false, definitivo: false, motivo: "Meta no responde" };
    const idT = await envio(await alerta(m.hijo2));
    const falsoT = new MensajeroFalso([transitorio]);
    await servicioCon(falsoT).enviarPendientes(MEDIODIA);
    const t1 = await fila(idT);
    ok("transitorio: sigue pendiente con 1 intento", `${t1.estado} ${t1.intentos}`, "pendiente 1");
    ok("transitorio: el próximo intento es posterior (espera creciente)", t1.proximoIntentoEn.getTime() > MEDIODIA.getTime(), true);
    for (let i = 2; i <= 5; i++) {
      await prisma.envioWhatsapp.update({ where: { id: idT }, data: { proximoIntentoEn: new Date(MEDIODIA.getTime() - MIN) } });
      await servicioCon(falsoT).enviarPendientes(MEDIODIA);
    }
    ok("al 5º intento fallido sigue pendiente", (await fila(idT)).estado, "pendiente");
    await prisma.envioWhatsapp.update({ where: { id: idT }, data: { proximoIntentoEn: new Date(MEDIODIA.getTime() - MIN) } });
    await servicioCon(falsoT).enviarPendientes(MEDIODIA);
    const t6 = await fila(idT);
    ok("al 6º intento fallido queda en error con el motivo", `${t6.estado} ${t6.intentos} ${t6.detalle}`, "error 6 Meta no responde");
    const idD = await envio(await alerta(m.hijo1));
    const falsoD = new MensajeroFalso([{ ok: false, definitivo: true, motivo: "Número sin WhatsApp" }]);
    await servicioCon(falsoD).enviarPendientes(MEDIODIA);
    ok("definitivo: error al primer intento, sin reintentar", `${(await fila(idD)).estado} ${(await fila(idD)).intentos} ${falsoD.enviados.length}`, "error 1 1");
    await limpiarEnvios();

    // (e) Dos enviadores a la vez: cada envío sale una sola vez
    const dosA = new MensajeroFalso();
    const dosB = new MensajeroFalso();
    const cuando: [string, string | null][] = [[m.hijo1, m.cursoId], [m.hijo2, m.cursoId], [m.hijo1, m.cursoMultiId], [m.hijo2, m.cursoMultiId], [m.hijo1, null]];
    for (const [alumnoId, cursoId] of cuando) await envio(await alerta(alumnoId, { cursoId }));
    const [x, y] = await Promise.all([servicioCon(dosA).enviarPendientes(MEDIODIA), servicioCon(dosB).enviarPendientes(MEDIODIA)]);
    // Son todos de la misma familia: según cuál los tome, salen en uno o en pocos mensajes, pero cada aviso una sola vez.
    ok("dos enviadores a la vez: los 5 avisos quedan enviados", await prisma.envioWhatsapp.count({ where: { alertaId: { startsWith: P }, estado: "enviado" } }), 5);
    const nombres = [...dosA.enviados, ...dosB.enviados].flatMap((p) => p.parametros[1].match(/Alumno\d+/g) ?? []);
    ok("sin repetir ningún aviso en dos mensajes", `${nombres.length} ${new Set(nombres).size}`, "5 5");
    ok("y salió un mensaje por grupo tomado (nunca más mensajes que avisos)", x + y >= 1 && x + y <= 5, true);
    await limpiarEnvios();

    // (f) Arriendo: un envío tomado por un enviador que murió no se reenvía antes de 5 minutos y sí después
    const idArr = await envio(await alerta(m.hijo2));
    await repo.reclamarPendientes(MEDIODIA, 10);
    const falsoArr = new MensajeroFalso();
    ok("arriendo: dentro de los 5 minutos no se reenvía", await servicioCon(falsoArr).enviarPendientes(MEDIODIA), 0);
    ok("arriendo: pasados los 5 minutos sí sale", await servicioCon(falsoArr).enviarPendientes(new Date(MEDIODIA.getTime() + 6 * MIN)), 1);
    ok("arriendo: queda enviado una sola vez", `${(await fila(idArr)).estado} ${falsoArr.enviados.length}`, "enviado 1");
    await limpiarEnvios();

    // Interruptor apagado: un aviso inicial que ya estaba en la cola no sale (apagar el aviso frena todo)
    await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { avisarPorWhatsapp: false } });
    const idApagado = await envio(await alerta(m.hijo2));
    const falsoApagado = new MensajeroFalso();
    ok("aviso apagado: el aviso inicial pendiente no se manda", await servicioCon(falsoApagado).enviarPendientes(MEDIODIA), 0);
    ok("aviso apagado: queda omitido con motivo y el mensajero no recibió nada", `${(await fila(idApagado)).estado} ${Boolean((await fila(idApagado)).detalle)} ${falsoApagado.enviados.length}`, "omitido true 0");
    await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { avisarPorWhatsapp: true } });
    await limpiarEnvios();

    // (j) El mensajero de registro: queda enviado con un id de registro
    const idReg = await envio(await alerta(m.hijo1));
    await servicioCon(new MensajeroDeRegistro()).enviarPendientes(MEDIODIA);
    ok("modo registro: enviado con id de registro", `${(await fila(idReg)).estado} ${(await fila(idReg)).mensajeIdProveedor?.startsWith("registro:")}`, "enviado true");
    await limpiarEnvios();

    // (g) Recordatorios
    await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { recordarCadaDias: 3, maximoDeRecordatorios: 2 } });
    const enviadoHace = (d: number) => ({ estado: "enviado" as const, enviadoEn: new Date(MEDIODIA.getTime() - d * DIA), creadoEn: new Date(MEDIODIA.getTime() - d * DIA) });
    const hijo = await prisma.alumno.findUniqueOrThrow({ where: { id: m.hijo1 } });
    const aR = await alerta(m.hijo1, { nivel: 2 });
    await envio(aR, enviadoHace(3));
    const svc = servicioCon(new MensajeroFalso());
    ok("recordatorio: toca a los 3 días y se crea 1", await svc.crearRecordatorios(MEDIODIA), 1);
    const r1 = await prisma.envioWhatsapp.findFirstOrThrow({ where: { alertaId: aR, numero: 1 } });
    ok("recordatorio: es el número 1, pendiente y con la plantilla de recordatorio", `${r1.estado} ${r1.plantilla}`, "pendiente babylon_cuotas_vencidas_recordatorio");
    ok("recordatorio: lleva el nivel actual de la alerta", JSON.stringify(r1.parametros), JSON.stringify(["Pruebaav", `${hijo.nombre} ${hijo.apellido}`, "2"]));
    ok("recordatorio: correrlo de nuevo no crea otro (hay uno pendiente)", await svc.crearRecordatorios(MEDIODIA), 0);
    await prisma.alertaAutomatica.update({ where: { id: aR }, data: { nivel: 4 } });
    await prisma.envioWhatsapp.update({ where: { id: r1.id }, data: { estado: "enviado", enviadoEn: new Date(MEDIODIA.getTime() - 3 * DIA), creadoEn: new Date(MEDIODIA.getTime() - 3 * DIA) } });
    ok("recordatorio 2: sale con el nivel de hoy", await svc.crearRecordatorios(MEDIODIA), 1);
    const r2 = await prisma.envioWhatsapp.findFirstOrThrow({ where: { alertaId: aR, numero: 2 } });
    ok("recordatorio 2: la cantidad es la actual (4)", (r2.parametros as string[])[2], "4");
    await prisma.envioWhatsapp.update({ where: { id: r2.id }, data: { estado: "enviado", enviadoEn: new Date(MEDIODIA.getTime() - 3 * DIA), creadoEn: new Date(MEDIODIA.getTime() - 3 * DIA) } });
    ok("máximo de recordatorios alcanzado: no se crea otro", await svc.crearRecordatorios(MEDIODIA), 0);
    // Cancelar el recordatorio pendiente y reintentar: no choca con el número ya usado
    await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { maximoDeRecordatorios: 5 } });
    await prisma.envioWhatsapp.update({ where: { id: r2.id }, data: { estado: "omitido", enviadoEn: null } });
    ok("un recordatorio omitido no bloquea el siguiente número", await svc.crearRecordatorios(MEDIODIA), 1);
    ok("el siguiente número es el 3 (no repite el 2)", await prisma.envioWhatsapp.count({ where: { alertaId: aR, numero: 3 } }), 1);
    await limpiarEnvios();
    await prisma.alertaAutomatica.update({ where: { id: aR }, data: { resueltaEn: MEDIODIA, motivoCierre: "resuelta" } });

    // Casos en que NO toca recordatorio
    const aC = await alerta(m.hijo2);
    await envio(aC, { ...enviadoHace(4), alumnoId: m.hijo2 });
    await prisma.alertaAutomatica.update({ where: { id: aC }, data: { resueltaEn: MEDIODIA, motivoCierre: "resuelta" } });
    ok("alerta cerrada: no hay recordatorio", await svc.crearRecordatorios(MEDIODIA), 0);
    await limpiarEnvios();
    const aS = await alerta(m.hijo2);
    await envio(aS, { estado: "sin-telefono", telefono: null, alumnoId: m.hijo2 });
    ok("aviso inicial sin teléfono: no hay recordatorio", await svc.crearRecordatorios(MEDIODIA), 0);
    await limpiarEnvios();
    await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { recordarCadaDias: null } });
    await envio(aS, { ...enviadoHace(30), alumnoId: m.hijo2 });
    ok("sin recordatorios configurados: no hay recordatorio", await svc.crearRecordatorios(MEDIODIA), 0);
    await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { recordarCadaDias: 3 } });

    // (h) Reabrir una alerta (apagar y prender la regla) no reinicia nada: el caso (regla, alumno, curso) conserva su aviso inicial y su cuenta
    await prisma.alertaAutomatica.update({ where: { id: aS }, data: { resueltaEn: MEDIODIA, motivoCierre: "regla-apagada" } });
    await alerta(m.hijo2);
    ok("alerta reabierta del mismo caso: hereda el aviso inicial que ya salió y sigue con sus recordatorios", await svc.crearRecordatorios(MEDIODIA), 1);
    await limpiarEnvios();

    // (i) Primera conexión: lo que se registró antes de conectar no genera recordatorios reales
    await prisma.alertaAutomatica.updateMany({ where: { id: { startsWith: P }, resueltaEn: null }, data: { resueltaEn: MEDIODIA, motivoCierre: "resuelta" } });
    const aV = await alerta(m.hijo1, { abiertaHace: 10 * DIA });
    await envio(aV, enviadoHace(4));
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: null } });
    ok("nunca conectado: lo registrado se trata como elegible y el recordatorio se crea", await svc.crearRecordatorios(MEDIODIA), 1);
    await prisma.envioWhatsapp.deleteMany({ where: { alertaId: aV, numero: 1 } });
    await servicioCon(new MensajeroDeRegistro()).fijarActivacionSiCorresponde(MEDIODIA);
    ok("en modo registro no se fija la fecha de activación", (await prisma.configuracion.findUniqueOrThrow({ where: { id: "instituto" } })).whatsappActivadoDesde, null);
    await servicioCon(new MensajeroFalso(undefined, "conectado")).fijarActivacionSiCorresponde(MEDIODIA);
    ok("al conectar por primera vez se fija la fecha de activación", (await prisma.configuracion.findUniqueOrThrow({ where: { id: "instituto" } })).whatsappActivadoDesde?.getTime(), MEDIODIA.getTime());
    ok("las alertas viejas ya no generan recordatorios reales", await svc.crearRecordatorios(MEDIODIA), 0);
    await servicioCon(new MensajeroFalso(undefined, "conectado")).fijarActivacionSiCorresponde(new Date(MEDIODIA.getTime() + DIA));
    ok("una vez fijada, no se vuelve a mover", (await prisma.configuracion.findUniqueOrThrow({ where: { id: "instituto" } })).whatsappActivadoDesde?.getTime(), MEDIODIA.getTime());

    // ---- Correcciones de la revisión independiente ----
    const recordatorio = "babylon_cuotas_vencidas_recordatorio" as const;
    const reiniciar = async () => {
      await limpiarEnvios();
      await prisma.alertaAutomatica.updateMany({ where: { id: { startsWith: P }, resueltaEn: null }, data: { resueltaEn: MEDIODIA, motivoCierre: "resuelta" } });
      await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { avisarPorWhatsapp: true, recordarCadaDias: 3, maximoDeRecordatorios: 5 } });
      await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: new Date(MEDIODIA.getTime() - 60 * DIA) } });
    };

    // (k) Un recordatorio que falla no se vuelve a crear cada minuto
    await reiniciar();
    const aK = await alerta(m.hijo1);
    await envio(aK, enviadoHace(4));
    await envio(aK, { numero: 1, estado: "error", plantilla: recordatorio, detalle: "plantilla rechazada", creadoEn: new Date(MEDIODIA.getTime() - MIN) });
    ok("un recordatorio en error no se vuelve a crear enseguida", await svc.crearRecordatorios(MEDIODIA), 0);
    await prisma.envioWhatsapp.deleteMany({ where: { alertaId: aK, numero: 1 } });
    ok("con el recordatorio por tocar se crea uno", await svc.crearRecordatorios(MEDIODIA), 1);
    await servicioCon(new MensajeroFalso([{ ok: false, definitivo: true, motivo: "plantilla rechazada" }])).enviarPendientes(MEDIODIA);
    ok("falla de forma definitiva: queda en error", (await prisma.envioWhatsapp.findFirstOrThrow({ where: { alertaId: aK, numero: 1 } })).estado, "error");
    let creados = 0;
    for (let i = 1; i <= 5; i++) creados += await svc.crearRecordatorios(new Date(MEDIODIA.getTime() + i * MIN));
    ok("y en los minutos siguientes no se crea ninguno más (el plazo corre desde el que falló)", creados, 0);

    // (l) Una alerta reabierta del mismo caso sigue con sus recordatorios y no reinicia el máximo
    await reiniciar();
    await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { maximoDeRecordatorios: 1 } });
    const aL1 = await alerta(m.hijo2);
    await envio(aL1, { ...enviadoHace(4), alumnoId: m.hijo2 });
    await envio(aL1, { numero: 1, ...enviadoHace(4), alumnoId: m.hijo2, plantilla: recordatorio });
    const aL2 = await alerta(m.hijo2); // reabierta: cierra la anterior y no tiene aviso inicial propio
    ok("reabrir no reinicia el máximo de recordatorios del caso", await svc.crearRecordatorios(MEDIODIA), 0);
    await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { maximoDeRecordatorios: 5 } });
    ok("con lugar, la alerta reabierta recibe su recordatorio", await svc.crearRecordatorios(MEDIODIA), 1);
    const rAL2 = await prisma.envioWhatsapp.findFirstOrThrow({ where: { alertaId: aL2 } });
    ok("es un recordatorio (número 1, plantilla de recordatorio), no un aviso inicial", `${rAL2.numero} ${rAL2.plantilla}`, `1 ${recordatorio}`);

    // (m) Lo que solo se registró (sin conexión) no cuenta como aviso que salió
    await reiniciar();
    const aM = await alerta(m.hijo1);
    await envio(aM, { ...enviadoHace(4), mensajeIdProveedor: "registro:abc" });
    ok("un aviso solo registrado no genera recordatorios reales", await svc.crearRecordatorios(MEDIODIA), 0);

    // (n) Lo encolado antes de conectar no sale después de conectar
    await reiniciar();
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: new Date(MEDIODIA.getTime() - DIA) } });
    const idAntes = await envio(await alerta(m.hijo1), { creadoEn: new Date(MEDIODIA.getTime() - 2 * DIA) });
    const conectado = new MensajeroFalso(undefined, "conectado");
    ok("encolado antes de la conexión: no se manda", await servicioCon(conectado).enviarPendientes(MEDIODIA), 0);
    const antes = await fila(idAntes);
    ok("queda omitido con el motivo y el mensajero no recibió nada", `${antes.estado} ${antes.detalle} ${conectado.enviados.length}`, "omitido Anterior a la conexión con WhatsApp 0");
    await limpiarEnvios();
    const idRegistro = await envio(await alerta(m.hijo1), { creadoEn: new Date(MEDIODIA.getTime() - 2 * DIA) });
    ok("sin conexión (modo registro) se sigue registrando", `${await servicioCon(new MensajeroDeRegistro()).enviarPendientes(MEDIODIA)} ${(await fila(idRegistro)).estado}`, "1 enviado");

    // (o) Se manda al celular y al responsable de HOY, no a los de cuando se encoló
    await reiniciar();
    const idViejo = await envio(await alerta(m.hijo1), { telefono: "5491100000000" });
    const falsoTel = new MensajeroFalso();
    await servicioCon(falsoTel).enviarPendientes(MEDIODIA);
    ok("el celular se corrigió después de encolar: sale al número actual", `${falsoTel.enviados[0]?.destino} ${(await fila(idViejo)).telefono}`, "5491155551234 5491155551234");
    await limpiarEnvios();
    await prisma.padre.update({ where: { id: m.padreId }, data: { telefono: null } });
    const idSinTel = await envio(await alerta(m.hijo1));
    const falsoSinTel = new MensajeroFalso();
    await servicioCon(falsoSinTel).enviarPendientes(MEDIODIA);
    ok("si el responsable ya no tiene celular válido: omitido y no sale", `${(await fila(idSinTel)).estado} ${falsoSinTel.enviados.length}`, "omitido 0");
    await prisma.padre.update({ where: { id: m.padreId }, data: { telefono: "+5491155551234" } });
    await limpiarEnvios();
    const idOtro = await envio(await alerta(m.hijo1), { padreId: `${P}-ajeno` });
    const falsoOtro = new MensajeroFalso();
    await servicioCon(falsoOtro).enviarPendientes(MEDIODIA);
    ok("si cambió el responsable del alumno: omitido y no sale", `${(await fila(idOtro)).estado} ${falsoOtro.enviados.length}`, "omitido 0");

    // (p) Un mismo enviador no se pisa a sí mismo
    await reiniciar();
    for (const alumno of [m.hijo1, m.hijo2]) await envio(await alerta(alumno), { alumnoId: alumno });
    const lento: Mensajero = { modo: "conectado", permiteEnviarA: () => true, enviarTexto: async () => ({ ok: true, mensajeId: "texto" }), enviarPlantilla: async (p) => (await new Promise((r) => setTimeout(r, 250)), { ok: true, mensajeId: `lento:${p.parametros[1]}` }) };
    const unico = servicioCon(lento);
    const [pasada1, pasada2] = await Promise.all([unico.enviarPendientes(MEDIODIA), unico.enviarPendientes(MEDIODIA)]);
    // Los dos son hermanos: salen en un solo mensaje.
    ok("dos pasadas a la vez del mismo enviador: una sola trabaja", `${Math.max(pasada1, pasada2)} ${Math.min(pasada1, pasada2)}`, "1 0");
    ok("y cada envío salió una sola vez", await prisma.envioWhatsapp.count({ where: { id: { startsWith: P }, estado: "enviado" } }), 2);

    // (q) Un mensaje por familia: los avisos de hermanos de la misma regla salen juntos, con el plural correcto
    await reiniciar();
    const g1 = await envio(await alerta(m.hijo1), { alumnoId: m.hijo1, parametros: ["Marta", "Tomás Pérez", "2"] });
    const g2 = await envio(await alerta(m.hijo2), { alumnoId: m.hijo2, parametros: ["Marta", "Lucía Pérez", "1"], creadoEn: new Date(MEDIODIA.getTime() - MIN / 2) });
    const familia = new MensajeroFalso();
    const servicioFamilia = servicioCon(familia);
    ok("dos hermanos en deuda: un solo mensaje", await servicioFamilia.enviarPendientes(MEDIODIA), 1);
    const [msj] = familia.enviados;
    ok("el mensaje lleva a los dos, con el plural correcto", msj.parametros[1], "de Lucía Pérez (1 cuota) y de Tomás Pérez (2 cuotas)");
    ok("dos variables: el responsable de hoy y el detalle", msj.parametros.length, 2);
    ok("la referencia es la del primero", msj.referencia, g1);
    const [q1, q2] = [await fila(g1), await fila(g2)];
    ok("el primero lleva el id del mensaje", `${q1.estado} ${q1.mensajeIdProveedor !== null} ${q1.agrupadoCon}`, "enviado true null");
    ok("el hermano queda enviado y agrupado con el primero", `${q2.estado} ${q2.mensajeIdProveedor} ${q2.agrupadoCon}`, `enviado null ${g1}`);
    const instante = { desde: MEDIODIA, hasta: new Date(MEDIODIA.getTime() + 1) };
    const gasto = await repo.gastoEntre(instante.desde, instante.hasta);
    ok("el gasto cuenta un mensaje con dos avisos, todavía sin precio", `${gasto.mensajes} ${gasto.avisos} ${gasto.sinPrecio}`, "1 2 1");
    // El webhook informa el estado del mensaje: vale para los dos; el precio queda solo en el primero
    await servicioFamilia.recibirEvento({ id: `${P}-evq-1`, tipo: "whatsapp.message.updated", cuerpo: { id: `${P}-evq-1`, type: "whatsapp.message.updated", whatsappMessage: { id: q1.mensajeIdProveedor, status: "delivered", externalId: g1, totalPrice: 0.03, currency: "USD", pricingCategory: "utility" } } });
    await servicioFamilia.procesarEventos();
    const [e1, e2] = [await fila(g1), await fila(g2)];
    ok("entregado: los dos", `${e1.estado} ${e2.estado}`, "entregado entregado");
    ok("el precio, una sola vez", `${e1.precio} ${e2.precio}`, "0.03 null");
    const conPrecio = await repo.gastoEntre(instante.desde, instante.hasta);
    ok("el gasto del mes suma el mensaje una vez", JSON.stringify({ c: conPrecio.costos, s: conPrecio.sinPrecio }), JSON.stringify({ c: [{ moneda: "USD", total: 0.03 }], s: 0 }));
    // Sin saldo informado por el webhook: vuelven los dos a la cola y dejan de estar agrupados
    const g3 = await envio(await alerta(m.hijo1, { cursoId: m.cursoMultiId }), { alumnoId: m.hijo1, parametros: ["Marta", "Tomás Pérez", "3"] });
    const g4 = await envio(await alerta(m.hijo2, { cursoId: m.cursoMultiId }), { alumnoId: m.hijo2, parametros: ["Marta", "Lucía Pérez", "2"], creadoEn: new Date(MEDIODIA.getTime() - MIN / 2) });
    await servicioFamilia.enviarPendientes(MEDIODIA);
    const q3 = await fila(g3);
    await servicioFamilia.recibirEvento({ id: `${P}-evq-2`, tipo: "whatsapp.message.updated", cuerpo: { id: `${P}-evq-2`, type: "whatsapp.message.updated", whatsappMessage: { id: q3.mensajeIdProveedor, status: "failed", errorCode: "BALANCE_INSUFFICIENT", externalId: g3 } } });
    await servicioFamilia.procesarEventos();
    const [h3, h4] = [await fila(g3), await fila(g4)];
    ok("sin saldo: los dos vuelven a la cola, sin agrupar", `${h3.estado} ${h4.estado} ${h4.agrupadoCon}`, "pendiente pendiente null");
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappSinSaldoDesde: null } });
    // Con el aviso de un hermano que ya no corresponde (alerta cerrada), el otro sale solo
    await reiniciar();
    const g5 = await envio(await alerta(m.hijo1), { alumnoId: m.hijo1, parametros: ["Marta", "Tomás Pérez", "2"] });
    const g6 = await envio(await alerta(m.hijo2, { abierta: false }), { alumnoId: m.hijo2, parametros: ["Marta", "Lucía Pérez", "1"] });
    const solo = new MensajeroFalso();
    await servicioCon(solo).enviarPendientes(MEDIODIA);
    ok("el que ya no corresponde queda omitido y el otro sale solo", `${(await fila(g6)).estado} ${(await fila(g5)).estado} ${solo.enviados[0]?.parametros[1]}`, "omitido enviado de Tomás Pérez (2 cuotas)");
    // Un adulto que es su propio responsable: el mensaje le habla a él ("a tu nombre"), sin repetir su nombre
    await reiniciar();
    const vinculoOriginal = (await prisma.alumno.findUniqueOrThrow({ where: { id: m.hijo1 } })).vinculoResponsable;
    await prisma.alumno.update({ where: { id: m.hijo1 }, data: { vinculoResponsable: "propio" } });
    await envio(await alerta(m.hijo1), { alumnoId: m.hijo1, parametros: ["Marta", "Tomás Pérez", "2"] });
    await envio(await alerta(m.hijo2), { alumnoId: m.hijo2, parametros: ["Marta", "Lucía Pérez", "1"], creadoEn: new Date(MEDIODIA.getTime() - MIN / 2) });
    const adulto = new MensajeroFalso();
    await servicioCon(adulto).enviarPendientes(MEDIODIA);
    ok("adulto con otro alumno a cargo: lo suyo primero, sin repetir su nombre", adulto.enviados[0]?.parametros[1], "a tu nombre (2 cuotas) y de Lucía Pérez (1 cuota)");
    await prisma.alumno.update({ where: { id: m.hijo1 }, data: { vinculoResponsable: vinculoOriginal } });
    // Sin conexión (solo registro), ninguno de los dos cuenta como aviso que salió ni suma al gasto
    await reiniciar();
    const g7 = await envio(await alerta(m.hijo1), { alumnoId: m.hijo1, parametros: ["Marta", "Tomás Pérez", "2"] });
    const g8 = await envio(await alerta(m.hijo2), { alumnoId: m.hijo2, parametros: ["Marta", "Lucía Pérez", "1"], creadoEn: new Date(MEDIODIA.getTime() - MIN / 2) });
    await servicioCon(new MensajeroDeRegistro()).enviarPendientes(MEDIODIA);
    const [r7, r8] = [await fila(g7), await fila(g8)];
    ok("sin conexión: los dos quedan solo registrados", `${r7.mensajeIdProveedor?.startsWith("registro:")} ${r8.mensajeIdProveedor?.startsWith("registro:")} ${r8.agrupadoCon === g7}`, "true true true");
    ok("y no suman al gasto", (await repo.gastoEntre(MEDIODIA, new Date(MEDIODIA.getTime() + 1))).mensajes, 0);
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await prisma.eventoWhatsapp.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.envioWhatsapp.deleteMany({ where: { OR: [{ id: { startsWith: P } }, { creadoEn: { gte: inicio } }] } });
    await limpiarMundo(prisma);
    await prisma.automatizacion.updateMany({ where: { regla: "deuda_cuotas" }, data: { avisarPorWhatsapp: origen.deuda?.avisarPorWhatsapp ?? false, diasEntreAvisos: origen.deuda?.diasEntreAvisos ?? 7, recordarCadaDias: origen.deuda?.recordarCadaDias ?? null, maximoDeRecordatorios: origen.deuda?.maximoDeRecordatorios ?? 3 } });
    await prisma.configuracion.updateMany({ where: { id: "instituto" }, data: { whatsappActivadoDesde: origen.conf?.whatsappActivadoDesde ?? null, whatsappHoraDesde: origen.conf?.whatsappHoraDesde ?? 9, whatsappHoraHasta: origen.conf?.whatsappHoraHasta ?? 20, whatsappSinSaldoDesde: origen.conf?.whatsappSinSaldoDesde ?? null } });
    await prisma.$disconnect();
    process.exit(0);
  }
})();
