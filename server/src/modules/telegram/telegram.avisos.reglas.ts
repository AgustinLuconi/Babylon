import { dentroDeLaFranja, proximoMomentoPermitido } from "../whatsapp/whatsapp.reglas";
import { TEXTO_MEDIOS_DE_PAGO } from "../../core/mediosDePago";
import type { FranjaHoraria } from "../whatsapp/whatsapp.entity";
import type { TipoDeAviso } from "./telegram.avisos.entity";

// Reglas puras de los avisos (el calendario, los reintentos y la franja son los mismos que usa WhatsApp: no dependen del proveedor).
export { dentroDeLaFranja, proximoMomentoPermitido };
export { esperaDeReintentoMs, reintentosAgotados } from "../whatsapp/whatsapp.reglas";

const DIA = 86_400_000;
// Valores por defecto de lo que el administrador puede cambiar (Configuración → Automatizaciones; se guardan en `Configuracion`).
// Franja: solo de día, lo que se abre fuera de ella espera a la apertura.
export const FRANJA_POR_DEFECTO: FranjaHoraria = { horaDesde: 9, horaHasta: 20 };
// Días entre avisos: no hay otro aviso del mismo tipo para el mismo alumno si ya hubo uno en este plazo (apagar y prender una regla reabre las alertas).
export const DIAS_ENTRE_AVISOS_POR_DEFECTO = 7;
// «Nada retroactivo»: un aviso pendiente que quedó más de este tiempo esperando (el bot caído, por ejemplo) ya no se manda.
export const VIDA_DE_UN_AVISO_MS = 3 * DIA;

export function avisoRepetido(ultimoAviso: Date | null, ahora: Date, diasEntreAvisos: number = DIAS_ENTRE_AVISOS_POR_DEFECTO): boolean {
  return ultimoAviso !== null && ahora.getTime() - ultimoAviso.getTime() < diasEntreAvisos * DIA;
}

export function claveDeAlerta(alertaId: string): string {
  return `alerta:${alertaId}`;
}
export function claveDeNotas(evaluacionId: string, alumnoId: string): string {
  return `notas:${evaluacionId}:${alumnoId}`;
}

export interface AvisoDelMensaje {
  alumno: string;
  propio: boolean;
  curso: string | null;
  // Cuotas vencidas o clases seguidas (no se usa en «notas»).
  nivel: number;
  // Solo en «deuda»: los meses de las cuotas vencidas ("octubre", "noviembre"), ya escritos. Vacío si no se sabe.
  meses?: string[];
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// "a", "a y b", "a, b y c"
export function enumerar(partes: string[]): string {
  if (partes.length <= 1) return partes[0] ?? "";
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

const NOMBRES_DE_MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Mes y año de cada cuota → "octubre". Si las cuotas son de años distintos, se aclara el año ("diciembre de 2025").
export function nombresDeMeses(cuotas: { mes: number; anio: number }[]): string[] {
  const variosAnios = new Set(cuotas.map((c) => c.anio)).size > 1;
  return cuotas.map((c) => `${NOMBRES_DE_MESES[c.mes - 1] ?? ""}${variosAnios ? ` de ${c.anio}` : ""}`.trim()).filter((m) => m !== "");
}

const APERTURA = "Te escribimos desde Babylon Instituto de Inglés.";

// El texto del mensaje: un solo mensaje por familia y tipo (los hermanos van juntos). Solo nombres de pila, cantidades y meses:
// nunca montos, DNI ni teléfonos.
export function textoDelAviso(tipo: TipoDeAviso, responsable: string, avisos: AvisoDelMensaje[]): string {
  const saludo = `Hola, ${responsable} 👋 ${APERTURA}`;
  if (tipo === "deuda") {
    const partes = avisos.map((a) => {
      const cuotas = plural(a.nivel, "cuota vencida", "cuotas vencidas");
      const meses = a.meses && a.meses.length > 0 ? ` (${enumerar(a.meses)})` : "";
      return a.propio ? `Tenés ${cuotas}${meses}` : `${a.alumno} tiene ${cuotas}${meses}`;
    });
    const total = avisos.reduce((suma, a) => suma + a.nivel, 0);
    return `${saludo}\n\n${enumerar(partes)}. ${TEXTO_MEDIOS_DE_PAGO}\n\nSi ya ${total === 1 ? "la pagaste" : "las pagaste"}, no tengas en cuenta este mensaje.`;
  }
  if (tipo === "faltas") {
    const partes = avisos.map((a) => {
      const clases = a.nivel === 1 ? "la última clase" : `las últimas ${a.nivel} clases`;
      const enCurso = a.curso ? ` de ${a.curso}` : "";
      return a.propio ? `faltaste a ${clases}${enCurso}` : `${a.alumno} faltó a ${clases}${enCurso}`;
    });
    return `${saludo}\n\nTe avisamos que ${enumerar(partes)}. Si hubo algún motivo, contanos por Mensajes en la app.`;
  }
  const propios = avisos.filter((a) => a.propio);
  const deHijos = avisos.filter((a) => !a.propio).map((a) => a.alumno);
  const partes = [...(propios.length ? ["tuyas"] : []), ...(deHijos.length ? [`de ${enumerar(deHijos)}`] : [])];
  return `${saludo}\n\nYa están publicadas notas nuevas ${enumerar(partes)} en la app de Babylon.`;
}

// A qué pantalla de la app lleva el botón «Ver en la app» (el responsable ve sus hijos; siempre la ruta del panel de la familia).
export const RUTA_DEL_AVISO: Record<TipoDeAviso, string> = {
  deuda: "/mis-hijos/cuotas",
  faltas: "/mis-hijos/asistencia",
  notas: "/mis-hijos/calificaciones",
};
