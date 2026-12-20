// cubre: agente, cuotas, alumnos, cursos
// El asistente contra la base real (mundo de prueba, nunca datos de familias) con un modelo falso: nunca sale a la red. Un
// responsable consulta las cuotas y el horario de su hijo por la clave corta; una clave ajena o una herramienta del instituto
// se deniegan; la secretaría busca a un alumno y la clave queda en la conversación; la auditoría guarda claves, nunca ids ni
// DNI; el historial vuelve en orden y la limpieza borra lo viejo.
import { PrismaClient } from "@prisma/client";
import { container } from "../src/container";
import { hoyISOEnArgentina } from "../src/core/fechas";
import { LecturasConServices } from "../src/modules/agente/agente.lecturas";
import type { RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import { PrismaAgenteRepository } from "../src/modules/agente/agente.repository.prisma";
import { limpiarAgente } from "../src/modules/agente/agente.scheduler";
import { AgenteService } from "../src/modules/agente/agente.service";
import { ok, si } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const repo = new PrismaAgenteRepository(prisma);
const lecturas = new LecturasConServices({
  alumnoService: container.alumnoService,
  cursoService: container.cursoService,
  cuotaService: container.cuotaService,
  asistenciaService: container.asistenciaService,
  calificacionService: container.calificacionService,
  observacionService: container.observacionService,
  cicloService: container.cicloService,
  configuracionService: container.configuracionService,
  notificacionService: container.notificacionService,
  automatizacionService: container.automatizacionService,
});
const texto = (t: string): RespuestaLlm => ({ texto: t, llamadas: [], modelo: "falso", fin: "texto" });
const pide = (nombre: string, argumentos: string, id = "ll1"): RespuestaLlm => ({ texto: null, llamadas: [{ id, nombre, argumentos }], modelo: "falso", fin: "herramientas" });
const USUARIO_PADRE = `${P}-agente-padre`;
const USUARIO_SECRETARIA = `${P}-agente-secretaria`;

async function borrarLoDelAgente() {
  await prisma.usoHerramientaAgente.deleteMany({ where: { usuarioId: { in: [USUARIO_PADRE, USUARIO_SECRETARIA] } } });
  await prisma.conversacionAgente.deleteMany({ where: { usuarioId: { in: [USUARIO_PADRE, USUARIO_SECRETARIA] } } });
}

(async () => {
  const m = await crearMundo(prisma);
  try {
    await prisma.cuota.create({
      data: { id: `${P}-agente-cuota`, alumnoId: m.hijo1, mes: 11, anio: 2026, montoBase: 30000, descuento: 0, montoFinal: 30000, vencimiento: new Date("2026-11-10T00:00:00Z"), estado: "vencida" },
    });

    // 1. Responsable: cuotas y horario de su hijo, por la clave corta.
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a2"}'), pide("horario_del_alumno", '{"alumno":"a2"}', "ll2"), texto("Debe noviembre.")]);
    const servicio = new AgenteService(llm, repo, lecturas);
    const padre = { canal: "web" as const, rol: "padre" as const, usuarioId: USUARIO_PADRE, padreId: m.padreId };
    const r = await servicio.conversar(padre, { mensaje: "¿Debo algo de Tomás?" });
    ok("responde el texto del modelo", r.respuesta, "Debe noviembre.");
    const contexto = (llm.pedidos[0]!.mensajes[1] as { texto: string }).texto;
    // Orden por nombre: Lunaav (a1), Tomasav (a2).
    ok("el contexto nombra a sus dos hijos con clave", /a1 Lunaav, a2 Tomasav/.test(contexto), true);
    const cuotas = (llm.pedidos[1]!.mensajes.at(-1) as { contenido: string }).contenido;
    ok("cuotas: la de noviembre, formateada", /"mes":"noviembre 2026","estado":"vencida","monto":"\$30\.000","vence":"10\/11"/.test(cuotas), true);
    const horario = (llm.pedidos[2]!.mensajes.at(-1) as { contenido: string }).contenido;
    ok("horario: el curso de prueba con sus clases", /"clases":\["/.test(horario), true);
    const todo = JSON.stringify(llm.pedidos);
    ok("nada de DNI, ids reales ni el alumno ajeno viaja al modelo", si(/9940001|prueba-tmp-av|Ajenoav/.test(todo)), "no");

    // 2. Clave ajena y herramienta del instituto: denegadas.
    const llm2 = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a3"}'), pide("buscar_alumno", '{"texto":"Ajenoav"}', "ll2"), texto("No puedo.")]);
    await new AgenteService(llm2, repo, lecturas).conversar(padre, { conversacionId: r.conversacionId, mensaje: "¿Y el otro chico?" });
    // Lo que volvió de las herramientas (lo que pidió el modelo, con el nombre que él escribió, no cuenta).
    const devuelto = llm2.pedidos.flatMap((p) => p.mensajes.filter((x) => x.rol === "herramienta"));
    ok("el modelo no recibió nada del alumno ajeno", si(/Ajenoav|Kids|curso/.test(JSON.stringify(devuelto))), "no");

    const usos = await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: USUARIO_PADRE, herramienta: { not: "uso_de_tokens" } }, orderBy: { creadoEn: "asc" } });
    ok("auditoría del responsable", usos.map((u) => `${u.herramienta}:${u.resultado}`).join(", "), "cuotas_del_alumno:ok, horario_del_alumno:ok, cuotas_del_alumno:denegado, buscar_alumno:denegado");
    ok("la auditoría guarda claves, no ids ni DNI", si(/prueba-tmp-av|9940001/.test(JSON.stringify(usos.map((u) => u.argumentos)))), "no");

    // 3. Historial en orden, también entre pedidos.
    const historial = await repo.ultimosMensajes(r.conversacionId, 10);
    ok("historial en orden", historial.map((h) => h.autor).join(","), "usuario,asistente,usuario,asistente");

    // 4. Secretaría: busca, y la clave queda guardada en la conversación.
    const llm3 = new FakeLlmClient([pide("buscar_alumno", '{"texto":"ajenoav pruebaav"}'), pide("horario_del_alumno", '{"alumno":"a1"}', "ll2"), texto("Cursa los…")]);
    const r3 = await new AgenteService(llm3, repo, lecturas).conversar({ canal: "web", rol: "secretario", usuarioId: USUARIO_SECRETARIA }, { mensaje: "¿Qué horario tiene Ajeno?" });
    const encontrado = (llm3.pedidos[1]!.mensajes.at(-1) as { contenido: string }).contenido;
    ok("buscar: nombre de pila, inicial y curso", /"alumno":"a1","nombre":"Ajenoav P\."/.test(encontrado), true);
    const guardada = await prisma.conversacionAgente.findUnique({ where: { id: r3.conversacionId } });
    // jsonb reordena las claves de cada objeto: se compara campo por campo.
    const [clave] = (guardada?.claves ?? []) as { clave: string; id: string; nombreDePila: string }[];
    ok("la clave quedó en la conversación", `${clave?.clave} ${clave?.id === m.alumnoAjeno} ${clave?.nombreDePila}`, "a1 true Ajenoav");

    // 5. Ajena para otra cuenta.
    const ajena = await servicio.conversar(padre, { conversacionId: r3.conversacionId, mensaje: "hola" }).then(() => "respondió", (e: Error) => e.name);
    ok("la conversación de la secretaría no la abre un responsable", ajena, "EntityNotFoundError");

    // 6. Limpieza: una conversación de hace 100 días se borra con sus mensajes; la de hoy queda.
    await prisma.conversacionAgente.update({ where: { id: r3.conversacionId }, data: { ultimoMensajeEn: new Date(Date.now() - 100 * 86_400_000) } });
    await limpiarAgente(repo);
    ok("la vieja se borró", await prisma.conversacionAgente.count({ where: { id: r3.conversacionId } }), 0);
    ok("sus mensajes también", await prisma.mensajeAgente.count({ where: { conversacionId: r3.conversacionId } }), 0);
    ok("la de hoy sigue", await prisma.conversacionAgente.count({ where: { id: r.conversacionId } }), 1);

    // 7. Herramientas de la Fase 2b sobre los services reales: lo de un hijo, nada en borrador, y lo del profesor.
    const fechaUtc = (dias: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + dias));
    await prisma.asistencia.create({ data: { id: `${P}-agente-asis`, alumnoId: m.hijo1, cursoId: m.cursoId, fecha: fechaUtc(-3), estado: "ausente", justificada: true, motivo: "Gripe" } });
    const evaluacion = (id: string, nombre: string, estado: "borrador" | "publicada") =>
      prisma.evaluacion.create({ data: { id: `${P}-agente-${id}`, cursoId: m.cursoId, nombre, tipo: "examen", fecha: fechaUtc(10), periodo: "noviembre", estado } });
    await evaluacion("ev-pub", "Pruebaav publicado", "publicada");
    await evaluacion("ev-bor", "Pruebaav borrador", "borrador");
    const pasada = await prisma.evaluacion.create({ data: { id: `${P}-agente-ev-pasada`, cursoId: m.cursoId, nombre: "Pruebaav pasada", tipo: "oral", fecha: fechaUtc(-8), periodo: "noviembre", estado: "publicada" } });
    const pasadaBorrador = await prisma.evaluacion.create({ data: { id: `${P}-agente-ev-pasada-bor`, cursoId: m.cursoId, nombre: "Pruebaav oculta", tipo: "oral", fecha: fechaUtc(-9), periodo: "noviembre", estado: "borrador" } });
    await prisma.calificacion.create({ data: { id: `${P}-agente-nota1`, evaluacionId: pasada.id, alumnoId: m.hijo1, nota: "8" } });
    await prisma.calificacion.create({ data: { id: `${P}-agente-nota2`, evaluacionId: pasadaBorrador.id, alumnoId: m.hijo1, nota: "3" } });
    await prisma.observacion.create({ data: { id: `${P}-agente-obs`, alumnoId: m.hijo1, emisorId: m.admin, emisorRol: "admin", fecha: fechaUtc(-1), texto: "Muy buen trabajo en clase.", categoria: "felicitacion" } });

    const herramientas = async (ctx: Parameters<AgenteService["conversar"]>[0], pedidos: [string, string][], mensaje = "consulta") => {
      const modelo = new FakeLlmClient([...pedidos.map(([n, a], i) => pide(n, a, `h${i}`)), texto("listo")]);
      await new AgenteService(modelo, repo, lecturas).conversar(ctx, { mensaje });
      // El último pedido al modelo lleva todos los resultados de la pregunta, en orden.
      return modelo.pedidos.at(-1)!.mensajes.filter((y) => y.rol === "herramienta").map((y) => (y as { contenido: string }).contenido);
    };
    // El responsable: a1 = Lunaav, a2 = Tomasav (orden por nombre). Hijo1 es Tomasav.
    // (El loop del agente da hasta 4 vueltas por pregunta: de a tres herramientas como mucho.)
    const [asis, evs, notas] = await herramientas(padre, [
      ["asistencias_del_alumno", '{"alumno":"a2"}'],
      ["evaluaciones_del_alumno", '{"alumno":"a2"}'],
      ["notas_del_alumno", '{"alumno":"a2"}'],
    ]);
    const [obs, info, cal] = await herramientas(padre, [
      ["observaciones_del_alumno", '{"alumno":"a2"}'],
      ["info_instituto", "{}"],
      ["calendario", "{}"],
    ]);
    ok("asistencia: una ausencia justificada, con su motivo en la web", /"cantidadAusentesJustificadas":1.*"motivo":"Gripe"/.test(asis!), true);
    ok("evaluaciones: solo la publicada que falta", /"cantidadProximas":1.*Pruebaav publicado/.test(evs!) && !/borrador|pasada|oculta/.test(evs!), true);
    ok("notas: solo la de la evaluación publicada", /"cantidadNotas":1.*"nota":"8"/.test(notas!) && !/"nota":"3"|oculta/.test(notas!), true);
    ok("observaciones del instituto: tipo y autor, sin el texto (el modelo no lo ve)", /felicitación.*Pruebaav admin · Administración/.test(obs!) && !/Muy buen trabajo/.test(obs!), true);
    ok("info_instituto responde (aunque no haya nada cargado)", /^\{/.test(info!), true);
    ok("calendario del ciclo activo", /"primerDiaDeClases":"\d\d\/\d\d"/.test(cal!), true);
    const [ajenoAsis] = await herramientas(padre, [["asistencias_del_alumno", '{"alumno":"a3"}']]);
    ok("la asistencia de un alumno ajeno se deniega", /no está en esta conversación/.test(ajenoAsis!), true);

    // El profesor ve sus cursos y alumnos; el curso de otro profesor no existe para él.
    const profe = { canal: "web" as const, rol: "profesor" as const, usuarioId: m.profe, profesorId: m.profesorId };
    const [cursos, nomina, otro] = await herramientas(profe, [
      ["mis_cursos", "{}"],
      ["alumnos_del_curso", '{"curso":"Pruebaav Kids"}'],
      ["alumnos_del_curso", '{"curso":"Pruebaav Multi"}'],
    ]);
    ok("mis_cursos: su curso con las clases del horario", /Pruebaav Kids.*martes 14:00 a 15:00.*jueves 14:00 a 15:00/.test(cursos!), true);
    ok("alumnos_del_curso: dos alumnos, cada uno con su clave", /"cantidadAlumnos":2/.test(nomina!) && (nomina!.match(/"alumno":"a\d+"/g) ?? []).length === 2, true);
    ok("el curso de otro profesor no se encuentra y no se nombra a sus alumnos", /No encontré ese curso/.test(otro!) && !/Ajenoav/.test(otro!), true);

    // Secretaría: la nómina trae claves para seguir con cuotas; el resumen de cobros no trae nombres.
    const secre = { canal: "web" as const, rol: "secretario" as const, usuarioId: USUARIO_SECRETARIA };
    const [nominaSecre, cobros] = await herramientas(secre, [
      ["alumnos_del_curso", '{"curso":"Pruebaav Kids"}'],
      ["resumen_cobros_mes", "{}"],
    ]);
    ok("la secretaría recibe una clave por alumno", /"alumno":"a1".*"alumno":"a2"/.test(nominaSecre!), true);
    ok("resumen de cobros: solo totales", /"totalCobradoEnElMes":"\$/.test(cobros!) && !/Pruebaav|Tomasav|Lunaav/.test(cobros!), true);

    // 8. `cursos` (administración y secretaría) contra la base: mismos números que una consulta directa; un curso inactivo con alumnos
    // aparece en cursosInactivos y se reconoce por nombre (nunca «no existe»); un nombre que no existe no devuelve la lista entera.
    const nivelInactivo = await prisma.curso.findUniqueOrThrow({ where: { id: `${P}-curso` }, select: { nivelId: true } });
    await prisma.curso.create({ data: { id: `${P}-curso-inactivo`, nombre: "Pruebaav Inactivo", nivelId: nivelInactivo.nivelId, profesorId: m.profesorId, cicloId: m.cicloId, cupo: 30, estado: "inactivo" } });
    await prisma.alumno.create({
      data: { id: `${P}-alumno-inactivo`, nombre: "Inactivoav", apellido: "Pruebaav", dni: "99400014", fechaNacimiento: new Date("2015-01-01T00:00:00Z"), fechaInscripcion: new Date(), estado: "activo", padreId: `${P}-ajeno`, cursoId: `${P}-curso-inactivo`, aplicaDescuentoHermanos: false },
    });
    await prisma.inscripcion.create({ data: { id: `${P}-alumno-inactivo-insc`, alumnoId: `${P}-alumno-inactivo`, cursoId: `${P}-curso-inactivo`, cicloId: m.cicloId, fecha: new Date(), aplicaDescuentoHermanos: false } });
    const [cursosJson] = await herramientas(secre, [["cursos", "{}"]]);
    const c = JSON.parse(cursosJson!) as { cicloAnio: number; cantidadCursosActivos: number; cantidadAlumnosActivos: number; cantidadAlumnosEnCursosActivos: number; cursos: { nombre: string; nivel: string; cantidadAlumnos: number }[]; cursosInactivos: { nombre: string; cantidadAlumnos: number }[] };
    const cicloActivo = await prisma.ciclo.findFirstOrThrow({ where: { activo: true } });
    ok("cursos: el año del ciclo activo", c.cicloAnio, cicloActivo.anio);
    ok("cursos: cantidad de cursos activos igual a la base", c.cantidadCursosActivos, await prisma.curso.count({ where: { cicloId: cicloActivo.id, estado: "activo" } }));
    ok("cursos: alumnos activos de todo el instituto igual a la base", c.cantidadAlumnosActivos, await prisma.alumno.count({ where: { estado: "activo" } }));
    ok("cursos: alumnos en cursos activos igual a la base", c.cantidadAlumnosEnCursosActivos, await prisma.alumno.count({ where: { estado: "activo", curso: { cicloId: cicloActivo.id, estado: "activo" } } }));
    ok("cursos: la suma de los cursos da el total", c.cursos.reduce((t, x) => t + x.cantidadAlumnos, 0), c.cantidadAlumnosEnCursosActivos);
    ok("cursos: el curso de prueba figura con sus 2 alumnos", c.cursos.find((x) => x.nombre === "Pruebaav Kids")?.cantidadAlumnos, 2);
    ok("cursos: el inactivo con alumnos figura aparte", JSON.stringify(c.cursosInactivos.find((x) => x.nombre === "Pruebaav Inactivo")), '{"nombre":"Pruebaav Inactivo","cantidadAlumnos":1}');
    ok("cursos: sin nombres de alumnos", si(/Tomasav|Lunaav|Ajenoav|Inactivoav/.test(cursosJson!)), "no");
    const [inactivo, noExiste] = await herramientas(secre, [
      ["alumnos_del_curso", '{"curso":"Pruebaav Inactivo"}'],
      ["alumnos_del_curso", '{"curso":"Zzzqx Wwwvy"}'],
    ]);
    ok("curso inactivo: se encuentra, con su nota y su alumno", /"estado":"inactivo","nota":"El curso Pruebaav Inactivo está inactivo\.","cantidadAlumnos":1/.test(inactivo!), true);
    ok("curso inexistente: no devuelve la lista de cursos", /No encontré ese curso\./.test(noExiste!) && !/Pruebaav Kids|cursosDisponibles/.test(noExiste!), true);

    // 8b. Rankings del instituto (solo lectura) contra una consulta directa a la base.
    // 8a. `alumnos_por_curso` (respuesta literal del servidor): lo que dice el asistente es exactamente el texto de la herramienta y los números
    // coinciden con la base (alumnos activos por curso activo del ciclo activo; inactivos con alumnos al final).
    const cursosActivos = await prisma.curso.findMany({ where: { cicloId: cicloActivo.id, estado: "activo" }, select: { id: true, nombre: true } });
    const activosPorCurso = new Map((await prisma.alumno.groupBy({ by: ["cursoId"], where: { estado: "activo" }, _count: { _all: true } })).map((g) => [g.cursoId, g._count._all]));
    const modeloLiteral = new FakeLlmClient([pide("alumnos_por_curso", "{}")]);
    const literal = await new AgenteService(modeloLiteral, repo, lecturas).conversar(secre, { mensaje: "¿Cuántos alumnos hay en cada curso?" });
    ok("alumnos por curso: una sola llamada al modelo (la respuesta la arma el servidor)", modeloLiteral.pedidos.length, 1);
    const lineas = literal.respuesta.split("\n");
    const totalActivosEnCursosActivos = cursosActivos.reduce((t, x) => t + (activosPorCurso.get(x.id) ?? 0), 0);
    ok("alumnos por curso: el encabezado dice el año, los cursos y los alumnos de la base", lineas[0], `Ciclo ${cicloActivo.anio}: ${cursosActivos.length} ${cursosActivos.length === 1 ? "curso activo" : "cursos activos"} con ${totalActivosEnCursosActivos} ${totalActivosEnCursosActivos === 1 ? "alumno" : "alumnos"}.`);
    const filasCurso = lineas.slice(1).filter((l) => !l.startsWith("Cursos inactivos") && !l.startsWith("…"));
    const cantidadDe = (linea: string) => Number(/: (\d+)$/.exec(linea)![1]);
    if (!lineas.some((l) => l.startsWith("…"))) {
      // Un curso por línea: «Nombre: N», o «Nombre — horario: N» si otro curso se llama igual. Se emparejan de a una.
      const sinEmparejar = [...filasCurso];
      const faltantes = cursosActivos.filter((x) => {
        const n = activosPorCurso.get(x.id) ?? 0;
        const i = sinEmparejar.findIndex((l) => (l === `${x.nombre}: ${n}` || (l.startsWith(`${x.nombre} — `) && l.endsWith(`: ${n}`))));
        if (i < 0) return true;
        sinEmparejar.splice(i, 1);
        return false;
      });
      ok("alumnos por curso: una línea por curso activo, con su cantidad igual a la base", `${faltantes.length}/${sinEmparejar.length}`, "0/0");
    }
    ok("alumnos por curso: de más a menos alumnos", filasCurso.every((l, i) => i === 0 || cantidadDe(filasCurso[i - 1]!) >= cantidadDe(l)), true);
    ok("alumnos por curso: entra en 1.500 caracteres y no trae datos de alumnos", si(literal.respuesta.length > 1500 || /Tomasav|Lunaav|Ajenoav|Inactivoav|prueba-tmp-av/.test(literal.respuesta)), "no");
    ok("alumnos por curso: el inactivo con alumnos figura al final", /\nCursos inactivos con alumnos:.*Pruebaav Inactivo: 1/.test(literal.respuesta), true);

    // 8c. `deuda_por_curso`, `resumen_cobros_mes` con mes y comparación y `alumnos_en_alerta` contra consultas directas a la base (solo lectura).
    const [deudaCursosJson] = await herramientas(secre, [["deuda_por_curso", "{}"]]);
    type FilaDeCursoDirecta = { curso: string; cantidadAlumnos: number; cantidadAlDia: number; cantidadConDeuda: number; porcentajeAlDia: number | null };
    const dc = JSON.parse(deudaCursosJson!) as { cantidadCursosConAlumnos: number; cursos: FilaDeCursoDirecta[] };
    const alumnosDeCursos = await prisma.alumno.findMany({ where: { estado: "activo", cursoId: { in: cursosActivos.map((x) => x.id) } }, select: { id: true, cursoId: true } });
    const conVencida = new Set((await prisma.cuota.findMany({ where: { estado: "vencida", alumnoId: { in: alumnosDeCursos.map((a) => a.id) } }, select: { alumnoId: true } })).map((q) => q.alumnoId));
    const esperadoCursos: FilaDeCursoDirecta[] = cursosActivos
      .map((x) => {
        const delCurso = alumnosDeCursos.filter((a) => a.cursoId === x.id);
        const deben = delCurso.filter((a) => conVencida.has(a.id)).length;
        return { curso: x.nombre, cantidadAlumnos: delCurso.length, cantidadConDeuda: deben, cantidadAlDia: delCurso.length - deben, porcentajeAlDia: delCurso.length === 0 ? null : Math.round(((delCurso.length - deben) / delCurso.length) * 100) };
      })
      .filter((f) => f.cantidadAlumnos > 0);
    ok("deuda por curso: cursos con alumnos igual a la base", dc.cantidadCursosConAlumnos, esperadoCursos.length);
    const claveDeCurso = (f: FilaDeCursoDirecta) => `${f.curso}|${f.cantidadAlumnos}|${f.cantidadAlDia}|${f.cantidadConDeuda}|${f.porcentajeAlDia}`;
    // Dos cursos con el mismo nombre llevan su horario (« — Martes y Jueves 10:00»): se compara sin esa cola, de los dos lados.
    const sinHorario = (f: FilaDeCursoDirecta) => ({ ...f, curso: f.curso.replace(/ — .*$/, "") });
    ok("deuda por curso: cada curso, con sus alumnos, al día, con deuda y porcentaje igual a la base", dc.cursos.map(sinHorario).map(claveDeCurso).sort(), esperadoCursos.map(sinHorario).map(claveDeCurso).sort());
    ok("deuda por curso: ningún curso se nombra igual que otro (los repetidos llevan su horario)", new Set(dc.cursos.map((f) => f.curso.toLowerCase())).size, dc.cursos.length);
    ok("deuda por curso: ordenado por alumnos con deuda", dc.cursos.every((f, i) => i === 0 || dc.cursos[i - 1]!.cantidadConDeuda >= f.cantidadConDeuda), true);
    ok("deuda por curso: sin nombres de alumnos", si(/Tomasav|Lunaav|Ajenoav|prueba-tmp-av/.test(deudaCursosJson!)), "no");

    const ahoraAr = hoyISOEnArgentina().split("-").map(Number) as [number, number, number];
    const mesActual = { mes: ahoraAr[1], anio: ahoraAr[0] };
    const mesPrevio = mesActual.mes === 1 ? { mes: 12, anio: mesActual.anio - 1 } : { mes: mesActual.mes - 1, anio: mesActual.anio };
    const cobradoDe = async (mes: number, anio: number) => {
      const pagos = await prisma.pago.findMany({ where: { fechaPago: { gte: new Date(Date.UTC(anio, mes - 1, 1)), lt: new Date(Date.UTC(anio, mes, 1)) } }, select: { monto: true } });
      return { cantidad: pagos.length, total: pagos.reduce((t, x) => t + x.monto, 0) };
    };
    // Cada consulta con su pregunta: el mes que vale es el que dice la persona, no el que elige el modelo.
    const [cobMes] = await herramientas(secre, [["resumen_cobros_mes", '{"mes":"octubre","comparar":""}']], "¿Cuánto se cobró el mes pasado?");
    const [cobComparado] = await herramientas(secre, [["resumen_cobros_mes", '{"mes":"","comparar":""}']], "¿Cuánto se cobró este mes comparado con el mes pasado?");
    const [cobFuturo] = await herramientas(secre, [["resumen_cobros_mes", `{"mes":"${mesActual.anio + 1}-01","comparar":""}`]], `¿Cuánto se cobró en enero de ${mesActual.anio + 1}?`);
    const previo = await cobradoDe(mesPrevio.mes, mesPrevio.anio);
    const actualCob = await cobradoDe(mesActual.mes, mesActual.anio);
    const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
    const cm = JSON.parse(cobMes!) as { totalCobradoEnElMes: string; cantidadPagosDelMes: number };
    ok("cobros del mes pasado: lo cobrado y los pagos igual a la base", `${cm.totalCobradoEnElMes}|${cm.cantidadPagosDelMes}`, `${pesos(previo.total)}|${previo.cantidad}`);
    const cc = JSON.parse(cobComparado!) as { totalCobradoEnElMes: string; mesAnterior: { totalCobradoEnElMes: string; diferenciaCobrado: string } };
    const diferencia = actualCob.total === previo.total ? "igual" : `${pesos(Math.abs(actualCob.total - previo.total))} ${actualCob.total > previo.total ? "más" : "menos"}`;
    ok("cobros comparados: el mes actual, el anterior y la diferencia igual a la base", `${cc.totalCobradoEnElMes}|${cc.mesAnterior.totalCobradoEnElMes}|${cc.mesAnterior.diferenciaCobrado}`, `${pesos(actualCob.total)}|${pesos(previo.total)}|${diferencia}`);
    ok("cobros de un mes futuro: lo dice", /Ese mes todavía no llegó/.test(cobFuturo!), true);

    const [alertasJson, alertasDeudaJson, evalJson] = await herramientas(secre, [["alumnos_en_alerta", '{"regla":""}'], ["alumnos_en_alerta", '{"regla":"deuda"}'], ["alumnos_en_alerta", '{"regla":"evaluacion"}']]);
    const distintos = async (regla: "deuda_cuotas" | "inasistencias_seguidas" | "alumno_en_riesgo") => new Set((await prisma.alertaAutomatica.findMany({ where: { regla, resueltaEn: null }, select: { alumnoId: true } })).map((x) => x.alumnoId)).size;
    const al = JSON.parse(alertasJson!) as { cantidadEnRiesgo: number; cantidadConDeuda: number; cantidadConFaltasSeguidas: number; cantidadAlumnosEnAlerta: number; alertas: { alumno: string; regla: string }[]; cantidadEvaluacionesSinNotas?: number };
    ok("alertas: alumnos en riesgo, con deuda y con faltas seguidas igual a las alertas abiertas de la base", `${al.cantidadEnRiesgo}|${al.cantidadConDeuda}|${al.cantidadConFaltasSeguidas}`, `${await distintos("alumno_en_riesgo")}|${await distintos("deuda_cuotas")}|${await distintos("inasistencias_seguidas")}`);
    const alumnosConAlerta = new Set((await prisma.alertaAutomatica.findMany({ where: { resueltaEn: null, alumnoId: { not: null } }, select: { alumnoId: true } })).map((x) => x.alumnoId));
    ok("alertas: alumnos distintos en alerta igual a la base", al.cantidadAlumnosEnAlerta, alumnosConAlerta.size);
    ok("alertas: evaluaciones sin notas igual a la base", al.cantidadEvaluacionesSinNotas, await prisma.alertaAutomatica.count({ where: { regla: "evaluacion_sin_notas", resueltaEn: null, evaluacionId: { not: null } } }));
    ok("alertas: hasta 15 filas, en riesgo primero, y sin ids ni DNI", si(al.alertas.length > 15 || /prueba-tmp-av-|"alumnoId"|"dni"/i.test(alertasJson!) || (al.alertas.some((x) => x.regla === "en riesgo") && al.alertas[0]!.regla !== "en riesgo")), "no");
    ok("alertas por regla: «deuda» solo trae alertas de deuda", (JSON.parse(alertasDeudaJson!) as { alertas: { regla: string }[] }).alertas.every((x) => x.regla === "deuda"), true);
    ok("alertas de evaluaciones: sin claves de alumno", si(/"alumno":"a\d+"/.test(evalJson!)), "no");
    const deudaDirecta = await prisma.cuota.findMany({ where: { estado: "vencida", alumno: { estado: "activo", curso: { cicloId: cicloActivo.id } } }, select: { alumnoId: true, montoFinal: true, alumno: { select: { nombre: true, apellido: true } } } });
    const porDeudor = new Map<string, { nombre: string; total: number; cuotas: number }>();
    for (const q of deudaDirecta) {
      const f = porDeudor.get(q.alumnoId) ?? { nombre: `${q.alumno.nombre.trim()} ${q.alumno.apellido.trim()}`, total: 0, cuotas: 0 };
      f.total += q.montoFinal;
      f.cuotas += 1;
      porDeudor.set(q.alumnoId, f);
    }
    const esperadoDeuda = [...porDeudor.values()].sort((a, b) => b.total - a.total || b.cuotas - a.cuotas || a.nombre.localeCompare(b.nombre)).slice(0, 5);
    const [deudaJson, deudaDosJson, deudaMalJson] = await herramientas(secre, [["alumnos_con_mas_deuda", '{"cantidad":""}'], ["alumnos_con_mas_deuda", '{"cantidad":"2"}'], ["alumnos_con_mas_deuda", '{"cantidad":"11"}']]);
    const deuda = JSON.parse(deudaJson!) as { cantidadAlumnosConDeuda: number; resumen: string; alumnos: { alumno: string; nombre: string; curso: string; cantidadCuotasVencidas: number; totalVencido: string; meses: string[] }[] };
    ok("deuda: los 5 de mayor deuda, en el mismo orden que la base", deuda.alumnos.map((x) => `${x.nombre}|${x.cantidadCuotasVencidas}|${x.totalVencido}`), esperadoDeuda.map((x) => `${x.nombre}|${x.cuotas}|$${x.total.toLocaleString("es-AR")}`));
    ok("deuda: cantidad de alumnos con deuda igual a la base", deuda.cantidadAlumnosConDeuda, porDeudor.size);
    ok("deuda: el resumen nombra a todos los de la lista", deuda.alumnos.every((x) => deuda.resumen.includes(x.nombre) && deuda.resumen.includes(x.totalVencido)), true);
    ok("deuda: una clave corta por alumno y ningún id ni DNI", si(deuda.alumnos.some((x) => !/^a\d+$/.test(x.alumno)) || /prueba-tmp-av|9940001|dni/i.test(deudaJson!)), "no");
    ok("deuda: «2» devuelve dos", (JSON.parse(deudaDosJson!) as { alumnos: unknown[] }).alumnos.length, Math.min(2, porDeudor.size));
    ok("deuda: una cantidad fuera de rango se rechaza", /cantidad/.test(deudaMalJson!) && !/"alumnos"/.test(deudaMalJson!), true);
    const hoyUtc = new Date(`${hoyISOEnArgentina()}T00:00:00.000Z`);
    const desde30 = new Date(hoyUtc.getTime() - 29 * 86_400_000);
    const faltasDirectas = await prisma.asistencia.findMany({ where: { estado: "ausente", fecha: { gte: desde30, lte: hoyUtc }, alumno: { estado: "activo" }, curso: { cicloId: cicloActivo.id } }, select: { alumnoId: true, justificada: true, alumno: { select: { nombre: true, apellido: true } } } });
    const porFaltador = new Map<string, { nombre: string; faltas: number; just: number }>();
    for (const q of faltasDirectas) {
      const f = porFaltador.get(q.alumnoId) ?? { nombre: `${q.alumno.nombre.trim()} ${q.alumno.apellido.trim()}`, faltas: 0, just: 0 };
      f.faltas += 1;
      if (q.justificada) f.just += 1;
      porFaltador.set(q.alumnoId, f);
    }
    const esperadoFaltas = [...porFaltador.values()].sort((a, b) => b.faltas - a.faltas || a.nombre.localeCompare(b.nombre)).slice(0, 5);
    const [faltasJson, faltasMalJson] = await herramientas(secre, [["alumnos_con_mas_faltas", '{"cantidad":"","dias":""}'], ["alumnos_con_mas_faltas", '{"cantidad":"3","dias":"3"}']]);
    if (esperadoFaltas.length === 0) ok("faltas: sin faltas en 30 días, lo dice", /No hubo faltas en los últimos 30 días\./.test(faltasJson!), true);
    else {
      const faltas = JSON.parse(faltasJson!) as { cantidadAlumnosConFaltas: number; resumen: string; alumnos: { nombre: string; cantidadFaltas: number; cantidadJustificadas: number }[] };
      ok("faltas: los 5 que más faltaron, en el mismo orden que la base", faltas.alumnos.map((x) => `${x.nombre}|${x.cantidadFaltas}|${x.cantidadJustificadas}`), esperadoFaltas.map((x) => `${x.nombre}|${x.faltas}|${x.just}`));
      ok("faltas: cantidad de alumnos con faltas igual a la base", faltas.cantidadAlumnosConFaltas, porFaltador.size);
      ok("faltas: el resumen dice los 30 días y nunca un motivo", /^En los últimos 30 días/.test(faltas.resumen) && !/Gripe|motivo/.test(faltasJson!), true);
    }
    ok("faltas: menos de 7 días se rechaza", /dias/.test(faltasMalJson!) && !/"alumnos"/.test(faltasMalJson!), true);

    // 9. `asistencia_del_curso` sobre los services reales: el profesor ve quién faltó en su curso, un curso ajeno no existe para él, una clase
    // marcada «sin clases» muestra el motivo solo a la secretaría y nunca sale un motivo de ausencia.
    const iso = (d: Date) => d.toISOString().slice(0, 10);
    await prisma.asistencia.create({ data: { id: `${P}-agente-asis2`, alumnoId: m.hijo2, cursoId: m.cursoId, fecha: fechaUtc(-3), estado: "tarde", justificada: false } });
    await prisma.claseSinDictar.create({ data: { id: `${P}-agente-sinclases`, cursoId: m.cursoId, fecha: fechaUtc(-5), motivo: "Corte de luz", registradaPor: m.profe } });
    const [delDia, ultima, sinClasesProfe, vacio, ajeno] = await herramientas(profe, [
      ["asistencia_del_curso", `{"curso":"","fecha":"${iso(fechaUtc(-3))}"}`],
      ["asistencia_del_curso", '{"curso":"Pruebaav Kids","fecha":""}'],
      ["asistencia_del_curso", `{"curso":"","fecha":"${iso(fechaUtc(-5))}"}`],
      ["asistencia_del_curso", `{"curso":"","fecha":"${iso(fechaUtc(-9))}"}`],
      ["asistencia_del_curso", '{"curso":"Pruebaav Multi","fecha":"ayer"}'],
    ]);
    const dia = JSON.parse(delDia!) as { curso: string; cantidadAusentes: number; cantidadTardes: number; cantidadPresentes: number; ausentes: { nombre: string; justificada: boolean }[]; tardes: string[] };
    ok("asistencia del curso: quién faltó (justificada) y quién llegó tarde, con nombre y letra del apellido", `${dia.curso} ${dia.cantidadAusentes}/${dia.cantidadTardes}/${dia.cantidadPresentes} ${JSON.stringify(dia.ausentes)} ${dia.tardes.join(",")}`, 'Pruebaav Kids 1/1/0 [{"nombre":"Tomasav P.","justificada":true}] Lunaav P.');
    ok("asistencia del curso: nunca el motivo de la ausencia ni ids", si(/Gripe|motivo|prueba-tmp-av|alumnoId/.test(delDia!)), "no");
    ok("sin fecha: la última clase con asistencia guardada", (JSON.parse(ultima!) as { fecha: string }).fecha, `${iso(fechaUtc(-3)).slice(8, 10)}/${iso(fechaUtc(-3)).slice(5, 7)}`);
    ok("«sin clases»: el profesor no recibe el motivo", sinClasesProfe, JSON.stringify({ curso: "Pruebaav Kids", fecha: `${iso(fechaUtc(-5)).slice(8, 10)}/${iso(fechaUtc(-5)).slice(5, 7)}`, sinClases: true }));
    ok("un día sin asistencia lo dice", /No hay asistencia cargada de Pruebaav Kids el/.test(vacio!), true);
    ok("el curso de otro profesor no existe para él", /No encontré ese curso/.test(ajeno!) && !/Ajenoav/.test(ajeno!), true);
    const [sinClasesSecre] = await herramientas(secre, [["asistencia_del_curso", `{"curso":"Pruebaav Kids","fecha":"${iso(fechaUtc(-5))}"}`]]);
    ok("«sin clases»: la secretaría sí ve el motivo", /"sinClases":true,"motivo":"Corte de luz"/.test(sinClasesSecre!), true);
  } finally {
    await borrarLoDelAgente();
    await prisma.cuota.deleteMany({ where: { id: `${P}-agente-cuota` } });
    // El mundo borra por alumno y por curso, pero estas filas cuelgan de las evaluaciones: se van primero.
    await prisma.claseSinDictar.deleteMany({ where: { id: `${P}-agente-sinclases` } });
    await prisma.calificacion.deleteMany({ where: { id: { startsWith: `${P}-agente-` } } });
    await prisma.evaluacion.deleteMany({ where: { id: { startsWith: `${P}-agente-` } } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
})();
