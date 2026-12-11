import type { AlumnoService } from "../alumnos/alumno.service";
import type { CuotaService } from "../cuotas/cuota.service";
import type { CursoService } from "../cursos/curso.service";
import type { AlumnoParaAgente, CursoParaAgente, LecturasDelAgente } from "./agente.herramientas";

// Las lecturas de las herramientas, sobre los services de siempre (mismas reglas que la API). Solo copia los campos que las
// herramientas usan: DNI, teléfonos, emails y direcciones nunca entran al módulo del agente.
export class LecturasConServices implements LecturasDelAgente {
  constructor(
    private readonly alumnoService: AlumnoService,
    private readonly cursoService: CursoService,
    private readonly cuotaService: CuotaService,
  ) {}

  async alumnosDelResponsable(padreId: string): Promise<AlumnoParaAgente[]> {
    return (await this.alumnoService.listarPorPadre(padreId)).map(aAlumno);
  }

  async alumnos(): Promise<AlumnoParaAgente[]> {
    return (await this.alumnoService.listarAlumnos()).map(aAlumno);
  }

  async alumno(id: string): Promise<AlumnoParaAgente | null> {
    const a = await this.alumnoService.buscarPorId(id);
    return a ? aAlumno(a) : null;
  }

  async curso(id: string): Promise<CursoParaAgente | null> {
    const r = await this.cursoService.buscarConHorarios(id);
    return r ? aCurso(r.curso, r.horarios) : null;
  }

  async cursos(): Promise<CursoParaAgente[]> {
    return (await this.cursoService.listarCursos()).map((c) => aCurso(c, []));
  }

  async cuotas(alumnoId: string, solicitante: Parameters<CuotaService["listarPorAlumno"]>[1]) {
    return (await this.cuotaService.listarPorAlumno(alumnoId, solicitante)).map((c) => ({
      mes: c.mes,
      anio: c.anio,
      estado: c.estado,
      montoFinal: c.montoFinal,
      vencimiento: c.vencimiento,
      ...(c.fechaPago ? { fechaPago: c.fechaPago } : {}),
    }));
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
