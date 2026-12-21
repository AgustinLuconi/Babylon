import { useState } from "react";
import { Badge } from "@/core/components/ui/badge";
import { Button } from "@/core/components/ui/button";
import { Modal } from "@/core/components/ui/modal";
import { ApiError } from "@/core/lib/apiClient";
import { formatFecha, formatFechaHora } from "@/core/lib/utils";
import { useDesconectarCuentaTelegram } from "../hooks/useTelegram";
import type { ConexionTelegram } from "../types";

interface Props {
  cuentaNombre: string;
  conexion: ConexionTelegram | undefined;
}

// Usuarios → columna «Telegram» (solo el administrador): si la cuenta tiene Telegram conectado y, con confirmación,
// desconectarlo (por ejemplo, un celular perdido). Al chat le llega el aviso de que se desconectó.
export function TelegramDeCuenta({ cuentaNombre, conexion }: Props) {
  const [confirmando, setConfirmando] = useState(false);
  const desconectar = useDesconectarCuentaTelegram();

  if (!conexion) {
    return (
      <span className="text-[12px]" style={{ color: "var(--text-faint)" }} data-telegram-cuenta="sin-conectar">
        —
      </span>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-telegram-cuenta={conexion.usuarioId}>
      <span title={`Telegram de ${conexion.nombre} · conectado el ${formatFechaHora(conexion.desde)}`}>
        <Badge variant={conexion.bloqueado ? "warning" : "success"}>{conexion.bloqueado ? "Bot bloqueado" : "Conectado"}</Badge>
      </span>
      <button
        type="button"
        data-telegram-desconectar-cuenta={conexion.usuarioId}
        className="rounded px-1.5 py-0.5 text-[11.5px] text-muted-foreground underline-offset-2 hover:bg-accent hover:underline"
        aria-label={`Desconectar el Telegram de ${cuentaNombre}`}
        onClick={() => setConfirmando(true)}
      >
        Desconectar
      </button>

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
                data-telegram-confirmar-desconexion-cuenta
                disabled={desconectar.isPending}
                onClick={() => desconectar.mutate(conexion.usuarioId, { onSuccess: () => setConfirmando(false) })}
              >
                Desconectar
              </Button>
            </>
          }
        >
          <div className="space-y-2 text-[13px]">
            <p>
              La cuenta de <span className="font-medium">{cuentaNombre}</span> deja de estar conectada con el Telegram de{" "}
              <span className="font-medium">{conexion.nombre}</span> (desde el {formatFecha(conexion.desde)}). En ese chat se avisa que
              se desconectó.
            </p>
            <p className="text-muted-foreground">Para volver a conectarlo, la persona pide un enlace nuevo desde Mi cuenta.</p>
            {desconectar.isError && (
              <p role="alert" className="text-[12.5px] text-destructive">
                {desconectar.error instanceof ApiError ? desconectar.error.message : "No se pudo desconectar"}
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
