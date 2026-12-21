// cubre: whatsapp
// El buzón de salida de WhatsApp: un envío por (alerta, número), el arriendo de los pendientes (dos enviadores nunca toman el
// mismo), el último envío de un caso y la cancelación de recordatorios pendientes.
import { PrismaClient } from "@prisma/client";
import { PrismaEnvioWhatsappRepository } from "../src/modules/whatsapp/whatsapp.repository.prisma";
import type { EnvioWhatsapp } from "../src/modules/whatsapp/whatsapp.entity";
import { ok } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const repo = new PrismaEnvioWhatsappRepository(prisma);
const MIN = 60_000;

(async () => {
  const m = await crearMundo(prisma);
  try {
    let n = 0;
    // Hay a lo sumo una alerta abierta por regla, alumno y curso (índice único parcial): solo las dos que se miran como candidatas
    // quedan abiertas, las demás nacen cerradas.
    const alerta = async (alumnoId: string, abierta = false) => {
      const id = `${P}-al${++n}`;
      const ahora = new Date();
      await prisma.alertaAutomatica.create({ data: { id, regla: "deuda_cuotas", alumnoId, cursoId: m.cursoId, nivel: 2, abiertaEn: ahora, ...(!abierta && { resueltaEn: ahora, motivoCierre: "resuelta" }) } });
      return id;
    };
    const envio = (alertaId: string, c: Partial<EnvioWhatsapp> = {}): EnvioWhatsapp => ({
      id: `${P}-env${++n}`,
      alertaId,
      numero: 0,
      regla: "deuda_cuotas",
      alumnoId: m.hijo1,
      padreId: m.padreId,
      telefono: "5491155551234",
      plantilla: "babylon_cuotas_vencidas",
      parametros: ["Marta", "Tomás", "2"],
      estado: "pendiente",
      intentos: 0,
      proximoIntentoEn: new Date(Date.now() - MIN),
      mensajeIdProveedor: null,
      detalle: null,
      creadoEn: new Date(),
      enviadoEn: null,
      precio: null,
      moneda: null,
      categoriaDePrecio: null,
      ...c,
    });

    // Un solo envío por (alerta, número)
    const a1 = await alerta(m.hijo1, true);
    ok("crearSiNoExiste la primera vez", await repo.crearSiNoExiste(envio(a1)), true);
    ok("crearSiNoExiste el mismo (alerta, número)", await repo.crearSiNoExiste(envio(a1)), false);
    ok("crearSiNoExiste otro número de la misma alerta", await repo.crearSiNoExiste(envio(a1, { numero: 1, plantilla: "babylon_cuotas_vencidas_recordatorio", proximoIntentoEn: new Date(Date.now() + 99 * MIN) })), true);
    ok("filas de esa alerta", await prisma.envioWhatsapp.count({ where: { alertaId: a1 } }), 2);

    // Arriendo
    const primero = await repo.reclamarPendientes(new Date(), 10);
    ok("reclamar devuelve el pendiente vencido", primero.length, 1);
    ok("reclamar suma un intento", primero[0].intentos, 1);
    ok("segundo reclamo seguido: el arriendo lo protege", (await repo.reclamarPendientes(new Date(), 10)).length, 0);
    ok("pasado el arriendo (lo reclamó un enviador que murió) vuelve a salir", (await repo.reclamarPendientes(new Date(Date.now() + 6 * MIN), 10)).length, 1);
    await prisma.envioWhatsapp.updateMany({ where: { alertaId: a1 }, data: { estado: "enviado" } });

    // Dos enviadores a la vez
    const alertas = await Promise.all([m.hijo1, m.hijo2, m.hijo1, m.hijo2, m.hijo1].map((h) => alerta(h)));
    for (const a of alertas) await repo.crearSiNoExiste(envio(a));
    const [x, y] = await Promise.all([repo.reclamarPendientes(new Date(), 10), repo.reclamarPendientes(new Date(), 10)]);
    ok("dos reclamos concurrentes toman 5 en total", x.length + y.length, 5);
    ok("sin repetir ninguno", new Set([...x, ...y].map((e) => e.id)).size, 5);
    await prisma.envioWhatsapp.updateMany({ where: { alertaId: { in: alertas } }, data: { estado: "enviado" } });

    // Último envío del caso: solo cuentan los que salieron o van a salir
    const a2 = await alerta(m.hijo2, true);
    const haceDias = (d: number) => new Date(Date.now() - d * 86_400_000);
    await repo.crearSiNoExiste(envio(a2, { alumnoId: m.hijo2, estado: "omitido", creadoEn: haceDias(1) }));
    await repo.crearSiNoExiste(envio(a2, { numero: 1, alumnoId: m.hijo2, estado: "sin-telefono", creadoEn: haceDias(1) }));
    ok("ultimoEnvioDelCaso ignora omitido y sin-telefono", await repo.ultimoEnvioDelCaso("deuda_cuotas", m.hijo2, m.cursoId), null);
    await repo.crearSiNoExiste(envio(a2, { numero: 2, alumnoId: m.hijo2, estado: "enviado", creadoEn: haceDias(3) }));
    const ultimo = await repo.ultimoEnvioDelCaso("deuda_cuotas", m.hijo2, m.cursoId);
    ok("ultimoEnvioDelCaso devuelve el enviado", ultimo !== null && Math.abs(ultimo.getTime() - haceDias(3).getTime()) < 5000, true);

    // Un pendiente cuenta solo si su alerta sigue abierta (si se cerró, el aviso va a quedar omitido y no debe bloquear al de la alerta
    // reabierta); un envío solo registrado (sin conexión) no cuenta como un aviso que salió
    const aCerrada = await alerta(m.hijo2);
    await repo.crearSiNoExiste(envio(aCerrada, { alumnoId: m.hijo2, estado: "pendiente", creadoEn: haceDias(1) }));
    const otraSinCurso = async (abierta: boolean) => {
      const id = `${P}-al${++n}`;
      const ahora = new Date();
      await prisma.alertaAutomatica.create({ data: { id, regla: "deuda_cuotas", alumnoId: m.hijo2, cursoId: null, nivel: 2, abiertaEn: ahora, ...(abierta ? {} : { resueltaEn: ahora, motivoCierre: "resuelta" }) } });
      return id;
    };
    const cerradaSinCurso = await otraSinCurso(false);
    await repo.crearSiNoExiste(envio(cerradaSinCurso, { alumnoId: m.hijo2, estado: "pendiente", creadoEn: haceDias(1) }));
    ok("un pendiente de una alerta cerrada no cuenta como aviso del caso", await repo.ultimoEnvioDelCaso("deuda_cuotas", m.hijo2, null), null);
    const abiertaSinCurso = await otraSinCurso(true);
    await repo.crearSiNoExiste(envio(abiertaSinCurso, { alumnoId: m.hijo2, estado: "pendiente", creadoEn: haceDias(1) }));
    ok("un pendiente de una alerta abierta sí cuenta", (await repo.ultimoEnvioDelCaso("deuda_cuotas", m.hijo2, null)) !== null, true);
    await prisma.envioWhatsapp.deleteMany({ where: { alertaId: { in: [cerradaSinCurso, abiertaSinCurso] } } });
    await repo.crearSiNoExiste(envio(abiertaSinCurso, { alumnoId: m.hijo2, estado: "enviado", mensajeIdProveedor: "registro:xyz", creadoEn: haceDias(1) }));
    ok("un envío solo registrado (sin conexión) no cuenta como aviso que salió", await repo.ultimoEnvioDelCaso("deuda_cuotas", m.hijo2, null), null);

    // Cancelar recordatorios pendientes: solo numero > 0
    const a3 = await alerta(m.hijo1);
    await repo.crearSiNoExiste(envio(a3, { proximoIntentoEn: new Date(Date.now() + 99 * MIN) }));
    await repo.crearSiNoExiste(envio(a3, { numero: 1, plantilla: "babylon_cuotas_vencidas_recordatorio", proximoIntentoEn: new Date(Date.now() + 99 * MIN) }));
    ok("cancelarRecordatoriosPendientes cuenta uno", await repo.cancelarRecordatoriosPendientes("deuda_cuotas", "Recordatorios desactivados"), 1);
    const filas = await prisma.envioWhatsapp.findMany({ where: { alertaId: a3 }, orderBy: { numero: "asc" } });
    ok("el aviso inicial sigue pendiente", filas[0].estado, "pendiente");
    ok("el recordatorio quedó omitido con motivo", `${filas[1].estado}|${filas[1].detalle}`, "omitido|Recordatorios desactivados");

    // Candidatos a recordar y lista reciente
    const candidatos = await repo.candidatosARecordar(["deuda_cuotas"]);
    const c2 = candidatos.find((c) => c.alertaId === a2);
    ok("candidato: inicial no enviado (el 0 está omitido)", c2?.inicialEnviado, false);
    const c1 = candidatos.find((c) => c.alertaId === a1);
    // El conteo es por caso (regla, alumno, curso): cuenta también el recordatorio cancelado de otra alerta del mismo caso.
    ok("candidato: aviso inicial enviado y 2 recordatorios del caso (uno enviado y uno cancelado)", `${c1?.inicialEnviado}|${c1?.recordatoriosHechos}`, "true|2");
    const lista = await repo.listarRecientes(1, 20);
    ok("la lista reciente trae nombres", lista.filas.some((f) => f.alumnoNombre?.includes("Pruebaav") && f.responsableNombre?.includes("Pruebaav")), true);
  } finally {
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
})();
