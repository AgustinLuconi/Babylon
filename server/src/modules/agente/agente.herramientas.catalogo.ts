import { AuthorizationError } from "../../core/errors";
import { asignarClaves, type AlumnoConClave, type ContextoDelAgente } from "./agente.contexto";
import type { AlumnoParaAgente, Herramienta, LecturasDelAgente } from "./agente.herramientas";

// Las herramientas de la Fase 2. Todas de lectura y todas devuelven lo mínimo: nunca DNI, teléfono, email, dirección,
// observaciones médicas ni datos de otras familias. Montos y fechas ya formateados, así el modelo no hace cuentas.

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DIAS: Record<string, string> = { lunes: "lunes", martes: "martes", miercoles: "miércoles", jueves: "jueves", viernes: "viernes", sabado: "sábado" };

export const formatearMonto = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
// Las fechas de calendario se guardan a medianoche UTC: se leen en UTC para no correrse un día.
export const formatearFecha = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

// Un responsable solo llega a sus alumnos por las claves del contexto; igual se comprueba contra la ficha (defensa en
// profundidad: si un día el contexto se armara mal, la herramienta no devuelve datos ajenos).
async function alumnoPermitido(ctx: ContextoDelAgente, clave: AlumnoConClave, lecturas: LecturasDelAgente): Promise<AlumnoParaAgente> {
  const alumno = await lecturas.alumno(clave.id);
  if (!alumno) throw new Error("alumno inexistente");
  if (ctx.rol === "padre" && alumno.padreId !== ctx.padreId) throw new AuthorizationError("Un padre solo puede ver los datos de sus propios hijos");
  return alumno;
}

const misAlumnos: Herramienta = {
  nombre: "mis_alumnos",
  descripcion: "Alumnos a cargo del usuario, con su curso.",
  roles: ["padre"],
  canales: ["web", "whatsapp"],
  conAlumno: false,
  async ejecutar(ctx, _args, lecturas) {
    const propios = await lecturas.alumnosDelResponsable(ctx.padreId ?? "");
    const datos = await Promise.all(
      ctx.alumnos.map(async (a) => {
        const alumno = propios.find((p) => p.id === a.id);
        const curso = alumno?.cursoId ? await lecturas.curso(alumno.cursoId) : null;
        return { alumno: a.clave, nombre: a.nombreDePila, curso: curso?.nombre ?? null, ...(alumno && alumno.estado !== "activo" ? { estado: alumno.estado } : {}) };
      }),
    );
    return { datos };
  },
};

const cuotasDelAlumno: Herramienta = {
  nombre: "cuotas_del_alumno",
  descripcion: "Últimas 6 cuotas de un alumno: mes, estado, monto, vencimiento y fecha de pago.",
  roles: ["padre", "admin", "secretario"],
  canales: ["web", "whatsapp"],
  conAlumno: true,
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    await alumnoPermitido(ctx, clave, lecturas);
    const cuotas = await lecturas.cuotas(clave.id, { rol: ctx.rol, padreId: ctx.padreId });
    const ultimas = [...cuotas].sort((a, b) => b.anio - a.anio || b.mes - a.mes).slice(0, 6);
    return {
      datos: {
        alumno: clave.clave,
        cuotas: ultimas.map((c) => ({
          mes: `${MESES[c.mes - 1]} ${c.anio}`,
          estado: c.estado,
          monto: formatearMonto(c.montoFinal),
          vence: formatearFecha(c.vencimiento),
          ...(c.fechaPago ? { pagada: formatearFecha(c.fechaPago) } : {}),
        })),
      },
    };
  },
};

const horarioDelAlumno: Herramienta = {
  nombre: "horario_del_alumno",
  descripcion: "Curso actual de un alumno con días, horas y aula.",
  roles: ["padre", "admin", "secretario"],
  canales: ["web", "whatsapp"],
  conAlumno: true,
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    const alumno = await alumnoPermitido(ctx, clave, lecturas);
    const curso = alumno.cursoId ? await lecturas.curso(alumno.cursoId) : null;
    if (!curso) return { datos: { alumno: clave.clave, curso: null } };
    return {
      datos: {
        alumno: clave.clave,
        curso: curso.nombre,
        nivel: curso.nivel,
        aula: curso.aula ?? null,
        clases: curso.horarios.map((h) => `${DIAS[h.diaSemana] ?? h.diaSemana} ${h.horaInicio} a ${h.horaFin}`),
      },
    };
  },
};

const normalizar = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

const buscarAlumno: Herramienta = {
  nombre: "buscar_alumno",
  descripcion: "Busca alumnos por nombre o apellido (hasta 5). Devuelve la clave para usar en las otras herramientas.",
  roles: ["admin", "secretario"],
  canales: ["web"],
  conAlumno: false,
  parametros: { texto: { type: "string", description: "Nombre y/o apellido" } },
  validar(args) {
    const t = args.texto;
    return typeof t === "string" && t.trim().length >= 2 && t.length <= 60 ? null : "Indicá un nombre o apellido (2 a 60 letras).";
  },
  async ejecutar(ctx, args, lecturas) {
    const palabras = normalizar(String(args.texto)).split(/\s+/).filter(Boolean);
    const coinciden = (await lecturas.alumnos()).filter((a) => {
      const completo = normalizar(`${a.nombre} ${a.apellido}`);
      return palabras.every((p) => completo.includes(p));
    });
    // Primero los activos; el resto, por nombre.
    coinciden.sort((a, b) => Number(b.estado === "activo") - Number(a.estado === "activo") || `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`));
    const elegidos = coinciden.slice(0, 5);
    const alumnos = asignarClaves(ctx.alumnos, elegidos);
    const cursos = new Map((await lecturas.cursos()).map((c) => [c.id, c.nombre]));
    return {
      alumnos,
      datos: {
        encontrados: elegidos.map((a) => ({
          alumno: alumnos.find((c) => c.id === a.id)!.clave,
          // Lo mínimo para distinguirlos: nombre de pila, inicial del apellido y curso.
          nombre: `${alumnos.find((c) => c.id === a.id)!.nombreDePila} ${a.apellido.trim().charAt(0)}.`,
          curso: (a.cursoId && cursos.get(a.cursoId)) ?? null,
          ...(a.estado !== "activo" ? { estado: a.estado } : {}),
        })),
        ...(coinciden.length > 5 ? { hayMas: true } : {}),
      },
    };
  },
};

export const HERRAMIENTAS: Herramienta[] = [misAlumnos, buscarAlumno, cuotasDelAlumno, horarioDelAlumno];
