import { randomUUID } from "node:crypto";
import { fechaHoraEnArgentina } from "../../core/fechas";
import type { Rol } from "../../core/ports";
import type { CanalDeAccion, EstadoDePropuesta, PropuestaDeAccion, QuienActua } from "./accion.entity";

// Reglas puras de las propuestas (con tabla en server/tests/acciones.test.ts).

// Una propuesta se puede confirmar durante 5 minutos.
export const VIGENCIA_DE_PROPUESTA_MS = 5 * 60_000;
// Una propuesta que quedó «ejecutando» más de este tiempo (el servidor se cayó a mitad de camino) se da por fallida.
export const TIEMPO_PARA_DAR_POR_COLGADA_MS = 60_000;
// Confirmaciones por día por cuenta desde Telegram (todos los roles; decisión de Agustín, 2026-12-18).
export const TOPE_DIARIO_EN_TELEGRAM = 30;
export const TEXTO_TOPE_DIARIO = `Llegaste al máximo de ${TOPE_DIARIO_EN_TELEGRAM} acciones por hoy desde Telegram. Seguí desde la app.`;
export const TEXTO_YA_NO_SIRVE = "Esta propuesta ya no sirve (venció, ya se usó o se canceló).";
export const TEXTO_CANCELADA = "Cancelado.";
// Cuánto se guardan las propuestas ya resueltas.
export const DIAS_DE_CONSERVACION = 90;

export const nuevoIdDePropuesta = (): string => randomUUID().replaceAll("-", "");

export const venceEnDe = (ahora: Date): Date => new Date(ahora.getTime() + VIGENCIA_DE_PROPUESTA_MS);

export type MotivoDeRechazo = "estado" | "vencida" | "cuenta" | "rol" | "canal";

// ¿Esta persona puede confirmar esta propuesta ahora? (El UPDATE atómico del repositorio vuelve a aplicar lo mismo en la base.)
export function puedeConfirmarse(p: Pick<PropuestaDeAccion, "estado" | "venceEn" | "usuarioId" | "rol" | "canal">, quien: QuienActua, ahora: Date): { ok: true } | { ok: false; motivo: MotivoDeRechazo } {
  if (p.usuarioId !== quien.usuarioId) return { ok: false, motivo: "cuenta" };
  if (p.rol !== quien.rol) return { ok: false, motivo: "rol" };
  if (p.canal !== quien.canal) return { ok: false, motivo: "canal" };
  if (p.estado !== "pendiente") return { ok: false, motivo: "estado" };
  if (p.venceEn.getTime() <= ahora.getTime()) return { ok: false, motivo: "vencida" };
  return { ok: true };
}

// Una pendiente cuya hora ya pasó figura como vencida aunque la tarea del minuto todavía no la haya cerrado.
export function estadoVisible(p: Pick<PropuestaDeAccion, "estado" | "venceEn">, ahora: Date): EstadoDePropuesta {
  return p.estado === "pendiente" && p.venceEn.getTime() <= ahora.getTime() ? "vencida" : p.estado;
}

export const topeDiarioAlcanzado = (confirmadasHoy: number): boolean => confirmadasHoy >= TOPE_DIARIO_EN_TELEGRAM;
export const topePorHoraAlcanzado = (confirmadasEnLaHora: number, maximo: number): boolean => confirmadasEnLaHora >= maximo;

// El instante en que empezó el día de hoy en Argentina (UTC-3 todo el año).
export function inicioDelDiaEnArgentina(ahora: Date): Date {
  const { anio, mes, dia } = fechaHoraEnArgentina(ahora);
  return new Date(Date.UTC(anio, mes - 1, dia, 3, 0, 0));
}

export const haceUnaHora = (ahora: Date): Date => new Date(ahora.getTime() - 3_600_000);

// Una propuesta ejecutándose hace más de un minuto está colgada.
export const limiteDeColgada = (ahora: Date): Date => new Date(ahora.getTime() - TIEMPO_PARA_DAR_POR_COLGADA_MS);

// Quién propone: lo que los tipos necesitan saber (los roles del tipo son una lista cerrada).
export const puedeProponer = (roles: Rol[], canales: CanalDeAccion[], rol: Rol, canal: CanalDeAccion): boolean => roles.includes(rol) && canales.includes(canal);

// El resumen del mensaje al instituto: lo arma el servidor, el modelo solo aporta el texto.
export const resumenDeMensajeAlInstituto = (texto: string): string => `Mandar este mensaje al instituto (Mensajes):\n\n«${texto}»`;

// Lo que ve la persona cuando el asistente deja una propuesta: lo pone el servidor (no la redacción del modelo, que a veces tutea o dice que
// ya está hecho). Se hace recién cuando toca Confirmar.
const TEXTO_DE_PROPUESTA: Record<string, string> = {
  mensaje_al_instituto: "Te dejé el mensaje para que lo confirmes.",
  asistencia: "Te dejé la asistencia para que la confirmes.",
  justificar: "Te dejé la justificación para que la confirmes.",
  evaluacion: "Te dejé la evaluación para que la confirmes.",
  notas: "Te dejé las notas para que las confirmes.",
  publicar_evaluacion: "Te dejé la publicación para que la confirmes.",
  observacion: "Te dejé la observación para que la confirmes.",
  sin_clases: "Te dejé la marca de «sin clases» para que la confirmes.",
  cobro: "Te dejé el cobro para que lo confirmes.",
  mensaje_familia: "Te dejé el mensaje para que lo confirmes.",
  observacion_instituto: "Te dejé la observación para que la confirmes.",
  inscripcion: "Te dejé la inscripción para que la confirmes.",
};
export const textoDespuesDeProponer = (tipo: string): string => TEXTO_DE_PROPUESTA[tipo] ?? "Te dejé la propuesta para que la confirmes.";
