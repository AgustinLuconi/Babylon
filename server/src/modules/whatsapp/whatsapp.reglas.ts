import { fechaHoraEnArgentina } from "../../core/fechas";
import type { ConfigDeAviso, EstadoEnvio, FranjaHoraria, PlantillaId, ReglaDeFamilia } from "./whatsapp.entity";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

// Un celular ya normalizado (`+549` y 10 dígitos) en el formato de Meta (sin el +). Cualquier otra cosa no se manda.
export function telefonoParaMeta(telefono: string | null): string | null {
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

// Los parámetros de la plantilla, en orden ({{1}}, {{2}}…). Las faltas suman el curso.
export function parametrosDePlantilla(a: { regla: ReglaDeFamilia; responsable: string; alumno: string; nivel: number; curso: string | null }): string[] {
  const base = [a.responsable, a.alumno, String(a.nivel)];
  return a.regla === "deuda_cuotas" ? base : [...base, a.curso ?? "su curso"];
}
