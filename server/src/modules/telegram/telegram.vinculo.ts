import { createHash, randomBytes } from "node:crypto";
import type { Rol } from "../../core/ports";
import type { AccionDeBotonDeAviso } from "./telegram.avisos.entity";
import { leerBotonDeAviso } from "./telegram.avisos.reglas";

// Reglas puras de la conexión con Telegram (con tabla en server/tests/telegram-vinculo.test.ts).

// El enlace vence a los 10 minutos y se usa una sola vez.
export const VIGENCIA_DEL_CODIGO_MS = 10 * 60_000;

// 24 bytes al azar en base64url = 32 caracteres de A-Z, a-z, 0-9, _ y - (la doc admite esos caracteres y hasta 64).
export function generarCodigo(): string {
  return randomBytes(24).toString("base64url");
}

// En la base se guarda solo el hash: quien lea la tabla no puede armar un enlace válido.
export function hashDelCodigo(codigo: string): string {
  return createHash("sha256").update(codigo).digest("hex");
}

export function enlaceDeConexion(usuarioDelBot: string, codigo: string): string {
  return `https://t.me/${usuarioDelBot}?start=${codigo}`;
}

export type EstadoDelCodigo = "valido" | "usado" | "vencido";

export function estadoDelCodigo(codigo: { usadoEn: Date | null; venceEn: Date }, ahora: Date): EstadoDelCodigo {
  if (codigo.usadoEn !== null) return "usado";
  return codigo.venceEn.getTime() > ahora.getTime() ? "valido" : "vencido";
}

// Un mensaje de texto: comando (sin la barra ni la mención @bot) y lo que sigue. La doc: el enlace con start llega como
// "/start <parámetro>".
export function leerComando(texto: string | undefined): { comando: string; argumento: string } | null {
  const t = (texto ?? "").trim();
  const m = /^\/([A-Za-z_]+)(?:@[A-Za-z0-9_]+)?(?:\s+(.*))?$/s.exec(t);
  if (!m) return null;
  return { comando: m[1].toLowerCase(), argumento: (m[2] ?? "").trim() };
}

// Datos de los botones (la doc: 1 a 64 bytes). "c:<id del código>:si|no" confirma o cancela la conexión; "r:<rol>" elige el rol.
export type BotonDelBot = { tipo: "conectar"; codigoId: string; acepta: boolean } | { tipo: "rol"; rol: Rol } | { tipo: "observacion"; id: string } | { tipo: "aviso"; accion: AccionDeBotonDeAviso; envioId: string }
  // «p:<id de la propuesta>:si|no»: confirma o cancela una acción que propuso el asistente.
  | { tipo: "accion"; id: string; acepta: boolean };

const ROLES: Rol[] = ["admin", "secretario", "profesor", "padre"];

export const datosDeConectar = (codigoId: string, acepta: boolean) => `c:${codigoId}:${acepta ? "si" : "no"}`;
export const datosDeRol = (rol: Rol) => `r:${rol}`;
// El id de una propuesta es un UUID sin guiones (32): «p:» + id + «:si» entra de sobra en los 64 bytes.
export const datosDeAccion = (id: string, acepta: boolean) => `p:${id}:${acepta ? "si" : "no"}`;

export function leerBoton(datos: string | undefined): BotonDelBot | null {
  if (!datos) return null;
  const c = /^c:([A-Za-z0-9-]{1,40}):(si|no)$/.exec(datos);
  if (c) return { tipo: "conectar", codigoId: c[1], acepta: c[2] === "si" };
  const p = /^p:([A-Za-z0-9]{1,40}):(si|no)$/.exec(datos);
  if (p) return { tipo: "accion", id: p[1], acepta: p[2] === "si" };
  const o = /^ob:([A-Za-z0-9_-]{1,60})$/.exec(datos);
  if (o) return { tipo: "observacion", id: o[1] };
  const av = leerBotonDeAviso(datos);
  if (av) return { tipo: "aviso", ...av };
  const r = /^r:([a-z]+)$/.exec(datos);
  if (r && (ROLES as string[]).includes(r[1])) return { tipo: "rol", rol: r[1] as Rol };
  return null;
}

// Con qué rol trabaja el bot: el elegido si la cuenta todavía lo tiene; si la cuenta tiene uno solo, ese; si no, hay que preguntar.
export function rolEfectivo(rolActivo: Rol | null, roles: Rol[]): Rol | null {
  if (rolActivo !== null && roles.includes(rolActivo)) return rolActivo;
  return roles.length === 1 ? roles[0] : null;
}

// La doc: en un chat privado, my_chat_member llega solo cuando el usuario bloquea o desbloquea al bot. "kicked" o "left" = lo
// bloqueó; "member" = lo desbloqueó. Otro estado no cambia nada.
export function bloqueoSegun(estado: string): boolean | null {
  if (estado === "kicked" || estado === "left") return true;
  if (estado === "member") return false;
  return null;
}

// Las mismas etiquetas que la app (ROL_LABELS del client).
export const ETIQUETA_DE_ROL: Record<Rol, string> = { admin: "Administrador", secretario: "Secretario", profesor: "Profesor", padre: "Responsable" };
