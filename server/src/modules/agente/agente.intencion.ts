import { normalizar } from "./agente.formato";

// ¿La persona está pidiendo HACER algo (cobrar, inscribir, mandar un mensaje, tomar asistencia…) o solo consultando? Las herramientas
// de acción (`Herramienta.esAccion`) pesan ~1.000–2.000 tokens en cada pedido: solo se ofrecen cuando se pide una acción. Es una ayuda
// para ahorrar tokens, no un permiso: los permisos se validan igual al ejecutar cada herramienta. Si un pedido no se reconoce, el modelo
// le pide a la persona que lo diga con el verbo («cobrá…», «inscribí…»). Sin mirar mayúsculas ni tildes, por palabra completa.

const MESES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";

// Formas de pedir un verbo en -ar («cobrá», «cobrar», «cobrale», «cobrame», «que cobren», «que cobre»…) a partir de su raíz. Se arman por
// raíz y no con una lista de palabras sueltas: un pedido dicho de una forma que no estaba en la lista («necesito que le cobren…») dejaba al
// modelo sin la herramienta y terminaba contestando «Listo» sin haber hecho nada. Solo formas de pedido: «cobros» (un sustantivo) o
// «publicaron» (una consulta) no cuentan.
const pedirAr = (raiz: string): RegExp => new RegExp(`\\b${raiz}(a|as|ar|arla|arlo|arlas|arlos|ale|ales|arle|arles|ame|alo|ala|alas|alos|e|en|es|emos|ele|eles|elo|ue|uen|ues|uele|uelo)\\b`);
const pedirIr = (raiz: string): RegExp => new RegExp(`\\b${raiz}(a|an|as|i|ir|irla|irlo|irlas|irlos|ile|iles|irle|irles|ime|ilo)\\b`);

// Verbos y frases que, en cualquier mensaje, son un pedido (texto ya normalizado: sin tildes ni mayúsculas). Algún falso positivo (una
// consulta con «anotaciones») solo cuesta tokens: los permisos se validan igual.
const PEDIDOS: RegExp[] = [
  // cobro y pagos
  pedirAr("cobr"),
  pedirAr("registr"),
  // inscripción
  pedirIr("inscrib"),
  pedirAr("anot"),
  // mensajes a una familia o al instituto
  pedirAr("mand"),
  pedirIr("escrib"),
  pedirAr("avis"),
  pedirAr("comunic"),
  /\b(decile|deciles|decirle|decirles|deci|digale|digales|contale|contales|contarle|contarles)\b/,
  /\bpregunt(a|ale|ar)\b.*\bal instituto\b/,
  // observaciones
  /\bdej(a|ale|ar|arle)\b/,
  /\bponele\b/,
  /\bpone\s+(un|una|el|la|le|nota|presente|ausente|falta|\d)/,
  /\bagreg(a|ale|ar|arle)\b/,
  // profesor
  /\btom(a|ar|ale|ales|en|e|es)\s+(la\s+)?asistencia\b/,
  pedirAr("justific"),
  /\bcre(a|ar|ale|e|en|es|ame)\s+(un |una |el |la |otro |otra )?(nuevo |nueva )?(cuenta|examen|evaluacion|prueba|test|parcial|quiz)\b/,
  /\b(armar?|agenda|agendar?)\s+(un |una |el |la |otro |otra )?(nuevo |nueva )?(examen|evaluacion|prueba|test|parcial|quiz)\b/,
  pedirAr("carg"),
  pedirAr("public"),
  /\bsin clases?\b/,
  /\b(no hubo|no hay|no hubieron|no se dio|no se dicto|suspend\w*)\s+(la\s+|las\s+)?clases?\b/,
  // cuentas
  /\b(dale|darle|da|dar)\s+acceso\b/,
];

// Palabras que, si el mensaje es una pregunta, suelen ser una consulta («¿quién faltó ayer?», «¿cuántos ausentes hubo?»).
// «Tomasav pagó noviembre» es un pedido de cobro; «¿pagó noviembre Tomasav?», una consulta.
const AMBIGUAS: RegExp[] = [/\bfalto\b/, /\bfaltaron\b/, /\bpresentes?\b/, /\bausentes?\b/, new RegExp(`\\bpag(o|aron)\\s+(la |las |el |los |todo|todas|todos|${MESES})`)];

function esPregunta(normalizado: string, original: string): boolean {
  return /[?¿]/.test(original) || /^(cuanto|cuantos|cuantas|cuando|cual|cuales|quien|quienes|como|que|donde|por que)\b/.test(normalizado);
}

function pide(mensaje: string): boolean {
  const n = normalizar(mensaje).replace(/[¿?¡!.,;:]+/g, " ").replace(/\s+/g, " ").trim();
  if (n === "") return false;
  if (PEDIDOS.some((r) => r.test(n))) return true;
  return !esPregunta(normalizar(mensaje), mensaje) && AMBIGUAS.some((r) => r.test(n));
}

// Los últimos 3 mensajes de la persona (el actual primero): un pedido puede venir en dos tiempos («inscribí a Amparo» … «Nadia Sosa»).
export function pideUnaAccion(mensajes: string[]): boolean {
  return mensajes.slice(0, 3).some(pide);
}

// ¿Pregunta cómo USAR el sistema («¿cómo veo las notas?», «¿dónde cargo la asistencia?», «¿cómo se publican?», «mostrame cómo…»)? Sin
// esto el modelo leía «cómo veo las notas» como «qué notas tiene mi hijo» y consultaba los datos en vez de abrir el tutorial. «Cómo está /
// cómo le va» (una consulta sobre un alumno) no entra: sus verbos no están en la lista. Tampoco «cómo pago» (es la pregunta por los
// medios de pago). Es solo una indicación para el modelo: no da ni quita ninguna herramienta.
const VERBOS_DE_USO = [
  "ver", "veo", "ve", "ven", "hago", "hacer", "hace", "cargo", "cargar", "carga", "cargan", "publico", "publicar", "publica", "publican",
  "tomo", "tomar", "toma", "escribo", "escribir", "escribe", "registro", "registrar", "registra", "inscribo", "inscribir", "inscribe",
  "creo", "crear", "crea", "configuro", "configurar", "configura", "reviso", "revisar", "revisa", "mando", "mandar", "manda", "respondo",
  "responder", "responde", "cobro", "cobrar", "cobra", "uso", "usar", "usa", "marco", "marcar", "marca", "agrego", "agregar", "agrega",
  "cambio", "cambiar", "cambia", "justifico", "justificar", "justifica", "encuentro", "busco", "buscar", "entro", "entrar", "accedo", "acceder",
].join("|");
const PREGUNTA_DE_USO = new RegExp(`^(como|donde) ((puedo|tengo que|hay que|debo|se) )?(${VERBOS_DE_USO})(le|les|la|lo|las|los|me)?\\b`);
const PIDE_TUTORIAL = /\b(mostrame|ensename|explicame) (como|el tutorial|un tutorial)\b|\btutorial\b/;

export function preguntaComoUsar(mensaje: string): boolean {
  const n = normalizar(mensaje).replace(/[¿?¡!.,;:]+/g, " ").replace(/\s+/g, " ").trim();
  return PREGUNTA_DE_USO.test(n) || PIDE_TUTORIAL.test(n);
}
