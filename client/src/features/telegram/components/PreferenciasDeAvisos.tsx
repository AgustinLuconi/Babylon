import { Interruptor } from "@/core/components/ui/interruptor";
import { useFijarPreferenciaTelegram, usePreferenciasTelegram } from "../hooks/useTelegram";
import { ETIQUETA_DE_AVISO } from "../types";

// Qué avisos a la familia recibe esta cuenta por Telegram. Todos llegan salvo los que apague acá. Solo para responsables.
export function PreferenciasDeAvisos() {
  const { data: preferencias } = usePreferenciasTelegram(true);
  const fijar = useFijarPreferenciaTelegram();
  if (!preferencias) return null;
  return (
    <div className="space-y-2" data-telegram-preferencias>
      <p className="eyebrow">Avisos por Telegram</p>
      <ul className="divide-y" style={{ borderColor: "var(--border-hex)" }}>
        {preferencias.map((p) => (
          <li key={p.tipo} className="flex items-start justify-between gap-3 py-2" data-telegram-preferencia={p.tipo}>
            <div>
              <p className="text-[13px] font-medium">{ETIQUETA_DE_AVISO[p.tipo].titulo}</p>
              <p className="text-[12px] text-muted-foreground">{ETIQUETA_DE_AVISO[p.tipo].detalle}</p>
            </div>
            <Interruptor activo={p.activa} deshabilitado={fijar.isPending} etiqueta={`Recibir avisos de ${ETIQUETA_DE_AVISO[p.tipo].titulo.toLowerCase()} por Telegram`} onClick={() => fijar.mutate({ tipo: p.tipo, activa: !p.activa })} />
          </li>
        ))}
      </ul>
    </div>
  );
}
