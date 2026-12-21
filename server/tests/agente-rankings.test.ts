import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { definicionParaElModelo, herramientasDisponibles } from "../src/modules/agente/agente.herramientas";
import { HERRAMIENTAS } from "../src/modules/agente/agente.herramientas.catalogo";
import { enteroEnRango, rankingDeDeuda, rankingDeFaltas, resumenDeDeuda, resumenDeFaltas, textoDeAlumnosPorCurso } from "../src/modules/agente/agente.herramientas.equipo";
import { promptDelSistema } from "../src/modules/agente/agente.prompt";
import { problemaDeCalidad, verificarRespuesta } from "../src/modules/agente/agente.verificador";
import type { AlumnoParaAgente, CursoParaAgente } from "../src/modules/agente/agente.herramientas";

const alumno = (id: string, nombre: string, apellido: string, cursoId: string | undefined, estado = "activo"): AlumnoParaAgente => ({ id, nombre, apellido, estado, ...(cursoId ? { cursoId } : {}) }) as AlumnoParaAgente;
const curso = (id: string, nombre: string): CursoParaAgente => ({ id, nombre, nivel: "Kids", horarios: [] });
const cuota = (alumnoId: string, mes: number, montoFinal: number, estado: "vencida" | "pendiente" | "pagada" = "vencida") => ({ alumnoId, mes, anio: 2026, estado, montoFinal });

const alumnos = [alumno("a", "Ana", "Pérez", "k1"), alumno("b", "Beto", "Gómez", "k1"), alumno("c", "Carla", "Ruiz", "t2"), alumno("d", "Dani", "Sosa", "viejo"), alumno("e", "Eli", "Paz", "k1", "inactivo"), alumno("f", "Fede", "Lima", undefined)];
const cursos = [curso("k1", "Kids 1"), curso("t2", "Teens A2")];

describe("enteroEnRango", () => {
  test("número o texto, vacío = por defecto, fuera de rango = null", () => {
    assert.equal(enteroEnRango("", 5, 1, 10), 5);
    assert.equal(enteroEnRango(undefined, 5, 1, 10), 5);
    assert.equal(enteroEnRango("3", 5, 1, 10), 3);
    assert.equal(enteroEnRango(7, 5, 1, 10), 7);
    assert.equal(enteroEnRango("11", 5, 1, 10), null);
    assert.equal(enteroEnRango("0", 5, 1, 10), null);
    assert.equal(enteroEnRango("tres", 5, 1, 10), null);
    assert.equal(enteroEnRango(2.5, 5, 1, 10), null);
    assert.equal(enteroEnRango("6", 30, 7, 120), null);
  });
});

describe("rankingDeDeuda", () => {
  const cuotas = [cuota("a", 10, 35000), cuota("a", 11, 35000), cuota("b", 11, 70000), cuota("c", 11, 35000), cuota("d", 11, 99999), cuota("e", 11, 99999), cuota("f", 11, 99999), cuota("a", 12, 50000, "pendiente"), cuota("c", 9, 50000, "pagada")];
  test("ordena por monto vencido, después más cuotas, después nombre; solo activos del ciclo activo", () => {
    const r = rankingDeDeuda({ alumnos, cursos, cuotas, cantidad: 5 });
    // Ana y Beto deben $70.000: Ana tiene 2 cuotas (gana por cantidad); Carla $35.000. Dani (otro ciclo), Eli (inactivo) y Fede (sin curso) no.
    assert.deepEqual(r.filas.map((f) => [f.alumno.nombre, f.total, f.cantidadCuotasVencidas, f.curso]), [["Ana", 70000, 2, "Kids 1"], ["Beto", 70000, 1, "Kids 1"], ["Carla", 35000, 1, "Teens A2"]]);
    assert.equal(r.totalConDeuda, 3);
    assert.deepEqual(r.filas[0]!.meses, ["octubre 2026", "noviembre 2026"]);
  });
  test("desempate final por nombre y recorte a la cantidad pedida", () => {
    const r = rankingDeDeuda({ alumnos, cursos, cuotas: [cuota("b", 11, 1000), cuota("a", 11, 1000)], cantidad: 1 });
    assert.deepEqual(r.filas.map((f) => f.alumno.nombre), ["Ana"]);
    assert.equal(r.totalConDeuda, 2);
  });
  test("el resumen lo arma el servidor", () => {
    const r = rankingDeDeuda({ alumnos, cursos, cuotas, cantidad: 2 });
    assert.equal(resumenDeDeuda(r.filas), "Los 2 alumnos con más deuda: Ana Pérez (Kids 1) $70.000 en 2 cuotas; Beto Gómez (Kids 1) $70.000 en 1 cuota.");
    assert.equal(resumenDeDeuda(r.filas.slice(0, 1)), "El alumno con más deuda: Ana Pérez (Kids 1) $70.000 en 2 cuotas.");
  });
  test("sin deudas no hay filas", () => {
    assert.equal(rankingDeDeuda({ alumnos, cursos, cuotas: [cuota("a", 12, 5, "pendiente")], cantidad: 5 }).filas.length, 0);
  });
});

describe("rankingDeFaltas", () => {
  const f = (alumnoId: string, cursoId: string, justificada = false) => ({ alumnoId, cursoId, justificada });
  const ausencias = [f("a", "k1"), f("a", "k1", true), f("a", "k1"), f("b", "k1"), f("c", "t2"), f("c", "t2"), f("d", "viejo"), f("e", "k1")];
  test("cuenta por alumno activo del ciclo activo, con justificadas", () => {
    const r = rankingDeFaltas({ alumnos, cursos, ausencias, cantidad: 5 });
    assert.deepEqual(r.filas.map((x) => [x.alumno.nombre, x.cantidadFaltas, x.cantidadJustificadas, x.curso]), [["Ana", 3, 1, "Kids 1"], ["Carla", 2, 0, "Teens A2"], ["Beto", 1, 0, "Kids 1"]]);
    assert.equal(r.totalConFaltas, 3);
  });
  test("el resumen y el desempate por nombre", () => {
    const r = rankingDeFaltas({ alumnos, cursos, ausencias: [f("c", "t2"), f("b", "k1")], cantidad: 5 });
    assert.deepEqual(r.filas.map((x) => x.alumno.nombre), ["Beto", "Carla"]);
    const t = rankingDeFaltas({ alumnos, cursos, ausencias, cantidad: 2 });
    assert.equal(resumenDeFaltas(t.filas, 30), "En los últimos 30 días, los que más faltaron: Ana Pérez (Kids 1) 3 faltas (1 justificada); Carla Ruiz (Teens A2) 2 faltas.");
  });
});

describe("herramientas de ranking en el catálogo", () => {
  const ctx = (rol: "admin" | "secretario" | "profesor" | "padre", canal: "web" | "telegram" | "whatsapp" = "web") => ({ rol, canal, usuarioId: "u", alumnos: [] }) as never;
  test("solo administración y secretaría, en web y Telegram", () => {
    for (const rol of ["admin", "secretario"] as const) for (const canal of ["web", "telegram"] as const) {
      const n = herramientasDisponibles(HERRAMIENTAS, ctx(rol, canal)).map((h) => h.nombre);
      assert.ok(n.includes("alumnos_con_mas_deuda") && n.includes("alumnos_con_mas_faltas"), `${rol}/${canal}`);
    }
    for (const rol of ["profesor", "padre"] as const) {
      const n = herramientasDisponibles(HERRAMIENTAS, ctx(rol)).map((h) => h.nombre);
      assert.ok(!n.includes("alumnos_con_mas_deuda") && !n.includes("alumnos_con_mas_faltas"), rol);
    }
    assert.ok(!herramientasDisponibles(HERRAMIENTAS, ctx("admin", "whatsapp")).some((h) => h.nombre === "alumnos_con_mas_deuda"));
  });
  test("validan cantidad y días", () => {
    const deuda = HERRAMIENTAS.find((h) => h.nombre === "alumnos_con_mas_deuda")!;
    const faltas = HERRAMIENTAS.find((h) => h.nombre === "alumnos_con_mas_faltas")!;
    const c = ctx("admin");
    assert.equal(deuda.validar!({ cantidad: "" }, c), null);
    assert.equal(deuda.validar!({ cantidad: "10" }, c), null);
    assert.notEqual(deuda.validar!({ cantidad: "11" }, c), null);
    assert.equal(faltas.validar!({ cantidad: "3", dias: "90" }, c), null);
    assert.notEqual(faltas.validar!({ cantidad: "3", dias: "5" }, c), null);
    assert.notEqual(faltas.validar!({ cantidad: "3", dias: "121" }, c), null);
  });
  test("las definiciones son cortas (cuentan en cada pedido)", () => {
    for (const n of ["alumnos_con_mas_deuda", "alumnos_con_mas_faltas"]) {
      const d = definicionParaElModelo(HERRAMIENTAS.find((h) => h.nombre === n)!, ctx("admin"));
      assert.ok(JSON.stringify(d).length < 500, n);
    }
  });
});

describe("el verificador acepta lo que arma el servidor", () => {
  test("montos y cantidades del ranking de deuda", () => {
    const filas = rankingDeDeuda({ alumnos, cursos, cuotas: [cuota("a", 10, 35000), cuota("a", 11, 35000), cuota("b", 11, 20000)], cantidad: 5 }).filas;
    const respaldo = [JSON.stringify({ cantidadAlumnosConDeuda: 2, resumen: resumenDeDeuda(filas), alumnos: filas.map((f) => ({ nombre: f.alumno.nombre, cantidadCuotasVencidas: f.cantidadCuotasVencidas, totalVencido: `$${f.total.toLocaleString("es-AR")}` })) })];
    assert.equal(verificarRespuesta("Ana Pérez debe $70.000 en 2 cuotas y Beto Gómez $20.000 en 1 cuota. Hay 2 alumnos con deuda.", respaldo).ok, true);
    assert.equal(verificarRespuesta("Ana Pérez debe $75.000 en 2 cuotas.", respaldo).ok, false);
    assert.equal(verificarRespuesta("Hay 7 alumnos con deuda.", respaldo).ok, false);
  });
  test("cantidades del ranking de faltas", () => {
    const filas = rankingDeFaltas({ alumnos, cursos, ausencias: [{ alumnoId: "a", cursoId: "k1", justificada: false }, { alumnoId: "a", cursoId: "k1", justificada: true }], cantidad: 5 }).filas;
    const respaldo = [JSON.stringify({ resumen: resumenDeFaltas(filas, 30), alumnos: filas.map((f) => ({ cantidadFaltas: f.cantidadFaltas, cantidadJustificadas: f.cantidadJustificadas })) })];
    assert.equal(verificarRespuesta("Ana Pérez tiene 2 faltas en los últimos 30 días, 1 justificada.", respaldo).ok, true);
    assert.equal(verificarRespuesta("Ana Pérez tiene 6 faltas.", respaldo).ok, false);
  });
});

describe("alumnos por curso", () => {
  test("la lista completa de 24 cursos entra en el control de calidad de la web", () => {
    const cursos = Array.from({ length: 24 }, (_, i) => ({ nombre: `Teens A${i + 1} Mañana`, horario: "Martes y Jueves 16:50", cantidad: i % 3 === 0 ? 1 : 12 }));
    const texto = textoDeAlumnosPorCurso({ anio: 2026, cursos, inactivos: [] });
    assert.match(texto, /^Ciclo 2026: 24 cursos activos con 200 alumnos\.\nTeens A11 Mañana: 12\n/);
    assert.ok(texto.length <= 1500, `largo ${texto.length}`);
    assert.equal(problemaDeCalidad(texto, "web", [texto]), null);
  });
});

describe("prompt", () => {
  test("la línea de «cómo le va» está solo en el del responsable", () => {
    assert.match(promptDelSistema("padre", "web"), /cómo le va, cómo está o cómo anda un hijo, no preguntes qué quiere ver: usá notas_del_alumno y asistencias_del_alumno/);
    for (const rol of ["profesor", "secretario", "admin"] as const) assert.doesNotMatch(promptDelSistema(rol, "web"), /cómo le va, cómo está o cómo anda/);
  });
  test("administración y secretaría conocen los rankings y la lista por curso; los demás no", () => {
    for (const rol of ["secretario", "admin"] as const) {
      const p = promptDelSistema(rol, "telegram");
      assert.match(p, /Alumnos que más deben o más faltan: alumnos_con_mas_deuda \/ alumnos_con_mas_faltas\./);
      assert.match(p, /Alumnos de cada curso: alumnos_por_curso\./);
      assert.match(p, /A quién priorizar o contactar: alumnos_en_alerta\./);
    }
    for (const rol of ["padre", "profesor"] as const) assert.doesNotMatch(promptDelSistema(rol, "telegram"), /alumnos_con_mas_deuda|alumnos_por_curso|alumnos_en_alerta/);
  });
});
