import type { TipoDeProfesor } from "./agente.acciones.profesor";
import type { Herramienta } from "./agente.herramientas";
import { hoyISOEnArgentina } from "../../core/fechas";
import { conElAnioMasCercano, fechaDichaEnLaPregunta, normalizar, notaSaleDeLaPregunta, saleDeLaPregunta } from "./agente.formato";

// Las herramientas del profesor que PROPONEN una acción (tanda A2): no hacen nada. Traen solo lo que dijo la persona, como texto; el
// servidor resuelve curso, alumnos y evaluación entre lo que esa cuenta ve, arma el resumen y la persona confirma con un botón. Cortas a
// propósito: cada palabra viaja en cada pedido (Groq da 8.000 tokens por minuto). Todos los parámetros son obligatorios: "" = no lo dijo.

const MAX = 1500;

// Lo dictado tiene que salir del mensaje de la persona (el modelo no lo inventa). Devuelve lo que hay que preguntar, o null si está bien;
// puede corregir el pedido (un motivo opcional que no salió de la pregunta se descarta).
type Control = (pedido: Record<string, string>, pregunta: string) => string | null;

const textoDe = (campo: string, falta: string): Control => (p, q) => (saleDeLaPregunta(p[campo] ?? "", q) ? null : falta);
const nombreDe = (p: Record<string, string>) => (p.alumno ?? "").trim() || "el alumno";

const controlDeNotas: Control = (p, q) => {
  for (const par of (p.notas ?? "").split(/[;\n]/)) {
    const i = par.lastIndexOf(":");
    if (i < 0) continue;
    if (!notaSaleDeLaPregunta(par.slice(i + 1), q)) return `¿Qué nota le pongo a ${par.slice(0, i).trim() || "cada alumno"}?`;
  }
  return null;
};

function propuesta(nombre: string, tipo: TipoDeProfesor, descripcion: string, parametros: Herramienta["parametros"], sinAuditar: string[], control?: Control): Herramienta {
  const claves = Object.keys(parametros as Record<string, unknown>);
  return {
    nombre,
    descripcion,
    roles: ["profesor"],
    canales: ["web", "telegram"],
    conAlumno: false,
    esAccion: true,
    sinAuditar,
    parametros,
    validar: (args) => (claves.every((k) => args[k] === undefined || (typeof args[k] === "string" && (args[k] as string).length <= MAX)) ? null : `Los parámetros son texto de hasta ${MAX} letras.`),
    async ejecutar(ctx, args, lecturas) {
      if (!lecturas.proponerDeProfesor || !ctx.usuarioId || !ctx.profesorId || ctx.canal === "whatsapp") return { datos: { decir: "Por ahora no puedo preparar eso desde acá. Hacelo desde la app." } };
      const pedido = Object.fromEntries(claves.map((k) => [k, typeof args[k] === "string" ? (args[k] as string) : ""]));
      // Sin pregunta (un script que arma el contexto a mano) no hay contra qué comparar; AgenteService siempre la pone.
      const pregunta = ctx.pregunta;
      if (control && pregunta !== undefined) {
        const falta = control(pedido, pregunta);
        if (falta) return { datos: { decir: falta } };
      }
      // El motivo de «sin clases» es opcional: si no salió de lo que dijo la persona, se propone sin motivo.
      if (tipo === "sin_clases" && pedido.motivo && pregunta !== undefined && !saleDeLaPregunta(pedido.motivo, pregunta)) pedido.motivo = "";
      // Lo que decide la persona, no el modelo: el período solo vale si dijo «julio» o «noviembre» (si no, el de hoy) y la fecha de una
      // justificación solo si dijo alguna (si no, la última falta sin justificar).
      if (tipo === "publicar" && pregunta !== undefined && pedido.periodo && !normalizar(pregunta).includes(normalizar(pedido.periodo))) pedido.periodo = "";
      if (tipo === "justificar" && pregunta !== undefined && pedido.fecha && !fechaDichaEnLaPregunta(pregunta)) pedido.fecha = "";
      // El año de una fecha dicha sin año lo pone el servidor, no el modelo.
      if (pregunta !== undefined && pedido.fecha) pedido.fecha = conElAnioMasCercano(pedido.fecha, pregunta, hoyISOEnArgentina());
      const r = await lecturas.proponerDeProfesor({ usuarioId: ctx.usuarioId, profesorId: ctx.profesorId, canal: ctx.canal, conversacionId: ctx.conversacionId ?? null }, tipo, pedido);
      // Algo ambiguo, inexistente o rechazado por una regla: nada de acción, y el modelo repite la pregunta o el motivo tal cual.
      if (!r.ok) return { datos: { decir: r.texto } };
      return { datos: { listo: true }, acciones: [r.accion] };
    },
  };
}

const CURSO = { type: "string", description: "Curso (\"\" si tiene uno solo)" };
const FECHA = { type: "string", description: "AAAA-MM-DD (\"\" = hoy)" };

export const HERRAMIENTAS_DE_ACCIONES_DEL_PROFESOR: Herramienta[] = [
  propuesta("proponer_asistencia", "asistencia", "Prepara tomar asistencia: los no nombrados quedan presentes. \"\" en lo no dicho.", {
    curso: CURSO,
    fecha: FECHA,
    ausentes: { type: "string", description: "Nombres separados por coma" },
    tarde: { type: "string", description: "Nombres separados por coma" },
  }, ["ausentes", "tarde"]),
  propuesta("proponer_justificacion", "justificar", "Prepara justificar la falta de un alumno.", {
    alumno: { type: "string", description: "Nombre" },
    fecha: { type: "string", description: "AAAA-MM-DD de la falta (\"\" = la última sin justificar)" },
    motivo: { type: "string", description: "Motivo" },
  }, ["alumno", "motivo"], (p, q) => (saleDeLaPregunta(p.motivo ?? "", q) && (p.motivo ?? "").trim() !== "" ? null : `¿Cuál es el motivo de la falta de ${nombreDe(p)}?`)),
  propuesta("proponer_evaluacion", "evaluacion", "Prepara crear una evaluación (queda en borrador).", {
    curso: CURSO,
    nombre: { type: "string", description: "Nombre, por ejemplo Unit 4 test" },
    tipo: { type: "string", enum: ["examen", "trabajo_practico", "oral", "proyecto"] },
    fecha: FECHA,
  }, [], textoDe("nombre", "¿Cómo se llama la evaluación?")),
  propuesta("proponer_notas", "notas", "Prepara cargar notas de una evaluación.", {
    curso: CURSO,
    evaluacion: { type: "string", description: "Nombre (\"\" = la última)" },
    notas: { type: "string", description: "Alumno: nota; Alumno: nota" },
  }, ["notas"], controlDeNotas),
  propuesta("proponer_publicacion", "publicar", "Prepara publicar una evaluación o las notas de cierre de un curso.", {
    que: { type: "string", enum: ["evaluacion", "cierre"] },
    curso: CURSO,
    evaluacion: { type: "string", description: "Nombre (\"\" = la última sin publicar)" },
    periodo: { type: "string", description: "julio o noviembre, solo si lo dijo (solo cierre)" },
  }, []),
  propuesta("proponer_observacion", "observacion", "Prepara una observación sobre un alumno, con el texto tal cual.", {
    alumno: { type: "string", description: "Nombre" },
    categoria: { type: "string", description: "académica, comportamiento, felicitación, administrativa o una del curso" },
    texto: { type: "string", description: "Texto tal cual" },
  }, ["alumno", "texto"], textoDe("texto", "¿Qué querés que diga la observación?")),
  propuesta("proponer_sin_clases", "sin_clases", "Prepara marcar una clase como sin clases.", {
    curso: CURSO,
    fecha: FECHA,
    motivo: { type: "string", description: "Motivo (\"\" si no dijo)" },
  }, ["motivo"]),
];
