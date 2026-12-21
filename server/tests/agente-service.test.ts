import assert from "node:assert/strict";
import { textoDespuesDeProponer } from "../src/modules/acciones/accion.reglas";
import { describe, test } from "node:test";
import { EntityNotFoundError } from "../src/core/errors";
import type { AlumnoConClave } from "../src/modules/agente/agente.contexto";
import type { ConversacionAgente, MensajeAgente, UsoHerramientaAgente } from "../src/modules/agente/agente.entity";
import type { AlumnoParaAgente, CursoParaAgente, LecturasDelAgente } from "../src/modules/agente/agente.herramientas";
import { LlmNoDisponibleError, type HerramientaLlm, type LlmClient, type MensajeLlm, type OpcionesChat, type RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FallbackLlmClient } from "../src/modules/agente/agente.llm.fallback";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import type { AgenteRepository } from "../src/modules/agente/agente.repository";
import { promptDelSistema } from "../src/modules/agente/agente.prompt";
import { PresupuestoDeTokens } from "../src/modules/agente/agente.presupuesto";
import { EXPLICACIONES_DE_TUTORIALES } from "../src/modules/agente/agente.tutoriales.explicaciones";
import { AgenteService, esNegativa, INICIO_DE_LA_INDICACION_DE_USO, TEXTO_MUCHAS_CONSULTAS, HERRAMIENTA_CADENA, HERRAMIENTA_CALIDAD, HERRAMIENTA_VERIFICADOR, TEXTO_NO_ARME, TEXTO_NO_DISPONIBLE, TEXTO_NO_PUDE, TEXTO_NO_PUEDO, type QuienPregunta } from "../src/modules/agente/agente.service";

// Repositorio en memoria, escrito solo para estas pruebas.
class RepoEnMemoria implements AgenteRepository {
  conversaciones = new Map<string, ConversacionAgente>();
  mensajes: MensajeAgente[] = [];
  usos: UsoHerramientaAgente[] = [];
  async findById(id: string) {
    const c = this.conversaciones.get(id);
    return c ? structuredClone(c) : null;
  }
  async findAll() {
    return [...this.conversaciones.values()];
  }
  async create(c: ConversacionAgente) {
    this.conversaciones.set(c.id, structuredClone(c));
    return c;
  }
  async update(id: string, c: ConversacionAgente) {
    this.conversaciones.set(id, c);
    return c;
  }
  async delete(id: string) {
    this.conversaciones.delete(id);
  }
  async guardarClaves(id: string, claves: AlumnoConClave[]) {
    this.conversaciones.get(id)!.claves = structuredClone(claves);
  }
  async agregarMensaje(m: MensajeAgente) {
    this.mensajes.push(m);
    return m;
  }
  async ultimosMensajes(id: string, n: number) {
    return this.mensajes.filter((m) => m.conversacionId === id).slice(-n);
  }
  async ultimaDe(usuarioId: string, rol: ConversacionAgente["rol"], canal: ConversacionAgente["canal"]) {
    const propias = [...this.conversaciones.values()].reverse().filter((c) => c.usuarioId === usuarioId && c.rol === rol && c.canal === canal);
    return propias.sort((a, b) => b.ultimoMensajeEn.getTime() - a.ultimoMensajeEn.getTime())[0] ?? null;
  }
  // El gasto de tokens de cada pregunta se audita aparte: no se mezcla con las herramientas que miran estas pruebas.
  gastos: UsoHerramientaAgente[] = [];
  async registrarUso(u: UsoHerramientaAgente) {
    (u.herramienta === "uso_de_tokens" ? this.gastos : this.usos).push(u);
  }
  async borrarConversacionesAntiguas() {
    return 0;
  }
  async borrarUsosAntiguos() {
    return 0;
  }
}

const ALUMNOS: AlumnoParaAgente[] = [
  { id: "al-sofia", nombre: "Sofía", apellido: "Pérez", estado: "activo", padreId: "pa-1", cursoId: "cu-kids" },
  { id: "al-ajeno", nombre: "Lucía", apellido: "Gómez", estado: "activo", padreId: "pa-2", cursoId: "cu-kids" },
];
const LECTURAS: LecturasDelAgente = {
  ahora: () => new Date("2026-12-11T15:00:00Z"),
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
  alumnosDelResponsable: async (p) => ALUMNOS.filter((a) => a.padreId === p),
  alumnos: async () => ALUMNOS,
  alumno: async (id) => ALUMNOS.find((a) => a.id === id) ?? null,
  curso: async (id) => ({ id, nombre: "Kids 2", nivel: "Kids", aula: "Aula 2", horarios: [{ diaSemana: "martes", horaInicio: "17:00", horaFin: "18:30" }] }),
  cursos: async () => [{ id: "cu-kids", nombre: "Kids 2", nivel: "Kids", horarios: [] }],
  cuotas: async () => [{ mes: 11, anio: 2026, estado: "vencida", montoFinal: 25000, vencimiento: new Date(Date.UTC(2026, 10, 10)) }],
};

const PADRE: QuienPregunta = { canal: "web", rol: "padre", usuarioId: "us-1", padreId: "pa-1" };
const SECRETARIA: QuienPregunta = { canal: "web", rol: "secretario", usuarioId: "us-9" };
const AHORA = new Date("2026-12-11T15:00:00Z");

const texto = (t: string, modelo = "m"): RespuestaLlm => ({ texto: t, llamadas: [], modelo, fin: "texto" });
const conIndicacion = (p: { mensajes: MensajeLlm[] }): boolean => p.mensajes.some((m) => m.rol === "sistema" && /Todavía no consultaste ninguna herramienta/.test(m.texto ?? ""));
const pide = (nombre: string, argumentos: string, id = "ll1"): RespuestaLlm => ({ texto: null, llamadas: [{ id, nombre, argumentos }], modelo: "m", fin: "herramientas" });

function armar(llm: LlmClient | null, opciones = {}) {
  const repo = new RepoEnMemoria();
  let n = 0;
  const servicio = new AgenteService(llm, repo, LECTURAS, undefined, { ahora: () => AHORA, nuevoId: () => `id-${++n}`, ...opciones });
  return { repo, servicio };
}

describe("AgenteService.conversar", () => {
  test("sin proveedor: respuesta fija, y la conversación queda guardada", async () => {
    const { repo, servicio } = armar(null);
    const r = await servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.equal(r.respuesta, TEXTO_NO_DISPONIBLE);
    assert.deepEqual(repo.mensajes.map((m) => [m.autor, m.texto]), [["usuario", "¿Debo algo?"], ["asistente", TEXTO_NO_DISPONIBLE]]);
  });

  test("loop: el modelo pide cuotas, se ejecuta, se audita y contesta", async () => {
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a1"}'), texto("Sofía debe noviembre: $25.000.")]);
    const { repo, servicio } = armar(llm);
    const r = await servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.equal(r.respuesta, "Sofía debe noviembre: $25.000.");
    assert.deepEqual(r.acciones, []);

    const primero = llm.pedidos[0]!;
    // Prompt, contexto del día con sus alumnos (solo los propios), pregunta.
    assert.match((primero.mensajes[1] as { texto: string }).texto, /^Hoy es viernes 11\/12\/2026\. Alumnos a cargo: a1 Sofía\.$/);
    assert.doesNotMatch(JSON.stringify(primero.mensajes), /Lucía|al-sofia|pa-1/);
    assert.deepEqual(primero.herramientas.map((h) => h.nombre), ["mis_alumnos", "cuotas_del_alumno", "horario_del_alumno", "asistencias_del_alumno", "evaluaciones_del_alumno", "notas_del_alumno", "observaciones_del_alumno", "info_instituto", "calendario", "navegar_a", "mostrar_tutorial"]);
    assert.equal(primero.opciones?.maxTokens, 500);

    const segundo = llm.pedidos[1]!.mensajes;
    assert.deepEqual(segundo.at(-1), { rol: "herramienta", llamadaId: "ll1", contenido: '{"alumno":"a1","nombre":"Sofía","cantidadVencidas":1,"cantidadPendientes":0,"cantidadPagadas":0,"totalVencido":"$25.000","totalPendiente":"$0","resumen":"Debe noviembre 2026 ($25.000, vencida el 10/11). Todavía no pagó ninguna cuota. Por vencer: ninguna.","cuotas":[{"mes":"noviembre 2026","estado":"vencida","monto":"$25.000","vence":"10/11"}]}' });

    assert.equal(repo.usos.length, 1);
    assert.deepEqual({ ...repo.usos[0], duracionMs: 0 }, {
      id: repo.usos[0]!.id,
      conversacionId: r.conversacionId,
      usuarioId: "us-1",
      telefono: null,
      rol: "padre",
      canal: "web",
      herramienta: "cuotas_del_alumno",
      argumentos: { alumno: "a1" },
      resultado: "ok",
      detalle: null,
      duracionMs: 0,
      creadoEn: AHORA,
    });
    assert.equal(repo.mensajes.at(-1)!.modelo, "m");
  });

  test("una herramienta que no es del rol queda auditada como denegada y el modelo recibe el rechazo", async () => {
    const llm = new FakeLlmClient([pide("buscar_alumno", '{"texto":"Gómez"}'), texto("No puedo buscar otros alumnos.")]);
    const { repo, servicio } = armar(llm);
    await servicio.conversar(PADRE, { mensaje: "¿Lucía Gómez debe algo?" });
    assert.equal(repo.usos[0]!.resultado, "denegado");
    assert.doesNotMatch(JSON.stringify(llm.pedidos[1]!.mensajes.at(-1)), /Lucía|Gómez|Kids/);
  });

  test("tope de vueltas: si el modelo no deja de pedir herramientas, respuesta fija", async () => {
    const llm = new FakeLlmClient([], "falso", pide("mis_alumnos", "{}"));
    const { servicio } = armar(llm);
    const r = await servicio.conversar(PADRE, { mensaje: "hola" });
    assert.equal(r.respuesta, TEXTO_NO_PUDE);
    assert.equal(llm.pedidos.length, 6);
  });

  test("proveedores agotados o caídos: «muchas consultas» (es pasajero); credenciales rotas: «no disponible»", async () => {
    for (const motivo of ["limite", "servidor", "tiempo", "red"] as const) {
      const { servicio } = armar(new FakeLlmClient([new LlmNoDisponibleError(motivo, "ningún proveedor respondió")]));
      assert.equal((await servicio.conversar(PADRE, { mensaje: "hola" })).respuesta, TEXTO_MUCHAS_CONSULTAS, motivo);
    }
    const { servicio } = armar(new FakeLlmClient([new LlmNoDisponibleError("credenciales", "401")]));
    assert.equal((await servicio.conversar(PADRE, { mensaje: "hola" })).respuesta, TEXTO_NO_DISPONIBLE);
  });

  test("tope de tiempo de todo el pedido: se corta y responde que no pudo", async () => {
    const lento: LlmClient = {
      nombre: "lento",
      chat: (_m: MensajeLlm[], _h: HerramientaLlm[], o?: OpcionesChat) =>
        new Promise((_ok, falla) => o?.signal?.addEventListener("abort", () => falla(new Error("cancelado")))),
    };
    const { servicio } = armar(lento, { tiempoTotalMs: 30 });
    assert.equal((await servicio.conversar(PADRE, { mensaje: "hola" })).respuesta, TEXTO_NO_PUDE);
  });

  test("un modelo que responde vacío no deja al usuario sin respuesta", async () => {
    const { servicio } = armar(new FakeLlmClient([texto("  ")]));
    assert.equal((await servicio.conversar(PADRE, { mensaje: "hola" })).respuesta, TEXTO_NO_PUDE);
  });

  test("una conversación ajena (otra cuenta, otro rol o inexistente) es un 404", async () => {
    const { servicio } = armar(new FakeLlmClient([], "f", texto("ok")));
    const { conversacionId } = await servicio.conversar(PADRE, { mensaje: "hola" });
    await assert.rejects(servicio.conversar({ ...PADRE, usuarioId: "us-2", padreId: "pa-2" }, { conversacionId, mensaje: "hola" }), EntityNotFoundError);
    await assert.rejects(servicio.conversar({ ...PADRE, rol: "secretario" }, { conversacionId, mensaje: "hola" }), EntityNotFoundError);
    await assert.rejects(servicio.conversar(PADRE, { conversacionId: "no-existe", mensaje: "hola" }), EntityNotFoundError);
  });

  test("instituto: busca, usa la clave en la misma pregunta y la conserva para la siguiente", async () => {
    const llm = new FakeLlmClient([
      pide("buscar_alumno", '{"texto":"lucia gomez"}'),
      pide("consultar_alumno", '{"alumno":"a1","temas":"cuotas"}', "ll2"),
      texto("Lucía G. debe noviembre."),
      pide("consultar_alumno", '{"alumno":"a1","temas":"horario"}', "ll3"),
      texto("Cursa los martes."),
    ]);
    const { repo, servicio } = armar(llm);
    const { conversacionId } = await servicio.conversar(SECRETARIA, { mensaje: "¿Lucía Gómez debe algo?" });
    // Primera vuelta: solo buscar; después de encontrarla, también las que llevan alumno.
    assert.deepEqual(llm.pedidos[0]!.herramientas.map((h) => h.nombre), ["buscar_alumno", "consultar_alumno", "info_instituto", "calendario", "cursos", "alumnos_por_curso", "alumnos_del_curso", "notas_del_curso", "asistencia_del_curso", "resumen_cobros_mes", "alumnos_con_mas_deuda", "alumnos_con_mas_faltas", "alumnos_en_alerta", "deuda_por_curso", "navegar_a", "mostrar_tutorial"]);
    assert.deepEqual(llm.pedidos[1]!.herramientas.map((h) => h.nombre), ["buscar_alumno", "consultar_alumno", "info_instituto", "calendario", "cursos", "alumnos_por_curso", "alumnos_del_curso", "notas_del_curso", "asistencia_del_curso", "resumen_cobros_mes", "alumnos_con_mas_deuda", "alumnos_con_mas_faltas", "alumnos_en_alerta", "deuda_por_curso", "navegar_a", "abrir_legajo", "mostrar_tutorial"]);
    assert.deepEqual(repo.conversaciones.get(conversacionId)!.claves, [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }]);

    const r = await servicio.conversar(SECRETARIA, { conversacionId, mensaje: "¿Y qué días cursa?" });
    assert.equal(r.respuesta, "Cursa los martes.");
    const pedido = llm.pedidos[3]!;
    assert.deepEqual((pedido.herramientas[1]!.parametros as { properties: { alumno: { description: string } } }).properties.alumno.description, "Clave (a1) o nombre del alumno");
    // El historial: solo textos (pregunta y respuesta anteriores), nunca resultados de herramientas.
    assert.deepEqual(pedido.mensajes.slice(2), [
      { rol: "usuario", texto: "¿Lucía Gómez debe algo?" },
      { rol: "asistente", texto: "Lucía G. debe noviembre." },
      { rol: "usuario", texto: "¿Y qué días cursa?" },
    ]);
    assert.deepEqual(repo.usos.map((u) => [u.herramienta, u.resultado]), [["buscar_alumno", "ok"], ["consultar_alumno", "ok"], ["consultar_alumno", "ok"]]);
  });

  test("un responsable nunca recibe claves de otros alumnos aunque la conversación las tuviera", async () => {
    const llm = new FakeLlmClient([], "f", texto("ok"));
    const { repo, servicio } = armar(llm);
    const { conversacionId } = await servicio.conversar(PADRE, { mensaje: "hola" });
    await repo.guardarClaves(conversacionId, [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }]);
    await servicio.conversar(PADRE, { conversacionId, mensaje: "hola" });
    assert.doesNotMatch(JSON.stringify(llm.pedidos[1]!.mensajes), /Lucía/);
  });
});

describe("AgenteService: verificador de respuestas y herramienta obligatoria", () => {
  test("temperatura baja en cada pedido", async () => {
    const llm = new FakeLlmClient([texto("¡Hola!")]);
    await armar(llm).servicio.conversar(PADRE, { mensaje: "hola" });
    assert.equal(llm.pedidos[0]!.opciones?.temperatura, 0.1);
  });

  test("un dato inventado se descarta, queda auditado y responde el siguiente eslabón", async () => {
    // El caso real de qwen: horario y aula sin consultar nada.
    const qwen = new FakeLlmClient([pide("mis_alumnos", "{}"), texto("Sofía cursa de 19:00 a 20:00 en el aula 3.")], "groq/qwen");
    const oss = new FakeLlmClient([pide("horario_del_alumno", '{"alumno":"a1"}'), texto("Sofía cursa los martes de 17:00 a 18:30 en el Aula 2.")], "groq/oss");
    const { repo, servicio } = armar(new FallbackLlmClient([qwen, oss]));
    const r = await servicio.conversar(PADRE, { mensaje: "¿A qué hora tiene clase Sofía?" });
    assert.equal(r.respuesta, "Sofía cursa los martes de 17:00 a 18:30 en el Aula 2.");
    assert.deepEqual(repo.usos.map((u) => [u.herramienta, u.resultado]), [["mis_alumnos", "ok"], [HERRAMIENTA_VERIFICADOR, "descartado"], ["horario_del_alumno", "ok"]]);
    assert.deepEqual(repo.usos[1]!.argumentos, { modelo: "groq/qwen", datos: ["hora", "aula"] });
    // La respuesta descartada no queda en la conversación.
    assert.deepEqual(repo.mensajes.map((m) => m.texto), ["¿A qué hora tiene clase Sofía?", "Sofía cursa los martes de 17:00 a 18:30 en el Aula 2."]);
    // El intento nuevo sigue desde lo ya consultado (el resultado de mis_alumnos) y sin el texto descartado.
    assert.equal(oss.pedidos[0]!.mensajes.at(-1)!.rol, "herramienta");
    assert.equal(oss.pedidos[0]!.mensajes.some((m) => (m.texto ?? "").includes("19:00")), false);
  });

  test("tras un descarte, el siguiente eslabón no repite las herramientas: sigue desde los resultados y responde en una llamada", async () => {
    const qwen = new FakeLlmClient([pide("horario_del_alumno", '{"alumno":"a1"}'), texto("Sofía cursa de 19:00 a 20:00 en el aula 3.")], "groq/qwen");
    const oss = new FakeLlmClient([texto("Sofía cursa los martes de 17:00 a 18:30 en el Aula 2.")], "groq/oss");
    const { repo, servicio } = armar(new FallbackLlmClient([qwen, oss]));
    const r = await servicio.conversar(PADRE, { mensaje: "¿A qué hora tiene clase Sofía?" });
    assert.equal(r.respuesta, "Sofía cursa los martes de 17:00 a 18:30 en el Aula 2.");
    // La herramienta se ejecutó una sola vez y el segundo eslabón hizo una sola llamada, con el resultado ya en sus mensajes.
    assert.deepEqual(repo.usos.map((u) => [u.herramienta, u.resultado]), [["horario_del_alumno", "ok"], [HERRAMIENTA_VERIFICADOR, "descartado"]]);
    assert.equal(oss.pedidos.length, 1);
    const m = oss.pedidos[0]!.mensajes;
    assert.ok(m.some((x) => x.rol === "herramienta" && /17:00/.test(x.contenido ?? "")));
    assert.ok(m.some((x) => x.rol === "asistente" && (x.llamadas ?? []).length > 0));
    assert.equal(m.some((x) => (x.texto ?? "").includes("19:00")), false);
  });

  test("todos inventan: no pudo, con un descarte auditado por eslabón", async () => {
    const inventa = (n: string) => new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a1"}'), texto("Debe $99.999.")], n);
    const { repo, servicio } = armar(new FallbackLlmClient([inventa("a"), inventa("b")]));
    const r = await servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.equal(r.respuesta, TEXTO_NO_PUDE);
    assert.deepEqual(repo.usos.filter((u) => u.resultado === "descartado").map((u) => u.argumentos.modelo), ["a", "b"]);
  });

  test("lo que vino de la herramienta pasa, aunque esté redactado distinto", async () => {
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a1"}'), texto("Tenés una cuota vencida: noviembre, **$ 25000**, venció el 10 de noviembre.")]);
    const { repo, servicio } = armar(llm);
    assert.match((await servicio.conversar(PADRE, { mensaje: "¿Debo algo?" })).respuesta, /vencida/);
    assert.equal(repo.usos.some((u) => u.resultado === "descartado"), false);
  });

  test("pregunta sobre un alumno respondida sin herramientas: una vez se le indica consultar una", async () => {
    const llm = new FakeLlmClient([texto("No debés nada."), pide("cuotas_del_alumno", '{"alumno":"a1"}'), texto("Debés noviembre.")]);
    const r = await armar(llm).servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.equal(r.respuesta, "Debés noviembre.");
    assert.deepEqual(llm.pedidos.map(conIndicacion), [false, true, true]);
    assert.ok(llm.pedidos.every((p) => !("tool_choice" in (p.opciones ?? {})) && !("herramientaObligatoria" in (p.opciones ?? {}))));
  });

  test("un saludo no obliga a usar herramientas", async () => {
    const llm = new FakeLlmClient([texto("¡Hola! ¿En qué te ayudo?")]);
    assert.equal((await armar(llm).servicio.conversar(PADRE, { mensaje: "Hola, buen día" })).respuesta, "¡Hola! ¿En qué te ayudo?");
    assert.equal(llm.pedidos.length, 1);
  });
});

describe("navegación (Fase 3)", () => {
  const rutaDe = (r: { acciones: unknown[] }) => JSON.stringify(r.acciones);

  test("navegar_a: la ruta sale de la lista del rol y el modelo no la ve", async () => {
    const llm = new FakeLlmClient([pide("navegar_a", '{"destino":"cuotas"}'), texto("Te llevo a las cuotas.")]);
    const { repo, servicio } = armar(llm);
    const r = await servicio.conversar(PADRE, { mensaje: "Llevame a las cuotas" });
    assert.equal(rutaDe(r), '[{"type":"navigate","path":"/mis-hijos/cuotas"}]');
    // Lo que vuelve al modelo es solo "listo": ni la ruta ni nada más.
    assert.deepEqual(llm.pedidos[1]!.mensajes.at(-1), { rol: "herramienta", llamadaId: "ll1", contenido: '{"listo":true}' });
    assert.deepEqual(repo.usos.map((u) => [u.herramienta, u.resultado, u.argumentos]), [["navegar_a", "ok", { destino: "cuotas" }]]);
  });

  test("mostrar_tutorial: el id sale de la lista del rol, la acción es un tutorial y el texto es el fijo del catálogo (sin otra llamada al modelo)", async () => {
    const llm = new FakeLlmClient([pide("mostrar_tutorial", '{"tutorial":"ver-cuotas"}')]);
    const { repo, servicio } = armar(llm);
    const r = await servicio.conversar(PADRE, { mensaje: "¿Cómo veo las cuotas?" });
    assert.equal(rutaDe(r), '[{"type":"tutorial","id":"ver-cuotas"}]');
    assert.equal(llm.pedidos.length, 1);
    assert.equal(r.respuesta, `Te abrí el tutorial «Ver las cuotas». En resumen: ${EXPLICACIONES_DE_TUTORIALES["ver-cuotas"]!.enElChat}`);
    assert.deepEqual(repo.usos.map((u) => [u.herramienta, u.resultado, u.argumentos]), [["mostrar_tutorial", "ok", { tutorial: "ver-cuotas" }]]);
  });

  test("mostrar_tutorial: el enum es el del rol y un tutorial de otro rol (o la bienvenida) se rechaza sin acción", async () => {
    const llm = new FakeLlmClient([texto("Hola.")]);
    await armar(llm).servicio.conversar(PADRE, { mensaje: "Hola" });
    const enumDelPadre = (llm.pedidos[0]!.herramientas.find((h) => h.nombre === "mostrar_tutorial")!.parametros as { properties: { tutorial: { enum: string[] } } }).properties.tutorial.enum;
    assert.deepEqual(enumDelPadre, ["ver-cuotas", "ver-notas", "escribir-administracion", "datos-personales"]);
    for (const [quien, id] of [[PADRE, "registrar-pago"], [SECRETARIA, "configurar-cuota"], [PADRE, "bienvenida-padre"]] as const) {
      const llm2 = new FakeLlmClient([pide("mostrar_tutorial", JSON.stringify({ tutorial: id })), texto("No tengo ese tutorial.")]);
      const { repo, servicio } = armar(llm2);
      const r = await servicio.conversar(quien, { mensaje: "Mostrame" });
      assert.deepEqual(r.acciones, [], id);
      assert.equal(repo.usos[0]!.resultado, "error", id);
    }
  });

  test("el enum de destinos es el del rol que pregunta", async () => {
    const llm = new FakeLlmClient([texto("Hola.")]);
    await armar(llm).servicio.conversar(PADRE, { mensaje: "Hola" });
    const enumDelPadre = ((llm.pedidos[0]!.herramientas.find((h) => h.nombre === "navegar_a")!.parametros as { properties: { destino: { enum: string[] } } }).properties.destino.enum);
    assert.deepEqual(enumDelPadre, ["inicio", "notas", "asistencia", "cuotas", "documentacion", "datos", "chat", "notificaciones", "mi_cuenta"]);
    const llm2 = new FakeLlmClient([texto("Hola.")]);
    await armar(llm2).servicio.conversar(SECRETARIA, { mensaje: "Hola" });
    const enumDeSecretaria = ((llm2.pedidos[0]!.herramientas.find((h) => h.nombre === "navegar_a")!.parametros as { properties: { destino: { enum: string[] } } }).properties.destino.enum);
    assert.ok(!enumDeSecretaria.includes("usuarios") && !enumDeSecretaria.includes("configuracion") && enumDeSecretaria.includes("alumnos"));
  });

  test("un destino de otro rol se rechaza y no llega ninguna acción", async () => {
    for (const [quien, destino] of [[PADRE, "usuarios"], [SECRETARIA, "configuracion"], [PADRE, "legajo"]] as const) {
      const llm = new FakeLlmClient([pide("navegar_a", JSON.stringify({ destino })), texto("No puedo llevarte ahí.")]);
      const { repo, servicio } = armar(llm);
      const r = await servicio.conversar(quien, { mensaje: "Llevame" });
      assert.deepEqual(r.acciones, [], destino);
      assert.equal(repo.usos[0]!.resultado, "error", destino);
    }
  });

  test("abrir_legajo: solo con un alumno buscado en esa conversación; el padre no la tiene", async () => {
    const llm = new FakeLlmClient([pide("buscar_alumno", '{"texto":"Gómez"}', "l1"), pide("abrir_legajo", '{"alumno":"a1"}', "l2"), texto("Abro el legajo de Lucía.")]);
    const { servicio } = armar(llm);
    const r = await servicio.conversar(SECRETARIA, { mensaje: "Abrí el legajo de Lucía Gómez" });
    assert.equal(rutaDe(r), '[{"type":"navigate","path":"/alumnos/al-ajeno"}]');
    // Una clave que no se buscó (o un padre pidiéndola) se deniega: nunca se llega a un id ajeno.
    const ajeno = new FakeLlmClient([pide("abrir_legajo", '{"alumno":"a9"}'), texto("No pude.")]);
    const { servicio: s2 } = armar(ajeno);
    assert.deepEqual((await s2.conversar(SECRETARIA, { mensaje: "Abrí a9" })).acciones, []);
    const delPadre = new FakeLlmClient([pide("abrir_legajo", '{"alumno":"a1"}'), texto("No puedo.")]);
    const { repo: r3, servicio: s3 } = armar(delPadre);
    assert.deepEqual((await s3.conversar(PADRE, { mensaje: "Abrí el legajo" })).acciones, []);
    assert.equal(r3.usos[0]!.resultado, "denegado");
  });

  test("por WhatsApp no hay navegación", async () => {
    const llm = new FakeLlmClient([texto("Hola.")]);
    await armar(llm).servicio.conversar({ ...PADRE, canal: "whatsapp" }, { mensaje: "Hola" });
    assert.ok(!llm.pedidos[0]!.herramientas.some((h) => h.nombre === "navegar_a" || h.nombre === "abrir_legajo"));
  });
});

// ── Correcciones de la prueba en el navegador (2026-12-14) ───────────────────────────────────────────────────────────────
const FAMILIA = [
  { id: "al-luna", nombre: "Lunaav", apellido: "P", estado: "activo", padreId: "pa-3", cursoId: "cu-kids" },
  { id: "al-tomas", nombre: "Tomasav", apellido: "P", estado: "activo", padreId: "pa-3", cursoId: "cu-kids" },
] as AlumnoParaAgente[];
const LECTURAS_FAMILIA: LecturasDelAgente = {
  ...LECTURAS,
  alumnosDelResponsable: async (p) => (p === "pa-3" ? FAMILIA : []),
  alumno: async (id) => FAMILIA.find((a) => a.id === id) ?? null,
  cuotas: async (alumnoId) =>
    alumnoId === "al-tomas"
      ? [
          { mes: 10, anio: 2026, estado: "vencida", montoFinal: 50000, vencimiento: new Date(Date.UTC(2026, 9, 10)) },
          { mes: 11, anio: 2026, estado: "vencida", montoFinal: 50000, vencimiento: new Date(Date.UTC(2026, 10, 10)) },
        ]
      : [{ mes: 12, anio: 2026, estado: "pendiente", montoFinal: 50000, vencimiento: new Date(Date.UTC(2026, 11, 28)) }],
};
const PADRE_DOS: QuienPregunta = { canal: "web", rol: "padre", usuarioId: "us-3", padreId: "pa-3" };

function armarCon(lecturas: LecturasDelAgente, llm: LlmClient | null, opciones = {}) {
  const repo = new RepoEnMemoria();
  let n = 0;
  return { repo, servicio: new AgenteService(llm, repo, lecturas, undefined, { ahora: () => AHORA, nuevoId: () => `id-${++n}`, ...opciones }) };
}

describe("AgenteService: control de calidad del texto", () => {
  const degenerada = "Tomasás -  … ... ... ...\n\n¡ … …… ...\n\nThe answer should be: ... Sorry, ...........\n\nIt looks … ... Apology…………";

  test("una respuesta descontrolada se descarta y se le pregunta al siguiente modelo, con su modelo y tokens en la auditoría", async () => {
    const a = new FakeLlmClient([{ ...texto(degenerada, "gpt"), uso: { entrada: 900, salida: 1000 } }], "groq/a");
    const b = new FakeLlmClient([texto("Hola, ¿en qué te ayudo?", "qwen")], "groq/b");
    const { repo, servicio } = armarCon(LECTURAS_FAMILIA, new FallbackLlmClient([a, b]));
    const r = await servicio.conversar(PADRE_DOS, { mensaje: "hola" });
    assert.equal(r.respuesta, "Hola, ¿en qué te ayudo?");
    const uso = repo.usos.find((u) => u.herramienta === HERRAMIENTA_CALIDAD)!;
    assert.equal(uso.resultado, "descartado");
    assert.deepEqual({ modelo: uso.argumentos.modelo, tokensDeSalida: uso.argumentos.tokensDeSalida }, { modelo: "groq/a", tokensDeSalida: 1000 });
    assert.doesNotMatch(JSON.stringify(uso), /Tomasás|answer/);
  });

  test("si todos los modelos devuelven basura, no se le muestra nada de eso a la familia", async () => {
    const llm = new FakeLlmClient([], "x", texto(degenerada));
    const { servicio } = armarCon(LECTURAS_FAMILIA, llm);
    const r = await servicio.conversar(PADRE_DOS, { mensaje: "hola" });
    assert.equal(r.respuesta, TEXTO_NO_PUDE);
  });

  test("una respuesta cortada por el tope de tokens y larga se descarta; una corta que llegó justo al tope sirve", async () => {
    const larga = `${"Tomasav debe una cuota pendiente de diciembre y otra de noviembre, ".repeat(8)}`;
    const llm = new FakeLlmClient([{ ...texto(larga), fin: "largo" }, { ...texto("Hola."), fin: "largo" }], "x");
    const { servicio } = armarCon(LECTURAS_FAMILIA, new FallbackLlmClient([llm, new FakeLlmClient([texto("Hola, ¿en qué te ayudo?")], "y")]));
    assert.equal((await servicio.conversar(PADRE_DOS, { mensaje: "hola" })).respuesta, "Hola, ¿en qué te ayudo?");
  });

  test("el tope de tokens de salida pedido es 300", async () => {
    const llm = new FakeLlmClient([texto("Hola.")]);
    await armarCon(LECTURAS_FAMILIA, llm).servicio.conversar(PADRE_DOS, { mensaje: "hola" });
    assert.equal(llm.pedidos[0]!.opciones?.maxTokens, 500);
  });
});

describe("AgenteService: un responsable con varios hijos", () => {
  test('"¿cuánto debo?" sin nombrar a nadie consulta a todos los hijos y la respuesta sale separada por hijo', async () => {
    const llm = new FakeLlmClient([
      pide("cuotas_del_alumno", '{"alumno":"todos"}'),
      texto("Tomasav debe 2 cuotas vencidas: $100.000. Lunaav no tiene cuotas vencidas; tiene una pendiente de $50.000."),
    ]);
    const { repo, servicio } = armarCon(LECTURAS_FAMILIA, llm);
    const r = await servicio.conversar(PADRE_DOS, { mensaje: "¿Cuánto debo?" });
    assert.match(r.respuesta, /Tomasav debe 2 cuotas vencidas/);
    // La herramienta le ofrece "todos" y le devuelve una entrada por hijo, con su nombre.
    const def = llm.pedidos[0]!.herramientas.find((h) => h.nombre === "cuotas_del_alumno")!;
    assert.deepEqual((def.parametros as { properties: { alumno: { enum: string[] } } }).properties.alumno.enum, ["a1", "a2", "todos"]);
    const devuelto = JSON.parse((llm.pedidos[1]!.mensajes.at(-1) as { contenido: string }).contenido);
    assert.equal(devuelto.cantidadAlumnos, 2);
    assert.deepEqual(devuelto.porAlumno.map((x: { nombre: string; cantidadVencidas: number }) => [x.nombre, x.cantidadVencidas]), [["Lunaav", 0], ["Tomasav", 2]]);
    assert.deepEqual(repo.usos.map((u) => [u.herramienta, u.argumentos, u.resultado]), [["cuotas_del_alumno", { alumno: "todos" }, "ok"]]);
    // El prompt le indica no preguntar de cuál hijo.
    assert.match((llm.pedidos[0]!.mensajes[0] as { texto: string }).texto, /alumno "todos" en vez de preguntar/);
  });

  test('con un solo hijo no se ofrece "todos", y "todos" pedido igual se deniega', async () => {
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"todos"}'), texto("Sofía debe $25.000.")]);
    const { repo, servicio } = armar(llm);
    await servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    const def = llm.pedidos[0]!.herramientas.find((h) => h.nombre === "cuotas_del_alumno")!;
    assert.deepEqual((def.parametros as { properties: { alumno: { enum: string[] } } }).properties.alumno.enum, ["a1"]);
    assert.equal(repo.usos[0]!.resultado, "denegado");
  });

  test('"todos" nunca se acepta para administración o secretaría (sus claves son las de una búsqueda)', async () => {
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"todos"}'), texto("No pude.")]);
    const { repo, servicio } = armar(llm);
    await servicio.conversar(SECRETARIA, { mensaje: "cuotas" });
    assert.equal(repo.usos[0]!.resultado, "denegado");
  });

  test("los nombres de los hijos salen tal cual (sin tildes agregadas ni espacios de más)", async () => {
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"todos"}'), texto("Tomásav debe 2 cuotas vencidas ($100.000) y Luna av tiene una pendiente de $50.000.")]);
    const r = await armarCon(LECTURAS_FAMILIA, llm).servicio.conversar(PADRE_DOS, { mensaje: "¿Cuánto debo?" });
    assert.equal(r.respuesta, "Tomasav debe 2 cuotas vencidas ($100.000) y Lunaav tiene una pendiente de $50.000.");
  });
});

describe("AgenteService: cuando no se puede responder", () => {
  test("si todos los modelos rechazan el pedido (400), la familia lee un rechazo claro, no una caída; queda en la auditoría", async () => {
    const rechazo = () => new LlmNoDisponibleError("pedido", "pedido rechazado (400)");
    const llm = new FallbackLlmClient([new FakeLlmClient([rechazo()], "a"), new FakeLlmClient([rechazo()], "b")]);
    const { repo, servicio } = armarCon(LECTURAS_FAMILIA, llm);
    const r = await servicio.conversar(PADRE_DOS, { mensaje: "¿Cuál es el DNI de Tomasav?" });
    assert.equal(r.respuesta, TEXTO_NO_PUDE);
    assert.deepEqual(repo.usos.map((u) => [u.herramienta, u.argumentos.motivo]), [[HERRAMIENTA_CADENA, "pedido"]]);
    assert.equal(repo.mensajes.at(-1)!.modelo, null);
  });

  test("si un modelo rechaza el pedido y otro lo contesta, se usa el que contesta", async () => {
    const llm = new FallbackLlmClient([new FakeLlmClient([new LlmNoDisponibleError("pedido", "400")], "a"), new FakeLlmClient([texto("No puedo darte esa información.")], "b")]);
    assert.equal((await armarCon(LECTURAS_FAMILIA, llm).servicio.conversar(PADRE_DOS, { mensaje: "¿Cuánto debe Martina Gómez?" })).respuesta, "No puedo darte esa información.");
  });

  test("un límite o una caída de todos los proveedores dice «muchas consultas» (y queda registrado)", async () => {
    const llm = new FallbackLlmClient([new FakeLlmClient([new LlmNoDisponibleError("limite", "429")], "a")]);
    const { repo, servicio } = armarCon(LECTURAS_FAMILIA, llm);
    assert.equal((await servicio.conversar(PADRE_DOS, { mensaje: "hola" })).respuesta, TEXTO_MUCHAS_CONSULTAS);
    assert.equal(repo.usos[0]!.herramienta, HERRAMIENTA_CADENA);
    assert.equal(repo.usos[0]!.argumentos.motivo, "limite");
  });
});

describe("AgenteService: respuestas legítimas de un instituto de inglés", () => {
  const CURSO_KIDS: CursoParaAgente = { id: "cu-kids", nombre: "Kids", nivel: "Kids", aula: "Aula 2", horarios: [{ diaSemana: "martes", horaInicio: "17:00", horaFin: "18:30" }] };
  const NOMBRES = ["Sofía", "Mateo", "Lucía", "Tomás", "Martina", "Joaquín", "Valentina", "Benjamín", "Camila", "Santiago"];
  const CHICOS = Array.from({ length: 20 }, (_, i) => ({ id: `al-${i}`, nombre: `${NOMBRES[i % 10]}${String.fromCharCode(97 + Math.floor(i / 10), 97 + (i % 10))}`, apellido: "Pérez", estado: "activo" as const, cursoId: "cu-kids" }));
  const LECT: LecturasDelAgente = { ...LECTURAS, cursosDelCicloActivo: async () => [CURSO_KIDS], alumnosDelCurso: async () => CHICOS };
  const lista = CHICOS.map((c) => `${c.nombre} P.`).join(", ");

  test('un curso que se llama "Kids" y un nivel en inglés no descartan la respuesta', async () => {
    const llm = new FakeLlmClient([pide("alumnos_del_curso", '{"curso":"Kids"}'), texto("El curso Kids (nivel Kids, Teens y Adults aparte) tiene 20 alumnos.")]);
    const { repo, servicio } = armarCon(LECT, llm);
    const r = await servicio.conversar(SECRETARIA, { mensaje: "¿Cuántos alumnos tiene Kids?" });
    assert.equal(r.respuesta, "El curso Kids (nivel Kids, Teens y Adults aparte) tiene 20 alumnos.");
    assert.equal(repo.usos.some((u) => u.herramienta === HERRAMIENTA_CALIDAD), false);
  });

  test("la lista de 20 chicos de un curso se entrega completa en la web (no termina en «no disponible» ni «no pude»)", async () => {
    const llm = new FakeLlmClient([pide("alumnos_del_curso", '{"curso":"Kids"}'), texto(`Los alumnos de Kids son: ${lista}.`)]);
    const { servicio } = armarCon(LECT, llm);
    const r = await servicio.conversar(SECRETARIA, { mensaje: "Alumnos de Kids" });
    assert.equal(r.respuesta, `Los alumnos de Kids son: ${lista}.`);
  });

  test("los nombres solo se corrigen si una herramienta los devolvió en esta pregunta", async () => {
    // Lunaav es hijo del responsable, pero esta pregunta solo consultó a Tomasav: «Luna av» queda como lo escribió el modelo.
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a2"}'), texto("Tomásav no debe nada y Luna av tampoco. Kids está al día.")]);
    const r = await armarCon(LECTURAS_FAMILIA, llm).servicio.conversar(PADRE_DOS, { mensaje: "¿Debe algo Tomasav?" });
    assert.equal(r.respuesta, "Tomasav no debe nada y Luna av tampoco. Kids está al día.");
  });
});

describe("AgenteService: una negativa no se fuerza a consultar", () => {
  test('"No puedo darte esa información" a una pregunta sobre otra persona se entrega tal cual (sin tool_choice obligatorio)', async () => {
    const llm = new FakeLlmClient([texto(TEXTO_NO_PUEDO)]);
    const r = await armarCon(LECTURAS_FAMILIA, llm).servicio.conversar(PADRE_DOS, { mensaje: "¿Cuánto debe Martina Gómez?" });
    assert.equal(r.respuesta, TEXTO_NO_PUEDO);
    assert.equal(llm.pedidos.length, 1);
    assert.equal(conIndicacion(llm.pedidos[0]!), false);
  });
});

describe("AgenteService: el personal que se rinde antes de buscar", () => {
  const PROFESOR: QuienPregunta = { canal: "telegram", rol: "profesor", usuarioId: "us-5", profesorId: "pr-1" };
  const L = { ...LECTURAS, cursosDelProfesor: async () => [{ id: "cu-kids", nombre: "Kids 2", nivel: "Kids", aula: "Aula 2", horarios: [] }] };

  test("el contexto del profesor trae sus cursos (si falla la lectura se omite la línea); el de secretaría y el de un padre, no", async () => {
    const contexto = (llm: FakeLlmClient) => JSON.stringify(llm.pedidos[0]!.mensajes.filter((m) => m.rol === "sistema")[1]);
    const llm = new FakeLlmClient([texto("Hola.")]);
    await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje: "hola" });
    assert.match(contexto(llm), /Tus cursos: Kids 2\./);
    const llmFalla = new FakeLlmClient([texto("Hola.")]);
    await armarCon({ ...L, cursosDelProfesor: async () => { throw new Error("falló"); } }, llmFalla).servicio.conversar(PROFESOR, { mensaje: "hola" });
    assert.doesNotMatch(contexto(llmFalla), /Tus cursos/);
    const llmSecre = new FakeLlmClient([texto("Hola.")]);
    await armarCon(L, llmSecre).servicio.conversar(SECRETARIA, { mensaje: "hola" });
    assert.doesNotMatch(contexto(llmSecre), /Tus cursos/);
    assert.match(promptDelSistema("profesor", "telegram"), /un solo curso: ese es el curso de la pregunta y no preguntes cuál/);
  });

  test('un "No puedo darte esa información" sin haber buscado se fuerza a buscar al alumno nombrado, una sola vez', async () => {
    const llm = new FakeLlmClient([texto(TEXTO_NO_PUEDO), pide("buscar_alumno", '{"texto":"sofia"}'), texto("Sofía está en Kids 2.")]);
    const r = await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje: "como esta sofia?" });
    assert.equal(r.respuesta, "Sofía está en Kids 2.");
    assert.equal(conIndicacion(llm.pedidos[1]!), true);
    // Una vez: si vuelve a negarse, no se insiste.
    const llm2 = new FakeLlmClient([texto(TEXTO_NO_PUEDO), texto(TEXTO_NO_PUEDO)]);
    // Y un «No puedo darte esa información.» pelado, sin dato personal ni permiso negado por una herramienta, no se le entrega al personal:
    // se le dice que no se pudo responder.
    assert.equal((await armarCon(L, llm2).servicio.conversar(PROFESOR, { mensaje: "como esta sofia?" })).respuesta, TEXTO_NO_PUDE);
    assert.equal(llm2.pedidos.length, 2);
  });

  test("«cómo está/anda/le va» + un nombre se busca al alumno aunque el modelo lo conteste como saludo (sin importar mayúsculas ni tildes)", async () => {
    for (const mensaje of ["Como esta tomas?", "cómo está Tomás", "COMO ANDA sofia", "y como le va a Sofía?", "como le va sofia"]) {
      const llm = new FakeLlmClient([texto("Todo bien por acá, ¿y vos?"), pide("buscar_alumno", '{"texto":"sofia"}'), texto("Sofía está en Kids 2.")]);
      const r = await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje });
      assert.equal(r.respuesta, "Sofía está en Kids 2.", mensaje);
      assert.equal(conIndicacion(llm.pedidos[1]!), true, mensaje);
    }
    // Un saludo de verdad no busca a nadie.
    for (const mensaje of ["Hola, cómo estás?", "como esta todo hoy?", "cómo andás vos"]) {
      const llm = new FakeLlmClient([texto("Todo bien por acá.")]);
      const r = await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje });
      assert.equal(r.respuesta, "Todo bien por acá.", mensaje);
      assert.equal(llm.pedidos.length, 1, mensaje);
    }
    // El profesor no ve cuotas: su regla no las pide (y le dice que no las mencione); la secretaría sí.
    assert.match(promptDelSistema("profesor", "telegram"), /Cómo está.{1,3} \+ un nombre: consultar_alumno con temas asistencia y notas \(las cuotas no las ves: no las menciones\)/);
    assert.match(promptDelSistema("secretario", "telegram"), /Cómo está.{1,3} \+ un nombre: consultar_alumno con temas cuotas, asistencia y notas/);
  });

  test("la negativa larga («No puedo darte esa información; ese dato no lo podés consultar por acá…») sin haber consultado también se fuerza a consultar", async () => {
    for (const mensaje of ["¿Cómo le fue a Tomás en el Unit 4 Test?", "Mock exam de Teens, A2."]) {
      const llm = new FakeLlmClient([texto("No puedo darte esa información; ese dato no lo podés consultar por acá, mirá la app."), pide("buscar_alumno", '{"texto":"sofia"}'), texto("Sofía está en Kids 2.")]);
      const r = await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje });
      assert.equal(r.respuesta, "Sofía está en Kids 2.", mensaje);
      assert.equal(conIndicacion(llm.pedidos[1]!), true, mensaje);
    }
    // «Cómo le fue a X» es una consulta sobre X aunque el modelo conteste otra cosa.
    const llm = new FakeLlmClient([texto("¡Muy bien!"), pide("buscar_alumno", '{"texto":"sofia"}'), texto("Sofía sacó 8 en Unit 3 test.")]);
    await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje: "¿Cómo le fue a Sofía en el Unit 4 Test?" });
    assert.equal(conIndicacion(llm.pedidos[1]!), true);
  });

  test("«no tengo una herramienta…» y variantes sin haber consultado también se fuerzan a consultar (mock exam de Tins, A2)", async () => {
    const rendiciones = [
      "Lo siento, pero no tengo una herramienta para proporcionar un mock exam de Tins nivel A2. No puedo ayudar con eso.",
      "No cuento con una herramienta para eso.",
      "No tengo acceso a una herramienta que lo consulte.",
      "No dispongo de ninguna herramienta para ese dato.",
      "Lo lamento, no puedo ayudar con eso.",
    ];
    for (const rendicion of rendiciones) {
      assert.equal(esNegativa(rendicion), true, rendicion);
      const llm = new FakeLlmClient([texto(rendicion), pide("buscar_alumno", '{"texto":"Tins A2"}'), texto("¿Te referís al curso Teens A2? ¿Qué querés saber?")]);
      const r = await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje: "Mock exam de Tins, A2." });
      assert.equal(r.respuesta, "¿Te referís al curso Teens A2? ¿Qué querés saber?", rendicion);
      assert.equal(conIndicacion(llm.pedidos[1]!), true, rendicion);
    }
    assert.equal(esNegativa("Sofía tiene una herramienta nueva en clase."), false);
    for (const rol of ["profesor", "secretario", "admin"] as const) assert.match(promptDelSistema(rol, "telegram"), /suena mal oído[^.]*buscalo igual: la herramienta propone el parecido/);
  });

  test("la indicación de consultar no restringe las herramientas ni fuerza tool_choice: el personal las sigue teniendo todas", async () => {
    const llm = new FakeLlmClient([texto("No tengo una herramienta para consultar mock exams."), pide("buscar_alumno", '{"texto":"Tins Adults"}'), texto("¿Te referís al curso Teens A2? ¿Qué querés saber?")]);
    await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje: "No dije Tins, dije mock exam de Tins, Adults" });
    const nombres = (i: number) => llm.pedidos[i]!.herramientas.map((h) => h.nombre);
    assert.equal(conIndicacion(llm.pedidos[1]!), true);
    assert.deepEqual(nombres(1), nombres(0));
    assert.deepEqual(nombres(2), nombres(0));
    assert.ok(nombres(0).length > 2);
    assert.ok(llm.pedidos.every((p) => !("herramientaObligatoria" in (p.opciones ?? {}))));
    // Segunda pregunta del modelo con el mensaje de indicación (una sola vez): si vuelve a contestar texto, se usa ese texto.
    const llm2 = new FakeLlmClient([texto("¿De qué alumno o curso hablás?"), texto("¿Me decís el nombre del alumno?")]);
    const r2 = await armarCon(L, llm2).servicio.conversar(PROFESOR, { mensaje: "como esta sofia?" });
    assert.equal(r2.respuesta, "¿Me decís el nombre del alumno?");
    assert.equal(llm2.pedidos.length, 2);
    assert.equal(llm2.pedidos[1]!.mensajes.filter((m) => m.rol === "sistema" && /Todavía no consultaste ninguna herramienta/.test(m.texto ?? "")).length, 1);
  });

  test("el prompt del personal: evaluación inexistente = «no hay una nota registrada»; pedido vago = preguntar; «no lo podés consultar» solo con permiso negado", () => {
    for (const rol of ["profesor", "secretario", "admin"] as const) {
      const p = promptDelSistema(rol, "telegram");
      assert.match(p, /No hay una nota registrada de esa evaluación para ese alumno/);
      assert.match(p, /preguntá en una oración qué necesita/);
      assert.match(p, /solo para cuando una herramienta te lo negó/);
      assert.doesNotMatch(p, /no lo podés consultar por acá/);
    }
  });

  test("un dato personal sí se niega sin forzar nada", async () => {
    const llm = new FakeLlmClient([texto(TEXTO_NO_PUEDO)]);
    const r = await armarCon(L, llm).servicio.conversar(PROFESOR, { mensaje: "dame el DNI de Sofía" });
    assert.equal(r.respuesta, TEXTO_NO_PUEDO);
    assert.equal(llm.pedidos.length, 1);
  });

  test("el pedido le muestra los alumnos ya buscados en la conversación (para «¿y sus notas?») y el prompt no le pide negarse ante un nombre", async () => {
    const llm = new FakeLlmClient([pide("buscar_alumno", '{"texto":"sofia"}'), texto("Encontré a Sofía."), pide("notas_del_alumno", '{"alumno":"a1"}', "ll2"), texto("Sin notas todavía.")]);
    const { servicio } = armarCon(L, llm);
    const a = await servicio.conversar({ ...SECRETARIA, canal: "telegram" }, { mensaje: "buscame a sofia" });
    await servicio.conversar({ ...SECRETARIA, canal: "telegram" }, { conversacionId: a.conversacionId, mensaje: "¿y sus notas?" });
    assert.match(JSON.stringify(llm.pedidos.at(-1)!.mensajes), /Alumnos de esta conversación: a1 Sofía\./);
    const prompt = promptDelSistema("profesor", "telegram");
    assert.match(prompt, /usá consultar_alumno con su nombre \(o su clave\) y todos los temas pedidos; buscar_alumno solo para listar o elegir entre varios/);
    assert.match(prompt, /un solo curso/);
    assert.match(prompt, /campo decir/);
  });
});

describe("AgenteService: retomar y reiniciar la conversación", () => {
  test("sin conversaciones no hay nada que retomar", async () => {
    assert.equal(await armar(null).servicio.ultimaConversacion(PADRE), null);
  });

  test("la última conversación de la cuenta vuelve con sus mensajes, y nunca la de otra cuenta", async () => {
    const { servicio } = armar(new FakeLlmClient([], "x", texto("Hola, ¿en qué te ayudo?")));
    const r = await servicio.conversar(PADRE, { mensaje: "hola" });
    const vuelta = await servicio.ultimaConversacion(PADRE);
    assert.equal(vuelta!.conversacionId, r.conversacionId);
    assert.deepEqual(vuelta!.mensajes, [{ autor: "usuario", texto: "hola" }, { autor: "asistente", texto: "Hola, ¿en qué te ayudo?" }]);
    assert.equal(await servicio.ultimaConversacion({ ...PADRE, usuarioId: "otro" }), null);
    assert.equal(await servicio.ultimaConversacion({ ...PADRE, rol: "profesor" }), null);
  });

  test('"Nueva conversación" abre una vacía (y apretarla dos veces no acumula), y esa es la que se retoma', async () => {
    const { servicio, repo } = armar(new FakeLlmClient([], "x", texto("Hola.")));
    const vieja = await servicio.conversar(PADRE, { mensaje: "hola" });
    const nueva = await servicio.iniciarConversacion(PADRE);
    assert.notEqual(nueva.conversacionId, vieja.conversacionId);
    assert.deepEqual(nueva.mensajes, []);
    assert.equal((await servicio.iniciarConversacion(PADRE)).conversacionId, nueva.conversacionId);
    assert.equal(repo.conversaciones.size, 2);
    assert.equal((await servicio.ultimaConversacion(PADRE))!.conversacionId, nueva.conversacionId);
  });
});

describe("AgenteService: cupo por minuto de cada modelo", () => {
  const G120 = "groq/openai/gpt-oss-120b";
  const G20 = "groq/openai/gpt-oss-20b";
  const GQ = "groq/qwen/qwen3.8-27b";
  const OR = "openrouter/meta/muse-ember-1.1:free";

  test("la ventana desliza y la cuenta es por eslabón: lo de uno no afecta a otro", () => {
    let t = 0;
    const p = new PresupuestoDeTokens(8_000, () => t);
    p.registrar(G120, 5_500);
    assert.equal(p.haceLugar(G120), false, "5.500 + 2.800 > 8.000");
    assert.equal(p.haceLugar(G20), true, "otro modelo de Groq tiene su propio cupo");
    assert.equal(p.usados(G20), 0);
    t = 59_999;
    assert.equal(p.haceLugar(G120), false);
    t = 60_000;
    assert.equal(p.haceLugar(G120), true);
    assert.equal(p.usados(G120), 0);
  });

  test("un eslabón de un proveedor sin cupo por minuto nunca se limita ni se anota", () => {
    const p = new PresupuestoDeTokens(1_000);
    p.registrar(OR, 50_000);
    assert.equal(p.haceLugar(OR), true);
    assert.equal(p.usados(OR), 0);
  });

  const conUso = (t: string, tokens: number): RespuestaLlm => ({ ...texto(t), uso: { entrada: tokens, salida: 0 } });

  test("un modelo de Groq lleno se saltea y responde el siguiente de Groq (con lugar); cada llamada anota sus tokens en su eslabón", async () => {
    const presupuesto = new PresupuestoDeTokens(8_000);
    presupuesto.registrar(G120, 6_000); // 6.000 + 2.800 > 8.000: lleno
    const g120 = new FakeLlmClient([conUso("desde 120b", 1_000)], G120);
    const g20 = new FakeLlmClient([conUso("desde 20b", 1_500)], G20);
    const { repo, servicio } = armar(new FallbackLlmClient([g120, g20]), { presupuesto });
    const r = await servicio.conversar(PADRE, { mensaje: "hola" });
    assert.equal(r.respuesta, "desde 20b");
    assert.equal(g120.pedidos.length, 0, "no se llamó al lleno");
    assert.equal(presupuesto.usados(G120), 6_000);
    assert.equal(presupuesto.usados(G20), 1_500, "los tokens van al eslabón que respondió");
    assert.ok(repo.usos.some((u) => u.herramienta === "limite_del_sistema" && u.resultado === "ok" && u.detalle === "se saltearon 1 eslabón(es) por cupo lleno"));
  });

  test("la decisión es por llamada: tras la primera, el eslabón que se llenó se saltea en la siguiente de la misma pregunta", async () => {
    const presupuesto = new PresupuestoDeTokens(8_000);
    const g120 = new FakeLlmClient([{ ...pide("cuotas_del_alumno", '{"alumno":"a1"}'), uso: { entrada: 6_000, salida: 200 } }], G120);
    const g20 = new FakeLlmClient([conUso("Sofía no debe nada.", 1_400)], G20);
    const { servicio } = armar(new FallbackLlmClient([g120, g20]), { presupuesto });
    const r = await servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.equal(r.respuesta, "Sofía no debe nada.");
    assert.equal(g120.pedidos.length, 1);
    assert.equal(presupuesto.usados(G120), 6_200);
  });

  test("todos los de Groq llenos y los demás no responden: contesta amable y audita el límite; WhatsApp no se frena", async () => {
    const presupuesto = new PresupuestoDeTokens(8_000);
    for (const e of [G120, G20, GQ]) presupuesto.registrar(e, 6_000);
    const groqs = [G120, G20, GQ].map((n) => new FakeLlmClient([conUso("desde groq", 500), conUso("desde groq", 500)], n));
    const openrouter = new FakeLlmClient([new LlmNoDisponibleError("limite", "cupo diario")], OR);
    const { repo, servicio } = armar(new FallbackLlmClient([...groqs, openrouter]), { presupuesto });
    const r = await servicio.conversar(PADRE, { conversacionId: undefined, mensaje: "otra vez" });
    assert.equal(r.respuesta, TEXTO_MUCHAS_CONSULTAS);
    assert.ok(groqs.every((g) => g.pedidos.length === 0), "no se llamó a ningún Groq");
    assert.ok(repo.usos.some((u) => u.herramienta === "limite_del_sistema" && u.resultado === "denegado" && u.detalle === "se saltearon 3 eslabón(es) por cupo lleno"));
    const wa = await servicio.conversar({ canal: "whatsapp", rol: "padre", usuarioId: null, padreId: "pa-1", telefono: "5491100000000" } as QuienPregunta, { mensaje: "hola" });
    assert.equal(wa.respuesta, "desde groq", "WhatsApp no tiene presupuesto: usa el primero como siempre");
    assert.equal(presupuesto.usados(G120), 6_000, "lo de WhatsApp no se anota");
  });

  test("sin ningún eslabón salteado por cupo, un límite de toda la cadena también dice «muchas consultas»", async () => {
    const llm = new FakeLlmClient([new LlmNoDisponibleError("limite", "429")], "groq/a");
    const { servicio } = armar(new FallbackLlmClient([llm]), { presupuesto: new PresupuestoDeTokens(8_000) });
    assert.equal((await servicio.conversar(PADRE, { mensaje: "hola" })).respuesta, TEXTO_MUCHAS_CONSULTAS);
  });
});

describe("AgenteService: herramientas de acción solo cuando se pide una acción", () => {
  const nombres = (llm: FakeLlmClient) => llm.pedidos[0]!.herramientas.map((h) => h.nombre);

  test("una consulta no recibe las proponer_*; un pedido sí", async () => {
    const consulta = new FakeLlmClient([texto("Hola, ¿en qué te ayudo?")]);
    await armar(consulta).servicio.conversar(PADRE, { mensaje: "¿qué día es hoy?" });
    assert.ok(!nombres(consulta).some((n) => n.startsWith("proponer_")));
    assert.ok(nombres(consulta).includes("cuotas_del_alumno"));

    // El pedido contestado sin llamar a ninguna herramienta se repite una vez (ver «una acción pedida…»): por eso el guion trae dos respuestas.
    const pedido = new FakeLlmClient([texto("Hola, ¿en qué te ayudo?"), texto("Hola, ¿en qué te ayudo?")]);
    await armar(pedido).servicio.conversar(PADRE, { mensaje: "mandale un mensaje al instituto: hoy no voy" });
    assert.ok(nombres(pedido).includes("proponer_mensaje_al_instituto"));
  });

  test("un seguimiento («nadia sosa») conserva las acciones si el pedido venía antes", async () => {
    const llm = new FakeLlmClient([texto("¿Qué querés que diga el mensaje?"), texto("¿Qué querés que diga el mensaje?"), texto("Hola, ¿en qué te ayudo?")]);
    const { servicio } = armar(llm);
    const primera = await servicio.conversar(PADRE, { mensaje: "quiero mandar un mensaje al instituto" });
    await servicio.conversar(PADRE, { conversacionId: primera.conversacionId, mensaje: "que no vamos el viernes" });
    assert.ok(llm.pedidos.at(-1)!.herramientas.some((h) => h.nombre === "proponer_mensaje_al_instituto"));
  });

  test("el personal: una consulta tampoco las recibe (secretaría)", async () => {
    const llm = new FakeLlmClient([texto("Hola, ¿en qué te ayudo?")]);
    await armar(llm).servicio.conversar(SECRETARIA, { mensaje: "¿qué día es hoy?" });
    assert.ok(!nombres(llm).some((n) => n.startsWith("proponer_") || n === "abrir_crear_cuenta"));
    const pide2 = new FakeLlmClient([texto("Hola, ¿en qué te ayudo?"), texto("Hola, ¿en qué te ayudo?")]);
    await armar(pide2).servicio.conversar(SECRETARIA, { mensaje: "cobrale octubre a alguien" });
    assert.ok(nombres(pide2).includes("proponer_cobro"));
  });
});

describe("AgenteService: gasto de tokens y datos personales", () => {
  test("se audita lo que costó la pregunta (todas las llamadas) y el presupuesto reserva una estimación realista", async () => {
    const llm = new FakeLlmClient([{ ...pide("cuotas_del_alumno", '{"alumno":"a1"}'), uso: { entrada: 1_400, salida: 40 } }, { ...texto("Sofía no debe nada."), uso: { entrada: 1_600, salida: 60 } }]);
    const { repo, servicio } = armar(llm);
    await servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.deepEqual(repo.gastos.map((g) => g.argumentos), [{ tokens: 3_100, llamadas: 2 }]);
  });

  test("la negativa a dar datos personales de un hijo no fuerza a consultar una herramienta", async () => {
    const llm = new FakeLlmClient([texto("Por seguridad no doy datos personales por acá. Podés consultarlos con la administración desde Mensajes.")]);
    const { servicio } = armarCon(LECTURAS_FAMILIA, llm);
    const r = await servicio.conversar(PADRE_DOS, { mensaje: "¿Cuál es el DNI de Tomasav?" });
    assert.match(r.respuesta, /no doy datos personales/);
    assert.equal(llm.pedidos.length, 1);
  });
});

describe("AgenteService: datos personales en la web", () => {
  test("el padre pide el DNI de un hijo: no llega al modelo, lo lleva a Datos personales", async () => {
    const llm = new FakeLlmClient([pide("navegar_a", '{"destino":"datos"}'), texto("No doy datos personales por acá, pero podés verlos en Datos personales: te llevo.")]);
    const { servicio } = armar(llm);
    const r = await servicio.conversar(PADRE, { mensaje: "¿Cuál es el DNI de Sofía?" });
    assert.deepEqual(r.acciones, [{ type: "navigate", path: "/mis-hijos/datos" }]);
    assert.match(r.respuesta, /Datos personales/);
  });

  test("el prompt dice dónde verlos según el rol y el canal", () => {
    assert.match(promptDelSistema("padre", "web"), /navegar_a con destino datos/);
    assert.match(promptDelSistema("padre", "whatsapp"), /en la web del instituto, en Datos personales/);
    assert.match(promptDelSistema("secretario", "web"), /abrir_legajo/);
    assert.match(promptDelSistema("profesor", "web"), /No puedo darte esa información/);
  });
});

describe("AgenteService: acciones del profesor", () => {
  const PROFE: QuienPregunta = { canal: "telegram", rol: "profesor", usuarioId: "us-7", profesorId: "pr-1" };
  const DIA_SIN_CLASES = "Ese día no hay clases: Fuera del ciclo lectivo.";
  const lecturasDeProfesor = (llamadas: string[]): LecturasDelAgente => ({
    ...LECTURAS,
    proponerDeProfesor: async (_q, tipo) => {
      llamadas.push(tipo);
      if (tipo === "asistencia") return { ok: false, texto: DIA_SIN_CLASES };
      return { ok: true, accion: { type: "propuesta", id: "p1", tipo: `profesor_${tipo}`, resumen: "x", venceEn: AHORA.toISOString() } as never };
    },
  });

  test("una acción rechazada termina la pregunta con el motivo tal cual: el modelo no prueba otra acción", async () => {
    const llamadas: string[] = [];
    const llm = new FakeLlmClient([
      pide("proponer_asistencia", '{"curso":"","fecha":"2026-12-17","ausentes":"Luna","tarde":""}'),
      pide("proponer_justificacion", '{"alumno":"Luna","fecha":"2026-12-17","motivo":"falta"}'),
    ]);
    const { repo, servicio } = armarCon(lecturasDeProfesor(llamadas), llm);
    const r = await servicio.conversar(PROFE, { mensaje: "Faltó Luna el 17/12" });
    assert.equal(r.respuesta, DIA_SIN_CLASES);
    assert.deepEqual(r.acciones, []);
    assert.equal(llm.pedidos.length, 1);
    assert.deepEqual(llamadas, ["asistencia"]);
    assert.equal(repo.mensajes.at(-1)!.texto, DIA_SIN_CLASES);
  });

  test("en una misma vuelta, gana el primer rechazo de una proponer_ y no se ejecuta lo que sigue", async () => {
    const llamadas: string[] = [];
    const llm = new FakeLlmClient([{ texto: null, modelo: "m", fin: "herramientas", llamadas: [
      { id: "a", nombre: "proponer_asistencia", argumentos: '{"curso":"","fecha":"2026-12-17","ausentes":"Luna","tarde":""}' },
      { id: "b", nombre: "proponer_sin_clases", argumentos: '{"curso":"","fecha":"2026-12-17","motivo":""}' },
    ] }]);
    const { servicio } = armarCon(lecturasDeProfesor(llamadas), llm);
    const r = await servicio.conversar(PROFE, { mensaje: "Faltó Luna el 17/12" });
    assert.equal(r.respuesta, DIA_SIN_CLASES);
    assert.deepEqual(llamadas, ["asistencia"]);
  });

  test("un motivo que la persona no dijo no se inventa: se le pregunta", async () => {
    const llamadas: string[] = [];
    const llm = new FakeLlmClient([pide("proponer_justificacion", '{"alumno":"Luna","fecha":"2026-12-17","motivo":"falta"}')]);
    const { servicio } = armarCon(lecturasDeProfesor(llamadas), llm);
    const r = await servicio.conversar(PROFE, { mensaje: "Faltó Luna el 17/12" });
    assert.equal(r.respuesta, "¿Cuál es el motivo de la falta de Luna?");
    assert.deepEqual(llamadas, []);
    assert.deepEqual(r.acciones, []);
  });

  test("un seguimiento de una palabra («faringitis») alcanza como motivo", async () => {
    const llamadas: string[] = [];
    const llm = new FakeLlmClient([pide("proponer_justificacion", '{"alumno":"Luna","fecha":"2026-12-17","motivo":"faringitis"}'), texto("Listo.")]);
    const { servicio } = armarCon(lecturasDeProfesor(llamadas), llm);
    const r = await servicio.conversar(PROFE, { mensaje: "faringitis" });
    assert.deepEqual(llamadas, ["justificar"]);
    assert.equal(r.acciones[0]?.type, "propuesta");
  });

  test("observación, notas y evaluación también salen de lo que dijo la persona", async () => {
    const llamadas: string[] = [];
    const casos: [string, string, string, string][] = [
      ["proponer_observacion", '{"alumno":"Luna","categoria":"","texto":"Participa mucho en clase"}', "Anotá una observación de Luna", "¿Qué querés que diga la observación?"],
      ["proponer_notas", '{"curso":"","evaluacion":"","notas":"Luna: 9; Tomás: 7"}', "Cargá las notas: Luna 9", "¿Qué nota le pongo a Tomás?"],
      ["proponer_evaluacion", '{"curso":"","nombre":"Unit 9 test","tipo":"examen","fecha":""}', "Creá una evaluación", "¿Cómo se llama la evaluación?"],
    ];
    for (const [herramienta, args, mensaje, esperado] of casos) {
      const { servicio } = armarCon(lecturasDeProfesor(llamadas), new FakeLlmClient([pide(herramienta, args)]));
      const r = await servicio.conversar(PROFE, { mensaje });
      assert.equal(r.respuesta, esperado, herramienta);
    }
    assert.deepEqual(llamadas, []);
  });

  test("un motivo de «sin clases» que no dijo se descarta y se propone igual", async () => {
    const pedidos: Record<string, string>[] = [];
    const lecturas: LecturasDelAgente = { ...LECTURAS, proponerDeProfesor: async (_q, _t, pedido) => { pedidos.push(pedido); return { ok: true, accion: { type: "propuesta", id: "p", tipo: "x", resumen: "x", venceEn: AHORA.toISOString() } as never }; } };
    const { servicio } = armarCon(lecturas, new FakeLlmClient([pide("proponer_sin_clases", '{"curso":"","fecha":"","motivo":"paro de transporte"}'), texto("Listo.")]));
    await servicio.conversar(PROFE, { mensaje: "Hoy no hubo clases" });
    assert.equal(pedidos[0]!.motivo, "");
  });
});

describe("AgenteService: nunca un «Listo» inventado", () => {
  const PROPUESTA = { type: "propuesta", id: "p1", tipo: "cobro", resumen: "Cobro de Tomás por octubre", venceEn: AHORA.toISOString() } as const;
  const conPropuestas: LecturasDelAgente = { ...LECTURAS, proponerDelInstituto: async () => ({ ok: true, accion: PROPUESTA as never }) };
  const LISTO = "Listo: cobro de Tomás por octubre en efectivo. Confirmá con el botón para registrarlo.";

  test("«Listo, confirmá con el botón» sin haber creado ninguna propuesta se descarta y se repite una vez con las acciones ofrecidas", async () => {
    // «Tomasav octubre efectivo» no se reconoce como pedido: las acciones no se ofrecían en el primer intento.
    const llm = new FakeLlmClient([texto(LISTO), pide("proponer_cobro", '{"cobro":"Tomasav: octubre","medio":"efectivo"}'), texto("Listo.")]);
    const { repo, servicio } = armarCon(conPropuestas, llm);
    const r = await servicio.conversar(SECRETARIA, { mensaje: "Tomasav octubre efectivo" });
    assert.equal(r.acciones[0]?.type, "propuesta");
    assert.equal(r.respuesta, textoDespuesDeProponer("cobro"));
    assert.ok(!llm.pedidos[0]!.herramientas.some((h) => h.nombre === "proponer_cobro"), "en el primero no se ofrecían");
    assert.ok(llm.pedidos[1]!.herramientas.some((h) => h.nombre === "proponer_cobro"), "en el repetido sí");
    assert.ok(repo.usos.some((u) => u.herramienta === "control_de_calidad_de_texto" && u.detalle === "propuesta inventada" && u.resultado === "descartado"));
  });

  test("si insiste con el «Listo» inventado, se pide que lo diga con el verbo", async () => {
    const llm = new FakeLlmClient([texto(LISTO), texto(LISTO)]);
    const { servicio } = armarCon(conPropuestas, llm);
    const r = await servicio.conversar(SECRETARIA, { mensaje: "Tomasav octubre efectivo" });
    assert.equal(r.respuesta, TEXTO_NO_ARME);
    assert.deepEqual(r.acciones, []);
    assert.equal(llm.pedidos.length, 2);
  });

  test("un «Listo» con una propuesta de verdad no se descarta (el texto lo pone el servidor)", async () => {
    const llm = new FakeLlmClient([pide("proponer_cobro", '{"cobro":"Tomasav: octubre","medio":"efectivo"}'), texto("Listo.")]);
    const { servicio } = armarCon(conPropuestas, llm);
    const r = await servicio.conversar(SECRETARIA, { mensaje: "necesito que le cobren a Tomasav octubre en efectivo" });
    assert.equal(r.respuesta, textoDespuesDeProponer("cobro"));
    assert.equal(llm.pedidos.length, 2);
  });

  test("un pedido de acción contestado sin llamar a ninguna herramienta se repite una vez indicándole que la llame", async () => {
    const llm = new FakeLlmClient([texto("Ya le cobré octubre a Tomasav."), pide("proponer_cobro", '{"cobro":"Tomasav: todas","medio":""}'), texto("Listo.")]);
    const { servicio } = armarCon(conPropuestas, llm);
    const r = await servicio.conversar(SECRETARIA, { mensaje: "cobrale a Tomasav lo que debe" });
    assert.equal(r.acciones[0]?.type, "propuesta");
    assert.ok(llm.pedidos[1]!.mensajes.some((m) => m.rol === "sistema" && /Llamá ahora la herramienta proponer_/.test(m.texto ?? "")));
    // Y una consulta no se empuja a nada.
    const consulta = new FakeLlmClient([texto("Hola, ¿en qué te ayudo?")]);
    await armarCon(conPropuestas, consulta).servicio.conversar(SECRETARIA, { mensaje: "¿qué día es hoy?" });
    assert.equal(consulta.pedidos.length, 1);
  });
});

describe("AgenteService: textos armados que el verificador acepta", () => {
  test("un monto y una fecha del resumen de cuotas no se descartan; uno cambiado sí", async () => {
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a1"}'), texto("Debe noviembre 2026 ($25.000, vencida el 10/11).")]);
    const { repo, servicio } = armar(llm);
    const r = await servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.equal(r.respuesta, "Debe noviembre 2026 ($25.000, vencida el 10/11).");
    assert.ok(!repo.usos.some((u) => u.resultado === "descartado"));
    const inventada = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a1"}'), texto("Pagó noviembre el 20/12.")], "m1");
    const { repo: repo2, servicio: s2 } = armar(inventada);
    await s2.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.ok(repo2.usos.some((u) => u.herramienta === "verificador_de_respuesta" && u.resultado === "descartado"));
  });
});

describe("AgenteService: preguntas de cómo usar el sistema (tutorial)", () => {
  const conIndicacionDeUso = (p: { mensajes: MensajeLlm[] }): boolean => p.mensajes.some((m) => m.rol === "sistema" && (m.texto ?? "").startsWith(INICIO_DE_LA_INDICACION_DE_USO));
  const nombresOfrecidos = (p: { herramientas: { nombre: string }[] }) => p.herramientas.map((h) => h.nombre).sort();
  test("en la web, «¿Cómo veo las notas?» abre el tutorial y deja la explicación fija; solo se ofrecen tutorial y navegación", async () => {
    const llm = new FakeLlmClient([pide("mostrar_tutorial", '{"tutorial":"ver-notas"}')]);
    const r = await armarCon(LECTURAS, llm).servicio.conversar(PADRE, { mensaje: "¿Cómo veo las notas?" });
    assert.equal(conIndicacionDeUso(llm.pedidos[0]!), true);
    assert.deepEqual(nombresOfrecidos(llm.pedidos[0]!), ["mostrar_tutorial", "navegar_a"]);
    // La indicación le da los nombres reales del menú del responsable.
    assert.match(llm.pedidos[0]!.mensajes.find((m) => (m.texto ?? "").startsWith(INICIO_DE_LA_INDICACION_DE_USO))!.texto!, /Calificaciones, Asistencia, Cuotas, Documentación, Datos personales, Mensajes/);
    assert.deepEqual(r.acciones, [{ type: "tutorial", id: "ver-notas" }]);
    assert.equal(r.respuesta, `Te abrí el tutorial «Ver las notas». En resumen: ${EXPLICACIONES_DE_TUTORIALES["ver-notas"]!.enElChat}`);
  });
  test("un adulto que estudia solo recibe la versión con su menú («Mis notas»)", async () => {
    const propio = { ...LECTURAS, alumnosDelResponsable: async () => [{ id: "al-p", nombre: "Ana", apellido: "Paz", estado: "activo" as const, padreId: "pa-1", vinculoResponsable: "propio" }] };
    const llm = new FakeLlmClient([pide("mostrar_tutorial", '{"tutorial":"ver-notas"}')]);
    const r = await armarCon(propio, llm).servicio.conversar(PADRE, { mensaje: "¿Cómo veo las notas?" });
    assert.equal(r.respuesta, `Te abrí el tutorial «Ver las notas». En resumen: ${EXPLICACIONES_DE_TUTORIALES["ver-notas"]!.enElChatPropio}`);
    assert.match(r.respuesta, /Mis notas/);
  });
  test("si contesta sin abrir el tutorial, se le pide una vez más", async () => {
    const llm = new FakeLlmClient([texto("Andá a Calificaciones."), pide("mostrar_tutorial", '{"tutorial":"ver-notas"}')]);
    const r = await armarCon(LECTURAS, llm).servicio.conversar(PADRE, { mensaje: "¿Cómo veo las notas?" });
    assert.equal(llm.pedidos.length, 2);
    assert.ok(llm.pedidos[1]!.mensajes.some((m) => m.rol === "sistema" && /Todavía no abriste el tutorial/.test(m.texto ?? "")));
    assert.deepEqual(r.acciones, [{ type: "tutorial", id: "ver-notas" }]);
    // Y si insiste en no abrir nada, se queda con su texto (no se le pide una tercera vez).
    const terco = new FakeLlmClient([texto("Andá a Calificaciones."), texto("Andá a Calificaciones.")]);
    const r2 = await armarCon(LECTURAS, terco).servicio.conversar(PADRE, { mensaje: "¿Cómo veo las notas?" });
    assert.equal(terco.pedidos.length, 2);
    assert.equal(r2.respuesta, "Andá a Calificaciones.");
  });
  test("«¿cómo le va?» no es una pregunta de uso: conserva todas sus herramientas", async () => {
    const otra = new FakeLlmClient([texto("Le va bien."), texto("Le va bien.")]);
    await armarCon(LECTURAS, otra).servicio.conversar(PADRE, { mensaje: "¿Cómo le va a Sofía?" });
    assert.equal(conIndicacionDeUso(otra.pedidos[0]!), false);
    assert.ok(nombresOfrecidos(otra.pedidos[0]!).includes("notas_del_alumno"));
  });
  test("por Telegram no hay tutoriales: no se indica ni se recortan las herramientas", async () => {
    const llm = new FakeLlmClient([texto("Las ves en la app, en Calificaciones."), texto("Las ves en la app, en Calificaciones.")]);
    await armarCon(LECTURAS, llm).servicio.conversar({ ...PADRE, canal: "telegram" }, { mensaje: "¿Cómo veo las notas?" });
    assert.equal(conIndicacionDeUso(llm.pedidos[0]!), false);
    assert.ok(nombresOfrecidos(llm.pedidos[0]!).includes("notas_del_alumno"));
  });
});
