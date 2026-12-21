import { useEffect, useMemo, useState } from "react";
import { claseDeFila, useListaConSalidas } from "@/core/hooks/useListaConSalidas";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCheck, Info } from "lucide-react";
import { Badge } from "@/core/components/ui/badge";
import { Avatar } from "@/core/components/ui/avatar";
import { Button } from "@/core/components/ui/button";
import { Input } from "@/core/components/ui/input";
import { Select } from "@/core/components/ui/select";
import { ApiError } from "@/core/lib/apiClient";
import { fechaLocalISO, hoyLocalISO } from "@/core/lib/utils";
import { calendarioDelCiclo, motivoSinClases } from "@/features/ciclos/calendario";
import { motivoFueraDeHorario } from "@/features/cursos/diasDeClase";
import { useCiclos } from "@/features/ciclos/hooks/useCiclos";
import { useCursosDelCicloActivo } from "@/features/cursos/hooks/useCursosDelCicloActivo";
import { useAlumnosDelCurso } from "@/features/cursos/hooks/useAlumnosDelCurso";
import { useHorarios } from "@/features/cursos/hooks/useHorarios";
import type { DiaSemana, Horario } from "@/features/cursos/types";
import { asistenciaService } from "../asistenciaService";
import { ModalSinClases } from "../components/ModalSinClases";
import { useQuitarSinClases } from "../hooks/useQuitarSinClases";
import { useSinClasesDelCurso } from "../hooks/useSinClasesDelCurso";
import { sesionPorDefecto } from "../sesionPorDefecto";
import { useTomarAsistencia } from "../hooks/useTomarAsistencia";
import { type Asistencia, type EstadoAsistencia } from "../types";
import { useFiltrosDeUrl } from "@/core/hooks/useFiltrosDeUrl";
import { AvisosDeNomina } from "@/features/cursos/components/AvisosDeNomina";
import { useAvisosDeNomina } from "@/features/cursos/hooks/useAvisosDeNomina";
import { useCursoPerdido } from "@/features/cursos/hooks/useCursoPerdido";
import { useSinGuardar } from "@/core/sinGuardar/sinGuardar";

const DIAS_ORDEN: DiaSemana[] = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

// Últimas `cantidad` clases reales de un curso, según sus horarios semanales
// (no solo "hoy") — camina hacia atrás día por día desde hoy, incluyéndolo si
// corresponde. Igual que `pastSessionsFor` del prototipo, pero con horarios reales.
function sesionesPasadas(horarios: Horario[], cantidad: number): Date[] {
  const diasValidos = new Set(horarios.map((h) => DIAS_ORDEN.indexOf(h.diaSemana) + 1));
  if (diasValidos.size === 0) return [];
  const sesiones: Date[] = [];
  const cursor = new Date();
  cursor.setHours(0, 0, 0, 0);
  for (let i = 0; sesiones.length < cantidad && i < 400; i++) {
    if (diasValidos.has(cursor.getDay())) sesiones.push(new Date(cursor));
    cursor.setDate(cursor.getDate() - 1);
  }
  return sesiones;
}

function fmtSesionCorta(fecha: Date): string {
  const dia = new Intl.DateTimeFormat("es-AR", { weekday: "short" }).format(fecha).replace(".", "");
  return `${dia.charAt(0).toUpperCase()}${dia.slice(1)} ${fecha.getDate()}`;
}

const ESTADOS: { id: EstadoAsistencia; label: string }[] = [
  { id: "presente", label: "Presente" },
  { id: "tarde", label: "Tarde" },
  { id: "ausente", label: "Ausente" },
];

const ESTADO_BADGE: Record<EstadoAsistencia, "success" | "warning" | "danger"> = {
  presente: "success",
  tarde: "warning",
  ausente: "danger",
};

const ESTADO_COLOR: Record<EstadoAsistencia, string> = {
  presente: "var(--brand)",
  tarde: "var(--warning)",
  ausente: "var(--danger)",
};
const ESTADO_BG: Record<EstadoAsistencia, string> = {
  presente: "var(--brand-soft)",
  tarde: "var(--warning-soft)",
  ausente: "var(--danger-soft)",
};

// AAAA-MM-DD que existe en el calendario (2026-13-45 no).
function esFechaReal(texto: string): boolean {
  const fecha = new Date(`${texto}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(texto) && !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
}

export default function AsistenciaProfesorPage() {
  const queryClient = useQueryClient();
  const { data: cursos } = useCursosDelCicloActivo();
  const { data: ciclos } = useCiclos();
  const { data: horarios } = useHorarios();
  // Curso y fecha en la dirección (el aviso "Falta tomar asistencia de 3° A del 14/10" abre ese curso en ese día). Un
  // curso que no es del profesor cae en el primero propio; sin fecha, la última clase del curso.
  const { leer, escribir } = useFiltrosDeUrl();
  const cursoPedido = leer("curso");
  const cursoEsPropio = !!cursos?.some((c) => c.id === cursoPedido);
  const candidato = cursoEsPropio ? (cursoPedido as string) : cursos?.[0]?.id;
  // Si el curso abierto deja de estar a cargo del profesor, la pantalla se queda en él (con lo marcado) y avisa.
  const cursoPerdido = useCursoPerdido(cursoPedido, candidato, cursos);
  const cursoId = cursoPerdido ?? candidato;
  const setCursoId = (id: string) => escribir({ curso: id, fecha: null });

  const horariosDelCurso = useMemo(() => (horarios ?? []).filter((h) => h.cursoId === cursoId), [horarios, cursoId]);
  const sesiones = useMemo(() => sesionesPasadas(horariosDelCurso, 8), [horariosDelCurso]);
  // El calendario del ciclo del curso: un día sin clases (feriado, receso o fuera del ciclo) no admite asistencia nueva.
  const cicloDelCurso = ciclos?.find((c) => c.id === cursos?.find((curso) => curso.id === cursoId)?.cicloId);
  const calendario = useMemo(() => (cicloDelCurso ? calendarioDelCiclo(cicloDelCurso) : null), [cicloDelCurso]);
  // Sin fecha pedida abre con la última clase que cae en un día con clases (no en un feriado ni en una pausa).
  const primeraSesion = sesionPorDefecto(
    sesiones.map((d) => fechaLocalISO(d)),
    (dia) => !calendario || motivoSinClases(dia, calendario) === null,
  );
  // La fecha del enlace solo vale para el curso del enlace: si ese curso se descartó, también la fecha.
  // Sin curso en la dirección (se abrió desde el menú) la fecha vale para el curso que se muestra.
  const fechaPedida = cursoEsPropio || cursoPedido === null ? leer("fecha") : null;
  const fecha = fechaPedida && esFechaReal(fechaPedida) ? fechaPedida : (primeraSesion ?? hoyLocalISO());
  // Se escribe también el curso: si no, la fecha elegida quedaba atada a un curso que no figura en la dirección y se ignoraba.
  const setFecha = (nueva: string) => escribir({ curso: cursoId ?? null, fecha: nueva });
  // El servidor rechaza la asistencia nueva en un día sin clases; acá se avisa antes.
  // También tiene que ser un día de la semana de los horarios del curso (sin horarios cargados no se controla).
  const nombreDelCurso = cursos?.find((curso) => curso.id === cursoId)?.nombre;
  const sinClases = (calendario ? motivoSinClases(fecha, calendario) : null) ?? motivoFueraDeHorario(fecha, horariosDelCurso.map((h) => h.diaSemana), nombreDelCurso)?.replace(/\.$/, "") ?? null;

  const { data: alumnos } = useAlumnosDelCurso(cursoId);
  const filasNomina = useListaConSalidas(alumnos ?? [], (a) => a.id, ["alumnos"]);
  const { avisos, cerrar } = useAvisosDeNomina(cursoId, alumnos);
  const tomarAsistencia = useTomarAsistencia();
  // Clases que no se dieron (un imprevisto) de este curso: no cuentan como falta ni como asistencia y ese día no admite asistencia.
  const { data: sinDictar } = useSinClasesDelCurso(cursoId);
  const quitarMarca = useQuitarSinClases();
  const [marcandoSinClases, setMarcandoSinClases] = useState(false);
  const clasesSinDictar = new Set((sinDictar ?? []).map((c) => c.fecha.slice(0, 10)));
  const claseSinDictar = (sinDictar ?? []).find((c) => c.fecha.slice(0, 10) === fecha);

  const [estados, setEstados] = useState<Record<string, EstadoAsistencia>>({});
  const [minutos, setMinutos] = useState<Record<string, number>>({});
  const [motivos, setMotivos] = useState<Record<string, string>>({});
  const [justificadas, setJustificadas] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setEstados({});
    setMinutos({});
    setMotivos({});
    setJustificadas({});
    tomarAsistencia.reset();
  }, [cursoId, fecha]); // eslint-disable-line react-hooks/exhaustive-deps

  const historialQueries = useQueries({
    queries: (alumnos ?? []).map((a) => ({
      queryKey: ["asistencia", "alumno", a.id],
      queryFn: () => asistenciaService.listarPorAlumno(a.id),
    })),
  });

  const ausenciasDelMes = useMemo(() => {
    const mapa = new Map<string, number>();
    const ahora = new Date();
    (alumnos ?? []).forEach((a, i) => {
      const registros = historialQueries[i]?.data ?? [];
      const count = registros.filter((r) => {
        if (r.estado !== "ausente") return false;
        const [anio, mes] = r.fecha.slice(0, 10).split("-").map(Number);
        return anio === ahora.getFullYear() && mes === ahora.getMonth() + 1;
      }).length;
      mapa.set(a.id, count);
    });
    return mapa;
  }, [alumnos, historialQueries]);

  // Historial ya cargado (reutilizado de `ausenciasDelMes`) indexado por
  // fecha — permite prellenar la clase seleccionada con lo que ya está
  // guardado en vez de mostrar el formulario siempre en blanco.
  const registrosPorAlumnoYFecha = useMemo(() => {
    const mapa = new Map<string, Map<string, Asistencia>>();
    (alumnos ?? []).forEach((a, i) => {
      const registros = (historialQueries[i]?.data ?? []).filter((r) => r.cursoId === cursoId);
      const porFecha = new Map<string, Asistencia>();
      for (const r of registros) porFecha.set(r.fecha.slice(0, 10), r);
      mapa.set(a.id, porFecha);
    });
    return mapa;
  }, [alumnos, historialQueries, cursoId]);

  const registroExistente = (alumnoId: string) => registrosPorAlumnoYFecha.get(alumnoId)?.get(fecha);
  const estadoEfectivo = (alumnoId: string): EstadoAsistencia | undefined =>
    estados[alumnoId] ?? registroExistente(alumnoId)?.estado;
  const minutosEfectivo = (alumnoId: string): number | undefined =>
    minutos[alumnoId] ?? registroExistente(alumnoId)?.minutosRetraso;
  const motivoEfectivo = (alumnoId: string): string => motivos[alumnoId] ?? registroExistente(alumnoId)?.motivo ?? "";
  const justificadaEfectiva = (alumnoId: string): boolean => justificadas[alumnoId] ?? registroExistente(alumnoId)?.justificada ?? false;
  // Una ausencia justificada sin motivo no se puede guardar.
  const faltaMotivo = (alumnoId: string): boolean =>
    estadoEfectivo(alumnoId) === "ausente" && justificadaEfectiva(alumnoId) && motivoEfectivo(alumnoId).trim() === "";
  // Sin guardar: algo marcado distinto de lo que ya está guardado para esa fecha (después de guardar, deja de serlo). En una clase
  // marcada como "sin clases" no hay nada que guardar (la grilla ni se muestra), aunque quede algo tildado de antes.
  useSinGuardar(
    !claseSinDictar &&
      (alumnos ?? []).some((a) => {
        const guardado = registroExistente(a.id);
        return (
          (estados[a.id] !== undefined && estados[a.id] !== guardado?.estado) ||
          (minutos[a.id] !== undefined && minutos[a.id] !== guardado?.minutosRetraso) ||
          (motivos[a.id] !== undefined && motivos[a.id] !== (guardado?.motivo ?? "")) ||
          (justificadas[a.id] !== undefined && justificadas[a.id] !== (guardado?.justificada ?? false))
        );
      }),
  );

  const sesionCompleta = (d: Date) => {
    const iso = fechaLocalISO(d);
    if (!alumnos || alumnos.length === 0) return false;
    return alumnos.every((a) => registrosPorAlumnoYFecha.get(a.id)?.has(iso));
  };

  const total = alumnos?.length ?? 0;
  const marcados = alumnos?.filter((a) => estadoEfectivo(a.id) !== undefined).length ?? 0;
  const isToday = fecha === hoyLocalISO();
  // Un día sin clases no admite asistencia nueva, pero si ya hay asistencia guardada ese día se puede seguir corrigiendo (el
  // servidor lo permite): solo se bloquea el guardado cuando no hay nada cargado.
  const hayAsistenciaGuardada = (alumnos ?? []).some((a) => registroExistente(a.id) !== undefined);
  const bloqueadoPorSinClases = !!sinClases && !hayAsistenciaGuardada;
  // Se puede marcar "sin clases" una clase con clases en el calendario, que todavía no tiene asistencia guardada ni marca.
  // (Un día futuro tampoco: todavía no se sabe si la clase se da.)
  const puedeMarcarSinClases = !!cursoId && !claseSinDictar && !hayAsistenciaGuardada && !sinClases && !cursoPerdido && fecha <= hoyLocalISO();

  const setEstado = (alumnoId: string, estado: EstadoAsistencia) => {
    setEstados((actual) => ({ ...actual, [alumnoId]: estado }));
  };
  const marcarTodosPresentes = () => {
    if (!alumnos) return;
    const nuevo: Record<string, EstadoAsistencia> = {};
    for (const a of alumnos) nuevo[a.id] = "presente";
    setEstados(nuevo);
  };

  const onGuardar = () => {
    if (!alumnos || !cursoId) return;
    const registros = alumnos.map((a) => {
      const estado = estadoEfectivo(a.id) ?? "presente";
      return {
        alumnoId: a.id,
        estado,
        minutosRetraso: estado === "tarde" ? minutosEfectivo(a.id) : undefined,
        motivo: estado === "ausente" ? motivoEfectivo(a.id).trim() || undefined : undefined,
        justificada: estado === "ausente" && justificadaEfectiva(a.id) ? true : undefined,
      };
    });
    tomarAsistencia.mutate(
      { cursoId, fecha, registros },
      {
        onSuccess: () => {
          for (const a of alumnos) {
            queryClient.invalidateQueries({ queryKey: ["asistencia", "alumno", a.id] });
          }
        },
      },
    );
  };

  return (
    <div className="space-y-4 pb-24">
      <AvisosDeNomina avisos={avisos} onCerrar={cerrar} cursoPerdido={!!cursoPerdido} />
      {sinClases && (
        <div className="flex items-center gap-2 rounded-md border p-3 text-[12.5px]" style={{ borderColor: "var(--warning)", background: "var(--warning-soft)", color: "var(--warning)" }} role="alert">
          <AlertTriangle size={15} /> Ese día no hay clases: {sinClases}.{" "}
          {hayAsistenciaGuardada ? "Lo ya guardado se puede corregir, pero no cargar asistencia nueva." : "No se puede guardar asistencia."}
        </div>
      )}
      <div className="card-hl p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="eyebrow mb-1.5">{isToday ? "Tomar asistencia" : "Cargar asistencia atrasada"}</p>
            <Select
              data-tour="asistencia.curso"
              value={cursoId ?? ""}
              onChange={(e) => setCursoId(e.target.value)}
              className="w-auto border-none bg-transparent p-0 text-[17px] font-semibold"
            >
              {cursos?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Select>
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              {(() => {
                const largo = new Intl.DateTimeFormat("es-AR", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })
                  .format(new Date(`${fecha}T00:00:00`))
                  .replace(",", "");
                return largo.charAt(0).toUpperCase() + largo.slice(1);
              })()}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="num-display" style={{ fontSize: 22 }}>
              <span className="tnum">{marcados}</span>
              <span className="text-[14px] text-muted-foreground">/{total}</span>
            </p>
            <p className="eyebrow mt-1">registrados</p>
          </div>
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full" style={{ background: "var(--bg-muted)" }}>
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: total > 0 ? `${Math.round((marcados / total) * 100)}%` : "0%",
              background: marcados === total && total > 0 ? "var(--brand)" : "var(--warning-dot)",
            }}
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3">
          {/* El selector de fecha va a la izquierda: pegado al borde derecho, el calendario del navegador se corta. */}
          <div className="flex items-center gap-3">
            <p className="eyebrow">Clase</p>
            <Input data-tour="asistencia.fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="h-7 w-36 text-[12px]" />
          </div>
          {puedeMarcarSinClases && (
            <Button variant="outline" size="sm" onClick={() => setMarcandoSinClases(true)}>
              Marcar sin clases
            </Button>
          )}
        </div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
          {sesiones.map((d, i) => {
            const iso = fechaLocalISO(d);
            const active = iso === fecha;
            const hoy = iso === hoyLocalISO();
            const completa = sesionCompleta(d);
            const sinDar = clasesSinDictar.has(iso);
            return (
              <button
                key={i}
                onClick={() => setFecha(iso)}
                title={sinDar ? "Sin clases" : undefined}
                className="flex shrink-0 flex-col items-center gap-1.5 rounded px-3 py-2 transition-all"
                style={{
                  minWidth: 58,
                  border: `1px ${sinDar ? "dashed" : "solid"} ${active ? "var(--brand)" : "var(--border-hex)"}`,
                  background: active ? "var(--brand-soft)" : "var(--bg)",
                }}
              >
                <span className="text-[12px] font-medium" style={{ color: active ? "var(--brand)" : "var(--text)" }}>
                  {hoy ? "Hoy" : fmtSesionCorta(d)}
                </span>
                {sinDar ? (
                  <span className="text-[10px] font-medium leading-none" style={{ color: "var(--text-faint)" }}>
                    Sin clases
                  </span>
                ) : (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: hoy ? "var(--text-faint)" : completa ? "var(--brand-dot)" : "var(--warning-dot)" }}
                  />
                )}
              </button>
            );
          })}
        </div>
        {!isToday && (
          <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <Info size={11} />
            Estás viendo una clase anterior — podés cargarla o corregirla y guardar los cambios.
          </p>
        )}
      </div>

      {claseSinDictar && (
        <div className="card-hl p-5" data-clase-sin-dictar>
          <p className="eyebrow mb-1.5">Clase sin dar</p>
          <p className="text-[13px]">
            {claseSinDictar.motivo ? `${claseSinDictar.motivo}. ` : ""}No cuenta como falta ni como asistencia para ningún alumno.
          </p>
          <Button variant="outline" size="sm" className="mt-3" disabled={quitarMarca.isPending || !!cursoPerdido} onClick={() => cursoId && quitarMarca.mutate({ cursoId, fecha })}>
            Quitar marca
          </Button>
          {quitarMarca.isError && (
            <p className="mt-2 text-sm text-destructive">{quitarMarca.error instanceof ApiError ? quitarMarca.error.message : "No se pudo quitar la marca"}</p>
          )}
        </div>
      )}

      {!claseSinDictar && (
        <>
          <Button data-tour="asistencia.todos-presentes" variant="outline" className="w-full justify-center" onClick={marcarTodosPresentes}>
            <CheckCheck className="mr-1.5" size={15} /> Marcar todos como presentes
          </Button>

          <div data-tour="asistencia.alumnos" className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
            {filasNomina.map(({ item: alumno, estado: estadoFila }) => {
              const estado = estadoEfectivo(alumno.id);
              const ausencias = ausenciasDelMes.get(alumno.id) ?? 0;
              const hasAlert = ausencias >= 3;
              return (
                <div key={alumno.id} data-alumno={alumno.id} className={`card-hl overflow-hidden ${claseDeFila(estadoFila)}`} style={{ borderColor: hasAlert ? "var(--danger)" : undefined }}>
                  <div className="p-4">
                    <div className="mb-3 flex items-center gap-3">
                      <Avatar name={`${alumno.nombre} ${alumno.apellido}`} size="md" tone={estado === "presente" ? "brand" : "neutral"} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13.5px] font-medium">
                          {alumno.nombre} {alumno.apellido}
                        </p>
                        {hasAlert ? (
                          <p className="mt-0.5 flex items-center gap-1 text-[11.5px]" style={{ color: "var(--danger)" }}>
                            <AlertTriangle size={10} /> <span className="tnum">{ausencias}</span> ausencia{ausencias !== 1 ? "s" : ""} este mes
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[11.5px] text-muted-foreground">
                            <span className="tnum">{ausencias}</span> ausencia{ausencias !== 1 ? "s" : ""} en el mes
                          </p>
                        )}
                      </div>
                      {estado && <Badge variant={ESTADO_BADGE[estado]}>{ESTADOS.find((e) => e.id === estado)?.label}</Badge>}
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      {ESTADOS.map((st) => {
                        const active = estado === st.id;
                        return (
                          <button
                            key={st.id}
                            onClick={() => setEstado(alumno.id, st.id)}
                            aria-pressed={active}
                            className="flex items-center justify-center gap-1.5 rounded text-[12.5px] font-medium transition-all"
                            style={{
                              minHeight: 44,
                              background: active ? ESTADO_BG[st.id] : "var(--bg)",
                              color: active ? ESTADO_COLOR[st.id] : "var(--text-muted)",
                              border: `1px solid ${active ? ESTADO_COLOR[st.id] : "var(--border-hex)"}`,
                            }}
                          >
                            <span className="h-1.5 w-1.5 rounded-full" style={{ background: active ? ESTADO_COLOR[st.id] : "var(--text-faint)" }} />
                            {st.label}
                          </button>
                        );
                      })}
                    </div>

                    {estado === "tarde" && (
                      <div className="mt-3 flex items-center gap-2">
                        <label className="shrink-0 text-[12px] text-muted-foreground">Min. de retraso</label>
                        <Input
                          type="number"
                          min={1}
                          max={60}
                          value={minutosEfectivo(alumno.id) ?? ""}
                          onChange={(e) => setMinutos((actual) => ({ ...actual, [alumno.id]: Number(e.target.value) }))}
                          placeholder="ej. 15"
                          className="tnum h-8 flex-1 text-[12.5px]"
                        />
                      </div>
                    )}
                    {estado === "ausente" && (
                      <div className="mt-3 space-y-2">
                        <label className="flex items-center gap-2 text-[12.5px]">
                          <input
                            type="checkbox"
                            checked={justificadaEfectiva(alumno.id)}
                            onChange={(e) => setJustificadas((actual) => ({ ...actual, [alumno.id]: e.target.checked }))}
                          />
                          Justificada
                        </label>
                        <Input
                          value={motivoEfectivo(alumno.id)}
                          onChange={(e) => setMotivos((actual) => ({ ...actual, [alumno.id]: e.target.value }))}
                          placeholder={justificadaEfectiva(alumno.id) ? "Motivo de la ausencia (obligatorio)" : "Motivo de ausencia (opcional)"}
                          aria-invalid={faltaMotivo(alumno.id)}
                          className="h-8 text-[12.5px]"
                        />
                        {faltaMotivo(alumno.id) && <p className="text-[11.5px] text-destructive">Escribí el motivo para justificar la ausencia</p>}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {cursoId && alumnos?.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground lg:col-span-2">Este curso todavía no tiene alumnos.</p>
            )}
          </div>
        </>
      )}

      {!claseSinDictar && (
        <div
          className="fixed bottom-0 left-0 right-0 z-20 md:left-[244px]"
          style={{ background: "var(--bg)", borderTop: "1px solid var(--border-hex)", paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="px-4 pt-3 pb-3">
            {tomarAsistencia.isSuccess ? (
              <div
                className="flex items-center justify-center gap-2 rounded py-3 text-[13.5px] font-medium"
                style={{ background: "var(--brand-soft)", color: "var(--brand)", border: "1px solid var(--brand)" }}
              >
                <CheckCheck size={15} /> {isToday ? "Asistencia confirmada" : "Asistencia guardada"} · {total} alumnos
              </div>
            ) : (
              <Button
                data-tour="asistencia.guardar"
                className="w-full justify-center"
                disabled={marcados === 0 || tomarAsistencia.isPending || !cursoId || !!cursoPerdido || bloqueadoPorSinClases || (alumnos ?? []).some((a) => faltaMotivo(a.id))}
                onClick={onGuardar}
              >
                {tomarAsistencia.isPending
                  ? "Guardando…"
                  : marcados < total
                    ? `Guardar borrador (${marcados}/${total})`
                    : isToday
                      ? `Confirmar asistencia (${total}/${total})`
                      : `Guardar asistencia (${total}/${total})`}
              </Button>
            )}
            {tomarAsistencia.isError && (
              <p className="mt-2 text-center text-sm text-destructive">
                {tomarAsistencia.error instanceof ApiError
                  ? tomarAsistencia.error.message
                  : "No se pudo registrar la asistencia"}{" "}
                — no se guardó ningún registro de esta nómina para esta fecha.
              </p>
            )}
          </div>
        </div>
      )}
      {marcandoSinClases && cursoId && <ModalSinClases cursoId={cursoId} fecha={fecha} onClose={() => setMarcandoSinClases(false)} />}
    </div>
  );
}
