import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AuthorizationError } from "../src/core/errors";
import { asignarClaves, type ContextoDelAgente } from "../src/modules/agente/agente.contexto";
import { definicionParaElModelo, ejecutarHerramienta, herramientasDisponibles, type AlumnoParaAgente, type LecturasDelAgente } from "../src/modules/agente/agente.herramientas";
import { formatearFecha, formatearMonto, HERRAMIENTAS, resumenDeCuotas } from "../src/modules/agente/agente.herramientas.catalogo";
import { interpretarFecha } from "../src/modules/agente/agente.herramientas.equipo";
import { prometeUnaPropuesta, verificarRespuesta } from "../src/modules/agente/agente.verificador";

// Datos inventados: dos familias y un curso.
const ALUMNOS: AlumnoParaAgente[] = [
  { id: "al-sofia", nombre: "Sofía Belén", apellido: "Pérez", estado: "activo", padreId: "pa-1", cursoId: "cu-kids" },
  { id: "al-mateo", nombre: "Mateo", apellido: "Pérez", estado: "activo", padreId: "pa-1", cursoId: "cu-kids" },
  { id: "al-ajeno", nombre: "Lucía", apellido: "Gómez", estado: "activo", padreId: "pa-2", cursoId: "cu-kids" },
  { id: "al-viejo", nombre: "Sofía", apellido: "Pereyra", estado: "egresado", padreId: "pa-3" },
];

function lecturas(extra: Partial<LecturasDelAgente> = {}): LecturasDelAgente & { pedidosDeCuotas: unknown[] } {
  const pedidosDeCuotas: unknown[] = [];
  return {
    pedidosDeCuotas,
    ahora: () => new Date("2026-12-11T15:00:00Z"),
    instituto: async () => ({ direccion: "Calle 123", telefono: "351 555-1234", email: "info@babylon.test" }),
    calendario: async () => ({
      anio: 2026,
      inicio: new Date(Date.UTC(2026, 2, 1)),
      fin: new Date(Date.UTC(2026, 10, 30)),
      pausas: [
        { desde: new Date(Date.UTC(2026, 6, 20)), hasta: new Date(Date.UTC(2026, 6, 31)), nombre: "Receso de invierno", tipo: "receso" },
        { desde: new Date(Date.UTC(2026, 11, 25)), hasta: new Date(Date.UTC(2026, 11, 25)), nombre: "Navidad", tipo: "feriado" },
      ],
    }),
    asistencias: async () => [
      { fecha: new Date(Date.UTC(2026, 10, 3)), estado: "presente", justificada: false },
      { fecha: new Date(Date.UTC(2026, 10, 5)), estado: "ausente", justificada: true, motivo: "Gripe de Sofía" },
      { fecha: new Date(Date.UTC(2026, 10, 10)), estado: "ausente", justificada: false },
      { fecha: new Date(Date.UTC(2026, 10, 12)), estado: "tarde", justificada: false },
    ],
    evaluacionesPublicadas: async () => [
      { nombre: "Unit 4 test", tipo: "examen", fecha: new Date(Date.UTC(2026, 11, 15)) },
      { nombre: "Oral de noviembre", tipo: "oral", fecha: new Date(Date.UTC(2026, 10, 20)) },
    ],
    evaluacionesDelCurso: async (cursoId, profesorId) => {
      if (profesorId && profesorId !== "pr-1") throw new AuthorizationError("ajeno");
      return cursoId === "cu-kids"
        ? [
            { id: "ev-1", nombre: "Unit 3 test", tipo: "examen", fecha: new Date(Date.UTC(2026, 10, 10)), estado: "publicada" },
            { id: "ev-2", nombre: "Mock exam", tipo: "examen", fecha: new Date(Date.UTC(2026, 11, 2)), estado: "borrador" },
          ]
        : [];
    },
    notasDeEvaluacion: async (id) =>
      id === "ev-1"
        ? [{ alumnoId: "al-sofia", nota: "8" }, { alumnoId: "al-mateo", nota: "7.5" }, { alumnoId: "al-viejo", nota: "10" }]
        : id === "ev-2"
          ? [{ alumnoId: "al-sofia", nota: "9" }]
          : [],
    notas: async () => [
      { evaluacion: "Unit 3 test", tipo: "examen", fecha: new Date(Date.UTC(2026, 10, 10)), nota: "8" },
      { evaluacion: "Unit 2 test", tipo: "examen", fecha: new Date(Date.UTC(2026, 9, 10)), nota: "7" },
    ],
    observaciones: async () => [{ id: "ob-1", fecha: new Date(Date.UTC(2026, 10, 9)), categoria: "felicitacion", autor: "Lucía Peralta", autorRol: "secretario", texto: "Muy buen trabajo en clase." }],
    cursosDelProfesor: async (profesorId) => (profesorId === "pr-1" ? [{ id: "cu-kids", nombre: "Kids 2", nivel: "Kids", aula: "Aula 2", horarios: [{ diaSemana: "miercoles", horaInicio: "17:00", horaFin: "18:30" }] }] : []),
    cursosDelCicloActivo: async () => [
      { id: "cu-kids", nombre: "Kids 2", nivel: "Kids", horarios: [] },
      { id: "cu-teens", nombre: "Teens A1", nivel: "Teens", horarios: [] },
    ],
    alumnosDelCurso: async (cursoId) => ALUMNOS.filter((a) => a.cursoId === cursoId),
    asistenciaPendiente: async () => ["Falta tomar asistencia de Kids 2 del 09/12."],
    cobros: async () => ({
      cuotas: [
        { alumnoId: "al-sofia", mes: 12, anio: 2026, estado: "pagada", montoFinal: 25000 },
        { alumnoId: "al-mateo", mes: 12, anio: 2026, estado: "pagada", montoFinal: 22500 },
        { alumnoId: "al-otro", mes: 12, anio: 2026, estado: "pendiente", montoFinal: 25000 },
        { alumnoId: "al-sofia", mes: 11, anio: 2026, estado: "vencida", montoFinal: 25000 },
        { alumnoId: "al-sofia", mes: 10, anio: 2026, estado: "vencida", montoFinal: 25000 },
      ],
      pagos: [
        { fechaPago: new Date(Date.UTC(2026, 11, 2)), monto: 25000 },
        { fechaPago: new Date(Date.UTC(2026, 11, 5)), monto: 22500 },
        { fechaPago: new Date(Date.UTC(2026, 10, 28)), monto: 25000 },
      ],
    }),
    alumnosDelResponsable: async (padreId) => ALUMNOS.filter((a) => a.padreId === padreId),
    alumnos: async () => ALUMNOS,
    alumno: async (id) => ALUMNOS.find((a) => a.id === id) ?? null,
    curso: async (id) => (id === "cu-kids" ? { id, nombre: "Kids 2", nivel: "Kids", aula: "Aula 2", horarios: [{ diaSemana: "miercoles", horaInicio: "17:00", horaFin: "18:30" }] } : null),
    cursos: async () => [{ id: "cu-kids", nombre: "Kids 2", nivel: "Kids", horarios: [] }],
    cuotas: async (alumnoId, solicitante) => {
      pedidosDeCuotas.push({ alumnoId, solicitante });
      return Array.from({ length: 8 }, (_, i) => ({
        mes: i + 3,
        anio: 2026,
        estado: i === 7 ? ("vencida" as const) : ("pagada" as const),
        montoFinal: 22500,
        vencimiento: new Date(Date.UTC(2026, i + 2, 10)),
        ...(i === 7 ? {} : { fechaPago: new Date(Date.UTC(2026, i + 2, 5)) }),
      }));
    },
    ...extra,
  };
}

const PADRE: ContextoDelAgente = {
  canal: "web",
  rol: "padre",
  usuarioId: "us-1",
  padreId: "pa-1",
  alumnos: asignarClaves([], [ALUMNOS[0]!, ALUMNOS[1]!]),
};
const SECRETARIA: ContextoDelAgente = { canal: "web", rol: "secretario", usuarioId: "us-9", alumnos: [] };
const PROFESOR: ContextoDelAgente = { canal: "web", rol: "profesor", usuarioId: "us-5", profesorId: "pr-1", alumnos: [] };
const nombres = (ctx: ContextoDelAgente) => herramientasDisponibles(HERRAMIENTAS, ctx).map((h) => h.nombre);

const NOTA_SIN_DATO = "Los datos en sinDato todavía no están cargados: decilo así, no es un dato que se niegue.";
describe("claves cortas", () => {
  test("numeración seguida, nombre de pila y sin repetir un alumno ya conocido", () => {
    const a = asignarClaves([], [{ id: "x", nombre: "Sofía Belén" }, { id: "y", nombre: "Mateo" }]);
    assert.deepEqual(a, [
      { clave: "a1", id: "x", nombreDePila: "Sofía" },
      { clave: "a2", id: "y", nombreDePila: "Mateo" },
    ]);
    assert.deepEqual(asignarClaves(a, [{ id: "y", nombre: "Mateo" }, { id: "z", nombre: "Lucía" }]).map((c) => c.clave), ["a1", "a2", "a3"]);
  });
});

describe("qué herramientas se ofrecen", () => {
  test("cada rol ve solo las suyas; el instituto necesita un alumno encontrado para las de un alumno", () => {
    assert.deepEqual(nombres(PADRE), [
      "mis_alumnos",
      "cuotas_del_alumno",
      "horario_del_alumno",
      "asistencias_del_alumno",
      "evaluaciones_del_alumno",
      "notas_del_alumno",
      "observaciones_del_alumno",
      "info_instituto",
      "calendario",
      "navegar_a",
      "mostrar_tutorial",
      "proponer_mensaje_al_instituto",
    ]);
    assert.deepEqual(nombres(SECRETARIA), ["buscar_alumno", "consultar_alumno", "info_instituto", "calendario", "cursos", "alumnos_por_curso", "alumnos_del_curso", "notas_del_curso", "asistencia_del_curso", "resumen_cobros_mes", "alumnos_con_mas_deuda", "alumnos_con_mas_faltas", "alumnos_en_alerta", "deuda_por_curso", "navegar_a", "mostrar_tutorial", "proponer_cobro", "proponer_mensaje_familia", "proponer_observacion_instituto", "proponer_inscripcion"]);
    assert.deepEqual(nombres({ ...SECRETARIA, alumnos: [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }] }), [
      "buscar_alumno",
      "consultar_alumno",
      "info_instituto",
      "calendario",
      "cursos",
      "alumnos_por_curso",
      "alumnos_del_curso",
      "notas_del_curso",
      "asistencia_del_curso",
      "resumen_cobros_mes",
      "alumnos_con_mas_deuda",
      "alumnos_con_mas_faltas",
      "alumnos_en_alerta",
      "deuda_por_curso",
      "navegar_a",
      "abrir_legajo",
      "mostrar_tutorial",
      "proponer_cobro",
      "proponer_mensaje_familia",
      "proponer_observacion_instituto",
      "proponer_inscripcion",
    ]);
    assert.deepEqual(nombres(PROFESOR), ["buscar_alumno", "consultar_alumno", "info_instituto", "calendario", "mis_cursos", "alumnos_del_curso", "notas_del_curso", "asistencia_del_curso", "asistencia_pendiente", "navegar_a", "mostrar_tutorial", "proponer_asistencia", "proponer_justificacion", "proponer_evaluacion", "proponer_notas", "proponer_publicacion", "proponer_observacion", "proponer_sin_clases"]);
    // Las acciones del profesor no se ofrecen a otros roles ni por WhatsApp.
    for (const ctx of [PADRE, { ...PROFESOR, canal: "whatsapp" as const }, { ...SECRETARIA, canal: "whatsapp" as const }]) assert.ok(!nombres(ctx).some((n) => n.startsWith("proponer_") && n !== "proponer_mensaje_al_instituto"));
    // Las del instituto, solo para administración y secretaría (y no las del profesor).
    assert.ok(!nombres(SECRETARIA).some((n) => ["proponer_asistencia", "proponer_notas"].includes(n)));
    assert.ok(!nombres(PROFESOR).some((n) => ["proponer_cobro", "proponer_inscripcion"].includes(n)));
  });

  test("por WhatsApp: sin nombres de alumnos de otros ni textos libres (observaciones y notas son solo de la web)", () => {
    const wsPadre = nombres({ ...PADRE, canal: "whatsapp" });
    assert.deepEqual(wsPadre, ["mis_alumnos", "cuotas_del_alumno", "horario_del_alumno", "asistencias_del_alumno", "evaluaciones_del_alumno", "info_instituto", "calendario"]);
    assert.deepEqual(nombres({ ...SECRETARIA, canal: "whatsapp" }), ["info_instituto", "calendario", "resumen_cobros_mes"]);
    assert.deepEqual(nombres({ ...PROFESOR, canal: "whatsapp" }), ["info_instituto", "calendario", "mis_cursos", "asistencia_pendiente"]);
  });

  test("buscar_alumno es solo de la web: por WhatsApp no se ofrece y, si el modelo la pide igual, se deniega", async () => {
    const porWhatsapp: ContextoDelAgente = { ...SECRETARIA, canal: "whatsapp" };
    assert.ok(!nombres(porWhatsapp).includes("buscar_alumno"));
    assert.ok(!nombres({ ...PADRE, canal: "whatsapp" }).includes("buscar_alumno"));
    const r = await ejecutarHerramienta(HERRAMIENTAS, porWhatsapp, "buscar_alumno", '{"texto":"Pérez"}', lecturas());
    assert.equal(r.resultado, "denegado");
    assert.doesNotMatch(r.contenido, /Sofía|Pérez/);
  });

  test("el argumento alumno es un enum de las claves del contexto, sin ids reales", () => {
    const h = herramientasDisponibles(HERRAMIENTAS, PADRE).find((x) => x.nombre === "cuotas_del_alumno")!;
    const d = definicionParaElModelo(h, PADRE);
    assert.deepEqual(d.parametros, {
      type: "object",
      properties: { alumno: { type: "string", enum: ["a1", "a2", "todos"] } },
      required: ["alumno"],
      additionalProperties: false,
    });
    assert.doesNotMatch(JSON.stringify(d), /al-sofia|al-mateo|pa-1/);
  });
});

describe("ejecutarHerramienta", () => {
  test("cuotas: las últimas 6, formateadas, pedidas con el solicitante del contexto", async () => {
    const l = lecturas();
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"a1"}', l);
    assert.equal(r.resultado, "ok");
    const datos = JSON.parse(r.contenido);
    assert.equal(datos.cuotas.length, 6);
    assert.deepEqual(datos.cuotas[0], { mes: "octubre 2026", estado: "vencida", monto: "$22.500", vence: "10/10" });
    assert.deepEqual(datos.cuotas[1], { mes: "septiembre 2026", estado: "pagada", monto: "$22.500", vence: "10/09", pagada: "05/09" });
    assert.deepEqual(l.pedidosDeCuotas, [{ alumnoId: "al-sofia", solicitante: { rol: "padre", padreId: "pa-1" } }]);
    assert.deepEqual(r.argumentos, { alumno: "a1" });
  });

  test("horario: días con tilde, horas y aula; nada de ids", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "horario_del_alumno", '{"alumno":"a2"}', lecturas());
    assert.deepEqual(JSON.parse(r.contenido), { alumno: "a2", nombre: "Mateo", curso: "Kids 2", nivel: "Kids", aula: "Aula 2", cantidadClasesPorSemana: 1, clases: ["miércoles 17:00 a 18:30"] });
  });

  test("mis_alumnos: clave, nombre de pila y curso", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "mis_alumnos", "{}", lecturas());
    assert.deepEqual(JSON.parse(r.contenido), [
      { alumno: "a1", nombre: "Sofía", curso: "Kids 2" },
      { alumno: "a2", nombre: "Mateo", curso: "Kids 2" },
    ]);
  });

  test("una clave que no está en el contexto se deniega (nunca se llega a un alumno ajeno)", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"a3"}', lecturas());
    assert.equal(r.resultado, "denegado");
    const conId = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"al-ajeno"}', lecturas());
    assert.equal(conId.resultado, "denegado");
  });

  test("una herramienta que no es del rol se deniega aunque el modelo la pida", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "buscar_alumno", '{"texto":"Gómez"}', lecturas());
    assert.equal(r.resultado, "denegado");
    assert.doesNotMatch(r.contenido, /Lucía|Gómez/);
  });

  test("si el contexto de un responsable trajera un alumno ajeno, la herramienta igual lo niega", async () => {
    const roto: ContextoDelAgente = { ...PADRE, alumnos: [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }] };
    const r = await ejecutarHerramienta(HERRAMIENTAS, roto, "horario_del_alumno", '{"alumno":"a1"}', lecturas());
    assert.equal(r.resultado, "denegado");
    assert.doesNotMatch(r.contenido, /Kids|Aula/);
  });

  test("el service que niega el acceso queda como denegado", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"a1"}', lecturas({ cuotas: async () => { throw new AuthorizationError("no"); } }));
    assert.equal(r.resultado, "denegado");
  });

  test("argumentos rotos o un error de lectura: resultado de error, sin el mensaje interno", async () => {
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", "{alumno", lecturas())).resultado, "error");
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"a1"}', lecturas({ cuotas: async () => { throw new Error("falló la consulta de al-sofia"); } }));
    assert.equal(r.resultado, "error");
    assert.doesNotMatch(r.contenido, /al-sofia/);
  });

  test("buscar_alumno: sin alumno pero con un texto parecido a un curso visible, pregunta por el curso en vez de «no encontré un alumno»", async () => {
    // «Tins» (mal oído, por «Teens») + «A1»: lo ven el personal y, entre los suyos, el profesor.
    const L = lecturas({
      cursosDelProfesor: async () => [{ id: "cu-teens", nombre: "Teens A1", nivel: "Teens", horarios: [] }, { id: "cu-kids", nombre: "Kids 2", nivel: "Kids", horarios: [] }],
    });
    for (const texto of ["Mock exam de Tins A1", "Teens A1", "teens"]) {
      const d = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "buscar_alumno", JSON.stringify({ texto }), L)).contenido);
      assert.deepEqual(d.encontrados, [], texto);
      assert.equal(d.decir, "¿Te referís al curso Teens A1? ¿Qué querés saber?", texto);
    }
    // Un profesor solo recibe los cursos que dicta: el que no es suyo no se nombra.
    const ajeno = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", '{"texto":"Teens A1"}', lecturas())).contenido);
    assert.equal(ajeno.decir, "No encontré un alumno con ese nombre.");
    const propio = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", '{"texto":"kids"}', L)).contenido);
    assert.equal(propio.decir, "¿Te referís al curso Kids 2? ¿Qué querés saber?");
    // Sin nada parecido, o con un nombre de persona, sigue el mensaje de siempre.
    for (const texto of ["xavier", "Zacarias"]) {
      const d = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "buscar_alumno", JSON.stringify({ texto }), L)).contenido);
      assert.equal(d.decir, "No encontré un alumno con ese nombre.", texto);
    }
  });

  test("buscar_alumno: lo mínimo (nombre de pila, inicial del apellido, curso), activos primero, claves nuevas", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "buscar_alumno", '{"texto":"sofia pe"}', lecturas());
    assert.equal(r.resultado, "ok");
    assert.deepEqual(JSON.parse(r.contenido), {
      encontrados: [
        { alumno: "a1", nombre: "Sofía P.", curso: "Kids 2" },
        { alumno: "a2", nombre: "Sofía P.", curso: null, estado: "egresado" },
      ],
    });
    assert.ok(r.resultado === "ok" && r.alumnos);
    assert.deepEqual(r.alumnos!.map((a) => a.id), ["al-sofia", "al-viejo"]);
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "buscar_alumno", '{"texto":"x"}', lecturas())).resultado, "error");
  });

  test("buscar_alumno: un nombre mal oído («tomar», «tomadas») se propone con «¿Te referís a …?» en vez de decir que no existe", async () => {
    const alumnos: AlumnoParaAgente[] = [
      ...ALUMNOS,
      { id: "al-tomas", nombre: "Tomás", apellido: "Kent", estado: "activo", padreId: "pa-4", cursoId: "cu-kids" },
      { id: "al-tomas-ajeno", nombre: "Tomás", apellido: "Ruiz", estado: "activo", padreId: "pa-5", cursoId: "cu-teens" },
      { id: "al-marcos", nombre: "Marcos", apellido: "Ruiz", estado: "activo", padreId: "pa-5", cursoId: "cu-teens" },
    ];
    const L = lecturas({ alumnos: async () => alumnos });
    // Un nombre exacto no se confirma: se encuentra como siempre (y solo el del propio curso).
    const exacto = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", '{"texto":"tomas"}', L)).contenido);
    assert.deepEqual(exacto.encontrados.map((e: { nombre: string }) => e.nombre), ["Tomás K."]);
    assert.equal(exacto.decir, undefined);
    assert.equal(exacto.aproximado, undefined);
    for (const texto of ["tomar", "tomadas", "Tomaz"]) {
      const r = await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", JSON.stringify({ texto }), L);
      const d = JSON.parse(r.contenido);
      // Un profesor solo llega a los alumnos de sus cursos: el Tomás de otro curso no aparece ni se nombra.
      assert.deepEqual(d.encontrados.map((e: { nombre: string }) => e.nombre), ["Tomás K."], texto);
      assert.equal(d.decir, "¿Te referís a Tomás K.?", texto);
      assert.equal(d.aproximado, true, texto);
    }
    // La administración ve a los dos y pregunta por ambos.
    const admin = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "buscar_alumno", '{"texto":"tomar"}', L)).contenido);
    assert.equal(admin.decir, "¿Te referís a Tomás K. o Tomás R.?");
    // La clave queda asignada para seguir la conversación después del «sí».
    const r = await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", '{"texto":"tomar"}', L);
    assert.ok(r.resultado === "ok" && r.alumnos?.[0]?.id === "al-tomas");
    // Un nombre parecido de un alumno ajeno no se revela (ni como sugerencia) y un nombre muy distinto no sugiere nada.
    for (const texto of ["marcus", "Zacarias", "xavier"]) {
      const d = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", JSON.stringify({ texto }), L)).contenido);
      assert.deepEqual(d.encontrados, [], texto);
      assert.ok(!JSON.stringify(d).includes("Marcos") && !JSON.stringify(d).includes("Ruiz"), texto);
    }
    // Las palabras de 3 letras o menos solo coinciden exactas: «ana» no sugiere a nadie.
    const corto = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "buscar_alumno", '{"texto":"ani"}', L)).contenido);
    assert.deepEqual(corto.encontrados, []);
    // Un nombre y un apellido: los dos tienen que parecerse.
    const dos = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "buscar_alumno", '{"texto":"tomar kemt"}', L)).contenido);
    assert.equal(dos.decir, "¿Te referís a Tomás K.?");
  });

  test("consultar_alumno: varios temas en un solo pedido, con los permisos de cada herramienta", async () => {
    const conAlumno = { ...SECRETARIA, alumnos: [{ clave: "a1", id: "al-sofia", nombreDePila: "Sofía" }] };
    const r = await ejecutarHerramienta(HERRAMIENTAS, conAlumno, "consultar_alumno", '{"alumno":"a1","temas":"cuotas, notas ,observaciones"}', lecturas());
    assert.equal(r.resultado, "ok");
    const d = JSON.parse(r.contenido);
    assert.equal(d.nombre, "Sofía");
    assert.deepEqual(Object.keys(d).sort(), ["alumno", "cuotas", "nombre", "notas", "observaciones"]);
    assert.ok("cantidadVencidas" in d.cuotas);
    assert.equal(r.argumentos.temas, "cuotas, notas ,observaciones");
    // Un tema que no existe se rechaza sin consultar nada; un alumno ajeno al contexto, también.
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, conAlumno, "consultar_alumno", '{"alumno":"a1","temas":"cuotas,dni"}', lecturas())).resultado, "error");
    // Una clave que no existe se trata como un nombre: no hay nadie con ese nombre y no se consulta nada.
    const noExiste = await ejecutarHerramienta(HERRAMIENTAS, conAlumno, "consultar_alumno", '{"alumno":"a9","temas":"cuotas"}', lecturas());
    assert.equal(JSON.parse(noExiste.contenido).decir, "No encontré un alumno con ese nombre.");
    assert.doesNotMatch(noExiste.contenido, /cuotas/);
    // Los padres no la tienen: consultan con las herramientas de siempre.
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, { ...PADRE, alumnos: conAlumno.alumnos }, "consultar_alumno", '{"alumno":"a1","temas":"cuotas"}', lecturas())).resultado, "denegado");
    // Un profesor solo ve en «observaciones» las que escribió él (la regla es de la herramienta de siempre).
    const l = lecturas({ cursosDelProfesor: async () => [{ id: "cu-kids", nombre: "Kids 2", nivel: "Kids", aula: "A", horarios: [] }], observaciones: async () => [
      { id: "o1", fecha: new Date(Date.UTC(2026, 10, 9)), categoria: "felicitacion", texto: "mía", autor: "Prof", autorRol: "profesor", emisorId: "us-5" },
      { id: "o2", fecha: new Date(Date.UTC(2026, 10, 8)), categoria: "academico", texto: "de otra persona", autor: "Secre", autorRol: "secretario", emisorId: "us-9" },
    ] as never });
    const p = await ejecutarHerramienta(HERRAMIENTAS, { ...PROFESOR, alumnos: conAlumno.alumnos }, "consultar_alumno", '{"alumno":"a1","temas":"observaciones"}', l);
    assert.equal(JSON.parse(p.contenido).observaciones.cantidadObservaciones, 1);
    assert.doesNotMatch(p.contenido, /de otra persona/);
    // Al profesor no se le ofrecen las cuotas y, si igual las pide, no recibe nada que parezca un dato («error», «no hay»): solo que no tiene acceso.
    const def = definicionParaElModelo(HERRAMIENTAS.find((h) => h.nombre === "consultar_alumno")!, PROFESOR);
    assert.doesNotMatch(JSON.stringify(def), /cuotas/);
    assert.match(JSON.stringify(definicionParaElModelo(HERRAMIENTAS.find((h) => h.nombre === "consultar_alumno")!, SECRETARIA)), /cuotas/);
    const conCuotas = await ejecutarHerramienta(HERRAMIENTAS, { ...PROFESOR, alumnos: conAlumno.alumnos }, "consultar_alumno", '{"alumno":"a1","temas":"cuotas,notas"}', l);
    const dc = JSON.parse(conCuotas.contenido);
    assert.deepEqual(Object.keys(dc.cuotas).sort(), ["nota", "sinAcceso"]);
    assert.ok("notas" in dc);
  });

  test("consultar_alumno acepta el nombre: uno exacto se consulta en la misma llamada y asigna la clave; ambiguo, aproximado o ajeno devuelven la búsqueda", async () => {
    const ajeno = { ...ALUMNOS[2]!, id: "al-otro-curso", nombre: "Bruno", apellido: "Funes", cursoId: "cu-teens" };
    const l = lecturas({ alumnos: async () => [...ALUMNOS, ajeno] });
    // Sin claves en el contexto la herramienta se ofrece igual, y el parámetro acepta clave o nombre.
    const def = definicionParaElModelo(HERRAMIENTAS.find((h) => h.nombre === "consultar_alumno")!, SECRETARIA);
    assert.deepEqual((def.parametros as { properties: { alumno: unknown } }).properties.alumno, { type: "string", description: "Clave (a1) o nombre del alumno" });
    // Exacto: una sola llamada, con la clave asignada para la conversación.
    const exacto = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "consultar_alumno", '{"alumno":"Lucía Gómez","temas":"cuotas"}', l);
    assert.equal(exacto.resultado, "ok");
    const d = JSON.parse(exacto.contenido);
    assert.equal(d.nombre, "Lucía");
    assert.ok("cuotas" in d);
    assert.deepEqual(exacto.resultado === "ok" && exacto.alumnos, [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }]);
    // La clave ya asignada sigue valiendo.
    const conClave = await ejecutarHerramienta(HERRAMIENTAS, { ...SECRETARIA, alumnos: [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }] }, "consultar_alumno", '{"alumno":"a1","temas":"cuotas"}', l);
    assert.equal(JSON.parse(conClave.contenido).nombre, "Lucía");
    // Ambiguo: candidatos con claves, sin consultar nada.
    const ambiguo = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "consultar_alumno", '{"alumno":"Pérez","temas":"cuotas"}', l);
    const a = JSON.parse(ambiguo.contenido);
    assert.equal(a.encontrados.length, 2);
    assert.ok(!("cuotas" in a));
    assert.equal(ambiguo.resultado === "ok" && ambiguo.alumnos?.length, 2);
    // Aproximado: pregunta «¿Te referís a …?».
    const aprox = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "consultar_alumno", '{"alumno":"Luca Gomes","temas":"cuotas"}', l);
    assert.match(JSON.parse(aprox.contenido).decir, /^¿Te referís a Lucía G\.\?$/);
    assert.ok(!("cuotas" in JSON.parse(aprox.contenido)));
    // Un profesor solo llega a sus cursos: uno ajeno es «no es de tus cursos» y no se filtra ningún dato.
    const deOtro = await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "consultar_alumno", '{"alumno":"Bruno Funes","temas":"notas"}', l);
    assert.equal(JSON.parse(deOtro.contenido).decir, "Ese alumno no es de tus cursos.");
    assert.doesNotMatch(deOtro.contenido, /Bruno|Funes|cu-teens|notas/);
    const suyo = await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "consultar_alumno", '{"alumno":"Mateo Pérez","temas":"horario"}', l);
    assert.equal(JSON.parse(suyo.contenido).nombre, "Mateo");
    // Nunca datos personales ni ids.
    for (const r of [exacto, ambiguo, aprox, suyo]) assert.doesNotMatch(r.contenido, /al-|\bdni\b|telefono|email|domicilio|direccion/i);
    // El responsable no usa nombres: sigue con sus claves.
    const padre = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"Mateo"}', l);
    assert.equal(padre.resultado, "denegado");
  });

  test("buscar_alumno del profesor: solo sus cursos; uno de otro curso o inexistente dicen cosas distintas y no muestran datos", async () => {
    const ajeno = { ...ALUMNOS[2]!, id: "al-otro-curso", nombre: "Bruno", apellido: "Funes", cursoId: "cu-teens" };
    const l = lecturas({ alumnos: async () => [...ALUMNOS, ajeno] });
    const suyo = await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", '{"texto":"sofia"}', l);
    assert.equal(suyo.resultado, "ok");
    assert.deepEqual(JSON.parse(suyo.contenido).encontrados.map((e: { nombre: string }) => e.nombre), ["Sofía P."]);
    const deOtro = await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", '{"texto":"bruno funes"}', l);
    assert.deepEqual(JSON.parse(deOtro.contenido), { encontrados: [], decir: "Ese alumno no es de tus cursos." });
    assert.doesNotMatch(deOtro.contenido, /Funes|Bruno|cu-teens/);
    const noExiste = await ejecutarHerramienta(HERRAMIENTAS, PROFESOR, "buscar_alumno", '{"texto":"zzzz"}', l);
    assert.deepEqual(JSON.parse(noExiste.contenido), { encontrados: [], decir: "No encontré un alumno con ese nombre." });
    // Secretaría sí ve a cualquiera.
    const secre = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "buscar_alumno", '{"texto":"bruno"}', l);
    assert.deepEqual(JSON.parse(secre.contenido).encontrados.map((e: { nombre: string }) => e.nombre), ["Bruno F."]);
  });

  test("lo que no sale trae su frase: sin permiso, no encontrado o falla; nunca datos", async () => {
    const profe = { ...PROFESOR, alumnos: asignarClaves([], [ALUMNOS[2]!]) };
    const sinPermiso = await ejecutarHerramienta(HERRAMIENTAS, profe, "consultar_alumno", '{"alumno":"a1","temas":"notas"}', lecturas({ cursosDelProfesor: async () => [] }));
    assert.equal(sinPermiso.resultado, "denegado");
    assert.equal(JSON.parse(sinPermiso.contenido).decir, "Ese alumno no es de tus cursos.");
    const desconocido = await ejecutarHerramienta(HERRAMIENTAS, profe, "consultar_alumno", '{"alumno":"a9","temas":"notas"}', lecturas({ cursosDelProfesor: async () => [{ id: "cu-kids", nombre: "Kids 2", nivel: "Kids", aula: "Aula 2", horarios: [] }] }));
    assert.equal(JSON.parse(desconocido.contenido).decir, "No encontré un alumno con ese nombre.");
    const falla = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"a1"}', lecturas({ cuotas: async () => { throw new Error("la base se cayó: id al-sofia"); } }));
    assert.equal(falla.resultado, "error");
    assert.equal(JSON.parse(falla.contenido).decir, "No pude responder ahora, probá de nuevo.");
    assert.doesNotMatch(falla.contenido, /al-sofia|base/);
  });

  test("la auditoría guarda solo los argumentos conocidos", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"a1","padreId":"pa-2"}', lecturas());
    assert.deepEqual(r.argumentos, { alumno: "a1" });
  });
});

describe("herramientas de la Fase 2b", () => {
  const dato = async (ctx: ContextoDelAgente, nombre: string, args = "{}", extra: Partial<LecturasDelAgente> = {}) => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, ctx, nombre, args, lecturas(extra));
    assert.equal(r.resultado, "ok", r.contenido);
    return { datos: JSON.parse(r.contenido), r };
  };

  test("cuotas: cantidades y total ya calculados sobre todas las cuotas", async () => {
    const { datos } = await dato(PADRE, "cuotas_del_alumno", '{"alumno":"a1"}');
    assert.equal(datos.cantidadVencidas, 1);
    assert.equal(datos.cantidadPagadas, 7);
    assert.equal(datos.cantidadPendientes, 0);
    assert.equal(datos.totalVencido, "$22.500");
  });

  test("info_instituto: lo cargado, lo que falta, y el teléfono y el email como datos públicos", async () => {
    const { datos, r } = await dato(PADRE, "info_instituto");
    assert.deepEqual(datos, { direccion: "Calle 123", telefono: "351 555-1234", email: "info@babylon.test", sinDato: ["horarioDeAtencion"], nota: NOTA_SIN_DATO });
    assert.ok(r.resultado === "ok");
    assert.deepEqual(r.resultado === "ok" && r.publicos, ["351 555-1234", "info@babylon.test"]);
    const vacio = await dato(PADRE, "info_instituto", "{}", { instituto: async () => ({}) });
    assert.deepEqual(vacio.datos, { sinDato: ["direccion", "telefono", "horarioDeAtencion", "email"], nota: NOTA_SIN_DATO });
    assert.deepEqual(vacio.r.resultado === "ok" && vacio.r.publicos, []);
  });

  test("calendario: primer y último día y solo las pausas que faltan", async () => {
    const { datos } = await dato(PADRE, "calendario");
    assert.equal(datos.primerDiaDeClases, "01/03");
    assert.equal(datos.ultimoDiaDeClases, "30/11");
    // Hoy es 11/12: el receso de julio ya pasó, queda Navidad.
    assert.equal(datos.cantidadPausasPorVenir, 1);
    assert.deepEqual(datos.pausasPorVenir, [{ nombre: "Navidad", tipo: "feriado", desde: "25/12" }]);
    assert.deepEqual((await dato(PADRE, "calendario", "{}", { calendario: async () => null })).datos, { calendario: null });
  });

  test("asistencias: cantidades, y el motivo de una ausencia (no por WhatsApp)", async () => {
    const web = (await dato(PADRE, "asistencias_del_alumno", '{"alumno":"a1"}')).datos;
    assert.equal(web.cantidadClasesRegistradas, 4);
    assert.equal(web.cantidadPresentes, 1);
    assert.equal(web.cantidadTardes, 1);
    assert.equal(web.cantidadAusentes, 2);
    assert.equal(web.cantidadAusentesJustificadas, 1);
    assert.equal(web.porcentajeDeAsistencia, "50%");
    assert.deepEqual(web.ultimasAusencias, [{ fecha: "10/11", justificada: false }, { fecha: "05/11", justificada: true, motivo: "Gripe de Sofía" }]);
    const ws = (await dato({ ...PADRE, canal: "whatsapp" }, "asistencias_del_alumno", '{"alumno":"a1"}')).datos;
    assert.doesNotMatch(JSON.stringify(ws), /Gripe|motivo/);
  });

  test("cuotas: lo vencido (se debe) y lo pendiente (todavía no venció) vienen por separado", async () => {
    const { datos } = await dato(PADRE, "cuotas_del_alumno", '{"alumno":"a1"}');
    assert.equal(typeof datos.totalVencido, "string");
    assert.equal(typeof datos.totalPendiente, "string");
    assert.equal(datos.cantidadPendientes !== undefined, true);
  });

  test("observaciones: por Telegram el texto está en el botón de este chat; en la web, en el resumen del hijo", async () => {
    const tg = (await dato({ ...PADRE, canal: "telegram" }, "observaciones_del_alumno", '{"alumno":"a1"}')).datos;
    assert.match(String(tg.nota), /botón .*abajo de este mensaje.*este mismo chat/);
    assert.doesNotMatch(String(tg.nota), /Inicio/);
    const web = (await dato(PADRE, "observaciones_del_alumno", '{"alumno":"a1"}')).datos;
    assert.match(String(web.nota), /resumen de su hijo, en Inicio/);
  });

  test("evaluaciones: solo las que faltan, de la más cercana; pide solo las publicadas", async () => {
    const { datos } = await dato(PADRE, "evaluaciones_del_alumno", '{"alumno":"a1"}');
    assert.equal(datos.cantidadProximas, 1);
    assert.deepEqual(datos.proximas, [{ nombre: "Unit 4 test", tipo: "examen", fecha: "15/12" }]);
  });

  test("notas: últimas con promedio calculado; observaciones con su tipo", async () => {
    const notas = (await dato(PADRE, "notas_del_alumno", '{"alumno":"a1"}')).datos;
    assert.equal(notas.cantidadNotas, 2);
    assert.equal(notas.promedio, "7,5");
    assert.deepEqual(notas.ultimasNotas[0], { evaluacion: "Unit 3 test", fecha: "10/11", nota: "8" });
    const obs = (await dato(PADRE, "observaciones_del_alumno", '{"alumno":"a1"}')).datos;
    // Opción B: el modelo ve fecha, tipo y autor, nunca el texto.
    assert.deepEqual(obs.ultimas, [{ fecha: "09/11", tipo: "felicitación", de: "Lucía Peralta · Secretaría" }]);
    assert.doesNotMatch(JSON.stringify(obs), /Muy buen trabajo/);
  });

  test("observaciones por Telegram: un botón «Ver observación» por cada una, que el modelo no ve", async () => {
    const r = (await dato({ ...PADRE, canal: "telegram" }, "observaciones_del_alumno", '{"alumno":"a1"}')).r;
    assert.equal(r.resultado, "ok");
    if (r.resultado !== "ok") return;
    assert.deepEqual(r.acciones, [{ type: "observaciones", items: [{ id: "ob-1", etiqueta: "Ver observación del 09/11 · felicitación" }] }]);
    assert.doesNotMatch(r.contenido, /ob-1|Muy buen trabajo/);
    // En la web no hay botones: el texto se ve en el resumen del alumno.
    const web = (await dato(PADRE, "observaciones_del_alumno", '{"alumno":"a1"}')).r;
    assert.ok(web.resultado === "ok" && !web.acciones);
  });

  test("por Telegram: las herramientas de la familia (con notas y observaciones), sin pantallas ni tutoriales", () => {
    assert.deepEqual(nombres({ ...PADRE, canal: "telegram" }), ["mis_alumnos", "cuotas_del_alumno", "horario_del_alumno", "asistencias_del_alumno", "evaluaciones_del_alumno", "notas_del_alumno", "observaciones_del_alumno", "info_instituto", "calendario", "proponer_mensaje_al_instituto"]);
  });

  test("el motivo de una ausencia también se da por Telegram", async () => {
    const tg = (await dato({ ...PADRE, canal: "telegram" }, "asistencias_del_alumno", '{"alumno":"a1"}')).datos;
    assert.match(JSON.stringify(tg), /Gripe de Sofía/);
  });

  test("los datos de un alumno ajeno se niegan aunque la herramienta sea nueva", async () => {
    const roto: ContextoDelAgente = { ...PADRE, alumnos: [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }] };
    for (const h of ["asistencias_del_alumno", "evaluaciones_del_alumno", "notas_del_alumno", "observaciones_del_alumno"]) {
      assert.equal((await ejecutarHerramienta(HERRAMIENTAS, roto, h, '{"alumno":"a1"}', lecturas())).resultado, "denegado", h);
    }
  });

  test("profesor: sus cursos y los alumnos de uno de ellos, sin claves; un curso ajeno no existe para él", async () => {
    const cursos = (await dato(PROFESOR, "mis_cursos")).datos;
    assert.equal(cursos.cantidadCursos, 1);
    assert.deepEqual(cursos.cursos, [{ curso: "Kids 2", nivel: "Kids", aula: "Aula 2", clases: ["miércoles 17:00 a 18:30"] }]);
    const alumnos = await dato(PROFESOR, "alumnos_del_curso", '{"curso":"kids 2"}');
    assert.equal(alumnos.datos.cantidadAlumnos, 3);
    assert.deepEqual(alumnos.datos.alumnos[0], { alumno: "a1", nombre: "Lucía G." });
    assert.ok(alumnos.r.resultado === "ok" && alumnos.r.alumnos?.length === 3, "el profesor recibe una clave por alumno de su curso (para asistencia, notas y sus observaciones)");
    const ajeno = (await dato(PROFESOR, "alumnos_del_curso", '{"curso":"Teens A1"}')).datos;
    // Nunca la lista entera: sin parecidos, solo cómo pedirla.
    assert.equal(ajeno.decir, 'No encontré ese curso. Preguntame "cuáles son mis cursos" para ver la lista.');
    assert.equal(ajeno.cursosDisponibles, undefined);
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, { ...PROFESOR, profesorId: undefined }, "mis_cursos", "{}", lecturas())).resultado, "denegado");
  });

  test("alumnos_del_curso para la secretaría: claves nuevas para seguir con cuotas y horario", async () => {
    const { datos, r } = await dato(SECRETARIA, "alumnos_del_curso", '{"curso":"Kids 2"}');
    assert.equal(datos.cantidadAlumnos, 3);
    assert.deepEqual(datos.alumnos.map((a: { alumno: string }) => a.alumno), ["a1", "a2", "a3"]);
    assert.ok(r.resultado === "ok" && r.alumnos?.length === 3);
    const sinCurso = (await dato(SECRETARIA, "alumnos_del_curso", '{"curso":"Inexistente"}')).datos;
    assert.equal(sinCurso.decir, 'No encontré ese curso. Preguntame "qué cursos hay" para ver la lista.');
    assert.equal(sinCurso.cursosDisponibles, undefined);
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "alumnos_del_curso", '{"curso":"x"}', lecturas())).resultado, "error");
  });

  test("asistencia pendiente del profesor, y resumen de cobros solo con totales", async () => {
    assert.deepEqual((await dato(PROFESOR, "asistencia_pendiente")).datos, { cantidadAvisos: 1, avisos: ["Falta tomar asistencia de Kids 2 del 09/12."] });
    const { datos } = await dato(SECRETARIA, "resumen_cobros_mes");
    assert.equal(datos.mes, "diciembre 2026");
    assert.equal(datos.cantidadCuotasDelMes, 3);
    assert.equal(datos.cantidadPagadasDelMes, 2);
    assert.equal(datos.cantidadPendientesDelMes, 1);
    assert.equal(datos.cantidadPagosDelMes, 2);
    assert.equal(datos.totalCobradoEnElMes, "$47.500");
    assert.equal(datos.cantidadCuotasVencidasEnTotal, 2);
    assert.equal(datos.totalVencidoEnTotal, "$50.000");
    // Las dos vencidas son del mismo alumno: debe una sola persona.
    assert.equal(datos.cantidadAlumnosConDeuda, 1);
    assert.equal((await ejecutarHerramienta(HERRAMIENTAS, PADRE, "resumen_cobros_mes", "{}", lecturas())).resultado, "denegado");
  });
});

test("formatos", () => {
  assert.equal(formatearMonto(125000), "$125.000");
  assert.equal(formatearFecha(new Date(Date.UTC(2026, 0, 5))), "05/01");
});

describe("notas_del_curso", () => {
  const correr = (ctx: ContextoDelAgente, args: Record<string, unknown>, extra: Partial<LecturasDelAgente> = {}) =>
    ejecutarHerramienta(HERRAMIENTAS, { ...ctx, canal: "telegram" }, "notas_del_curso", JSON.stringify(args), lecturas(extra));
  const datos = (r: Awaited<ReturnType<typeof correr>>) => JSON.parse(r.contenido);

  test("el profesor con un solo curso no necesita decirlo: sin evaluación lista las evaluaciones con cantidad y promedio de 2 decimales", async () => {
    const r = await correr(PROFESOR, { curso: "", evaluacion: "" });
    assert.equal(r.resultado, "ok");
    const d = datos(r);
    assert.equal(d.curso, "Kids 2");
    assert.equal(d.cantidadEvaluaciones, 2);
    // Mock exam (más reciente) primero; la nota del alumno egresado no cuenta.
    assert.deepEqual(d.evaluaciones.map((e: { evaluacion: string }) => e.evaluacion), ["Mock exam", "Unit 3 test"]);
    assert.deepEqual(d.evaluaciones[1], { evaluacion: "Unit 3 test", fecha: "10/11", estado: "publicada", cantidadConNota: 2, promedio: "7,75" });
    assert.equal(d.evaluaciones[0].estado, "borrador");
  });

  test("con evaluación: elige por nombre (también mal escrito o parcial) y trae notas, promedio y quién no tiene nota", async () => {
    for (const pedido of ["Unit 3 test", "unit 3", "units 3 test"]) {
      const d = datos(await correr(PROFESOR, { curso: "Kids 2", evaluacion: pedido }));
      assert.equal(d.evaluacion, "Unit 3 test", pedido);
      assert.equal(d.cantidadAlumnos, 3, pedido);
      assert.equal(d.cantidadConNota, 2, pedido);
      assert.equal(d.promedio, "7,75", pedido);
      assert.deepEqual(d.notas, [{ nombre: "Mateo P.", nota: "7.5" }, { nombre: "Sofía P.", nota: "8" }], pedido);
      assert.deepEqual(d.sinNota, ["Lucía G."], pedido);
    }
    const sinNota = datos(await correr(PROFESOR, { curso: "Kids 2", evaluacion: "mock exam" }));
    assert.equal(sinNota.cantidadConNota, 1);
    assert.deepEqual(sinNota.sinNota, ["Lucía G.", "Mateo P."]);
  });

  test("evaluación inexistente: lo dice y ofrece los nombres que hay", async () => {
    const d = datos(await correr(PROFESOR, { curso: "Kids 2", evaluacion: "Final de abril" }));
    assert.equal(d.decir, "No hay una evaluación con ese nombre en Kids 2.");
    assert.deepEqual(d.evaluacionesDisponibles, ["Mock exam", "Unit 3 test"]);
  });

  test("administración: el curso se elige por nombre o por nivel mal oído; sin curso con varios, pregunta de cuál", async () => {
    const sec = { ...SECRETARIA };
    assert.equal(datos(await correr(sec, { curso: "Kids 2", evaluacion: "" })).curso, "Kids 2");
    assert.equal(datos(await correr(sec, { curso: "kits", evaluacion: "" })).curso, "Kids 2");
    assert.equal(datos(await correr(sec, { curso: "", evaluacion: "" })).decir, "¿De qué curso? Hay: Kids 2 y Teens A1.");
    assert.equal(datos(await correr(sec, { curso: "Cambridge", evaluacion: "" })).decir, 'No encontré ese curso. Preguntame "qué cursos hay" para ver la lista.');
  });

  test("un profesor no ve cursos ajenos: no aparecen ni se consultan, y sin ficha se le niega", async () => {
    const ajeno = { ...PROFESOR, profesorId: "pr-2" };
    assert.equal(datos(await correr(ajeno, { curso: "Kids 2", evaluacion: "" })).decir, "No encontré ese curso.");
    const sin = await correr({ ...PROFESOR, profesorId: undefined }, { curso: "", evaluacion: "" });
    assert.equal(sin.resultado, "denegado");
    // El service vuelve a comprobar: si la lectura niega, la herramienta no entrega nada.
    const denegado = await correr(PROFESOR, { curso: "Kids 2", evaluacion: "" }, { evaluacionesDelCurso: async () => { throw new AuthorizationError("ajeno"); } });
    assert.notEqual(denegado.resultado, "ok");
  });

  test("no ofrece la herramienta por WhatsApp ni a un padre, y no filtra datos personales", async () => {
    assert.ok(!nombres({ ...PROFESOR, canal: "whatsapp" }).includes("notas_del_curso"));
    assert.ok(!nombres(PADRE).includes("notas_del_curso"));
    const json = (await correr(PROFESOR, { curso: "Kids 2", evaluacion: "unit 3" })).contenido;
    assert.doesNotMatch(json, /dni|tel[eé]fono|email|direcci[oó]n|al-sofia|alumnoId/i);
  });
});

describe("navegar_a: solo pantallas del rol, cada una con lo que contiene", () => {
  const def = (ctx: typeof SECRETARIA) => {
    const h = herramientasDisponibles(HERRAMIENTAS, ctx).find((x) => x.nombre === "navegar_a")!;
    return definicionParaElModelo(h, ctx).parametros as { properties: { destino: { enum: string[]; description: string } } };
  };

  test("secretaría no ve configuración ni reportes, y cada pantalla trae su descripción", () => {
    const { enum: claves, description } = def(SECRETARIA).properties.destino;
    assert.ok(!claves.includes("configuracion") && !claves.includes("reportes"));
    assert.match(description, /cuotas: cuotas de todos los alumnos y cobros/);
    assert.match(description, /mi_cuenta: datos de tu cuenta y sesiones abiertas/);
    for (const c of claves) assert.match(description, new RegExp(`${c}: \\S`), c);
  });

  test("pedir configuración como secretaría se deniega (no hay otra pantalla parecida a la que llevarla)", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "navegar_a", '{"destino":"configuracion"}', lecturas());
    assert.equal(r.resultado, "error");
  });

  test("el administrador sí tiene configuración y reportes; el profesor no tiene cuotas", () => {
    const admin = def({ ...SECRETARIA, rol: "admin" }).properties.destino;
    assert.ok(admin.enum.includes("configuracion") && admin.enum.includes("reportes"));
    assert.match(admin.description, /reportes: reportes académicos y financieros/);
    assert.ok(!def(PROFESOR).properties.destino.enum.includes("cuotas"));
  });

  test("la documentación del padre aclara que es de autorizaciones y documentos (no de datos del instituto)", () => {
    assert.match(def(PADRE as never).properties.destino.description, /documentacion: autorización de imagen y documentos de tus hijos/);
  });
});

describe("cursos y curso inactivo / no encontrado", () => {
  const ADMIN: ContextoDelAgente = { canal: "web", rol: "admin", usuarioId: "us-1", alumnos: [] };
  const CURSOS = [
    { id: "cu-kids", nombre: "Kids 2", nivel: "Kids", horarios: [], estado: "activo" as const },
    { id: "cu-teens", nombre: "Teens A1", nivel: "Teens", horarios: [], estado: "activo" as const },
    { id: "cu-b1", nombre: "Adults B1", nivel: "Adults", horarios: [], estado: "inactivo" as const },
    { id: "cu-b2", nombre: "Adults B2", nivel: "Adults", horarios: [], estado: "inactivo" as const },
    { id: "cu-vacio", nombre: "Cambridge Prep", nivel: "Cambridge", horarios: [], estado: "activo" as const },
  ];
  const alumnos = [
    ...ALUMNOS,
    { id: "al-b1a", nombre: "Ana", apellido: "Rey", estado: "activo" as const, cursoId: "cu-b1" },
    { id: "al-b1b", nombre: "Beto", apellido: "Sol", estado: "activo" as const, cursoId: "cu-b1" },
    { id: "al-b1c", nombre: "Cora", apellido: "Paz", estado: "inactivo" as const, cursoId: "cu-b1" },
    { id: "al-teens", nombre: "Dani", apellido: "Luz", estado: "activo" as const, cursoId: "cu-teens" },
  ];
  const extra: Partial<LecturasDelAgente> = {
    cursosDelCicloActivoConInactivos: async () => CURSOS,
    cursosDelCicloActivo: async () => CURSOS.filter((c) => c.estado === "activo"),
    anioDelCicloActivo: async () => 2026,
    alumnos: async () => alumnos,
    alumnosDelCurso: async (cursoId) => alumnos.filter((a) => a.cursoId === cursoId && a.estado === "activo"),
  };
  const correr = async (ctx: ContextoDelAgente, nombre: string, args: Record<string, unknown> = {}) => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, ctx, nombre, JSON.stringify(args), lecturas(extra));
    assert.equal(r.resultado, "ok");
    return JSON.parse(r.contenido);
  };

  test("cursos: totales del ciclo activo, activos ordenados, y solo los inactivos que aún tienen alumnos; sin nombres de alumnos", async () => {
    for (const ctx of [SECRETARIA, ADMIN]) {
      const d = await correr(ctx, "cursos");
      assert.equal(d.cicloAnio, 2026);
      assert.equal(d.cantidadCursosActivos, 3);
      // Activos con estado "activo" en el instituto: 3 con curso Kids 2 (sofía, mateo, lucía), 2 en B1 y 1 en Teens A1.
      assert.equal(d.cantidadAlumnosActivos, 3 + 2 + 1);
      assert.equal(d.cantidadAlumnosEnCursosActivos, 3 + 1);
      assert.deepEqual(d.cursos, [
        { nombre: "Cambridge Prep", nivel: "Cambridge", cantidadAlumnos: 0 },
        { nombre: "Kids 2", nivel: "Kids", cantidadAlumnos: 3 },
        { nombre: "Teens A1", nivel: "Teens", cantidadAlumnos: 1 },
      ]);
      // Adults B2 está inactivo y vacío: no figura; Adults B1 sí, con sus 2 alumnos activos.
      assert.deepEqual(d.cursosInactivos, [{ nombre: "Adults B1", cantidadAlumnos: 2 }]);
      assert.equal(d.aviso, "También hay cursos inactivos con alumnos: Adults B1 (2).");
      assert.ok(!/Sofía|Mateo|Ana|Beto|Pérez/.test(JSON.stringify(d)), "nada de nombres de alumnos");
    }
  });

  test("cursos: solo administración y secretaría (no el profesor ni la familia ni por WhatsApp)", () => {
    assert.ok(nombres(SECRETARIA).includes("cursos"));
    assert.ok(nombres(ADMIN).includes("cursos"));
    assert.ok(!nombres(PROFESOR).includes("cursos"));
    assert.ok(!nombres(PADRE).includes("cursos"));
    assert.ok(!nombres({ ...SECRETARIA, canal: "whatsapp" }).includes("cursos"));
  });

  test("un curso inactivo existe: administración y secretaría ven sus alumnos con una nota, nunca «no existe»", async () => {
    for (const ctx of [SECRETARIA, ADMIN]) {
      const d = await correr(ctx, "alumnos_del_curso", { curso: "Adults B1" });
      assert.equal(d.curso, "Adults B1");
      assert.equal(d.estado, "inactivo");
      assert.equal(d.nota, "El curso Adults B1 está inactivo.");
      assert.equal(d.cantidadAlumnos, 2);
      assert.equal(d.decir, undefined);
    }
    // Uno activo no lleva la marca.
    assert.equal((await correr(SECRETARIA, "alumnos_del_curso", { curso: "Teens A1" })).estado, undefined);
  });

  test("curso no encontrado: hasta 3 parecidos (los inactivos marcados) y nunca la lista entera", async () => {
    const d = await correr(SECRETARIA, "alumnos_del_curso", { curso: "Adolts" });
    assert.equal(d.decir, "No encontré ese curso. ¿Te referís a Adults B1 (inactivo) o Adults B2 (inactivo)?");
    assert.equal(d.cursosDisponibles, undefined);
    assert.equal(d.error, undefined);
    const nada = await correr(SECRETARIA, "alumnos_del_curso", { curso: "Zzzz yyyy" });
    assert.equal(nada.decir, 'No encontré ese curso. Preguntame "qué cursos hay" para ver la lista.');
    // Con más de tres cursos parecidos, nunca se listan más de tres.
    const muchos = Array.from({ length: 8 }, (_, i) => ({ id: `cu-${i}`, nombre: `Teens ${i}`, nivel: "Teens", horarios: [], estado: "activo" as const }));
    const r = await ejecutarHerramienta(HERRAMIENTAS, SECRETARIA, "alumnos_del_curso", '{"curso":"Tins"}', lecturas({ ...extra, cursosDelCicloActivoConInactivos: async () => muchos }));
    const m = JSON.parse(r.contenido);
    assert.ok(m.decir.startsWith("No encontré ese curso. ¿Te referís a "));
    assert.ok((m.decir.match(/Teens \d/g) ?? []).length <= 3);
  });

  test("dos cursos con el mismo nombre parcial: pregunta con hasta 3, no la lista", async () => {
    const d = await correr(SECRETARIA, "alumnos_del_curso", { curso: "Adults" });
    assert.equal(d.decir, "¿De qué curso? Adults B1 (inactivo) o Adults B2 (inactivo).");
  });

  test("notas_del_curso con un curso inactivo también lo reconoce", async () => {
    const d = await correr({ ...SECRETARIA, canal: "telegram" }, "notas_del_curso", { curso: "Adults B1", evaluacion: "" });
    assert.equal(d.curso, "Adults B1");
    assert.equal(d.estado, "inactivo");
    assert.equal(d.nota, "El curso Adults B1 está inactivo.");
  });
});

describe("asistencia_del_curso", () => {
  const AYER = new Date(Date.UTC(2026, 11, 10)); // «hoy» de las lecturas de prueba es el 11/12/2026
  const asistenciaFalsa = (guardado: Record<string, { registros: { alumnoId: string; estado: "presente" | "tarde" | "ausente"; justificada: boolean }[]; sinClases?: { motivo?: string } }>, pedidos: { cursoId: string; fecha: Date | null; rol: string }[] = []): Partial<LecturasDelAgente> => ({
    asistenciaDelCurso: async (cursoId, fecha, solicitante) => {
      pedidos.push({ cursoId, fecha, rol: solicitante.rol });
      if (solicitante.rol === "profesor" && (solicitante.profesorId !== "pr-1" || cursoId !== "cu-kids")) throw new AuthorizationError("ajeno");
      const dia = fecha ?? new Date(Date.UTC(2026, 11, 9)); // la última con asistencia
      const g = guardado[dia.toISOString().slice(0, 10)];
      if (!g) return { fecha: fecha === null ? null : dia, registros: [], sinClases: null };
      return { fecha: dia, registros: g.registros, sinClases: g.sinClases ? (solicitante.rol === "profesor" ? {} : g.sinClases) : null };
    },
  });
  const GUARDADO = {
    "2026-12-10": {
      registros: [
        { alumnoId: "al-sofia", estado: "ausente" as const, justificada: false },
        { alumnoId: "al-mateo", estado: "tarde" as const, justificada: false },
        { alumnoId: "al-ajeno", estado: "presente" as const, justificada: false },
        { alumnoId: "al-viejo", estado: "ausente" as const, justificada: true }, // egresado: no es de la nómina
      ],
    },
    "2026-12-09": { registros: [{ alumnoId: "al-ajeno", estado: "ausente" as const, justificada: true }] },
    "2026-12-04": { registros: [], sinClases: { motivo: "Corte de luz" } },
  };
  const correr = (ctx: ContextoDelAgente, args: Record<string, unknown>, extra: Partial<LecturasDelAgente> = asistenciaFalsa(GUARDADO)) =>
    ejecutarHerramienta(HERRAMIENTAS, { ...ctx, canal: "telegram" }, "asistencia_del_curso", JSON.stringify(args), lecturas(extra));
  const datos = (r: Awaited<ReturnType<typeof correr>>) => JSON.parse(r.contenido);

  test("«ayer»: cantidades y quién faltó o llegó tarde, con nombre y letra del apellido, sin claves ni motivos", async () => {
    const pedidos: { cursoId: string; fecha: Date | null; rol: string }[] = [];
    const r = await correr(PROFESOR, { curso: "", fecha: "ayer" }, asistenciaFalsa(GUARDADO, pedidos));
    assert.equal(r.resultado, "ok");
    assert.deepEqual(datos(r), {
      curso: "Kids 2",
      fecha: "10/12",
      cantidadPresentes: 1,
      cantidadAusentes: 1,
      cantidadTardes: 1,
      ausentes: [{ nombre: "Sofía P.", justificada: false }],
      tardes: ["Mateo P."],
    });
    assert.equal(pedidos[0]!.fecha?.getTime(), AYER.getTime());
    assert.doesNotMatch(r.contenido, /motivo|al-|"alumno"/);
  });

  test("sin fecha: la última clase con asistencia (null a las lecturas)", async () => {
    const pedidos: { cursoId: string; fecha: Date | null; rol: string }[] = [];
    const d = datos(await correr(PROFESOR, { curso: "Kids 2", fecha: "" }, asistenciaFalsa(GUARDADO, pedidos)));
    assert.equal(pedidos[0]!.fecha, null);
    assert.equal(d.fecha, "09/12");
    assert.deepEqual(d.ausentes, [{ nombre: "Lucía G.", justificada: true }]);
  });

  test("sin asistencia cargada ese día, o nunca: lo dice", async () => {
    assert.equal(datos(await correr(PROFESOR, { curso: "Kids 2", fecha: "hoy" })).decir, "No hay asistencia cargada de Kids 2 el 11/12.");
    assert.equal(datos(await correr(PROFESOR, { curso: "Kids 2", fecha: "" }, asistenciaFalsa({}))).decir, "No hay asistencia cargada de Kids 2.");
  });

  test("clase marcada «sin clases»: el motivo es solo de administración y secretaría", async () => {
    const profe = datos(await correr(PROFESOR, { curso: "Kids 2", fecha: "04/12" }));
    assert.deepEqual(profe, { curso: "Kids 2", fecha: "04/12", sinClases: true });
    const admin = datos(await correr(SECRETARIA, { curso: "Kids 2", fecha: "2026-12-04" }));
    assert.deepEqual(admin, { curso: "Kids 2", fecha: "04/12", sinClases: true, motivo: "Corte de luz" });
  });

  test("un profesor no llega a un curso ajeno (no lo encuentra y el service lo vuelve a negar); administración elige curso", async () => {
    assert.equal(datos(await correr({ ...PROFESOR, profesorId: "pr-2" }, { curso: "Kids 2", fecha: "ayer" })).decir, "No encontré ese curso.");
    const pedidos: { cursoId: string; fecha: Date | null; rol: string }[] = [];
    const negado = await correr(PROFESOR, { curso: "Kids 2", fecha: "ayer" }, { ...asistenciaFalsa(GUARDADO, pedidos), cursosDelProfesor: async () => [{ id: "cu-ajeno", nombre: "Kids 2", nivel: "Kids", horarios: [] }] });
    assert.notEqual(negado.resultado, "ok", "si el service niega, la herramienta no entrega nada");
    assert.equal(datos(await correr(SECRETARIA, { curso: "", fecha: "ayer" })).decir, "¿De qué curso? Hay: Kids 2 y Teens A1.");
    assert.equal(datos(await correr(SECRETARIA, { curso: "Kids 2", fecha: "ayer" })).cantidadAusentes, 1);
    // Un curso parecido no se toma por el pedido (no se muestra la asistencia de otro curso): se pregunta.
    assert.equal(datos(await correr(SECRETARIA, { curso: "kits", fecha: "ayer" })).decir, "No encontré ese curso. ¿Te referís a Kids 2?");
  });

  test("una fecha que no se entiende o no existe se pregunta; no se ofrece por WhatsApp ni a un padre", async () => {
    for (const fecha of ["el otro día", "31/02", "2026-13-01"]) assert.match(datos(await correr(PROFESOR, { curso: "", fecha })).decir, /No entendí la fecha/, fecha);
    assert.ok(!nombres({ ...PROFESOR, canal: "whatsapp" }).includes("asistencia_del_curso"));
    assert.ok(!nombres(PADRE).includes("asistencia_del_curso"));
  });
});

describe("interpretarFecha", () => {
  const ahora = new Date("2026-12-11T01:30:00Z"); // en Argentina todavía es el 10/12 a la noche
  const dia = (d: Date | null | "invalida") => (d instanceof Date ? d.toISOString().slice(0, 10) : d);
  test("hoy y ayer en hora de Argentina, nunca la del servidor", () => {
    assert.equal(dia(interpretarFecha("hoy", ahora)), "2026-12-10");
    assert.equal(dia(interpretarFecha("Ayer", ahora)), "2026-12-09");
    assert.equal(dia(interpretarFecha("anteayer", ahora)), "2026-12-08");
  });
  test("AAAA-MM-DD, DD/MM (año actual) y DD/MM/AAAA", () => {
    assert.equal(dia(interpretarFecha("2026-12-04", ahora)), "2026-12-04");
    assert.equal(dia(interpretarFecha("4/12", ahora)), "2026-12-04");
    assert.equal(dia(interpretarFecha("04/12/25", ahora)), "2025-12-04");
    assert.equal(dia(interpretarFecha("", ahora)), null);
    assert.equal(dia(interpretarFecha(undefined, ahora)), null);
    assert.equal(dia(interpretarFecha("31/02", ahora)), "invalida");
    assert.equal(dia(interpretarFecha("mañana", ahora)), "invalida");
  });
});

describe("textos armados por el servidor (resumen)", () => {
  const cuota = (mes: number, estado: "pendiente" | "pagada" | "vencida", extra: Partial<{ fechaPago: Date }> = {}) => ({ mes, anio: 2026, estado, montoFinal: 35000, vencimiento: new Date(Date.UTC(2026, mes - 1, 10)), ...extra });

  test("cuotas: debe, pagó y por vencer, con los meses en palabras", () => {
    assert.equal(
      resumenDeCuotas([cuota(10, "pagada", { fechaPago: new Date(Date.UTC(2026, 11, 20)) }), cuota(11, "vencida")]),
      "Debe noviembre 2026 ($35.000, vencida el 10/11). Pagó octubre 2026 el 20/12. Por vencer: ninguna.",
    );
    assert.equal(resumenDeCuotas([cuota(9, "vencida"), cuota(11, "vencida"), cuota(12, "pendiente")]), "Debe septiembre 2026 ($35.000, vencida el 10/09) y noviembre 2026 ($35.000, vencida el 10/11). Todavía no pagó ninguna cuota. Por vencer: diciembre 2026 ($35.000, vence el 10/12).");
    assert.equal(resumenDeCuotas([]), "No tiene cuotas.");
    assert.match(resumenDeCuotas([cuota(10, "pagada", { fechaPago: new Date(Date.UTC(2026, 9, 5)) })]), /^No debe ninguna cuota vencida\./);
  });

  test("cuotas_del_alumno y cursos entregan el resumen y el verificador acepta lo que sale de él", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, { ...PADRE }, "cuotas_del_alumno", '{"alumno":"a1"}', lecturas());
    const d = JSON.parse(r.contenido);
    assert.equal(typeof d.resumen, "string");
    assert.equal(verificarRespuesta(d.resumen, [r.contenido]).ok, true);
    assert.equal(verificarRespuesta("Pagó noviembre el 20/12.", [r.contenido]).ok, false, "una fecha que no está se descarta");

    const alumnosMuchos: AlumnoParaAgente[] = Array.from({ length: 5 }, (_, i) => ({ id: `x${i}`, nombre: `N${i}`, apellido: "A", estado: "activo" as const, cursoId: i < 3 ? "cu-kids" : "cu-viejo" }));
    const c = await ejecutarHerramienta(HERRAMIENTAS, { ...SECRETARIA, canal: "telegram" }, "cursos", "{}", lecturas({
      alumnos: async () => alumnosMuchos,
      cursosDelCicloActivoConInactivos: async () => [{ id: "cu-kids", nombre: "Kids 2", nivel: "Kids", horarios: [] }, { id: "cu-viejo", nombre: "Adults B1", nivel: "Adults", horarios: [], estado: "inactivo" }],
    }));
    const dc = JSON.parse(c.contenido);
    assert.equal(dc.resumen, "Hay 5 alumnos activos: 3 en cursos activos y 2 en cursos inactivos. Hay 1 cursos activos.");
    assert.equal(verificarRespuesta("Hay 5 alumnos activos: 3 en cursos activos y 2 en cursos inactivos.", [c.contenido]).ok, true);
    const sinInactivos = JSON.parse((await ejecutarHerramienta(HERRAMIENTAS, { ...SECRETARIA, canal: "telegram" }, "cursos", "{}", lecturas())).contenido);
    assert.doesNotMatch(sinInactivos.resumen, /inactivos/);
  });

  test("«Listo, confirmá con el botón» sin propuesta se detecta; una respuesta normal no", () => {
    for (const t of ["Listo: cobro de Tomás por octubre en efectivo. Confirmá con el botón para registrarlo.", "Te dejé la propuesta para que la confirmes.", "listo, te dejé el cobro", "Para que lo confirmes, tocá el botón."]) assert.equal(prometeUnaPropuesta(t), true, t);
    for (const t of ["Tomás debe noviembre.", "No encontré ese alumno.", "Hay 3 cursos listos para empezar."]) assert.equal(prometeUnaPropuesta(t), false, t);
  });
});
