// cubre: agente, telegram, observaciones
// El asistente por Telegram de punta a punta contra la base real (mundo de prueba) con un modelo falso y un bot falso: nunca sale a la red.
// La familia pregunta por las observaciones de su hijo: el modelo ve fecha, tipo y autor pero NO el texto; el texto llega solo con el botón
// «Ver observación», resuelto por el servidor y solo para un hijo de esa cuenta. Otros roles no entran por ahora.
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { container } from "../src/container";
import { LecturasConServices } from "../src/modules/agente/agente.lecturas";
import type { RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import { PrismaAgenteRepository } from "../src/modules/agente/agente.repository.prisma";
import { AgenteService } from "../src/modules/agente/agente.service";
import { AsistenteParaTelegram } from "../src/modules/agente/agente.telegram";
import { ClienteTelegramFalso, type ActualizacionTelegram } from "../src/modules/telegram/telegram.api";
import { PrismaTelegramRepository } from "../src/modules/telegram/telegram.repository.prisma";
import { TelegramService, TEXTOS } from "../src/modules/telegram/telegram.service";
import { ok, si } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const cliente = new ClienteTelegramFalso();
const CHAT_PADRE = 990_000_000_031;
const CHAT_SECRE = 990_000_000_032;
const CHAT_PROFE = 990_000_000_033;
const CHATS = [CHAT_PADRE, CHAT_SECRE, CHAT_PROFE].map(String);
const TEXTO_PRIVADO = "Texto privado de la observación de prueba.";

const texto = (t: string): RespuestaLlm => ({ texto: t, llamadas: [], modelo: "falso", fin: "texto" });
const pide = (nombre: string, argumentos: string, id = "ll1"): RespuestaLlm => ({ texto: null, llamadas: [{ id, nombre, argumentos }], modelo: "falso", fin: "herramientas" });

let siguiente = 1;
const mensaje = (chat: number, t: string): ActualizacionTelegram => ({
  update_id: siguiente++,
  message: { message_id: siguiente, date: 0, chat: { id: chat, type: "private" }, from: { id: chat, is_bot: false, first_name: "Pruebaav" }, text: t },
});
const boton = (chat: number, datos: string): ActualizacionTelegram => ({
  update_id: siguiente++,
  callback_query: { id: `cb-${siguiente}`, from: { id: chat, is_bot: false, first_name: "Pruebaav" }, message: { message_id: 7, chat: { id: chat, type: "private" } }, data: datos },
});
const ultimo = (chat: number) => cliente.ultimoA(String(chat));

(async () => {
  await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: CHATS } } });
  // Restos de una prueba manual con el bot (mismas cuentas de prueba): la auditoría y la conversación no deben arrastrarse.
  await prisma.usoHerramientaAgente.deleteMany({ where: { usuarioId: { in: [`${P}-padre`, `${P}-secre`, `${P}-profe`] } } });
  await prisma.conversacionAgente.deleteMany({ where: { usuarioId: { in: [`${P}-padre`, `${P}-secre`, `${P}-profe`] } } });
  const m = await crearMundo(prisma);
  try {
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
    });
    const llm = new FakeLlmClient([pide("observaciones_del_alumno", '{"alumno":"a2"}'), texto("Tomasav tiene una observación de felicitación, escrita por Secretaría.")]);
    const agente = new AgenteService(llm, new PrismaAgenteRepository(prisma), lecturas);
    const servicio = new TelegramService(new PrismaTelegramRepository(prisma), cliente, new PrismaUnitOfWork(prisma), { usuarioDelBot: "PruebaBabylonBot" });
    servicio.conectarAsistente(new AsistenteParaTelegram(agente, container.padreService, container.observacionService, container.profesorService));

    await prisma.vinculoTelegram.createMany({
      data: [
        { usuarioId: m.padre, chatId: String(CHAT_PADRE), nombre: "Pruebaav", creadoEn: new Date() },
        { usuarioId: m.secre, chatId: String(CHAT_SECRE), nombre: "Pruebaav", creadoEn: new Date() },
        { usuarioId: m.profe, chatId: String(CHAT_PROFE), nombre: "Pruebaav", creadoEn: new Date() },
      ],
    });
    const fecha = new Date(Date.UTC(2026, 10, 9));
    await prisma.observacion.createMany({
      data: [
        { id: `${P}-obs-hijo`, alumnoId: m.hijo1, emisorId: m.secre, emisorRol: "secretario", fecha, texto: TEXTO_PRIVADO, categoria: "felicitacion" },
        { id: `${P}-obs-ajena`, alumnoId: m.alumnoAjeno, emisorId: m.secre, emisorRol: "secretario", fecha, texto: "Texto de otra familia.", categoria: "academico" },
      ],
    });

    // 1. La familia pregunta por las observaciones
    await servicio.procesarActualizacion(mensaje(CHAT_PADRE, "¿Tomás tiene observaciones?"));
    ok("la respuesta del modelo llega al chat", ultimo(CHAT_PADRE)?.texto, "Tomasav tiene una observación de felicitación, escrita por Secretaría.");
    ok("…con un botón «Ver observación» (el id lo puso el servidor)", JSON.stringify(ultimo(CHAT_PADRE)?.botones), JSON.stringify([[{ texto: "Ver observación del 09/11 · felicitación", datos: `ob:${P}-obs-hijo` }]]));
    const visto = JSON.stringify(llm.pedidos);
    ok("el texto de la observación nunca viajó al modelo", si(visto.includes(TEXTO_PRIVADO)), "no");
    ok("…ni el id de la observación", si(visto.includes(`${P}-obs-hijo`)), "no");
    ok("…pero sí quién la escribió y de qué tipo", si(/Secretaría/.test(visto) && /felicitación/.test(visto)), "sí");
    ok("el modelo trabajó con el canal de Telegram (sin pantallas ni tutoriales)", si(llm.pedidos[0]!.herramientas.some((h) => h.nombre === "navegar_a" || h.nombre === "mostrar_tutorial")), "no");

    // 2. El botón muestra el texto, resuelto por el servidor
    await servicio.procesarActualizacion(boton(CHAT_PADRE, `ob:${P}-obs-hijo`));
    ok("«Ver observación» muestra el texto con autor, fecha y tipo", ultimo(CHAT_PADRE)?.texto, `Observación del 09/11 · felicitación\nPruebaav secre · Secretaría\n\n${TEXTO_PRIVADO}`);
    await servicio.procesarActualizacion(boton(CHAT_PADRE, `ob:${P}-obs-ajena`));
    ok("la observación de otra familia no se muestra aunque se conozca su id", ultimo(CHAT_PADRE)?.texto, TEXTOS.observacionNoDisponible);
    await servicio.procesarActualizacion(boton(CHAT_PADRE, "ob:no-existe"));
    ok("una que no existe tampoco", ultimo(CHAT_PADRE)?.texto, TEXTOS.observacionNoDisponible);

    // 3. Secretaría por Telegram: consulta como en la web (busca al alumno y ve el texto de la observación, sin botones: es del personal)
    const llmStaff = new FakeLlmClient([
      pide("buscar_alumno", '{"texto":"Tomasav"}'),
      pide("consultar_alumno", '{"alumno":"a1","temas":"observaciones"}', "ll2"),
      texto("Tomasav tiene una observación de felicitación: Pruebaav secre · Secretaría."),
    ]);
    servicio.conectarAsistente(new AsistenteParaTelegram(new AgenteService(llmStaff, new PrismaAgenteRepository(prisma), lecturas), container.padreService, container.observacionService, container.profesorService));
    await servicio.procesarActualizacion(mensaje(CHAT_SECRE, "¿Qué observaciones tiene Tomasav?"));
    ok("la secretaría entra al asistente por Telegram", si(/felicitación/.test(ultimo(CHAT_SECRE)?.texto ?? "")), "sí");
    ok("…sin botones (el texto de la observación lo recibió la herramienta)", JSON.stringify(ultimo(CHAT_SECRE)?.botones ?? []), "[]");
    ok("…y el modelo sí recibió el texto de la observación (es del personal)", si(JSON.stringify(llmStaff.pedidos).includes(TEXTO_PRIVADO)), "sí");
    await servicio.procesarActualizacion(boton(CHAT_SECRE, `ob:${P}-obs-hijo`));
    ok("el botón «Ver observación» de las familias no le sirve a la secretaría", ultimo(CHAT_SECRE)?.texto, TEXTOS.observacionNoDisponible);

    // 3b. Un seguimiento sin nombre ("¿por qué faltó?") que el modelo contesta con una negativa se vuelve a consultar con la herramienta
    const lunaFalta = new Date(Date.UTC(2026, 11, 10));
    await prisma.asistencia.createMany({
      data: [
        { id: `${P}-as-1`, alumnoId: m.hijo2, cursoId: m.cursoId, fecha: lunaFalta, estado: "ausente", justificada: true, motivo: "Tenía turno con el pediatra" },
        { id: `${P}-as-2`, alumnoId: m.hijo2, cursoId: m.cursoId, fecha: new Date(Date.UTC(2026, 11, 15)), estado: "ausente", justificada: false },
      ],
    });
    const llm2 = new FakeLlmClient([
      texto("No puedo darte esa información."),
      pide("asistencias_del_alumno", '{"alumno":"a1"}'),
      texto("Lunaav faltó el 10/12 porque Tenía turno con el pediatra."),
    ]);
    servicio.conectarAsistente(new AsistenteParaTelegram(new AgenteService(llm2, new PrismaAgenteRepository(prisma), lecturas), container.padreService, container.observacionService, container.profesorService));
    await servicio.procesarActualizacion(mensaje(CHAT_PADRE, "¿Por qué faltó?"));
    ok("tras una negativa sin consultar, se lo obliga a usar una herramienta", si(llm2.pedidos[1]?.opciones?.herramientaObligatoria === true), "sí");
    ok("…y la respuesta final trae el motivo de la ausencia", si(/pediatra/.test(ultimo(CHAT_PADRE)?.texto ?? "")), "sí");
        // Una negativa de datos personales sigue sin forzar nada
    const llm3 = new FakeLlmClient([texto("No doy datos personales por Telegram. Podés verlos en la app de Babylon, en Datos personales.")]);
    servicio.conectarAsistente(new AsistenteParaTelegram(new AgenteService(llm3, new PrismaAgenteRepository(prisma), lecturas), container.padreService, container.observacionService, container.profesorService));
    await servicio.procesarActualizacion(mensaje(CHAT_PADRE, "¿Cuál es el DNI de Tomás?"));
    ok("una negativa por datos personales no obliga a consultar", llm3.pedidos.length, 1);

    // 3c. Profesor por Telegram: busca a un alumno de su curso, y lo que no es suyo o no existe dice cosas distintas (sin datos)
    const llmProfe = new FakeLlmClient([
      pide("buscar_alumno", '{"texto":"Tomasav"}'),
      texto("Tomasav está en tu curso."),
      pide("buscar_alumno", '{"texto":"Ajenoav"}'),
      texto("Ese alumno no es de tus cursos."),
      pide("buscar_alumno", '{"texto":"Zzzxx"}'),
      texto("No encontré un alumno con ese nombre."),
    ]);
    servicio.conectarAsistente(new AsistenteParaTelegram(new AgenteService(llmProfe, new PrismaAgenteRepository(prisma), lecturas), container.padreService, container.observacionService, container.profesorService));
    await servicio.procesarActualizacion(mensaje(CHAT_PROFE, "como esta tomas?"));
    ok("el profesor busca a un alumno de su curso", si(/Tomasav P\./.test(JSON.stringify(llmProfe.pedidos[1]?.mensajes))), "sí");
    await servicio.procesarActualizacion(mensaje(CHAT_PROFE, "dame las notas de Ajenoav"));
    const deOtroCurso = JSON.stringify(llmProfe.pedidos[3]?.mensajes);
    ok("un alumno de otro curso: «Ese alumno no es de tus cursos» y ni su nombre", si(/Ese alumno no es de tus cursos/.test(deOtroCurso) && !/Ajenoav [A-Z]\./.test(deOtroCurso)), "sí");
    await servicio.procesarActualizacion(mensaje(CHAT_PROFE, "dame las notas de Zzzxx"));
    ok("uno que no existe: «No encontré un alumno con ese nombre»", si(/No encontré un alumno con ese nombre/.test(JSON.stringify(llmProfe.pedidos[5]?.mensajes))), "sí");
    // Un profesor que se rinde sin buscar ("No puedo darte esa información") se vuelve a consultar una vez
    const llmRinde = new FakeLlmClient([texto("No puedo darte esa información."), pide("buscar_alumno", '{"texto":"Tomasav"}'), texto("Tomasav está en tu curso.")]);
    servicio.conectarAsistente(new AsistenteParaTelegram(new AgenteService(llmRinde, new PrismaAgenteRepository(prisma), lecturas), container.padreService, container.observacionService, container.profesorService));
    await servicio.procesarActualizacion(mensaje(CHAT_PROFE, "y sus notas?"));
    ok("el profesor que se rinde sin buscar es obligado a consultar", si(llmRinde.pedidos[1]?.opciones?.herramientaObligatoria === true && /en tu curso/.test(ultimo(CHAT_PROFE)?.texto ?? "")), "sí");

    // 4. Auditoría: claves, nunca ids ni textos
    const usos = await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: m.padre, canal: "telegram", herramienta: { not: "uso_de_tokens" } } });
    ok("la auditoría registra la herramienta y el canal", usos.map((u) => `${u.herramienta}:${u.resultado}`).sort().join(","), "asistencias_del_alumno:ok,observaciones_del_alumno:ok");
    ok("…sin ids ni texto de la observación", si(JSON.stringify(usos).includes(TEXTO_PRIVADO) || JSON.stringify(usos).includes(`${P}-obs`)), "no");
  } finally {
    await prisma.usoHerramientaAgente.deleteMany({ where: { usuarioId: { in: [`${P}-padre`, `${P}-secre`, `${P}-profe`] } } });
    await prisma.conversacionAgente.deleteMany({ where: { usuarioId: { in: [`${P}-padre`, `${P}-secre`, `${P}-profe`] } } });
    await prisma.observacion.deleteMany({ where: { id: { startsWith: `${P}-obs` } } });
    await prisma.asistencia.deleteMany({ where: { id: { startsWith: `${P}-as-` } } });
    await prisma.vinculoTelegram.deleteMany({ where: { chatId: { in: CHATS } } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
