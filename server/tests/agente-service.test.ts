import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { EntityNotFoundError } from "../src/core/errors";
import type { AlumnoConClave } from "../src/modules/agente/agente.contexto";
import type { ConversacionAgente, MensajeAgente, UsoHerramientaAgente } from "../src/modules/agente/agente.entity";
import type { AlumnoParaAgente, LecturasDelAgente } from "../src/modules/agente/agente.herramientas";
import { LlmNoDisponibleError, type HerramientaLlm, type LlmClient, type MensajeLlm, type OpcionesChat, type RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FallbackLlmClient } from "../src/modules/agente/agente.llm.fallback";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import type { AgenteRepository } from "../src/modules/agente/agente.repository";
import { AgenteService, HERRAMIENTA_VERIFICADOR, TEXTO_NO_DISPONIBLE, TEXTO_NO_PUDE, type QuienPregunta } from "../src/modules/agente/agente.service";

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
  async registrarUso(u: UsoHerramientaAgente) {
    this.usos.push(u);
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
    assert.deepEqual(primero.herramientas.map((h) => h.nombre), ["mis_alumnos", "cuotas_del_alumno", "horario_del_alumno", "asistencias_del_alumno", "evaluaciones_del_alumno", "notas_del_alumno", "observaciones_del_alumno", "info_instituto", "calendario"]);
    assert.equal(primero.opciones?.maxTokens, 400);

    const segundo = llm.pedidos[1]!.mensajes;
    assert.deepEqual(segundo.at(-1), { rol: "herramienta", llamadaId: "ll1", contenido: '{"alumno":"a1","cantidadVencidas":1,"cantidadPendientes":0,"cantidadPagadas":0,"totalVencido":"$25.000","cuotas":[{"mes":"noviembre 2026","estado":"vencida","monto":"$25.000","vence":"10/11"}]}' });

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
    assert.equal(llm.pedidos.length, 4);
  });

  test("proveedores caídos: el texto de no disponible", async () => {
    const llm = new FakeLlmClient([new LlmNoDisponibleError("limite", "ningún proveedor respondió")]);
    const { servicio } = armar(llm);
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
      pide("cuotas_del_alumno", '{"alumno":"a1"}', "ll2"),
      texto("Lucía G. debe noviembre."),
      pide("horario_del_alumno", '{"alumno":"a1"}', "ll3"),
      texto("Cursa los martes."),
    ]);
    const { repo, servicio } = armar(llm);
    const { conversacionId } = await servicio.conversar(SECRETARIA, { mensaje: "¿Lucía Gómez debe algo?" });
    // Primera vuelta: solo buscar; después de encontrarla, también las que llevan alumno.
    assert.deepEqual(llm.pedidos[0]!.herramientas.map((h) => h.nombre), ["buscar_alumno", "info_instituto", "calendario", "alumnos_del_curso", "resumen_cobros_mes"]);
    assert.deepEqual(llm.pedidos[1]!.herramientas.map((h) => h.nombre), ["buscar_alumno", "cuotas_del_alumno", "horario_del_alumno", "info_instituto", "calendario", "alumnos_del_curso", "resumen_cobros_mes"]);
    assert.deepEqual(repo.conversaciones.get(conversacionId)!.claves, [{ clave: "a1", id: "al-ajeno", nombreDePila: "Lucía" }]);

    const r = await servicio.conversar(SECRETARIA, { conversacionId, mensaje: "¿Y qué días cursa?" });
    assert.equal(r.respuesta, "Cursa los martes.");
    const pedido = llm.pedidos[3]!;
    assert.deepEqual((pedido.herramientas[1]!.parametros as { properties: { alumno: { enum: string[] } } }).properties.alumno.enum, ["a1"]);
    // El historial: solo textos (pregunta y respuesta anteriores), nunca resultados de herramientas.
    assert.deepEqual(pedido.mensajes.slice(2), [
      { rol: "usuario", texto: "¿Lucía Gómez debe algo?" },
      { rol: "asistente", texto: "Lucía G. debe noviembre." },
      { rol: "usuario", texto: "¿Y qué días cursa?" },
    ]);
    assert.deepEqual(repo.usos.map((u) => [u.herramienta, u.resultado]), [["buscar_alumno", "ok"], ["cuotas_del_alumno", "ok"], ["horario_del_alumno", "ok"]]);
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
    // El intento nuevo arranca de cero: sin lo que se habló con el eslabón descartado.
    assert.equal(oss.pedidos[0]!.mensajes.at(-1)!.rol, "usuario");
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

  test("pregunta sobre un alumno respondida sin herramientas: una vez se exige usar una", async () => {
    const llm = new FakeLlmClient([texto("No debés nada."), pide("cuotas_del_alumno", '{"alumno":"a1"}'), texto("Debés noviembre.")]);
    const r = await armar(llm).servicio.conversar(PADRE, { mensaje: "¿Debo algo?" });
    assert.equal(r.respuesta, "Debés noviembre.");
    assert.deepEqual(llm.pedidos.map((p) => p.opciones?.herramientaObligatoria), [false, true, false]);
  });

  test("un saludo no obliga a usar herramientas", async () => {
    const llm = new FakeLlmClient([texto("¡Hola! ¿En qué te ayudo?")]);
    assert.equal((await armar(llm).servicio.conversar(PADRE, { mensaje: "Hola, buen día" })).respuesta, "¡Hola! ¿En qué te ayudo?");
    assert.equal(llm.pedidos.length, 1);
  });
});
