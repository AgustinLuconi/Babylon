// cubre: whatsapp, automatizaciones
// Abrir una alerta de deuda o de faltas deja el aviso inicial en el buzón de salida, dentro de la misma transacción: uno solo por
// episodio, nada retroactivo, sin repetir por reaperturas, sin teléfono queda registrado, de madrugada espera a la mañana, y si la
// operación se deshace no queda ni la alerta ni el envío. Nunca llama a Meta (el módulo solo encola; ningún enviador corre acá).
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { container } from "../src/container";
import type { ReglaId } from "../src/modules/automatizaciones/automatizacion.reconciliar";
import { ok } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const uow = new PrismaUnitOfWork(prisma);
const servicio = container.automatizacionService;
const DIA = 86_400_000;
const revisar = (reglas: ReglaId[], ahora = new Date()) => uow.runInTransaction((tx) => servicio.evaluar(reglas, tx, "revision", ahora));
const config = (regla: ReglaId, datos: Record<string, unknown>) =>
  prisma.automatizacion.upsert({ where: { regla }, update: datos, create: { regla, activa: true, umbral: regla === "deuda_cuotas" ? 2 : 3, ...datos } });
const envios = (alumnoId: string, regla?: string) => prisma.envioWhatsapp.findMany({ where: { alumnoId, ...(regla && { regla }) }, orderBy: { creadoEn: "asc" } });

(async () => {
  const inicio = new Date();
  const m = await crearMundo(prisma);
  // Lo que esta prueba toca de la configuración real se restaura al final.
  const origen = {
    deuda: await prisma.automatizacion.findUnique({ where: { regla: "deuda_cuotas" } }),
    faltas: await prisma.automatizacion.findUnique({ where: { regla: "inasistencias_seguidas" } }),
    conf: await prisma.configuracion.findUnique({ where: { id: "instituto" } }),
  };
  try {
    let mes = 0;
    const dosVencidas = async (alumnoId: string) => {
      for (let i = 0; i < 2; i++) {
        mes++;
        await prisma.cuota.create({ data: { id: `${P}-q${mes}`, alumnoId, mes: ((mes - 1) % 12) + 1, anio: 2080 + Math.floor((mes - 1) / 12), montoBase: 1000, descuento: 0, montoFinal: 1000, vencimiento: new Date("2080-03-10T00:00:00Z"), estado: "vencida" } });
      }
    };
    const nuevoAlumno = async (id: string, padreId: string, vinculo: "padre" | "propio" = "padre") => {
      const ahora = new Date();
      await prisma.alumno.create({ data: { id, nombre: id.slice(P.length + 1), apellido: "Pruebaav", dni: `9940${String(900 + mes).padStart(4, "0")}`, fechaNacimiento: new Date("2015-01-01T00:00:00Z"), fechaInscripcion: ahora, estado: "activo", padreId, cursoId: m.cursoId, vinculoResponsable: vinculo, aplicaDescuentoHermanos: false } });
      await prisma.inscripcion.create({ data: { id: `${id}-insc`, alumnoId: id, cursoId: m.cursoId, cicloId: m.cicloId, fecha: ahora, aplicaDescuentoHermanos: false } });
    };
    const fichaSinTelefono = `${P}-sintel`;
    await prisma.padre.create({ data: { id: fichaSinTelefono, nombre: "Pruebaav", apellido: "sintel", dni: "99400021" } });
    await prisma.padre.update({ where: { id: m.padreId }, data: { telefono: "+5491155551234" } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { id: m.cursoId } });

    await config("deuda_cuotas", { activa: true, umbral: 2, avisarPorWhatsapp: false, diasEntreAvisos: 7, recordarCadaDias: null });
    await config("inasistencias_seguidas", { activa: true, umbral: 3, avisarPorWhatsapp: true, diasEntreAvisos: 7, recordarCadaDias: null });
    await prisma.configuracion.upsert({ where: { id: "instituto" }, update: { whatsappActivadoDesde: new Date(Date.now() - DIA), whatsappHoraDesde: 9, whatsappHoraHasta: 20 }, create: { id: "instituto", whatsappActivadoDesde: new Date(Date.now() - DIA) } });

    // (b) Con el aviso apagado para esa regla, la alerta se abre pero no se encola nada
    await dosVencidas(m.hijo1);
    await revisar(["deuda_cuotas"]);
    ok("deuda: la alerta se abre aunque el aviso por WhatsApp esté apagado", await prisma.alertaAutomatica.count({ where: { regla: "deuda_cuotas", alumnoId: m.hijo1, resueltaEn: null } }), 1);
    ok("deuda con el aviso apagado: no se crea ningún envío", (await envios(m.hijo1, "deuda_cuotas")).length, 0);

    // (a) Encendido: la alerta que se abre deja exactamente un envío, aunque se revise la regla varias veces
    await config("deuda_cuotas", { avisarPorWhatsapp: true });
    await dosVencidas(m.hijo2);
    for (let i = 0; i < 4; i++) await revisar(["deuda_cuotas"]);
    const deHijo2 = await envios(m.hijo2, "deuda_cuotas");
    ok("deuda: un solo envío aunque la regla se revise 4 veces", deHijo2.length, 1);
    const e = deHijo2[0];
    ok("el envío nace pendiente, es el aviso inicial y usa la plantilla de cuotas", `${e.estado} ${e.numero} ${e.plantilla}`, "pendiente 0 babylon_cuotas_vencidas");
    ok("el destino está en el formato de Meta", e.telefono, "5491155551234");
    ok("los parámetros son responsable, alumno y cantidad", JSON.stringify(e.parametros), JSON.stringify(["Pruebaav", "Lunaav Pruebaav", "2"]));
    ok("el envío apunta a la familia y al alumno", `${e.padreId === m.padreId} ${e.alumnoId === m.hijo2}`, "true true");
    ok("la alerta que ya estaba abierta con el aviso apagado no se avisa después", (await envios(m.hijo1, "deuda_cuotas")).length, 0);

    // (g) Faltas: la plantilla de faltas lleva el curso como cuarto parámetro
    let n = 0;
    for (const d of [1, 2, 3]) await prisma.asistencia.create({ data: { id: `${P}-as${++n}`, alumnoId: m.hijo1, cursoId: m.cursoId, fecha: new Date(Date.UTC(2020, 0, d)), estado: "ausente" } });
    await revisar(["inasistencias_seguidas"]);
    const faltas = await envios(m.hijo1, "inasistencias_seguidas");
    ok("faltas: un envío con la plantilla de faltas", `${faltas.length} ${faltas[0]?.plantilla}`, "1 babylon_faltas_seguidas");
    ok("faltas: parámetros con el curso al final", JSON.stringify(faltas[0]?.parametros), JSON.stringify(["Pruebaav", "Tomasav Pruebaav", "3", curso.nombre]));

    // (d) Apagar y prender la regla reabre las alertas. Si el aviso YA SALIÓ, dentro del mínimo entre avisos no se repite el mensaje
    await prisma.envioWhatsapp.updateMany({ where: { alumnoId: m.hijo2 }, data: { estado: "enviado", enviadoEn: new Date() } });
    await container.automatizacionService.actualizar("deuda_cuotas", { activa: false });
    await container.automatizacionService.actualizar("deuda_cuotas", { activa: true });
    ok("la regla reabrió la alerta (otra fila)", await prisma.alertaAutomatica.count({ where: { regla: "deuda_cuotas", alumnoId: m.hijo2 } }), 2);
    ok("apagar y prender la regla no repite un aviso que ya salió (dentro del mínimo entre avisos)", (await envios(m.hijo2, "deuda_cuotas")).length, 1);
    // Con un mínimo de 1 día y el envío viejo de hace 2 días, una reapertura sí avisa de nuevo
    await prisma.envioWhatsapp.updateMany({ where: { alumnoId: m.hijo2 }, data: { creadoEn: new Date(Date.now() - 2 * DIA) } });
    await config("deuda_cuotas", { diasEntreAvisos: 1 });
    await container.automatizacionService.actualizar("deuda_cuotas", { activa: false });
    await container.automatizacionService.actualizar("deuda_cuotas", { activa: true });
    ok("pasado el mínimo configurado, la alerta reabierta sí manda otro aviso", (await envios(m.hijo2, "deuda_cuotas")).length, 2);
    // Si el aviso TODAVÍA NO SALIÓ, apagar la regla lo cancela y, al volver a encenderla, la alerta reabierta tiene su propio aviso
    await container.automatizacionService.actualizar("deuda_cuotas", { activa: false });
    ok("apagar la regla cancela el aviso que todavía no había salido", (await envios(m.hijo2, "deuda_cuotas")).filter((e) => e.estado === "omitido").length, 1);
    await container.automatizacionService.actualizar("deuda_cuotas", { activa: true });
    const luego = await envios(m.hijo2, "deuda_cuotas");
    ok("al volver a encenderla, la alerta reabierta recibe su aviso (no se pierde)", `${luego.length} ${luego.filter((e) => e.estado === "pendiente").length}`, "3 1");
    await config("deuda_cuotas", { diasEntreAvisos: 7 });

    // (c) Nada retroactivo: una alerta anterior a la activación no se avisa
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: new Date(Date.now() + DIA) } });
    await dosVencidas(m.alumnoAjeno);
    await revisar(["deuda_cuotas"]);
    ok("una alerta anterior a la fecha de activación no se avisa", (await envios(m.alumnoAjeno, "deuda_cuotas")).length, 0);
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: new Date(Date.now() - DIA) } });

    // (e) Sin celular: queda registrado y la alerta igual se abre
    await nuevoAlumno(`${P}-sintelalumno`, fichaSinTelefono);
    await dosVencidas(`${P}-sintelalumno`);
    await revisar(["deuda_cuotas"]);
    const sinTel = await envios(`${P}-sintelalumno`, "deuda_cuotas");
    ok("sin celular: un envío sin-telefono con motivo", `${sinTel.length} ${sinTel[0]?.estado} ${Boolean(sinTel[0]?.detalle)} ${sinTel[0]?.telefono}`, "1 sin-telefono true null");
    ok("la alerta del alumno sin celular quedó abierta", await prisma.alertaAutomatica.count({ where: { alumnoId: `${P}-sintelalumno`, resueltaEn: null } }), 1);

    // (h) Un adulto que estudia solo recibe en su propia ficha
    await prisma.padre.create({ data: { id: `${P}-propio`, nombre: "Pruebaav", apellido: "propio", dni: "99400022", telefono: "+5493515550101" } });
    await nuevoAlumno(`${P}-adulto`, `${P}-propio`, "propio");
    await dosVencidas(`${P}-adulto`);
    await revisar(["deuda_cuotas"]);
    const adulto = await envios(`${P}-adulto`, "deuda_cuotas");
    ok("adulto que estudia solo: el aviso va a su propio celular", `${adulto.length} ${adulto[0]?.telefono} ${adulto[0]?.padreId}`, `1 5493515550101 ${P}-propio`);

    // (f) De madrugada espera a la mañana (04:00 de Argentina = 07:00 UTC)
    await nuevoAlumno(`${P}-noche`, m.padreId);
    await dosVencidas(`${P}-noche`);
    const madrugada = new Date(Math.ceil((Date.now() + 2 * DIA) / DIA) * DIA + 7 * 3_600_000);
    await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: new Date(Date.now() - DIA) } });
    await revisar(["deuda_cuotas"], madrugada);
    const noche = await envios(`${P}-noche`, "deuda_cuotas");
    const apertura = new Date(madrugada.getTime() + 5 * 3_600_000).toISOString();
    ok("abierta de madrugada: el envío espera a las 09:00 de Argentina", `${noche.length} ${noche[0]?.proximoIntentoEn.toISOString()}`, `1 ${apertura}`);

    // (i) Si la operación se deshace, no queda ni la alerta ni el envío
    await nuevoAlumno(`${P}-rollback`, m.padreId);
    await dosVencidas(`${P}-rollback`);
    await uow.runInTransaction(async (tx) => {
      await servicio.evaluar(["deuda_cuotas"], tx);
      throw new Error("se deshace");
    }).catch(() => undefined);
    ok("rollback: no queda la alerta", await prisma.alertaAutomatica.count({ where: { alumnoId: `${P}-rollback` } }), 0);
    ok("rollback: no queda el envío", (await envios(`${P}-rollback`)).length, 0);
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    // La prueba revisa la base entera: lo que abrió o cerró sobre alumnos reales se deshace y se restaura la configuración.
    await prisma.envioWhatsapp.deleteMany({ where: { creadoEn: { gte: inicio } } });
    await limpiarMundo(prisma);
    await prisma.alertaAutomatica.deleteMany({ where: { abiertaEn: { gte: inicio } } });
    await prisma.alertaAutomatica.updateMany({ where: { resueltaEn: { gte: inicio } }, data: { resueltaEn: null, motivoCierre: null } });
    for (const [regla, fila] of [["deuda_cuotas", origen.deuda], ["inasistencias_seguidas", origen.faltas]] as const) {
      const base = { activa: true, umbral: regla === "deuda_cuotas" ? 2 : 3, avisarPorWhatsapp: false, diasEntreAvisos: 7, recordarCadaDias: null, maximoDeRecordatorios: 3 };
      const { regla: _r, ...restaurar } = fila ?? { regla, ...base };
      await prisma.automatizacion.upsert({ where: { regla }, update: restaurar, create: { regla, ...restaurar } });
    }
    await prisma.configuracion.updateMany({ where: { id: "instituto" }, data: { whatsappActivadoDesde: origen.conf?.whatsappActivadoDesde ?? null, whatsappHoraDesde: origen.conf?.whatsappHoraDesde ?? 9, whatsappHoraHasta: origen.conf?.whatsappHoraHasta ?? 20 } });
    await uow.runInTransaction((tx) => servicio.evaluar(["deuda_cuotas", "inasistencias_seguidas"], tx));
    await prisma.$disconnect();
    process.exit(0);
  }
})();
