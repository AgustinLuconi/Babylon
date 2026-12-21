import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/core/components/ui/button";
import { Input } from "@/core/components/ui/input";
import { ApiError } from "@/core/lib/apiClient";
import { formatFechaHora } from "@/core/lib/utils";
import { useSinGuardar } from "@/core/sinGuardar/sinGuardar";
import { useActualizarHorarioWhatsapp } from "../hooks/useActualizarHorarioWhatsapp";
import { useCampoAlDia } from "../hooks/useCampoAlDia";
import { useEnviosWhatsapp } from "../hooks/useEnviosWhatsapp";
import { useEstadoWhatsapp } from "../hooks/useEstadoWhatsapp";
import { ESTADO_LABELS, formatearCosto, REGLA_LABELS, TEXTO_EN_PAUSA, type EnvioDeWhatsapp, type GastoDelMes } from "../types";
import { EnDesarrollo } from "./EnDesarrollo";

const hora = (texto: string): number | null => {
  const n = Number(texto);
  return texto.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 23 ? n : null;
};

// Cada mensaje se cobra: cuántos salieron este mes y lo que costaron según YCloud. Los avisos de hermanos van en un mismo mensaje.
function GastoDelMesActual({ mes }: { mes: GastoDelMes }) {
  const costo = mes.costos.length === 0 ? "—" : mes.costos.map((c) => formatearCosto(c.total, c.moneda)).join(" + ");
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-1 rounded-sm border px-3 py-2 text-[12.5px]" style={{ borderColor: "var(--border-hex)" }} data-seccion="gasto-whatsapp">
      <span>
        Este mes: <strong className="tnum">{mes.mensajes}</strong> {mes.mensajes === 1 ? "mensaje" : "mensajes"}
        {mes.avisos !== mes.mensajes && <span className="text-muted-foreground"> ({mes.avisos} avisos: los de hermanos van juntos)</span>}
      </span>
      <span>
        Costo según YCloud: <strong className="tnum">{costo}</strong>
        {mes.sinPrecio > 0 && <span className="text-muted-foreground"> · {mes.sinPrecio} todavía sin precio</span>}
      </span>
    </div>
  );
}

function costoDelEnvio(e: EnvioDeWhatsapp): string {
  if (e.agrupado) return "En el mensaje de un hermano";
  return e.precio !== null && e.moneda ? formatearCosto(e.precio, e.moneda) : "—";
}

// Horario de envío (hora de Argentina) y la lista de los envíos recientes, los más nuevos primero.
export function EnviosDeWhatsapp() {
  const [pagina, setPagina] = useState(1);
  const { data: estado } = useEstadoWhatsapp();
  const { data, isLoading, isError } = useEnviosWhatsapp(pagina);
  const actualizar = useActualizarHorarioWhatsapp();
  const [desde, setDesde] = useCampoAlDia(estado ? String(estado.horaDesde) : "9");
  const [hasta, setHasta] = useCampoAlDia(estado ? String(estado.horaHasta) : "20");

  const d = hora(desde);
  const h = hora(hasta);
  const ordenado = d !== null && h !== null && d < h;
  const cambio = estado !== undefined && (desde !== String(estado.horaDesde) || hasta !== String(estado.horaHasta));
  useSinGuardar(cambio);
  const totalPaginas = data ? Math.max(1, Math.ceil(data.total / data.porPagina)) : 1;
  const error = actualizar.error instanceof ApiError ? actualizar.error.message : actualizar.isError ? "No se pudo guardar" : null;

  return (
    <div className="rounded-md border" style={{ borderColor: "var(--border-hex)" }} data-seccion="envios-whatsapp">
      <div className="space-y-3 p-4">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold">
            Envíos de WhatsApp
            {estado?.enPausa && <EnDesarrollo />}
          </p>
          {estado?.enPausa && <p className="mt-0.5 text-[12.5px] text-muted-foreground">{TEXTO_EN_PAUSA}</p>}
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            Los mensajes a las familias salen solo dentro de este horario (hora de Argentina); lo que se abre fuera de horario espera a que llegue.
          </p>
        </div>
        {estado && <GastoDelMesActual mes={estado.mes} />}
        {estado?.sinSaldoDesde && (
          <p className="rounded-sm border px-3 py-2 text-[12.5px]" style={{ borderColor: "var(--danger)", color: "var(--danger)", background: "var(--danger-soft)" }} data-aviso="whatsapp-sin-saldo">
            Sin saldo en YCloud desde el {formatFechaHora(estado.sinSaldoDesde)}: los avisos esperan en la cola y salen solos cuando se cargue saldo.
          </p>
        )}
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (cambio && ordenado && !actualizar.isPending) actualizar.mutate({ horaDesde: d as number, horaHasta: h as number });
          }}
        >
          <div className="space-y-1.5">
            <label className="label" htmlFor="whatsapp-desde">
              Desde (hora)
            </label>
            <Input id="whatsapp-desde" type="number" min={0} max={23} value={desde} onChange={(e) => setDesde(e.target.value)} className="tnum w-24" />
          </div>
          <div className="space-y-1.5">
            <label className="label" htmlFor="whatsapp-hasta">
              Hasta (hora)
            </label>
            <Input id="whatsapp-hasta" type="number" min={0} max={23} value={hasta} onChange={(e) => setHasta(e.target.value)} className="tnum w-24" />
          </div>
          <Button type="submit" disabled={!cambio || !ordenado || actualizar.isPending}>
            Guardar horario
          </Button>
        </form>
        {cambio && !ordenado && <p className="text-[12px] text-destructive">Las horas van de 0 a 23 y la de inicio tiene que ser anterior a la de fin.</p>}
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
      <div className="border-t" style={{ borderColor: "var(--border-hex)" }}>
        {isLoading && <p className="p-4 text-sm text-muted-foreground">Cargando…</p>}
        {isError && <p className="p-4 text-sm text-destructive">No se pudo cargar la lista de envíos</p>}
        {data && data.total === 0 && <p className="p-4 text-sm text-muted-foreground">Todavía no hubo envíos.</p>}
        {data && data.total > 0 && (
          <>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Alumno</th>
                    <th>Responsable</th>
                    <th>Regla</th>
                    <th>Mensaje</th>
                    <th>Estado</th>
                    <th>Teléfono</th>
                    <th>Costo</th>
                    <th>Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {data.envios.map((e) => (
                    <tr key={e.id}>
                      <td className="tnum">{formatFechaHora(e.creadoEn)}</td>
                      <td>{e.alumnoNombre ?? "—"}</td>
                      <td>{e.responsableNombre ?? "—"}</td>
                      <td>{REGLA_LABELS[e.regla]}</td>
                      <td>{e.numero === 0 ? "Aviso" : `Recordatorio ${e.numero}`}</td>
                      <td>{e.registrado ? "Registrado (no se envió)" : ESTADO_LABELS[e.estado]}</td>
                      <td className="tnum">{e.telefonoFinal ? `…${e.telefonoFinal}` : "—"}</td>
                      <td className="tnum">{costoDelEnvio(e)}</td>
                      <td>{e.detalle ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {totalPaginas > 1 && (
              <div className="flex items-center justify-between gap-2 border-t px-4 py-3 text-[12px] text-muted-foreground" style={{ borderColor: "var(--border-hex)" }}>
                <span>
                  Página {pagina} de {totalPaginas} · {data.total} envíos
                </span>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={pagina === 1} onClick={() => setPagina(pagina - 1)}>
                    Anterior
                  </Button>
                  <Button variant="outline" size="sm" disabled={pagina === totalPaginas} onClick={() => setPagina(pagina + 1)}>
                    Siguiente
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
        <p className="border-t px-4 py-3 text-[12px] text-muted-foreground" style={{ borderColor: "var(--border-hex)" }}>
          Nunca se muestra el teléfono completo. Si dos hermanos están en alerta a la vez, la familia recibe un solo mensaje con los dos. Un envío "Omitido" no salió porque la alerta ya se había cerrado, estaba fuera de las pruebas o los recordatorios
          se desactivaron. <Link to="/notificaciones" className="underline">Ver los avisos del equipo</Link>.
        </p>
      </div>
    </div>
  );
}
