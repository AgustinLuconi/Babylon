import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AlumnoConClave } from "../src/modules/agente/agente.contexto";
import type { ConversacionAgente, MensajeAgente, UsoHerramientaAgente } from "../src/modules/agente/agente.entity";
import { ejecutarHerramienta, type AlertasParaAgente, type AlumnoParaAgente, type CursoParaAgente, type LecturasDelAgente } from "../src/modules/agente/agente.herramientas";
import { HERRAMIENTAS } from "../src/modules/agente/agente.herramientas.catalogo";
import {
  deudaPorCurso,
  horarioDeCurso,
  interpretarMes,
  interpretarReglaDeAlerta,
  mesAnterior,
  ordenarAlertas,
  resumenDeAlertas,
  resumenDeDeudaPorCurso,
  textoDeAlumnosPorCurso,
  textoDeDiferencia,
  totalesDelMes,
} from "../src/modules/agente/agente.herramientas.equipo";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import type { RespuestaLlm } from "../src/modules/agente/agente.llm";
import type { AgenteRepository } from "../src/modules/agente/agente.repository";
import { AgenteService, conAnexos, sacarLoDelAnexo, TEXTO_NO_PUDE } from "../src/modules/agente/agente.service";
import { datosEnTexto, verificarRespuesta } from "../src/modules/agente/agente.verificador";

const AHORA = new Date("2026-12-11T15:00:00Z");

describe("1. tope de tokens", () => {
  test("por defecto la respuesta puede tener 500 tokens (el control de calidad admite 1.500 caracteres)", async () => {
    const llm = new FakeLlmClient([{ texto: "Hola", llamadas: [], modelo: "m", fin: "texto" }]);
    const repo = repoVacio();
    const servicio = new AgenteService(llm, repo, lecturasBase(), undefined, { ahora: () => AHORA });
    await servicio.conversar({ canal: "web", rol: "secretario", usuarioId: "us-9" }, { mensaje: "hola" });
    assert.equal(llm.pedidos[0]!.opciones?.maxTokens, 500);
  });
});

describe("2. alumnos por curso (respuesta literal del servidor)", () => {
  test("horarios: los días con la misma hora van juntos, en orden de semana", () => {
    assert.equal(horarioDeCurso([{ diaSemana: "jueves", horaInicio: "16:50", horaFin: "18:20" }, { diaSemana: "martes", horaInicio: "16:50", horaFin: "18:20" }]), "Martes y Jueves 16:50");
    assert.equal(horarioDeCurso([{ diaSemana: "lunes", horaInicio: "10:00", horaFin: "11:00" }, { diaSemana: "viernes", horaInicio: "09:00", horaFin: "10:00" }, { diaSemana: "miercoles", horaInicio: "10:00", horaFin: "11:00" }]), "Viernes 09:00 / Lunes y Miércoles 10:00");
    assert.equal(horarioDeCurso([]), "");
  });

  test("armado: de más a menos alumnos, desempate por nombre, inactivos al final", () => {
    const texto = textoDeAlumnosPorCurso({
      anio: 2026,
      cursos: [
        { nombre: "Kids 1", horario: "Lunes 10:00", cantidad: 3 },
        { nombre: "A2 (Adolescentes) — Martes y Jueves 16:50", horario: "Martes y Jueves 16:50", cantidad: 7 },
        { nombre: "Adults B1", horario: "", cantidad: 3 },
      ],
      inactivos: [{ nombre: "Teens C1", cantidad: 2 }],
    });
    assert.equal(texto, "Ciclo 2026: 3 cursos activos con 13 alumnos.\nA2 (Adolescentes) — Martes y Jueves 16:50: 7\nAdults B1: 3\nKids 1: 3\nCursos inactivos con alumnos: Teens C1: 2.");
  });

  test("dos cursos con el mismo nombre se distinguen con su horario; sin horario o si el nombre ya lo trae, no se repite", () => {
    const texto = textoDeAlumnosPorCurso({
      anio: 2026,
      cursos: [
        { nombre: "A2 (Adolescentes)", horario: "Martes y Jueves 16:50", cantidad: 7 },
        { nombre: "a2 (adolescentes)", horario: "Lunes y Miércoles 15:00", cantidad: 5 },
        { nombre: "Teens A1", horario: "Lunes 10:00", cantidad: 4 },
        { nombre: "Teens A1 Lunes 10:00", horario: "Lunes 10:00", cantidad: 4 },
        { nombre: "Kids", horario: "", cantidad: 2 },
        { nombre: "Kids", horario: "", cantidad: 1 },
      ],
      inactivos: [],
    });
    assert.equal(texto.split("\n").slice(1).join("|"), "A2 (Adolescentes) — Martes y Jueves 16:50: 7|a2 (adolescentes) — Lunes y Miércoles 15:00: 5|Teens A1: 4|Teens A1 Lunes 10:00: 4|Kids: 2|Kids: 1");
  });

  test("singular, sin cursos y sin ciclo", () => {
    assert.equal(textoDeAlumnosPorCurso({ anio: 2026, cursos: [{ nombre: "Kids 1", horario: "", cantidad: 1 }], inactivos: [] }), "Ciclo 2026: 1 curso activo con 1 alumno.\nKids 1: 1");
    assert.equal(textoDeAlumnosPorCurso({ anio: null, cursos: [], inactivos: [] }), "Ciclo activo: 0 cursos activos con 0 alumnos.");
  });

  test("si no entra en el máximo se corta, se dice cuántos faltan y los inactivos se conservan", () => {
    const cursos = Array.from({ length: 80 }, (_, i) => ({ nombre: `Curso ${String(i).padStart(2, "0")} de la mañana con un nombre largo`, horario: "Martes y Jueves 16:50", cantidad: 10 }));
    const texto = textoDeAlumnosPorCurso({ anio: 2026, cursos, inactivos: [{ nombre: "Adults B1", cantidad: 2 }] });
    assert.ok(texto.length <= 1500, `largo ${texto.length}`);
    assert.match(texto, /\n… y \d+ cursos más \(la lista completa está en la pantalla Cursos\)\.\nCursos inactivos con alumnos: Adults B1: 2\.$/);
    const faltan = Number(/y (\d+) cursos más/.exec(texto)![1]);
    assert.equal(texto.split("\n").filter((l) => l.startsWith("Curso ")).length + faltan, 80);
    // Con un máximo chico también corta, y nunca pasa del máximo.
    assert.ok(textoDeAlumnosPorCurso({ anio: 2026, cursos, inactivos: [], maximo: 300 }).length <= 300);
  });

  test("la herramienta devuelve el texto armado con alumnos activos por curso, y el servicio responde exactamente eso", async () => {
    const lecturas = lecturasBase({
      anioDelCicloActivo: async () => 2026,
      cursosDelCicloActivoConInactivos: async () => [
        { id: "c1", nombre: "Kids 1", nivel: "Kids", estado: "activo", horarios: [{ diaSemana: "lunes", horaInicio: "10:00", horaFin: "11:00" }] },
        { id: "c2", nombre: "Teens A2", nivel: "Teens", estado: "activo", horarios: [] },
        { id: "c3", nombre: "Adults B1", nivel: "Adults", estado: "inactivo", horarios: [] },
      ],
      alumnos: async () => [alumno("a", "c1"), alumno("b", "c1"), alumno("c", "c2"), alumno("d", "c3"), { ...alumno("e", "c1"), estado: "inactivo" }],
    });
    const r = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "alumnos_por_curso", "{}", lecturas);
    assert.equal(r.resultado, "ok");
    const esperado = "Ciclo 2026: 2 cursos activos con 3 alumnos.\nKids 1: 2\nTeens A2: 1\nCursos inactivos con alumnos: Adults B1: 1.";
    assert.equal(JSON.parse(r.contenido).respuesta, esperado);

    // Sola: la pregunta termina con el texto del servidor, sin segunda llamada al modelo y sin pasar por el verificador.
    const llm = new FakeLlmClient([{ texto: null, llamadas: [{ id: "l1", nombre: "alumnos_por_curso", argumentos: "{}" }], modelo: "m", fin: "herramientas" } satisfies RespuestaLlm]);
    const repo = repoVacio();
    const servicio = new AgenteService(llm, repo, lecturas, undefined, { ahora: () => AHORA });
    const resp = await servicio.conversar({ canal: "web", rol: "secretario", usuarioId: "us-9" }, { mensaje: "¿Cuántos alumnos hay en cada curso?" });
    assert.equal(resp.respuesta, esperado);
    assert.equal(llm.pedidos.length, 1);
    assert.deepEqual(repo.usos.map((u) => u.herramienta), ["alumnos_por_curso"]);
    assert.notEqual(resp.respuesta, TEXTO_NO_PUDE);

    // Junto con otra herramienta (el caso real: «¿cuánto se cobró en octubre y cuántos alumnos hay en cada curso?»): el modelo responde solo
    // lo demás (no recibe la lista, solo la nota de que se agrega sola) y el servidor pega la lista abajo, tal cual, separada por una línea en blanco.
    const llm2 = new FakeLlmClient([
      { texto: null, llamadas: [{ id: "l1", nombre: "cursos", argumentos: "{}" }, { id: "l2", nombre: "alumnos_por_curso", argumentos: "{}" }], modelo: "m", fin: "herramientas" } satisfies RespuestaLlm,
      { texto: "Hay 2 cursos activos.", llamadas: [], modelo: "m", fin: "fin" } satisfies RespuestaLlm,
    ]);
    const resp2 = await new AgenteService(llm2, repoVacio(), lecturas, undefined, { ahora: () => AHORA }).conversar({ canal: "web", rol: "secretario", usuarioId: "us-9" }, { mensaje: "¿Cuántos cursos hay y cuántos alumnos en cada uno?" });
    assert.equal(resp2.respuesta, `Hay 2 cursos activos.\n\n${esperado}`);
    assert.equal(llm2.pedidos.length, 2);
    const recibido = llm2.pedidos[1]!.mensajes.filter((m) => m.rol === "herramienta").map((m) => (m as { contenido: string }).contenido);
    assert.ok(recibido.some((c) => JSON.parse(c).seAgregaAlFinal === true), "el modelo recibe la nota");
    assert.ok(!recibido.some((c) => c.includes("Kids 1: 2")), "el modelo no recibe la lista");

    // Si el modelo igual copió la lista, no se pega dos veces.
    const llm3 = new FakeLlmClient([
      { texto: null, llamadas: [{ id: "l1", nombre: "cursos", argumentos: "{}" }, { id: "l2", nombre: "alumnos_por_curso", argumentos: "{}" }], modelo: "m", fin: "herramientas" } satisfies RespuestaLlm,
      { texto: esperado, llamadas: [], modelo: "m", fin: "fin" } satisfies RespuestaLlm,
    ]);
    const resp3 = await new AgenteService(llm3, repoVacio(), lecturas, undefined, { ahora: () => AHORA }).conversar({ canal: "web", rol: "secretario", usuarioId: "us-9" }, { mensaje: "¿Cuántos cursos hay y cuántos alumnos en cada uno?" });
    assert.equal(resp3.respuesta, esperado);
  });

  test("al pegar la lista se limpian el marcador y el título colgando que deja el modelo (caso real)", () => {
    const respaldo = [JSON.stringify({ resumen: "Ciclo 2026: 1 curso activo con 2 alumnos.\nKids 1: 2", anexo: "Ciclo 2026: 1 curso activo con 2 alumnos.\nKids 1: 2" })];
    const lista = "Ciclo 2026: 1 curso activo con 2 alumnos.\nKids 1: 2";
    assert.equal(conAnexos("En octubre se cobró $0. \nAlumnos por curso: \n\n{nota}", respaldo), `En octubre se cobró $0.\n\n${lista}`);
    assert.equal(conAnexos("En octubre se cobró $0. [lista]", respaldo), `En octubre se cobró $0.\n\n${lista}`);
    // Un «:» en medio del texto no se toca; sin anexo, el texto queda igual.
    assert.equal(conAnexos("Cobrado: $0 en octubre.", respaldo), `Cobrado: $0 en octubre.\n\n${lista}`);
    assert.equal(conAnexos("Hola: {x}", []), "Hola: {x}");
  });

  test("si el modelo copia la lista (de una respuesta anterior), se le saca antes de controlarla y no se descarta por sus horarios", async () => {
    const lista = "Ciclo 2026: 2 cursos activos con 5 alumnos.\nA2 (Pre Adolescentes) — Martes y Jueves 10:00: 3\nA2 (Pre Adolescentes) — Lunes y Miércoles 16:30: 2";
    assert.equal(sacarLoDelAnexo(`En octubre se cobró $0.\n\n${lista}`, [lista]), "En octubre se cobró $0.");
    assert.equal(sacarLoDelAnexo("En octubre se cobró $0.\n- A2 (Pre Adolescentes) — Martes y Jueves 10:00: 3\n• A2 (Pre Adolescentes) — Lunes y Miércoles 16:30: 2", [lista]), "En octubre se cobró $0.");
    // En párrafo: un renglón que nombra dos cursos de la lista.
    assert.equal(sacarLoDelAnexo("En octubre se cobró $0.\nHay A2 (Pre Adolescentes) — Martes y Jueves 10:00 con 3 y A2 (Pre Adolescentes) — Lunes y Miércoles 16:30 con 2.", [lista]), "En octubre se cobró $0.");
    // Lo demás no se toca.
    assert.equal(sacarLoDelAnexo("En octubre se cobró $0, igual que en noviembre.", [lista]), "En octubre se cobró $0, igual que en noviembre.");

    // De punta a punta: el modelo copia la lista con sus horarios; la respuesta no se descarta y la lista no sale dos veces.
    const lecturas = lecturasBase({
      anioDelCicloActivo: async () => 2026,
      cursosDelCicloActivoConInactivos: async () => [
        { id: "p1", nombre: "A2 (Pre Adolescentes)", nivel: "Teens", estado: "activo", horarios: [{ diaSemana: "martes", horaInicio: "10:00", horaFin: "11:00" }, { diaSemana: "jueves", horaInicio: "10:00", horaFin: "11:00" }] },
        { id: "p2", nombre: "A2 (Pre Adolescentes)", nivel: "Teens", estado: "activo", horarios: [{ diaSemana: "lunes", horaInicio: "16:30", horaFin: "17:30" }, { diaSemana: "miercoles", horaInicio: "16:30", horaFin: "17:30" }] },
      ],
      alumnos: async () => [alumno("a", "p1"), alumno("b", "p1"), alumno("c", "p1"), alumno("d", "p2"), alumno("e", "p2")],
    });
    const llm = new FakeLlmClient([
      { texto: null, llamadas: [{ id: "l1", nombre: "cursos", argumentos: "{}" }, { id: "l2", nombre: "alumnos_por_curso", argumentos: "{}" }], modelo: "m", fin: "herramientas" } satisfies RespuestaLlm,
      { texto: `Hay 2 cursos activos.\n${lista}`, llamadas: [], modelo: "m", fin: "fin" } satisfies RespuestaLlm,
    ]);
    const resp = await new AgenteService(llm, repoVacio(), lecturas, undefined, { ahora: () => AHORA }).conversar({ canal: "telegram", rol: "secretario", usuarioId: "us-9" }, { mensaje: "¿Cuántos cursos hay y cuántos alumnos en cada uno?" });
    assert.equal(resp.respuesta, `Hay 2 cursos activos.\n\n${lista}`);
  });

  test("solo administración y secretaría, por web y Telegram", () => {
    const h = HERRAMIENTAS.find((x) => x.nombre === "alumnos_por_curso")!;
    assert.deepEqual(h.roles, ["admin", "secretario"]);
    assert.deepEqual(h.canales, ["web", "telegram"]);
    assert.equal(h.respondeLiteral, true);
    assert.deepEqual(HERRAMIENTAS.filter((x) => x.respondeLiteral).map((x) => x.nombre).sort(), ["alumnos_por_curso", "mostrar_tutorial"]);
  });
});

describe("3. el verificador controla porcentajes", () => {
  test("se reconocen «100 %», «87,5%» y «100 por ciento»", () => {
    assert.deepEqual(datosEnTexto("Cumplimiento del 100 %, 87,5% y 50 por ciento.").filter((d) => d.tipo === "porcentaje").map((d) => d.valor), ["100", "87.5", "50"]);
    // «87.50%» no es una hora.
    assert.deepEqual(datosEnTexto("87.50%").map((d) => d.tipo), ["porcentaje"]);
  });
  test("un porcentaje inventado se descarta", () => {
    const v = verificarRespuesta("El curso tiene un cumplimiento del 100 %.", ['{"curso":"Kids 1","cantidadAlumnos":4}']);
    assert.equal(v.ok, false);
    assert.deepEqual(v.sinRespaldo.map((d) => `${d.tipo}:${d.valor}`), ["porcentaje:100"]);
  });
  test("uno que viene de un campo porcentaje… pasa (con ±0,5), también «50%» como texto o dentro del resumen", () => {
    const r = ['{"cursos":[{"curso":"Kids 1","porcentajeAlDia":75},{"curso":"Teens","porcentajeAlDia":null}],"resumen":"Hay 2 cursos."}'];
    assert.ok(verificarRespuesta("Kids 1 está al 75 %.", r).ok);
    assert.ok(verificarRespuesta("Kids 1 está al 75,4%.", r).ok);
    assert.equal(verificarRespuesta("Kids 1 está al 76 %.", r).ok, false);
    assert.ok(verificarRespuesta("Asistió el 50%.", ['{"porcentajeDeAsistencia":"50%"}']).ok);
    assert.ok(verificarRespuesta("Está al día el 80 por ciento.", ['{"resumen":"80 % de los alumnos está al día."}']).ok);
    // Un % en otro campo cualquiera de la herramienta no es respaldo.
    assert.equal(verificarRespuesta("Es el 90 %.", ['{"nota":"Descuento del 90 %"}']).ok, false);
    // Lo que escribió la persona en la pregunta sí.
    assert.ok(verificarRespuesta("Sí, el 10 % de descuento.", [], ["¿Aplica el 10 % de descuento?"]).ok);
  });
});

describe("4a. resumen_cobros_mes con mes y comparación", () => {
  test("interpretarMes", () => {
    assert.deepEqual(interpretarMes("", AHORA), { mes: 12, anio: 2026 });
    assert.deepEqual(interpretarMes("noviembre", AHORA), { mes: 11, anio: 2026 });
    assert.deepEqual(interpretarMes("Setiembre", AHORA), { mes: 9, anio: 2026 });
    assert.deepEqual(interpretarMes("11", AHORA), { mes: 11, anio: 2026 });
    assert.deepEqual(interpretarMes("2026-11", AHORA), { mes: 11, anio: 2026 });
    assert.deepEqual(interpretarMes("11/2025", AHORA), { mes: 11, anio: 2025 });
    assert.deepEqual(interpretarMes("octubre de 2025", AHORA), { mes: 10, anio: 2025 });
    assert.deepEqual(interpretarMes("el mes pasado", AHORA), { mes: 11, anio: 2026 });
    assert.deepEqual(interpretarMes("mes pasado", new Date("2027-01-05T15:00:00Z")), { mes: 12, anio: 2026 });
    assert.deepEqual(interpretarMes("este mes", AHORA), { mes: 12, anio: 2026 });
    assert.equal(interpretarMes("13", AHORA), null);
    assert.equal(interpretarMes("fruta", AHORA), null);
    assert.deepEqual(mesAnterior({ mes: 1, anio: 2026 }), { mes: 12, anio: 2025 });
  });

  const cobros = {
    cuotas: [
      { alumnoId: "a", mes: 11, anio: 2026, estado: "pagada" as const, montoFinal: 25000 },
      { alumnoId: "b", mes: 11, anio: 2026, estado: "vencida" as const, montoFinal: 25000 },
      { alumnoId: "a", mes: 12, anio: 2026, estado: "pagada" as const, montoFinal: 25000 },
      { alumnoId: "b", mes: 12, anio: 2026, estado: "pagada" as const, montoFinal: 22500 },
      { alumnoId: "c", mes: 12, anio: 2026, estado: "pendiente" as const, montoFinal: 25000 },
    ],
    pagos: [
      { fechaPago: new Date(Date.UTC(2026, 10, 20)), monto: 25000 },
      { fechaPago: new Date(Date.UTC(2026, 11, 2)), monto: 25000 },
      { fechaPago: new Date(Date.UTC(2026, 11, 5)), monto: 22500 },
    ],
  };

  test("totales de un mes: pagos con fecha de pago dentro del mes", () => {
    const nov = totalesDelMes(cobros, 11, 2026);
    assert.equal(nov.cobrado, 25000);
    assert.equal(nov.campos.mes, "noviembre 2026");
    assert.equal(nov.campos.cantidadVencidasDelMes, 1);
    assert.equal(totalesDelMes(cobros, 12, 2026).campos.totalCobradoEnElMes, "$47.500");
    assert.equal(textoDeDiferencia(47500, 25000), "$22.500 más");
    assert.equal(textoDeDiferencia(10000, 25000), "$15.000 menos");
    assert.equal(textoDeDiferencia(5, 5), "igual");
  });

  test("la herramienta: mes pedido, comparar, mes futuro y mes que no se entiende", async () => {
    const l = lecturasBase({ cobros: async () => cobros });
    const dato = async (args: string) => JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "resumen_cobros_mes", args, l)).contenido);
    const nov = await dato('{"mes":"noviembre","comparar":""}');
    assert.equal(nov.mes, "noviembre 2026");
    assert.equal(nov.totalCobradoEnElMes, "$25.000");
    assert.equal(nov.mesAnterior, undefined);
    const dic = await dato('{"mes":"","comparar":"si"}');
    assert.equal(dic.mes, "diciembre 2026");
    assert.equal(dic.totalCobradoEnElMes, "$47.500");
    assert.equal(dic.mesAnterior.mes, "noviembre 2026");
    assert.equal(dic.mesAnterior.totalCobradoEnElMes, "$25.000");
    assert.equal(dic.mesAnterior.diferenciaCobrado, "$22.500 más");
    assert.equal((await dato("{}")).mes, "diciembre 2026");
    assert.equal((await dato('{"mes":"enero"}')).mes, "enero 2026");
    assert.equal((await dato('{"mes":"2027-01"}')).decir, "Ese mes todavía no llegó.");
    assert.match((await dato('{"mes":"xyz"}')).decir, /No entendí de qué mes/);
    // Lo que dice la herramienta pasa el verificador.
    const contenido = (await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "resumen_cobros_mes", '{"mes":"","comparar":"si"}', l)).contenido;
    assert.ok(verificarRespuesta("En diciembre se cobraron $47.500, $22.500 más que en noviembre ($25.000).", [contenido]).ok);
  });
});

describe("4b. deuda_por_curso", () => {
  const cursos: CursoParaAgente[] = [
    { id: "k1", nombre: "Kids 1", nivel: "Kids", estado: "activo", horarios: [] },
    { id: "t2", nombre: "Teens A2", nivel: "Teens", estado: "activo", horarios: [] },
    { id: "b1", nombre: "Adults B1", nivel: "Adults", estado: "activo", horarios: [] },
    { id: "x", nombre: "Vacío", nivel: "Kids", estado: "activo", horarios: [] },
    { id: "in", nombre: "Inactivo", nivel: "Kids", estado: "inactivo", horarios: [] },
  ];
  const alumnos = [alumno("a", "k1"), alumno("b", "k1"), alumno("c", "k1"), alumno("d", "t2"), alumno("e", "t2"), alumno("f", "b1"), { ...alumno("g", "k1"), estado: "inactivo" as const }, alumno("h", "in")];
  const cuota = (alumnoId: string, montoFinal: number) => ({ alumnoId, mes: 11, anio: 2026, estado: "vencida" as const, montoFinal });

  test("por curso con alumnos: al día, con deuda, porcentaje entero y monto; orden por deuda y monto", () => {
    const filas = deudaPorCurso({ alumnos, cursos, cuotas: [cuota("a", 25000), cuota("a", 25000), cuota("b", 25000), cuota("d", 30000), cuota("g", 99999), cuota("h", 1)] });
    assert.deepEqual(filas.map((f) => f.curso), ["Kids 1", "Teens A2", "Adults B1"]);
    assert.deepEqual(filas[0], { curso: "Kids 1", cantidadAlumnos: 3, cantidadAlDia: 1, cantidadConDeuda: 2, porcentajeAlDia: 33, total: 75000 });
    assert.deepEqual(filas[1], { curso: "Teens A2", cantidadAlumnos: 2, cantidadAlDia: 1, cantidadConDeuda: 1, porcentajeAlDia: 50, total: 30000 });
    assert.equal(filas[2]!.porcentajeAlDia, 100);
    // Un curso sin alumnos activos se omite.
    assert.ok(!filas.some((f) => f.curso === "Vacío"));
  });

  test("resumen: los 5 con más deuda y cuántos cursos están al día", () => {
    const filas = deudaPorCurso({ alumnos, cursos, cuotas: [cuota("a", 25000), cuota("d", 30000)] });
    assert.equal(resumenDeDeudaPorCurso(filas), "Cursos con más deuda: Teens A2 (1 alumno con deuda, $30.000); Kids 1 (1 alumno con deuda, $25.000). 1 de 3 cursos (33%) tiene a todos sus alumnos al día.");
    assert.equal(resumenDeDeudaPorCurso(deudaPorCurso({ alumnos, cursos, cuotas: [] })), "Ningún curso tiene alumnos con deuda.");
  });

  test("la herramienta usa campos porcentaje… y cantidad…: el verificador los acepta y rechaza otros", async () => {
    const l = lecturasBase({ cursosDelCicloActivoConInactivos: async () => cursos, alumnos: async () => alumnos, cobros: async () => ({ cuotas: [cuota("a", 25000), cuota("b", 25000), cuota("d", 30000)], pagos: [] }) });
    const r = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "deuda_por_curso", "{}", l);
    assert.equal(r.resultado, "ok");
    const d = JSON.parse(r.contenido);
    assert.equal(d.cantidadCursosConAlumnos, 3);
    assert.equal(d.cursos[0].porcentajeAlDia, 33);
    assert.ok(verificarRespuesta("Kids 1 está al 33 % al día, con $50.000 vencidos.", [r.contenido]).ok);
    assert.equal(verificarRespuesta("Kids 1 está al 90 % al día.", [r.contenido]).ok, false);
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, { canal: "web", rol: "profesor", usuarioId: "u", profesorId: "p", alumnos: [] }, "deuda_por_curso", "{}", l)).resultado, "denegado");
  });
  test("dos cursos con el mismo nombre se distinguen con su horario (como en alumnos_por_curso)", async () => {
    const mismos: CursoParaAgente[] = [
      { id: "m1", nombre: "Kids 1", nivel: "Kids", estado: "activo", horarios: [{ diaSemana: "lunes", horaInicio: "10:00", horaFin: "11:00" }, { diaSemana: "miercoles", horaInicio: "10:00", horaFin: "11:00" }] },
      { id: "m2", nombre: "kids 1", nivel: "Kids", estado: "activo", horarios: [{ diaSemana: "martes", horaInicio: "17:30", horaFin: "18:30" }] },
      { id: "m3", nombre: "Teens A2", nivel: "Teens", estado: "activo", horarios: [{ diaSemana: "jueves", horaInicio: "15:00", horaFin: "16:00" }] },
      // El mismo nombre, pero inactivo: no cuenta como repetido.
      { id: "m4", nombre: "Teens A2", nivel: "Teens", estado: "inactivo", horarios: [{ diaSemana: "viernes", horaInicio: "09:00", horaFin: "10:00" }] },
    ];
    const ellos = [alumno("p", "m1"), alumno("q", "m2"), alumno("r", "m3")];
    const filas = deudaPorCurso({ alumnos: ellos, cursos: mismos, cuotas: [cuota("p", 20000)] });
    assert.deepEqual(filas.map((f) => f.curso), ["Kids 1 — Lunes y Miércoles 10:00", "kids 1 — Martes 17:30", "Teens A2"]);
    const l = lecturasBase({ cursosDelCicloActivoConInactivos: async () => mismos, alumnos: async () => ellos, cobros: async () => ({ cuotas: [cuota("p", 20000)], pagos: [] }) });
    const r = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "deuda_por_curso", "{}", l);
    // La hora del curso salió de la herramienta: el verificador ya no la descarta.
    assert.ok(verificarRespuesta("El que más debe es Kids 1 de las 10:00, con $20.000 vencidos.", [r.contenido]).ok);
  });
});

describe("4c. alumnos_en_alerta", () => {
  test("interpretarReglaDeAlerta", () => {
    assert.equal(interpretarReglaDeAlerta(""), null);
    assert.equal(interpretarReglaDeAlerta("deuda"), "deuda");
    assert.equal(interpretarReglaDeAlerta("faltas seguidas"), "faltas");
    assert.equal(interpretarReglaDeAlerta("en riesgo"), "riesgo");
    assert.equal(interpretarReglaDeAlerta("evaluaciones"), "evaluacion");
    assert.equal(interpretarReglaDeAlerta("otra"), "invalida");
  });

  const d = (n: number) => new Date(Date.UTC(2026, 10, n));
  test("orden: primero en riesgo; después deuda y faltas por nivel descendente", () => {
    const nombre = (id: string) => id;
    const filas = ordenarAlertas(
      [
        { alumnoId: "f2", regla: "faltas", cursoId: "k", nivel: 3, desde: d(5) },
        { alumnoId: "d4", regla: "deuda", cursoId: "k", nivel: 4, desde: d(6) },
        { alumnoId: "r", regla: "riesgo", cursoId: undefined, nivel: 1, desde: d(7) },
        { alumnoId: "d3", regla: "deuda", cursoId: "k", nivel: 3, desde: d(8) },
        { alumnoId: "f5", regla: "faltas", cursoId: "k", nivel: 5, desde: d(1) },
      ],
      nombre,
    );
    assert.deepEqual(filas.map((f) => f.alumnoId), ["r", "f5", "d4", "d3", "f2"]);
  });

  test("resumen con reglas apagadas y sin alertas", () => {
    assert.equal(resumenDeAlertas({ alumnos: 3, riesgo: 1, deuda: 2, faltas: 1, evaluaciones: 1, apagadas: [] }), "Hay 3 alumnos en alerta: 1 en riesgo, 2 con deuda y 1 con faltas seguidas. Hay 1 evaluación sin notas.");
    assert.equal(resumenDeAlertas({ alumnos: 0, riesgo: 0, deuda: 0, faltas: 0, evaluaciones: null, apagadas: ["Alumno con deuda"] }), "No hay alumnos en alerta ahora. La regla «Alumno con deuda» está apagada.");
  });

  const alumnos: AlumnoParaAgente[] = [alumno("ana", "k1", "Ana"), alumno("beto", "k1", "Beto"), alumno("carla", "t2", "Carla")];
  const cursos: CursoParaAgente[] = [
    { id: "k1", nombre: "Kids 1", nivel: "Kids", estado: "activo", horarios: [] },
    { id: "t2", nombre: "Teens A2", nivel: "Teens", estado: "activo", horarios: [] },
  ];
  const alertas: AlertasParaAgente = {
    reglas: [
      { regla: "deuda", nombre: "Alumno con deuda", activa: true },
      { regla: "faltas", nombre: "Inasistencias seguidas", activa: true },
      { regla: "evaluacion", nombre: "Evaluación sin notas", activa: true },
      { regla: "riesgo", nombre: "Alumno en riesgo", activa: true },
    ],
    alertas: [
      { regla: "deuda", alumnoId: "ana", nivel: 3, desde: d(2) },
      { regla: "faltas", alumnoId: "ana", cursoId: "k1", nivel: 4, desde: d(9) },
      { regla: "riesgo", alumnoId: "ana", nivel: 1, desde: d(9) },
      { regla: "deuda", alumnoId: "carla", nivel: 2, desde: d(3) },
      { regla: "evaluacion", cursoId: "t2", evaluacionId: "ev1", nivel: 1, desde: d(4) },
    ],
  };
  const l = lecturasBase({ alertasAbiertas: async () => alertas, alumnos: async () => alumnos, cursosDelCicloActivoConInactivos: async () => cursos, evaluacionesDelCurso: async () => [{ id: "ev1", nombre: "Unit 4 test", tipo: "examen", fecha: d(1), estado: "publicada" }] });
  const correr = async (args: string, lect = l) => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "alumnos_en_alerta", args, lect);
    assert.equal(r.resultado, "ok", r.contenido);
    return { datos: JSON.parse(r.contenido), r };
  };

  test("todas: claves cortas, curso de cada alumno, regla en palabras, desde cuándo, y evaluaciones sin alumnos", async () => {
    const { datos, r } = await correr('{"regla":""}');
    assert.equal(datos.cantidadAlumnosEnAlerta, 2);
    assert.equal(datos.cantidadEnRiesgo, 1);
    assert.equal(datos.cantidadConDeuda, 2);
    assert.equal(datos.cantidadConFaltasSeguidas, 1);
    assert.equal(datos.cantidadEvaluacionesSinNotas, 1);
    assert.equal(datos.reglasApagadas, undefined);
    assert.deepEqual(datos.alertas.map((a: { regla: string; alumno: string }) => [a.regla, a.alumno]), [["en riesgo", "a1"], ["faltas seguidas", "a1"], ["deuda", "a1"], ["deuda", "a2"]]);
    assert.deepEqual(datos.alertas[0], { alumno: "a1", nombre: "Ana Pérez", curso: "Kids 1", regla: "en riesgo", desde: "09/11" });
    assert.deepEqual(datos.alertas[1], { alumno: "a1", nombre: "Ana Pérez", curso: "Kids 1", regla: "faltas seguidas", cantidadFaltasSeguidas: 4, desde: "09/11" });
    assert.deepEqual(datos.alertas[2], { alumno: "a1", nombre: "Ana Pérez", curso: "Kids 1", regla: "deuda", cantidadCuotasVencidas: 3, desde: "02/11" });
    assert.deepEqual(datos.evaluacionesSinNotas, [{ evaluacion: "Unit 4 test", curso: "Teens A2", desde: "04/11" }]);
    assert.ok(r.resultado === "ok" && r.alumnos?.length === 2, "las claves quedan en la conversación");
    assert.doesNotMatch(r.contenido, /ev1|"ana"|"carla"/);
  });

  test("una regla, la regla apagada se dice, y una invalida no pasa", async () => {
    const { datos } = await correr('{"regla":"deuda"}');
    assert.equal(datos.alertas.length, 2);
    assert.equal(datos.evaluacionesSinNotas, undefined);
    const apagada = lecturasBase({ ...l, alertasAbiertas: async () => ({ reglas: alertas.reglas.map((r) => (r.regla === "evaluacion" ? { ...r, activa: false } : r)), alertas: [] }) });
    const ev = (await correr('{"regla":"evaluacion"}', apagada)).datos;
    assert.deepEqual(ev.reglasApagadas, ["Evaluación sin notas"]);
    assert.match(ev.resumen, /La regla «Evaluación sin notas» está apagada\./);
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "alumnos_en_alerta", '{"regla":"zzz"}', l)).resultado, "error");
  });

  test("hasta 15 filas, y sin la lectura responde que no está disponible", async () => {
    const muchos = Array.from({ length: 20 }, (_, i) => alumno(`x${i}`, "k1", `Alu${i}`));
    const lect = lecturasBase({ alumnos: async () => muchos, cursosDelCicloActivoConInactivos: async () => cursos, alertasAbiertas: async () => ({ reglas: alertas.reglas, alertas: muchos.map((a, i) => ({ regla: "deuda" as const, alumnoId: a.id, nivel: 2 + (i % 3), desde: d(1) })) }) });
    const { datos } = await correr('{"regla":"deuda"}', lect);
    assert.equal(datos.alertas.length, 15);
    assert.equal(datos.hayMas, true);
    assert.equal(datos.cantidadAlumnosEnAlerta, 20);
    const sin = { ...lecturasBase(), alertasAbiertas: undefined };
    assert.match(JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "alumnos_en_alerta", '{"regla":""}', sin)).contenido).decir, /Por ahora no puedo/);
  });
});

// ── apoyo ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
function alumno(id: string, cursoId: string, nombre = id.toUpperCase()): AlumnoParaAgente {
  return { id, nombre, apellido: "Pérez", estado: "activo", cursoId };
}

const SECRETARIA = { canal: "web" as const, rol: "secretario" as const, usuarioId: "us-9", alumnos: [] as AlumnoConClave[] };

function lecturasBase(extra: Partial<LecturasDelAgente> = {}): LecturasDelAgente {
  return {
    ahora: () => AHORA,
    instituto: async () => ({}),
    calendario: async () => null,
    asistencias: async () => [],
    evaluacionesPublicadas: async () => [],
    evaluacionesDelCurso: async () => [],
    notasDeEvaluacion: async () => [],
    notas: async () => [],
    observaciones: async () => [],
    cursosDelProfesor: async () => [],
    cursosDelCicloActivo: async () => [],
    alumnosDelCurso: async () => [],
    asistenciaPendiente: async () => [],
    cobros: async () => ({ cuotas: [], pagos: [] }),
    alumnosDelResponsable: async () => [],
    alumnos: async () => [],
    alumno: async () => null,
    curso: async () => null,
    cursos: async () => [],
    cuotas: async () => [],
    ...extra,
  };
}

function repoVacio(): AgenteRepository & { usos: UsoHerramientaAgente[] } {
  const conversaciones = new Map<string, ConversacionAgente>();
  const mensajes: MensajeAgente[] = [];
  const usos: UsoHerramientaAgente[] = [];
  return {
    usos,
    findById: async (id) => conversaciones.get(id) ?? null,
    findAll: async () => [...conversaciones.values()],
    create: async (c) => (conversaciones.set(c.id, c), c),
    update: async (id, c) => (conversaciones.set(id, c), c),
    delete: async (id) => void conversaciones.delete(id),
    guardarClaves: async () => {},
    agregarMensaje: async (m) => (mensajes.push(m), m),
    ultimosMensajes: async (id, n) => mensajes.filter((m) => m.conversacionId === id).slice(-n),
    ultimaDe: async () => null,
    registrarUso: async (u) => void (u.herramienta === "uso_de_tokens" ? null : usos.push(u)),
    borrarConversacionesAntiguas: async () => 0,
    borrarUsosAntiguos: async () => 0,
  } as unknown as AgenteRepository & { usos: UsoHerramientaAgente[] };
}
