import { Button } from "@/core/components/ui/button";
import { Input } from "@/core/components/ui/input";
import { ApiError } from "@/core/lib/apiClient";
import { useSinGuardar } from "@/core/sinGuardar/sinGuardar";
import { useCampoAlDia } from "@/features/whatsapp/hooks/useCampoAlDia";
import { useActualizarAjustesDeAvisosTelegram, useAjustesDeAvisosTelegram } from "../hooks/useTelegram";

const entero = (texto: string, min: number, max: number): number | null => {
  const n = Number(texto);
  return texto.trim() !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

// Cuándo y con qué frecuencia salen los avisos por Telegram a las familias (el interruptor de cada regla está en su tarjeta).
export function AjustesDeAvisosTelegram() {
  const { data } = useAjustesDeAvisosTelegram();
  const actualizar = useActualizarAjustesDeAvisosTelegram();
  const [desde, setDesde] = useCampoAlDia(data ? String(data.horaDesde) : "9");
  const [hasta, setHasta] = useCampoAlDia(data ? String(data.horaHasta) : "20");
  const [dias, setDias] = useCampoAlDia(data ? String(data.diasEntreAvisos) : "7");

  const d = entero(desde, 0, 23);
  const h = entero(hasta, 0, 23);
  const n = entero(dias, 1, 90);
  const valido = d !== null && h !== null && n !== null && d < h;
  const cambio = data !== undefined && (desde !== String(data.horaDesde) || hasta !== String(data.horaHasta) || dias !== String(data.diasEntreAvisos));
  useSinGuardar(cambio);
  const error = actualizar.error instanceof ApiError ? actualizar.error.message : actualizar.isError ? "No se pudo guardar" : null;

  return (
    <div className="rounded-md border p-4 space-y-3" style={{ borderColor: "var(--border-hex)" }} data-seccion="ajustes-telegram">
      <div>
        <p className="text-[14px] font-semibold">Avisos por Telegram a las familias</p>
        <p className="mt-0.5 text-[12.5px] text-muted-foreground">
          Los avisos salen solo dentro de esta franja (hora de Argentina); lo que se abre fuera de ella espera a que llegue. Entre dos avisos del mismo tipo para el mismo alumno pasan al
          menos estos días.
        </p>
      </div>
      {data?.ignorarFranja && (
        <p className="rounded-sm border px-3 py-2 text-[12.5px]" style={{ borderColor: "var(--warning)", background: "var(--warning-soft)" }} data-aviso="telegram-ignora-franja">
          Modo desarrollo: este servidor manda los avisos a cualquier hora, sin mirar la franja.
        </p>
      )}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (cambio && valido && !actualizar.isPending) actualizar.mutate({ horaDesde: d as number, horaHasta: h as number, diasEntreAvisos: n as number });
        }}
      >
        <div className="space-y-1.5">
          <label className="label" htmlFor="telegram-desde">
            Desde (hora)
          </label>
          <Input id="telegram-desde" type="number" min={0} max={23} value={desde} onChange={(e) => setDesde(e.target.value)} className="tnum w-24" />
        </div>
        <div className="space-y-1.5">
          <label className="label" htmlFor="telegram-hasta">
            Hasta (hora)
          </label>
          <Input id="telegram-hasta" type="number" min={0} max={23} value={hasta} onChange={(e) => setHasta(e.target.value)} className="tnum w-24" />
        </div>
        <div className="space-y-1.5">
          <label className="label" htmlFor="telegram-dias">
            Días entre avisos
          </label>
          <Input id="telegram-dias" type="number" min={1} max={90} value={dias} onChange={(e) => setDias(e.target.value)} className="tnum w-28" />
        </div>
        <Button type="submit" disabled={!cambio || !valido || actualizar.isPending}>
          Guardar
        </Button>
      </form>
      {cambio && !valido && <p className="text-[12px] text-destructive">Las horas van de 0 a 23 y la de inicio tiene que ser anterior a la de fin; los días, de 1 a 90.</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
