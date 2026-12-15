import type { Prisma, PrismaClient } from "@prisma/client";
import { EntityNotFoundError } from "../../core/errors";
import type { AlumnoConClave, CanalAgente } from "./agente.contexto";
import type { AutorMensajeAgente, ConversacionAgente, MensajeAgente, ResultadoDeUso, UsoHerramientaAgente } from "./agente.entity";
import type { AgenteRepository } from "./agente.repository";

type FilaConversacion = Prisma.ConversacionAgenteGetPayload<object>;

const aConversacion = (f: FilaConversacion): ConversacionAgente => ({
  ...f,
  canal: f.canal as CanalAgente,
  claves: Array.isArray(f.claves) ? (f.claves as unknown as AlumnoConClave[]) : [],
});

const aMensaje = (f: Omit<Prisma.MensajeAgenteGetPayload<object>, "orden">): MensajeAgente => ({ ...f, autor: f.autor as AutorMensajeAgente });

export class PrismaAgenteRepository implements AgenteRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private client(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  async findById(id: string, tx?: unknown): Promise<ConversacionAgente | null> {
    const f = await this.client(tx).conversacionAgente.findUnique({ where: { id } });
    return f ? aConversacion(f) : null;
  }

  async findAll(tx?: unknown): Promise<ConversacionAgente[]> {
    return (await this.client(tx).conversacionAgente.findMany()).map(aConversacion);
  }

  async create(c: ConversacionAgente, tx?: unknown): Promise<ConversacionAgente> {
    return aConversacion(await this.client(tx).conversacionAgente.create({ data: { ...c, claves: c.claves as unknown as Prisma.InputJsonValue } }));
  }

  async update(id: string, c: ConversacionAgente, tx?: unknown): Promise<ConversacionAgente> {
    try {
      return aConversacion(await this.client(tx).conversacionAgente.update({ where: { id }, data: { ...c, claves: c.claves as unknown as Prisma.InputJsonValue } }));
    } catch {
      throw new EntityNotFoundError("Conversación", id);
    }
  }

  async delete(id: string, tx?: unknown): Promise<void> {
    await this.client(tx).conversacionAgente.delete({ where: { id } });
  }

  async guardarClaves(conversacionId: string, claves: AlumnoConClave[], tx?: unknown): Promise<void> {
    await this.client(tx).conversacionAgente.update({ where: { id: conversacionId }, data: { claves: claves as unknown as Prisma.InputJsonValue } });
  }

  async agregarMensaje(m: MensajeAgente, tx?: unknown): Promise<MensajeAgente> {
    const c = this.client(tx);
    const [fila] = await Promise.all([
      c.mensajeAgente.create({ data: m }),
      c.conversacionAgente.update({ where: { id: m.conversacionId }, data: { ultimoMensajeEn: m.creadoEn } }),
    ]);
    const { orden: _orden, ...m2 } = fila;
    return aMensaje(m2);
  }

  async ultimosMensajes(conversacionId: string, cantidad: number, tx?: unknown): Promise<MensajeAgente[]> {
    const filas = await this.client(tx).mensajeAgente.findMany({ where: { conversacionId }, orderBy: { orden: "desc" }, take: cantidad });
    return filas.reverse().map(({ orden: _orden, ...m }) => aMensaje(m));
  }

  async ultimaDe(usuarioId: string, rol: ConversacionAgente["rol"], canal: ConversacionAgente["canal"], tx?: unknown): Promise<ConversacionAgente | null> {
    const f = await this.client(tx).conversacionAgente.findFirst({ where: { usuarioId, rol, canal }, orderBy: [{ ultimoMensajeEn: "desc" }, { creadaEn: "desc" }] });
    return f ? aConversacion(f) : null;
  }

  async registrarUso(u: UsoHerramientaAgente, tx?: unknown): Promise<void> {
    await this.client(tx).usoHerramientaAgente.create({ data: { ...u, argumentos: u.argumentos as Prisma.InputJsonValue, resultado: u.resultado satisfies ResultadoDeUso } });
  }

  async borrarConversacionesAntiguas(antesDe: Date, tx?: unknown): Promise<number> {
    // Los mensajes se borran en cascada.
    return (await this.client(tx).conversacionAgente.deleteMany({ where: { ultimoMensajeEn: { lt: antesDe } } })).count;
  }

  async borrarUsosAntiguos(antesDe: Date, tx?: unknown): Promise<number> {
    return (await this.client(tx).usoHerramientaAgente.deleteMany({ where: { creadoEn: { lt: antesDe } } })).count;
  }
}
