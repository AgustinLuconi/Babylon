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

// El curso que nombró el personal entre los del ciclo activo (activos e inactivos). Primero entre los activos (exacto y después el que lo
// contiene), después entre los inactivos (que existen: nunca se dice «no existe»). Si no hay ninguno, hasta 3 parecidos (los inactivos
// marcados) y nunca la lista entera de cursos. `ayuda` es lo que se sugiere cuando no hay ni un parecido; con `unParecido`, un único
// parecido («kits» por «Kids») se toma como el curso pedido (para consultas de lectura; una acción nunca adivina).
export type CursoBuscado<T> = { ok: true; curso: T; inactivo: boolean } | { ok: false; decir: string };

export function buscarCursoPorNombre<T extends { nombre: string; nivel: string; estado?: "activo" | "inactivo" }>(pedido: string, cursos: T[], ayuda = 'Preguntame "qué cursos hay" para ver la lista.', unParecido = false): CursoBuscado<T> {
  const p = normalizar(pedido);
  const etiqueta = (c: T) => (c.estado === "inactivo" ? `${c.nombre} (inactivo)` : c.nombre);
  const enLista = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} o ${xs.at(-1)}`);
  const elegir = (lista: T[]): T[] => {
    const exactos = lista.filter((c) => normalizar(c.nombre) === p);
    return exactos.length > 0 ? exactos : lista.filter((c) => normalizar(c.nombre).includes(p));
  };
  const activos = cursos.filter((c) => c.estado !== "inactivo");
  const inactivos = cursos.filter((c) => c.estado === "inactivo");
  for (const grupo of [activos, inactivos]) {
    const coinciden = p === "" ? [] : elegir(grupo);
    if (coinciden.length === 1) return { ok: true, curso: coinciden[0]!, inactivo: coinciden[0]!.estado === "inactivo" };
    if (coinciden.length > 1) return { ok: false, decir: `¿De qué curso? ${enLista(coinciden.slice(0, 3).map(etiqueta))}${coinciden.length > 3 ? " u otro" : ""}.` };
  }
  const parecidos = cursosParecidos(p.split(/\s+/).filter(Boolean), cursos);
  if (unParecido && parecidos.length === 1) return { ok: true, curso: parecidos[0]!, inactivo: parecidos[0]!.estado === "inactivo" };
  if (parecidos.length > 0) return { ok: false, decir: `No encontré ese curso. ¿Te referís a ${enLista(parecidos.slice(0, 3).map(etiqueta))}?` };
  return { ok: false, decir: `No encontré ese curso. ${ayuda}` };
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

// El mensaje que se le manda al instituto o a una familia es lo que la persona quiere DECIR, no el pedido: «avisale al instituto que
// Tomasav mañana falta» sale como «Tomasav mañana falta.». Se saca el envoltorio del pedido (verbo, «un mensaje», destinatario,
// «diciendo», «que») solo si queda texto (2 palabras o más); no se cambia ninguna otra palabra. Siempre empieza en mayúscula y termina
// con un signo de cierre.
const VERBOS_DE_PEDIDO = new Set([
  "avisa", "avisale", "avisales", "avisar", "avisarle", "avisarles",
  "decile", "deciles", "deci", "decir", "decirle", "decirles",
  "contale", "contales", "conta", "contar", "contarle", "contarles",
  "mandale", "mandales", "manda", "mandar", "mandarle", "mandarles",
  "escribile", "escribiles", "escribi", "escribir", "escribirle", "escribirles",
  "preguntale", "preguntales", "pregunta", "preguntar", "preguntarle", "preguntarles",
]);
const GERUNDIOS = new Set(["diciendo", "diciendole", "diciendoles", "avisando", "avisandole", "avisandoles", "contandole", "contandoles", "comentandole", "comentandoles"]);
const DESTINOS_CON_DE = new Set(["familia", "mama", "madre", "papa", "padre", "responsable", "tutor", "padres"]);
const DESTINOS_SOLOS = new Set(["administracion", "secretaria", "direccion", "familia", "instituto", "padres"]);

export function limpiarMensajeDictado(texto: string): string {
  const original = texto.trim().replace(/\s+/g, " ");
  if (original === "") return original;
  const tokens = original.split(" ");
  const n = tokens.map((t) => normalizar(t).replace(/[^\p{L}\p{N}]/gu, ""));
  let i = 0;
  const resto = (): string[] => tokens.slice(i);
  if (!VERBOS_DE_PEDIDO.has(n[0]!)) return cerrar(original);
  i = 1;
  if (n[i] === "un" && (n[i + 1] === "mensaje" || n[i + 1] === "aviso")) i += 2;
  // Destinatario: «al instituto», «a la administración», «a la familia (de X)», «a los padres (de X)», «al papá de X»…
  const articulo = n[i] === "al" ? 1 : n[i] === "a" && (n[i + 1] === "la" || n[i + 1] === "los") ? 2 : 0;
  if (articulo > 0) {
    const nucleo = n[i + articulo] ?? "";
    if (n[i + articulo + 1] === "de" && DESTINOS_CON_DE.has(nucleo)) {
      // «de X» (hasta 3 palabras) termina en «que» o en un gerundio; sin ellos no se sabe dónde acaba el nombre: no se toca nada.
      let fin = -1;
      for (let k = 1; k <= 4; k++) {
        const p = n[i + articulo + 1 + k];
        if (p === undefined) break;
        if (p === "que" || GERUNDIOS.has(p)) { fin = i + articulo + 1 + k; break; }
      }
      if (fin < 0) return cerrar(original);
      i = fin;
    } else if (DESTINOS_SOLOS.has(nucleo) || DESTINOS_CON_DE.has(nucleo)) {
      i += articulo + 1;
    }
  }
  if (GERUNDIOS.has(n[i] ?? "")) i++;
  if (n[i] === "que") i++;
  const queda = resto();
  if (queda.length < 2) return original;
  return cerrar(queda.join(" "));
}

export function cerrar(texto: string): string {
  const t = texto.trim();
  if (t === "") return t;
  const conMayuscula = t.charAt(0).toLocaleUpperCase("es") + t.slice(1);
  return /[.!?…)]$/.test(conMayuscula) ? conMayuscula : `${conMayuscula}.`;
}

// El mensaje lo redacta el modelo («Hola, les aviso que Tomasav mañana va a faltar.») pero no puede sumar DATOS que la persona no dio.
// `datosNuevosDelMensaje` devuelve los datos del texto que no salen de la pregunta (vacío = bien); el resto de la redacción (verbos,
// saludos, conectores: «asistir», «habrá», «comento») queda libre. Todo se compara sin tildes ni mayúsculas. Se controla:
//  - Una palabra con dígitos (18:30, 25/11, un monto): tiene que estar tal cual (sin puntuación) en la pregunta.
//  - Un día de la semana, un mes o una palabra de tiempo (hoy, mañana, ayer, semana, mes, finde, feriado…): tiene que salir de la pregunta.
//  - Un nombre propio (mayúscula inicial que no abre una oración y no es un saludo o el nombre del instituto): igual raíz que una palabra
//    de la pregunta. «Tomás» no es «Tomasav».
//  - Un motivo (lo que sigue a «porque», «ya que», «debido», «causa», «motivo» hasta el fin de la oración): sus palabras de 4 letras
//    o más (salvo las de redacción) tienen que salir de la pregunta.
export const PALABRAS_DE_REDACCION_PERMITIDAS: readonly string[] = [
  "hola", "buenas", "buen", "buenos", "dia", "dias", "tardes", "noches", "saludos", "gracias", "muchas", "atentamente", "cordial",
  "aviso", "avisamos", "avisarles", "avisarte", "avisar", "queria", "queriamos", "quiero", "queremos", "informar", "informamos",
  "contarles", "comentarles", "escribo", "escribimos", "porque", "pero", "tambien", "igual", "cuando", "desde", "hasta", "entonces",
  "solo", "sobre", "para", "como", "esta", "este", "estos", "estas", "esto", "ese", "eso", "esa", "vamos", "puede", "pueden", "podra",
  "podran", "poder", "sera", "seran", "estar", "estara", "tener", "tiene", "tienen", "hacer",
  "instituto", "familia", "clase", "clases", "cuota", "cuotas", "mensaje", "consulta",
];
const PERMITIDAS = new Set(PALABRAS_DE_REDACCION_PERMITIDAS);
const NOMBRES_DE_REDACCION = new Set(["babylon", "instituto", "ingles", "hola", "buenas", "buenos", "buen", "saludos", "gracias"]);
const PALABRAS_DE_TIEMPO = new Set([
  "lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo", ...MESES,
  "hoy", "manana", "ayer", "anteayer", "antier", "pasado", "semana", "semanas", "mes", "meses", "finde", "feriado", "feriados",
]);
const ABRE_MOTIVO = new Set(["porque", "debido", "causa", "motivo"]);
const TERMINACIONES = ["aremos", "eremos", "ando", "iendo", "aron", "ieron", "ara", "era", "ira", "aba", "ia", "ar", "er", "ir", "an", "en", "on", "as", "es", "os", "a", "e", "o", "s", "r", "n"];

function raizDe(palabra: string): string {
  for (const t of TERMINACIONES) if (palabra.length - t.length >= 3 && palabra.endsWith(t)) return palabra.slice(0, -t.length);
  return palabra;
}

const sinPuntuacion = (t: string) => normalizar(t).replace(/[^\p{L}\p{N}]/gu, "");

export function datosNuevosDelMensaje(texto: string, pregunta: string): string[] {
  const deLaPregunta = normalizar(pregunta).split(/\s+/).map(sinPuntuacion).filter(Boolean);
  const literales = new Set(deLaPregunta);
  const palabrasPregunta = palabrasDe(pregunta);
  const raices = new Set(palabrasPregunta.filter((p) => p.length >= 3).map(raizDe));
  const sale = (p: string) => palabrasPregunta.includes(p) || literales.has(p) || raices.has(raizDe(p));
  const nuevos: string[] = [];
  let enMotivo = false;
  let abreOracion = true;
  let anterior = "";
  for (const crudo of texto.split(/\s+/)) {
    const entera = sinPuntuacion(crudo);
    const eraInicio = abreOracion;
    // Una oración termina en un token que acaba con . ! ? o …; la que viene después abre otra.
    abreOracion = /[.!?…]["»”)]*$/.test(crudo);
    if (entera === "") continue;
    const yaQue = anterior === "ya" && entera === "que";
    const abre = ABRE_MOTIVO.has(entera) || yaQue;
    const dentroDelMotivo = enMotivo;
    anterior = entera;
    if (abreOracion) enMotivo = false;
    if (abre) enMotivo = !abreOracion;
    if (/\d/.test(entera)) {
      if (!literales.has(entera) && !palabrasPregunta.includes(entera)) nuevos.push(crudo);
      continue;
    }
    const palabra = entera;
    if (PALABRAS_DE_TIEMPO.has(palabra)) {
      if (!sale(palabra)) nuevos.push(palabra);
      continue;
    }
    const mayuscula = /^[¿¡"«(]*\p{Lu}/u.test(crudo);
    if (mayuscula && !eraInicio && !crudo.startsWith("¿") && !crudo.startsWith("¡") && !NOMBRES_DE_REDACCION.has(palabra)) {
      if (!sale(palabra)) nuevos.push(palabra);
      continue;
    }
    if (dentroDelMotivo && !abre && palabra.length >= 4 && !PERMITIDAS.has(palabra) && !sale(palabra)) nuevos.push(palabra);
  }
  return nuevos;
}

export const TEXTO_QUE_DIGA_EL_MENSAJE = "¿Qué querés que diga el mensaje?";

// El texto final de un mensaje dictado: el del modelo si no suma datos; si suma, el respaldo sin modelo (el último mensaje de la persona
// sin el «avisale al…»); si tampoco queda contenido, hay que preguntar. Sin pregunta (un script) se usa el texto tal cual.
export function textoDelMensajeDictado(texto: string, pregunta: string | undefined): { texto: string } | { decir: string } {
  if (pregunta === undefined) return { texto: limpiarMensajeDictado(texto) };
  const nuevos = datosNuevosDelMensaje(texto, pregunta);
  if (nuevos.length === 0) return { texto: cerrar(texto.replace(/\s+/g, " ")) };
  console.warn(`[agente] mensaje redactado descartado: ${nuevos.length} dato(s) que no dijo la persona`);
  const original = pregunta.trim().replace(/\s+/g, " ");
  const limpio = limpiarMensajeDictado(pregunta);
  const primero = normalizar(original.split(" ")[0] ?? "").replace(/[^\p{L}\p{N}]/gu, "");
  // Sin contenido: nada que decir, o un pedido del que no se pudo sacar el envoltorio («avisale al instituto»).
  const sinCambios = palabrasDe(limpio).join(" ") === palabrasDe(original).join(" ");
  if (limpio === "" || (sinCambios && VERBOS_DE_PEDIDO.has(primero))) return { decir: TEXTO_QUE_DIGA_EL_MENSAJE };
  return { texto: limpio };
}

// ¿Aparece alguna fecha, de alguna forma, en lo que dijo la persona? («hoy», «ayer», un día de la semana, 17/12, «el 17», «17 de diciembre»,
// 2026-12-17). El modelo no puede traer una fecha que la persona no dijo.
export function fechaDichaEnLaPregunta(pregunta: string): boolean {
  const q = normalizar(pregunta);
  if (/\b(hoy|ayer|anteayer|antier|antes de ayer)\b/.test(q)) return true;
  if (/\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(q)) return true;
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(q)) return true;
  if (/\b\d{1,2}\s*[/.-]\s*\d{1,2}\b/.test(q)) return true;
  if (new RegExp(`\\b\\d{1,2}\\s+de\\s+(${MESES.join("|")})\\b`).test(q)) return true;
  return /\b(el|del|dia)\s+\d{1,2}\b/.test(q);
}

// El último día anterior a `hoy` (AAAA-MM-DD) en que hubo clases, hasta `maxDias` hacia atrás; `sinClases(fecha)` dice por qué no hay (null = hay).
export function ultimoDiaConClases(hoy: string, sinClases: (fecha: string) => string | null, maxDias = 400): string | null {
  const d = new Date(`${hoy}T00:00:00.000Z`);
  for (let k = 1; k <= maxDias; k++) {
    d.setUTCDate(d.getUTCDate() - 1);
    const f = d.toISOString().slice(0, 10);
    if (sinClases(f) === null) return f;
  }
  return null;
}

// El panel de la web y Telegram muestran texto plano: aunque el prompt lo pide, los modelos escriben markdown («**7 alumnos**»,
// «* Cuotas:»). Se quitan las marcas de negrita, cursiva y títulos, y las viñetas «*» o «-» al comienzo de un renglón pasan a «•».
// No toca un asterisco suelto que no marca nada (por ejemplo «2 * 3»).
export function aTextoPlano(texto: string): string {
  return texto
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^([ \t]*)[*-][ \t]+/gm, "$1• ")
    .replace(/(^|[\s(«"])\*(?!\s)([^*\n]+?)(?<!\s)\*(?=[\s.,;:!?)»"]|$)/gm, "$1$2");
}

// El modelo pasa a AAAA-MM-DD la fecha que dijo la persona («24/11», «24 de noviembre») y a veces le pone otro año (el de su
// entrenamiento): «24/11» terminaba en 2024 o 2025 y la evaluación se rechazaba. Si la persona dijo ese día y ese mes SIN año, el año lo
// elige el servidor: el que deja la fecha más cerca de hoy (en diciembre, «10/01» es enero que viene; en enero, «24/12» es el pasado).
// Si dijo un año, o la fecha del modelo no es ese día y mes, queda como vino.
export function conElAnioMasCercano(fecha: string, pregunta: string, hoy: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha.trim());
  if (!m) return fecha;
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  const q = normalizar(pregunta);
  if (/\b\d{4}\b/.test(q) || /\b\d{1,2}\s*[/.-]\s*\d{1,2}\s*[/.-]\s*\d{2}\b/.test(q)) return fecha;
  const numerica = [...q.matchAll(/\b(\d{1,2})\s*[/.-]\s*(\d{1,2})\b/g)].some((x) => Number(x[1]) === dia && Number(x[2]) === mes);
  const conMes = [...q.matchAll(new RegExp(`\\b(\\d{1,2})\\s+de\\s+(${MESES.join("|")})\\b`, "g"))].some((x) => Number(x[1]) === dia && MESES.indexOf(x[2]!) + 1 === mes);
  if (!numerica && !conMes) return fecha;
  const anioDeHoy = Number(hoy.slice(0, 4));
  const deHoy = Date.parse(`${hoy}T00:00:00Z`);
  let mejor = fecha;
  let distancia = Infinity;
  for (const anio of [anioDeHoy - 1, anioDeHoy, anioDeHoy + 1]) {
    const candidata = `${anio}-${m[2]}-${m[3]}`;
    const t = Date.parse(`${candidata}T00:00:00Z`);
    if (Number.isNaN(t) || new Date(t).getUTCDate() !== dia) continue; // 29/02 en un año que no es bisiesto
    if (Math.abs(t - deHoy) < distancia) [mejor, distancia] = [candidata, Math.abs(t - deHoy)];
  }
  return mejor;
}
