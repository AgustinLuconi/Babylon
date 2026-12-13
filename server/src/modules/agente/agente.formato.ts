// Cómo se escriben los datos que le llegan al modelo: ya formateados, así no hace cuentas ni cambia la forma de las fechas.

export const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const DIAS: Record<string, string> = { lunes: "lunes", martes: "martes", miercoles: "miércoles", jueves: "jueves", viernes: "viernes", sabado: "sábado" };

export const formatearMonto = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
// Las fechas de calendario se guardan a medianoche UTC: se leen en UTC para no correrse un día.
export const formatearFecha = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

export const normalizar = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

// "Sofía P." para distinguir a dos alumnos sin dar el apellido completo.
export const nombreCorto = (nombre: string, apellido: string) => `${nombre.trim().split(/\s+/)[0] ?? ""} ${apellido.trim().charAt(0)}.`;
