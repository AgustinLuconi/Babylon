import type { Prisma, PrismaClient } from "@prisma/client";
import { fechaHoraEnArgentina, hoyISOEnArgentina, inicioDeHoyUtc } from "../../core/fechas";
import { calendarioDelCiclo, motivoSinClases } from "../ciclos/ciclo.calendario";
import type { CambioDeDescuento } from "../alumnos/alumno.eventos";
import { textoDeAvisoDeCuenta } from "./notificacion.cuenta";
import type { AlumnoRepository } from "../alumnos/alumno.repository";
import type { DocumentoRepository } from "../documentos/documento.repository";
import type { AvisoDeCuentaDeWhatsapp, CriteriosDeAvisos } from "./notificacion.criterios";
import { textoDeAlertaDeDeuda, textoDeAlertaDeFaltas, textoDeAlertaDeRiesgo, textoDeEvaluacionSinNotas } from "./notificacion.alertas";
import { textoDeAvisoDeDescuento } from "./notificacion.descuento";
import type { AvisoEsperado, Destinatario, TipoEstado } from "./notificacion.entity";

const DIA_MS = 24 * 60 * 60 * 1000;
const DIAS_CUOTA_POR_VENCER = 5;
const DIAS_EVALUACION_PROXIMA = 7;
const DIAS_ASISTENCIA = 7;
const DIAS_SEMANA = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"] as const;
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const PERIODOS: Record<string, string> = { julio: "1° Cierre", noviembre: "2° Cierre" };

const dos = (n: number) => String(n).padStart(2, "0");
const formatMonto = (monto: number) => `$${monto.toLocaleString("es-AR")}`;
// Las fechas calendario (vencimientos, evaluaciones, asistencia) se guardan a medianoche UTC.
const diaMes = (fecha: Date) => `${dos(fecha.getUTCDate())}/${dos(fecha.getUTCMonth() + 1)}`;
const cantidad = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
// Tipa cada aviso armado dentro de un map (si no, "padre" se ensancharía a string).
const aviso = (a: AvisoEsperado): AvisoEsperado => a;

// Criterios de los avisos sobre Prisma. Como reportes/, es una lectura que cruza varios módulos, así que consulta
// Prisma directo; la documentación pendiente sale del criterio único de documentos/. Destinatarios: solo cuentas
// activas, por rol. Todo "hoy" es en hora de Argentina.
export class PrismaCriteriosDeAvisos implements CriteriosDeAvisos {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly documentoRepo: DocumentoRepository,
    private readonly alumnoRepo: AlumnoRepository,
  ) {}

  private db(tx?: unknown) {
    return (tx as Prisma.TransactionClient | undefined) ?? this.prisma;
  }

  esperados(tipo: TipoEstado, ahora: Date, tx?: unknown): Promise<AvisoEsperado[]> {
    switch (tipo) {
      case "cuotas_vencidas":
        return this.cuotasVencidas(tx);
      case "documentacion_pendiente":
        return this.documentacionPendiente(tx);
      case "evaluacion_proxima":
        return this.evaluacionesProximas(ahora, tx);
      case "asistencia_pendiente":
        return this.asistenciaPendiente(ahora, tx);
      case "notas_sin_publicar":
        return this.notasSinPublicar(tx);
      case "cierre_sin_publicar":
        return this.cierresSinPublicar(tx);
      case "cuota":
        return this.cuotasDePadres(ahora, tx);
      case "documentacion_hijo":
        return this.documentacionDeHijos(tx);
      case "mensajes_familia":
        return this.mensajesDeFamilias(tx);
      case "mensajes_instituto":
        return this.mensajesDelInstituto(tx);
      case "datos_incompletos":
        return this.datosIncompletos(tx);
      case "ciclo_por_cerrar":
        return this.cicloPorCerrar(ahora, tx);
      case "alumno_con_deuda":
        return this.alumnosConDeuda(tx);
      case "alumno_con_faltas":
        return this.alumnosConFaltas(tx);
      case "alumno_con_faltas_profesor":
        return this.alumnosConFaltasParaProfesores(tx);
      case "alumno_en_riesgo":
        return this.alumnosEnRiesgo(tx);
      case "evaluacion_sin_notas":
        return this.evaluacionesSinNotas(tx);
      case "evaluacion_sin_notas_profesor":
        return this.evaluacionesSinNotasParaProfesores(tx);
      case "whatsapp_sin_saldo":
        return this.whatsappSinSaldo(tx);
    }
  }

  // ── Destinatarios ────────────────────────────────────────────────────────
  private async staff(tx?: unknown): Promise<Destinatario[]> {
    const cuentas = await this.db(tx).usuario.findMany({
      where: { estado: "activo", roles: { hasSome: ["admin", "secretario"] } },
      select: { id: true, roles: true },
    });
    return cuentas.flatMap((c) =>
      c.roles.filter((r) => r === "admin" || r === "secretario").map((rol) => ({ usuarioId: c.id, rol })),
    );
  }

  // profesorId → su cuenta (activa y con el rol profesor).
  private async cuentasDeProfesores(tx?: unknown): Promise<Map<string, string>> {
    const profesores = await this.db(tx).profesor.findMany({
      where: { usuario: { estado: "activo", roles: { has: "profesor" } } },
      select: { id: true, usuarioId: true },
    });
    return new Map(profesores.map((p) => [p.id, p.usuarioId as string]));
  }

  // padreId → su cuenta (activa y con el rol padre).
  private async cuentasDePadres(tx?: unknown): Promise<Map<string, string>> {
    const padres = await this.db(tx).padre.findMany({
      where: { usuario: { estado: "activo", roles: { has: "padre" } } },
      select: { id: true, usuarioId: true },
    });
    return new Map(padres.map((p) => [p.id, p.usuarioId as string]));
  }

  // ── Administración y secretaría ──────────────────────────────────────────
  // Mismo criterio que la pestaña Vencidas de Cuotas: todas las cuotas vencidas.
  private async cuotasVencidas(tx?: unknown): Promise<AvisoEsperado[]> {
    const n = await this.db(tx).cuota.count({ where: { estado: "vencida" } });
    if (n === 0) return [];
    const texto = `Hay ${cantidad(n, "cuota vencida", "cuotas vencidas")}`;
    return (await this.staff(tx)).map((d) =>
      aviso({ ...d, tipo: "cuotas_vencidas", clave: "cuotas-vencidas", tono: "danger", texto, recurso: { tipo: "cuotas-vencidas" }, nivel: n }),
    );
  }

  private async documentacionPendiente(tx?: unknown): Promise<AvisoEsperado[]> {
    const n = (await this.documentoRepo.findFaltantes(tx)).length;
    if (n === 0) return [];
    const texto = `Hay ${cantidad(n, "alumno", "alumnos")} con documentación pendiente`;
    return (await this.staff(tx)).map((d) =>
      aviso({ ...d, tipo: "documentacion_pendiente", clave: "documentacion-pendiente", tono: "warning", texto, recurso: { tipo: "documentacion-pendiente" }, nivel: n }),
    );
  }

  private async datosIncompletos(tx?: unknown): Promise<AvisoEsperado[]> {
    const n = (await this.alumnoRepo.findIncompletos(tx)).length;
    if (n === 0) return [];
    const texto = `Hay ${cantidad(n, "alumno", "alumnos")} con datos incompletos`;
    return (await this.staff(tx)).map((d) =>
      aviso({ ...d, tipo: "datos_incompletos", clave: "datos-incompletos", tono: "warning", texto, recurso: { tipo: "datos-incompletos" }, nivel: n }),
    );
  }

  // ── Alertas automáticas ──────────────────────────────────────────────────
  // Los avisos salen de las alertas abiertas del módulo de automatizaciones (su registro es la fuente de verdad).
  private alertasAbiertas(regla: "deuda_cuotas" | "inasistencias_seguidas" | "alumno_en_riesgo", tx?: unknown) {
    return this.db(tx).alertaAutomatica
      .findMany({
        where: { regla, resueltaEn: null, alumnoId: { not: null } },
        include: { alumno: { select: { nombre: true, apellido: true } }, curso: { select: { nombre: true, profesorId: true } } },
      })
      .then((filas) => filas.flatMap(({ alumnoId, alumno, ...resto }) => (alumnoId && alumno ? [{ ...resto, alumnoId, alumno }] : [])));
  }

  private async alumnosConDeuda(tx?: unknown): Promise<AvisoEsperado[]> {
    const alertas = await this.alertasAbiertas("deuda_cuotas", tx);
    if (alertas.length === 0) return [];
    const staff = await this.staff(tx);
    return alertas.flatMap((a) =>
      staff.map((d) =>
        aviso({
          ...d,
          tipo: "alumno_con_deuda",
          clave: `alerta:deuda_cuotas:${a.alumnoId}`,
          tono: "danger",
          texto: textoDeAlertaDeDeuda(`${a.alumno.nombre} ${a.alumno.apellido}`, a.nivel),
          recurso: { tipo: "alumno", alumnoId: a.alumnoId },
          nivel: a.nivel,
        }),
      ),
    );
  }

  private async alumnosConFaltas(tx?: unknown): Promise<AvisoEsperado[]> {
    const alertas = await this.alertasAbiertas("inasistencias_seguidas", tx);
    if (alertas.length === 0) return [];
    const staff = await this.staff(tx);
    return alertas.flatMap((a) =>
      staff.map((d) =>
        aviso({
          ...d,
          tipo: "alumno_con_faltas",
          clave: `alerta:inasistencias_seguidas:${a.alumnoId}:${a.cursoId}`,
          tono: "warning",
          texto: textoDeAlertaDeFaltas(`${a.alumno.nombre} ${a.alumno.apellido}`, a.nivel, a.curso?.nombre ?? ""),
          recurso: { tipo: "alumno", alumnoId: a.alumnoId },
          nivel: a.nivel,
        }),
      ),
    );
  }

  // Al profesor **actual** del curso (si el curso se reasigna, el aviso pasa al nuevo): lo lleva a la asistencia de la última falta.
  private async alumnosConFaltasParaProfesores(tx?: unknown): Promise<AvisoEsperado[]> {
    const alertas = await this.alertasAbiertas("inasistencias_seguidas", tx);
    if (alertas.length === 0) return [];
    const cuentas = await this.cuentasDeProfesores(tx);
    // La fecha de la última falta de todas las alertas en una sola consulta (no una por alerta).
    const ultimas = await this.db(tx).asistencia.groupBy({
      by: ["alumnoId", "cursoId"],
      where: { alumnoId: { in: [...new Set(alertas.map((a) => a.alumnoId))] }, cursoId: { in: [...new Set(alertas.flatMap((a) => (a.cursoId ? [a.cursoId] : [])))] }, estado: "ausente", justificada: false },
      _max: { fecha: true },
    });
    const ultimaFalta = new Map(ultimas.map((u) => [`${u.alumnoId}:${u.cursoId}`, u._max.fecha]));
    const avisos: AvisoEsperado[] = [];
    for (const a of alertas) {
      const usuarioId = a.curso ? cuentas.get(a.curso.profesorId) : undefined;
      if (!usuarioId || !a.cursoId) continue;
      const ultima = ultimaFalta.get(`${a.alumnoId}:${a.cursoId}`);
      avisos.push(
        aviso({
          usuarioId,
          rol: "profesor",
          tipo: "alumno_con_faltas_profesor",
          clave: `alerta:inasistencias_seguidas:${a.alumnoId}:${a.cursoId}`,
          tono: "warning",
          texto: textoDeAlertaDeFaltas(`${a.alumno.nombre} ${a.alumno.apellido}`, a.nivel, a.curso?.nombre ?? ""),
          recurso: { tipo: "asistencia", cursoId: a.cursoId, fecha: (ultima ?? a.abiertaEn).toISOString().slice(0, 10) },
          nivel: a.nivel,
        }),
      );
    }
    return avisos;
  }

  private async alumnosEnRiesgo(tx?: unknown): Promise<AvisoEsperado[]> {
    const alertas = await this.alertasAbiertas("alumno_en_riesgo", tx);
    if (alertas.length === 0) return [];
    const staff = await this.staff(tx);
    return alertas.flatMap((a) =>
      staff.map((d) =>
        aviso({
          ...d,
          tipo: "alumno_en_riesgo",
          clave: `alerta:alumno_en_riesgo:${a.alumnoId}`,
          tono: "danger",
          texto: textoDeAlertaDeRiesgo(`${a.alumno.nombre} ${a.alumno.apellido}`),
          recurso: { tipo: "alumno", alumnoId: a.alumnoId },
          nivel: a.nivel,
        }),
      ),
    );
  }

  // Las alertas abiertas de "evaluación sin notas" con lo que hace falta para armar el aviso (el sujeto es la evaluación).
  private evaluacionesSinNotasAbiertas(tx?: unknown) {
    return this.db(tx)
      .alertaAutomatica.findMany({
        where: { regla: "evaluacion_sin_notas", resueltaEn: null, evaluacionId: { not: null } },
        include: { evaluacion: { select: { nombre: true, fecha: true } }, curso: { select: { nombre: true, profesorId: true } } },
      })
      .then((filas) => filas.flatMap(({ evaluacionId, evaluacion, cursoId, curso, ...resto }) => (evaluacionId && evaluacion && cursoId && curso ? [{ ...resto, evaluacionId, evaluacion, cursoId, curso }] : [])));
  }

  private async evaluacionesSinNotas(tx?: unknown): Promise<AvisoEsperado[]> {
    const alertas = await this.evaluacionesSinNotasAbiertas(tx);
    if (alertas.length === 0) return [];
    const staff = await this.staff(tx);
    return alertas.flatMap((a) =>
      staff.map((d) =>
        aviso({
          ...d,
          tipo: "evaluacion_sin_notas",
          clave: `alerta:evaluacion_sin_notas:${a.evaluacionId}`,
          tono: "warning",
          texto: textoDeEvaluacionSinNotas(a.evaluacion.nombre, a.curso.nombre, diaMes(a.evaluacion.fecha)),
          recurso: { tipo: "evaluacion", cursoId: a.cursoId, evaluacionId: a.evaluacionId },
          nivel: a.nivel,
        }),
      ),
    );
  }

  // Al profesor **actual** del curso (si se reasigna, el aviso pasa al nuevo).
  private async evaluacionesSinNotasParaProfesores(tx?: unknown): Promise<AvisoEsperado[]> {
    const alertas = await this.evaluacionesSinNotasAbiertas(tx);
    if (alertas.length === 0) return [];
    const cuentas = await this.cuentasDeProfesores(tx);
    return alertas.flatMap((a) => {
      const usuarioId = cuentas.get(a.curso.profesorId);
      if (!usuarioId) return [];
      return [
        aviso({
          usuarioId,
          rol: "profesor",
          tipo: "evaluacion_sin_notas_profesor",
          clave: `alerta:evaluacion_sin_notas:${a.evaluacionId}`,
          tono: "warning",
          texto: textoDeEvaluacionSinNotas(a.evaluacion.nombre, a.curso.nombre, diaMes(a.evaluacion.fecha)),
          recurso: { tipo: "evaluacion", cursoId: a.cursoId, evaluacionId: a.evaluacionId },
          nivel: a.nivel,
        }),
      ];
    });
  }

  // El ciclo activo terminó (pasó su fecha de fin) y sigue sin cerrarse: lo ve solo el administrador.
  private async cicloPorCerrar(ahora: Date, tx?: unknown): Promise<AvisoEsperado[]> {
    const ciclo = await this.db(tx).ciclo.findFirst({ where: { activo: true, bloqueado: false } });
    if (!ciclo) return [];
    if (hoyISOEnArgentina(ahora) <= calendarioDelCiclo(ciclo).fin) return [];
    const texto = `El ciclo ${ciclo.anio} terminó. Falta pasar de año: pasá a los alumnos y activá el ciclo nuevo.`;
    return (await this.staff(tx))
      .filter((d) => d.rol === "admin")
      .map((d) =>
        aviso({ ...d, tipo: "ciclo_por_cerrar", clave: `ciclo-por-cerrar:${ciclo.id}`, tono: "warning", texto, recurso: { tipo: "pase-de-anio", cicloId: ciclo.id }, nivel: 0 }),
      );
  }

  // YCloud rechazó un envío por falta de saldo: los avisos a las familias esperan en la cola hasta que se cargue. Solo el
  // administrador (es quien maneja la cuenta de YCloud).
  private async whatsappSinSaldo(tx?: unknown): Promise<AvisoEsperado[]> {
    const conf = await this.db(tx).configuracion.findUnique({ where: { id: "instituto" }, select: { whatsappSinSaldoDesde: true } });
    if (!conf?.whatsappSinSaldoDesde) return [];
    const texto = "WhatsApp se quedó sin saldo en YCloud: los avisos a las familias están en espera. Cargá saldo y salen solos.";
    return (await this.staff(tx))
      .filter((d) => d.rol === "admin")
      .map((d) => aviso({ ...d, tipo: "whatsapp_sin_saldo", clave: "whatsapp-sin-saldo", tono: "danger", texto, recurso: { tipo: "whatsapp" }, nivel: 0 }));
  }

  private async evaluacionesProximas(ahora: Date, tx?: unknown): Promise<AvisoEsperado[]> {
    const hoy = inicioDeHoyUtc(ahora);
    const evaluaciones = await this.db(tx).evaluacion.findMany({
      where: {
        fecha: { gte: hoy, lt: new Date(hoy.getTime() + (DIAS_EVALUACION_PROXIMA + 1) * DIA_MS) },
        curso: { estado: "activo", ciclo: { activo: true } },
      },
      include: { curso: { select: { nombre: true } } },
    });
    const staff = await this.staff(tx);
    return evaluaciones.flatMap((e) =>
      staff.map((d) =>
        aviso({
          ...d,
          tipo: "evaluacion_proxima",
          clave: `evaluacion-proxima:${e.id}`,
          tono: "info",
          texto: `Evaluación próxima: ${e.nombre} — ${e.curso.nombre} (${diaMes(e.fecha)})`,
          recurso: { tipo: "evaluacion", cursoId: e.cursoId, evaluacionId: e.id },
          nivel: 0,
        }),
      ),
    );
  }

  // ── Profesor ─────────────────────────────────────────────────────────────
  // Clases de los últimos 7 días (hoy incluido, solo si ya empezó) sin ninguna asistencia ese día, en días con clases del calendario.
  private async asistenciaPendiente(ahora: Date, tx?: unknown): Promise<AvisoEsperado[]> {
    const cuentas = await this.cuentasDeProfesores(tx);
    if (cuentas.size === 0) return [];
    const cursos = await this.db(tx).curso.findMany({
      where: { profesorId: { in: [...cuentas.keys()] }, estado: "activo", ciclo: { activo: true } },
      include: { horarios: true },
    });
    const cicloActivo = await this.db(tx).ciclo.findFirst({ where: { activo: true }, include: { pausas: true } });
    if (!cicloActivo) return [];
    const calendario = calendarioDelCiclo(cicloActivo, cicloActivo.pausas);
    const hoy = inicioDeHoyUtc(ahora);
    const desde = new Date(hoy.getTime() - (DIAS_ASISTENCIA - 1) * DIA_MS);
    const tomadas = await this.db(tx).asistencia.groupBy({
      by: ["cursoId", "fecha"],
      where: { cursoId: { in: cursos.map((c) => c.id) }, fecha: { gte: desde, lt: new Date(hoy.getTime() + DIA_MS) } },
    });
    const conAsistencia = new Set(tomadas.map((t) => `${t.cursoId}|${t.fecha.toISOString().slice(0, 10)}`));
    // Una clase marcada como "sin clases" (un imprevisto) no se toma: no hay nada pendiente.
    const sinDictar = await this.db(tx).claseSinDictar.findMany({
      where: { cursoId: { in: cursos.map((c) => c.id) }, fecha: { gte: desde, lt: new Date(hoy.getTime() + DIA_MS) } },
      select: { cursoId: true, fecha: true },
    });
    const sinClasesDelDia = new Set(sinDictar.map((c) => `${c.cursoId}|${c.fecha.toISOString().slice(0, 10)}`));
    const { hora, minuto } = fechaHoraEnArgentina(ahora);
    const ahoraHHMM = `${dos(hora)}:${dos(minuto)}`;

    const lista: AvisoEsperado[] = [];
    for (let atras = 0; atras < DIAS_ASISTENCIA; atras++) {
      const dia = new Date(hoy.getTime() - atras * DIA_MS);
      const fecha = dia.toISOString().slice(0, 10);
      if (motivoSinClases(fecha, calendario) !== null) continue;
      const nombreDia = DIAS_SEMANA[dia.getUTCDay()];
      for (const curso of cursos) {
        const clases = curso.horarios
          .filter((h) => h.diaSemana === nombreDia && (atras > 0 || h.horaInicio <= ahoraHHMM))
          .map((h) => h.horaInicio)
          .sort();
        if (clases.length === 0 || conAsistencia.has(`${curso.id}|${fecha}`) || sinClasesDelDia.has(`${curso.id}|${fecha}`)) continue;
        lista.push(
          aviso({
            usuarioId: cuentas.get(curso.profesorId) as string,
            rol: "profesor",
            tipo: "asistencia_pendiente",
            clave: `asistencia:${curso.id}:${fecha}`,
            tono: "warning",
            texto: atras === 0 ? `Falta tomar asistencia de ${curso.nombre} (hoy ${clases[0]})` : `Falta tomar asistencia de ${curso.nombre} del ${diaMes(dia)}`,
            recurso: { tipo: "asistencia", cursoId: curso.id, fecha },
            nivel: 0,
          }),
        );
      }
    }
    return lista;
  }

  private async notasSinPublicar(tx?: unknown): Promise<AvisoEsperado[]> {
    const cuentas = await this.cuentasDeProfesores(tx);
    const evaluaciones = await this.db(tx).evaluacion.findMany({
      where: {
        estado: "borrador",
        calificaciones: { some: {} },
        curso: { profesorId: { in: [...cuentas.keys()] }, estado: "activo", ciclo: { activo: true } },
      },
      include: { curso: { select: { nombre: true, profesorId: true } } },
    });
    return evaluaciones.map((e) =>
      aviso({
        usuarioId: cuentas.get(e.curso.profesorId) as string,
        rol: "profesor",
        tipo: "notas_sin_publicar",
        clave: `notas-sin-publicar:${e.id}`,
        tono: "info",
        texto: `"${e.nombre}" (${e.curso.nombre}) tiene notas cargadas y sigue sin publicar`,
        recurso: { tipo: "evaluacion", cursoId: e.cursoId, evaluacionId: e.id },
        nivel: 0,
      }),
    );
  }

  private async cierresSinPublicar(tx?: unknown): Promise<AvisoEsperado[]> {
    const cuentas = await this.cuentasDeProfesores(tx);
    const borradores = await this.db(tx).notaCierre.findMany({
      where: { estado: "borrador", curso: { profesorId: { in: [...cuentas.keys()] }, estado: "activo", ciclo: { activo: true } } },
      distinct: ["cursoId", "periodo"],
      select: { cursoId: true, periodo: true, curso: { select: { nombre: true, profesorId: true } } },
    });
    return borradores.map((b) =>
      aviso({
        usuarioId: cuentas.get(b.curso.profesorId) as string,
        rol: "profesor",
        tipo: "cierre_sin_publicar",
        clave: `cierre-sin-publicar:${b.cursoId}:${b.periodo}`,
        tono: "info",
        texto: `Notas de cierre de ${b.curso.nombre} (${PERIODOS[b.periodo] ?? b.periodo}) en borrador`,
        recurso: { tipo: "cierre", cursoId: b.cursoId, periodo: b.periodo },
        nivel: 0,
      }),
    );
  }

  // ── Padre ────────────────────────────────────────────────────────────────
  // Una sola fila por cuota: "por vencer" (nivel 1) y "vencida" (nivel 2) son el mismo aviso que se agrava.
  private async cuotasDePadres(ahora: Date, tx?: unknown): Promise<AvisoEsperado[]> {
    const cuentas = await this.cuentasDePadres(tx);
    const hoy = inicioDeHoyUtc(ahora);
    const cuotas = await this.db(tx).cuota.findMany({
      where: { estado: { in: ["vencida", "pendiente"] }, alumno: { estado: "activo", padreId: { in: [...cuentas.keys()] } } },
      include: { alumno: { select: { nombre: true, padreId: true } } },
    });
    const lista: AvisoEsperado[] = [];
    for (const c of cuotas) {
      const mes = `${MESES[c.mes - 1]} ${c.anio}`;
      const base = {
        usuarioId: cuentas.get(c.alumno.padreId as string) as string,
        rol: "padre" as const,
        tipo: "cuota" as const,
        clave: `cuota:${c.id}`,
        recurso: { tipo: "cuota" as const, alumnoId: c.alumnoId, cuotaId: c.id },
      };
      if (c.estado === "vencida") {
        lista.push({ ...base, tono: "danger", texto: `Cuota de ${mes} de ${c.alumno.nombre} vencida — ${formatMonto(c.montoFinal)}`, nivel: 2 });
        continue;
      }
      const dias = Math.round((c.vencimiento.getTime() - hoy.getTime()) / DIA_MS);
      if (dias >= 0 && dias <= DIAS_CUOTA_POR_VENCER) {
        lista.push({ ...base, tono: "warning", texto: `La cuota de ${mes} de ${c.alumno.nombre} vence el ${diaMes(c.vencimiento)}`, nivel: 1 });
      }
    }
    return lista;
  }

  private async documentacionDeHijos(tx?: unknown): Promise<AvisoEsperado[]> {
    const cuentas = await this.cuentasDePadres(tx);
    return (await this.documentoRepo.findFaltantes(tx))
      .filter((f) => f.padreId !== null && cuentas.has(f.padreId))
      .map((f) =>
        aviso({
          usuarioId: cuentas.get(f.padreId as string) as string,
          rol: "padre",
          tipo: "documentacion_hijo",
          clave: `documentacion:${f.alumnoId}`,
          tono: "warning",
          texto: `${f.nombre} tiene documentación pendiente`,
          recurso: { tipo: "documentacion", alumnoId: f.alumnoId },
          nivel: 0,
        }),
      );
  }

  // ── Chat ─────────────────────────────────────────────────────────────────
  // Bandeja compartida: un aviso por conversación con mensajes de la familia sin ver, para cada cuenta del instituto.
  private async mensajesDeFamilias(tx?: unknown): Promise<AvisoEsperado[]> {
    const grupos = await this.db(tx).mensaje.groupBy({ by: ["chatId"], where: { rolEmisor: "padre", vistoEn: null, eliminadoEn: null }, _count: { _all: true } });
    if (grupos.length === 0) return [];
    const chats = await this.db(tx).chat.findMany({
      where: { id: { in: grupos.map((g) => g.chatId) } },
      select: { id: true, padre: { select: { nombre: true, apellido: true } } },
    });
    const nombre = new Map(chats.map((c) => [c.id, `${c.padre.nombre} ${c.padre.apellido}`]));
    const staff = await this.staff(tx);
    return grupos.flatMap((g) =>
      staff.map((d) =>
        aviso({
          ...d,
          tipo: "mensajes_familia",
          clave: `mensajes:${g.chatId}`,
          tono: "info",
          texto: `${cantidad(g._count._all, "mensaje nuevo", "mensajes nuevos")} de ${nombre.get(g.chatId)}`,
          recurso: { tipo: "chat", chatId: g.chatId },
          nivel: g._count._all,
        }),
      ),
    );
  }

  // Un aviso para el padre de cada conversación con mensajes del instituto sin ver (solo cuentas activas).
  private async mensajesDelInstituto(tx?: unknown): Promise<AvisoEsperado[]> {
    const cuentas = await this.cuentasDePadres(tx);
    const grupos = await this.db(tx).mensaje.groupBy({
      by: ["chatId"],
      where: { rolEmisor: { in: ["admin", "secretario"] }, vistoEn: null, eliminadoEn: null, chat: { padreId: { in: [...cuentas.keys()] } } },
      _count: { _all: true },
    });
    if (grupos.length === 0) return [];
    const chats = await this.db(tx).chat.findMany({ where: { id: { in: grupos.map((g) => g.chatId) } }, select: { id: true, padreId: true } });
    const padreDe = new Map(chats.map((c) => [c.id, c.padreId]));
    return grupos.map((g) =>
      aviso({
        usuarioId: cuentas.get(padreDe.get(g.chatId) as string) as string,
        rol: "padre",
        tipo: "mensajes_instituto",
        clave: `mensajes:${g.chatId}`,
        tono: "info",
        texto: `${cantidad(g._count._all, "mensaje nuevo", "mensajes nuevos")} del instituto`,
        recurso: { tipo: "chat", chatId: g.chatId },
        nivel: g._count._all,
      }),
    );
  }

  // ── Eventos (solo publicado, solo hijos activos, solo cuentas activas) ──────
  async notasPublicadas(evaluacionId: string, alumnoIds: string[] | null, tx?: unknown): Promise<AvisoEsperado[]> {
    const e = await this.db(tx).evaluacion.findUnique({
      where: { id: evaluacionId },
      include: {
        calificaciones: {
          where: alumnoIds ? { alumnoId: { in: alumnoIds } } : undefined,
          include: { alumno: { select: { nombre: true, estado: true, padreId: true } } },
        },
      },
    });
    if (!e || e.estado !== "publicada") return [];
    const cuentas = await this.cuentasDePadres(tx);
    return e.calificaciones
      .filter((c) => c.alumno.estado === "activo" && c.alumno.padreId !== null && cuentas.has(c.alumno.padreId))
      .map((c) =>
        aviso({
          usuarioId: cuentas.get(c.alumno.padreId as string) as string,
          rol: "padre",
          tipo: "nota_publicada",
          clave: `nota:${e.id}:${c.alumnoId}`,
          tono: "info",
          texto: `Nueva nota de ${c.alumno.nombre}: ${e.nombre}`,
          recurso: { tipo: "calificaciones", alumnoId: c.alumnoId },
          nivel: 0,
        }),
      );
  }

  async cierrePublicado(notaCierreId: string, tx?: unknown): Promise<AvisoEsperado[]> {
    const n = await this.db(tx).notaCierre.findUnique({
      where: { id: notaCierreId },
      include: { alumno: { select: { nombre: true, estado: true, padreId: true } } },
    });
    if (!n || n.estado !== "publicada" || !n.publicadaEn || n.alumno.estado !== "activo" || !n.alumno.padreId) return [];
    const usuarioId = (await this.cuentasDePadres(tx)).get(n.alumno.padreId);
    if (!usuarioId) return [];
    return [
      aviso({
        usuarioId,
        rol: "padre",
        tipo: "cierre_publicado",
        // Con el momento de publicación: si vuelve a borrador y se republica, es un aviso nuevo.
        clave: `cierre:${n.id}:${n.publicadaEn.getTime()}`,
        tono: "info",
        texto: `Nota de cierre (${PERIODOS[n.periodo] ?? n.periodo}) de ${n.alumno.nombre} publicada`,
        recurso: { tipo: "calificaciones", alumnoId: n.alumnoId },
        nivel: 0,
      }),
    ];
  }

  async observacionNueva(observacionId: string, tx?: unknown): Promise<AvisoEsperado[]> {
    const o = await this.db(tx).observacion.findUnique({
      where: { id: observacionId },
      include: { alumno: { select: { nombre: true, estado: true, padreId: true } } },
    });
    if (!o || o.alumno.estado !== "activo" || !o.alumno.padreId) return [];
    const usuarioId = (await this.cuentasDePadres(tx)).get(o.alumno.padreId);
    if (!usuarioId) return [];
    return [
      aviso({
        usuarioId,
        rol: "padre",
        tipo: "observacion_nueva",
        clave: `observacion:${o.id}`,
        tono: "info",
        texto: `Nueva observación sobre ${o.alumno.nombre}`,
        recurso: { tipo: "hijo", alumnoId: o.alumnoId },
        nivel: 0,
      }),
    ];
  }

  // Meta informó algo de la cuenta de WhatsApp (por YCloud): solo lo ve el administrador. Una revisión aprobada o un baneo levantado
  // es una buena noticia (info); una restricción, una revisión rechazada, una infracción o un baneo, no (danger). Una revisión que
  // solo cambió de estado (por ejemplo, sigue pendiente) no avisa. La clave lleva el id del aviso: cada uno avisa una sola vez.
  async cuentaDeWhatsappAvisada(a: AvisoDeCuentaDeWhatsapp, tx?: unknown): Promise<AvisoEsperado[]> {
    const mensaje = textoDeAvisoDeCuenta(a);
    if (!mensaje) return [];
    return (await this.staff(tx))
      .filter((d) => d.rol === "admin")
      .map((d) => aviso({ ...d, tipo: "whatsapp_cuenta", clave: `cuenta-whatsapp:${a.avisoId}`, tono: mensaje.tono, texto: mensaje.texto, recurso: { tipo: "whatsapp" }, nivel: 0 }));
  }

  // Un aviso por alumno cuyo descuento cambió: a administración y secretaría, y al responsable si tiene cuenta activa.
  // Un alumno que ya no está activo no avisa. La clave lleva el momento: un cambio posterior vuelve a avisar.
  async descuentoCambiado(cambios: CambioDeDescuento[], ahora: Date, tx?: unknown): Promise<AvisoEsperado[]> {
    if (cambios.length === 0) return [];
    const ids = [...new Set(cambios.flatMap((c) => [c.alumnoId, ...(c.alumnoDeLaCausaId ? [c.alumnoDeLaCausaId] : [])]))];
    const alumnos = new Map(
      (await this.db(tx).alumno.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true, apellido: true, estado: true, padreId: true } })).map(
        (a) => [a.id, a],
      ),
    );
    const staff = await this.staff(tx);
    const cuentas = await this.cuentasDePadres(tx);
    const avisos: AvisoEsperado[] = [];
    for (const c of cambios) {
      const alumno = alumnos.get(c.alumnoId);
      if (!alumno || alumno.estado !== "activo") continue;
      const causa = c.alumnoDeLaCausaId ? alumnos.get(c.alumnoDeLaCausaId) : undefined;
      const datos = {
        alumno: `${alumno.nombre} ${alumno.apellido}`,
        aplica: c.aplica,
        causa: c.causa,
        alumnoDeLaCausa: causa ? `${causa.nombre} ${causa.apellido}` : null,
        esElQueSeMovio: c.alumnoId === c.alumnoDeLaCausaId,
      };
      const clave = `descuento:${c.alumnoId}:${ahora.toISOString()}`;
      const comunes = { clave, tono: "info" as const, nivel: 0 };
      for (const d of staff) {
        avisos.push(
          aviso({ ...d, ...comunes, tipo: "descuento_hermanos_instituto", texto: textoDeAvisoDeDescuento({ ...datos, destinatario: "instituto" }), recurso: { tipo: "alumno", alumnoId: c.alumnoId } }),
        );
      }
      const usuarioId = alumno.padreId ? cuentas.get(alumno.padreId) : undefined;
      if (usuarioId) {
        avisos.push(
          aviso({ usuarioId, rol: "padre", ...comunes, tipo: "descuento_hermanos", texto: textoDeAvisoDeDescuento({ ...datos, destinatario: "familia" }), recurso: { tipo: "hijo", alumnoId: c.alumnoId } }),
        );
      }
    }
    return avisos;
  }
}
