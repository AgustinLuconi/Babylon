import { AuthorizationError } from "../../core/errors";
import { inicioDeHoyUtc } from "../../core/fechas";
import { asignarClaves, type AlumnoConClave, type ContextoDelAgente } from "./agente.contexto";
import { DIAS, MESES, cursosParecidos, formatearFecha, formatearMonto, normalizar, parecido } from "./agente.formato";
import { HERRAMIENTAS_DE_NAVEGACION } from "./agente.herramientas.navegacion";
import { HERRAMIENTAS_DE_ACCIONES } from "./agente.herramientas.acciones";
import { HERRAMIENTAS_DE_ACCIONES_DEL_PROFESOR } from "./agente.herramientas.acciones.profesor";
import { abrirCrearCuenta, HERRAMIENTAS_DE_ACCIONES_DEL_INSTITUTO } from "./agente.herramientas.acciones.instituto";
import { HERRAMIENTAS_DEL_EQUIPO } from "./agente.herramientas.equipo";
import type { AlumnoParaAgente, CuotaParaAgente, Herramienta, LecturasDelAgente } from "./agente.herramientas";

// Las herramientas de la Fase 2. Todas de lectura y todas devuelven lo mínimo: nunca DNI, teléfono, email, dirección,
// observaciones médicas ni datos de otras familias. Montos y fechas ya formateados, así el modelo no hace cuentas.

export { formatearFecha, formatearMonto };

// Un responsable solo llega a sus alumnos por las claves del contexto; igual se comprueba contra la ficha (defensa en
// profundidad: si un día el contexto se armara mal, la herramienta no devuelve datos ajenos).
export async function alumnoPermitido(ctx: ContextoDelAgente, clave: AlumnoConClave, lecturas: LecturasDelAgente): Promise<AlumnoParaAgente> {
  const alumno = await lecturas.alumno(clave.id);
  if (!alumno) throw new Error("alumno inexistente");
  if (ctx.rol === "padre" && alumno.padreId !== ctx.padreId) throw new AuthorizationError("Un padre solo puede ver los datos de sus propios hijos");
  // Un profesor solo llega a los alumnos de sus cursos (el service de asistencia o notas no lo comprueba: se hace acá).
  if (ctx.rol === "profesor") {
    const suyos = ctx.profesorId ? (await lecturas.cursosDelProfesor(ctx.profesorId)).map((c) => c.id) : [];
    if (!alumno.cursoId || !suyos.includes(alumno.cursoId)) throw new AuthorizationError("Un profesor solo puede ver a los alumnos de sus cursos");
  }
  return alumno;
}

const misAlumnos: Herramienta = {
  nombre: "mis_alumnos",
  descripcion: "Alumnos a cargo del usuario, con su curso.",
  roles: ["padre"],
  canales: ["web", "whatsapp", "telegram"],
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

// La frase de las cuotas, armada por el servidor con los meses en palabras: así el modelo la repite y no cambia el mes ni la fecha («pagó noviembre el
// 20/12» cuando en realidad pagó octubre). Solo las últimas 6 cuotas, como la lista; las vencidas y por vencer, todas.
export function resumenDeCuotas(cuotas: CuotaParaAgente[]): string {
  if (cuotas.length === 0) return "No tiene cuotas.";
  const mes = (c: CuotaParaAgente) => `${MESES[c.mes - 1]} ${c.anio}`;
  const orden = (a: CuotaParaAgente, b: CuotaParaAgente) => a.anio - b.anio || a.mes - b.mes;
  const enLista = (xs: string[]) => (xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} y ${xs.at(-1)}`);
  const vencidas = cuotas.filter((c) => c.estado === "vencida").sort(orden);
  const porVencer = cuotas.filter((c) => c.estado === "pendiente").sort(orden);
  const pagadas = [...cuotas].filter((c) => c.estado === "pagada").sort((a, b) => orden(b, a)).slice(0, 6).reverse();
  const partes = [
    vencidas.length > 0 ? `Debe ${enLista(vencidas.map((c) => `${mes(c)} (${formatearMonto(c.montoFinal)}, vencida el ${formatearFecha(c.vencimiento)})`))}.` : "No debe ninguna cuota vencida.",
    pagadas.length > 0 ? `Pagó ${enLista(pagadas.map((c) => `${mes(c)}${c.fechaPago ? ` el ${formatearFecha(c.fechaPago)}` : ""}`))}.` : "Todavía no pagó ninguna cuota.",
    porVencer.length > 0 ? `Por vencer: ${enLista(porVencer.map((c) => `${mes(c)} (${formatearMonto(c.montoFinal)}, vence el ${formatearFecha(c.vencimiento)})`))}.` : "Por vencer: ninguna.",
  ];
  return partes.join(" ");
}

const cuotasDelAlumno: Herramienta = {
  nombre: "cuotas_del_alumno",
  soloParaResponsables: true,
  descripcion: "Cuotas de un alumno: cantidades por estado, total vencido (lo que se debe), total pendiente (todavía no venció) y las últimas 6 (mes, estado, monto, vencimiento, pago).",
  roles: ["padre", "admin", "secretario"],
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: true,
  admiteTodos: true,
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    await alumnoPermitido(ctx, clave, lecturas);
    const cuotas = await lecturas.cuotas(clave.id, { rol: ctx.rol, padreId: ctx.padreId });
    const ultimas = [...cuotas].sort((a, b) => b.anio - a.anio || b.mes - a.mes).slice(0, 6);
    // Los conteos y el total los calcula el sistema sobre todas las cuotas (no solo las 6 que se muestran): el modelo no cuenta.
    const adeudadas = cuotas.filter((c) => c.estado === "vencida");
    const porVencer = cuotas.filter((c) => c.estado === "pendiente");
    return {
      datos: {
        alumno: clave.clave,
        nombre: clave.nombreDePila,
        cantidadVencidas: adeudadas.length,
        cantidadPendientes: cuotas.filter((c) => c.estado === "pendiente").length,
        cantidadPagadas: cuotas.filter((c) => c.estado === "pagada").length,
        totalVencido: formatearMonto(adeudadas.reduce((t, c) => t + c.montoFinal, 0)),
        totalPendiente: formatearMonto(porVencer.reduce((t, c) => t + c.montoFinal, 0)),
        // La frase ya armada: se repite tal cual (los meses, montos y fechas no se cambian).
        resumen: resumenDeCuotas(cuotas),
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
  soloParaResponsables: true,
  descripcion: "Curso actual de un alumno con días, horas y aula.",
  roles: ["padre", "admin", "secretario"],
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: true,
  admiteTodos: true,
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    const alumno = await alumnoPermitido(ctx, clave, lecturas);
    const curso = alumno.cursoId ? await lecturas.curso(alumno.cursoId) : null;
    if (!curso) return { datos: { alumno: clave.clave,
        nombre: clave.nombreDePila, curso: null } };
    return {
      datos: {
        alumno: clave.clave,
        nombre: clave.nombreDePila,
        curso: curso.nombre,
        nivel: curso.nivel,
        aula: curso.aula ?? null,
        cantidadClasesPorSemana: curso.horarios.length,
        clases: curso.horarios.map((h) => `${DIAS[h.diaSemana] ?? h.diaSemana} ${h.horaInicio} a ${h.horaFin}`),
      },
    };
  },
};

// Los alumnos que esta cuenta puede buscar: todos (administración, secretaría) o los de sus cursos (profesor).
async function alumnosQueVe(ctx: ContextoDelAgente, lecturas: LecturasDelAgente) {
  const todos = await lecturas.alumnos();
  if (ctx.rol !== "profesor") return todos;
  const suyos = new Set(ctx.profesorId ? (await lecturas.cursosDelProfesor(ctx.profesorId)).map((c) => c.id) : []);
  return todos.filter((a) => a.cursoId && suyos.has(a.cursoId));
}

// Los hasta 3 alumnos más parecidos: cada palabra buscada tiene que parecerse a alguna palabra del nombre o del apellido. Primero los
// activos y los de menor distancia total.
function cercanosA<T extends { nombre: string; apellido: string; estado: string }>(palabras: string[], alumnos: T[]): T[] {
  const puntuados: { a: T; d: number }[] = [];
  for (const a of alumnos) {
    const suyas = normalizar(`${a.nombre} ${a.apellido}`).split(/\s+/).filter(Boolean);
    let total = 0;
    let todas = true;
    for (const p of palabras) {
      const ds = suyas.map((s) => parecido(p, s)).filter((d): d is number => d !== null);
      if (ds.length === 0) { todas = false; break; }
      total += Math.min(...ds);
    }
    if (todas) puntuados.push({ a, d: total });
  }
  puntuados.sort((x, y) => Number(y.a.estado === "activo") - Number(x.a.estado === "activo") || x.d - y.d);
  return puntuados.slice(0, 3).map((x) => x.a);
}

const buscarAlumno: Herramienta = {
  nombre: "buscar_alumno",
  descripcion: "Busca alumnos por nombre o apellido (hasta 5). Devuelve la clave para usar en las otras herramientas. Un profesor busca solo entre los alumnos de sus cursos.",
  roles: ["admin", "secretario", "profesor"],
  canales: ["web", "telegram"],
  conAlumno: false,
  parametros: { texto: { type: "string", description: "Nombre y/o apellido" } },
  validar(args) {
    const t = args.texto;
    return typeof t === "string" && t.trim().length >= 2 && t.length <= 60 ? null : "Indicá un nombre o apellido (2 a 60 letras).";
  },
  async ejecutar(ctx, args, lecturas) {
    const palabras = normalizar(String(args.texto)).split(/\s+/).filter(Boolean);
    const todos = (await lecturas.alumnos()).filter((a) => {
      const completo = normalizar(`${a.nombre} ${a.apellido}`);
      return palabras.every((p) => completo.includes(p));
    });
    // Un profesor solo llega a los alumnos de sus cursos: los demás no se le muestran, ni siquiera sus nombres.
    let coinciden = todos;
    if (ctx.rol === "profesor") {
      const suyos = new Set(ctx.profesorId ? (await lecturas.cursosDelProfesor(ctx.profesorId)).map((c) => c.id) : []);
      coinciden = todos.filter((a) => a.cursoId && suyos.has(a.cursoId));
      if (coinciden.length === 0 && todos.length > 0) return { datos: { encontrados: [], decir: "Ese alumno no es de tus cursos." } };
    }
    if (coinciden.length === 0) {
      // Sin coincidencia exacta: un nombre mal oído o mal escrito («tomar» por «Tomás») se busca entre los alumnos que esta cuenta puede ver
      // (nunca fuera de ellos), y el asistente lo confirma antes de usarlo.
      if (todos.length === 0) {
        const permitidos = await alumnosQueVe(ctx, lecturas);
        const cercanos = cercanosA(palabras, permitidos);
        if (cercanos.length > 0) {
          const alumnos = asignarClaves(ctx.alumnos, cercanos);
          const nombres = cercanos.map((a) => `${alumnos.find((c) => c.id === a.id)!.nombreDePila} ${a.apellido.trim().charAt(0)}.`);
          return {
            alumnos,
            datos: {
              aproximado: true,
              encontrados: cercanos.map((a, i) => ({ alumno: alumnos.find((c) => c.id === a.id)!.clave, nombre: nombres[i] })),
              decir: `¿Te referís a ${nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(", ")} o ${nombres.at(-1)}`}?`,
            },
          };
        }
      }
      // Tampoco es un alumno: si el texto se parece a un curso o nivel que esta cuenta ve, se pregunta por el curso en vez de decir que no
      // hay un alumno (la persona puede haber preguntado por un examen o una clase, no por alguien).
      if (todos.length === 0) {
        const cursos = ctx.rol === "profesor" ? (ctx.profesorId ? await lecturas.cursosDelProfesor(ctx.profesorId) : []) : await lecturas.cursosDelCicloActivo();
        const parecidos = cursosParecidos(palabras, cursos);
        if (parecidos.length > 0) {
          const nombres = parecidos.map((c) => c.nombre);
          const lista = nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(", ")} o ${nombres.at(-1)}`;
          return { datos: { encontrados: [], cursos: nombres, decir: `¿Te referís al curso ${lista}? ¿Qué querés saber?` } };
        }
      }
      return { datos: { encontrados: [], decir: "No encontré un alumno con ese nombre." } };
    }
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

const TODOS: Herramienta["roles"] = ["padre", "profesor", "admin", "secretario"];

const infoInstituto: Herramienta = {
  nombre: "info_instituto",
  descripcion: "Dirección, teléfono, horario de atención y email del instituto.",
  roles: TODOS,
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: false,
  async ejecutar(_ctx, _args, lecturas) {
    const d = await lecturas.instituto();
    const campos = [
      ["direccion", d.direccion],
      ["telefono", d.telefono],
      ["horarioDeAtencion", d.horario],
      ["email", d.email],
    ] as const;
    const sinDato = campos.filter(([, v]) => !v).map(([k]) => k);
    return {
      datos: {
        ...Object.fromEntries(campos.filter(([, v]) => v)),
        ...(sinDato.length > 0 ? { sinDato, nota: "Los datos en sinDato todavía no están cargados: decilo así, no es un dato que se niegue." } : {}),
      },
      // El teléfono y el email son del propio instituto y se entregan a propósito: la barrera de privacidad no los tapa.
      publicos: [d.telefono, d.email].filter((x): x is string => !!x),
    };
  },
};

const calendario: Herramienta = {
  nombre: "calendario",
  descripcion: "Calendario del ciclo lectivo: primer y último día de clases, recesos y feriados que faltan.",
  roles: TODOS,
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: false,
  async ejecutar(_ctx, _args, lecturas) {
    const c = await lecturas.calendario();
    if (!c) return { datos: { calendario: null } };
    const hoy = inicioDeHoyUtc(lecturas.ahora());
    const pausas = c.pausas.filter((p) => p.hasta >= hoy).sort((a, b) => a.desde.getTime() - b.desde.getTime());
    return {
      datos: {
        anio: c.anio,
        primerDiaDeClases: formatearFecha(c.inicio),
        ultimoDiaDeClases: formatearFecha(c.fin),
        cantidadPausasPorVenir: pausas.length,
        pausasPorVenir: pausas.map((p) => ({
          nombre: p.nombre,
          tipo: p.tipo,
          desde: formatearFecha(p.desde),
          ...(p.hasta.getTime() !== p.desde.getTime() ? { hasta: formatearFecha(p.hasta) } : {}),
        })),
      },
    };
  },
};

const asistenciasDelAlumno: Herramienta = {
  nombre: "asistencias_del_alumno",
  soloParaResponsables: true,
  descripcion: "Asistencia de un alumno en su curso actual: cantidades de presentes, tardes y ausencias, y las últimas ausencias con su fecha, si fue justificada y el motivo (por qué faltó).",
  roles: ["padre", "profesor", "admin", "secretario"],
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: true,
  admiteTodos: true,
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    const alumno = await alumnoPermitido(ctx, clave, lecturas);
    if (!alumno.cursoId) return { datos: { alumno: clave.clave,
        nombre: clave.nombreDePila, curso: null } };
    const filas = await lecturas.asistencias(clave.id, alumno.cursoId, { rol: ctx.rol, padreId: ctx.padreId });
    const ausentes = filas.filter((f) => f.estado === "ausente");
    const presentes = filas.filter((f) => f.estado === "presente").length;
    const tardes = filas.filter((f) => f.estado === "tarde").length;
    const ultimas = [...ausentes].sort((a, b) => b.fecha.getTime() - a.fecha.getTime()).slice(0, 5);
    return {
      datos: {
        alumno: clave.clave,
        nombre: clave.nombreDePila,
        cantidadClasesRegistradas: filas.length,
        cantidadPresentes: presentes,
        cantidadTardes: tardes,
        cantidadAusentes: ausentes.length,
        cantidadAusentesJustificadas: ausentes.filter((f) => f.justificada).length,
        ...(filas.length > 0 ? { porcentajeDeAsistencia: `${Math.round(((presentes + tardes) / filas.length) * 100)}%` } : {}),
        ultimasAusencias: ultimas.map((f) => ({
          fecha: formatearFecha(f.fecha),
          justificada: f.justificada,
          // El motivo (texto libre del profesor) se da en la web y en Telegram; por WhatsApp no se manda.
          ...(ctx.canal !== "whatsapp" && f.motivo ? { motivo: f.motivo.slice(0, 120) } : {}),
        })),
      },
    };
  },
};

const evaluacionesDelAlumno: Herramienta = {
  nombre: "evaluaciones_del_alumno",
  soloParaResponsables: true,
  descripcion: "Próximas evaluaciones publicadas del curso de un alumno.",
  roles: ["padre", "profesor", "admin", "secretario"],
  canales: ["web", "whatsapp", "telegram"],
  conAlumno: true,
  admiteTodos: true,
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    const alumno = await alumnoPermitido(ctx, clave, lecturas);
    if (!alumno.cursoId) return { datos: { alumno: clave.clave,
        nombre: clave.nombreDePila, curso: null } };
    const hoy = inicioDeHoyUtc(lecturas.ahora());
    const proximas = (await lecturas.evaluacionesPublicadas(alumno.cursoId)).filter((e) => e.fecha >= hoy).sort((a, b) => a.fecha.getTime() - b.fecha.getTime());
    return {
      datos: {
        alumno: clave.clave,
        nombre: clave.nombreDePila,
        cantidadProximas: proximas.length,
        proximas: proximas.slice(0, 5).map((e) => ({ nombre: e.nombre, tipo: e.tipo, fecha: formatearFecha(e.fecha) })),
      },
    };
  },
};

const notasDelAlumno: Herramienta = {
  nombre: "notas_del_alumno",
  soloParaResponsables: true,
  descripcion: "Notas publicadas de un alumno en su curso actual, con el promedio.",
  roles: ["padre", "profesor", "admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: true,
  admiteTodos: true,
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    const alumno = await alumnoPermitido(ctx, clave, lecturas);
    if (!alumno.cursoId) return { datos: { alumno: clave.clave,
        nombre: clave.nombreDePila, curso: null } };
    const notas = (await lecturas.notas(clave.id, alumno.cursoId, { rol: ctx.rol, padreId: ctx.padreId })).sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
    const numericas = notas.map((n) => Number(n.nota)).filter((n) => Number.isFinite(n));
    const promedio = numericas.length > 0 ? (numericas.reduce((t, n) => t + n, 0) / numericas.length).toFixed(1).replace(".", ",") : null;
    return {
      datos: {
        alumno: clave.clave,
        nombre: clave.nombreDePila,
        cantidadNotas: notas.length,
        ...(promedio ? { promedio } : {}),
        ultimasNotas: notas.slice(0, 8).map((n) => ({ evaluacion: n.evaluacion, fecha: formatearFecha(n.fecha), nota: n.nota })),
      },
    };
  },
};

export const CATEGORIAS: Record<string, string> = { academico: "académica", comportamiento: "de comportamiento", felicitacion: "felicitación", administrativo: "administrativa" };
const AREA_DEL_AUTOR: Record<string, string> = { admin: "Administración", secretario: "Secretaría", profesor: "Docente", padre: "Familia" };
export const etiquetaDeAutor = (nombre: string, rol: string) => `${nombre} · ${AREA_DEL_AUTOR[rol] ?? "Instituto"}`;

// Observaciones: para el responsable, el modelo ve fecha, tipo y quién la escribió, nunca el texto (es texto libre y puede traer cualquier
// cosa). El texto lo muestra el servidor: en Telegram con un botón «Ver observación» por cada una (acción `observaciones`, que el modelo
// no ve) y en la web en el resumen del alumno.
const observacionesDelAlumno: Herramienta = {
  nombre: "observaciones_del_alumno",
  soloParaResponsables: true,
  descripcion: "Observaciones sobre un alumno: cuántas hay, fecha, tipo y quién la escribió. A una familia no se le da el texto; al personal sí (un profesor, solo de las suyas).",
  roles: ["padre", "profesor", "admin", "secretario"],
  canales: ["web", "telegram"],
  conAlumno: true,
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    await alumnoPermitido(ctx, clave, lecturas);
    const todas = (await lecturas.observaciones(clave.id, { rol: ctx.rol, padreId: ctx.padreId })).sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
    if (ctx.rol !== "padre") {
      // El personal ve el texto (lo mismo que en la app); un profesor, solo las observaciones que él escribió.
      const visibles = ctx.rol === "profesor" ? todas.filter((o) => o.emisorId === ctx.usuarioId) : todas;
      return {
        datos: {
          alumno: clave.clave,
          nombre: clave.nombreDePila,
          cantidadObservaciones: visibles.length,
          ultimas: visibles.slice(0, 5).map((o) => ({ fecha: formatearFecha(o.fecha), tipo: CATEGORIAS[o.categoria] ?? "otra", de: etiquetaDeAutor(o.autor, o.autorRol), texto: o.texto.slice(0, 400) })),
          ...(ctx.rol === "profesor" ? { nota: "Solo figuran las observaciones que escribiste vos." } : {}),
        },
      };
    }
    const ultimas = todas.slice(0, 5);
    const telegram = ctx.canal === "telegram";
    // callback_data admite 64 bytes: un id que no entra no lleva botón.
    const items = ultimas.filter((o) => `ob:${o.id}`.length <= 64).map((o) => ({ id: o.id, etiqueta: `Ver observación del ${formatearFecha(o.fecha)} · ${CATEGORIAS[o.categoria] ?? "otra"}` }));
    return {
      datos: {
        alumno: clave.clave,
        nombre: clave.nombreDePila,
        cantidadObservaciones: todas.length,
        ultimas: ultimas.map((o) => ({ fecha: formatearFecha(o.fecha), tipo: CATEGORIAS[o.categoria] ?? "otra", de: etiquetaDeAutor(o.autor, o.autorRol) })),
        nota: telegram
          ? "El texto no se da por acá. Decile que toque el botón «Ver observación» que aparece abajo de este mensaje, en este mismo chat (no lo mandes a la app)."
          : "El texto no se da por acá: decile que lo ve en el resumen de su hijo, en Inicio.",
      },
      ...(telegram && items.length > 0 ? { acciones: [{ type: "observaciones" as const, items }] } : {}),
    };
  },
};

// Varios temas de un mismo alumno en un solo pedido (solo el personal). Los modelos chicos piden las herramientas de a una, y cada
// vuelta vuelve a mandar el prompt y todas las definiciones (~1.700 tokens): «cuotas, notas y observaciones de X» eran 5 llamadas y
// pasaban el cupo de Groq. Con esta, buscar + consultar + responder son 3. Cada tema es la misma herramienta de siempre (mismos
// permisos y mismas reglas: un profesor solo ve las observaciones que escribió), así que no hay un camino nuevo a los datos.
const TEMAS: Record<string, Herramienta> = {
  cuotas: cuotasDelAlumno,
  notas: notasDelAlumno,
  observaciones: observacionesDelAlumno,
  asistencia: asistenciasDelAlumno,
  evaluaciones: evaluacionesDelAlumno,
  horario: horarioDelAlumno,
};
const temaPermitido = (h: Herramienta, ctx: ContextoDelAgente) => h.roles.includes(ctx.rol) && h.canales.includes(ctx.canal);
const temasDelRol = (ctx: ContextoDelAgente) => Object.keys(TEMAS).filter((t) => temaPermitido(TEMAS[t]!, ctx));
export const NOTA_SIN_ACCESO = "No tenés acceso a este dato: no lo menciones (ni que hay ni que no hay); solo si te lo preguntaron, decí que no tenés acceso.";
const consultarAlumno: Herramienta = {
  nombre: "consultar_alumno",
  descripcion: "Varios datos de un alumno juntos, en una sola llamada.",
  roles: ["admin", "secretario", "profesor"],
  canales: ["web", "telegram"],
  conAlumno: true,
  aceptaNombre: true,
  // Solo se le ofrecen al modelo los temas que ese rol puede ver (el profesor no tiene cuotas): si no los conoce, no los pide.
  parametros: (ctx) => ({ temas: { type: "string", description: `Separados por coma, de: ${temasDelRol(ctx).join(", ")}` } }),
  validar(args) {
    const lista = String(args.temas ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    if (lista.length === 0 || lista.length > 6) return "Indicá de 1 a 6 temas.";
    const raro = lista.find((t) => !TEMAS[t]);
    return raro ? `Tema desconocido: ${raro.slice(0, 20)}.` : null;
  },
  async ejecutar(ctx, args, lecturas) {
    const clave = args.alumno!;
    const temas = [...new Set(String(args.temas).split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];
    const datos: Record<string, unknown> = { alumno: clave.clave, nombre: clave.nombreDePila };
    for (const tema of temas) {
      const h = TEMAS[tema]!;
      // Un tema que este rol o canal no tiene no se consulta: se dice, no se esquiva el permiso de la herramienta. Sin «error» a la
      // vista: el modelo lo leía como «no hay cuotas pendientes» y lo contaba (un profesor no ve cuotas).
      if (!temaPermitido(h, ctx)) {
        datos[tema] = { sinAcceso: true, nota: NOTA_SIN_ACCESO };
        continue;
      }
      const r = await h.ejecutar(ctx, args, lecturas);
      const { alumno: _a, nombre: _n, ...resto } = (r.datos ?? {}) as Record<string, unknown>;
      datos[tema] = resto;
    }
    return { datos };
  },
};

export const HERRAMIENTAS: Herramienta[] = [
  misAlumnos,
  buscarAlumno,
  consultarAlumno,
  cuotasDelAlumno,
  horarioDelAlumno,
  asistenciasDelAlumno,
  evaluacionesDelAlumno,
  notasDelAlumno,
  observacionesDelAlumno,
  infoInstituto,
  calendario,
  ...HERRAMIENTAS_DEL_EQUIPO,
  ...HERRAMIENTAS_DE_NAVEGACION,
  ...HERRAMIENTAS_DE_ACCIONES,
  ...HERRAMIENTAS_DE_ACCIONES_DEL_PROFESOR,
  ...HERRAMIENTAS_DE_ACCIONES_DEL_INSTITUTO,
  abrirCrearCuenta,
];
