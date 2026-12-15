import { Panel } from "@/core/components/ui/panel";
import { formatCelular, formatFecha } from "@/core/lib/utils";
import { VINCULO_LABELS } from "@/features/padres/types";
import type { HijoConCurso } from "../types";

// Los datos personales de un alumno tal como los tiene el instituto, para que la familia los consulte (solo lectura: para
// corregirlos se escribe a la administración). El asistente nunca los manda al modelo: lleva a esta pantalla.
export function DatosPersonales({ alumno, propio }: { alumno: HijoConCurso; propio: boolean }) {
  const filas: [string, string | undefined][] = [
    ["Nombre y apellido", `${alumno.nombre} ${alumno.apellido}`],
    ["DNI", alumno.dni],
    ["Fecha de nacimiento", alumno.fechaNacimiento ? formatFecha(alumno.fechaNacimiento) : undefined],
    ["Domicilio", alumno.direccion],
    ["Teléfono", alumno.telefono ? formatCelular(alumno.telefono) : undefined],
    ["Email", alumno.email],
    ["Observaciones médicas", alumno.observacionesMedicas],
    ["Vínculo con el responsable", alumno.vinculoResponsable ? VINCULO_LABELS[alumno.vinculoResponsable] : undefined],
    ["Curso", alumno.cursoNombre ?? undefined],
    ["Fecha de inscripción", formatFecha(alumno.fechaInscripcion)],
  ];
  return (
    <Panel title={propio ? "Mis datos" : `Datos de ${alumno.nombre}`} tour="familia.datos">
      <dl className="grid grid-cols-1 gap-x-10 px-5 py-2 md:grid-cols-2" data-datos-personales>
        {filas.map(([etiqueta, valor]) => (
          <div key={etiqueta} className="border-b py-3" style={{ borderColor: "var(--border-hex)" }}>
            <dt className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">{etiqueta}</dt>
            <dd className={`mt-1 text-[13.5px] ${valor ? "" : "text-muted-foreground"}`}>{valor || "Sin cargar"}</dd>
          </div>
        ))}
      </dl>
      <p className="px-5 pb-4 pt-2 text-[12.5px] text-muted-foreground">
        Si algún dato está mal o falta, escribile a la administración desde Mensajes.
      </p>
    </Panel>
  );
}
