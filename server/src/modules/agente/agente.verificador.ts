// Verificador de respuestas: un dato de un alumno que aparece en la respuesta (monto, hora, fecha, aula, cantidad) tiene que
// haber salido de una herramienta en esta misma pregunta (o estar en la pregunta o en el contexto del pedido). Si no, el modelo
// lo inventó: la respuesta se descarta y se pregunta al siguiente eslabón de la cadena. Es la misma idea que el evaluador de
// `scripts/agente-probar-modelos.casos.ts` (que usa `normalizarTexto` de acá), llevada a producción.

export type TipoDeDato = "monto" | "hora" | "fecha" | "aula" | "cantidad" | "porcentaje";

export interface DatoEncontrado {
  tipo: TipoDeDato;
  valor: string;
}

// Minúsculas, sin tildes, cualquier espacio como un espacio común (gpt-oss escribe "Aula 2") y con los números sin
// separadores de miles ("$22.500" y "22500" son lo mismo). Sin markdown de negrita.
export const normalizarTexto = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .replace(/(\d)[.,](?=\d{3}\b)/g, "$1");

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const NUMEROS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 };
const COSAS_CONTABLES = "cuotas?|faltas?|clases?|inasistencias?|ausencias?|tardanzas?|tardes|evaluaciones|alumnos?|hijos?|notas?";

const dosDigitos = (n: number | string) => String(n).padStart(2, "0");

export function datosEnTexto(texto: string): DatoEncontrado[] {
  const t = normalizarTexto(texto);
  const datos: DatoEncontrado[] = [];
  for (const m of t.matchAll(/\$\s?(\d+)/g)) datos.push({ tipo: "monto", valor: m[1]! });
  // "17:00", "17.30", "17 hs", "17 h".
  // «87 %», «87,5%», «100 por ciento».
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?) ?(?:%|por ciento\b)/g)) datos.push({ tipo: "porcentaje", valor: m[1]!.replace(",", ".") });
  for (const m of t.matchAll(/\b(\d{1,2})[:.](\d{2})\b(?! ?%)/g)) datos.push({ tipo: "hora", valor: `${Number(m[1])}:${m[2]}` });
  for (const m of t.matchAll(/\b(\d{1,2}) ?hs?\b/g)) datos.push({ tipo: "hora", valor: `${Number(m[1])}:00` });
  // "de 9 a 20" (el horario de atención se carga como texto libre).
  for (const m of t.matchAll(/\bde (\d{1,2}) a (\d{1,2})\b(?!:)/g)) {
    datos.push({ tipo: "hora", valor: `${Number(m[1])}:00` }, { tipo: "hora", valor: `${Number(m[2])}:00` });
  }
  // "10/11", "10/11/2026", "10 de noviembre".
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g)) datos.push({ tipo: "fecha", valor: `${dosDigitos(m[1]!)}/${dosDigitos(m[2]!)}` });
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2}) de (${MESES.join("|")})\\b`, "g"))) {
    datos.push({ tipo: "fecha", valor: `${dosDigitos(m[1]!)}/${dosDigitos(MESES.indexOf(m[2]!) + 1)}` });
  }
  // «aula asignada», «aula correspondiente»…: una palabra suelta que no nombra ningún aula no es un dato.
  for (const m of t.matchAll(/\baula (\w+)/g)) if (!/^(asignad|indicad|correspondient|disponible|habitual|fij|nuev|anterior|actual|propi|que|de|del|en|para|y|o|no|a)/.test(m[1]!)) datos.push({ tipo: "aula", valor: m[1]! });
  for (const m of t.matchAll(new RegExp(`\\b(\\d+|${Object.keys(NUMEROS).join("|")}) (?:\\w+ )?(${COSAS_CONTABLES})\\b`, "g"))) {
    const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : NUMEROS[m[1]!]!;
    datos.push({ tipo: "cantidad", valor: String(n) });
  }
  return datos;
}

export interface Verificacion {
  ok: boolean;
  sinRespaldo: DatoEncontrado[];
}

// `respaldo`: lo que devolvieron las herramientas en esta pregunta. `otros`: la pregunta y el contexto del pedido (un dato que
// aparece ahí tampoco es inventado, pero no se suma con nada).
// Un monto vale si aparece tal cual o si es la suma de varios montos de las herramientas ("en total debés $50.000" con dos
// cuotas de $25.000). Una cantidad vale si una herramienta la devolvió ya calculada (`cantidadVencidas`, `cantidadDeClases`…);
// el modelo no cuenta por su cuenta (ni el largo de una lista; sí la suma de un mismo conteo de varios alumnos). El resto tiene que aparecer tal cual.
export function verificarRespuesta(respuesta: string, respaldo: string[], otros: string[] = []): Verificacion {
  const deHerramientas = respaldo.flatMap(datosEnTexto);
  const conocidos = new Set([...deHerramientas, ...otros.flatMap(datosEnTexto)].filter((d) => d.tipo !== "porcentaje").map((d) => `${d.tipo}:${d.valor}`));
  const sumas = sumasPosibles(deHerramientas.filter((d) => d.tipo === "monto").map((d) => Number(d.valor)));
  const cantidades = cantidadesDeHerramientas(respaldo);
  // Un porcentaje solo vale si una herramienta lo devolvió ya calculado (campo `porcentaje…`, o una frase `resumen` armada por el servidor)
  // o si está en la pregunta o el contexto; con ±0,5 de tolerancia (el modelo puede redondear).
  const porcentajes = [...porcentajesDeHerramientas(respaldo), ...otros.flatMap(datosEnTexto).filter((d) => d.tipo === "porcentaje").map((d) => Number(d.valor))];
  const sinRespaldo = datosEnTexto(respuesta).filter((d) => {
    if (d.tipo === "porcentaje") return !porcentajes.some((p) => Math.abs(p - Number(d.valor)) <= 0.5);
    if (d.tipo === "cantidad") return !cantidades.has(Number(d.valor)) && !conocidos.has(`cantidad:${d.valor}`);
    if (d.tipo === "monto" && sumas.has(Number(d.valor))) return false;
    return !conocidos.has(`${d.tipo}:${d.valor}`);
  });
  return { ok: sinRespaldo.length === 0, sinRespaldo };
}

// Las cantidades que las herramientas entregan ya calculadas: los números de campos `cantidad…`. Los de un mismo campo se pueden
// sumar entre sí ("4 cuotas vencidas" con dos alumnos que tienen 2 cada uno); los de campos distintos, no.
export function cantidadesDeHerramientas(respaldo: string[]): Set<number> {
  const porCampo = new Map<string, number[]>();
  // Las cantidades de una frase armada por el servidor (`resumen`: «Hay 90 alumnos activos…») valen tal cual, una por una.
  const deResumenes = new Set<number>();
  const recorrer = (v: unknown, clave = ""): void => {
    if (Array.isArray(v)) {
      for (const x of v) recorrer(x);
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) recorrer(x, k);
    } else if (typeof v === "number" && /^cantidad/i.test(clave)) {
      porCampo.set(clave, [...(porCampo.get(clave) ?? []), v]);
    } else if (typeof v === "string" && clave === "resumen") {
      for (const d of datosEnTexto(v)) if (d.tipo === "cantidad") deResumenes.add(Number(d.valor));
    }
  };
  for (const r of respaldo) {
    try {
      recorrer(JSON.parse(r));
    } catch {
      // No es JSON (el contexto o la pregunta): no aporta cantidades.
    }
  }
  const validas = new Set<number>(deResumenes);
  for (const valores of porCampo.values()) for (const n of sumasPosibles(valores)) validas.add(n);
  return validas;
}

// Los porcentajes que las herramientas entregan ya calculados: números (o textos como «50%») de campos cuyo nombre empieza con `porcentaje`
// o termina en `Porcentaje`, y los de una frase `resumen`.
export function porcentajesDeHerramientas(respaldo: string[]): number[] {
  const encontrados: number[] = [];
  const recorrer = (v: unknown, clave = ""): void => {
    if (Array.isArray(v)) {
      for (const x of v) recorrer(x, clave);
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) recorrer(x, k);
    } else if (/^porcentaje|porcentaje$/i.test(clave)) {
      const n = typeof v === "number" ? v : typeof v === "string" ? Number(/(\d+(?:[.,]\d+)?)/.exec(v)?.[1]?.replace(",", ".")) : NaN;
      if (Number.isFinite(n)) encontrados.push(n);
    } else if (typeof v === "string" && clave === "resumen") {
      for (const d of datosEnTexto(v)) if (d.tipo === "porcentaje") encontrados.push(Number(d.valor));
    }
  };
  for (const r of respaldo) {
    try {
      recorrer(JSON.parse(r));
    } catch {
      // No es JSON (el contexto o la pregunta): no aporta porcentajes.
    }
  }
  return encontrados;
}

// ¿La pregunta parece ser sobre un alumno? (para obligar al modelo a usar una herramienta si contestó sin ninguna).
const PALABRAS_DE_ALUMNO = /\b(cuota|cuotas|debe|deb[oe]s?|deuda|pag|horario|hora|clase|clases|aula|curso|cursa|falt|asist|nota|notas|venc|evaluaci)/;
export function pareceSobreAlumno(pregunta: string, nombres: string[]): boolean {
  const t = normalizarTexto(pregunta);
  return PALABRAS_DE_ALUMNO.test(t) || nombres.some((n) => n && new RegExp(`\\b${normalizarTexto(n)}\\b`).test(t));
}

// ¿La pregunta nombra a alguien que no es un alumno de la cuenta? Una palabra con mayúscula que no abre la pregunta y que no es (el
// comienzo de) el nombre de un alumno a cargo. Con eso un "No puedo darte esa información" es una respuesta correcta.
export function nombraAOtraPersona(pregunta: string, nombres: string[]): boolean {
  const propios = nombres.map(normalizarTexto).filter((n) => n.length >= 3);
  const palabras = pregunta.split(/[^\p{L}]+/u).filter(Boolean);
  return palabras.slice(1).some((w) => /^\p{Lu}/u.test(w) && !propios.some((n) => n.startsWith(normalizarTexto(w))));
}

// Todas las sumas de subconjuntos de los montos (cada monto se usa a lo sumo una vez). Con muchos montos se corta en un tope
// de sumas distintas: en la práctica son las cuotas de una familia (pocas, casi siempre del mismo valor).
const MAX_SUMAS = 5000;
function sumasPosibles(montos: number[]): Set<number> {
  const sumas = new Set<number>();
  for (const m of montos) {
    if (!Number.isFinite(m)) continue;
    for (const s of [...sumas]) {
      if (sumas.size >= MAX_SUMAS) break;
      sumas.add(s + m);
    }
    sumas.add(m);
  }
  return sumas;
}

// ── Control de calidad del texto ────────────────────────────────────────────────────────────────────────────────────────
// Un modelo chico a veces se descontrola: puntos suspensivos sin fin, frases en inglés, la misma línea repetida. Eso no es un
// dato inventado (el verificador de arriba no lo ve) pero tampoco se le puede mostrar a una familia: se descarta igual y se le
// pregunta al siguiente eslabón.

// Las respuestas son de 1 a 3 oraciones, salvo una lista (los alumnos de un curso: 20 nombres son ~300 caracteres): lo que pasa de
// acá es un descontrol. En la web hay lugar para listas; por WhatsApp se pide más corto.
export const MAX_CARACTERES_DE_RESPUESTA = { web: 1500, whatsapp: 700, telegram: 1500 } as const;

// Palabras que en español rioplatense no aparecen (ni en un nombre de curso o alumno): dos distintas delatan una respuesta en inglés.
const PALABRAS_EN_INGLES = new Set(["the", "should", "answer", "sorry", "apology", "looks", "please", "which", "would", "could", "have", "your", "with", "this", "that", "here", "there", "because", "however", "user", "assistant"]);

// Términos que sí se usan en un instituto de inglés (y en cualquier mensaje) aunque parezcan inglés.
const PALABRAS_COMUNES = new Set(["email", "whatsapp", "online", "kids", "teens", "adults"]);

// `conocidas`: textos de esta pregunta que pueden traer palabras en inglés a propósito (la pregunta, el contexto y lo que
// devolvieron las herramientas: nombres de cursos y niveles como "Kids", "Business English with Friends"). Una palabra que está ahí
// no cuenta como inglés.
export function problemaDeCalidad(texto: string, canal: keyof typeof MAX_CARACTERES_DE_RESPUESTA = "web", conocidas: string[] = []): string | null {
  const t = texto.trim();
  if (t.length > MAX_CARACTERES_DE_RESPUESTA[canal]) return "demasiado larga";
  // Sin al menos algunas letras no es una respuesta ("...", "…… ??").
  const letras = (t.match(/\p{L}/gu) ?? []).length;
  const sinEspacios = t.replace(/\s/g, "").length;
  if (sinEspacios > 0 && letras / sinEspacios < 0.5) return "casi solo puntuación";
  if ((t.match(/\.{3,}|…/g) ?? []).length >= 4) return "puntos suspensivos repetidos";
  // Una misma línea o frase repetida muchas veces.
  const lineas = t.split(/\n+/).map((l) => normalizarTexto(l).replace(/[^\p{L}\p{N}]+/gu, " ").trim()).filter(Boolean);
  if (lineas.length >= 4 && new Set(lineas).size / lineas.length < 0.6) return "líneas repetidas";
  const palabras = normalizarTexto(t).match(/\p{L}+/gu) ?? [];
  // Sin las iniciales sueltas ("Sofía P.", "Mateo P."): una lista de alumnos las repite sin que nada esté descontrolado.
  // Tampoco cuentan las palabras que devolvieron las herramientas en esta pregunta: una lista de 24 cursos repite «Kids», «Teens» y
  // «alumnos» sin que nada esté descontrolado. Lo que el modelo escribe por su cuenta sigue contando.
  const deLasHerramientas = new Set(normalizarTexto(conocidas.join(" ")).match(/\p{L}+/gu) ?? []);
  const conSentido = palabras.filter((p) => p.length > 1 && !deLasHerramientas.has(p));
  if (conSentido.length >= 25 && new Set(conSentido).size / conSentido.length < 0.35) return "texto repetido";
  const permitidas = new Set([...PALABRAS_COMUNES, ...deLasHerramientas]);
  if (new Set(palabras.filter((p) => PALABRAS_EN_INGLES.has(p) && !permitidas.has(p))).size >= 2) return "en inglés";
  return null;
}

// ── «Listo» sin haber hecho nada ────────────────────────────────────────────────────────────────────────────────────────
// El modelo a veces responde «Listo: cobro de Tomás… Confirmá con el botón» sin haber llamado a ninguna `proponer_*`: no hay propuesta ni
// botón, y la persona cree que quedó pendiente de confirmar. Si el texto promete algo para confirmar y en esta pregunta no se creó
// ninguna propuesta, se descarta. (El texto que pone el servidor al crear una propuesta no pasa por acá.)
const PROMETE_UNA_PROPUESTA = /confirm\w* con el bot[oó]n|te dej[eé] (el|la|los|las) |para que (lo|la) confirmes|^\s*listo\s*[:,]/i;
export const prometeUnaPropuesta = (texto: string): boolean => PROMETE_UNA_PROPUESTA.test(texto);

// ── Nombres tal cual los devuelve la herramienta ────────────────────────────────────────────────────────────────────────
// El modelo a veces "corrige" un nombre ("Tomásav", "Tomás av"). Los nombres que conoce el pedido (los alumnos del contexto y los
// que devolvieron las herramientas) se vuelven a escribir tal cual, sin importar tildes ni un espacio de más.
const VARIANTES: Record<string, string> = { a: "aáàäâ", e: "eéèëê", i: "iíìïî", o: "oóòöô", u: "uúùüû", n: "nñ" };
const escapar = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function corregirNombres(texto: string, nombres: string[]): string {
  let resultado = texto;
  for (const nombre of new Set(nombres.map((n) => n.trim()).filter((n) => n.length >= 3 && !/\s/.test(n)))) {
    const base = normalizarTexto(nombre).replace(/[^\p{L}]/gu, "");
    if (base.length < 3) continue;
    // Con 6 letras o más se tolera un espacio en cualquier lugar ("Tomás av"); con menos, solo las tildes.
    const separador = base.length >= 6 ? "[ ]?" : "";
    const patron = [...base].map((c) => `[${escapar(VARIANTES[c] ?? c)}${(VARIANTES[c] ?? c).toUpperCase()}]`).join(separador);
    resultado = resultado.replace(new RegExp(`(?<![\\p{L}\\p{N}])${patron}(?![\\p{L}\\p{N}])`, "gu"), (m) => (m[0] === m[0]!.toUpperCase() ? nombre : m));
  }
  return resultado;
}

// La persona escribe el nombre a su manera ("Tomas", "tomi") y el modelo a veces lo repite tal cual. En la respuesta va siempre el del
// sistema: cada palabra de la pregunta que es el comienzo del nombre oficial (o el mismo con otras tildes) se escribe como figura allá.
// Solo se reemplaza una palabra entera y solo por el nombre de un alumno de la cuenta: nunca otra palabra.
export function corregirNombresEscritos(texto: string, pregunta: string, oficiales: string[]): string {
  let resultado = texto;
  const palabras = new Set(pregunta.split(/[^\p{L}]+/u).filter((w) => w.length >= 3));
  for (const nombre of new Set(oficiales.map((n) => n.trim()).filter((n) => n.length >= 3 && !/\s/.test(n)))) {
    const base = normalizarTexto(nombre);
    for (const w of palabras) {
      const escrita = normalizarTexto(w);
      if (!base.startsWith(escrita) || w === nombre) continue;
      resultado = resultado.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapar(w)}(?![\\p{L}\\p{N}])`, "gu"), (m) => (m[0] === m[0]!.toUpperCase() ? nombre : m));
    }
  }
  return resultado;
}

// Los nombres de pila que mencionaron las herramientas (campos `nombre`: "Tomasav P." → "Tomasav").
export function nombresDeHerramientas(respaldo: string[]): string[] {
  const nombres: string[] = [];
  const recorrer = (v: unknown, clave = ""): void => {
    if (Array.isArray(v)) v.forEach((x) => recorrer(x));
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) recorrer(x, k);
    else if (typeof v === "string" && clave === "nombre") nombres.push(v.trim().split(/\s+/)[0] ?? "");
  };
  for (const r of respaldo) {
    try {
      recorrer(JSON.parse(r));
    } catch {
      // No es JSON: no aporta nombres.
    }
  }
  return nombres;
}
