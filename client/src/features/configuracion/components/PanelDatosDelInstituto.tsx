import { useState } from "react";
import { Button } from "@/core/components/ui/button";
import { Input } from "@/core/components/ui/input";
import { Panel } from "@/core/components/ui/panel";
import { ApiError } from "@/core/lib/apiClient";
import { cambiosParaEnviar, hayCambios } from "@/core/lib/diferencias";
import { useSinGuardar } from "@/core/sinGuardar/sinGuardar";
import { useActualizarConfiguracion } from "../hooks/useActualizarConfiguracion";
import { useConfiguracion } from "../hooks/useConfiguracion";
import type { ActualizarConfiguracionInput, Configuracion } from "../types";

const CAMPOS = [
  { clave: "institutoDireccion", etiqueta: "Dirección", placeholder: "Calle 123, Ciudad", type: "text" },
  { clave: "institutoTelefono", etiqueta: "Teléfono", placeholder: "351 555-1234", type: "text" },
  { clave: "institutoHorario", etiqueta: "Horario de atención", placeholder: "Lunes a viernes de 9 a 20", type: "text" },
  { clave: "institutoEmail", etiqueta: "Email", placeholder: "info@instituto.com", type: "email" },
] as const;
type Clave = (typeof CAMPOS)[number]["clave"];
type Valores = Record<Clave, string>;

const desde = (c?: Configuracion): Valores => ({
  institutoDireccion: c?.institutoDireccion ?? "",
  institutoTelefono: c?.institutoTelefono ?? "",
  institutoHorario: c?.institutoHorario ?? "",
  institutoEmail: c?.institutoEmail ?? "",
});

// Datos de contacto del instituto: son lo que el asistente de IA contesta ("¿dónde queda?", "¿a qué hora atienden?").
// Un campo vacío se guarda como "sin dato" y el asistente dice que no lo tiene.
export function PanelDatosDelInstituto() {
  const { data: configuracion } = useConfiguracion();
  const actualizar = useActualizarConfiguracion();
  const guardados = desde(configuracion);
  const [editados, setEditados] = useState<Partial<Valores>>({});
  const [guardado, setGuardado] = useState(false);

  // Lo que se muestra: lo editado a mano o, si no se tocó, lo último guardado (así un cambio ajeno se refleja solo).
  const valores: Valores = { ...guardados, ...editados };
  const cambios = cambiosParaEnviar(valores, guardados, CAMPOS.map((c) => c.clave));
  useSinGuardar(hayCambios(cambios));

  const onGuardar = () => {
    actualizar.mutate(cambios as ActualizarConfiguracionInput, {
      onSuccess: () => {
        setEditados({});
        setGuardado(true);
      },
    });
  };

  return (
    <Panel title="Datos del instituto">
      <div className="space-y-3 p-5">
        <p className="text-[12.5px] text-muted-foreground">
          Es lo que el asistente le contesta a quien pregunta por el instituto (dirección, teléfono, horario y email). Si dejás un campo vacío,
          el asistente dice que no tiene ese dato.
        </p>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (hayCambios(cambios)) onGuardar();
          }}
        >
          {CAMPOS.map(({ clave, etiqueta, placeholder, type }) => (
            <div key={clave} className="space-y-1">
              <label className="label" htmlFor={clave}>
                {etiqueta}
              </label>
              <Input
                id={clave}
                type={type}
                value={valores[clave]}
                placeholder={placeholder}
                onChange={(e) => {
                  setEditados((prev) => ({ ...prev, [clave]: e.target.value }));
                  setGuardado(false);
                }}
              />
            </div>
          ))}
          <div className="flex items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={!hayCambios(cambios) || actualizar.isPending}>
              {actualizar.isPending ? "Guardando…" : "Guardar"}
            </Button>
            {guardado && !hayCambios(cambios) && (
              <span className="text-[12.5px]" style={{ color: "var(--brand)" }}>
                Guardado
              </span>
            )}
          </div>
        </form>
        {actualizar.isError && (
          <p className="text-sm text-destructive">
            {actualizar.error instanceof ApiError ? actualizar.error.message : "No se pudieron guardar los datos"}
          </p>
        )}
      </div>
    </Panel>
  );
}
