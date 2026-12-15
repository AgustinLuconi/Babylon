// Días con clases del ciclo activo, para los recorridos que cargan asistencia: nunca "hoy" a secas, porque hoy puede estar fuera
// del ciclo (diciembre, enero, febrero) o en una pausa, y el servidor lo rechaza. Lee el calendario real de la base (sin fechas
// cargadas: 1/3 al 30/11 del año del ciclo) y cuenta hacia atrás desde hoy (hora de Argentina) o desde el último día del ciclo.
const { execSync } = require("child_process");

const q = (sql) => execSync(`docker exec babylon-postgres psql -U babylon -d babylon -tAc "${sql.replace(/"/g, '\\"')}"`).toString().trim();

function hoyEnArgentina() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

function diaAnterior(fecha) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function calendarioDelCicloActivo() {
  const [anio, inicio, fin] = q(`select anio, coalesce(to_char(inicio, 'YYYY-MM-DD'), ''), coalesce(to_char(fin, 'YYYY-MM-DD'), '') from "Ciclo" where activo`).split("|");
  const pausas = q(`select to_char(p.desde, 'YYYY-MM-DD') || ',' || to_char(p.hasta, 'YYYY-MM-DD') from "PausaDelCiclo" p join "Ciclo" c on c.id = p."cicloId" where c.activo`)
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split(","));
  return { anio: Number(anio), inicio: inicio || `${anio}-03-01`, fin: fin || `${anio}-11-30`, pausas };
}

// Los últimos `cuantos` días con clases hasta hoy, del más nuevo al más viejo (AAAA-MM-DD).
function diasDeClases(cuantos) {
  const { inicio, fin, pausas } = calendarioDelCicloActivo();
  const hoy = hoyEnArgentina();
  let dia = hoy < fin ? hoy : fin;
  const dias = [];
  while (dias.length < cuantos && dia >= inicio) {
    if (!pausas.some(([desde, hasta]) => dia >= desde && dia <= hasta)) dias.push(dia);
    dia = diaAnterior(dia);
  }
  if (dias.length < cuantos) throw new Error(`El ciclo activo no tiene ${cuantos} días con clases hasta hoy`);
  return dias;
}

module.exports = { diasDeClases, calendarioDelCicloActivo, hoyEnArgentina };
