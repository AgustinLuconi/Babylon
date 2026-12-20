// cubre: asistencia, ciclos, automatizaciones, notificaciones, cursos, alumnos
// Clase sin dictar (servicio real): marcar y quitar, la regla con la asistencia, el bloqueo del ciclo, los anuncios y la carrera.
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { TableroDeAnuncios } from "../src/core/eventos";
import type { EventosDelSistema } from "../src/eventos";
import { PrismaAlumnoRepository } from "../src/modules/alumnos/alumno.repository.prisma";
import { marcarSinClasesSchema, registrarAsistenciaMasivaSchema } from "../src/modules/asistencia/asistencia.schema";
import { AsistenciaService } from "../src/modules/asistencia/asistencia.service";
import { PrismaAsistenciaRepository } from "../src/modules/asistencia/asistencia.repository.prisma";
import { PrismaEvaluadoresDeReglas } from "../src/modules/automatizaciones/automatizacion.evaluadores.prisma";
import { ReporteService } from "../src/modules/reportes/reporte.service";
import { PrismaDocumentoRepository } from "../src/modules/documentos/documento.repository.prisma";
import { PrismaCriteriosDeAvisos } from "../src/modules/notificaciones/notificacion.criterios.prisma";
import { crearVerificadorDeCiclo } from "../src/modules/ciclos/ciclo.guarda";
import { PrismaCicloRepository } from "../src/modules/ciclos/ciclo.repository.prisma";
import { PrismaCursoRepository } from "../src/modules/cursos/curso.repository.prisma";
import { ok } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";
import { nivelIdPorNombre } from "./_nivel";

const prisma = new PrismaClient();
const asistenciaRepo = new PrismaAsistenciaRepository(prisma);
const cursoRepo = new PrismaCursoRepository(prisma);
const tablero = new TableroDeAnuncios<EventosDelSistema>();
const anuncios: { nombre: string; datos: any }[] = [];
tablero.alPublicarse("asistencia.registrada", async (d) => void anuncios.push({ nombre: "asistencia.registrada", datos: d }));
tablero.alPublicarse("datos.cambiaron", async (d) => void anuncios.push({ nombre: "datos.cambiaron", datos: d }));
const servicio = new AsistenciaService(
  asistenciaRepo,
  cursoRepo,
  new PrismaAlumnoRepository(prisma),
  new PrismaUnitOfWork(prisma),
  tablero,
  crearVerificadorDeCiclo(new PrismaCicloRepository(prisma), cursoRepo),
);
const criterios = new PrismaCriteriosDeAvisos(prisma, new PrismaDocumentoRepository(prisma), new PrismaAlumnoRepository(prisma));
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
// "ClaseDelError: mensaje" de lo que lanza, o "no falló".
async function falla(f: () => Promise<unknown>): Promise<string> {
  try {
    await f();
    return "no falló";
  } catch (e) {
    return `${(e as Error).constructor.name}: ${(e as Error).message}`;
  }
}
const SIN_CLASES_Y_ASISTENCIA = "Ese día ya tiene asistencia guardada: no se puede marcar como sin clases";
const MARCADA = "Esa clase está marcada como sin clases: quitá la marca para tomar asistencia";

(async () => {
  const m = await crearMundo(prisma);
  const PAUSA = `${P}-pausa-sc`;
  try {
    // Las inscripciones del mundo son de hoy; las marcas de este script son anteriores, y a la familia solo se le muestran las desde la inscripción.
    await prisma.inscripcion.updateMany({ where: { id: { startsWith: P } }, data: { fecha: dia("2026-03-01") } });
    const marcas = (fecha: string) => prisma.claseSinDictar.count({ where: { cursoId: m.cursoId, fecha: dia(fecha) } });
    const filas = (fecha: string) => prisma.asistencia.count({ where: { cursoId: m.cursoId, fecha: dia(fecha) } });
    const guardar = (fecha: string, alumnoIds = [m.hijo1, m.hijo2]) =>
      servicio.registrarAsistenciaMasiva(registrarAsistenciaMasivaSchema.parse({ cursoId: m.cursoId, fecha, registros: alumnoIds.map((alumnoId) => ({ alumnoId, estado: "presente" })) }), m.profesorId);
    const marcar = (fecha: string, motivo?: string, profesorId = m.profesorId) => servicio.marcarSinClases({ cursoId: m.cursoId, fecha: dia(fecha), motivo }, profesorId, m.profe);
    const quitar = (fecha: string, profesorId = m.profesorId) => servicio.quitarSinClases({ cursoId: m.cursoId, fecha: dia(fecha) }, profesorId);

    // Marcar y quitar
    const filasAntes = await prisma.asistencia.count({ where: { cursoId: m.cursoId } });
    const marca = await marcar("2026-03-17", "Corte de luz");
    ok("marcar guarda la marca con su motivo y quién la hizo", `${marca.motivo} ${marca.registradaPor === m.profe}`, "Corte de luz true");
    await marcar("2026-03-17", "Paro de transporte");
    ok("marcar de nuevo solo actualiza el motivo (una sola marca)", `${await marcas("2026-03-17")} ${(await asistenciaRepo.findClaseSinDictar(m.cursoId, dia("2026-03-17")))?.motivo}`, "1 Paro de transporte");
    await quitar("2026-03-17");
    ok("quitar la borra", await marcas("2026-03-17"), 0);
    ok("quitar una que no existe no falla", await falla(() => quitar("2026-03-17")), "no falló");
    ok("marcar y quitar no crean ni tocan filas de asistencia", (await prisma.asistencia.count({ where: { cursoId: m.cursoId } })) === filasAntes, true);

    // La regla con la asistencia
    await guardar("2026-03-19");
    ok("con asistencia guardada ese día no se puede marcar", await falla(() => marcar("2026-03-19")), `ConflictError: ${SIN_CLASES_Y_ASISTENCIA}`);
    ok("y no queda ninguna marca", await marcas("2026-03-19"), 0);
    await marcar("2026-03-24", "Docente enfermo");
    ok("con el día marcado no se puede tomar asistencia", await falla(() => guardar("2026-03-24")), `ConflictError: ${MARCADA}`);
    ok("y no se guarda ninguna fila (todo o nada)", await filas("2026-03-24"), 0);
    await quitar("2026-03-24");
    ok("al quitar la marca ya se puede tomar asistencia", `${await falla(() => guardar("2026-03-24"))} ${await filas("2026-03-24")}`, "no falló 2");

    // Quién y cuándo
    ok("otro profesor no puede marcar", (await falla(() => marcar("2026-03-26", undefined, m.profesorMultiId))).split(":")[0], "AuthorizationError");
    await marcar("2026-03-26");
    ok("otro profesor no puede quitar", (await falla(() => quitar("2026-03-26", m.profesorMultiId))).split(":")[0], "AuthorizationError");
    await quitar("2026-03-26");
    await prisma.pausaDelCiclo.create({ data: { id: PAUSA, cicloId: m.cicloId, desde: dia("2026-03-31"), hasta: dia("2026-03-31"), nombre: "Pausa de prueba", tipo: "feriado" } });
    ok("un día sin clases del calendario no se marca", await falla(() => marcar("2026-03-31")), "ValidationError: Ese día no hay clases: Pausa de prueba");
    // Una marca que ya existía sigue pudiendo corregirse aunque ese día haya pasado a ser pausa.
    await prisma.claseSinDictar.create({ data: { id: `${P}-sc-pausa`, cursoId: m.cursoId, fecha: dia("2026-03-31"), motivo: "Original", registradaPor: m.profe } });
    ok("el motivo de una marca existente se corrige aunque el día ahora sea pausa", await falla(() => marcar("2026-03-31", "Corregido")), "no falló");
    ok("y queda guardado", (await asistenciaRepo.findClaseSinDictar(m.cursoId, dia("2026-03-31")))?.motivo, "Corregido");
    await prisma.claseSinDictar.deleteMany({ where: { id: `${P}-sc-pausa` } });
    ok("un día futuro no pasa el esquema", marcarSinClasesSchema.safeParse({ cursoId: m.cursoId, fecha: "2099-01-01" }).success, false);
    ok("un motivo de más de 200 caracteres no pasa el esquema", marcarSinClasesSchema.safeParse({ cursoId: m.cursoId, fecha: "2026-03-17", motivo: "x".repeat(201) }).success, false);

    // Anuncios (y que la marca vale también para quien se inscribe después)
    anuncios.length = 0;
    await marcar("2026-04-07", "Imprevisto");
    const nuevo = `${P}-alu-tarde`;
    await prisma.alumno.create({ data: { id: nuevo, nombre: "Pruebaavtarde", apellido: "Pruebaav", fechaInscripcion: new Date(), estado: "activo", padreId: m.padreId, cursoId: m.cursoId, aplicaDescuentoHermanos: false } });
    await prisma.inscripcion.create({ data: { id: `${nuevo}-insc`, alumnoId: nuevo, cursoId: m.cursoId, cicloId: m.cicloId, fecha: new Date(), aplicaDescuentoHermanos: false } });
    await marcar("2026-04-07", "Imprevisto (actualizado)");
    const cambios = anuncios.filter((a) => a.nombre === "datos.cambiaron");
    ok("marcar anuncia asistencia/sin-clases con el curso", `${cambios[0]?.datos.dato}/${cambios[0]?.datos.accion} ${JSON.stringify(cambios[0]?.datos.ids.cursoIds)}`, `asistencia/sin-clases ${JSON.stringify([m.cursoId])}`);
    ok("los alumnos anunciados son los inscriptos al curso en ese momento", `${cambios[0]?.datos.ids.alumnoIds.includes(m.hijo1)} ${cambios[0]?.datos.ids.alumnoIds.includes(nuevo)} ${cambios[1]?.datos.ids.alumnoIds.includes(nuevo)}`, "true false true");
    ok("también anuncia asistencia.registrada (para revisar los avisos)", anuncios.some((a) => a.nombre === "asistencia.registrada" && a.datos.cursoId === m.cursoId), true);
    anuncios.length = 0;
    await quitar("2026-04-07");
    ok("quitar anuncia asistencia/quitar-sin-clases", `${anuncios.find((a) => a.nombre === "datos.cambiaron")?.datos.accion}`, "quitar-sin-clases");
    anuncios.length = 0;
    await quitar("2026-04-07");
    ok("quitar una marca que no existe no anuncia nada", anuncios.length, 0);

    // Lecturas: el motivo es solo para el equipo
    await marcar("2026-05-05", "Motivo secreto");
    await servicio.marcarSinClases({ cursoId: m.cursoMultiId, fecha: dia("2026-05-05"), motivo: "Otro curso" }, m.profesorMultiId, m.multi);
    const delCurso = await servicio.listarSinClasesDeCurso(m.cursoId, { rol: "profesor", profesorId: m.profesorId });
    ok("el profesor del curso lee las marcas con su motivo", delCurso.some((c) => c.fecha.toISOString().slice(0, 10) === "2026-05-05" && c.motivo === "Motivo secreto"), true);
    ok("otro profesor no lee las marcas de un curso ajeno", (await falla(() => servicio.listarSinClasesDeCurso(m.cursoId, { rol: "profesor", profesorId: m.profesorMultiId }))).split(":")[0], "AuthorizationError");
    ok("administración y secretaría leen las marcas de cualquier curso", `${(await servicio.listarSinClasesDeCurso(m.cursoId, { rol: "admin" })).length > 0} ${(await servicio.listarSinClasesDeCurso(m.cursoId, { rol: "secretario" })).length > 0}`, "true true");
    const paraFamilia = await servicio.listarSinClasesDeAlumno(m.hijo1, { rol: "padre", padreId: m.padreId });
    ok("la familia ve las marcas del curso de su hijo", paraFamilia.some((c) => c.cursoId === m.cursoId && c.fecha.toISOString().slice(0, 10) === "2026-05-05"), true);
    ok("la familia no recibe la clave del motivo (ni vacía)", paraFamilia.every((c) => !("motivo" in c)), true);
    ok("la familia no ve las marcas de un curso donde su hijo no está", paraFamilia.every((c) => c.cursoId === m.cursoId), true);
    ok("la familia no ve a un alumno ajeno", (await falla(() => servicio.listarSinClasesDeAlumno(m.alumnoAjeno, { rol: "padre", padreId: m.padreId }))).split(":")[0], "AuthorizationError");
    const paraEquipo = await servicio.listarSinClasesDeAlumno(m.hijo1, { rol: "admin" });
    ok("el equipo sí ve el motivo", paraEquipo.some((c) => c.motivo === "Motivo secreto"), true);
    const paraProfesor = await servicio.listarSinClasesDeAlumno(m.hijo1, { rol: "profesor" });
    ok("un profesor lee las de un alumno pero sin el motivo (lo ve en su curso)", `${paraProfesor.length > 0} ${paraProfesor.every((c) => !("motivo" in c))}`, "true true");
    // Antes de inscribirse, la clase no es del alumno: no aparece (a nadie).
    await prisma.inscripcion.update({ where: { id: `${m.hijo1}-insc` }, data: { fecha: new Date("2026-05-06T15:00:00Z") } });
    const despues = await servicio.listarSinClasesDeAlumno(m.hijo1, { rol: "padre", padreId: m.padreId });
    ok("una marca anterior a la inscripción del alumno no aparece", despues.some((c) => c.fecha.toISOString().slice(0, 10) === "2026-05-05"), false);
    await prisma.inscripcion.update({ where: { id: `${m.hijo1}-insc` }, data: { fecha: new Date("2026-05-05T15:00:00Z") } });
    ok("la del día de la inscripción sí", (await servicio.listarSinClasesDeAlumno(m.hijo1, { rol: "padre", padreId: m.padreId })).some((c) => c.fecha.toISOString().slice(0, 10) === "2026-05-05"), true);
    await prisma.inscripcion.update({ where: { id: `${m.hijo1}-insc` }, data: { fecha: dia("2026-03-01") } });
    await quitar("2026-05-05");

    // El aviso "falta tomar asistencia" saltea las clases marcadas (el curso tiene clases martes y jueves 14:00; jueves 15/10/2026)
    const JUEVES_15 = new Date("2026-10-15T18:00:00Z");
    const pendientes = async () => (await criterios.esperados("asistencia_pendiente", JUEVES_15)).filter((a) => a.usuarioId === m.profe).map((a) => a.clave);
    const claveJueves = `asistencia:${m.cursoId}:2026-10-15`;
    const claveMartes = `asistencia:${m.cursoId}:2026-10-13`;
    const sinMarca = await pendientes();
    ok("sin marca, faltan tomar la del martes y la del jueves", `${sinMarca.includes(claveMartes)} ${sinMarca.includes(claveJueves)}`, "true true");
    await marcar("2026-10-15", "Imprevisto del jueves");
    const conMarca = await pendientes();
    ok("con el jueves marcado, ese día ya no figura y el martes sí", `${conMarca.includes(claveJueves)} ${conMarca.includes(claveMartes)}`, "false true");
    await quitar("2026-10-15");
    ok("al quitar la marca, el jueves vuelve a figurar", (await pendientes()).includes(claveJueves), true);

    // Una clase sin dictar no es presente ni ausente: no corta ni alarga la racha de faltas y no cambia el porcentaje de asistencia
    const evaluadores = new PrismaEvaluadoresDeReglas(prisma);
    const reportes = new ReporteService(prisma, new PrismaDocumentoRepository(prisma));
    for (const f of ["2026-06-02", "2026-06-09", "2026-06-11"]) {
      await prisma.asistencia.create({ data: { id: `${P}-as-racha-${f}`, alumnoId: m.hijo2, cursoId: m.cursoId, fecha: dia(f), estado: "ausente" } });
    }
    const racha = async () => (await evaluadores.inasistencias_seguidas.evaluar(2)).esperadas.find((e) => e.alumnoId === m.hijo2 && e.cursoId === m.cursoId)?.nivel;
    const porcentaje = async () => (await reportes.listarReporteAlumnos()).find((r) => r.alumnoId === m.hijo2)?.asistenciaPct;
    const rachaSinMarcas = await racha();
    const porcentajeSinMarcas = await porcentaje();
    await marcar("2026-06-04", "En el medio de la racha");
    await marcar("2026-06-16", "Después de la racha");
    ok("tres faltas con una clase sin dictar en el medio y otra después siguen siendo una racha de tres", `${rachaSinMarcas} ${await racha()}`, "3 3");
    const porcentajeConMarcas = await porcentaje();
    ok("el porcentaje de asistencia del alumno no cambia con las clases sin dictar", `${porcentajeSinMarcas !== undefined && porcentajeSinMarcas !== null} ${porcentajeConMarcas === porcentajeSinMarcas}`, "true true");
    await quitar("2026-06-04");
    await quitar("2026-06-16");

    // Carrera: marcar y guardar asistencia de la misma clase a la vez nunca dejan las dos cosas
    let todasCoherentes = true;
    const detalle: string[] = [];
    for (const fecha of ["2026-04-09", "2026-04-14", "2026-04-16", "2026-04-21", "2026-04-23"]) {
      await Promise.allSettled([marcar(fecha, "Carrera"), guardar(fecha)]);
      const [nMarcas, nFilas] = [await marcas(fecha), await filas(fecha)];
      const coherente = (nMarcas === 1 && nFilas === 0) || (nMarcas === 0 && nFilas > 0);
      if (!coherente) todasCoherentes = false;
      detalle.push(`${nMarcas}/${nFilas}`);
    }
    ok(`marcar y guardar a la vez: siempre una sola de las dos cosas (${detalle.join(" ")})`, todasCoherentes, true);

    // Los días de la semana de los horarios del curso (Pruebaav Kids: martes y jueves). 2026-04-13 es lunes.
    const FUERA_DE_HORARIO = "ValidationError: Ese día no hay clases: Pruebaav Kids no tiene clase los lunes. Sus días son martes y jueves.";
    ok("guardar asistencia nueva un día que no está en los horarios del curso: 400 con los días del curso", await falla(() => guardar("2026-04-13")), FUERA_DE_HORARIO);
    ok("marcar «sin clases» un día que no está en los horarios: 400", await falla(() => marcar("2026-04-13")), FUERA_DE_HORARIO);
    ok("y no queda ninguna fila ni marca", `${await filas("2026-04-13")} ${await marcas("2026-04-13")}`, "0 0");
    ok("un día de sus horarios sí se guarda (jueves 2026-05-14)", await falla(() => guardar("2026-05-14", [m.hijo1])), "no falló");
    await prisma.asistencia.deleteMany({ where: { cursoId: m.cursoId, fecha: dia("2026-05-14") } });
    // Lo ya guardado en un día sin horario (de antes de cargar los horarios, o de otro curso) se puede seguir corrigiendo.
    await prisma.asistencia.create({ data: { id: `${P}-asist-lunes`, alumnoId: m.hijo1, cursoId: m.cursoId, fecha: dia("2026-04-13"), estado: "ausente", justificada: false } });
    ok("corregir asistencia ya guardada en un día sin horario se permite", await falla(() => servicio.registrarAsistenciaMasiva(registrarAsistenciaMasivaSchema.parse({ cursoId: m.cursoId, fecha: "2026-04-13", registros: [{ alumnoId: m.hijo1, estado: "ausente", justificada: true, motivo: "Certificado" }] }), m.profesorId)), "no falló");
    ok("y la corrección quedó guardada", (await prisma.asistencia.findUniqueOrThrow({ where: { id: `${P}-asist-lunes` } })).justificada, true);
    ok("pero agregar un registro nuevo a ese día se rechaza", await falla(() => guardar("2026-04-13")), FUERA_DE_HORARIO);
    await prisma.asistencia.deleteMany({ where: { cursoId: m.cursoId, fecha: dia("2026-04-13") } });
    // Un curso sin horarios cargados no se controla: cualquier día con clases del calendario sirve.
    const sinHorarios = `${P}-curso-sin-horarios`;
    await prisma.curso.create({ data: { id: sinHorarios, nombre: "Pruebaav Sin horarios", nivelId: await nivelIdPorNombre(prisma, "Kids"), profesorId: m.profesorId, cicloId: m.cicloId, cupo: 10, estado: "activo" } });
    ok("un curso sin horarios permite guardar asistencia cualquier día con clases del calendario", await falla(() => servicio.registrarAsistenciaMasiva(registrarAsistenciaMasivaSchema.parse({ cursoId: sinHorarios, fecha: "2026-04-13", registros: [{ alumnoId: m.hijo1, estado: "presente" }] }), m.profesorId)), "no falló");
    ok("…y marcar «sin clases»", await falla(() => servicio.marcarSinClases({ cursoId: sinHorarios, fecha: dia("2026-04-18") }, m.profesorId, m.profe)), "no falló");
    await prisma.asistencia.deleteMany({ where: { cursoId: sinHorarios } });
    await prisma.claseSinDictar.deleteMany({ where: { cursoId: sinHorarios } });
    await prisma.curso.delete({ where: { id: sinHorarios } });

    // Ciclo bloqueado
    await prisma.ciclo.update({ where: { id: m.cicloId }, data: { bloqueado: true } });
    ok("con el ciclo bloqueado no se puede marcar", (await falla(() => marcar("2026-04-28"))).split(":")[0], "ConflictError");
    await prisma.ciclo.update({ where: { id: m.cicloId }, data: { bloqueado: false } });
    await marcar("2026-04-28");
    await prisma.ciclo.update({ where: { id: m.cicloId }, data: { bloqueado: true } });
    ok("con el ciclo bloqueado no se puede quitar", (await falla(() => quitar("2026-04-28"))).split(":")[0], "ConflictError");
  } catch (e) {
    ok("sin excepciones", String(e), "ninguna");
  } finally {
    await prisma.ciclo.update({ where: { id: m.cicloId }, data: { bloqueado: false } });
    await prisma.pausaDelCiclo.deleteMany({ where: { id: PAUSA } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
    process.exit(0);
  }
})();
