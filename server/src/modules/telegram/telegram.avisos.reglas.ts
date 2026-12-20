import { dentroDeLaFranja, proximoMomentoPermitido } from "../whatsapp/whatsapp.reglas";
import { TEXTO_MEDIOS_DE_PAGO } from "../../core/mediosDePago";
import type { FranjaHoraria } from "../whatsapp/whatsapp.entity";
import type { AccionDeBotonDeAviso, TipoDeAviso } from "./telegram.avisos.entity";
import type { Boton } from "./telegram.api";
import type { AusenciaParaBoton, CuotaParaBoton, NotaParaBoton } from "./telegram.destinos";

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
export function claveDeObservacion(observacionId: string): string {
  return `observacion:${observacionId}`;
}
export function observacionDeLaClave(clave: string): string | null {
  return clave.startsWith("observacion:") ? clave.slice("observacion:".length) : null;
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
  // Solo en «observaciones»: el área de quien la escribió ("Secretaría", "Docente"…) y la fecha ("09/11").
  autor?: string;
  fecha?: string;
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
  if (tipo === "observaciones") {
    const porAlumno = new Map<string, AvisoDelMensaje[]>();
    for (const a of avisos) porAlumno.set(a.alumno, [...(porAlumno.get(a.alumno) ?? []), a]);
    const partes = [...porAlumno.entries()].map(([alumno, lista]) => {
      // "Docente" es la etiqueta del área; dicho a una persona: "su profesor/a" (o "tu profesor/a" si estudia ella misma).
      const quien = lista[0].autor === AREA_DEL_AUTOR.profesor ? (lista[0].propio ? "tu profesor/a" : "su profesor/a") : lista[0].autor;
      const de = lista.length === 1 && quien ? ` de ${quien}` : "";
      const obs = lista.length === 1 ? `una observación nueva${de}` : `${lista.length} observaciones nuevas`;
      return lista[0].propio ? `tenés ${obs}` : `${alumno} tiene ${obs}`;
    });
    return `${saludo}\n\nTe avisamos que ${enumerar(partes)}. Podés leer${avisos.length === 1 ? "la" : "las"} con el botón de abajo.`;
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
  observaciones: "/mis-hijos",
};

// ── Botones fijos bajo el aviso (lectura) ───────────────────────────────────────────────────────────────────────────────
export const datosDeBotonDeAviso = (accion: AccionDeBotonDeAviso, envioId: string) => `b:${{ notas: "n", deuda: "d", faltas: "f", observacion: "o", silenciar: "s", pague: "y", motivo: "m" }[accion]}:${envioId}`;
const ACCION_DE_LETRA: Record<string, AccionDeBotonDeAviso> = { n: "notas", d: "deuda", f: "faltas", o: "observacion", s: "silenciar", y: "pague", m: "motivo" };
// callback_data: 1 a 64 bytes. Un id de envío es un UUID (36).
export function leerBotonDeAviso(datos: string): { accion: AccionDeBotonDeAviso; envioId: string } | null {
  const m = /^b:([ndfosym]):([A-Za-z0-9-]{1,40})$/.exec(datos);
  return m ? { accion: ACCION_DE_LETRA[m[1]], envioId: m[2] } : null;
}

const ETIQUETA_DEL_BOTON: Record<TipoDeAviso, string> = { notas: "Ver notas", deuda: "Ver detalle", faltas: "Ver faltas", observaciones: "Ver observación" };
const ACCION_DEL_TIPO: Record<TipoDeAviso, AccionDeBotonDeAviso> = { notas: "notas", deuda: "deuda", faltas: "faltas", observaciones: "observacion" };

// Un botón de lectura por aviso (con el nombre del alumno si el mensaje junta a más de uno o a más de un aviso), en deuda «Ya pagué» y
// en faltas «Avisar el motivo» (uno por aviso, después de los de lectura), «Silenciar este tipo» y, si hay dirección pública, «Ver en la app».
export function botonesDelAviso(tipo: TipoDeAviso, avisos: { envioId: string; alumno: string; propio: boolean; fecha?: string }[], urlApp?: string): Boton[][] {
  const varios = avisos.length > 1;
  const filas = avisos.map((a) => {
    const fecha = tipo === "observaciones" && a.fecha ? ` del ${a.fecha}` : "";
    const de = varios && !a.propio ? ` de ${a.alumno}` : "";
    return [{ texto: `${ETIQUETA_DEL_BOTON[tipo]}${fecha}${de}`.slice(0, 60), datos: datosDeBotonDeAviso(ACCION_DEL_TIPO[tipo], a.envioId) }];
  });
  const accionDelTipo = tipo === "deuda" ? ("pague" as const) : tipo === "faltas" ? ("motivo" as const) : null;
  if (accionDelTipo) {
    const etiqueta = accionDelTipo === "pague" ? "Ya pagué" : "Avisar el motivo";
    for (const a of avisos) filas.push([{ texto: `${etiqueta}${varios && !a.propio ? ` de ${a.alumno}` : ""}`.slice(0, 60), datos: datosDeBotonDeAviso(accionDelTipo, a.envioId) }]);
  }
  filas.push([{ texto: "Silenciar este tipo", datos: datosDeBotonDeAviso("silenciar", avisos[0].envioId) }]);
  return urlApp ? [...filas, [{ texto: "Ver en la app", url: urlApp }]] : filas;
}

// ── Lo que responde cada botón ──────────────────────────────────────────────────────────────────────────────────────────
const dd_mm = (f: Date) => `${String(f.getUTCDate()).padStart(2, "0")}/${String(f.getUTCMonth() + 1).padStart(2, "0")}`;
export const montoEnPesos = (n: number) => `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

export function textoDeNotas(alumno: string, n: NotaParaBoton): string {
  return `Notas de ${alumno}\n\n${n.evaluacion} (${dd_mm(n.fecha)}): ${n.nota}${n.promedio ? `\nPromedio en el curso: ${n.promedio}` : ""}`;
}

export function textoDeDeuda(alumno: string, cuotas: CuotaParaBoton[]): string {
  const meses = nombresDeMeses(cuotas);
  const lineas = cuotas.map((c, i) => `• ${meses[i]}: ${montoEnPesos(c.monto)} (venció el ${dd_mm(c.vencimiento)})`);
  const total = montoEnPesos(cuotas.reduce((t, c) => t + c.monto, 0));
  return `Cuotas vencidas de ${alumno}\n\n${lineas.join("\n")}\n\nTotal: ${total}\n\n${TEXTO_MEDIOS_DE_PAGO}`;
}

export function textoDeFaltas(alumno: string, faltas: AusenciaParaBoton[]): string {
  const lineas = faltas.map((f) => `• ${dd_mm(f.fecha)} — ${f.justificada ? `justificada${f.motivo ? `: ${f.motivo.slice(0, 120)}` : ""}` : "sin justificar"}`);
  return `Últimas faltas de ${alumno}\n\n${lineas.join("\n")}`;
}

export const ETIQUETA_DE_CATEGORIA: Record<string, string> = { academico: "académica", comportamiento: "de comportamiento", felicitacion: "felicitación", administrativo: "administrativa" };
export const AREA_DEL_AUTOR: Record<string, string> = { admin: "Administración", secretario: "Secretaría", profesor: "Docente" };

export function textoDeObservacion(o: { fecha: Date; categoria: string; autor: string; autorRol: string; texto: string }): string {
  const area = AREA_DEL_AUTOR[o.autorRol] ?? "Instituto";
  return `Observación del ${dd_mm(o.fecha)} · ${ETIQUETA_DE_CATEGORIA[o.categoria] ?? "otra"}\n${o.autor ? `${o.autor} · ` : ""}${area}\n\n${o.texto}`;
}

export const textoDeSilenciado = (etiqueta: string) => `Listo: no te mando más avisos de «${etiqueta}». Podés volver a activarlos en Mi cuenta → Telegram, en la app.`;
export const dd_mm_de = dd_mm;

// ── Los dos mensajes al instituto que arman los botones (la persona los ve enteros antes de confirmar) ───────────────────
// «Ya pagué»: texto fijo del servidor. Los meses son los de las cuotas vencidas de hoy; si ya no hay vencidas, sin meses.
export function textoDeYaPague(d: { alumno: string; propio: boolean; meses: string[] }): string {
  const meses = d.meses.length > 0 ? ` de ${enumerar(d.meses)}` : "";
  const cuotas = d.propio ? `mis cuotas${meses}` : d.meses.length > 0 ? `las cuotas${meses} de ${d.alumno}` : `las cuotas de ${d.alumno}`;
  return `Aviso que ya pagué ${cuotas}. Si no las ven acreditadas, avísenme.`;
}

// «Avisar el motivo»: lo que escribió (o dijo) la persona va tal cual, detrás de un encabezado fijo. No justifica la falta: eso lo decide el profesor.
export const textoDeMotivo = (d: { alumno: string; propio: boolean }, motivo: string): string => `${d.propio ? "Motivo de mis faltas" : `Motivo de las faltas de ${d.alumno}`}: ${motivo}`;
export const preguntaDelMotivo = (d: { alumno: string; propio: boolean }): string => `Escribime (o mandame un audio con) el motivo de ${d.propio ? "tus faltas" : `las faltas de ${d.alumno}`}.`;
