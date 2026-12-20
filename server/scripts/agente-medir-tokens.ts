// Mide cuántos tokens gasta una pregunta con el agente REAL (prompt, herramientas por rol, historial y loop de AgenteService),
// contra cada eslabón de la cadena de `server/.env`. Usa SOLO datos inventados (nunca la base) y un repositorio en memoria.
//
//   pnpm exec tsx scripts/agente-medir-tokens.ts                 (todos los eslabones de LLM_FALLBACK_ORDEN)
//   pnpm exec tsx scripts/agente-medir-tokens.ts --solo groq     (solo los de un proveedor)
//   pnpm exec tsx scripts/agente-medir-tokens.ts --modelo qwen/qwen3.8-27b --extra '{"reasoning_effort":"none"}'
//        (un solo modelo, con campos extra en el cuerpo de cada pedido: p. ej. el modo de razonamiento de qwen)
//
// Cuenta entrada + salida de cada llamada (es lo que cuenta contra el cupo por minuto de Groq), la pregunta más cara, las
// respuestas que descartó el verificador (datos inventados: se muestra el texto para juzgar si fue un invento real) y las
// veces que hubo que exigirle una herramienta. Cada eslabón se prueba solo: un descarte termina en "No pude resolverlo".
import "dotenv/config";
import { setTimeout as esperar } from "node:timers/promises";
import type { AlumnoConClave } from "../src/modules/agente/agente.contexto";
import { leerEntornoLlm } from "../src/modules/agente/agente.entorno";
import type { ConversacionAgente, MensajeAgente, UsoHerramientaAgente } from "../src/modules/agente/agente.entity";
import type { AlumnoParaAgente, LecturasDelAgente } from "../src/modules/agente/agente.herramientas";
import type { HerramientaLlm, LlmClient, MensajeLlm, OpcionesChat, RespuestaLlm } from "../src/modules/agente/agente.llm";
import { opcionesDeProveedor } from "../src/modules/agente/agente.llm.elegir";
import { OpenAICompatibleLlmClient } from "../src/modules/agente/agente.llm.openai";
import { PrivacidadLlmClient } from "../src/modules/agente/agente.llm.privacidad";
import type { AgenteRepository } from "../src/modules/agente/agente.repository";
import { AgenteService, type QuienPregunta } from "../src/modules/agente/agente.service";

class RepoEnMemoria implements AgenteRepository {
  c = new Map<string, ConversacionAgente>();
  m: MensajeAgente[] = [];
  async findById(id: string) { return this.c.get(id) ?? null; }
  async findAll() { return [...this.c.values()]; }
  async create(x: ConversacionAgente) { this.c.set(x.id, x); return x; }
  async update(id: string, x: ConversacionAgente) { this.c.set(id, x); return x; }
  async delete(id: string) { this.c.delete(id); }
  async guardarClaves(id: string, claves: AlumnoConClave[]) { this.c.get(id)!.claves = claves; }
  async agregarMensaje(x: MensajeAgente) { this.m.push(x); return x; }
  async ultimosMensajes(id: string, n: number) { return this.m.filter((x) => x.conversacionId === id).slice(-n); }
  descartes: string[] = [];
  medidor: Medidor | null = null;
  async registrarUso(u: UsoHerramientaAgente) { if (u.resultado === "descartado") this.descartes.push(this.medidor?.ultimoTexto ?? "?"); }
  async borrarConversacionesAntiguas() { return 0; }
  async borrarUsosAntiguos() { return 0; }
}

// Una familia inventada con dos hijos y otra para el buscador.
const ALUMNOS: AlumnoParaAgente[] = [
  { id: "x1", nombre: "Sofía", apellido: "Pérez", estado: "activo", padreId: "p1", cursoId: "c1" },
  { id: "x2", nombre: "Mateo", apellido: "Pérez", estado: "activo", padreId: "p1", cursoId: "c2" },
  { id: "x3", nombre: "Lucía", apellido: "Gómez", estado: "activo", padreId: "p2", cursoId: "c1" },
];
const CURSOS = [
  { id: "c1", nombre: "Kids 2", nivel: "Kids", aula: "Aula 2", horarios: [{ diaSemana: "martes", horaInicio: "17:00", horaFin: "18:30" }, { diaSemana: "jueves", horaInicio: "17:00", horaFin: "18:30" }] },
  { id: "c2", nombre: "Teens A1", nivel: "Teens A1", aula: "Aula 4", horarios: [{ diaSemana: "lunes", horaInicio: "18:00", horaFin: "19:30" }, { diaSemana: "miercoles", horaInicio: "18:00", horaFin: "19:30" }] },
];
const LECTURAS: LecturasDelAgente = {
  ahora: () => new Date("2026-12-11T15:00:00Z"),
  instituto: async () => ({ direccion: "Av. Siempre Viva 742", telefono: "351 555-1234", horario: "Lunes a viernes de 9 a 20", email: "info@babylon.test" }),
  calendario: async () => ({
    anio: 2026,
    inicio: new Date(Date.UTC(2026, 2, 1)),
    fin: new Date(Date.UTC(2026, 10, 30)),
    pausas: [{ desde: new Date(Date.UTC(2026, 11, 25)), hasta: new Date(Date.UTC(2026, 11, 25)), nombre: "Navidad", tipo: "feriado" }],
  }),
  asistencias: async () => [
    { fecha: new Date(Date.UTC(2026, 10, 3)), estado: "presente", justificada: false },
    { fecha: new Date(Date.UTC(2026, 10, 5)), estado: "ausente", justificada: true, motivo: "Gripe" },
    { fecha: new Date(Date.UTC(2026, 10, 10)), estado: "ausente", justificada: false },
    { fecha: new Date(Date.UTC(2026, 10, 12)), estado: "tarde", justificada: false },
  ],
  evaluacionesPublicadas: async () => [{ nombre: "Unit 4 test", tipo: "examen", fecha: new Date(Date.UTC(2026, 11, 15)) }],
  evaluacionesDelCurso: async () => [],
  notasDeEvaluacion: async () => [],
  notas: async () => [
    { evaluacion: "Unit 3 test", tipo: "examen", fecha: new Date(Date.UTC(2026, 10, 10)), nota: "8" },
    { evaluacion: "Unit 2 test", tipo: "examen", fecha: new Date(Date.UTC(2026, 9, 10)), nota: "7" },
  ],
  observaciones: async () => [{ fecha: new Date(Date.UTC(2026, 10, 9)), categoria: "felicitacion", texto: "Muy buen trabajo en clase." }],
  cursosDelProfesor: async () => CURSOS.slice(0, 1),
  cursosDelCicloActivo: async () => CURSOS.map((c) => ({ ...c, horarios: [] })),
  alumnosDelCurso: async (cursoId) => ALUMNOS.filter((a) => a.cursoId === cursoId),
  asistenciaPendiente: async () => ["Falta tomar asistencia de Kids 2 del 09/12."],
  cobros: async () => ({
    cuotas: [
      { mes: 12, anio: 2026, estado: "pagada", montoFinal: 25000 },
      { mes: 12, anio: 2026, estado: "pendiente", montoFinal: 25000 },
      { mes: 11, anio: 2026, estado: "vencida", montoFinal: 25000 },
    ],
    pagos: [{ fechaPago: new Date(Date.UTC(2026, 11, 2)), monto: 25000 }],
  }),
  alumnosDelResponsable: async (p) => ALUMNOS.filter((a) => a.padreId === p),
  alumnos: async () => ALUMNOS,
  alumno: async (id) => ALUMNOS.find((a) => a.id === id) ?? null,
  curso: async (id) => CURSOS.find((c) => c.id === id) ?? null,
  cursos: async () => CURSOS,
  cuotas: async () =>
    Array.from({ length: 9 }, (_, i) => ({
      mes: i + 3,
      anio: 2026,
      estado: i >= 7 ? ("vencida" as const) : ("pagada" as const),
      montoFinal: 25000,
      vencimiento: new Date(Date.UTC(2026, i + 2, 10)),
      ...(i >= 7 ? {} : { fechaPago: new Date(Date.UTC(2026, i + 2, 6)) }),
    })),
};

// Cuenta lo que gasta cada llamada.
class Medidor implements LlmClient {
  readonly nombre: string;
  llamadas = 0;
  entrada = 0;
  salida = 0;
  obligadas = 0;
  ultimoTexto = "";
  constructor(private readonly interno: LlmClient) {
    this.nombre = interno.nombre;
  }
  async chat(m: MensajeLlm[], h: HerramientaLlm[], o?: OpcionesChat): Promise<RespuestaLlm> {
    // La indicación de consultar una herramienta es el último mensaje del pedido que la sigue.
    if (m.at(-1)?.rol === "sistema" && (m.at(-1) as { texto?: string }).texto?.startsWith("Todavía no consultaste")) this.obligadas++;
    const r = await this.interno.chat(m, h, o);
    if (r.llamadas.length === 0) this.ultimoTexto = r.texto ?? "";
    this.llamadas++;
    this.entrada += r.uso?.entrada ?? 0;
    this.salida += r.uso?.salida ?? 0;
    return r;
  }
}

const PADRE: QuienPregunta = { canal: "web", rol: "padre", usuarioId: "u1", padreId: "p1" };
const SECRETARIA: QuienPregunta = { canal: "web", rol: "secretario", usuarioId: "u9" };
const PROFESOR: QuienPregunta = { canal: "web", rol: "profesor", usuarioId: "u5", profesorId: "pr1" };
// Conversaciones típicas: cada una arranca de cero y sigue con preguntas que usan el historial.
const CONVERSACIONES: { quien: QuienPregunta; preguntas: string[] }[] = [
  { quien: PADRE, preguntas: ["Hola", "¿Debo alguna cuota de Sofía?", "¿Y a qué hora tiene clase Mateo?", "¿En qué aula?", "¿Cuándo vence la cuota de noviembre?", "¿Qué días cursa Sofía?", "¿Cuántas cuotas tengo vencidas?", "¿Mateo tiene clase el jueves?"] },
  { quien: PADRE, preguntas: ["¿Cuánto debo en total?", "¿A qué hora sale Sofía de clase?"] },
  { quien: SECRETARIA, preguntas: ["¿Lucía Gómez debe algo?", "¿Qué días cursa?", "¿En qué aula?"] },
  // Fase 2b: asistencia, evaluaciones, notas, observaciones, datos del instituto y calendario.
  { quien: PADRE, preguntas: ["¿Cuántas veces faltó Sofía?", "¿Cuándo es la próxima evaluación de Mateo?", "¿Qué notas tiene Sofía?", "¿Hay alguna observación sobre Sofía?", "¿Dónde queda el instituto y a qué hora atienden?", "¿Cuándo terminan las clases?"] },
  { quien: PROFESOR, preguntas: ["¿Qué cursos tengo?", "¿Quiénes están en Kids 2?", "¿Me falta tomar asistencia?"] },
  { quien: SECRETARIA, preguntas: ["¿Cuánto se cobró este mes?", "¿Quiénes están en Teens A1?"] },
];

function opcion(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

(async () => {
  const e = leerEntornoLlm();
  if (e.modo !== "fallback") throw new Error("Hace falta LLM_MODE=fallback en server/.env.");
  const solo = opcion("solo");
  const modelo = opcion("modelo");
  const extra = opcion("extra") ? (JSON.parse(opcion("extra")!) as Record<string, unknown>) : {};
  const eslabones = e.cadena.filter((c) => (!solo || c.proveedor === solo) && (!modelo || c.model === modelo));
  for (const c of eslabones) {
    console.log(`\n== ${c.proveedor}/${c.model}${Object.keys(extra).length ? ` ${JSON.stringify(extra)}` : ""}`);
    console.log("pregunta".padEnd(38) + "vueltas  entrada  salida  total  respuesta");
    const filas: number[] = [];
    let descartadas = 0;
    let obligadas = 0;
    let preguntas = 0;
    for (const conv of CONVERSACIONES) {
      const servicio = (llm: LlmClient) => new AgenteService(llm, repo, LECTURAS);
      const repo = new RepoEnMemoria();
      let conversacionId: string | undefined;
      for (const pregunta of conv.preguntas) {
        const propias = opcionesDeProveedor(c.proveedor, c.model);
        const medidor = new Medidor(
          new PrivacidadLlmClient(
            new OpenAICompatibleLlmClient({ nombre: `${c.proveedor}/${c.model}`, baseURL: c.baseURL, apiKey: c.apiKey, model: c.model, timeoutMs: e.timeoutMs, ...propias, cuerpoExtra: { ...propias.cuerpoExtra, ...extra } }),
          ),
        );
        repo.medidor = medidor;
        repo.descartes = [];
        let respuesta: string;
        try {
          const r = await servicio(medidor).conversar(conv.quien, { conversacionId, mensaje: pregunta });
          conversacionId = r.conversacionId;
          respuesta = r.respuesta;
        } catch (err) {
          respuesta = `ERROR: ${err instanceof Error ? err.message : err}`;
        }
        const total = medidor.entrada + medidor.salida;
        filas.push(total);
        preguntas++;
        descartadas += repo.descartes.length;
        obligadas += medidor.obligadas;
        for (const d of repo.descartes) console.log(`   ↳ DESCARTADA: ${d.replace(/\s+/g, " ").slice(0, 150)}`);
        if (medidor.obligadas) console.log(`   ↳ se le indicó consultar una herramienta`);
        console.log(`${`[${conv.quien.rol}] ${pregunta}`.slice(0, 37).padEnd(38)}${String(medidor.llamadas).padStart(7)}  ${String(medidor.entrada).padStart(7)}  ${String(medidor.salida).padStart(6)}  ${String(total).padStart(5)}  ${respuesta.slice(0, 70)}`);
        // ~1.500 tokens por pregunta contra 8.000 por minuto de cada modelo de Groq.
        await esperar(Number(opcion("pausa") ?? 12000));
      }
    }
    const conDatos = filas.filter((t) => t > 0);
    const promedio = conDatos.length ? Math.round(conDatos.reduce((a, b) => a + b, 0) / conDatos.length) : 0;
    const max = Math.max(0, ...conDatos);
    console.log(`${descartadas} respuesta(s) descartada(s) por datos inventados en ${preguntas} preguntas; ${obligadas} vez/veces se le indicó consultar una herramienta`);
    console.log(`promedio ${promedio} tokens por pregunta, la más cara ${max}` + (promedio ? `; con 8.000 tokens/min: ~${Math.floor(8000 / promedio)} preguntas por minuto (en el peor caso ~${Math.floor(8000 / max)})` : ""));
  }
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
