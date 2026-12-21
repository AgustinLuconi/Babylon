// cubre: agente
// El asistente por HTTP (POST /api/agente/chat) contra la API de pruebas, que corre con el modelo simulado (LLM_MODE=fake: la batería nunca usa proveedores reales):
// sesión obligatoria, los cuatro roles, validación del cuerpo, conversaciones ajenas como 404, lo que queda guardado y el límite
// de 20 preguntas cada 10 minutos por cuenta. Nunca llama a un modelo. Requiere la API levantada.
//
// El límite vive en la memoria de la API: si se corre de nuevo antes de 10 minutos sin reiniciarla, la cuenta "multi" ya está
// en el límite (la prueba del límite lo tolera; el resto de las cuentas hace pocas preguntas).
import { PrismaClient } from "@prisma/client";
const TEXTO_FALSO = "Respuesta de prueba del asistente (LLM_MODE=fake).";
import { ok } from "./_check";
import { CLAVE, crearMundo, email, limpiarMundo, P } from "./_mundo-avisos";

const API = "http://localhost:4000";
const prisma = new PrismaClient();

async function login(quien: string, rolElegido?: string): Promise<string> {
  const cuerpo = { email: email(quien), password: CLAVE, ...(rolElegido ? { rolElegido } : {}) };
  const r = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  return ((await r.json()) as { token: string }).token;
}

interface Respuesta {
  status: number;
  cuerpo: { conversacionId?: string; respuesta?: string; acciones?: unknown[]; error?: string; detalles?: Record<string, unknown> };
}
async function preguntar(token: string | null, cuerpo: unknown, crudo = false): Promise<Respuesta> {
  const r = await fetch(`${API}/api/agente/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: crudo ? (cuerpo as string) : JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  return { status: r.status, cuerpo: texto ? JSON.parse(texto) : {} };
}

interface Abierta {
  conversacionId: string;
  mensajes: { autor: string; texto: string }[];
}
async function conversacion(token: string | null, metodo: "GET" | "POST"): Promise<{ status: number; cuerpo: Abierta | null }> {
  const r = await fetch(`${API}/api/agente/conversacion`, { method: metodo, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(metodo === "POST" ? { body: "{}" } : {}) });
  const texto = await r.text();
  return { status: r.status, cuerpo: texto ? (JSON.parse(texto) as Abierta | null) : null };
}

// Dictado: POST /api/agente/voz?duracion=… con el audio crudo. La batería deja la clave de Groq vacía: nunca se llama a Groq.
async function dictar(token: string | null, audio: Uint8Array | null, tipo: string, duracion: string | null = "5"): Promise<{ status: number; cuerpo: { ok?: boolean; mensaje?: string; texto?: string; error?: string } }> {
  const r = await fetch(`${API}/api/agente/voz${duracion === null ? "" : `?duracion=${duracion}`}`, {
    method: "POST",
    headers: { "Content-Type": tipo, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(audio ? { body: audio } : {}),
  });
  const texto = await r.text();
  return { status: r.status, cuerpo: texto ? JSON.parse(texto) : {} };
}

async function borrarLoDelAgente() {
  await prisma.usoHerramientaAgente.deleteMany({ where: { usuarioId: { startsWith: P } } });
  await prisma.conversacionAgente.deleteMany({ where: { usuarioId: { startsWith: P } } });
}

(async () => {
  const m = await crearMundo(prisma);
  await borrarLoDelAgente();
  try {
    const [padre, ajeno, secre, profe, admin, multi] = [await login("padre"), await login("ajeno"), await login("secre"), await login("profe"), await login("admin"), await login("multi", "profesor")];

    ok("sin sesión: 401", (await preguntar(null, { mensaje: "hola" })).status, 401);

    const r1 = await preguntar(padre, { mensaje: "¿Debo algo?" });
    ok("un responsable pregunta: 200 con la respuesta del modelo simulado", `${r1.status} ${r1.cuerpo.respuesta}`, `200 ${TEXTO_FALSO}`);
    ok("trae el id de la conversación y ninguna acción", `${typeof r1.cuerpo.conversacionId} ${JSON.stringify(r1.cuerpo.acciones)}`, "string []");
    const id = r1.cuerpo.conversacionId!;

    const r2 = await preguntar(padre, { conversacionId: id, mensaje: "¿Y Luna?" });
    ok("sigue la misma conversación", `${r2.status} ${r2.cuerpo.conversacionId === id}`, "200 true");

    const guardada = await prisma.conversacionAgente.findUnique({ where: { id }, include: { mensajes: { orderBy: { orden: "asc" } } } });
    ok("la conversación es de la cuenta, el rol y el canal de la sesión", `${guardada?.usuarioId} ${guardada?.rol} ${guardada?.canal}`, `${m.padre} padre web`);
    ok("quedaron las dos preguntas y las dos respuestas, en orden", JSON.stringify(guardada?.mensajes.map((x) => x.autor)), JSON.stringify(["usuario", "asistente", "usuario", "asistente"]));
    ok("la respuesta guardada dice que la dio el modelo simulado", guardada?.mensajes[1]?.modelo ?? null, "fake");

    const deOtro = await preguntar(ajeno, { conversacionId: id, mensaje: "hola" });
    ok("otra familia no puede seguir esa conversación: 404", deOtro.status, 404);
    ok("el 404 no confirma de quién es", JSON.stringify(deOtro.cuerpo).includes(m.padre), false);
    ok("tampoco la secretaría (otra cuenta): 404", (await preguntar(secre, { conversacionId: id, mensaje: "hola" })).status, 404);
    ok("un id que no existe: 404", (await preguntar(padre, { conversacionId: "no-existe", mensaje: "hola" })).status, 404);
    ok("con los 404 no se agregó nada a la conversación", await prisma.mensajeAgente.count({ where: { conversacionId: id } }), 4);

    // Retomar y reiniciar: la última conversación es de la cuenta (y del rol), nunca la de otra.
    ok("sin sesión no hay conversación que retomar: 401", (await conversacion(null, "GET")).status, 401);
    const ultima = await conversacion(padre, "GET");
    ok("la última conversación de la familia vuelve con sus 4 mensajes en orden", `${ultima.status} ${ultima.cuerpo?.conversacionId === id} ${ultima.cuerpo?.mensajes.map((x) => x.autor).join(",")}`, `200 true usuario,asistente,usuario,asistente`);
    ok("otra familia no recibe esa conversación (no tiene ninguna)", JSON.stringify((await conversacion(ajeno, "GET")).cuerpo), "null");
    const nueva = await conversacion(padre, "POST");
    ok("«Nueva conversación» crea una vacía y distinta", `${nueva.status} ${nueva.cuerpo?.conversacionId !== id} ${nueva.cuerpo?.mensajes.length}`, "200 true 0");
    ok("repetirla no acumula conversaciones vacías", (await conversacion(padre, "POST")).cuerpo?.conversacionId, nueva.cuerpo?.conversacionId);
    ok("la que se retoma ahora es la nueva", (await conversacion(padre, "GET")).cuerpo?.conversacionId, nueva.cuerpo?.conversacionId);
    ok("y la vieja sigue guardada con sus mensajes", await prisma.mensajeAgente.count({ where: { conversacionId: id } }), 4);

    for (const [quien, token] of [["secretaría", secre], ["profesor", profe], ["administración", admin]] as const) {
      ok(`${quien} también usa el asistente`, (await preguntar(token, { mensaje: "hola" })).status, 200);
    }

    ok("mensaje vacío: 400", (await preguntar(secre, { mensaje: "   " })).status, 400);
    ok("mensaje de más de 1000 caracteres: 400", (await preguntar(secre, { mensaje: "a".repeat(1001) })).status, 400);
    ok("un campo de más: 400", (await preguntar(secre, { mensaje: "hola", rol: "admin" })).status, 400);
    ok("un cuerpo que no es JSON: 400", (await preguntar(secre, "{no es json", true)).status, 400);

    // Límite por cuenta: la de "multi" pregunta hasta que la frenan.
    let permitidas = 0;
    let frenada: Respuesta | null = null;
    for (let i = 0; i < 42 && !frenada; i++) {
      const r = await preguntar(multi, { mensaje: "hola" });
      if (r.status === 429) frenada = r;
      else permitidas++;
    }
    ok("el límite frena a la cuenta con 429 después de 40 preguntas como mucho", `${frenada?.status} ${permitidas <= 40}`, "429 true");
    ok("el mensaje del límite está en castellano", /muchas preguntas seguidas/.test(frenada?.cuerpo.error ?? ""), true);
    ok("el límite es por cuenta: otra cuenta sigue preguntando", (await preguntar(admin, { mensaje: "hola" })).status, 200);

    // Dictado por voz (sin clave de Groq: el audio válido llega hasta el servicio y responde que todavía no puede escuchar).
    const AUDIO = new Uint8Array(2000).fill(7);
    ok("dictar sin sesión: 401", (await dictar(null, AUDIO, "audio/webm")).status, 401);
    ok("dictar sin la duración: 400", (await dictar(padre, AUDIO, "audio/webm", null)).status, 400);
    ok("dictar con una duración que no es un número: 400", (await dictar(padre, AUDIO, "audio/webm", "mucho")).status, 400);
    ok("dictar con una duración de 0: 400", (await dictar(padre, AUDIO, "audio/webm", "0")).status, 400);
    ok("dictar con un tipo de audio que no se admite: 400", (await dictar(padre, AUDIO, "audio/wav")).status, 400);
    ok("dictar con un cuerpo que no es audio: 400", (await dictar(padre, AUDIO, "text/plain")).status, 400);
    ok("dictar con el cuerpo vacío: 400", (await dictar(padre, new Uint8Array(0), "audio/webm")).status, 400);
    const pesado = await dictar(padre, new Uint8Array(1_048_577).fill(7), "audio/webm");
    ok("dictar con más de 1 MB: 200 con ok falso y el texto de «muy pesado»", `${pesado.status} ${pesado.cuerpo.ok} ${/muy pesado/.test(pesado.cuerpo.mensaje ?? "")}`, "200 false true");
    const enorme = await dictar(padre, new Uint8Array(2_200_000).fill(7), "audio/webm");
    ok("dictar con más de 2 MB: lo corta el límite del cuerpo (4xx, nunca 500)", enorme.status >= 400 && enorme.status < 500, true);
    for (const [quien, token, tipo] of [["padre", padre, "audio/webm;codecs=opus"], ["secretaría", secre, "audio/mp4"], ["profesor", profe, "audio/ogg"], ["administrador", admin, "audio/webm"]] as const) {
      const r = await dictar(token, AUDIO, tipo);
      ok(`${quien} dicta (${tipo}): 200, ok falso, «todavía no puedo escuchar audios»`, `${r.status} ${r.cuerpo.ok} ${r.cuerpo.mensaje === "Todavía no puedo escuchar audios. Escribime el mensaje, por favor."}`, "200 false true");
    }

    // Auditoría: sin proveedor no se usó ninguna herramienta.
    ok("el modelo simulado no usa herramientas", await prisma.usoHerramientaAgente.count({ where: { usuarioId: { startsWith: P }, herramienta: { not: "uso_de_tokens" } } }), 0);
  } catch (e) {
    ok("sin excepciones", String(e), "ninguna");
  } finally {
    await borrarLoDelAgente();
    await limpiarMundo(prisma);
    await prisma.$disconnect();
    process.exit(0);
  }
})();
