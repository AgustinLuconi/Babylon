import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AuthorizationError } from "../src/core/errors";
import { asignarClaves, type ContextoDelAgente } from "../src/modules/agente/agente.contexto";
import { definicionParaElModelo, ejecutarHerramienta, herramientasDisponibles, type AlumnoParaAgente, type LecturasDelAgente } from "../src/modules/agente/agente.herramientas";
import { formatearFecha, formatearMonto, HERRAMIENTAS } from "../src/modules/agente/agente.herramientas.catalogo";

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
const nombres = (ctx: ContextoDelAgente) => herramientasDisponibles(HERRAMIENTAS, ctx).map((h) => h.nombre);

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
  test("responsable: las suyas; instituto sin alumnos encontrados: solo buscar; profesor: ninguna todavía", () => {
    assert.deepEqual(nombres(PADRE), ["mis_alumnos", "cuotas_del_alumno", "horario_del_alumno"]);
    assert.deepEqual(nombres(SECRETARIA), ["buscar_alumno"]);
    assert.deepEqual(nombres({ ...SECRETARIA, alumnos: [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }] }), ["buscar_alumno", "cuotas_del_alumno", "horario_del_alumno"]);
    assert.deepEqual(nombres({ canal: "web", rol: "profesor", usuarioId: "u", alumnos: [] }), []);
  });

  test("buscar_alumno es solo de la web: por WhatsApp no se ofrece y, si el modelo la pide igual, se deniega", async () => {
    const porWhatsapp: ContextoDelAgente = { ...SECRETARIA, canal: "whatsapp" };
    assert.deepEqual(nombres(porWhatsapp), []);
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
      properties: { alumno: { type: "string", enum: ["a1", "a2"] } },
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
    assert.deepEqual(JSON.parse(r.contenido), { alumno: "a2", curso: "Kids 2", nivel: "Kids", aula: "Aula 2", clases: ["miércoles 17:00 a 18:30"] });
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

  test("la auditoría guarda solo los argumentos conocidos", async () => {
    const r = await ejecutarHerramienta(HERRAMIENTAS, PADRE, "cuotas_del_alumno", '{"alumno":"a1","padreId":"pa-2"}', lecturas());
    assert.deepEqual(r.argumentos, { alumno: "a1" });
  });
});

test("formatos", () => {
  assert.equal(formatearMonto(125000), "$125.000");
  assert.equal(formatearFecha(new Date(Date.UTC(2026, 0, 5))), "05/01");
});
