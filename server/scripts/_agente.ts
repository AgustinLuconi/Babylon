// cubre: agente, cuotas, alumnos, cursos
// El asistente contra la base real (mundo de prueba, nunca datos de familias) con un modelo falso: nunca sale a la red. Un
// responsable consulta las cuotas y el horario de su hijo por la clave corta; una clave ajena o una herramienta del instituto
// se deniegan; la secretaría busca a un alumno y la clave queda en la conversación; la auditoría guarda claves, nunca ids ni
// DNI; el historial vuelve en orden y la limpieza borra lo viejo.
import { PrismaClient } from "@prisma/client";
import { container } from "../src/container";
import { LecturasConServices } from "../src/modules/agente/agente.lecturas";
import type { RespuestaLlm } from "../src/modules/agente/agente.llm";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import { PrismaAgenteRepository } from "../src/modules/agente/agente.repository.prisma";
import { limpiarAgente } from "../src/modules/agente/agente.scheduler";
import { AgenteService } from "../src/modules/agente/agente.service";
import { ok, si } from "./_check";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const repo = new PrismaAgenteRepository(prisma);
const lecturas = new LecturasConServices(container.alumnoService, container.cursoService, container.cuotaService);
const texto = (t: string): RespuestaLlm => ({ texto: t, llamadas: [], modelo: "falso", fin: "texto" });
const pide = (nombre: string, argumentos: string, id = "ll1"): RespuestaLlm => ({ texto: null, llamadas: [{ id, nombre, argumentos }], modelo: "falso", fin: "herramientas" });
const USUARIO_PADRE = `${P}-agente-padre`;
const USUARIO_SECRETARIA = `${P}-agente-secretaria`;

async function borrarLoDelAgente() {
  await prisma.usoHerramientaAgente.deleteMany({ where: { usuarioId: { in: [USUARIO_PADRE, USUARIO_SECRETARIA] } } });
  await prisma.conversacionAgente.deleteMany({ where: { usuarioId: { in: [USUARIO_PADRE, USUARIO_SECRETARIA] } } });
}

(async () => {
  const m = await crearMundo(prisma);
  try {
    await prisma.cuota.create({
      data: { id: `${P}-agente-cuota`, alumnoId: m.hijo1, mes: 11, anio: 2026, montoBase: 30000, descuento: 0, montoFinal: 30000, vencimiento: new Date("2026-11-10T00:00:00Z"), estado: "vencida" },
    });

    // 1. Responsable: cuotas y horario de su hijo, por la clave corta.
    const llm = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a2"}'), pide("horario_del_alumno", '{"alumno":"a2"}', "ll2"), texto("Debe noviembre.")]);
    const servicio = new AgenteService(llm, repo, lecturas);
    const padre = { canal: "web" as const, rol: "padre" as const, usuarioId: USUARIO_PADRE, padreId: m.padreId };
    const r = await servicio.conversar(padre, { mensaje: "¿Debo algo de Tomás?" });
    ok("responde el texto del modelo", r.respuesta, "Debe noviembre.");
    const contexto = (llm.pedidos[0]!.mensajes[1] as { texto: string }).texto;
    // Orden por nombre: Lunaav (a1), Tomasav (a2).
    ok("el contexto nombra a sus dos hijos con clave", /a1 Lunaav, a2 Tomasav/.test(contexto), true);
    const cuotas = (llm.pedidos[1]!.mensajes.at(-1) as { contenido: string }).contenido;
    ok("cuotas: la de noviembre, formateada", /"mes":"noviembre 2026","estado":"vencida","monto":"\$30\.000","vence":"10\/11"/.test(cuotas), true);
    const horario = (llm.pedidos[2]!.mensajes.at(-1) as { contenido: string }).contenido;
    ok("horario: el curso de prueba con sus clases", /"clases":\["/.test(horario), true);
    const todo = JSON.stringify(llm.pedidos);
    ok("nada de DNI, ids reales ni el alumno ajeno viaja al modelo", si(/9940001|prueba-tmp-av|Ajenoav/.test(todo)), "no");

    // 2. Clave ajena y herramienta del instituto: denegadas.
    const llm2 = new FakeLlmClient([pide("cuotas_del_alumno", '{"alumno":"a3"}'), pide("buscar_alumno", '{"texto":"Ajenoav"}', "ll2"), texto("No puedo.")]);
    await new AgenteService(llm2, repo, lecturas).conversar(padre, { conversacionId: r.conversacionId, mensaje: "¿Y el otro chico?" });
    // Lo que volvió de las herramientas (lo que pidió el modelo, con el nombre que él escribió, no cuenta).
    const devuelto = llm2.pedidos.flatMap((p) => p.mensajes.filter((x) => x.rol === "herramienta"));
    ok("el modelo no recibió nada del alumno ajeno", si(/Ajenoav|Kids|curso/.test(JSON.stringify(devuelto))), "no");

    const usos = await prisma.usoHerramientaAgente.findMany({ where: { usuarioId: USUARIO_PADRE }, orderBy: { creadoEn: "asc" } });
    ok("auditoría del responsable", usos.map((u) => `${u.herramienta}:${u.resultado}`).join(", "), "cuotas_del_alumno:ok, horario_del_alumno:ok, cuotas_del_alumno:denegado, buscar_alumno:denegado");
    ok("la auditoría guarda claves, no ids ni DNI", si(/prueba-tmp-av|9940001/.test(JSON.stringify(usos.map((u) => u.argumentos)))), "no");

    // 3. Historial en orden, también entre pedidos.
    const historial = await repo.ultimosMensajes(r.conversacionId, 10);
    ok("historial en orden", historial.map((h) => h.autor).join(","), "usuario,asistente,usuario,asistente");

    // 4. Secretaría: busca, y la clave queda guardada en la conversación.
    const llm3 = new FakeLlmClient([pide("buscar_alumno", '{"texto":"ajenoav pruebaav"}'), pide("horario_del_alumno", '{"alumno":"a1"}', "ll2"), texto("Cursa los…")]);
    const r3 = await new AgenteService(llm3, repo, lecturas).conversar({ canal: "web", rol: "secretario", usuarioId: USUARIO_SECRETARIA }, { mensaje: "¿Qué horario tiene Ajeno?" });
    const encontrado = (llm3.pedidos[1]!.mensajes.at(-1) as { contenido: string }).contenido;
    ok("buscar: nombre de pila, inicial y curso", /"alumno":"a1","nombre":"Ajenoav P\."/.test(encontrado), true);
    const guardada = await prisma.conversacionAgente.findUnique({ where: { id: r3.conversacionId } });
    // jsonb reordena las claves de cada objeto: se compara campo por campo.
    const [clave] = (guardada?.claves ?? []) as { clave: string; id: string; nombreDePila: string }[];
    ok("la clave quedó en la conversación", `${clave?.clave} ${clave?.id === m.alumnoAjeno} ${clave?.nombreDePila}`, "a1 true Ajenoav");

    // 5. Ajena para otra cuenta.
    const ajena = await servicio.conversar(padre, { conversacionId: r3.conversacionId, mensaje: "hola" }).then(() => "respondió", (e: Error) => e.name);
    ok("la conversación de la secretaría no la abre un responsable", ajena, "EntityNotFoundError");

    // 6. Limpieza: una conversación de hace 100 días se borra con sus mensajes; la de hoy queda.
    await prisma.conversacionAgente.update({ where: { id: r3.conversacionId }, data: { ultimoMensajeEn: new Date(Date.now() - 100 * 86_400_000) } });
    await limpiarAgente(repo);
    ok("la vieja se borró", await prisma.conversacionAgente.count({ where: { id: r3.conversacionId } }), 0);
    ok("sus mensajes también", await prisma.mensajeAgente.count({ where: { conversacionId: r3.conversacionId } }), 0);
    ok("la de hoy sigue", await prisma.conversacionAgente.count({ where: { id: r.conversacionId } }), 1);
  } finally {
    await borrarLoDelAgente();
    await prisma.cuota.deleteMany({ where: { id: `${P}-agente-cuota` } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
})();
