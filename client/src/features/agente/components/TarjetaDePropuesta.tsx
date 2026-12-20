import { Check, Clock } from "lucide-react";
import { Button } from "@/core/components/ui/button";
import type { PropuestaDelAsistente } from "../types";

interface Props {
  propuesta: PropuestaDelAsistente;
  ocupada: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });

// Lo que el asistente propone hacer: el resumen lo armó el servidor y lo que se ejecuta es exactamente esto. Nada se hace hasta tocar
// «Confirmar»; al resolverse la tarjeta muestra el resultado y queda sin botones.
export function TarjetaDePropuesta({ propuesta, ocupada, onConfirmar, onCancelar }: Props) {
  const pendiente = propuesta.estado === "pendiente";
  return (
    <div className="card-hl w-full max-w-[92%] p-3" data-asistente="propuesta" data-estado={propuesta.estado}>
      <p className="whitespace-pre-wrap break-words text-[13.5px] leading-snug">{propuesta.resumen}</p>
      {pendiente ? (
        <>
          <p className="mt-2 flex items-center gap-1 text-[11.5px] text-muted-foreground">
            <Clock size={12} /> Podés confirmarlo hasta las {hora(propuesta.venceEn)}
          </p>
          <div className="mt-2.5 flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onCancelar} disabled={ocupada} data-asistente="propuesta-cancelar">
              Cancelar
            </Button>
            <Button type="button" size="sm" onClick={onConfirmar} disabled={ocupada} data-asistente="propuesta-confirmar">
              Confirmar
            </Button>
          </div>
        </>
      ) : (
        <p className="mt-2 flex items-center gap-1 text-[12.5px] font-medium" data-asistente="propuesta-resultado" style={{ color: propuesta.estado === "confirmada" ? "var(--success)" : "var(--text-muted)" }}>
          {propuesta.estado === "confirmada" && <Check size={14} />}
          {propuesta.estado === "vencida" ? "Venció. Si todavía querés hacerlo, pedímelo de nuevo." : (propuesta.texto ?? "")}
        </p>
      )}
    </div>
  );
}
