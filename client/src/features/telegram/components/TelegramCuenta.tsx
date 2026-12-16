import { useEffect, useState } from "react";
import { Badge } from "@/core/components/ui/badge";
import { Button } from "@/core/components/ui/button";
import { Modal } from "@/core/components/ui/modal";
import { Panel } from "@/core/components/ui/panel";
import { ApiError } from "@/core/lib/apiClient";
import { formatFechaHora } from "@/core/lib/utils";
import { ROL_LABELS } from "@/features/auth/types";
import { useDesconectarTelegram, useEstadoTelegram, usePedirEnlaceTelegram } from "../hooks/useTelegram";
import type { EnlaceDeConexion } from "../types";

const hora = (iso: string) => new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));

// Mi cuenta → Telegram: conectar la cuenta con el bot del instituto (enlace de un solo uso que vence en 10 minutos; la conexión
// se confirma en Telegram), ver la conexión y desconectarla. Lo que pasa en el bot llega por la señal en vivo `telegram`.
export function TelegramCuenta() {
  const { data: estado, isLoading, isError } = useEstadoTelegram();
  const pedir = usePedirEnlaceTelegram();
  const desconectar = useDesconectarTelegram();
  const [enlace, setEnlace] = useState<EnlaceDeConexion | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const conexion = estado?.conexion ?? null;

  // El enlace deja de mostrarse al vencer o cuando la conexión ya se hizo.
  useEffect(() => {
    if (!enlace) return;
    if (conexion) {
      setEnlace(null);
      return;
    }
    const t = window.setTimeout(() => setEnlace(null), Math.max(0, new Date(enlace.venceEn).getTime() - Date.now()));
    return () => window.clearTimeout(t);
  }, [enlace, conexion]);

  const error = pedir.error ?? desconectar.error;

  return (
    <Panel title="Telegram" tour="cuenta.telegram">
      <div className="space-y-3 p-5" data-telegram>
        {isLoading && <p className="text-sm text-muted-foreground">Cargando…</p>}
        {isError && (
          <p role="alert" className="text-[12.5px] text-destructive">
            No se pudo cargar el estado de Telegram. Probá de nuevo en unos minutos.
          </p>
        )}
        {error && (
          <p role="alert" className="text-[12.5px] text-destructive">
            {error instanceof ApiError ? error.message : "No se pudo completar la acción"}
          </p>
        )}

        {estado && !estado.disponible && (
          <p className="text-[12.5px] text-muted-foreground" data-telegram-estado="no-disponible">
            La conexión con Telegram todavía no está disponible en el sistema.
          </p>
        )}

        {estado?.disponible && !conexion && (
          <div className="space-y-3" data-telegram-estado="sin-conectar">
            <p className="text-[12.5px] text-muted-foreground">
              Conectá tu cuenta con el bot del instituto en Telegram (@{estado.usuarioDelBot}). No se manda nada por Telegram hasta que lo
              confirmes desde ahí, y lo podés desconectar cuando quieras.
            </p>
            {!enlace && (
              <Button
                data-telegram-conectar
                disabled={pedir.isPending}
                onClick={() => pedir.mutate(undefined, { onSuccess: (e) => setEnlace(e) })}
              >
                {pedir.isPending ? "Generando enlace…" : "Conectar Telegram"}
              </Button>
            )}
            {enlace && (
              <div className="space-y-2 rounded-sm border p-3" style={{ borderColor: "var(--border-hex)" }}>
                <a
                  href={enlace.enlace}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-telegram-enlace
                  className="btn-primary inline-flex items-center px-3.5 py-2 text-[13px]"
                >
                  Abrir Telegram
                </a>
                <p className="text-[12px] text-muted-foreground">
                  Abrilo en el celular o la compu donde tengas Telegram y tocá «Iniciar» y después «Conectar». El enlace sirve una sola
                  vez y vence a las {hora(enlace.venceEn)}. No lo compartas: quien lo abra primero puede conectarse a tu cuenta.
                </p>
              </div>
            )}
          </div>
        )}

        {conexion && (
          <div className="space-y-3" data-telegram-estado="conectado">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="success">Conectado</Badge>
              {conexion.bloqueado && <Badge variant="warning">Bot bloqueado</Badge>}
            </div>
            <dl className="grid gap-3 sm:grid-cols-3">
              <div>
                <dt className="eyebrow">Telegram de</dt>
                <dd className="mt-1 text-[13.5px]">{conexion.nombre}</dd>
              </div>
              <div>
                <dt className="eyebrow">Desde</dt>
                <dd className="tnum mt-1 text-[13.5px]">{formatFechaHora(conexion.desde)}</dd>
              </div>
              {conexion.rolActivo && (
                <div>
                  <dt className="eyebrow">Trabaja como</dt>
                  <dd className="mt-1 text-[13.5px]">{ROL_LABELS[conexion.rolActivo]}</dd>
                </div>
              )}
            </dl>
            {conexion.bloqueado && (
              <p className="text-[12.5px] text-muted-foreground">
                Bloqueaste el bot en Telegram: no te va a llegar nada hasta que lo desbloquees.
              </p>
            )}
            <Button variant="danger" size="sm" data-telegram-desconectar disabled={desconectar.isPending} onClick={() => setConfirmando(true)}>
              Desconectar
            </Button>
          </div>
        )}
      </div>

      {confirmando && (
        <Modal
          title="Desconectar Telegram"
          onClose={() => setConfirmando(false)}
          footer={
            <>
              <Button variant="outline" className="flex-1" onClick={() => setConfirmando(false)}>
                Cancelar
              </Button>
              <Button
                variant="destructive"
                className="flex-1"
                data-telegram-confirmar-desconexion
                disabled={desconectar.isPending}
                onClick={() => desconectar.mutate(undefined, { onSettled: () => setConfirmando(false) })}
              >
                Desconectar
              </Button>
            </>
          }
        >
          <p className="text-[13px]">
            Este Telegram deja de estar conectado con tu cuenta y no te va a llegar nada por ahí. Para volver a conectarlo hay que pedir un
            enlace nuevo.
          </p>
        </Modal>
      )}
    </Panel>
  );
}
