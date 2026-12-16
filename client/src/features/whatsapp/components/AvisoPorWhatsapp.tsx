import { Button } from "@/core/components/ui/button";
import { Input } from "@/core/components/ui/input";
import { Interruptor } from "@/core/components/ui/interruptor";
import { ApiError } from "@/core/lib/apiClient";
import { useSinGuardar } from "@/core/sinGuardar/sinGuardar";
import { useActualizarAutomatizacion } from "@/features/automatizaciones/hooks/useActualizarAutomatizacion";
import type { ReglaConEstado } from "@/features/automatizaciones/types";
import { useCampoAlDia } from "../hooks/useCampoAlDia";
import { MODO_TEXTOS, TEXTO_EN_PAUSA, type EstadoWhatsapp } from "../types";
import { EnDesarrollo } from "./EnDesarrollo";

const entero = (texto: string, minimo: number, maximo: number): number | null => {
  const n = Number(texto);
  return texto.trim() !== "" && Number.isInteger(n) && n >= minimo && n <= maximo ? n : null;
};

// El aviso por WhatsApp a la familia de una regla: interruptor, cuánto esperar para no repetir el mismo aviso, cada cuántos días
// recordar mientras siga la situación (vacío = no recordar) y cuántos recordatorios como máximo.
export function AvisoPorWhatsapp({ regla, estado }: { regla: ReglaConEstado; estado: EstadoWhatsapp | undefined }) {
  const actualizar = useActualizarAutomatizacion();
  const [dias, setDias] = useCampoAlDia(String(regla.diasEntreAvisos));
  const [recordar, setRecordar] = useCampoAlDia(regla.recordarCadaDias === null ? "" : String(regla.recordarCadaDias));
  const [maximo, setMaximo] = useCampoAlDia(String(regla.maximoDeRecordatorios));

  const diasValido = entero(dias, 1, 90);
  const recordarValido = recordar.trim() === "" ? "vacio" : entero(recordar, 2, 90);
  const maximoValido = entero(maximo, 1, 10);
  const valido = diasValido !== null && recordarValido !== null && maximoValido !== null;
  const cambio = dias !== String(regla.diasEntreAvisos) || recordar !== (regla.recordarCadaDias === null ? "" : String(regla.recordarCadaDias)) || maximo !== String(regla.maximoDeRecordatorios);
  // Con el aviso apagado el formulario no se ve: lo escrito sin guardar no cuenta (no hay nada visible que proteger).
  // En pausa (o mientras no se sabe si lo está) no se puede tocar nada: el interruptor se ve apagado porque nada sale.
  const enPausa = estado === undefined || estado.enPausa;
  const encendido = !enPausa && regla.avisarPorWhatsapp;
  useSinGuardar(encendido && cambio);

  const error = actualizar.error instanceof ApiError ? actualizar.error.message : actualizar.isError ? "No se pudo guardar" : null;

  return (
    <div className="space-y-3 rounded-md border bg-muted/30 p-3" style={{ borderColor: "var(--border-hex)" }} data-aviso-whatsapp={regla.id}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium">
            Avisar a la familia por WhatsApp
            {estado?.enPausa && <EnDesarrollo />}
          </p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {!estado ? "Cargando el estado de la conexión…" : estado.enPausa ? TEXTO_EN_PAUSA : MODO_TEXTOS[estado.modo]}
          </p>
        </div>
        <Interruptor
          activo={encendido}
          deshabilitado={enPausa || actualizar.isPending}
          titulo={estado?.enPausa ? "En desarrollo" : undefined}
          etiqueta="Avisar a la familia por WhatsApp"
          onClick={() => actualizar.mutate({ regla: regla.id, cambios: { avisarPorWhatsapp: !regla.avisarPorWhatsapp } })}
        />
      </div>
      {encendido && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!cambio || !valido || actualizar.isPending) return;
            actualizar.mutate({
              regla: regla.id,
              cambios: { diasEntreAvisos: diasValido as number, recordarCadaDias: recordarValido === "vacio" ? null : (recordarValido as number), maximoDeRecordatorios: maximoValido as number },
            });
          }}
        >
          <div className="space-y-1.5">
            <label className="label" htmlFor={`dias-${regla.id}`}>
              No repetir el aviso antes de (días)
            </label>
            <Input id={`dias-${regla.id}`} type="number" min={1} max={90} value={dias} onChange={(e) => setDias(e.target.value)} className="tnum w-28" />
          </div>
          <div className="space-y-1.5">
            <label className="label" htmlFor={`recordar-${regla.id}`}>
              Recordar cada (días; vacío = no recordar)
            </label>
            <Input id={`recordar-${regla.id}`} type="number" min={2} max={90} value={recordar} onChange={(e) => setRecordar(e.target.value)} className="tnum w-28" />
          </div>
          <div className="space-y-1.5">
            <label className="label" htmlFor={`maximo-${regla.id}`}>
              Máximo de recordatorios
            </label>
            <Input id={`maximo-${regla.id}`} type="number" min={1} max={10} value={maximo} onChange={(e) => setMaximo(e.target.value)} className="tnum w-28" />
          </div>
          <Button type="submit" disabled={!cambio || !valido || actualizar.isPending}>
            Guardar aviso
          </Button>
        </form>
      )}
      {encendido && cambio && !valido && (
        <p className="text-[12px] text-destructive">
          Los días entre avisos van de 1 a 90 (entre 1 y 90), los días entre recordatorios de 2 a 90 (o vacío para no recordar) y el máximo de 1 a 10.
        </p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
