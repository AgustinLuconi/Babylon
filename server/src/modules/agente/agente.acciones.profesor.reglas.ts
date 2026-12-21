import { periodoDeFecha, textoDeFamiliasAvisadas, textoDeFecha, type EstadoDeAsistencia } from "../acciones/accion.profesor.reglas";
import { cursosParecidos, desempatarConLoEscrito, distanciaDeEdicion, normalizar, parecido } from "./agente.formato";

// Reglas puras con las que el asistente arma las propuestas del profesor: resolver lo que dijo la persona contra lo que ella puede ver
// (sus cursos, la nómina del curso, las evaluaciones del curso) y escribir el resumen que se muestra antes de confirmar. Nunca se adivina:
// lo ambiguo o inexistente devuelve la pregunta (`decir`). Con tabla en server/tests/acciones-profesor.test.ts.

export interface PersonaDeLista {
  id: string;
  nombre: string;
  apellido: string;
}
export type Resuelto<T> = { ok: true; valor: T } | { ok: false; decir: string };

const NADIE = new Set(["ninguno", "ninguna", "nadie", "no", "-", "—", "nada", "todos presentes"]);

export const nombreCompleto = (p: { nombre: string; apellido: string }) => `${p.nombre.trim()} ${p.apellido.trim()}`;
const lista = (xs: string[], conjuncion = "y") => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} ${conjuncion} ${xs.at(-1)}`);
const diaMes = (fecha: string) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const notaVisible = (nota: string) => nota.replace(".", ",");

// «Lunaav, Tomás y Ana» → los tres nombres. «Ninguno» o vacío → ninguno.
export function separarNombres(texto: string): string[] {
  return texto
    .split(/[,;\n]|\s+y\s+/i)
    .map((t) => t.trim())
    .filter((t) => t !== "" && !NADIE.has(normalizar(t)));
}

// «Tomás: 9; Lunaav 7,5» → pares nombre y nota (la nota como texto, con coma o punto). Lo que no tiene número se ignora.
export function separarNotas(texto: string): { nombre: string; nota: string }[] {
  const pares: { nombre: string; nota: string }[] = [];
  for (const m of texto.matchAll(/([\p{L}][\p{L}\s'’.-]*?)\s*[:=\-–]?\s*(\d+(?:[.,]\d+)?)/gu)) {
    const nombre = m[1]!.replace(/[\s.-]+$/g, "").trim();
    if (nombre !== "") pares.push({ nombre, nota: m[2]! });
  }
  return pares;
}

// Siempre en el mismo orden (por apellido y nombre), venga como venga la nómina.
export const porApellido = (a: PersonaDeLista, b: PersonaDeLista) => `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`);

function ambiguo(coinciden: PersonaDeLista[]): string {
  const nombres = [...coinciden].sort(porApellido).slice(0, 4).map(nombreCompleto);
  return `¿${lista(nombres, "o")}${coinciden.length > 4 ? " u otro" : ""}?`;
}

// Un nombre contra una nómina: nombre de pila, apellido o ambos, sin tildes ni mayúsculas. Primero palabras iguales; si ninguna alcanza,
// parecidas (una tilde de más, una letra cambiada). Una sola coincidencia se usa; varias se preguntan; ninguna se avisa.
export function coincidirAlumnos<T extends PersonaDeLista>(texto: string, nomina: T[]): T[] | null {
  const palabras = normalizar(texto).replace(/[,.]/g, " ").split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return null;
  const suyas = (a: PersonaDeLista) => normalizar(`${a.nombre} ${a.apellido}`).split(/\s+/);
  const iguales = nomina.filter((a) => palabras.every((p) => suyas(a).includes(p)));
  return iguales.length > 0 ? iguales : nomina.filter((a) => palabras.every((p) => suyas(a).some((s) => parecido(p, s) !== null)));
}

export function resolverAlumno(texto: string, nomina: PersonaDeLista[], dondeBuscar: string): Resuelto<PersonaDeLista> {
  const coinciden = coincidirAlumnos(texto, nomina);
  if (coinciden === null) return { ok: false, decir: "¿De qué alumno?" };
  if (coinciden.length === 1) return { ok: true, valor: coinciden[0]! };
  if (coinciden.length > 1) return { ok: false, decir: ambiguo(coinciden) };
  return { ok: false, decir: `No encontré a "${texto.trim()}" en ${dondeBuscar}.` };
}

// Una acción nunca adivina: «Pruebaav Multi» no es «Pruebaav Kids» solo porque comparten una palabra. Entre los parecidos quedan los
// cursos donde TODAS las palabras que cuentan (4 letras o más, o un nivel como a2) se parecen a alguna del curso (mismo criterio por palabra).
function todasParecidas<T extends { nombre: string; nivel: string }>(palabras: string[], cursos: T[]): T[] {
  const cuentan = palabras.filter((p) => p.length >= 4 || /^[a-c][12]$/.test(p));
  return cursosParecidos(palabras, cursos).filter((c) => {
    const suyas = normalizar(`${c.nombre} ${c.nivel}`).split(/\s+/).filter(Boolean);
    return cuentan.every((p) =>
      suyas.some((s) => {
        const d = distanciaDeEdicion(p, s);
        return (d <= 1 && (p.length >= 4 || p === s)) || (d === 2 && s.length >= 5 && p[0] === s[0]);
      }),
    );
  });
}

// El curso entre los del profesor: sin nombre y con uno solo, ese; por nombre igual, que lo contenga o parecido (mismo criterio que notas_del_curso).
export function resolverCurso<T extends { nombre: string; nivel: string }>(pedido: string, cursos: T[], escrito: string[] = []): Resuelto<T> {
  if (cursos.length === 0) return { ok: false, decir: "No encontré ese curso." };
  const p = normalizar(pedido);
  if (p === "") {
    if (cursos.length === 1) return { ok: true, valor: cursos[0]! };
    const mostrados = cursos.slice(0, 5).map((c) => c.nombre);
    return { ok: false, decir: `¿De qué curso? Tenés: ${lista(mostrados)}${cursos.length > mostrados.length ? " y otros" : ""}.` };
  }
  const exactos = cursos.filter((c) => normalizar(c.nombre) === p);
  const contienen = cursos.filter((c) => normalizar(c.nombre).includes(p));
  const coinciden = exactos.length > 0 ? exactos : contienen.length > 0 ? contienen : todasParecidas(p.split(/\s+/).filter(Boolean), cursos);
  if (coinciden.length === 0) return { ok: false, decir: "No encontré ese curso." };
  if (coinciden.length > 1) {
    // Si la persona escribió entero el nombre de uno solo («Pruebaav Kids»), es ese.
    const dicho = desempatarConLoEscrito(coinciden, (c) => [c.nombre], escrito);
    if (dicho) return { ok: true, valor: dicho };
    return { ok: false, decir: `¿De qué curso? ${lista(coinciden.map((c) => c.nombre), "o")}.` };
  }
  return { ok: true, valor: coinciden[0]! };
}

const CATEGORIAS: { id: string; etiqueta: string; palabras: string[] }[] = [
  { id: "academico", etiqueta: "académica", palabras: ["academico", "academica"] },
  { id: "comportamiento", etiqueta: "de comportamiento", palabras: ["comportamiento", "conducta"] },
  { id: "felicitacion", etiqueta: "felicitación", palabras: ["felicitacion", "felicitaciones"] },
  { id: "administrativo", etiqueta: "administrativa", palabras: ["administrativo", "administrativa"] },
];

// La categoría de una observación: una de las 4 predefinidas o una creada por el profesor para ese curso (por nombre).
export function resolverCategoria(pedido: string, personalizadas: { id: string; nombre: string }[]): Resuelto<{ id: string; etiqueta: string }> {
  const p = normalizar(pedido);
  const predefinida = p === "" ? undefined : CATEGORIAS.find((c) => c.palabras.includes(p));
  if (predefinida) return { ok: true, valor: { id: predefinida.id, etiqueta: predefinida.etiqueta } };
  const propia = p === "" ? undefined : personalizadas.find((c) => normalizar(c.nombre) === p) ?? personalizadas.find((c) => normalizar(c.nombre).includes(p));
  if (propia) return { ok: true, valor: { id: propia.id, etiqueta: propia.nombre } };
  const opciones = [...CATEGORIAS.map((c) => c.etiqueta), ...personalizadas.map((c) => c.nombre)];
  return { ok: false, decir: `${p === "" ? "¿De qué categoría?" : "No encontré esa categoría."} Puede ser: ${lista(opciones, "o")}.` };
}

// --- Resúmenes: lo que la persona lee antes de confirmar (lo arma el servidor; nunca datos personales más allá del nombre) ---

const MAX_PRESENTES_LISTADOS = 15;
const ETIQUETA_DE_ESTADO: Record<EstadoDeAsistencia, string> = { presente: "presente", tarde: "tarde", ausente: "ausente" };
const TIPOS: Record<string, string> = { examen: "examen", trabajo_practico: "trabajo práctico", oral: "oral", proyecto: "proyecto" };

export interface FilaDeResumenDeAsistencia {
  nombre: string;
  estado: EstadoDeAsistencia;
  // Lo que había guardado ese día (null = nada).
  antes: EstadoDeAsistencia | null;
}

export function resumenDeAsistencia(curso: string, fecha: string, filas: FilaDeResumenDeAsistencia[], reemplaza: boolean): string {
  const con = (f: FilaDeResumenDeAsistencia) => (f.antes && f.antes !== f.estado ? `${f.nombre} (antes: ${ETIQUETA_DE_ESTADO[f.antes]})` : f.nombre);
  const de = (estado: EstadoDeAsistencia) => filas.filter((f) => f.estado === estado).map(con);
  const presentes = de("presente");
  const mostrados = presentes.slice(0, MAX_PRESENTES_LISTADOS);
  const resto = presentes.length - mostrados.length;
  const linea = (titulo: string, xs: string[]) => `${titulo}: ${xs.length > 0 ? xs.join(", ") : "—"}`;
  return [
    ...(reemplaza ? ["Reemplaza la asistencia ya guardada de ese día."] : []),
    `Tomar asistencia — ${curso}, ${textoDeFecha(fecha)}:`,
    linea("Ausentes", de("ausente")),
    linea("Tarde", de("tarde")),
    linea("Presentes", mostrados) + (resto > 0 ? ` y ${resto} más` : ""),
  ].join("\n");
}

export const resumenDeJustificacion = (alumno: string, fecha: string, curso: string, motivo: string) => `Justificar la falta de ${alumno} del ${diaMes(fecha)} (${curso})\nMotivo: «${motivo}»`;

export const resumenDeEvaluacion = (curso: string, nombre: string, tipo: string, fecha: string) =>
  `Crear evaluación — ${curso}:\n«${nombre}» · ${TIPOS[tipo] ?? tipo} · ${diaMes(fecha)} · período ${periodoDeFecha(fecha)}\nQueda en borrador: las familias no la ven hasta que la publiques.`;

export function resumenDeNotas(evaluacion: string, curso: string, fecha: string, filas: { nombre: string; nota: string; antes: string | null }[], publicada: boolean): string {
  return [
    `Cargar notas — ${evaluacion} (${curso}, ${diaMes(fecha)}):`,
    ...filas.map((f) => `${f.nombre}: ${notaVisible(f.nota)} (${f.antes === null ? "antes sin nota" : `antes ${notaVisible(f.antes)}`})`),
    ...(publicada ? ["La evaluación ya está publicada: las familias reciben el aviso al confirmar."] : []),
  ].join("\n");
}

export function resumenDePublicacionDeEvaluacion(evaluacion: string, curso: string, conNota: number, sinNota: number, familias: number | null = null): string {
  const avisa = conNota === 0 ? " Todavía no tiene notas cargadas: no se envía ningún aviso; las familias la ven en la app." : familias === null ? ` Las familias de ${plural(conNota, "alumno", "alumnos")} reciben el aviso.` : ` ${textoDeFamiliasAvisadas(familias, false)}`;
  return `Publicar «${evaluacion}» (${curso}): ${plural(conNota, "nota cargada", "notas cargadas")}, ${plural(sinNota, "alumno sin nota", "alumnos sin nota")}.${avisa}`;
}

export const resumenDePublicacionDeCierre = (periodo: string, curso: string, enBorrador: number, familias: number | null = null) =>
  `Publicar las notas de cierre de ${periodo} de ${curso}: ${enBorrador} en borrador. ${familias === null ? `Las familias de ${plural(enBorrador, "alumno", "alumnos")} reciben el aviso.` : textoDeFamiliasAvisadas(familias, false)}`;

export const resumenDeObservacion = (alumno: string, categoria: string, texto: string) => `Escribir una observación para ${alumno} (${categoria}):\n«${texto}»\nLa familia la ve y recibe un aviso.`;

export const resumenDeSinClases = (curso: string, fecha: string, motivo: string | undefined, yaMarcada: boolean) =>
  `${yaMarcada ? "Esa clase ya estaba marcada: se actualiza el motivo.\n" : ""}Marcar «sin clases» — ${curso}, ${diaMes(fecha)}.${motivo ? ` Motivo: «${motivo}».` : ""} Ese día no se toma asistencia.`;

// «Publicá las notas» sin notas de cierre en borrador: se dice qué hay de verdad en el curso (evaluaciones en borrador, hasta 3) en lugar
// de un «no hay» seco. `hayEvaluaciones` distingue «ya están publicadas» de «no hay ninguna».
export function textoSinNotasDeCierre(periodo: string, curso: string, evaluacionesEnBorrador: string[], hayEvaluaciones: boolean): string {
  if (evaluacionesEnBorrador.length === 0) {
    return `No hay nada para publicar en ${curso}: no hay notas de cierre de ${periodo} en borrador y ${hayEvaluaciones ? "las evaluaciones ya están publicadas" : "no hay evaluaciones en borrador"}.`;
  }
  const nombres = evaluacionesEnBorrador.slice(0, 3).map((n) => `«${n}»`).join(", ");
  return `No hay notas de cierre de ${periodo} en borrador en ${curso}. En borrador: ${nombres}. ¿Publico ${evaluacionesEnBorrador.length === 1 ? "esa" : "alguna"}?`;
}
