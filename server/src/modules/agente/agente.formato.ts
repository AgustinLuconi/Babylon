// Cómo se escriben los datos que le llegan al modelo: ya formateados, así no hace cuentas ni cambia la forma de las fechas.

export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const DIAS: Record<string, string> = { lunes: "lunes", martes: "martes", miercoles: "miércoles", jueves: "jueves", viernes: "viernes", sabado: "sábado" };

export const formatearMonto = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
// Las fechas de calendario se guardan a medianoche UTC: se leen en UTC para no correrse un día.
export const formatearFecha = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export const normalizar = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

// Distancia de edición (inserciones, borrados y cambios de una letra) entre dos textos ya normalizados.
export function distanciaDeEdicion(a: string, b: string): number {
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const actual = [i];
    for (let j = 1; j <= b.length; j++) actual[j] = Math.min(anterior[j]! + 1, actual[j - 1]! + 1, anterior[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    anterior = actual;
  }
  return anterior[b.length]!;
}

// Lo que Whisper (o un error al escribir) puede cambiarle a un nombre: «tomar» o «tomadas» por «Tomás». Una palabra se parece a otra si su
// distancia es de 1 letra (palabras de 4 o 5) o 2 (de 6 o más); las de 3 o menos solo coinciden exactas. Se compara con la palabra entera y
// con su comienzo del mismo largo («tomadas» contra «Tomasav» → «tomasav»). Devuelve la distancia o null si no se parecen.
export function parecido(palabra: string, candidata: string): number | null {
  const p = normalizar(palabra);
  const c = normalizar(candidata);
  if (p.length <= 3) return p === c ? 0 : null;
  const umbral = p.length <= 5 ? 1 : 2;
  const d = Math.min(distanciaDeEdicion(p, c), distanciaDeEdicion(p, c.slice(0, p.length)));
  return d <= umbral ? d : null;
}

// Un nombre de curso o nivel mal oído («Tins» por «Teens») no es una persona: se compara con los cursos que esta cuenta ve. Una palabra
// de la búsqueda se parece a la del curso si es igual o está a 1 letra; con 2 letras de diferencia solo si empiezan igual y la del curso
// tiene 5 o más. Las de menos de 4 letras (salvo un nivel como «a2» o «b1») no cuentan. Gana el curso con más palabras parecidas.
export function cursosParecidos<T extends { nombre: string; nivel: string }>(palabras: string[], cursos: T[]): T[] {
  const puntuados: { c: T; hits: number; d: number }[] = [];
  for (const c of cursos) {
    const suyas = normalizar(`${c.nombre} ${c.nivel}`).split(/\s+/).filter(Boolean);
    let hits = 0;
    let d = 0;
    for (const p of palabras) {
      const esNivel = /^[a-c][12]$/.test(p);
      if (p.length < 4 && !esNivel) continue;
      const mejor = Math.min(...suyas.map((s) => {
        const dist = distanciaDeEdicion(p, s);
        if (dist <= 1 && (p.length >= 4 || p === s)) return dist;
        return dist === 2 && s.length >= 5 && p[0] === s[0] ? 2 : 99;
      }));
      if (mejor < 99) { hits++; d += mejor; }
    }
    if (hits > 0) puntuados.push({ c, hits, d });
  }
  if (puntuados.length === 0) return [];
  const maximo = Math.max(...puntuados.map((x) => x.hits));
  return puntuados.filter((x) => x.hits === maximo).sort((a, b) => a.d - b.d).slice(0, 3).map((x) => x.c);
}

// Telegram muestra el texto tal cual (el bot no usa parse_mode): los asteriscos, los # y las comillas invertidas del markdown se verían
// literales. Además Telegram vuelve enlace una palabra como «test.No» (".No" es una terminación de dominio): después de un punto, una
// pregunta o una exclamación que pega con una oración nueva se agrega el espacio que falta. No toca números ni siglas (S.A., 1.500).
export function textoPlanoParaTelegram(texto: string): string {
  return texto
    .replace(/[\u00a0\u202f\u2009]/g, " ")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^(\s*)[*+-]\s+/gm, "$1• ")
    .replace(/(\*\*|__)(.+?)\1/gs, "$2")
    .replace(/[*`]/g, "")
    .replace(/(?<=[\p{Ll}\p{N}])([.!?])(?=\p{Lu}\p{Ll})/gu, "$1 ")
    // Las horas: «14 : 00» (el modelo a veces separa los dos puntos) vuelve a «14:00».
    .replace(/(?<=\b\d{1,2}) : (?=\d{2}\b)/g, ":")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

// "Sofía P." para distinguir a dos alumnos sin dar el apellido completo.
export const nombreCorto = (nombre: string, apellido: string) => `${nombre.trim().split(/\s+/)[0] ?? ""} ${apellido.trim().charAt(0)}.`;

// Lo dictado (un motivo, el texto de una observación, un nombre) tiene que salir del mensaje de la persona: el modelo no lo inventa.
// Se normaliza (minúsculas, sin tildes ni puntuación) y todas las palabras de 3 letras o más del valor tienen que estar en la pregunta.
// Tolerancia: una palabra distinta por cada 6 del valor, y una letra de diferencia solo en palabras de 6 o más (un plural o un error al
// escribir; «falta» no se confunde con «faltó»).
const palabrasDe = (t: string) => normalizar(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function saleDeLaPregunta(valor: string, pregunta: string): boolean {
  const suyas = palabrasDe(valor).filter((p) => p.length >= 3);
  if (suyas.length === 0) return true;
  const deLaPregunta = palabrasDe(pregunta);
  const conjunto = new Set(deLaPregunta);
  const faltan = suyas.filter((p) => !conjunto.has(p) && !(p.length >= 6 && deLaPregunta.some((q) => q.length >= 6 && distanciaDeEdicion(p, q) <= 1))).length;
  return faltan <= Math.floor(suyas.length / 6);
}

// Cada nota dicha tiene que aparecer como número en la pregunta («9», «7,5» o «7.5»).
export function notaSaleDeLaPregunta(nota: string, pregunta: string): boolean {
  const n = nota.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(n)) return false;
  const numeros = (pregunta.match(/\d+(?:[.,]\d+)?/g) ?? []).map((x) => Number(x.replace(",", ".")));
  return numeros.includes(Number(n));
}

// Desempate con lo que la persona escribió: entre varios candidatos, el único cuyo nombre completo (en cualquiera de sus formas, sin
// tildes ni mayúsculas, espacios colapsados) aparece entero en alguno de los mensajes recientes (el actual primero). Si en un mensaje
// aparecen dos o ninguno se mira el siguiente; sin un único candidato en ninguno, null (se sigue preguntando).
const planoDe = (t: string) => ` ${palabrasDe(t).join(" ")} `;

export function desempatarConLoEscrito<T>(candidatos: T[], nombresDe: (c: T) => string[], mensajes: string[]): T | null {
  if (candidatos.length < 2) return candidatos[0] ?? null;
  for (const mensaje of mensajes) {
    const plano = planoDe(mensaje);
    const dichos = candidatos.filter((c) => nombresDe(c).some((n) => palabrasDe(n).length > 0 && plano.includes(planoDe(n))));
    if (dichos.length === 1) return dichos[0]!;
  }
  return null;
}
