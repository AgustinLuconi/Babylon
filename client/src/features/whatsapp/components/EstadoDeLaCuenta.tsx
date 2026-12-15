import { formatFechaHora } from "@/core/lib/utils";
import { useEstadoWhatsapp } from "../hooks/useEstadoWhatsapp";
import { BANEO_LABELS, DECISION_LABELS, REVISION_LABELS, RESTRICCION_LABELS } from "../types";

const etiqueta = (tabla: Record<string, string>, clave: string) => tabla[clave] ?? clave;

function Dato({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="min-w-[180px]">
      <p className="text-[10.5px] uppercase tracking-wide text-muted-foreground">{titulo}</p>
      <div className="mt-0.5 text-[13px]">{children}</div>
    </div>
  );
}

// Lo último que se sabe de la cuenta de WhatsApp (revisión de Meta, restricciones, baneo), según los avisos que manda YCloud. Si
// nunca llegó un aviso no se afirma nada: el sistema no consulta a Meta, solo se entera cuando YCloud se lo cuenta.
export function EstadoDeLaCuenta() {
  const { data: estado } = useEstadoWhatsapp();
  const cuenta = estado?.cuenta;
  if (!cuenta) return null;
  const { revision, restricciones, violacion, baneo, avisos } = cuenta;
  const vigentes = restricciones.filter((r) => r.vigente);

  return (
    <div className="rounded-md border p-4" style={{ borderColor: "var(--border-hex)" }} data-seccion="cuenta-whatsapp">
      <p className="text-[14px] font-semibold">Cuenta de WhatsApp</p>
      <p className="mt-0.5 text-[12.5px] text-muted-foreground">
        Lo último que informó YCloud sobre la cuenta. El sistema no consulta a Meta: solo se entera cuando YCloud avisa un cambio.
      </p>
      {cuenta.ultimoAvisoEn === null ? (
        <p className="mt-3 text-[12.5px] text-muted-foreground" data-estado="sin-avisos">
          Todavía no llegó ningún aviso sobre la cuenta, así que no se sabe su estado de revisión. Se ve en la consola de YCloud.
        </p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap gap-x-8 gap-y-3">
            <Dato titulo="Revisión de la cuenta">
              {revision.estado ? <strong data-campo="revision">{etiqueta(REVISION_LABELS, revision.estado)}</strong> : "Sin datos"}
              {revision.decision && <span className="text-muted-foreground"> · decisión: {etiqueta(DECISION_LABELS, revision.decision)}</span>}
              {revision.desde && <span className="block text-[11.5px] text-muted-foreground">desde el {formatFechaHora(revision.desde)}</span>}
            </Dato>
            <Dato titulo="Restricciones">
              {vigentes.length === 0 ? (
                <span data-campo="restricciones">Ninguna informada</span>
              ) : (
                <ul className="space-y-0.5" data-campo="restricciones">
                  {vigentes.map((r) => (
                    <li key={r.tipo}>
                      {etiqueta(RESTRICCION_LABELS, r.tipo)}
                      <span className="text-muted-foreground"> · {r.vence ? `hasta el ${formatFechaHora(r.vence)}` : "sin fecha de fin informada"}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Dato>
            <Dato titulo="Infracción informada">{violacion ?? "Ninguna"}</Dato>
            <Dato titulo="Baneo">
              {baneo ? (
                <>
                  {etiqueta(BANEO_LABELS, baneo.estado)}
                  {baneo.fecha && <span className="text-muted-foreground"> · {baneo.fecha}</span>}
                </>
              ) : (
                "Ninguno informado"
              )}
            </Dato>
          </div>
          <details className="mt-3 text-[12.5px]">
            <summary className="cursor-pointer text-muted-foreground">Últimos avisos ({avisos.length})</summary>
            <ul className="mt-2 space-y-1">
              {avisos.map((a) => (
                <li key={a.id}>
                  <span className="tnum text-muted-foreground">{formatFechaHora(a.momento)}</span> · {a.evento ?? "Revisión de la cuenta"}
                  {a.resumen && <span className="text-muted-foreground"> · {a.resumen}</span>}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
