import { fechaHoraEnArgentina } from "../../core/fechas";
import type { ConfigDeAviso, EstadoEnvio, FranjaHoraria, PlantillaId, ReglaDeFamilia } from "./whatsapp.entity";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

// Un celular ya normalizado (`+549` y 10 dígitos) en el formato de WhatsApp (sin el +). Cualquier otra cosa no se manda.
export function telefonoParaWhatsapp(telefono: string | null): string | null {
  if (!telefono || !/^\+549\d{10}$/.test(telefono)) return null;
  return telefono.slice(1);
}

// ¿Es hora de mandar? Hora de Argentina, desde ≤ hora < hasta.
export function dentroDeLaFranja(ahora: Date, franja: FranjaHoraria): boolean {
  const { hora } = fechaHoraEnArgentina(ahora);
  return hora >= franja.horaDesde && hora < franja.horaHasta;
}

// El primer instante en que se puede mandar a partir de `desde`: el mismo, si ya está en la franja; si no, la próxima apertura.
// Argentina no tiene horario de verano: un día dura siempre 24 h y alcanza con sumar sobre el reloj civil.
export function proximoMomentoPermitido(desde: Date, franja: FranjaHoraria): Date {
  if (dentroDeLaFranja(desde, franja)) return desde;
  const { hora, minuto, segundo } = fechaHoraEnArgentina(desde);
  const transcurrido = ((hora * 60 + minuto) * 60 + segundo) * 1000 + desde.getMilliseconds();
  const inicioDelDia = desde.getTime() - transcurrido;
  const apertura = franja.horaDesde * HORA;
  return new Date(inicioDelDia + (hora < franja.horaDesde ? apertura : DIA + apertura));
}

// Nada retroactivo: solo las alertas posteriores a la activación. Sin fecha (el sistema nunca estuvo conectado) todo se registra.
export function alertaElegible(abiertaEn: Date, activadoDesde: Date | null): boolean {
  return activadoDesde === null || abiertaEn.getTime() > activadoDesde.getTime();
}

export type DecisionDeAviso = { crear: true } | { crear: false; motivo: "apagado" | "no-activado" | "repetido" };

// ¿Se crea el aviso inicial de una alerta recién abierta? `ultimoEnvioDelCaso` es el momento del último envío (inicial o
// recordatorio) de la misma regla, alumno y curso: cubre las alertas que se reabren al apagar y prender la regla.
export function decidirAvisoInicial(a: { config: ConfigDeAviso; abiertaEn: Date; activadoDesde: Date | null; ultimoEnvioDelCaso: Date | null; ahora: Date }): DecisionDeAviso {
  if (!a.config.avisarPorWhatsapp) return { crear: false, motivo: "apagado" };
  if (!alertaElegible(a.abiertaEn, a.activadoDesde)) return { crear: false, motivo: "no-activado" };
  if (a.ultimoEnvioDelCaso && a.ahora.getTime() - a.ultimoEnvioDelCaso.getTime() < a.config.diasEntreAvisos * DIA) return { crear: false, motivo: "repetido" };
  return { crear: true };
}

// ¿Toca el siguiente recordatorio de una alerta que sigue abierta? Se cuenta desde el último envío del caso (haya salido o no).
export function recordatorioCorresponde(a: {
  config: ConfigDeAviso;
  abiertaEn: Date;
  activadoDesde: Date | null;
  ultimo: { estado: EstadoEnvio; creadoEn: Date; enviadoEn: Date | null } | null;
  inicialEnviado: boolean;
  recordatoriosHechos: number;
  hayPendiente: boolean;
  ahora: Date;
}): boolean {
  const { config } = a;
  if (!config.avisarPorWhatsapp || config.recordarCadaDias === null) return false;
  if (!a.inicialEnviado || a.hayPendiente || a.recordatoriosHechos >= config.maximoDeRecordatorios) return false;
  if (!alertaElegible(a.abiertaEn, a.activadoDesde)) return false;
  if (!a.ultimo) return false;
  // El plazo corre desde que el último envío salió o, si nunca salió (falló, se omitió), desde que se creó: así un recordatorio que
  // falla no se vuelve a crear cada minuto, espera el mismo plazo que uno que salió.
  const desde = a.ultimo.enviadoEn ?? a.ultimo.creadoEn;
  return a.ahora.getTime() - desde.getTime() >= config.recordarCadaDias * DIA;
}

const ESPERAS_MIN = [1, 5, 15, 60, 180];
const MAX_INTENTOS = 6;
const MAX_HORAS = 24;

// Espera antes del próximo intento, según cuántos se hicieron (1 = el primero falló).
export function esperaDeReintentoMs(intentos: number): number {
  return ESPERAS_MIN[Math.min(Math.max(intentos, 1), ESPERAS_MIN.length) - 1] * MINUTO;
}

export function reintentosAgotados(intentos: number, primerIntento: Date, ahora: Date): boolean {
  return intentos >= MAX_INTENTOS || ahora.getTime() - primerIntento.getTime() >= MAX_HORAS * HORA;
}

export function plantillaPara(regla: ReglaDeFamilia, numero: number): PlantillaId {
  const base = regla === "deuda_cuotas" ? "babylon_cuotas_vencidas" : "babylon_faltas_seguidas";
  return numero === 0 ? base : (`${base}_recordatorio` as PlantillaId);
}

// Los datos de un aviso, tal como se guardan en el envío (uno por alumno): responsable, alumno, cantidad y, en las faltas, el curso.
// No son los parámetros del mensaje: el mensaje junta los avisos de los hermanos (`parametrosDelMensaje`).
const CURSO_SIN_NOMBRE = "su curso";
export function parametrosDePlantilla(a: { regla: ReglaDeFamilia; responsable: string; alumno: string; nivel: number; curso: string | null }): string[] {
  const base = [a.responsable, a.alumno, String(a.nivel)];
  return a.regla === "deuda_cuotas" ? base : [...base, a.curso ?? CURSO_SIN_NOMBRE];
}

// El mes calendario de Argentina en el que cae `ahora`, como intervalo [desde, hasta). Argentina está en UTC−3 todo el año (sin
// horario de verano): la medianoche del día 1 es a las 03:00 UTC.
export function mesEnArgentina(ahora: Date): { desde: Date; hasta: Date } {
  const { anio, mes } = fechaHoraEnArgentina(ahora);
  return { desde: new Date(Date.UTC(anio, mes - 1, 1, 3)), hasta: new Date(Date.UTC(anio, mes, 1, 3)) };
}

// ── Un mensaje por familia ──────────────────────────────────────────────
// Los avisos de hermanos que salen a la vez (mismo responsable, misma regla y del mismo tipo: aviso inicial o recordatorio) van
// en un solo mensaje, porque cada mensaje se cobra. Dos de distinta regla (deuda y faltas) no se juntan: son plantillas distintas.
export function claveDeGrupo(e: { padreId: string | null; regla: ReglaDeFamilia; numero: number }): string | null {
  return e.padreId === null ? null : `${e.padreId}|${e.regla}|${e.numero === 0 ? "inicial" : "recordatorio"}`;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// "A", "A y B", "A, B y C".
export function enumerar(partes: string[]): string {
  return partes.length <= 1 ? (partes[0] ?? "") : `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

// Lo que se dice de cada alumno dentro de {{2}}, con el plural puesto por el sistema (la misma plantilla sirve para 1 o varios):
//  - deuda:  "de Tomás Pérez (2 cuotas)"; un adulto que es su propio responsable, "a tu nombre (2 cuotas)".
//  - faltas: "de Tomás Pérez en Kids 1 (3 clases seguidas)"; el adulto, "en tu cursada de Adults B1 (3 clases seguidas)".
// Así un mensaje a un adulto que además tiene hijos se lee bien: "a tu nombre (2 cuotas) y de Tomás Pérez (1 cuota)".
function detalleDeAlumno(regla: ReglaDeFamilia, aviso: AvisoDelMensaje): string {
  const [, alumno, nivel, cursoGuardado] = aviso.parametros;
  const n = Number(nivel);
  const cantidad = Number.isInteger(n) && n > 0 ? n : 0;
  if (regla === "deuda_cuotas") {
    const cuotas = cantidad > 0 ? ` (${plural(cantidad, "cuota", "cuotas")})` : "";
    return aviso.propio ? `a tu nombre${cuotas}` : `de ${alumno}${cuotas}`;
  }
  // "su curso" es lo que se guardó cuando la alerta no tenía curso: en el mensaje no se nombra.
  const curso = cursoGuardado && cursoGuardado !== CURSO_SIN_NOMBRE ? cursoGuardado : null;
  const clases = cantidad > 0 ? ` (${plural(cantidad, "clase seguida", "clases seguidas")})` : "";
  return aviso.propio ? `en tu cursada${curso ? ` de ${curso}` : ""}${clases}` : `de ${alumno}${curso ? ` en ${curso}` : ""}${clases}`;
}

export interface AvisoDelMensaje {
  // Lo guardado en el envío: responsable, alumno, cantidad[, curso].
  parametros: string[];
  // El alumno es su propio responsable (se resuelve al mandar).
  propio?: boolean;
}

// Los parámetros del mensaje ({{1}} el responsable, {{2}} el detalle de cada alumno), a partir de los avisos que salen juntos. Lo
// del propio adulto va primero; después los alumnos por nombre (el mismo alumno en dos cursos aparece dos veces).
export function parametrosDelMensaje(regla: ReglaDeFamilia, avisos: AvisoDelMensaje[]): [string, string] {
  const ordenados = [...avisos].sort(
    (a, b) => Number(b.propio ?? false) - Number(a.propio ?? false) || (a.parametros[1] ?? "").localeCompare(b.parametros[1] ?? "", "es") || (a.parametros[3] ?? "").localeCompare(b.parametros[3] ?? "", "es"),
  );
  return [ordenados[0]?.parametros[0] ?? "", enumerar(ordenados.map((a) => detalleDeAlumno(regla, a)))];
}

// Ventana de atención de WhatsApp: 24 h desde el último mensaje que escribió la familia. Abierta, se puede mandar texto libre;
// cerrada, solo una plantilla aprobada. Los ecos (lo que escribe el instituto desde el celular) no la abren.
export const VENTANA_DE_ATENCION_MS = DIA;
export function ventanaAbierta(ultimoEntrante: Date | null, ahora: Date): boolean {
  return ultimoEntrante !== null && ahora.getTime() - ultimoEntrante.getTime() < VENTANA_DE_ATENCION_MS;
}
export function formatoPosible(ultimoEntrante: Date | null, ahora: Date): "texto" | "plantilla" {
  return ventanaAbierta(ultimoEntrante, ahora) ? "texto" : "plantilla";
}

// Sin saldo en YCloud: cada cuánto se vuelve a probar con un solo envío. Mientras no se pruebe, la cola espera entera.
export const ESPERA_SIN_SALDO_MS = 15 * MINUTO;
export function puedeProbarConSaldo(sinSaldoDesde: Date | null, ultimaPrueba: Date | null, ahora: Date): boolean {
  if (sinSaldoDesde === null) return true;
  const desde = ultimaPrueba ?? sinSaldoDesde;
  return ahora.getTime() - desde.getTime() >= ESPERA_SIN_SALDO_MS;
}
