import { dentroDeLaFranja, proximoMomentoPermitido } from "../whatsapp/whatsapp.reglas";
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
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

// "a", "a y b", "a, b y c"
export function enumerar(partes: string[]): string {
  if (partes.length <= 1) return partes[0] ?? "";
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

// El texto del mensaje: un solo mensaje por familia y tipo (los hermanos van juntos). Solo nombres de pila y cantidades.
export function textoDelAviso(tipo: TipoDeAviso, responsable: string, avisos: AvisoDelMensaje[]): string {
  const saludo = `Hola ${responsable}.`;
  const cierre = { deuda: "Podés ver el detalle en la app.", faltas: "Podés ver el detalle en la app.", notas: "Podés verlas en la app." }[tipo];
  if (tipo === "deuda") {
    const partes = avisos.map((a) => (a.propio ? `Tenés ${plural(a.nivel, "cuota vencida", "cuotas vencidas")}` : `${a.alumno} tiene ${plural(a.nivel, "cuota vencida", "cuotas vencidas")}`));
    return `${saludo} ${enumerar(partes)}. ${cierre}`;
  }
  if (tipo === "faltas") {
    const partes = avisos.map((a) => {
      const enCurso = a.curso ? ` en ${a.curso}` : "";
      return a.propio ? `Faltaste a ${plural(a.nivel, "clase seguida", "clases seguidas")}${enCurso}` : `${a.alumno} faltó a ${plural(a.nivel, "clase seguida", "clases seguidas")}${enCurso}`;
    });
    return `${saludo} ${enumerar(partes)}. ${cierre}`;
  }
  const propios = avisos.filter((a) => a.propio);
  const deHijos = avisos.filter((a) => !a.propio).map((a) => a.alumno);
  const partes = [...(propios.length ? ["tuyas"] : []), ...(deHijos.length ? [`de ${enumerar(deHijos)}`] : [])];
  return `${saludo} Hay notas nuevas ${enumerar(partes)}. ${cierre}`;
}

// A qué pantalla de la app lleva el botón «Ver en la app» (el responsable ve sus hijos; siempre la ruta del panel de la familia).
export const RUTA_DEL_AVISO: Record<TipoDeAviso, string> = {
  deuda: "/mis-hijos/cuotas",
  faltas: "/mis-hijos/asistencia",
  notas: "/mis-hijos/calificaciones",
};
