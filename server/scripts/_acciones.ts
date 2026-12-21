// cubre: acciones, agente, chats, telegram
// El motor de acciones contra la base real (mundo de prueba): el asistente solo propone y la persona confirma. Confirmar manda el mensaje
// al instituto con el caso de uso de siempre, a nombre de la cuenta (no «el sistema»), una sola vez aunque se toque dos veces a la vez;
// otra cuenta, otro canal o una propuesta vencida no ejecutan nada; una nueva reemplaza a la anterior; los topes (30 por día en Telegram,
// 5 mensajes por hora) y una cuenta desactivada entre proponer y confirmar. Desde la sección 15, las siete acciones del profesor (tanda A2):
// asistencia, justificar, evaluación, notas, publicar, observación y sin clases, cada una de punta a punta (proponer → confirmar → el dato
// quedó como se mostró, a nombre del profesor) con curso ajeno, nombres ambiguos o inexistentes, reglas de fecha y «cambió algo». Arma sus propios services con un tablero propio: nunca sale a
// la red ni llama a un proveedor. Desde la sección 24, las de secretaría y administración (tanda A3): cobro (el monto sale del sistema, límites de 10 alumnos
// y 24 cuotas, medio obligatorio), mensaje a una familia (tope de 20 por hora), observación del instituto, inscripción con un responsable existente y
// «abrir crear cuenta» (solo administración, solo web), más el recorrido completo con un modelo falso.
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { autorActual } from "../src/core/autoria";
import { TableroDeAnuncios } from "../src/core/eventos";
import type { EventosDelSistema } from "../src/eventos";
import { PrismaAccionRepository } from "../src/modules/acciones/accion.repository.prisma";
import { AccionService } from "../src/modules/acciones/accion.service";
import { accionMensajeAlInstituto, RegistroDeAcciones } from "../src/modules/acciones/accion.tipos";
import { accionesDelProfesor } from "../src/modules/acciones/accion.profesor";
import { accionesDelInstituto } from "../src/modules/acciones/accion.instituto";
import { TEXTO_CUENTA_POR_TELEGRAM, TEXTO_FORMULARIO_ABIERTO } from "../src/modules/agente/agente.herramientas.acciones.instituto";
import { periodoDeFecha } from "../src/modules/acciones/accion.profesor.reglas";
import { hoyISOEnArgentina } from "../src/core/fechas";
import { esMesLectivo } from "../src/modules/ciclos/ciclo.calendario";
import { calendarioDelCiclo, motivoSinClases } from "../src/modules/ciclos/ciclo.calendario";
import { motivoFueraDeHorario } from "../src/modules/cursos/curso.diasDeClase";
import { container } from "../src/container";
import { ejecutarHerramienta } from "../src/modules/agente/agente.herramientas";
import { HERRAMIENTAS } from "../src/modules/agente/agente.herramientas.catalogo";
import { LecturasConServices } from "../src/modules/agente/agente.lecturas";
import type { RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import { PrismaAgenteRepository } from "../src/modules/agente/agente.repository.prisma";
import { AgenteService } from "../src/modules/agente/agente.service";
import { PrismaChatRepository } from "../src/modules/chats/chat.repository.prisma";
import { ChatService } from "../src/modules/chats/chat.service";
import { PrismaPadreRepository } from "../src/modules/padres/padre.repository.prisma";
import { PrismaUsuarioRepository } from "../src/modules/usuarios/usuario.repository.prisma";
import { ok, si } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";
import { TEXTO_TOPE_DIARIO, TEXTO_YA_NO_SIRVE } from "../src/modules/acciones/accion.reglas";
import { ProponedorDelInstituto } from "../src/modules/agente/agente.acciones.instituto";

const prisma = new PrismaClient();
const uow = new PrismaUnitOfWork(prisma);
const tablero = new TableroDeAnuncios<EventosDelSistema>();
// Quién figura como autor cuando el mensaje se publica: sin `ejecutarComo` sería «el sistema» (null).
const autores: ({ usuarioId: string; rol: string } | null)[] = [];
tablero.alPublicarse("chat.mensaje", async () => void autores.push(autorActual()));
const usuarios = new PrismaUsuarioRepository(prisma);
const padres = new PrismaPadreRepository(prisma);
const chats = new ChatService(new PrismaChatRepository(prisma), usuarios, padres, uow, tablero);
const agenteRepo = new PrismaAgenteRepository(prisma);
const acciones = new AccionService(
  new PrismaAccionRepository(prisma),
  new RegistroDeAcciones([
    accionMensajeAlInstituto(chats, container.padreService),
    ...accionesDelProfesor({ profesorService: container.profesorService, alumnoService: container.alumnoService, asistenciaService: container.asistenciaService, calificacionService: container.calificacionService, observacionService: container.observacionService, familias: container.familiasConAviso }),
    ...accionesDelInstituto({ cuotaService: container.cuotaService, chatService: chats, padreService: container.padreService, alumnoService: container.alumnoService, observacionService: container.observacionService, cursoService: container.cursoService, cicloService: container.cicloService }),
  ]),
  usuarios,
  uow,
  { registrar: (u) => agenteRepo.registrarUso({ id: crypto.randomUUID(), conversacionId: u.conversacionId, usuarioId: u.usuarioId, telefono: null, rol: u.rol, canal: u.canal, herramienta: u.herramienta, argumentos: u.argumentos, resultado: u.resultado, detalle: u.detalle, duracionMs: 0, creadoEn: u.ahora }) },
);

const rechazo = (p: Promise<unknown>) => p.then(() => "ok", (e: Error) => e.name);
const MIN = 60_000;
const texto = (t: string): RespuestaLlm => ({ texto: t, llamadas: [], modelo: "falso", fin: "texto" });
const pide = (nombre: string, argumentos: string, id = "ll1"): RespuestaLlm => ({ texto: null, llamadas: [{ id, nombre, argumentos }], modelo: "falso", fin: "herramientas" });

(async () => {
  // Las cuentas de prueba tienen ids fijos: la auditoría que dejó una prueba a mano (por Telegram o la web) se borra antes de empezar.
  await prisma.usoHerramientaAgente.deleteMany({ where: { OR: [{ usuarioId: { startsWith: P } }, { conversacionId: { in: ["conv-prueba", "conv-herramienta", "conv-a2"] } }] } });
  await prisma.conversacionAgente.deleteMany({ where: { usuarioId: { startsWith: P } } });
  const m = await crearMundo(prisma);
  const web = { usuarioId: m.padre, rol: "padre" as const, canal: "web" as const };
  const tg = { ...web, canal: "telegram" as const };
  const mensajes = async () => (await prisma.mensaje.findMany({ where: { chat: { padreId: m.padreId } }, orderBy: { fecha: "asc" } })).map((x) => x.texto);
  const filaDe = (id: string) => prisma.propuestaDeAccion.findUniqueOrThrow({ where: { id } });
  const proponerMsg = (t: string, canal: "web" | "telegram" = "web", ahora = new Date()) => acciones.proponerMensajeAlInstituto({ usuarioId: m.padre, padreId: m.padreId, canal, conversacionId: "conv-prueba" }, t, ahora);
  const limpiarFilas = async () => {
    await prisma.propuestaDeAccion.deleteMany({ where: { usuarioId: { startsWith: P } } });
  };
  try {
    // 1. Proponer no hace nada: guarda la propuesta con lo que se va a ejecutar
    const p1 = await proponerMsg("Mañana Tomás llega tarde, tiene turno médico");
    ok("1. la propuesta nace pendiente y vence a los 5 minutos", `${p1.estado} ${Math.round((p1.venceEn.getTime() - p1.creadaEn.getTime()) / MIN)}`, "pendiente 5");
    ok("1. el resumen lo arma el servidor con el texto tal cual", p1.resumen, "Mandar este mensaje al instituto (Mensajes):\n\n«Mañana Tomás llega tarde, tiene turno médico»");
    ok("1. proponer no manda nada", (await mensajes()).length, 0);
    ok("1. el id entra en callback_data (32 caracteres sin guiones)", si(/^[0-9a-f]{32}$/.test(p1.id)), "sí");

    // 2. Otra cuenta no la ve ni la confirma
    ok("2. otra cuenta no la ve (404)", await rechazo(acciones.obtener(p1.id, { usuarioId: m.ajeno })), "EntityNotFoundError");
    const robado = await acciones.confirmar(p1.id, { usuarioId: m.ajeno, rol: "padre", canal: "web" });
    ok("2. otra cuenta no puede confirmar: «ya no sirve»", `${robado.estado} · ${robado.texto}`, `ya-no-sirve · ${TEXTO_YA_NO_SIRVE}`);
    ok("2. …y no se mandó nada", (await mensajes()).length, 0);
    ok("2. la dueña la ve igual", (await acciones.obtener(p1.id, web)).estado, "pendiente");
    ok("2. otro rol de la misma cuenta no la confirma", (await acciones.confirmar(p1.id, { ...web, rol: "profesor" })).estado, "ya-no-sirve");

    // 3. Otro canal no la confirma
    ok("3. confirmar por otro canal («telegram» una propuesta web): ya no sirve", (await acciones.confirmar(p1.id, tg)).estado, "ya-no-sirve");
    ok("3. …y sigue pendiente", (await filaDe(p1.id)).estado, "pendiente");

    // 4. Confirmar: manda el mensaje con el caso de uso de siempre, a nombre de la cuenta
    autores.length = 0;
    const r4 = await acciones.confirmar(p1.id, web);
    ok("4. confirmar: «confirmada» con el texto del resultado", `${r4.estado} · ${r4.texto}`, "confirmada · Listo: mensaje enviado al instituto.");
    ok("4. el mensaje está en el chat de la familia, tal cual", await mensajes(), ["Mañana Tomás llega tarde, tiene turno médico"]);
    const msg = await prisma.mensaje.findFirstOrThrow({ where: { chat: { padreId: m.padreId } } });
    ok("4. lo escribió la cuenta del padre, como responsable", `${msg.emisorId === m.padre} ${msg.rolEmisor}`, "true padre");
    ok("4. el autor del anuncio es la cuenta (no «el sistema»)", JSON.stringify(autores), JSON.stringify([{ usuarioId: m.padre, rol: "padre" }]));
    const f4 = await filaDe(p1.id);
    ok("4. la propuesta queda confirmada, sin detalle", `${f4.estado} ${f4.detalle} ${si(f4.resueltaEn !== null)}`, "confirmada null sí");
    const aud = await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: m.padre, herramienta: "confirmar_propuesta" }, orderBy: { creadoEn: "asc" } });
    ok("4. auditoría de los intentos de esta cuenta (otro rol, otro canal y el bueno)", JSON.stringify(aud.map((a) => a.resultado)), JSON.stringify(["denegado", "denegado", "ok"]));
    ok("4. …con ids y tipo, y la conversación de la propuesta", JSON.stringify([...new Set(aud.map((a) => JSON.stringify([a.argumentos, a.conversacionId])))]), JSON.stringify([JSON.stringify([{ tipo: "mensaje_al_instituto", propuestaId: p1.id }, "conv-prueba"])]));
    ok("4. la auditoría no guarda el texto del mensaje", si(JSON.stringify(aud).includes("turno médico")), "no");
    ok("4. confirmar de nuevo: ya no sirve y no repite el mensaje", `${(await acciones.confirmar(p1.id, web)).estado} ${(await mensajes()).length}`, "ya-no-sirve 1");

    // 5. Dos toques a la vez ejecutan una sola vez
    const p5 = await proponerMsg("Aviso doble");
    const dos = await Promise.all([acciones.confirmar(p5.id, web), acciones.confirmar(p5.id, web)]);
    ok("5. dos confirmaciones simultáneas: una confirmada y una «ya no sirve»", dos.map((d) => d.estado).sort(), ["confirmada", "ya-no-sirve"]);
    ok("5. el mensaje se creó una sola vez", (await mensajes()).filter((t) => t === "Aviso doble").length, 1);

    // 6. Vencida no se ejecuta; cerrarVencidas
    const hace10 = new Date(Date.now() - 10 * MIN);
    const p6 = await proponerMsg("Mensaje vencido", "telegram", hace10);
    await acciones.anotarMensajeDeTelegram(p6.id, 4321);
    ok("6. vencida: no se ejecuta", (await acciones.confirmar(p6.id, tg)).estado, "ya-no-sirve");
    ok("6. …y no manda nada", (await mensajes()).includes("Mensaje vencido"), false);
    ok("6. figura como vencida aunque nadie la cerró todavía", (await acciones.obtener(p6.id, web)).estado, "vencida");
    const vencidas = await acciones.cerrarVencidas();
    ok("6. cerrarVencidas devuelve las que tenían botones en Telegram", JSON.stringify(vencidas.filter((v) => v.usuarioId === m.padre)), JSON.stringify([{ usuarioId: m.padre, mensajeTelegramId: 4321, resumen: "Mandar este mensaje al instituto (Mensajes):\n\n«Mensaje vencido»" }]));
    ok("6. …y quedan «vencida» en la base", (await filaDe(p6.id)).estado, "vencida");
    ok("6. cerrarVencidas de nuevo no devuelve nada", (await acciones.cerrarVencidas()).filter((v) => v.usuarioId === m.padre).length, 0);

    // 7. Una nueva cancela la anterior; cancelar
    const a = await proponerMsg("Primera");
    const b = await proponerMsg("Segunda");
    ok("7. la anterior queda cancelada y la nueva pendiente", `${(await filaDe(a.id)).estado} ${(await filaDe(b.id)).estado}`, "cancelada pendiente");
    ok("7. «pendiente» devuelve la nueva", (await acciones.pendiente(web))?.id, b.id);
    ok("7. el botón viejo ya no sirve", (await acciones.confirmar(a.id, web)).estado, "ya-no-sirve");
    ok("7. cancelar: «Cancelado.»", JSON.stringify(await acciones.cancelar(b.id, web)), JSON.stringify({ estado: "cancelada", texto: "Cancelado." }));
    ok("7. una cancelada no se confirma ni se cancela de nuevo", `${(await acciones.confirmar(b.id, web)).estado} ${(await acciones.cancelar(b.id, web)).estado}`, "ya-no-sirve ya-no-sirve");
    ok("7. otra cuenta no puede cancelar la ajena", (await acciones.cancelar((await proponerMsg("Tercera")).id, { usuarioId: m.ajeno, rol: "padre", canal: "web" })).estado, "ya-no-sirve");
    ok("7. sin pendiente, «pendiente» devuelve null (la de Telegram no cuenta en la web)", JSON.stringify(await acciones.pendiente(tg)), "null");

    // 8. Cuenta desactivada entre proponer y confirmar
    await limpiarFilas();
    const antes = (await mensajes()).length;
    const p8 = await proponerMsg("No debería salir");
    await prisma.usuario.update({ where: { id: m.padre }, data: { estado: "inactivo" } });
    const r8 = await acciones.confirmar(p8.id, web);
    await prisma.usuario.update({ where: { id: m.padre }, data: { estado: "activo" } });
    const f8 = await filaDe(p8.id);
    ok("8. cuenta desactivada: no se ejecuta, queda fallida", `${r8.estado} ${f8.estado} ${f8.detalle}`, "fallida fallida cuenta sin acceso");
    ok("8. …y no salió el mensaje", (await mensajes()).length, antes);

    // 9. La ficha cambió: reverificar
    const p9 = await acciones.proponer({ tipo: "mensaje_al_instituto", usuarioId: m.padre, rol: "padre", canal: "web", conversacionId: null, datos: { padreId: m.padreAjenoId, texto: "De otra ficha" }, resumen: "x" });
    const r9 = await acciones.confirmar(p9.id, web);
    ok("9. si la ficha ya no es la misma: «cambió algo» y nada se manda", `${r9.estado} ${r9.texto} ${(await mensajes()).includes("De otra ficha")}`, "fallida Mientras tanto cambió algo: pedímelo de nuevo. false");
    ok("9. …y con auditoría «denegado»", (await prisma.usoHerramientaAgente.count({ where: { usuarioId: m.padre, herramienta: "confirmar_propuesta", resultado: "denegado", detalle: "La ficha de la cuenta cambió" } })), 1);

    // 10. Roles y canales del tipo
    ok("10. un profesor no puede proponer un mensaje de responsable", await rechazo(acciones.proponer({ tipo: "mensaje_al_instituto", usuarioId: m.profe, rol: "profesor", canal: "web", conversacionId: null, datos: {}, resumen: "x" })), "AuthorizationError");
    ok("10. un tipo que no existe tampoco", await rechazo(acciones.proponer({ tipo: "inventada", usuarioId: m.padre, rol: "padre", canal: "web", conversacionId: null, datos: {}, resumen: "x" })), "AuthorizationError");
    ok("10. mensaje vacío o de más de 2000 caracteres: 400", `${await rechazo(proponerMsg("   "))} ${await rechazo(proponerMsg("x".repeat(2001)))}`, "ValidationError ValidationError");

    // 11. Topes
    await limpiarFilas();
    const ahora = new Date();
    const lleno = (n: number, tipo: string, canal: string, resueltaEn: Date) =>
      prisma.propuestaDeAccion.createMany({
        data: Array.from({ length: n }, (_, i) => ({ id: `${P}-fila-${tipo}-${canal}-${i}-${resueltaEn.getTime()}`, tipo, usuarioId: m.padre, rol: "padre" as const, canal, datos: {}, resumen: "x", estado: "confirmada", creadaEn: resueltaEn, venceEn: resueltaEn, resueltaEn })),
      });
    await lleno(30, "relleno", "telegram", ahora);
    const tope = await proponerMsg("Por Telegram", "telegram").then(() => "pasó", (e: Error) => e.message);
    ok("11. 30 confirmadas hoy en Telegram: la 31ª propuesta se frena con el texto fijo", tope, TEXTO_TOPE_DIARIO);
    ok("11. …pero por la web sigue andando (el tope diario es de Telegram)", (await proponerMsg("Por la web")).estado, "pendiente");
    await prisma.propuestaDeAccion.deleteMany({ where: { tipo: "relleno" } });
    await lleno(29, "relleno", "telegram", ahora);
    ok("11. con 29 todavía se puede", (await proponerMsg("Justo", "telegram")).estado, "pendiente");
    await prisma.propuestaDeAccion.deleteMany({ where: { tipo: "relleno" } });
    // Ayer a la noche (hora de Argentina) no cuenta para hoy.
    await lleno(30, "relleno", "telegram", new Date(Date.now() - 30 * 3_600_000));
    ok("11. las de ayer no cuentan para el tope de hoy", (await proponerMsg("Hoy sí", "telegram")).estado, "pendiente");
    await limpiarFilas();
    await lleno(5, "mensaje_al_instituto", "web", new Date(Date.now() - 10 * MIN));
    const horaTope = await proponerMsg("Sexto").then(() => "pasó", (e: Error) => e.message);
    ok("11. 5 mensajes confirmados en la última hora: el sexto se frena", horaTope, "Ya mandaste varios mensajes en la última hora. Escribí desde Mensajes en la app.");
    await limpiarFilas();
    await lleno(5, "mensaje_al_instituto", "web", new Date(Date.now() - 2 * 3_600_000));
    ok("11. los de hace más de una hora no cuentan", (await proponerMsg("Pasó la hora")).estado, "pendiente");

    // 12. Colgadas y limpieza
    await limpiarFilas();
    const hace5 = new Date(Date.now() - 5 * MIN);
    await prisma.propuestaDeAccion.create({ data: { id: `${P}-colgada`, tipo: "mensaje_al_instituto", usuarioId: m.padre, rol: "padre", canal: "web", datos: {}, resumen: "x", estado: "ejecutando", creadaEn: hace5, venceEn: hace5, tomadaEn: hace5 } });
    await acciones.cerrarVencidas();
    ok("12. una «ejecutando» de hace más de un minuto pasa a fallida", `${(await filaDe(`${P}-colgada`)).estado} ${(await filaDe(`${P}-colgada`)).detalle}`, "fallida Quedó sin terminar");
    const vieja = new Date(Date.now() - 100 * 86_400_000);
    await prisma.propuestaDeAccion.create({ data: { id: `${P}-vieja`, tipo: "mensaje_al_instituto", usuarioId: m.padre, rol: "padre", canal: "web", datos: {}, resumen: "x", estado: "confirmada", creadaEn: vieja, venceEn: vieja, resueltaEn: vieja } });
    await acciones.borrarAntiguas();
    ok("12. las de más de 90 días se borran", `${await prisma.propuestaDeAccion.count({ where: { id: `${P}-vieja` } })} ${await prisma.propuestaDeAccion.count({ where: { id: `${P}-colgada` } })}`, "0 1");

    // 13. La herramienta del asistente: solo propone; la acción viaja aparte y el modelo no ve el id
    await limpiarFilas();
    const lecturas = new LecturasConServices({
      alumnoService: container.alumnoService,
      cursoService: container.cursoService,
      cuotaService: container.cuotaService,
      asistenciaService: container.asistenciaService,
      calificacionService: container.calificacionService,
      observacionService: container.observacionService,
      cicloService: container.cicloService,
      configuracionService: container.configuracionService,
      notificacionService: container.notificacionService,
      accionService: acciones,
    });
    const ctx = { canal: "web" as const, rol: "padre" as const, usuarioId: m.padre, padreId: m.padreId, conversacionId: "conv-herramienta", alumnos: [] };
    const h = await ejecutarHerramienta(HERRAMIENTAS, ctx, "proponer_mensaje_al_instituto", JSON.stringify({ texto: "Llego tarde mañana" }), lecturas);
    ok("13. la herramienta responde «listo» sin ids ni resumen para el modelo", h.contenido, JSON.stringify({ listo: true, decir: "Te dejé el mensaje para que lo confirmes." }));
    ok("13. …y la acción de la propuesta viaja aparte", h.resultado === "ok" ? `${h.acciones?.[0]?.type} ${h.acciones?.length}` : "no ok", "propuesta 1");
    const accion = h.resultado === "ok" ? h.acciones?.[0] : undefined;
    ok("13. el resumen de la acción es el del servidor", accion?.type === "propuesta" ? accion.resumen : "", "Mandar este mensaje al instituto (Mensajes):\n\n«Llego tarde mañana.»");
    ok("13. la propuesta quedó atada a la conversación", accion?.type === "propuesta" ? (await filaDe(accion.id)).conversacionId : "", "conv-herramienta");
    ok("13. todavía no se mandó", (await mensajes()).includes("Llego tarde mañana"), false);
    ok("13. un texto vacío es un error para el modelo (no propone)", (await ejecutarHerramienta(HERRAMIENTAS, ctx, "proponer_mensaje_al_instituto", '{"texto":"  "}', lecturas)).resultado, "error");
    ok("13. un profesor no la tiene (denegado)", (await ejecutarHerramienta(HERRAMIENTAS, { ...ctx, rol: "profesor", profesorId: m.profesorId }, "proponer_mensaje_al_instituto", '{"texto":"hola"}', lecturas)).resultado, "denegado");
    ok("13. por WhatsApp tampoco (denegado)", (await ejecutarHerramienta(HERRAMIENTAS, { ...ctx, canal: "whatsapp" }, "proponer_mensaje_al_instituto", '{"texto":"hola"}', lecturas)).resultado, "denegado");
    // Con un tope: el modelo repite el motivo y no hay acción.
    await lleno(5, "mensaje_al_instituto", "web", new Date(Date.now() - 5 * MIN));
    const t = await ejecutarHerramienta(HERRAMIENTAS, ctx, "proponer_mensaje_al_instituto", '{"texto":"Otro"}', lecturas);
    ok("13. con el tope de la hora, la herramienta devuelve el motivo y ninguna acción", `${t.contenido} ${t.resultado === "ok" ? String(t.acciones) : "?"}`, `${JSON.stringify({ decir: "Ya mandaste varios mensajes en la última hora. Escribí desde Mensajes en la app." })} undefined`);

    // 14. De punta a punta con el asistente (modelo falso): la respuesta trae la propuesta y el modelo nunca vio el id
    await limpiarFilas();
    const llm = new FakeLlmClient([pide("proponer_mensaje_al_instituto", JSON.stringify({ texto: "Sofía no va el viernes" })), texto("Te dejé el mensaje para que lo confirmes.")]);
    const agente = new AgenteService(llm, agenteRepo, lecturas);
    const r14 = await agente.conversar({ canal: "web", rol: "padre", usuarioId: m.padre, padreId: m.padreId }, { mensaje: "Mandale un mensaje al instituto: Sofía no va el viernes" });
    ok("14. la respuesta es la frase fija de la herramienta", r14.respuesta, "Te dejé el mensaje para que lo confirmes.");
    const a14 = r14.acciones[0];
    ok("14. trae la propuesta como única acción", `${r14.acciones.length} ${a14?.type}`, "1 propuesta");
    const f14 = a14?.type === "propuesta" ? await filaDe(a14.id) : null;
    ok("14. la propuesta es de la conversación del asistente", f14?.conversacionId, r14.conversacionId);
    ok("14. el modelo nunca vio el id de la propuesta ni la ejecutó", si(JSON.stringify(llm.pedidos).includes(f14?.id ?? "?")) + " " + (await mensajes()).includes("Sofía no va el viernes."), "no false");
    const c14 = a14?.type === "propuesta" ? await acciones.confirmar(a14.id, web) : null;
    ok("14. al confirmar, el mensaje llega a Mensajes", `${c14?.estado} ${(await mensajes()).includes("Sofía no va el viernes.")}`, "confirmada true");
    ok("14. la auditoría de la conversación tiene la herramienta y la confirmación", (await prisma.usoHerramientaAgente.findMany({ where: { conversacionId: r14.conversacionId }, select: { herramienta: true }, orderBy: { creadoEn: "asc" } })).map((u) => u.herramienta).filter((x) => x !== "uso_de_tokens"), ["proponer_mensaje_al_instituto", "confirmar_propuesta"]);

    // ===== Tanda A2: acciones del profesor =====
    await limpiarFilas();
    const ciclo = await prisma.ciclo.findFirstOrThrow({ where: { activo: true }, include: { pausas: true } });
    const calendario = calendarioDelCiclo(ciclo, ciclo.pausas);
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
    const diaAnterior = (f: string) => new Date(new Date(`${f}T12:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);
    // Los últimos días con clases hasta hoy (nunca «hoy» a ciegas: puede estar fuera del ciclo).
    const dias: string[] = [];
    // Con clases del calendario Y en un día de la semana de los horarios del curso (Pruebaav Kids: martes y jueves).
    const diasDelCurso = (await prisma.horario.findMany({ where: { cursoId: m.cursoId } })).map((h) => h.diaSemana);
    for (let d = hoy < calendario.fin ? hoy : calendario.fin; dias.length < 4 && d >= calendario.inicio; d = diaAnterior(d)) if (motivoSinClases(d, calendario) === null && motivoFueraDeHorario(d, diasDelCurso) === null) dias.push(d);
    if (dias.length < 4) throw new Error("El ciclo activo no tiene 4 días de clase del curso hasta hoy");
    const [d1, d2, d3, d4] = dias as [string, string, string, string];
    const dm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
    const dia = (f: string) => new Date(`${f}T00:00:00.000Z`);

    const profe = { usuarioId: m.profe, rol: "profesor" as const, canal: "web" as const };
    const ctxProfe = { canal: "web" as const, rol: "profesor" as const, usuarioId: m.profe, profesorId: m.profesorId, conversacionId: "conv-a2", alumnos: [] };
    const lecturasA2 = new LecturasConServices({
      alumnoService: container.alumnoService,
      cursoService: container.cursoService,
      cuotaService: container.cuotaService,
      asistenciaService: container.asistenciaService,
      calificacionService: container.calificacionService,
      observacionService: container.observacionService,
      cicloService: container.cicloService,
      configuracionService: container.configuracionService,
      notificacionService: container.notificacionService,
      accionService: acciones,
      familias: container.familiasConAviso,
    });
    const herr = (nombre: string, args: Record<string, string>) => ejecutarHerramienta(HERRAMIENTAS, ctxProfe, nombre, JSON.stringify(args), lecturasA2);
    const accionDe = (r: Awaited<ReturnType<typeof herr>>) => (r.resultado === "ok" ? r.acciones?.[0] : undefined);
    const decirDe = (r: Awaited<ReturnType<typeof herr>>) => (JSON.parse(r.contenido) as { decir?: string }).decir ?? "(sin decir)";
    const pendientes = () => prisma.propuestaDeAccion.count({ where: { usuarioId: m.profe, estado: "pendiente" } });
    const idDe = (r: Awaited<ReturnType<typeof herr>>) => {
      const a = accionDe(r);
      if (a?.type !== "propuesta") throw new Error(`no hubo propuesta: ${r.contenido}`);
      return a.id;
    };
    const resumenDe = (r: Awaited<ReturnType<typeof herr>>) => {
      const a = accionDe(r);
      return a?.type === "propuesta" ? a.resumen : `(sin propuesta: ${r.contenido})`;
    };
    const filasAsistencia = async (f: string) => (await prisma.asistencia.findMany({ where: { cursoId: m.cursoId, fecha: dia(f) } })).map((a) => `${a.alumnoId.replace(`${P}-`, "")}:${a.estado}${a.justificada ? "+J" : ""}${a.motivo ? `(${a.motivo})` : ""}`).sort();

    // 15. Asistencia: «el resto presente»; no hace nada hasta confirmar; reemplazo marcado; todo contra la nómina de ESE curso
    const r15 = await herr("proponer_asistencia", { curso: "", fecha: d1, ausentes: "Lunaav", tarde: "" });
    ok("15. proponer asistencia: el resumen lo arma el servidor, con todos los nombres completos", resumenDe(r15), `Tomar asistencia — Pruebaav Kids, ${new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: "UTC" }).format(dia(d1))} ${dm(d1)}:\nAusentes: Lunaav Pruebaav\nTarde: —\nPresentes: Tomasav Pruebaav`);
    ok("15. …el modelo solo recibe «listo» (sin id ni resumen)", r15.contenido, JSON.stringify({ listo: true }));
    ok("15. …y proponer no guarda ninguna asistencia", (await filasAsistencia(d1)).length, 0);
    ok("15. …la propuesta es de la profesora, de su conversación", `${(await filaDe(idDe(r15))).usuarioId === m.profe} ${(await filaDe(idDe(r15))).conversacionId} ${(await filaDe(idDe(r15))).tipo}`, "true conv-a2 asistencia");
    const c15 = await acciones.confirmar(idDe(r15), profe);
    ok("15. confirmar: guarda la nómina completa (el resto presente)", `${c15.estado} · ${c15.texto} · ${(await filasAsistencia(d1)).join(" ")}`, "confirmada · Listo: asistencia guardada. · hijo1:presente hijo2:ausente");
    const r15b = await herr("proponer_asistencia", { curso: "Kids", fecha: d1, ausentes: "Tomás", tarde: "Luna" });
    ok("15. si ese día ya había asistencia: avisa que reemplaza y marca lo que cambia", resumenDe(r15b).split("\n").filter((l) => !l.startsWith("Tomar")).join(" | "), "Reemplaza la asistencia ya guardada de ese día. | Ausentes: Tomasav Pruebaav (antes: presente) | Tarde: Lunaav Pruebaav (antes: ausente) | Presentes: —");
    await acciones.confirmar(idDe(r15b), profe);
    ok("15. …y al confirmar queda como se mostró", (await filasAsistencia(d1)).join(" "), "hijo1:ausente hijo2:tarde");
    const antes15 = await pendientes();
    ok("15. un nombre ambiguo se pregunta y no deja propuesta", `${decirDe(await herr("proponer_asistencia", { curso: "", fecha: d2, ausentes: "Pruebaav", tarde: "" }))} ${(await pendientes()) - antes15}`, "¿Lunaav Pruebaav o Tomasav Pruebaav? 0");
    ok("15. uno inexistente también", decirDe(await herr("proponer_asistencia", { curso: "", fecha: d2, ausentes: "Juancho", tarde: "" })), 'No encontré a "Juancho" en Pruebaav Kids.');
    ok("15. un curso que no es suyo («Pruebaav Multi») no existe para ella", decirDe(await herr("proponer_asistencia", { curso: "Pruebaav Multi", fecha: d2, ausentes: "", tarde: "" })), "No encontré ese curso.");
    ok("15. un alumno de otro curso tampoco aparece", decirDe(await herr("proponer_asistencia", { curso: "", fecha: d2, ausentes: "Ajenoav", tarde: "" })), 'No encontré a "Ajenoav" en Pruebaav Kids.');
    const futuro = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    ok("15. una fecha futura se rechaza antes de proponer", decirDe(await herr("proponer_asistencia", { curso: "", fecha: futuro, ausentes: "", tarde: "" })), "La fecha de la asistencia no puede ser futura");
    const fueraDelCiclo = `${calendario.anio}-01-15`;
    if (fueraDelCiclo < hoy) ok("15. un día fuera del ciclo se rechaza con el motivo del calendario", decirDe(await herr("proponer_asistencia", { curso: "", fecha: fueraDelCiclo, ausentes: "", tarde: "" })), "Ese día no hay clases: Fuera del ciclo lectivo.");
    if (fueraDelCiclo < hoy) {
      // El caso de la prueba real: un día sin clases con UN solo alumno ya guardado. Falta crear el registro del otro, así que no se propone.
      await prisma.asistencia.create({ data: { id: `${P}-asist-fuera`, alumnoId: m.hijo1, cursoId: m.cursoId, fecha: dia(fueraDelCiclo), estado: "ausente", justificada: false } });
      ok("15. un día sin clases con un solo alumno guardado: falta crear registros y no se propone", decirDe(await herr("proponer_asistencia", { curso: "", fecha: fueraDelCiclo, ausentes: "Lunaav", tarde: "" })), "Ese día no hay clases: Fuera del ciclo lectivo.");
      const rJ = await herr("proponer_justificacion", { alumno: "Tomasav", fecha: fueraDelCiclo, motivo: "fiebre" });
      ok("15. …pero justificar una falta ya guardada ese día sí se propone", accionDe(rJ)?.type, "propuesta");
      await acciones.cancelar(idDe(rJ), profe);
      await prisma.asistencia.delete({ where: { id: `${P}-asist-fuera` } });
    }
    // Sin fecha dicha: la última clase real del curso hasta hoy inclusive (calendario del ciclo y horarios del curso).
    class ConHoy extends LecturasConServices {
      constructor(servicios: ConstructorParameters<typeof LecturasConServices>[0], private readonly instante: Date) {
        super(servicios);
      }
      override ahora() {
        return this.instante;
      }
    }
    const servicios = { alumnoService: container.alumnoService, cursoService: container.cursoService, cuotaService: container.cuotaService, asistenciaService: container.asistenciaService, calificacionService: container.calificacionService, observacionService: container.observacionService, cicloService: container.cicloService, configuracionService: container.configuracionService, notificacionService: container.notificacionService, accionService: acciones, familias: container.familiasConAviso };
    const conHoy = (iso: string) => new ConHoy(servicios, new Date(iso));
    const lecturasHoyFuera = conHoy(`${fueraDelCiclo}T15:00:00.000Z`);
    const rHoyFuera = await ejecutarHerramienta(HERRAMIENTAS, ctxProfe, "proponer_asistencia", JSON.stringify({ curso: "", fecha: "", ausentes: "Lunaav", tarde: "" }), lecturasHoyFuera);
    ok("15. hoy fuera del ciclo y ninguna clase anterior: pide la fecha", decirDe(rHoyFuera), "Decime la fecha de la clase.");
    const rHoyFuera2 = await ejecutarHerramienta(HERRAMIENTAS, ctxProfe, "proponer_sin_clases", JSON.stringify({ curso: "", fecha: "", motivo: "" }), lecturasHoyFuera);
    ok("15. lo mismo al marcar «sin clases»", decirDe(rHoyFuera2), "Decime la fecha de la clase.");
    const rHoyClase = await ejecutarHerramienta(HERRAMIENTAS, ctxProfe, "proponer_asistencia", JSON.stringify({ curso: "", fecha: "", ausentes: "", tarde: "" }), conHoy(`${d1}T15:00:00.000Z`));
    ok("15. hoy es día de clase: la asistencia sin fecha es la de hoy", resumenDe(rHoyClase).includes(`${dm(d1)}:`), true);
    await acciones.cancelar(idDe(rHoyClase), profe);
    // El día siguiente a una clase (martes→miércoles, jueves→viernes) no tiene clase: la última real es la de ayer.
    const diaSiguiente = new Date(dia(d1).getTime() + 86_400_000).toISOString().slice(0, 10);
    const rAyer = await ejecutarHerramienta(HERRAMIENTAS, ctxProfe, "proponer_asistencia", JSON.stringify({ curso: "", fecha: "", ausentes: "", tarde: "" }), conHoy(`${diaSiguiente}T15:00:00.000Z`));
    ok("15. hoy no es día de clase del curso: la última clase real (no «hoy» a ciegas)", resumenDe(rAyer).includes(`${dm(d1)}:`), true);
    await acciones.cancelar(idDe(rAyer), profe);
    ok("15. con fecha dicha en un día fuera de los horarios del curso: el motivo del horario", decirDe(await herr("proponer_asistencia", { curso: "", fecha: new Date(dia(d1).getTime() - 86_400_000).toISOString().slice(0, 10), ausentes: "", tarde: "" })).startsWith("Ese día no hay clases: Pruebaav Kids no tiene clase los "), true);
    ok("15. con otros roles o por WhatsApp la herramienta no existe (denegado)", `${(await ejecutarHerramienta(HERRAMIENTAS, { ...ctxProfe, rol: "padre" }, "proponer_asistencia", "{}", lecturasA2)).resultado} ${(await ejecutarHerramienta(HERRAMIENTAS, { ...ctxProfe, canal: "whatsapp" }, "proponer_asistencia", "{}", lecturasA2)).resultado}`, "denegado denegado");
    ok("15. la auditoría de la herramienta no guarda nombres (solo curso y fecha)", si(JSON.stringify(await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: m.profe, herramienta: "proponer_asistencia" }, select: { argumentos: true } })).includes("Lunaav")), "no");
    await limpiarFilas();

    // 16. Justificar: vuelve a guardar el día con lo que había; solo ese alumno cambia
    const r16 = await herr("proponer_justificacion", { alumno: "Tomás", fecha: d1, motivo: "faringitis" });
    ok("16. el resumen nombra al alumno, la fecha y el motivo tal cual", resumenDe(r16), `Justificar la falta de Tomasav Pruebaav del ${dm(d1)} (Pruebaav Kids)\nMotivo: «faringitis»`);
    ok("16. confirmar: ausente + justificada + motivo; el otro alumno no cambia", `${(await acciones.confirmar(idDe(r16), profe)).estado} ${(await filasAsistencia(d1)).join(" ")}`, "confirmada hijo1:ausente+J(faringitis) hijo2:tarde");
    ok("16. quien no tiene una falta ese día: sin propuesta", decirDe(await herr("proponer_justificacion", { alumno: "Luna", fecha: d1, motivo: "x" })), `Lunaav no tiene una falta el ${dm(d1)}.`);
    ok("16. una falta ya justificada no se vuelve a proponer", decirDe(await herr("proponer_justificacion", { alumno: "Tomás", fecha: d1, motivo: "otra vez" })), `La falta de Tomasav del ${dm(d1)} ya está justificada.`);
    ok("16. sin motivo se pregunta", decirDe(await herr("proponer_justificacion", { alumno: "Tomás", fecha: d1, motivo: "" })), "¿Cuál es el motivo de la falta?");
    ok("16. un alumno de otro curso no se encuentra", decirDe(await herr("proponer_justificacion", { alumno: "Ajenoav", fecha: d1, motivo: "x" })), 'No encontré a "Ajenoav" en tus cursos.');
    // «Cambió algo»: otra persona toma asistencia ese día entre proponer y confirmar.
    await prisma.asistencia.updateMany({ where: { cursoId: m.cursoId, fecha: dia(d1), alumnoId: m.hijo1 }, data: { justificada: false, motivo: null } });
    const r16b = await herr("proponer_justificacion", { alumno: "Tomás", fecha: d1, motivo: "gripe" });
    await prisma.asistencia.updateMany({ where: { cursoId: m.cursoId, fecha: dia(d1), alumnoId: m.hijo2 }, data: { estado: "presente" } });
    const c16 = await acciones.confirmar(idDe(r16b), profe);
    ok("16. si el día cambió mientras tanto: no se guarda nada y se avisa", `${c16.estado} · ${c16.texto} · ${(await filasAsistencia(d1)).join(" ")}`, "fallida · Mientras tanto cambió algo: pedímelo de nuevo. · hijo1:ausente hijo2:presente");
    // Sin fecha: la última falta sin justificar (no «hoy»), y la fecha que el modelo trae sin que la persona la diga se ignora.
    await prisma.asistencia.updateMany({ where: { cursoId: m.cursoId, fecha: dia(d1), alumnoId: m.hijo2 }, data: { estado: "presente" } });
    const rSinFecha = await herr("proponer_justificacion", { alumno: "Tomás", fecha: "", motivo: "faringitis" });
    ok("16. sin fecha se justifica la última falta sin justificar", resumenDe(rSinFecha).split("\n")[0], `Justificar la falta de Tomasav Pruebaav del ${dm(d1)} (Pruebaav Kids)`);
    await acciones.cancelar(idDe(rSinFecha), profe);
    const rFechaAjena = await ejecutarHerramienta(HERRAMIENTAS, { ...ctxProfe, pregunta: "justificá la falta de Tomás, tuvo faringitis" }, "proponer_justificacion", JSON.stringify({ alumno: "Tomás", fecha: "2026-01-05", motivo: "faringitis" }), lecturasA2);
    ok("16. una fecha que la persona no dijo se ignora", resumenDe(rFechaAjena).split("\n")[0], `Justificar la falta de Tomasav Pruebaav del ${dm(d1)} (Pruebaav Kids)`);
    await acciones.cancelar(idDe(rFechaAjena), profe);
    ok("16. sin faltas sin justificar lo dice", decirDe(await herr("proponer_justificacion", { alumno: "Luna", fecha: "", motivo: "x" })), "Lunaav no tiene faltas sin justificar en Pruebaav Kids.");
    await prisma.asistencia.deleteMany({ where: { cursoId: m.cursoId } });
    await limpiarFilas();

    // 17. Crear evaluación
    const evaluaciones = () => prisma.evaluacion.findMany({ where: { cursoId: m.cursoId }, orderBy: { nombre: "asc" } });
    const r17 = await herr("proponer_evaluacion", { curso: "", nombre: "Unit 4 test", tipo: "examen", fecha: d1 });
    const periodo17 = Number(d1.slice(5, 7)) <= 7 ? "julio" : "noviembre";
    ok("17. el resumen dice el período deducido y que queda en borrador", resumenDe(r17), `Crear evaluación — Pruebaav Kids:\n«Unit 4 test» · examen · ${dm(d1)} · período ${periodo17}\nQueda en borrador: las familias no la ven hasta que la publiques.`);
    ok("17. proponer no crea nada", (await evaluaciones()).length, 0);
    ok("17. confirmar la crea en borrador, del curso y con el período", `${(await acciones.confirmar(idDe(r17), profe)).texto} ${(await evaluaciones()).map((e) => `${e.nombre}|${e.estado}|${e.periodo}|${e.tipo}`).join()}`, `Listo: evaluación creada (en borrador). Unit 4 test|borrador|${periodo17}|examen`);
    ok("17. una fecha de hace más de un año se rechaza", decirDe(await herr("proponer_evaluacion", { curso: "", nombre: "Vieja", tipo: "examen", fecha: "2020-01-10" })), "La fecha de la evaluación tiene que estar entre un año atrás y un año adelante");
    ok("17. sin nombre se pregunta", decirDe(await herr("proponer_evaluacion", { curso: "", nombre: " ", tipo: "examen", fecha: d1 })), "¿Cómo se llama la evaluación?");
    ok("17. un curso ajeno no existe para ella", decirDe(await herr("proponer_evaluacion", { curso: "Pruebaav Multi", nombre: "X", tipo: "examen", fecha: d1 })), "No encontré ese curso.");
    // El profesor pierde el curso entre proponer y confirmar.
    const r17b = await herr("proponer_evaluacion", { curso: "", nombre: "Unit 5 test", tipo: "oral", fecha: d1 });
    await prisma.curso.update({ where: { id: m.cursoId }, data: { profesorId: m.profesorMultiId } });
    const c17 = await acciones.confirmar(idDe(r17b), profe);
    await prisma.curso.update({ where: { id: m.cursoId }, data: { profesorId: m.profesorId } });
    ok("17. si ya no está a cargo del curso: «cambió algo» y no se crea", `${c17.estado} ${(await evaluaciones()).length}`, "fallida 1");

    // 18. Notas: antes → después; todo o nada; cambia una nota entre proponer y confirmar
    const ev = await container.calificacionService.crearEvaluacion({ cursoId: m.cursoId, nombre: "Unit 3 test", tipo: "examen", fecha: dia(d2), periodo: periodo17 }, m.profesorId);
    await container.calificacionService.cargarCalificaciones(ev.id, { notas: [{ alumnoId: m.hijo1, nota: "8" }] }, m.profesorId);
    const notasDe = async () => (await prisma.calificacion.findMany({ where: { evaluacionId: ev.id } })).map((c) => `${c.alumnoId.replace(`${P}-`, "")}=${c.nota}`).sort().join(" ");
    const r18 = await herr("proponer_notas", { curso: "", evaluacion: "Unit 3", notas: "Tomasav: 9; Lunaav: 7,5" });
    ok("18. el resumen muestra antes y después, con coma", resumenDe(r18), `Cargar notas — Unit 3 test (Pruebaav Kids, ${dm(d2)}):\nTomasav Pruebaav: 9 (antes 8)\nLunaav Pruebaav: 7,5 (antes sin nota)`);
    ok("18. proponer no cambia ninguna nota", await notasDe(), "hijo1=8");
    await acciones.confirmar(idDe(r18), profe);
    ok("18. confirmar guarda exactamente lo mostrado (nota con punto)", await notasDe(), "hijo1=9 hijo2=7.5");
    ok("18. una nota inválida no propone", decirDe(await herr("proponer_notas", { curso: "", evaluacion: "Unit 3", notas: "Tomasav: 11" })), "La nota de Tomasav (11) no es válida: La nota tiene que ser un número entre 0 y 10.");
    ok("18. un alumno que no está en el curso no propone", decirDe(await herr("proponer_notas", { curso: "", evaluacion: "Unit 3", notas: "Tomasav: 9; Ajenoav: 5" })), 'No encontré a "Ajenoav" en Pruebaav Kids.');
    ok("18. una evaluación que no existe lista las que hay", decirDe(await herr("proponer_notas", { curso: "", evaluacion: "Final", notas: "Tomasav: 9" })), "No encontré esa evaluación en Pruebaav Kids. Hay: Unit 4 test, Unit 3 test.");
    ok("18. sin notas se pregunta", decirDe(await herr("proponer_notas", { curso: "", evaluacion: "", notas: "ninguna" })), "¿Qué notas cargo? Decime el alumno y su nota.");
    const rUltima = await herr("proponer_notas", { curso: "", evaluacion: "", notas: "Tomasav 6" });
    ok("18. con la evaluación vacía toma la más reciente (la de fecha más nueva)", resumenDe(rUltima).split("\n")[0], `Cargar notas — Unit 4 test (Pruebaav Kids, ${dm(d1)}):`);
    await acciones.cancelar(idDe(rUltima), profe);
    const r18b = await herr("proponer_notas", { curso: "", evaluacion: "Unit 3", notas: "Tomasav 6" });
    await container.calificacionService.cargarCalificaciones(ev.id, { notas: [{ alumnoId: m.hijo1, nota: "5" }] }, m.profesorId);
    const c18 = await acciones.confirmar(idDe(r18b), profe);
    ok("18. si una nota cambió mientras tanto: no se guarda y se avisa", `${c18.estado} · ${c18.texto} · ${await notasDe()}`, "fallida · Mientras tanto cambió algo: pedímelo de nuevo. · hijo1=5 hijo2=7.5");

    // 19. Publicar (evaluación y notas de cierre): una sola vez
    const r19 = await herr("proponer_publicacion", { que: "evaluacion", curso: "", evaluacion: "Unit 3 test", periodo: "" });
    ok("19. el resumen dice cuántas notas y a cuántas familias llega el aviso", resumenDe(r19), "Publicar «Unit 3 test» (Pruebaav Kids): 2 notas cargadas, 0 alumnos sin nota. Se le avisa a 1 familia.");
    ok("19. proponer no publica", (await prisma.evaluacion.findUniqueOrThrow({ where: { id: ev.id } })).estado, "borrador");
    const c19 = await acciones.confirmar(idDe(r19), profe);
    ok("19. el resultado dice a cuántas familias se les avisó", c19.texto, "Listo: evaluación publicada. Se le avisó a 1 familia.");
    const e19 = await prisma.evaluacion.findUniqueOrThrow({ where: { id: ev.id } });
    ok("19. confirmar publica (con la fecha de publicación)", `${c19.estado} ${e19.estado} ${si(e19.publicadaEn !== null)}`, "confirmada publicada sí");
    const antes19 = await pendientes();
    ok("19. publicarla de nuevo: no hay propuesta", `${decirDe(await herr("proponer_publicacion", { que: "evaluacion", curso: "", evaluacion: "Unit 3 test", periodo: "" }))} ${(await pendientes()) - antes19}`, "«Unit 3 test» ya está publicada. 0");
    const rSinNombre = await herr("proponer_publicacion", { que: "evaluacion", curso: "", evaluacion: "", periodo: "" });
    ok("19. con el nombre vacío propone la última sin publicar (la ya publicada no cuenta)", resumenDe(rSinNombre).split(":")[0], "Publicar «Unit 4 test» (Pruebaav Kids)");
    await acciones.cancelar(idDe(rSinNombre), profe);
    const r19b = await herr("proponer_notas", { curso: "", evaluacion: "Unit 3", notas: "Lunaav: 10" });
    ok("19. cargar notas en una ya publicada avisa que las familias reciben el aviso", resumenDe(r19b).split("\n").at(-1), "La evaluación ya está publicada: las familias reciben el aviso al confirmar.");
    await acciones.cancelar(idDe(r19b), profe);
    // Notas de cierre
    await container.calificacionService.cargarNotasCierre([{ alumnoId: m.hijo1, cursoId: m.cursoId, periodo: "noviembre", nota: "8" }, { alumnoId: m.hijo2, cursoId: m.cursoId, periodo: "noviembre", nota: "7" }], m.profesorId);
    // Sin período dicho se usa el de hoy (enero–julio → julio, agosto–diciembre → noviembre) y el que trae el modelo solo vale si la persona lo dijo.
    const perHoy = periodoDeFecha(hoyISOEnArgentina());
    const rSinPeriodo = await herr("proponer_publicacion", { que: "cierre", curso: "", evaluacion: "", periodo: "" });
    ok("19. sin período se usa el de hoy", perHoy === "noviembre" ? resumenDe(rSinPeriodo).split(":")[0] : decirDe(rSinPeriodo).split(" en borrador")[0], perHoy === "noviembre" ? "Publicar las notas de cierre de noviembre de Pruebaav Kids" : "No hay notas de cierre de julio");
    if (perHoy === "noviembre") await acciones.cancelar(idDe(rSinPeriodo), profe);
    const rIgnorado = await ejecutarHerramienta(HERRAMIENTAS, { ...ctxProfe, pregunta: "publicá las notas de Pruebaav Kids" }, "proponer_publicacion", JSON.stringify({ que: "cierre", curso: "", evaluacion: "", periodo: perHoy === "noviembre" ? "julio" : "noviembre" }), lecturasA2);
    ok("19. un período que la persona no dijo se ignora", perHoy === "noviembre" ? resumenDe(rIgnorado).split(":")[0] : decirDe(rIgnorado).split(" en borrador")[0], perHoy === "noviembre" ? "Publicar las notas de cierre de noviembre de Pruebaav Kids" : "No hay notas de cierre de julio");
    if (perHoy === "noviembre") await acciones.cancelar(idDe(rIgnorado), profe);
    ok("19. un período sin notas de cierre en borrador no propone", decirDe(await herr("proponer_publicacion", { que: "cierre", curso: "", evaluacion: "", periodo: "julio" })), "No hay notas de cierre de julio en borrador en Pruebaav Kids. En borrador: «Unit 4 test». ¿Publico esa?");
    const r19c = await herr("proponer_publicacion", { que: "cierre", curso: "", evaluacion: "", periodo: "noviembre" });
    ok("19. el resumen de las notas de cierre", resumenDe(r19c), "Publicar las notas de cierre de noviembre de Pruebaav Kids: 2 en borrador. Se le avisa a 1 familia.");
    const cierres = async () => (await prisma.notaCierre.findMany({ where: { cursoId: m.cursoId } })).map((n) => n.estado).sort().join();
    ok("19. proponer no publica nada", await cierres(), "borrador,borrador");
    ok("19. el resultado del cierre también", (await acciones.confirmar(idDe(r19c), profe)).texto, "Listo: notas de cierre publicadas. Se le avisó a 1 familia.");
    ok("19. confirmar publica las dos", await cierres(), "publicada,publicada");
    ok("19. ya no hay nada en borrador: sin propuesta", decirDe(await herr("proponer_publicacion", { que: "cierre", curso: "", evaluacion: "", periodo: "noviembre" })), "No hay notas de cierre de noviembre en borrador en Pruebaav Kids. En borrador: «Unit 4 test». ¿Publico esa?");

    // 20. Observación: el texto va tal cual; de la profesora; categorías
    const textoObs = "Participó mucho hoy y ayudó a sus compañeros: «muy bien».";
    const r20 = await herr("proponer_observacion", { alumno: "Tomás", categoria: "académica", texto: textoObs });
    ok("20. el resumen lleva el texto tal cual y avisa a la familia", resumenDe(r20), `Escribir una observación para Tomasav Pruebaav (académica):\n«${textoObs}»\nLa familia la ve y recibe un aviso.`);
    ok("20. proponer no escribe nada", await prisma.observacion.count({ where: { alumnoId: m.hijo1 } }), 0);
    await acciones.confirmar(idDe(r20), profe);
    const o20 = await prisma.observacion.findFirstOrThrow({ where: { alumnoId: m.hijo1 } });
    ok("20. confirmar: la observación es de la cuenta de la profesora, como profesora, con el texto exacto", `${o20.emisorId === m.profe} ${o20.emisorRol} ${o20.categoria} ${o20.texto === textoObs}`, "true profesor academico true");
    ok("20. la auditoría no guarda el texto de la observación", si(JSON.stringify(await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: m.profe, herramienta: "proponer_observacion" }, select: { argumentos: true } })).includes("ayudó")), "no");
    const cat = await container.observacionService.crearCategoriaPersonalizada({ cursoId: m.cursoId, nombre: "Lectura en voz alta" }, m.profesorId);
    const r20b = await herr("proponer_observacion", { alumno: "Luna", categoria: "lectura", texto: "Lee con mucha fluidez" });
    ok("20. una categoría propia del curso se resuelve por nombre", resumenDe(r20b).split("\n")[0], "Escribir una observación para Lunaav Pruebaav (Lectura en voz alta):");
    await acciones.confirmar(idDe(r20b), profe);
    ok("20. …y se guarda con su id", (await prisma.observacion.findFirstOrThrow({ where: { alumnoId: m.hijo2 } })).categoria, cat.id);
    ok("20. una categoría que no existe se pregunta", decirDe(await herr("proponer_observacion", { alumno: "Luna", categoria: "rara", texto: "x" })).startsWith("No encontré esa categoría. Puede ser: académica"), true);
    ok("20. un alumno de otro curso no se encuentra", decirDe(await herr("proponer_observacion", { alumno: "Ajenoav", categoria: "académica", texto: "x" })), 'No encontré a "Ajenoav" en tus cursos.');
    ok("20. un texto de más de 1000 letras se rechaza", decirDe(await herr("proponer_observacion", { alumno: "Luna", categoria: "académica", texto: "x".repeat(1001) })), "La observación admite hasta 1000 letras.");

    // 21. Sin clases
    const r21 = await herr("proponer_sin_clases", { curso: "", fecha: d3, motivo: "paro" });
    ok("21. el resumen", resumenDe(r21), `Marcar «sin clases» — Pruebaav Kids, ${dm(d3)}. Motivo: «paro». Ese día no se toma asistencia.`);
    ok("21. proponer no marca nada", await prisma.claseSinDictar.count({ where: { cursoId: m.cursoId } }), 0);
    await acciones.confirmar(idDe(r21), profe);
    const sc = await prisma.claseSinDictar.findFirstOrThrow({ where: { cursoId: m.cursoId } });
    ok("21. confirmar la marca, a nombre de la profesora y con el motivo", `${sc.fecha.toISOString().slice(0, 10) === d3} ${sc.motivo} ${sc.registradaPor === m.profe}`, "true paro true");
    ok("21. con la clase marcada no se propone tomar asistencia", decirDe(await herr("proponer_asistencia", { curso: "", fecha: d3, ausentes: "", tarde: "" })), "Esa clase está marcada como «sin clases»: quitá la marca desde la app para tomar asistencia.");
    ok("21. marcarla de nuevo igual: sin propuesta", decirDe(await herr("proponer_sin_clases", { curso: "", fecha: d3, motivo: "paro" })), `Esa clase ya está marcada como «sin clases» (${dm(d3)}).`);
    await prisma.asistencia.create({ data: { id: `${P}-asist-a2`, alumnoId: m.hijo1, cursoId: m.cursoId, fecha: dia(d4), estado: "presente", justificada: false } });
    ok("21. un día con asistencia ya guardada: sin propuesta", decirDe(await herr("proponer_sin_clases", { curso: "", fecha: d4, motivo: "" })), "Ese día ya tiene asistencia guardada: no se puede marcar como «sin clases».");
    if (fueraDelCiclo < hoy) ok("21. un día fuera del ciclo: sin propuesta", decirDe(await herr("proponer_sin_clases", { curso: "", fecha: fueraDelCiclo, motivo: "" })), "Ese día no hay clases: Fuera del ciclo lectivo.");
    // La asistencia aparece entre proponer y confirmar.
    await prisma.asistencia.deleteMany({ where: { cursoId: m.cursoId } });
    const r21c = await herr("proponer_sin_clases", { curso: "", fecha: d4, motivo: "" });
    ok("21. sin motivo, el resumen no lo menciona", resumenDe(r21c), `Marcar «sin clases» — Pruebaav Kids, ${dm(d4)}. Ese día no se toma asistencia.`);
    await prisma.asistencia.create({ data: { id: `${P}-asist-a2`, alumnoId: m.hijo1, cursoId: m.cursoId, fecha: dia(d4), estado: "presente", justificada: false } });
    const c21 = await acciones.confirmar(idDe(r21c), profe);
    ok("21. si apareció asistencia mientras tanto: «cambió algo» y no se marca", `${c21.estado} ${await prisma.claseSinDictar.count({ where: { cursoId: m.cursoId } })}`, "fallida 1");

    // 22. De punta a punta con el asistente (modelo falso): texto fijo, sin que el verificador descarte por los números del resumen
    await prisma.asistencia.deleteMany({ where: { cursoId: m.cursoId } });
    await limpiarFilas();
    const llm22 = new FakeLlmClient([
      pide("proponer_asistencia", JSON.stringify({ curso: "", fecha: d1, ausentes: "Lunaav", tarde: "" })),
      texto(`¡Listo! Ya tomé la asistencia del ${dm(d1)}: 1 presente y 1 ausente, 99 puntos.`),
    ]);
    const agente22 = new AgenteService(llm22, agenteRepo, lecturasA2);
    const r22 = await agente22.conversar({ canal: "web", rol: "profesor", usuarioId: m.profe, profesorId: m.profesorId }, { mensaje: `Tomá asistencia del ${dm(d1)}: faltó Lunaav` });
    ok("22. el texto que ve la persona es fijo (no lo que redactó el modelo)", r22.respuesta, "Te dejé la asistencia para que la confirmes.");
    const a22 = r22.acciones[0];
    ok("22. la acción es la propuesta, con su tipo", `${r22.acciones.length} ${a22?.type} ${a22?.type === "propuesta" ? a22.tipo : ""}`, "1 propuesta asistencia");
    ok("22. todavía no se guardó asistencia", (await filasAsistencia(d1)).length, 0);
    ok("22. el modelo nunca vio el id de la propuesta", si(JSON.stringify(llm22.pedidos).includes(a22?.type === "propuesta" ? a22.id : "?")), "no");
    const c22 = a22?.type === "propuesta" ? await acciones.confirmar(a22.id, profe) : null;
    ok("22. al confirmar queda guardada", `${c22?.estado} ${(await filasAsistencia(d1)).join(" ")}`, "confirmada hijo1:presente hijo2:ausente");
    // Por Telegram el mismo motor y el mismo texto fijo.
    const llm22b = new FakeLlmClient([pide("proponer_sin_clases", JSON.stringify({ curso: "", fecha: d3, motivo: "otro motivo" })), texto("Hecho, ya está marcada.")]);
    const r22b = await new AgenteService(llm22b, agenteRepo, lecturasA2).conversar({ canal: "telegram", rol: "profesor", usuarioId: m.profe, profesorId: m.profesorId }, { mensaje: "Marcá sin clases el viernes" });
    ok("22. por Telegram: texto fijo y propuesta del canal telegram", `${r22b.respuesta} ${r22b.acciones[0]?.type === "propuesta" ? (await filaDe(r22b.acciones[0].id)).canal : "?"}`, "Te dejé la marca de «sin clases» para que la confirmes. telegram");
    ok("22. …y esa propuesta no se confirma desde la web", r22b.acciones[0]?.type === "propuesta" ? (await acciones.confirmar(r22b.acciones[0].id, profe)).estado : "?", "ya-no-sirve");
    ok("22. la auditoría registra la herramienta y la confirmación, sin textos", (await prisma.usoHerramientaAgente.findMany({ where: { conversacionId: r22.conversacionId }, select: { herramienta: true } })).map((u) => u.herramienta).filter((x) => x !== "uso_de_tokens").sort(), ["confirmar_propuesta", "proponer_asistencia"]);

    // 23. Lo dictado sale de lo que dijo la persona y un rechazo termina la pregunta (segunda ronda de arreglos de A2)
    await limpiarFilas();
    const profeCtx = { canal: "telegram" as const, rol: "profesor" as const, usuarioId: m.profe, profesorId: m.profesorId };
    const llm23 = new FakeLlmClient([pide("proponer_justificacion", JSON.stringify({ alumno: "Lunaav", fecha: d1, motivo: "falta" }))]);
    const r23 = await new AgenteService(llm23, agenteRepo, lecturasA2).conversar(profeCtx, { mensaje: `Faltó Lunaav el ${dm(d1)}` });
    ok("23. un motivo inventado no propone: se pregunta", `${r23.respuesta} ${r23.acciones.length} ${await pendientes()}`, "¿Cuál es el motivo de la falta de Lunaav? 0 0");
    const llm23b = new FakeLlmClient([
      pide("proponer_asistencia", JSON.stringify({ curso: "", fecha: d1, ausentes: "Ajenoav", tarde: "" })),
      pide("proponer_justificacion", JSON.stringify({ alumno: "Lunaav", fecha: d1, motivo: "falta" })),
    ]);
    const r23b = await new AgenteService(llm23b, agenteRepo, lecturasA2).conversar(profeCtx, { mensaje: `Faltó Ajenoav el ${dm(d1)}` });
    ok("23. una acción rechazada termina la pregunta: una sola llamada al modelo y sin propuesta", `${r23b.respuesta} | ${llm23b.pedidos.length} ${r23b.acciones.length} ${await pendientes()}`, 'No encontré a "Ajenoav" en Pruebaav Kids. | 1 0 0');
    // Publicar una evaluación sin notas: no promete avisos
    await container.calificacionService.crearEvaluacion({ cursoId: m.cursoId, nombre: "Unit 6 test", tipo: "examen", fecha: dia(d2), periodo: periodo17 }, m.profesorId);
    const r23c = await herr("proponer_publicacion", { que: "evaluacion", curso: "", evaluacion: "Unit 6 test", periodo: "" });
    ok("23. publicar sin notas: el resumen no promete avisos", resumenDe(r23c), "Publicar «Unit 6 test» (Pruebaav Kids): 0 notas cargadas, 2 alumnos sin nota. Todavía no tiene notas cargadas: no se envía ningún aviso; las familias la ven en la app.");
    ok("23. …y el resultado tampoco", (await acciones.confirmar(idDe(r23c), profe)).texto, "Listo: evaluación publicada. Todavía no tiene notas: no se envió ningún aviso.");

    // ===== Tanda A3: acciones de secretaría y administración =====
    await limpiarFilas();
    await prisma.asistencia.deleteMany({ where: { cursoId: m.cursoId } });
    const secre = { usuarioId: m.secre, rol: "secretario" as const, canal: "web" as const };
    const admin = { usuarioId: m.admin, rol: "admin" as const, canal: "web" as const };
    const lecturasA3 = new LecturasConServices({
      alumnoService: container.alumnoService,
      cursoService: container.cursoService,
      cuotaService: container.cuotaService,
      asistenciaService: container.asistenciaService,
      calificacionService: container.calificacionService,
      observacionService: container.observacionService,
      cicloService: container.cicloService,
      configuracionService: container.configuracionService,
      notificacionService: container.notificacionService,
      accionService: acciones,
      familias: container.familiasConAviso,
      padreService: container.padreService,
      profesorService: container.profesorService,
      usuarioService: container.usuarioService,
      chatService: chats,
    });
    const ctxSecre = { canal: "web" as const, rol: "secretario" as const, usuarioId: m.secre, conversacionId: "conv-a3", alumnos: [] as { clave: string; id: string; nombreDePila: string }[], pregunta: undefined as string | undefined };
    const herr3 = (nombre: string, args: Record<string, string>, ctx: Omit<typeof ctxSecre, "rol"> & { rol: "secretario" | "admin" | "profesor" | "padre" } = ctxSecre) => ejecutarHerramienta(HERRAMIENTAS, ctx, nombre, JSON.stringify(args), lecturasA3);
    const accion3 = (r: Awaited<ReturnType<typeof herr3>>) => (r.resultado === "ok" ? r.acciones?.[0] : undefined);
    const decir3 = (r: Awaited<ReturnType<typeof herr3>>) => (JSON.parse(r.contenido) as { decir?: string }).decir ?? "(sin decir)";
    const id3 = (r: Awaited<ReturnType<typeof herr3>>) => {
      const a = accion3(r);
      if (a?.type !== "propuesta") throw new Error(`no hubo propuesta: ${r.contenido}`);
      return a.id;
    };
    const resumen3 = (r: Awaited<ReturnType<typeof herr3>>) => {
      const a = accion3(r);
      return a?.type === "propuesta" ? a.resumen : `(sin propuesta: ${r.contenido})`;
    };
    const pendientes3 = () => prisma.propuestaDeAccion.count({ where: { usuarioId: { in: [m.secre, m.admin] }, estado: "pendiente" } });
    const anio = ciclo.anio;
    // Cuotas de prueba (ids prueba-tmp-av-*: limpiarMundo las borra con sus alumnos).
    const cuota3 = (alumno: string, mes: number, estado: "vencida" | "pendiente" | "pagada", monto = 35_000) =>
      prisma.cuota.create({ data: { id: `${alumno}-a3-${mes}`, alumnoId: alumno, mes, anio, montoBase: monto, descuento: 0, montoFinal: monto, vencimiento: new Date(Date.UTC(anio, mes - 1, 10)), estado } });
    await cuota3(m.hijo1, 9, "pagada");
    await cuota3(m.hijo1, 10, "vencida");
    await cuota3(m.hijo1, 11, "vencida");
    await cuota3(m.hijo2, 12, "pendiente", 31_500);
    const estadoCuota = async (alumno: string, mes: number) => (await prisma.cuota.findUniqueOrThrow({ where: { id: `${alumno}-a3-${mes}` } })).estado;
    const pagosDe = (alumno: string) => prisma.pago.findMany({ where: { cuota: { alumnoId: alumno } } });

    // 24. Cobro: el monto sale del sistema; proponer no cobra; confirmar paga con la cuenta de quien confirma
    const r24 = await herr3("proponer_cobro", { cobro: "Tomasav: octubre, noviembre", medio: "efectivo" });
    ok("24. el resumen: alumno, meses con el monto del sistema y el total", resumen3(r24), "Registrar cobro — efectivo, hoy:\nTomasav Pruebaav: octubre $35.000, noviembre $35.000\nTotal: $70.000");
    ok("24. …el modelo solo recibe «listo»", r24.contenido, JSON.stringify({ listo: true }));
    ok("24. proponer no cobra nada", `${await estadoCuota(m.hijo1, 10)} ${await estadoCuota(m.hijo1, 11)} ${(await pagosDe(m.hijo1)).length}`, "vencida vencida 0");
    const f24 = await filaDe(id3(r24));
    ok("24. la propuesta es de la secretaria, con tipo cobro y lo que se va a ejecutar", `${f24.usuarioId === m.secre} ${f24.rol} ${f24.tipo} ${f24.conversacionId}`, "true secretario cobro conv-a3");
    const c24 = await acciones.confirmar(id3(r24), secre);
    ok("24. confirmar: las dos cuotas quedan pagadas y el resultado dice cuántas y el total", `${c24.estado} · ${c24.texto} · ${await estadoCuota(m.hijo1, 10)} ${await estadoCuota(m.hijo1, 11)}`, "confirmada · Listo: cobro registrado (2 cuotas, total $70.000). · pagada pagada");
    const pagos24 = await pagosDe(m.hijo1);
    ok("24. los pagos son de la secretaria, en efectivo y por el monto de la cuota", `${pagos24.length} ${pagos24.every((p) => p.registradoPor === m.secre && p.metodo === "efectivo" && p.monto === 35_000)}`, "2 true");
    ok("24. los importes que mande el modelo se ignoran", resumen3(await herr3("proponer_cobro", { cobro: "Lunaav: diciembre $99999", medio: "efectivo" })), "Registrar cobro — efectivo, hoy:\nLunaav Pruebaav: diciembre $31.500\nTotal: $31.500");
    ok("24. la auditoría no guarda nombres del cobro", si(JSON.stringify(await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: m.secre, herramienta: "proponer_cobro" }, select: { argumentos: true } })).includes("Tomás")), "no");
    // Los que no se pueden proponer: un decir y ninguna propuesta
    // El cobro tal como lo escribe el modelo, sin «:»
    const r24sin = await herr3("proponer_cobro", { cobro: "Lunaav diciembre", medio: "efectivo" });
    ok("24. cobro sin «:»: alumno y mes se separan", resumen3(r24sin).split("\n").slice(1, 3).join(" | "), "Lunaav Pruebaav: diciembre $31.500 | Total: $31.500");
    ok("24. cobro sin «:» con el importe del modelo: el monto es el del sistema", resumen3(await herr3("proponer_cobro", { cobro: "Lunaav diciembre $99999", medio: "efectivo" })).split("\n").slice(1, 2).join(""), "Lunaav Pruebaav: diciembre $31.500");
    ok("24. cobro sin «:» de dos meses: el alumno se encuentra (el mes ya estaba pagado)", decir3(await herr3("proponer_cobro", { cobro: "Tomasav octubre y noviembre", medio: "efectivo" })), "La cuota de octubre de Tomasav ya está pagada.");
    await limpiarFilas();
    const antes24 = await pendientes3();
    ok("24. sin el medio de pago se pregunta (no se asume efectivo)", decir3(await herr3("proponer_cobro", { cobro: "Lunaav: diciembre", medio: "" })), "¿Cómo pagó: efectivo, transferencia, Mercado Pago u otro?");
    ok("24. un mes ya pagado", decir3(await herr3("proponer_cobro", { cobro: "Tomasav: octubre", medio: "efectivo" })), "La cuota de octubre de Tomasav ya está pagada.");
    ok("24. un mes que no existe", decir3(await herr3("proponer_cobro", { cobro: "Lunaav: enero", medio: "efectivo" })), "Lunaav no tiene una cuota de enero.");
    ok("24. sin meses: lista lo que se debe y pregunta cuáles", decir3(await herr3("proponer_cobro", { cobro: "Lunaav", medio: "efectivo" })), "Lunaav Pruebaav tiene sin pagar: diciembre. ¿Cuáles cobro?");
    ok("24. «todas» sin cuotas vencidas", decir3(await herr3("proponer_cobro", { cobro: "Lunaav: todas", medio: "efectivo" })), "Lunaav no tiene cuotas vencidas.");
    ok("24. un mes mal escrito se pregunta", decir3(await herr3("proponer_cobro", { cobro: "Lunaav: pesos", medio: "efectivo" })), "No entendí el mes «pesos» de Lunaav: decime los meses por nombre.");
    ok("24. un nombre ambiguo se pregunta con el curso de cada uno", si(/^¿.*Lunaav Pruebaav de Pruebaav Kids.*Tomasav Pruebaav de Pruebaav Kids.*\?$/.test(decir3(await herr3("proponer_cobro", { cobro: "Pruebaav: octubre", medio: "efectivo" })))), "sí");
    ok("24. uno inexistente", decir3(await herr3("proponer_cobro", { cobro: "Zzqxwv: octubre", medio: "efectivo" })), "No encontré un alumno con ese nombre.");
    ok("24. nada de lo anterior dejó una propuesta", (await pendientes3()) - antes24, 0);
    ok("24. más de 10 alumnos", decir3(await herr3("proponer_cobro", { cobro: Array.from({ length: 11 }, (_, i) => `Alumno${i}: octubre`).join("; "), medio: "efectivo" })), "Puedo cobrar hasta 10 alumnos por vez.");
    // Una clave de buscar_alumno vale como nombre; Mercado Pago con espacio; varios alumnos y meses
    const ctxConClaves = { ...ctxSecre, alumnos: [{ clave: "a1", id: m.hijo2, nombreDePila: "Lunaav" }] };
    const r24b = await herr3("proponer_cobro", { cobro: "a1: diciembre; Tomasav: todas", medio: "mercado pago" }, ctxConClaves);
    ok("24. por clave (a1), «todas» para otro alumno sin vencidas y se frena", decir3(r24b), "Tomasav no tiene cuotas vencidas.");
    await prisma.cuota.update({ where: { id: `${m.hijo1}-a3-11` }, data: { estado: "vencida" } });
    await prisma.pago.deleteMany({ where: { cuotaId: `${m.hijo1}-a3-11` } });
    const r24c = await herr3("proponer_cobro", { cobro: "a1: diciembre; Tomasav: todas", medio: "mercado pago" }, ctxConClaves);
    ok("24. varios alumnos, por clave y «todas» las vencidas, con Mercado Pago", resumen3(r24c), "Registrar cobro — Mercado Pago, hoy:\nLunaav Pruebaav: diciembre $31.500\nTomasav Pruebaav: noviembre $35.000\nTotal: $66.500");
    // Cambia algo entre proponer y confirmar: la cuota se paga por otro camino
    await container.cuotaService.registrarPago({ cuotaIds: [`${m.hijo2}-a3-12`], metodo: "efectivo", registradoPor: m.admin });
    const c24c = await acciones.confirmar(id3(r24c), secre);
    ok("24. si una cuota se pagó en el medio no se cobra nada y se avisa «cambió algo»", `${c24c.estado} · ${c24c.texto} · ${await estadoCuota(m.hijo1, 11)} · ${(await pagosDe(m.hijo2)).length} pago`, "fallida · Mientras tanto cambió algo: pedímelo de nuevo. · vencida · 1 pago");
    // Cambia el monto
    const r24d = await herr3("proponer_cobro", { cobro: "Tomasav: noviembre", medio: "transferencia" });
    await prisma.cuota.update({ where: { id: `${m.hijo1}-a3-11` }, data: { montoFinal: 40_000 } });
    ok("24. si cambió el monto de una cuota tampoco", (await acciones.confirmar(id3(r24d), secre)).estado, "fallida");
    await prisma.cuota.update({ where: { id: `${m.hijo1}-a3-11` }, data: { montoFinal: 35_000 } });
    // Topes de cuotas: más de 24 en un pedido (con un servicio de cuotas de mentira, sin tocar la base)
    const stubCuotas = Array.from({ length: 13 }, (_, i) => ({ id: `c${i}`, alumnoId: "x", mes: (i % 12) + 1, anio: 2000 + i, montoBase: 1, descuento: 0, montoFinal: 1, vencimiento: new Date(), estado: "vencida" as const }));
    const proponedorTope = new ProponedorDelInstituto({
      accionService: { proponer: async () => { throw new Error("no debía proponer"); } },
      cuotaService: { listarTodas: async () => [], registrarPago: async () => [], listarPorAlumno: async () => stubCuotas },
      chatService: chats,
      padreService: container.padreService,
      alumnoService: container.alumnoService,
      observacionService: container.observacionService,
      cursoService: container.cursoService,
      cicloService: container.cicloService,
      configuracionService: container.configuracionService,
      usuarioService: container.usuarioService,
      profesorService: container.profesorService,
    });
    const rTope = await proponedorTope.proponer({ usuarioId: m.secre, rol: "secretario", canal: "web", conversacionId: null }, "cobro", { cobro: "Tomasav: todas; Luna: todas", medio: "efectivo" });
    ok("24. más de 24 cuotas en un pedido", rTope.ok ? "propuso" : rTope.texto, "Puedo cobrar hasta 24 cuotas por vez.");
    ok("24. la herramienta solo existe para administración y secretaría, y no por WhatsApp", `${(await herr3("proponer_cobro", { cobro: "Tomasav: octubre", medio: "efectivo" }, { ...ctxSecre, rol: "profesor" })).resultado} ${(await herr3("proponer_cobro", { cobro: "x", medio: "x" }, { ...ctxSecre, rol: "padre" })).resultado} ${(await ejecutarHerramienta(HERRAMIENTAS, { ...ctxSecre, canal: "whatsapp" }, "proponer_cobro", "{}", lecturasA3)).resultado}`, "denegado denegado denegado");
    const r24e = await ejecutarHerramienta(HERRAMIENTAS, { ...ctxSecre, canal: "telegram" }, "proponer_cobro", JSON.stringify({ cobro: "Tomasav: noviembre", medio: "efectivo" }), lecturasA3);
    ok("24. por Telegram la propuesta queda del canal telegram y la web no la confirma", `${(await filaDe(id3(r24e))).canal} ${(await acciones.confirmar(id3(r24e), secre)).estado}`, "telegram ya-no-sirve");
    await limpiarFilas();

    // 25. Mensaje a una familia: llega a Mensajes como del instituto, a nombre de quien confirma
    const textoMsg = "Mañana no hay clases por el paro de transporte.";
    const ctxMsg = { ...ctxSecre, pregunta: `Mandale un mensaje a la mamá de Tomasav: ${textoMsg}` };
    const r25 = await herr3("proponer_mensaje_familia", { para: "Tomasav", texto: textoMsg }, ctxMsg);
    ok("25. el resumen: la familia, sus alumnos activos y el texto tal cual", resumen3(r25), `Mensaje a Pruebaav padre (responsable de Lunaav Pruebaav y Tomasav Pruebaav):\n«${textoMsg}»`);
    ok("25. proponer no manda nada", (await mensajes()).includes(textoMsg), false);
    autores.length = 0;
    const c25 = await acciones.confirmar(id3(r25), secre);
    ok("25. confirmar manda el mensaje y lo dice", `${c25.estado} · ${c25.texto} · ${(await mensajes()).includes(textoMsg)}`, "confirmada · Listo: mensaje enviado. · true");
    const msg25 = await prisma.mensaje.findFirstOrThrow({ where: { texto: textoMsg, chat: { padreId: m.padreId } } });
    ok("25. es del instituto, de la cuenta de la secretaria (no «el sistema»)", `${msg25.emisorId === m.secre} ${msg25.rolEmisor} ${JSON.stringify(autores.at(-1))}`, `true secretario ${JSON.stringify({ usuarioId: m.secre, rol: "secretario" })}`);
    const pedido25 = "Decile a la familia de Tomasav que mañana no hay clases por el paro";
    const r25redactada = await herr3("proponer_mensaje_familia", { para: "Tomasav", texto: "Hola, les avisamos que mañana no hay clases por el paro" }, { ...ctxMsg, pregunta: pedido25 });
    ok("25. el mensaje redactado por el modelo (sin datos nuevos) se usa tal cual", resumen3(r25redactada).split("\n").slice(1).join("\n"), "«Hola, les avisamos que mañana no hay clases por el paro.»");
    const r25limpia = await herr3("proponer_mensaje_familia", { para: "Tomasav", texto: "Hola, les avisamos que mañana no hay clases a las 18:30 por el paro" }, { ...ctxMsg, pregunta: pedido25 });
    ok("25. si el modelo suma un dato que la persona no dijo (una hora), sale el pedido sin su envoltorio", resumen3(r25limpia).split("\n").slice(1).join("\n"), "«Mañana no hay clases por el paro.»");
    const r25b = await herr3("proponer_mensaje_familia", { para: "Pruebaav padre", texto: textoMsg }, ctxMsg);
    ok("25. también por el nombre del responsable", resumen3(r25b).split("\n")[0], "Mensaje a Pruebaav padre (responsable de Lunaav Pruebaav y Tomasav Pruebaav):");
    ok("25. un texto que no salió de la pregunta pide el texto y no propone", decir3(await herr3("proponer_mensaje_familia", { para: "Tomasav", texto: "Les recordamos que la cuota vence el viernes" }, ctxMsg)), "¿Qué querés que diga el mensaje?");
    ok("25. un nombre inexistente", decir3(await herr3("proponer_mensaje_familia", { para: "Zzqxwv", texto: textoMsg }, ctxMsg)), "No encontré un alumno ni un responsable con ese nombre.");
    // Sin cuenta o con la cuenta desactivada
    await prisma.padre.create({ data: { id: `${P}-sc`, nombre: "Pruebaav", apellido: "Sincuenta", dni: "99400003" } });
    ok("25. una ficha sin cuenta avisa que lo va a ver cuando tenga cuenta", resumen3(await herr3("proponer_mensaje_familia", { para: "Sincuenta", texto: textoMsg }, ctxMsg)), `Mensaje a Pruebaav Sincuenta:\n«${textoMsg}»\nTodavía no entró al sistema: lo va a ver cuando tenga cuenta.`);
    await prisma.usuario.update({ where: { id: m.ajeno }, data: { estado: "inactivo" } });
    ok("25. con la cuenta desactivada también lo avisa", resumen3(await herr3("proponer_mensaje_familia", { para: "Ajenoav", texto: textoMsg }, ctxMsg)).split("\n").at(-1), "Su cuenta está desactivada.");
    await prisma.usuario.update({ where: { id: m.ajeno }, data: { estado: "activo" } });
    // Cambia algo: la ficha desaparece
    const r25c = await herr3("proponer_mensaje_familia", { para: "Sincuenta", texto: textoMsg }, ctxMsg);
    await prisma.padre.delete({ where: { id: `${P}-sc` } });
    ok("25. si la ficha ya no existe al confirmar no se manda", (await acciones.confirmar(id3(r25c), secre)).estado, "fallida");
    // Tope de 20 por hora
    await limpiarFilas();
    const lleno3 = (n: number, tipo: string, resueltaEn: Date) =>
      prisma.propuestaDeAccion.createMany({
        data: Array.from({ length: n }, (_, i) => ({ id: `${P}-fila3-${tipo}-${i}-${resueltaEn.getTime()}`, tipo, usuarioId: m.secre, rol: "secretario" as const, canal: "web", datos: {}, resumen: "x", estado: "confirmada", creadaEn: resueltaEn, venceEn: resueltaEn, resueltaEn })),
      });
    await lleno3(20, "mensaje_familia", new Date(Date.now() - 10 * MIN));
    ok("25. 20 mensajes confirmados en la última hora: el 21 se frena con el texto fijo", decir3(await herr3("proponer_mensaje_familia", { para: "Tomasav", texto: textoMsg }, ctxMsg)), "Ya mandaste muchos mensajes a familias en la última hora. Seguí desde Mensajes en la app.");
    await limpiarFilas();
    await lleno3(19, "mensaje_familia", new Date(Date.now() - 10 * MIN));
    ok("25. con 19 todavía se puede", accion3(await herr3("proponer_mensaje_familia", { para: "Tomasav", texto: textoMsg }, ctxMsg))?.type, "propuesta");
    await limpiarFilas();

    // 26. Observación con cualquier alumno activo: solo las cuatro categorías de siempre
    const textoObs3 = "Se destacó en la presentación oral frente al grupo";
    const ctxObs = { ...ctxSecre, pregunta: `Dejale una observación a Ajenoav, felicitación: ${textoObs3}` };
    const r26 = await herr3("proponer_observacion_instituto", { alumno: "Ajenoav", categoria: "felicitación", texto: textoObs3 }, ctxObs);
    ok("26. el resumen lleva el texto tal cual y avisa que la familia la ve", resumen3(r26), `Escribir una observación para Ajenoav Pruebaav (felicitación):\n«${textoObs3}»\nLa familia la ve en la app.`);
    ok("26. proponer no escribe nada", await prisma.observacion.count({ where: { alumnoId: m.alumnoAjeno } }), 0);
    ok("26. confirmar", (await acciones.confirmar(id3(r26), secre)).texto, "Listo: observación guardada. La familia la ve y recibe el aviso.");
    const o26 = await prisma.observacion.findFirstOrThrow({ where: { alumnoId: m.alumnoAjeno } });
    ok("26. es de la cuenta de la secretaria, como secretaria, con el texto exacto", `${o26.emisorId === m.secre} ${o26.emisorRol} ${o26.categoria} ${o26.texto === textoObs3}`, "true secretario felicitacion true");
    ok("26. sin categoría se pregunta cuál", decir3(await herr3("proponer_observacion_instituto", { alumno: "Ajenoav", categoria: "", texto: textoObs3 }, ctxObs)), "¿De qué categoría? Puede ser: académica, de comportamiento, felicitación o administrativa.");
    ok("26. una categoría de curso no vale (son de cada profesor)", decir3(await herr3("proponer_observacion_instituto", { alumno: "Ajenoav", categoria: "lectura", texto: textoObs3 }, ctxObs)).startsWith("No encontré esa categoría. Puede ser: académica"), true);
    ok("26. un texto que no salió de la pregunta pide el texto", decir3(await herr3("proponer_observacion_instituto", { alumno: "Ajenoav", categoria: "académica", texto: "Tiene que mejorar la lectura en voz alta" }, ctxObs)), "¿Qué querés que diga la observación?");
    ok("26. más de 1000 letras se rechaza", decir3(await herr3("proponer_observacion_instituto", { alumno: "Ajenoav", categoria: "académica", texto: "x".repeat(1001) })), "La observación admite hasta 1000 letras.");
    ok("26. un alumno inexistente", decir3(await herr3("proponer_observacion_instituto", { alumno: "Zzqxwv", categoria: "académica", texto: "x" })), "No encontré un alumno con ese nombre.");
    ok("26. la auditoría no guarda el texto ni el nombre", si(JSON.stringify(await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: m.secre, herramienta: "proponer_observacion_instituto" }, select: { argumentos: true } })).includes("presentación") || JSON.stringify(await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: m.secre, herramienta: "proponer_observacion_instituto" }, select: { argumentos: true } })).includes("Ajenoav")), "no");
    await limpiarFilas();

    // 27. Inscribir con un responsable que ya existe
    const cicloActivo = (await container.cicloService.listarCiclos()).find((c) => c.activo)!;
    const mesHoy = Number(hoy.slice(5, 7));
    const valorCuota = (await container.configuracionService.obtener()).valorCuota;
    const generaCuota = valorCuota !== null && cicloActivo.anio === Number(hoy.slice(0, 4)) && esMesLectivo(mesHoy, calendarioDelCiclo(cicloActivo, cicloActivo.pausas));
    const ctxIns = { ...ctxSecre, pregunta: "Inscribí a Juancito Pruebaav en Pruebaav Kids, su mamá es Pruebaav padre" };
    const pedidoIns = { nombre: "Juancito", apellido: "Pruebaav", curso: "Pruebaav Kids", responsable: "Pruebaav padre", vinculo: "madre" };
    const r27 = await herr3("proponer_inscripcion", pedidoIns, ctxIns);
    const resumen27 = resumen3(r27);
    ok("27. el resumen: alumno, curso del ciclo, responsable con su vínculo y el descuento por hermanos", resumen27.split("\n").slice(0, 3).join(" | "), `Inscribir a Juancito Pruebaav en Pruebaav Kids (ciclo ${cicloActivo.anio}) | Responsable: Pruebaav padre (madre) | Tiene 10% de descuento por hermanos.`);
    ok("27. la cuota del mes solo se menciona si se va a generar de verdad", resumen27.includes("Se genera la cuota de"), generaCuota);
    ok("27. proponer no inscribe a nadie", await prisma.alumno.count({ where: { nombre: "Juancito", padreId: m.padreId } }), 0);
    const c27 = await acciones.confirmar(id3(r27), secre);
    ok("27. confirmar inscribe y lo dice", `${c27.estado} · ${c27.texto}`, "confirmada · Listo: Juancito quedó inscripto en Pruebaav Kids.");
    const nuevo27 = await prisma.alumno.findFirstOrThrow({ where: { nombre: "Juancito", padreId: m.padreId } });
    const insc27 = await prisma.inscripcion.findMany({ where: { alumnoId: nuevo27.id } });
    ok("27. el alumno quedó en el curso, con el vínculo, el descuento y su inscripción del ciclo activo", `${nuevo27.cursoId === m.cursoId} ${nuevo27.vinculoResponsable} ${nuevo27.aplicaDescuentoHermanos} ${insc27.length} ${insc27[0]?.cicloId === cicloActivo.id}`, "true madre true 1 true");
    // Lo que no se propone
    const antes27 = await pendientes3();
    ok("27. un alumno con el mismo nombre ya a cargo de ese responsable", decir3(await herr3("proponer_inscripcion", { ...pedidoIns, nombre: "Tomasav" }, { ...ctxSecre, pregunta: "Inscribí a Tomasav Pruebaav en Pruebaav Kids, Pruebaav padre, madre" })), "Pruebaav padre ya tiene a su cargo un alumno activo llamado Tomasav Pruebaav.");
    ok("27. un responsable que no existe: se manda a Inscribir alumno", decir3(await herr3("proponer_inscripcion", { ...pedidoIns, responsable: "Fulana Inexistente" }, ctxIns)), "No encontré esa ficha de responsable. Si es nuevo, inscribilo desde Alumnos → Inscribir alumno.");
    ok("27. «propio» se hace desde la app", decir3(await herr3("proponer_inscripcion", { ...pedidoIns, vinculo: "propio" }, ctxIns)), "Para inscribir a un adulto como su propio responsable hacelo desde la app.");
    ok("27. sin vínculo se pregunta", decir3(await herr3("proponer_inscripcion", { ...pedidoIns, vinculo: "" }, ctxIns)), "¿Qué vínculo tiene con el alumno: padre, madre o tutor?");
    ok("27. sin curso se pregunta", decir3(await herr3("proponer_inscripcion", { ...pedidoIns, curso: "" }, ctxIns)), "¿En qué curso lo inscribo?");
    ok("27. un curso que no existe en el ciclo activo", decir3(await herr3("proponer_inscripcion", { ...pedidoIns, curso: "Curso Inventado" }, ctxIns)), "No encontré ese curso.");
    ok("27. un nombre que no salió de la pregunta se pregunta", decir3(await herr3("proponer_inscripcion", { ...pedidoIns, nombre: "Roberto", apellido: "Gutiérrez" }, ctxIns)), "¿Cómo se llama el alumno (nombre y apellido)?");
    ok("27. ninguno dejó una propuesta", (await pendientes3()) - antes27, 0);
    // 27b. Lo que pasó en la prueba real: la inscripción dicha en varios mensajes y un responsable ambiguo
    const ctxVarios = { ...ctxSecre, pregunta: "Pruebaav Kids", preguntasRecientes: ["Pruebaav Kids", "Zoeav Pruebaav", "Pruebaav padre", "Inscribí a Zoeav Pruebaav en Pruebaav Kids, responsable Pruebaav padre, es la madre"] };
    const r27c = await herr3("proponer_inscripcion", { nombre: "Zoeav", apellido: "Pruebaav", curso: "Pruebaav Kids", responsable: "Pruebaav", vinculo: "madre" }, ctxVarios);
    ok("27. el nombre dicho dos mensajes antes vale y «Pruebaav padre» desempata al responsable", resumen3(r27c).split("\n").slice(0, 2).join(" | "), `Inscribir a Zoeav Pruebaav en Pruebaav Kids (ciclo ${cicloActivo.anio}) | Responsable: Pruebaav padre (madre)`);
    ok("27. un nombre que no está en ningún mensaje se pregunta", decir3(await herr3("proponer_inscripcion", { nombre: "Roberto", apellido: "Gutiérrez", curso: "Pruebaav Kids", responsable: "Pruebaav padre", vinculo: "madre" }, ctxVarios)), "¿Cómo se llama el alumno (nombre y apellido)?");
    ok("27. un responsable que no existe se avisa antes de preguntar el nombre", decir3(await herr3("proponer_inscripcion", { nombre: "", apellido: "", curso: "", responsable: "Zzqxwv Nadie", vinculo: "" }, { ...ctxSecre, pregunta: "Inscribí a alguien, responsable Zzqxwv Nadie" })), "No encontré esa ficha de responsable. Si es nuevo, inscribilo desde Alumnos → Inscribir alumno.");
    ok("27. sin desempate escrito el responsable ambiguo se pregunta", si(decir3(await herr3("proponer_inscripcion", { nombre: "Zoeav", apellido: "Pruebaav", curso: "Pruebaav Kids", responsable: "Pruebaav", vinculo: "madre" }, { ...ctxSecre, pregunta: "Zoeav Pruebaav", preguntasRecientes: ["Zoeav Pruebaav"] })).startsWith("¿")), "sí");
    // 27c. Un curso inactivo se avisa ANTES de pedir o resolver el responsable (aunque el responsable ni exista)
    await prisma.curso.update({ where: { id: m.cursoId }, data: { estado: "inactivo" } });
    try {
      ok("27. un curso inactivo se avisa antes de pedir el responsable", decir3(await herr3("proponer_inscripcion", { nombre: "Zoeav", apellido: "Pruebaav", curso: "Pruebaav Kids", responsable: "", vinculo: "" }, { ...ctxSecre, pregunta: "Inscribí a Zoeav Pruebaav en Pruebaav Kids" })), "El curso Pruebaav Kids está inactivo: no se puede inscribir ahí.");
      ok("27. …también con un responsable que no existe", decir3(await herr3("proponer_inscripcion", { nombre: "Zoeav", apellido: "Pruebaav", curso: "Pruebaav Kids", responsable: "Zzqxwv Nadie", vinculo: "" }, { ...ctxSecre, pregunta: "Inscribí a Zoeav Pruebaav en Pruebaav Kids" })), "El curso Pruebaav Kids está inactivo: no se puede inscribir ahí.");
    } finally {
      await prisma.curso.update({ where: { id: m.cursoId }, data: { estado: "activo" } });
    }
    ok("27. con el curso activo vuelve a pedir el responsable", decir3(await herr3("proponer_inscripcion", { nombre: "Zoeav", apellido: "Pruebaav", curso: "Pruebaav Kids", responsable: "", vinculo: "" }, { ...ctxSecre, pregunta: "Inscribí a Zoeav Pruebaav en Pruebaav Kids" })), "¿Quién es el responsable? Tiene que ser una ficha que ya exista.");
    // Cambia algo entre proponer y confirmar: el curso deja de estar activo
    const r27b = await herr3("proponer_inscripcion", { ...pedidoIns, nombre: "Mariano" }, { ...ctxIns, pregunta: "Inscribí a Mariano Pruebaav en Pruebaav Kids, Pruebaav padre, madre" });
    await prisma.curso.update({ where: { id: m.cursoId }, data: { estado: "inactivo" } });
    const c27b = await acciones.confirmar(id3(r27b), secre);
    await prisma.curso.update({ where: { id: m.cursoId }, data: { estado: "activo" } });
    ok("27. si el curso dejó de estar disponible no se inscribe", `${c27b.estado} ${await prisma.alumno.count({ where: { nombre: "Mariano", padreId: m.padreId } })}`, "fallida 0");
    // Deja el mundo como estaba: el alumno nuevo, su inscripción y su cuota (el resto lo borra limpiarMundo)
    await prisma.cuota.deleteMany({ where: { alumnoId: nuevo27.id } });
    await prisma.inscripcion.deleteMany({ where: { alumnoId: nuevo27.id } });
    await prisma.alumno.delete({ where: { id: nuevo27.id } });
    await limpiarFilas();

    // 28. Crear cuenta asistida (solo administración y solo web): no propone ni ejecuta nada, abre el formulario de esa ficha
    await prisma.padre.create({ data: { id: `${P}-sc`, nombre: "Pruebaav", apellido: "Sincuenta", dni: "99400003" } });
    await prisma.alumno.create({ data: { id: `${P}-hijo-sc`, nombre: "Sincuentaav", apellido: "Pruebaav", dni: "99400014", fechaNacimiento: new Date("2016-01-01T00:00:00Z"), fechaInscripcion: new Date(), estado: "activo", padreId: `${P}-sc`, cursoId: m.cursoId, aplicaDescuentoHermanos: false } });
    await prisma.profesor.create({ data: { id: `${P}-profe-sc`, nombre: "Pruebaav", apellido: "Docentesincuenta" } });
    const ctxAdmin = { ...ctxSecre, rol: "admin" as const, usuarioId: m.admin };
    const abrir = async (persona: string, ctx = ctxAdmin) => herr3("abrir_crear_cuenta", { persona }, ctx);
    const r28 = await abrir("Sincuenta");
    ok("28. por el nombre de la persona: la acción lleva la clave de su ficha", JSON.stringify(accion3(r28)), JSON.stringify({ type: "crear_cuenta", clave: `padre:${P}-sc` }));
    ok("28. …y el modelo solo recibe «listo»", r28.contenido, JSON.stringify({ listo: true }));
    ok("28. por el alumno («la mamá de Sincuentaav») resuelve a su responsable", JSON.stringify(accion3(await abrir("Sincuentaav"))), JSON.stringify({ type: "crear_cuenta", clave: `padre:${P}-sc` }));
    ok("28. un profesor sin cuenta", JSON.stringify(accion3(await abrir("Docentesincuenta"))), JSON.stringify({ type: "crear_cuenta", clave: `profesor:${P}-profe-sc` }));
    ok("28. quien ya tiene cuenta", decir3(await abrir("Pruebaav padre")), "Pruebaav padre ya tiene cuenta.");
    ok("28. el alumno de alguien que ya tiene cuenta", decir3(await abrir("Tomasav")), "Pruebaav padre ya tiene cuenta.");
    ok("28. alguien que no existe", decir3(await abrir("Zzqxwv")), "No encontré a esa persona entre quienes todavía no tienen cuenta.");
    ok("28. secretaría no puede crear cuentas (la herramienta no existe para ese rol)", (await abrir("Sincuenta", { ...ctxAdmin, rol: "secretario" as never, usuarioId: m.secre })).resultado, "denegado");
    ok("28. por Telegram solo dice dónde se hace", decir3(await abrir("Sincuenta", { ...ctxAdmin, canal: "telegram" as never })), TEXTO_CUENTA_POR_TELEGRAM);
    ok("28. no se crea ninguna cuenta ni propuesta", `${await prisma.usuario.count({ where: { email: { contains: "sincuenta", mode: "insensitive" } } })} ${await pendientes3()}`, "0 0");
    ok("28. la auditoría no guarda a quién se buscó", si(JSON.stringify(await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: m.admin, herramienta: "abrir_crear_cuenta" }, select: { argumentos: true } })).includes("Sincuenta")), "no");
    // De punta a punta con el asistente (modelo falso): texto fijo, la acción viaja aparte y la contraseña nunca pasa por el chat
    const llm28 = new FakeLlmClient([pide("abrir_crear_cuenta", JSON.stringify({ persona: "Sincuenta" })), texto("¡Listo! Creé la cuenta con la contraseña 1234.")]);
    const r28b = await new AgenteService(llm28, agenteRepo, lecturasA3).conversar({ canal: "web", rol: "admin", usuarioId: m.admin }, { mensaje: "Creale una cuenta a Sincuenta" });
    ok("28. con el asistente: el texto es fijo (no lo que redacte el modelo)", r28b.respuesta, TEXTO_FORMULARIO_ABIERTO);
    ok("28. …y trae la acción de abrir el formulario", JSON.stringify(r28b.acciones), JSON.stringify([{ type: "crear_cuenta", clave: `padre:${P}-sc` }]));
    const llm28c = new FakeLlmClient([pide("abrir_crear_cuenta", JSON.stringify({ persona: "Zzqxwv" })), texto("Listo, ya la creé.")]);
    const r28c = await new AgenteService(llm28c, agenteRepo, lecturasA3).conversar({ canal: "web", rol: "admin", usuarioId: m.admin }, { mensaje: "Creale una cuenta a Zzqxwv" });
    ok("28. con el asistente, un rechazo termina la pregunta con el motivo", `${r28c.respuesta} | ${llm28c.pedidos.length} ${r28c.acciones.length}`, "No encontré a esa persona entre quienes todavía no tienen cuenta. | 1 0");
    await prisma.alumno.delete({ where: { id: `${P}-hijo-sc` } });
    await prisma.padre.delete({ where: { id: `${P}-sc` } });
    await prisma.profesor.delete({ where: { id: `${P}-profe-sc` } });

    // 29. De punta a punta con el asistente (modelo falso), secretaría y administración
    await limpiarFilas();
    await prisma.cuota.update({ where: { id: `${m.hijo1}-a3-11` }, data: { estado: "vencida" } });
    const llm29 = new FakeLlmClient([
      pide("proponer_cobro", JSON.stringify({ cobro: "Tomasav: noviembre", medio: "efectivo" })),
      texto("¡Listo! Ya cobré $99 mil de noviembre."),
    ]);
    const r29 = await new AgenteService(llm29, agenteRepo, lecturasA3).conversar({ canal: "web", rol: "secretario", usuarioId: m.secre }, { mensaje: "Cobrá noviembre de Tomás, en efectivo" });
    ok("29. el texto que ve la persona es fijo (no lo que redactó el modelo)", r29.respuesta, "Te dejé el cobro para que lo confirmes.");
    const a29 = r29.acciones[0];
    ok("29. la acción es la propuesta de cobro y el modelo nunca vio su id", `${r29.acciones.length} ${a29?.type === "propuesta" ? a29.tipo : a29?.type} ${si(JSON.stringify(llm29.pedidos).includes(a29?.type === "propuesta" ? a29.id : "?"))}`, "1 cobro no");
    ok("29. todavía no se cobró", await estadoCuota(m.hijo1, 11), "vencida");
    const c29 = a29?.type === "propuesta" ? await acciones.confirmar(a29.id, secre) : null;
    ok("29. al confirmar queda pagada", `${c29?.estado} ${await estadoCuota(m.hijo1, 11)}`, "confirmada pagada");
    ok("29. la auditoría: la herramienta y la confirmación, sin textos", (await prisma.usoHerramientaAgente.findMany({ where: { conversacionId: r29.conversacionId }, select: { herramienta: true } })).map((u) => u.herramienta).filter((x) => x !== "uso_de_tokens").sort(), ["confirmar_propuesta", "proponer_cobro"]);
    // Un rechazo no crea propuesta y termina la pregunta con el motivo
    const llm29b = new FakeLlmClient([pide("proponer_cobro", JSON.stringify({ cobro: "Tomasav: octubre", medio: "" })), texto("Listo, cobrado.")]);
    const r29b = await new AgenteService(llm29b, agenteRepo, lecturasA3).conversar({ canal: "web", rol: "secretario", usuarioId: m.secre }, { mensaje: "Cobrá octubre de Tomás" });
    ok("29. un rechazo (falta el medio de pago) termina la pregunta con la pregunta y sin propuesta", `${r29b.respuesta} | ${llm29b.pedidos.length} ${r29b.acciones.length} ${await pendientes3()}`, "¿Cómo pagó: efectivo, transferencia, Mercado Pago u otro? | 1 0 0");
    // El texto del mensaje que no sale de la pregunta pide el texto
    const llm29c = new FakeLlmClient([pide("proponer_mensaje_familia", JSON.stringify({ para: "Tomasav", texto: "Mañana se suspenden las clases por lluvia" }))]);
    const r29c = await new AgenteService(llm29c, agenteRepo, lecturasA3).conversar({ canal: "web", rol: "admin", usuarioId: m.admin }, { mensaje: "Escribile a la familia de Tomás" });
    ok("29. un texto inventado por el modelo: se pregunta qué decir y no hay propuesta", `${r29c.respuesta} | ${r29c.acciones.length} ${await pendientes3()}`, "¿Qué querés que diga el mensaje? | 0 0");
    // Administración propone igual (y por Telegram con el modelo falso)
    const llm29d = new FakeLlmClient([pide("proponer_observacion_instituto", JSON.stringify({ alumno: "Ajenoav", categoria: "comportamiento", texto: "Llegó tarde tres veces" })), texto("Hecho.")]);
    const r29d = await new AgenteService(llm29d, agenteRepo, lecturasA3).conversar({ canal: "telegram", rol: "admin", usuarioId: m.admin }, { mensaje: "Dejale una observación de comportamiento a Ajenoav: llegó tarde tres veces" });
    const a29d = r29d.acciones[0];
    ok("29. administración por Telegram: texto fijo y propuesta del canal telegram", `${r29d.respuesta} ${a29d?.type === "propuesta" ? (await filaDe(a29d.id)).canal : "?"}`, "Te dejé la observación para que la confirmes. telegram");
    ok("29. …y confirmarla desde Telegram la guarda como administración", `${a29d?.type === "propuesta" ? (await acciones.confirmar(a29d.id, { ...admin, canal: "telegram" })).estado : "?"} ${(await prisma.observacion.findMany({ where: { alumnoId: m.alumnoAjeno, categoria: "comportamiento" } })).map((o) => o.emisorRol).join()}`, "confirmada admin");
    await limpiarFilas();
  } finally {
    await prisma.usoHerramientaAgente.deleteMany({ where: { OR: [{ usuarioId: { startsWith: P } }, { conversacionId: { in: ["conv-prueba", "conv-herramienta", "conv-a2"] } }] } });
    await prisma.conversacionAgente.deleteMany({ where: { usuarioId: { startsWith: P } } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
})().catch(async (e) => {
  console.error(e);
  await limpiarMundo(prisma).catch(() => undefined);
  await prisma.$disconnect();
  process.exit(1);
});
