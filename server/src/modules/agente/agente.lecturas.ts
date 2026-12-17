import type { AlumnoService } from "../alumnos/alumno.service";
import type { CuotaService } from "../cuotas/cuota.service";
import type { AsistenciaService } from "../asistencia/asistencia.service";
import type { CalificacionService } from "../calificaciones/calificacion.service";
import type { CicloService } from "../ciclos/ciclo.service";
import type { ConfiguracionService } from "../configuraciones/configuracion.service";
import type { CursoService } from "../cursos/curso.service";
import type { NotificacionService } from "../notificaciones/notificacion.service";
import type { ObservacionService } from "../observaciones/observacion.service";
import type { AlumnoParaAgente, CursoParaAgente, LecturasDelAgente, Solicitante } from "./agente.herramientas";

// Los services de los que lee el agente (los mismos que usa la API).
export interface ServiciosDeLectura {
  alumnoService: AlumnoService;
  cursoService: CursoService;
  cuotaService: CuotaService;
  asistenciaService: AsistenciaService;
  calificacionService: CalificacionService;
  observacionService: ObservacionService;
  cicloService: CicloService;
  configuracionService: ConfiguracionService;
  notificacionService: NotificacionService;
}

// Las lecturas de las herramientas, sobre los services de siempre (mismas reglas que la API). Solo copia los campos que las
// herramientas usan: DNI, teléfonos, emails y direcciones nunca entran al módulo del agente.
export class LecturasConServices implements LecturasDelAgente {
  constructor(private readonly s: ServiciosDeLectura) {}

  ahora(): Date {
    return new Date();
  }

  async alumnosDelResponsable(padreId: string): Promise<AlumnoParaAgente[]> {
    return (await this.s.alumnoService.listarPorPadre(padreId)).map(aAlumno);
  }

  async alumnos(): Promise<AlumnoParaAgente[]> {
    return (await this.s.alumnoService.listarAlumnos()).map(aAlumno);
  }

  async alumno(id: string): Promise<AlumnoParaAgente | null> {
    const a = await this.s.alumnoService.buscarPorId(id);
    return a ? aAlumno(a) : null;
  }

  async curso(id: string): Promise<CursoParaAgente | null> {
    const r = await this.s.cursoService.buscarConHorarios(id);
    return r ? aCurso(r.curso, r.horarios) : null;
  }

  async cursos(): Promise<CursoParaAgente[]> {
    return (await this.s.cursoService.listarCursos()).map((c) => aCurso(c, []));
  }

  async cuotas(alumnoId: string, solicitante: Parameters<CuotaService["listarPorAlumno"]>[1]) {
    return (await this.s.cuotaService.listarPorAlumno(alumnoId, solicitante)).map((c) => ({
      mes: c.mes,
      anio: c.anio,
      estado: c.estado,
      montoFinal: c.montoFinal,
      vencimiento: c.vencimiento,
      ...(c.fechaPago ? { fechaPago: c.fechaPago } : {}),
    }));
  }

  async instituto() {
    const c = await this.s.configuracionService.obtener();
    return {
      ...(c.institutoDireccion ? { direccion: c.institutoDireccion } : {}),
      ...(c.institutoTelefono ? { telefono: c.institutoTelefono } : {}),
      ...(c.institutoHorario ? { horario: c.institutoHorario } : {}),
      ...(c.institutoEmail ? { email: c.institutoEmail } : {}),
    };
  }

  async calendario() {
    const activo = (await this.s.cicloService.listarCiclos()).find((c) => c.activo);
    return activo ? { anio: activo.anio, inicio: activo.inicio, fin: activo.fin, pausas: activo.pausas.map((p) => ({ desde: p.desde, hasta: p.hasta, nombre: p.nombre, tipo: p.tipo })) } : null;
  }

  async asistencias(alumnoId: string, cursoId: string, solicitante: Solicitante) {
    return (await this.s.asistenciaService.listarPorAlumno(alumnoId, solicitante))
      .filter((a) => a.cursoId === cursoId)
      .map((a) => ({ fecha: a.fecha, estado: a.estado, justificada: a.justificada, ...(a.motivo ? { motivo: a.motivo } : {}) }));
  }

  // Solo publicadas: un borrador nunca le llega al modelo.
  async evaluacionesPublicadas(cursoId: string) {
    return (await this.s.calificacionService.listarEvaluacionesPorCurso(cursoId)).filter((e) => e.estado === "publicada").map((e) => ({ nombre: e.nombre, tipo: e.tipo, fecha: e.fecha }));
  }

  async notas(alumnoId: string, cursoId: string, solicitante: Solicitante) {
    return (await this.s.calificacionService.listarCalificacionesDeAlumno(alumnoId, solicitante))
      .filter((n) => n.cursoId === cursoId)
      .map((n) => ({ evaluacion: n.evaluacionNombre, tipo: n.evaluacionTipo, fecha: n.evaluacionFecha, nota: n.nota }));
  }

  async observaciones(alumnoId: string, solicitante: Solicitante) {
    return (await this.s.observacionService.listarPorAlumno(alumnoId, solicitante)).map((o) => ({ id: o.id, fecha: o.fecha, categoria: o.categoria, autor: o.emisorNombre, autorRol: o.emisorRol, emisorId: o.emisorId, texto: o.texto }));
  }

  private async cicloActivoId(): Promise<string | null> {
    try {
      return (await this.s.cicloService.buscarActivo()).id;
    } catch {
      return null;
    }
  }

  async cursosDelProfesor(profesorId: string): Promise<CursoParaAgente[]> {
    const cicloId = await this.cicloActivoId();
    if (!cicloId) return [];
    const horarios = await this.s.cursoService.listarHorarios();
    return (await this.s.cursoService.listarPorProfesor(profesorId))
      .filter((c) => c.cicloId === cicloId && c.estado === "activo")
      .map((c) => aCurso(c, horarios.filter((h) => h.cursoId === c.id)));
  }

  async cursosDelCicloActivo(): Promise<CursoParaAgente[]> {
    const cicloId = await this.cicloActivoId();
    if (!cicloId) return [];
    return (await this.s.cursoService.listarPorCiclo(cicloId)).filter((c) => c.estado === "activo").map((c) => aCurso(c, []));
  }

  async alumnosDelCurso(cursoId: string, profesorId?: string): Promise<AlumnoParaAgente[]> {
    return (await this.s.alumnoService.listarPorCurso(cursoId, profesorId)).filter((a) => a.estado === "activo").map(aAlumno);
  }

  async asistenciaPendiente(usuarioId: string): Promise<string[]> {
    const { avisos } = await this.s.notificacionService.historial({ usuarioId, rol: "profesor" }, "pendientes");
    return avisos.filter((a) => a.tipo === "asistencia_pendiente" && !a.resuelta).map((a) => a.texto);
  }

  async cobros() {
    const [cuotas, pagos] = await Promise.all([this.s.cuotaService.listarTodas(), this.s.cuotaService.listarPagos()]);
    return {
      cuotas: cuotas.map((c) => ({ alumnoId: c.alumnoId, mes: c.mes, anio: c.anio, estado: c.estado, montoFinal: c.montoFinal })),
      pagos: pagos.map((p) => ({ fechaPago: p.fechaPago, monto: p.monto })),
    };
  }
}

type AlumnoLeido = Awaited<ReturnType<AlumnoService["listarAlumnos"]>>[number];
function aAlumno(a: AlumnoLeido): AlumnoParaAgente {
  return { id: a.id, nombre: a.nombre, apellido: a.apellido, estado: a.estado, ...(a.padreId ? { padreId: a.padreId } : {}), ...(a.cursoId ? { cursoId: a.cursoId } : {}) };
}

type CursoLeido = Awaited<ReturnType<CursoService["listarCursos"]>>[number];
type HorarioLeido = Awaited<ReturnType<CursoService["listarHorarios"]>>[number];
function aCurso(c: CursoLeido, horarios: HorarioLeido[]): CursoParaAgente {
  return {
    id: c.id,
    nombre: c.nombre,
    nivel: c.nivel.nombre,
    ...(c.aula ? { aula: c.aula } : {}),
    horarios: horarios.map((h) => ({ diaSemana: h.diaSemana, horaInicio: h.horaInicio, horaFin: h.horaFin })),
  };
}
