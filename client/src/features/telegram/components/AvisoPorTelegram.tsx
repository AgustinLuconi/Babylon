import { Interruptor } from "@/core/components/ui/interruptor";
import { ApiError } from "@/core/lib/apiClient";
import { useActualizarAutomatizacion } from "@/features/automatizaciones/hooks/useActualizarAutomatizacion";
import type { ReglaConEstado } from "@/features/automatizaciones/types";
import { useEstadoTelegram } from "../hooks/useTelegram";

// El aviso por Telegram a la familia de una regla: un solo interruptor. Le llega solo a un responsable con cuenta y Telegram
// conectado, que además puede apagar cada tipo de aviso desde Mi cuenta. Nace apagado y no es retroactivo.
export function AvisoPorTelegram({ regla }: { regla: ReglaConEstado }) {
  const actualizar = useActualizarAutomatizacion();
  const { data: estado } = useEstadoTelegram();
  const disponible = estado?.disponible === true;
  const error = actualizar.error instanceof ApiError ? actualizar.error.message : actualizar.isError ? "No se pudo guardar" : null;
  return (
    <div className="space-y-2 rounded-md border bg-muted/30 p-3" style={{ borderColor: "var(--border-hex)" }} data-aviso-telegram={regla.id}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-medium">Avisar a la familia por Telegram</p>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            {disponible
              ? "Le llega solo al responsable que tiene cuenta y conectó su Telegram, y puede apagarlo desde Mi cuenta. Los avisos que ya estaban abiertos no se mandan."
              : "El bot todavía no está configurado en el sistema."}
          </p>
        </div>
        <Interruptor
          activo={regla.avisarPorTelegram}
          deshabilitado={!disponible || actualizar.isPending}
          etiqueta="Avisar a la familia por Telegram"
          onClick={() => actualizar.mutate({ regla: regla.id, cambios: { avisarPorTelegram: !regla.avisarPorTelegram } })}
        />
      </div>
      {error && <p className="text-[12px] text-destructive">{error}</p>}
    </div>
  );
}
