import type { AlumnoService } from "../alumnos/alumno.service";
import type { CuotaService } from "../cuotas/cuota.service";
import type { AsistenciaService } from "../asistencia/asistencia.service";
import type { CalificacionService } from "../calificaciones/calificacion.service";
import type { AutomatizacionService } from "../automatizaciones/automatizacion.service";
import type { CicloService } from "../ciclos/ciclo.service";
import type { ConfiguracionService } from "../configuraciones/configuracion.service";
import type { CursoService } from "../cursos/curso.service";
import type { NotificacionService } from "../notificaciones/notificacion.service";
import type { ObservacionService } from "../observaciones/observacion.service";
import { AuthorizationError, DemasiadosPedidosError } from "../../core/errors";
import type { Rol } from "../../core/ports";
import type { AccionService } from "../acciones/accion.service";
import type { AccionDelAgente } from "./agente.rutas";
import { ProponedorDeProfesor, type QuienPropone, type TipoDeProfesor } from "./agente.acciones.profesor";
import { ProponedorDelInstituto, type QuienProponeDelInstituto, type TipoDelInstituto } from "./agente.acciones.instituto";
import type { ChatService } from "../chats/chat.service";
import type { PadreService } from "../padres/padre.service";
import type { ProfesorService } from "../profesores/profesor.service";
import type { UsuarioService } from "../usuarios/usuario.service";
import type { AlertasParaAgente, AlumnoParaAgente, AsistenciaDelCursoParaAgente, CursoParaAgente, ReglaDeAlertaParaAgente, LecturasDelAgente, Solicitante } from "./agente.herramientas";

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
  // Alertas abiertas de Automatizaciones (opcional: sin él `alumnos_en_alerta` responde que no está disponible).
  automatizacionService?: AutomatizacionService;
  // Para las acciones de secretaría y administración y la creación de cuentas asistida (opcionales: sin ellos esas herramientas no andan).
  padreService?: PadreService;
  profesorService?: ProfesorService;
  usuarioService?: UsuarioService;
  chatService?: ChatService;
  // El motor de acciones (opcional: sin él el asistente no puede proponer nada).
  accionService?: AccionService;
  // Los responsables con cuenta activa, para decir a cuántas familias les llega un aviso de notas (opcional).
  familias?: import("../acciones/accion.profesor").FamiliasConAviso;
}

// Las lecturas de las herramientas, sobre los services de siempre (mismas reglas que la API). Solo copia los campos que las
// herramientas usan: DNI, teléfonos, emails y direcciones nunca entran al módulo del agente.
export class LecturasConServices implements LecturasDelAgente {
  private readonly proponedorDeProfesor: ProponedorDeProfesor | null;
  private readonly proponedorDelInstituto: ProponedorDelInstituto | null;

  constructor(private readonly s: ServiciosDeLectura) {
    this.proponedorDeProfesor = s.accionService ? new ProponedorDeProfesor({ ...s, accionService: s.accionService }, () => this.ahora()) : null;
    this.proponedorDelInstituto = s.accionService && s.padreService && s.profesorService && s.usuarioService && s.chatService ? new ProponedorDelInstituto({ ...s, accionService: s.accionService, padreService: s.padreService, profesorService: s.profesorService, usuarioService: s.usuarioService, chatService: s.chatService }, () => this.ahora()) : null;
  }

  ahora(): Date {
    return new Date();
  }

  async proponerMensajeAlInstituto(quien: { usuarioId: string; padreId: string; canal: "web" | "telegram"; conversacionId: string | null }, texto: string): Promise<{ ok: true; accion: AccionDelAgente } | { ok: false; texto: string }> {
    if (!this.s.accionService) return { ok: false, texto: "Por ahora no puedo preparar mensajes desde acá. Escribile al instituto desde Mensajes en la app." };
    try {
      const p = await this.s.accionService.proponerMensajeAlInstituto(quien, texto);
      return { ok: true, accion: { type: "propuesta", id: p.id, tipo: p.tipo, resumen: p.resumen, venceEn: p.venceEn.toISOString() } };
    } catch (error) {
      // Un tope (por día en Telegram o por hora): el texto ya está pensado para la persona.
      if (error instanceof DemasiadosPedidosError) return { ok: false, texto: error.message };
      throw error;
    }
  }

  async proponerDeProfesor(quien: QuienPropone, tipo: TipoDeProfesor, pedido: Record<string, string>): Promise<{ ok: true; accion: AccionDelAgente } | { ok: false; texto: string }> {
    if (!this.proponedorDeProfesor) return { ok: false, texto: "Por ahora no puedo preparar eso desde acá. Hacelo desde la app." };
    const r = await this.proponedorDeProfesor.proponer(quien, tipo, pedido);
    if (!r.ok) return r;
    return { ok: true, accion: { type: "propuesta", id: r.propuesta.id, tipo: r.propuesta.tipo, resumen: r.propuesta.resumen, venceEn: r.propuesta.venceEn.toISOString() } };
  }

  async proponerDelInstituto(quien: QuienProponeDelInstituto, tipo: TipoDelInstituto, pedido: Record<string, string>): Promise<{ ok: true; accion: AccionDelAgente } | { ok: false; texto: string }> {
    if (!this.proponedorDelInstituto) return { ok: false, texto: "Por ahora no puedo preparar eso desde acá. Hacelo desde la app." };
    const r = await this.proponedorDelInstituto.proponer(quien, tipo, pedido);
    if (!r.ok) return r;
    return { ok: true, accion: { type: "propuesta", id: r.propuesta.id, tipo: r.propuesta.tipo, resumen: r.propuesta.resumen, venceEn: r.propuesta.venceEn.toISOString() } };
  }

  async abrirCrearCuenta(persona: string, claves: { clave: string; id: string }[]): Promise<{ ok: true; clave: string } | { ok: false; texto: string }> {
    if (!this.proponedorDelInstituto) return { ok: false, texto: "Por ahora no puedo hacer eso desde acá. Hacelo desde Usuarios → Sin cuenta." };
    return this.proponedorDelInstituto.abrirCrearCuenta(persona, claves);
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

  async asistenciaDelCurso(cursoId: string, fecha: Date | null, solicitante: { rol: Rol; profesorId?: string }): Promise<AsistenciaDelCursoParaAgente> {
    // Un profesor solo llega a sus cursos: cada método del service lo vuelve a comprobar con este `profesorId`.
    if (solicitante.rol === "profesor" && !solicitante.profesorId) throw new AuthorizationError("Falta la ficha del profesor");
    const profesorId = solicitante.rol === "profesor" ? solicitante.profesorId : undefined;
    const dia = fecha ?? (await this.s.asistenciaService.ultimaFechaConAsistencia(cursoId, profesorId));
    if (!dia) return { fecha: null, registros: [], sinClases: null };
    const [filas, sinClases] = await Promise.all([this.s.asistenciaService.listarDelDia(cursoId, dia, profesorId), this.s.asistenciaService.listarSinClasesDeCurso(cursoId, solicitante)]);
    const marca = sinClases.find((c) => c.fecha.getTime() === dia.getTime());
    // El motivo de una clase sin dictar es solo de administración y secretaría (igual que la API de asistencia).
    const conMotivo = solicitante.rol === "admin" || solicitante.rol === "secretario";
    return {
      fecha: dia,
      registros: filas.map((f) => ({ alumnoId: f.alumnoId, estado: f.estado, justificada: f.justificada })),
      sinClases: marca ? (conMotivo && marca.motivo ? { motivo: marca.motivo } : {}) : null,
    };
  }

  // Solo publicadas: un borrador nunca le llega al modelo.
  async evaluacionesPublicadas(cursoId: string) {
    return (await this.s.calificacionService.listarEvaluacionesPorCurso(cursoId)).filter((e) => e.estado === "publicada").map((e) => ({ nombre: e.nombre, tipo: e.tipo, fecha: e.fecha }));
  }

  async evaluacionesDelCurso(cursoId: string, profesorId?: string) {
    return (await this.s.calificacionService.listarEvaluacionesPorCurso(cursoId, profesorId)).map((e) => ({ id: e.id, nombre: e.nombre, tipo: e.tipo, fecha: e.fecha, estado: e.estado }));
  }

  async notasDeEvaluacion(evaluacionId: string, profesorId?: string) {
    return (await this.s.calificacionService.listarCalificacionesDeEvaluacion(evaluacionId, profesorId)).map((c) => ({ alumnoId: c.alumnoId, nota: c.nota }));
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

  async cursosDelCicloActivoConInactivos(): Promise<CursoParaAgente[]> {
    const cicloId = await this.cicloActivoId();
    if (!cicloId) return [];
    const horarios = await this.s.cursoService.listarHorarios();
    return (await this.s.cursoService.listarPorCiclo(cicloId)).map((c) => ({ ...aCurso(c, horarios.filter((h) => h.cursoId === c.id)), estado: c.estado }));
  }

  async anioDelCicloActivo(): Promise<number | null> {
    return (await this.calendario())?.anio ?? null;
  }

  async alumnosDelCurso(cursoId: string, profesorId?: string): Promise<AlumnoParaAgente[]> {
    return (await this.s.alumnoService.listarPorCurso(cursoId, profesorId)).filter((a) => a.estado === "activo").map(aAlumno);
  }

  async asistenciaPendiente(usuarioId: string): Promise<string[]> {
    const { avisos } = await this.s.notificacionService.historial({ usuarioId, rol: "profesor" }, "pendientes");
    return avisos.filter((a) => a.tipo === "asistencia_pendiente" && !a.resuelta).map((a) => a.texto);
  }

  async alertasAbiertas(): Promise<AlertasParaAgente> {
    if (!this.s.automatizacionService) throw new Error("Falta el servicio de automatizaciones");
    const { reglas, alertas } = await this.s.automatizacionService.alertasAbiertas();
    const corta = (r: string): ReglaDeAlertaParaAgente => (r === "deuda_cuotas" ? "deuda" : r === "inasistencias_seguidas" ? "faltas" : r === "alumno_en_riesgo" ? "riesgo" : "evaluacion");
    return {
      reglas: reglas.map((r) => ({ regla: corta(r.id), nombre: r.nombre, activa: r.activa })),
      alertas: alertas.map((a) => ({ regla: corta(a.regla), ...(a.alumnoId ? { alumnoId: a.alumnoId } : {}), ...(a.cursoId ? { cursoId: a.cursoId } : {}), ...(a.evaluacionId ? { evaluacionId: a.evaluacionId } : {}), nivel: a.nivel, desde: a.abiertaEn })),
    };
  }

  async ausenciasEntre(desde: Date, hasta: Date) {
    return this.s.asistenciaService.ausenciasEntre(desde, hasta);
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
  return { id: a.id, nombre: a.nombre, apellido: a.apellido, estado: a.estado, ...(a.padreId ? { padreId: a.padreId } : {}), ...(a.cursoId ? { cursoId: a.cursoId } : {}), ...(a.vinculoResponsable ? { vinculoResponsable: a.vinculoResponsable } : {}) };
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
