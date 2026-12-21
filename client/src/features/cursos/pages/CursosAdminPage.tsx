import { useEffect, useMemo, useRef, useState } from "react";
import { useFiltrosDeUrl } from "@/core/hooks/useFiltrosDeUrl";
import { claseDeFila, useListaConSalidas } from "@/core/hooks/useListaConSalidas";
import { useSinGuardar } from "@/core/sinGuardar/sinGuardar";
import { useForm, useFieldArray } from "react-hook-form";
import { useQueries } from "@tanstack/react-query";
import { z } from "zod";
import { ChevronLeft, Pencil, Plus, Search, ToggleLeft, ToggleRight, Trash2, Users } from "lucide-react";
import { Button } from "@/core/components/ui/button";
import { Input } from "@/core/components/ui/input";
import { Select } from "@/core/components/ui/select";
import { Badge } from "@/core/components/ui/badge";
import { Avatar } from "@/core/components/ui/avatar";
import { Modal } from "@/core/components/ui/modal";
import { Panel } from "@/core/components/ui/panel";
import { AvisoDeCambioAjeno } from "@/core/formularios/AvisoDeCambioAjeno";
import { resolverSoloModificados } from "@/core/formularios/resolverSoloModificados";
import { useFormularioAlDia } from "@/core/formularios/useFormularioAlDia";
import { cambiosParaEnviar, hayCambios } from "@/core/lib/diferencias";
import { erroresDeCampo } from "@/core/lib/erroresDeCampo";
import { normalizarTexto } from "@/core/lib/utils";
import { textoOpcional, textoRequerido } from "@/core/lib/validacion";
import { useAlumnosDelCurso } from "@/features/cursos/hooks/useAlumnosDelCurso";
import { useInscriptosPorCurso } from "@/features/cursos/hooks/useInscriptosPorCurso";
import { useCiclos } from "@/features/ciclos/hooks/useCiclos";
import { useCuotas } from "@/features/cuotas/hooks/useCuotas";
import { estadoMasUrgente, type Cuota, type EstadoCuota } from "@/features/cuotas/types";
import { asistenciaService } from "@/features/asistencia/asistenciaService";
import { useNombresDeProfesores } from "@/features/profesores/hooks/useNombresDeProfesores";
import { useSessionStore } from "@/core/store/sessionStore";
import { useCrearCurso } from "../hooks/useCrearCurso";
import { useActualizarCurso } from "../hooks/useActualizarCurso";
import { useCursos } from "../hooks/useCursos";
import { NivelPill } from "@/features/niveles/components/NivelPill";
import { useNiveles } from "@/features/niveles/hooks/useNiveles";
import { useHorarios } from "../hooks/useHorarios";
import { erroresDeHorarios } from "../horarios";
import {
  DIA_SEMANA_LABELS,
  type Curso,
  type DiaSemana,
  type EstadoCurso,
  type ActualizarCursoInput,
  type Horario,
} from "../types";

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const cursoSchema = z.object({
  nombre: textoRequerido("El nombre", 80),
  nivelId: z.string({ error: "Elegí el nivel" }).min(1, "Elegí el nivel"),
  profesorId: z.string().min(1, "El curso debe tener un profesor asignado"),
  aula: textoOpcional(30),
  cupo: z.coerce
    .number({ error: "El cupo tiene que ser un número" })
    .int("El cupo tiene que ser un número entero")
    .min(1, "El cupo mínimo es 1")
    .max(50, "El cupo máximo es 50"),
  horarios: z
    .array(
      z.object({
        diaSemana: z.enum(["lunes", "martes", "miercoles", "jueves", "viernes", "sabado"]),
        horaInicio: z.string().regex(HORA, "Formato de hora inválido"),
        horaFin: z.string().regex(HORA, "Formato de hora inválido"),
      }),
    )
    .superRefine((horarios, ctx) => {
      for (const e of erroresDeHorarios(horarios)) ctx.addIssue({ code: "custom", path: e.campo ? [e.indice, e.campo] : [e.indice], message: e.mensaje });
    }),
});

// En zod 4, z.coerce.number() tiene tipo de entrada `unknown` (lo que tipea
// el input) y tipo de salida `number` (lo que llega a onSubmit ya coercido)
// — dos tipos distintos donde antes (zod 3) eran el mismo. El formulario usa
// el de entrada; handleSubmit entrega el de salida (tercer genérico de RHF).
type CursoFormInput = z.input<typeof cursoSchema>;
type CursoForm = z.output<typeof cursoSchema>;

// El curso tal como lo muestra el formulario de edición (para calcular qué cambió y qué cambió otra persona).
interface FormCurso extends Record<string, unknown> {
  nombre: string;
  nivelId: string;
  profesorId: string;
  aula: string;
  cupo: number;
  horarios: { diaSemana: DiaSemana; horaInicio: string; horaFin: string }[];
  estado: EstadoCurso;
}
const ETIQUETAS_CURSO: Record<keyof FormCurso, string> = {
  nombre: "nombre",
  nivelId: "nivel",
  profesorId: "profesor",
  aula: "aula",
  cupo: "cupo",
  horarios: "horarios",
  estado: "estado",
};

const CUOTA_VARIANT: Record<EstadoCuota, "success" | "warning" | "danger"> = {
  pagada: "success",
  pendiente: "warning",
  vencida: "danger",
};
const CUOTA_LABELS: Record<EstadoCuota, string> = {
  pagada: "Al día",
  pendiente: "Pendiente",
  vencida: "Vencida",
};

export default function CursosAdminPage() {
  const { data: cursos, isLoading } = useCursos();
  const { data: niveles } = useNiveles();
  // Secretaría ve la pantalla en solo lectura: sin crear, editar ni activar o desactivar (el servidor tampoco se lo permite).
  const puedeEditar = useSessionStore((s) => s.usuario?.rol) === "admin";
  // Solo id y nombre: la ficha completa del profesor es solo de administración.
  const { data: profesores } = useNombresDeProfesores();
  const { data: inscriptosPorCurso } = useInscriptosPorCurso();
  const { data: horarios } = useHorarios();
  const { data: ciclos } = useCiclos();
  const crearCurso = useCrearCurso();
  const actualizarCurso = useActualizarCurso();

  const [busqueda, setBusqueda] = useState("");
  // Nivel, profesor y ciclo en la dirección (la búsqueda por texto no). Un id que no existe vuelve a "todos".
  const { leer, escribir } = useFiltrosDeUrl();
  const nivelPedido = leer("nivel") ?? "todos";
  const filtroNivel = nivelPedido === "todos" || !niveles || niveles.some((n) => n.id === nivelPedido) ? nivelPedido : "todos";
  const setFiltroNivel = (valor: string) => escribir({ nivel: valor === "todos" ? null : valor });
  const profesorPedido = leer("profesor") ?? "todos";
  const filtroProfesor = profesorPedido === "todos" || !profesores || profesores.some((p) => p.id === profesorPedido) ? profesorPedido : "todos";
  const setFiltroProfesor = (valor: string) => escribir({ profesor: valor === "todos" ? null : valor });
  // "activo" es un centinela (no un id real): sigue al ciclo que esté
  // marcado como activo en cada momento, en vez de quedar clavado al id del
  // ciclo que estaba activo cuando se abrió la pantalla.
  const cicloPedido = leer("ciclo") ?? "activo";
  const filtroCiclo = cicloPedido === "activo" || cicloPedido === "todos" || !ciclos || ciclos.some((c) => c.id === cicloPedido) ? cicloPedido : "activo";
  const setFiltroCiclo = (valor: string) => escribir({ ciclo: valor === "activo" ? null : valor });
  const cicloActivo = ciclos?.find((c) => c.activo);
  const [modal, setModal] = useState<{ mode: "new" } | { mode: "edit"; curso: Curso } | null>(null);
  const [estadoForm, setEstadoForm] = useState<EstadoCurso>("activo");
  const [verAlumnosDe, setVerAlumnosDe] = useState<Curso | null>(null);
  const [sinCambios, setSinCambios] = useState(false);

  // Al editar solo se validan los campos que se modificaron (un dato viejo que no se toca no bloquea el guardado).
  const baseDeEdicion = useRef<Record<string, unknown> | undefined>(undefined);
  const resolver = useMemo(() => resolverSoloModificados<CursoFormInput, CursoForm>(cursoSchema, () => baseDeEdicion.current), []);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    setError,
    watch,
    formState: { errors, isDirty },
  } = useForm<CursoFormInput, unknown, CursoForm>({ resolver, defaultValues: { horarios: [] } });
  useSinGuardar(!!modal && isDirty);

  const { fields, append, remove, replace } = useFieldArray({ control, name: "horarios" });

  const nombresPorProfesor = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const profesor of profesores ?? []) mapa.set(profesor.id, `${profesor.nombre} ${profesor.apellido ?? ""}`.trim());
    return mapa;
  }, [profesores]);

  const horariosPorCurso = useMemo(() => {
    const mapa = new Map<string, Horario[]>();
    for (const h of horarios ?? []) {
      const lista = mapa.get(h.cursoId) ?? [];
      lista.push(h);
      mapa.set(h.cursoId, lista);
    }
    return mapa;
  }, [horarios]);

  // Cuántos alumnos tiene cada curso en su lista (por inscripciones).
  const alumnosPorCurso = useMemo(() => new Map(Object.entries(inscriptosPorCurso ?? {})), [inscriptosPorCurso]);

  const profesoresConCurso = useMemo(() => {
    const ids = new Set((cursos ?? []).map((c) => c.profesorId));
    return (profesores ?? []).filter((p) => ids.has(p.id));
  }, [cursos, profesores]);

  const filtrados = useMemo(() => {
    const termino = normalizarTexto(busqueda.trim());
    return (cursos ?? []).filter((c) => {
      const nombreProfesor = nombresPorProfesor.get(c.profesorId) ?? "";
      const matchTexto = !termino || normalizarTexto(`${c.nombre} ${nombreProfesor}`).includes(termino);
      const matchNivel = filtroNivel === "todos" || c.nivelId === filtroNivel;
      const matchProfesor = filtroProfesor === "todos" || c.profesorId === filtroProfesor;
      const matchCiclo =
        filtroCiclo === "todos" || c.cicloId === (filtroCiclo === "activo" ? cicloActivo?.id : filtroCiclo);
      return matchTexto && matchNivel && matchProfesor && matchCiclo;
    });
  }, [cursos, busqueda, filtroNivel, filtroProfesor, filtroCiclo, cicloActivo, nombresPorProfesor]);
  const filasCursos = useListaConSalidas(filtrados, (c) => c.id, ["cursos", "alumnos", "profesores"]);

  // El curso que se está editando, tal como lo guarda el servidor ahora (se actualiza solo si otra persona lo cambia).
  const horariosDeForm = (cursoId: string) => {
    const delCurso = horariosPorCurso.get(cursoId) ?? [];
    return delCurso.length > 0
      ? delCurso.map((h) => ({ diaSemana: h.diaSemana, horaInicio: h.horaInicio, horaFin: h.horaFin }))
      : [{ diaSemana: "lunes" as DiaSemana, horaInicio: "18:00", horaFin: "19:30" }];
  };
  const cursoEnEdicion = modal?.mode === "edit" ? cursos?.find((c) => c.id === modal.curso.id) : undefined;
  const servidorCurso = useMemo<FormCurso | undefined>(
    () =>
      cursoEnEdicion && {
        nombre: cursoEnEdicion.nombre,
        nivelId: cursoEnEdicion.nivelId,
        profesorId: cursoEnEdicion.profesorId,
        aula: cursoEnEdicion.aula ?? "",
        cupo: cursoEnEdicion.cupo,
        horarios: horariosDeForm(cursoEnEdicion.id),
        estado: cursoEnEdicion.estado,
      },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cursoEnEdicion, horariosPorCurso],
  );
  const w = watch();
  const valoresDelFormulario: FormCurso = {
    nombre: w.nombre ?? "",
    nivelId: w.nivelId ?? "",
    profesorId: w.profesorId ?? "",
    aula: w.aula ?? "",
    cupo: Number(w.cupo),
    horarios: (w.horarios ?? []).map((h) => ({ diaSemana: h.diaSemana as DiaSemana, horaInicio: h.horaInicio, horaFin: h.horaFin })),
    estado: estadoForm,
  };
  const alDia = useFormularioAlDia<FormCurso>({
    activo: modal?.mode === "edit",
    dato: "cursos",
    claveDeId: "cursoIds",
    id: cursoEnEdicion?.id ?? "",
    servidor: servidorCurso,
    etiquetas: ETIQUETAS_CURSO,
    valores: valoresDelFormulario,
    aplicar: (parcial) => {
      for (const [clave, valor] of Object.entries(parcial)) {
        if (clave === "estado") setEstadoForm(valor as EstadoCurso);
        else if (clave === "horarios") replace(valor as FormCurso["horarios"]);
        else setValue(clave as "nombre", valor as string, { shouldDirty: false });
      }
    },
  });
  const baseDelCurso = alDia.base ?? servidorCurso;
  useEffect(() => {
    baseDeEdicion.current = modal?.mode === "edit" ? baseDelCurso : undefined;
  });

  const abrirNuevo = () => {
    reset({ nombre: "", profesorId: "", aula: "", cupo: 20, horarios: [{ diaSemana: "lunes", horaInicio: "18:00", horaFin: "19:30" }] });
    setEstadoForm("activo");
    setSinCambios(false);
    setModal({ mode: "new" });
  };

  const abrirEditar = (curso: Curso) => {
    reset({
      nombre: curso.nombre,
      nivelId: curso.nivelId,
      profesorId: curso.profesorId,
      aula: curso.aula ?? "",
      cupo: curso.cupo,
      horarios: horariosDeForm(curso.id),
    });
    setEstadoForm(curso.estado);
    setSinCambios(false);
    setModal({ mode: "edit", curso });
  };

  const onSubmit = handleSubmit(async (datos) => {
    setSinCambios(false);
    try {
      if (modal?.mode === "edit") {
        // Al editar se manda solo lo que cambió (los horarios cuentan como un solo campo).
        const valores: FormCurso = {
          nombre: datos.nombre ?? "",
          nivelId: datos.nivelId,
          profesorId: datos.profesorId,
          aula: datos.aula ?? "",
          cupo: Number(datos.cupo),
          horarios: (datos.horarios ?? []).map((h) => ({ diaSemana: h.diaSemana as DiaSemana, horaInicio: h.horaInicio, horaFin: h.horaFin })),
          estado: estadoForm,
        };
        const cambios = cambiosParaEnviar(valores, baseDelCurso ?? valores, ["aula"]);
        if (!hayCambios(cambios)) {
          setSinCambios(true);
          return;
        }
        await actualizarCurso.mutateAsync({ id: modal.curso.id, datos: cambios as ActualizarCursoInput });
      } else {
        await crearCurso.mutateAsync(datos);
      }
      setModal(null);
    } catch (error) {
      // Cada error del servidor al lado de su campo.
      for (const [campo, mensaje] of Object.entries(erroresDeCampo(error).campos)) {
        if (campo in cursoSchema.shape) setError(campo as keyof CursoFormInput, { message: mensaje });
      }
    }
  });

  const toggleEstado = (curso: Curso) => {
    actualizarCurso.mutate({ id: curso.id, datos: { estado: curso.estado === "activo" ? "inactivo" : "activo" } });
  };

  const guardando = crearCurso.isPending || actualizarCurso.isPending;
  const errorGuardado = crearCurso.error ?? actualizarCurso.error;

  if (verAlumnosDe) {
    return <NominaCurso curso={verAlumnosDe} onVolver={() => setVerAlumnosDe(null)} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar curso o profesor…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="w-64 pl-7"
            />
          </div>
          <Select value={filtroCiclo} onChange={(e) => setFiltroCiclo(e.target.value)} className="w-auto">
            <option value="activo">Ciclo activo{cicloActivo ? ` (${cicloActivo.anio})` : ""}</option>
            {ciclos
              ?.filter((c) => !c.activo)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  Histórico {c.anio}
                </option>
              ))}
            <option value="todos">Todos los ciclos</option>
          </Select>
          <Select value={filtroNivel} onChange={(e) => setFiltroNivel(e.target.value)} className="w-auto">
            <option value="todos">Todos los niveles</option>
            {(niveles ?? []).map((n) => (
              <option key={n.id} value={n.id}>
                {n.nombre}
              </option>
            ))}
          </Select>
          <Select value={filtroProfesor} onChange={(e) => setFiltroProfesor(e.target.value)} className="w-auto">
            <option value="todos">Todos los profesores</option>
            {profesoresConCurso.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre} {p.apellido ?? ""}
              </option>
            ))}
          </Select>
        </div>
        {puedeEditar && (
          <Button onClick={abrirNuevo}>
            <Plus className="mr-1.5" size={14} /> Nuevo curso
          </Button>
        )}
      </div>

      <div className="card-hl hidden overflow-x-auto md:block">
        <table className="tbl">
          <thead>
            <tr>
              <th>Nombre</th>
              <th>Nivel</th>
              <th>Profesor</th>
              <th>Horarios</th>
              <th>Alumnos</th>
              <th>Estado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted-foreground">
                  Cargando cursos…
                </td>
              </tr>
            )}
            {!isLoading && filtrados.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-muted-foreground">
                  No hay cursos que coincidan con la búsqueda.
                </td>
              </tr>
            )}
            {filasCursos.map(({ item: curso, estado }) => {
              const horariosDelCurso = horariosPorCurso.get(curso.id) ?? [];
              const count = alumnosPorCurso.get(curso.id) ?? 0;
              return (
                <tr key={curso.id} className={claseDeFila(estado)}>
                  <td className="font-medium">{curso.nombre}</td>
                  <td>
                    <NivelPill nivel={curso.nivel} />
                  </td>
                  <td style={{ color: "var(--text-muted)" }}>{nombresPorProfesor.get(curso.profesorId) ?? "—"}</td>
                  <td>
                    {horariosDelCurso.length === 0 && <span className="text-muted-foreground">—</span>}
                    {horariosDelCurso.map((h) => (
                      <div key={h.id} className="tnum text-[12px]" style={{ color: "var(--text-muted)" }}>
                        {DIA_SEMANA_LABELS[h.diaSemana]} {h.horaInicio}
                      </div>
                    ))}
                  </td>
                  <td className="tnum">
                    {count}/{curso.cupo}
                  </td>
                  <td>
                    <Badge variant={curso.estado === "activo" ? "success" : "neutral"}>
                      {curso.estado === "activo" ? "Activo" : "Inactivo"}
                    </Badge>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <div className="flex items-center justify-end gap-1">
                      {puedeEditar && (
                        <button
                          className="rounded p-1.5 text-muted-foreground hover:bg-accent"
                          onClick={() => abrirEditar(curso)}
                          title="Editar"
                        >
                          <Pencil size={14} />
                        </button>
                      )}
                      <button
                        className="rounded p-1.5 text-muted-foreground hover:bg-accent"
                        onClick={() => setVerAlumnosDe(curso)}
                        title="Ver alumnos"
                      >
                        <Users size={14} />
                      </button>
                      {puedeEditar && (
                        <button
                          className="rounded p-1.5 text-muted-foreground hover:bg-accent"
                          onClick={() => toggleEstado(curso)}
                          title={curso.estado === "activo" ? "Marcar inactivo" : "Marcar activo"}
                        >
                          {curso.estado === "activo" ? <ToggleRight size={16} /> : <ToggleLeft size={16} />}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Celular: una tarjeta por curso, con sus acciones a la vista. */}
      <div className="space-y-3 md:hidden">
        {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Cargando cursos…</p>}
        {!isLoading && filtrados.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No hay cursos que coincidan con la búsqueda.</p>}
        {filasCursos.map(({ item: curso, estado }) => {
          const horariosDelCurso = horariosPorCurso.get(curso.id) ?? [];
          const count = alumnosPorCurso.get(curso.id) ?? 0;
          return (
            <div key={curso.id} className={`card-hl space-y-3 p-4 ${claseDeFila(estado)}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <p className="text-[15px] font-semibold leading-tight">{curso.nombre}</p>
                  <NivelPill nivel={curso.nivel} />
                </div>
                <Badge variant={curso.estado === "activo" ? "success" : "neutral"}>{curso.estado === "activo" ? "Activo" : "Inactivo"}</Badge>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[12.5px]">
                <div>
                  <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Profesor</dt>
                  <dd>{nombresPorProfesor.get(curso.profesorId) ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Alumnos</dt>
                  <dd className="tnum">
                    {count}/{curso.cupo}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">Horarios</dt>
                  <dd className="tnum">
                    {horariosDelCurso.length === 0
                      ? "—"
                      : horariosDelCurso.map((h) => `${DIA_SEMANA_LABELS[h.diaSemana]} ${h.horaInicio}`).join(" · ")}
                  </dd>
                </div>
              </dl>
              <div className="flex gap-2 border-t pt-3" style={{ borderColor: "var(--border-hex)" }}>
                {puedeEditar && (
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => abrirEditar(curso)}>
                    <Pencil className="mr-1.5" size={14} /> Editar
                  </Button>
                )}
                <Button variant="outline" size="sm" className="flex-1" onClick={() => setVerAlumnosDe(curso)}>
                  <Users className="mr-1.5" size={14} /> Alumnos
                </Button>
                {puedeEditar && (
                  <Button variant="outline" size="sm" className="flex-1" onClick={() => toggleEstado(curso)}>
                    {curso.estado === "activo" ? <ToggleRight className="mr-1.5" size={16} /> : <ToggleLeft className="mr-1.5" size={16} />}
                    {curso.estado === "activo" ? "Desactivar" : "Activar"}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {puedeEditar && modal && (
        <Modal
          sinGuardar={isDirty}
          title={modal.mode === "new" ? "Nuevo curso" : "Editar curso"}
          onClose={() => setModal(null)}
          footer={
            <>
              <Button variant="outline" className="flex-1" onClick={() => setModal(null)}>
                Cancelar
              </Button>
              <Button className="flex-1" disabled={guardando} onClick={onSubmit}>
                {guardando ? "Guardando…" : modal.mode === "new" ? "Crear curso" : "Guardar cambios"}
              </Button>
            </>
          }
        >
          <form className="space-y-4" noValidate>
            <AvisoDeCambioAjeno aviso={alDia.aviso} onCerrar={alDia.descartarAviso} />
            <div className="grid grid-cols-2 gap-3.5">
              <div className="col-span-2 space-y-1.5">
                <label className="label">Nombre del curso</label>
                <Input {...register("nombre")} placeholder="Ej: Teens A2 - Turno Tarde" className={alDia.resaltados.has("nombre") ? "cambio-resaltado" : undefined} />
                {errors.nombre && <p className="text-sm text-destructive">{errors.nombre.message}</p>}
              </div>
              <div className="space-y-1.5">
                <label className="label">Nivel</label>
                <Select {...register("nivelId")} defaultValue="">
                  <option value="" disabled>
                    Elegir…
                  </option>
                  {/* Solo los niveles activos; un curso que ya tiene uno desactivado lo conserva y lo sigue viendo acá. */}
                  {(niveles ?? [])
                    .filter((n) => n.activo || (modal?.mode === "edit" && n.id === modal.curso.nivelId))
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.nombre}
                        {n.activo ? "" : " (desactivado)"}
                      </option>
                    ))}
                </Select>
                {errors.nivelId && <p className="text-sm text-destructive">{errors.nivelId.message}</p>}
              </div>
              <div className="space-y-1.5">
                <label className="label">Aula</label>
                <Input {...register("aula")} placeholder="Aula 1" className={alDia.resaltados.has("aula") ? "cambio-resaltado" : undefined} />
                {errors.aula && <p className="text-sm text-destructive">{errors.aula.message}</p>}
              </div>
              <div className="space-y-1.5">
                <label className="label">Profesor asignado</label>
                <Select {...register("profesorId")} defaultValue="">
                  <option value="" disabled>
                    Elegir…
                  </option>
                  {profesores?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nombre} {p.apellido ?? ""}
                    </option>
                  ))}
                </Select>
                {errors.profesorId && <p className="text-sm text-destructive">{errors.profesorId.message}</p>}
              </div>
              <div className="space-y-1.5">
                <label className="label">Cupo máximo</label>
                <Input type="number" min={1} max={50} {...register("cupo")} className={alDia.resaltados.has("cupo") ? "cambio-resaltado" : undefined} />
                {errors.cupo && <p className="text-sm text-destructive">{errors.cupo.message}</p>}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="label">Horarios de clase</label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => append({ diaSemana: "lunes", horaInicio: "18:00", horaFin: "19:30" })}
                >
                  <Plus size={12} className="mr-1" /> Agregar
                </Button>
              </div>
              <div className="space-y-2">
                {fields.map((field, index) => (
                  <div key={field.id} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Select {...register(`horarios.${index}.diaSemana`)} defaultValue={field.diaSemana} className="flex-2">
                      {(Object.entries(DIA_SEMANA_LABELS) as [DiaSemana, string][]).map(([valor, etiqueta]) => (
                        <option key={valor} value={valor}>
                          {etiqueta}
                        </option>
                      ))}
                    </Select>
                    <Input type="time" {...register(`horarios.${index}.horaInicio`)} defaultValue={field.horaInicio} className="flex-1" />
                    <span className="text-muted-foreground">–</span>
                    <Input type="time" {...register(`horarios.${index}.horaFin`)} defaultValue={field.horaFin} className="flex-1" />
                    {fields.length > 1 && (
                      <button type="button" onClick={() => remove(index)} className="shrink-0 rounded p-1.5 text-destructive hover:bg-accent">
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  {(errors.horarios?.[index]?.horaFin?.message ?? errors.horarios?.[index]?.message) && (
                    <p className="text-sm text-destructive">{errors.horarios?.[index]?.horaFin?.message ?? errors.horarios?.[index]?.message}</p>
                  )}
                  </div>
                ))}
              </div>
            </div>

            {modal.mode === "edit" && (
              <div>
                <label className="mb-1.5 block text-[12.5px] font-medium">Estado</label>
                <div className="flex gap-2">
                  {(["activo", "inactivo"] as EstadoCurso[]).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setEstadoForm(v)}
                      className="flex-1 rounded px-3 py-2 text-[12.5px] font-medium transition-all"
                      style={{
                        border: `1px solid ${estadoForm === v ? "var(--brand)" : "var(--border-hex)"}`,
                        background: estadoForm === v ? "var(--brand-soft)" : "var(--bg)",
                        color: estadoForm === v ? "var(--brand)" : "var(--text)",
                      }}
                    >
                      {v === "activo" ? "Activo" : "Inactivo"}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {sinCambios && <p className="text-sm text-muted-foreground">No hay cambios para guardar</p>}
            {errorGuardado && erroresDeCampo(errorGuardado).general && <p className="text-sm text-destructive">{erroresDeCampo(errorGuardado).general}</p>}
          </form>
        </Modal>
      )}
    </div>
  );
}

function NominaCurso({ curso, onVolver }: { curso: Curso; onVolver: () => void }) {
  const { data: alumnosDeLaNomina } = useAlumnosDelCurso(curso.id);
  const { data: cuotas } = useCuotas();

  // La nómina sale de las inscripciones: un curso de un ciclo viejo sigue mostrando a quienes cursaron en él.
  const alumnosDelCurso = useMemo(() => alumnosDeLaNomina ?? [], [alumnosDeLaNomina]);

  const estadoCuotaPorAlumno = useMemo(() => {
    const porAlumno = new Map<string, Cuota[]>();
    for (const c of cuotas ?? []) porAlumno.set(c.alumnoId, [...(porAlumno.get(c.alumnoId) ?? []), c]);
    const mapa = new Map<string, EstadoCuota>();
    for (const [alumnoId, delAlumno] of porAlumno) {
      const estado = estadoMasUrgente(delAlumno);
      if (estado) mapa.set(alumnoId, estado);
    }
    return mapa;
  }, [cuotas]);

  const asistenciaQueries = useQueries({
    queries: alumnosDelCurso.map((a) => ({
      queryKey: ["asistencia", "alumno", a.id],
      queryFn: () => asistenciaService.listarPorAlumno(a.id),
    })),
  });

  return (
    <div className="space-y-4">
      <button onClick={onVolver} className="flex items-center gap-1.5 text-[12.5px] font-medium text-muted-foreground hover:text-foreground">
        <ChevronLeft size={14} /> Cursos <span className="text-muted-foreground">/</span> <span className="text-foreground">{curso.nombre}</span>
      </button>

      <Panel
        title={`Alumnos inscriptos — ${curso.nombre}`}
        action={
          <span className="tnum text-[12px] text-muted-foreground">
            {alumnosDelCurso.length}/{curso.cupo} alumnos
          </span>
        }
      >
        <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Alumno</th>
              <th>Cuota</th>
              <th>Asistencia</th>
            </tr>
          </thead>
          <tbody>
            {alumnosDelCurso.length === 0 && (
              <tr>
                <td colSpan={3} className="py-6 text-center text-muted-foreground">
                  Sin alumnos inscriptos
                </td>
              </tr>
            )}
            {alumnosDelCurso.map((alumno, i) => {
              const estadoCuota = estadoCuotaPorAlumno.get(alumno.id);
              const registros = asistenciaQueries[i]?.data ?? [];
              const pct = registros.length
                ? Math.round((registros.filter((r) => r.estado !== "ausente").length / registros.length) * 100)
                : null;
              return (
                <tr key={alumno.id}>
                  <td>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={`${alumno.nombre} ${alumno.apellido}`} size="xs" />
                      <span className="font-medium">
                        {alumno.nombre} {alumno.apellido}
                      </span>
                    </div>
                  </td>
                  <td>
                    {estadoCuota ? (
                      <Badge variant={CUOTA_VARIANT[estadoCuota]}>{CUOTA_LABELS[estadoCuota]}</Badge>
                    ) : (
                      <span className="text-sm text-muted-foreground">Sin cuotas</span>
                    )}
                  </td>
                  <td>
                    {pct === null ? (
                      <span className="text-sm text-muted-foreground">Sin registros</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-14 overflow-hidden rounded-full" style={{ background: "var(--bg-muted)" }}>
                          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "var(--brand)" }} />
                        </div>
                        <span className="tnum text-[12px]">{pct}%</span>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </Panel>
    </div>
  );
}
