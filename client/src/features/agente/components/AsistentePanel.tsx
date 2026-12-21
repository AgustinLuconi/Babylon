import { useEffect, useRef, useState } from "react";
import { Mic, Send, Square, SquarePen, Trash2, X } from "lucide-react";
import { bloquearScroll } from "@/core/lib/bloquearScroll";
import { cn } from "@/core/lib/utils";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useAsistente } from "../hooks/useAsistente";
import { useGrabadora } from "../hooks/useGrabadora";
import { TarjetaDePropuesta } from "./TarjetaDePropuesta";
import { MAX_MENSAJE_ASISTENTE } from "../types";

const EJEMPLOS: Record<string, string> = {
  padre: "Por ejemplo: «¿Debo alguna cuota?» o «¿Qué día tiene clase Sofía?»",
  profesor: "Por ejemplo: «¿Qué asistencia me falta tomar?» o «Llevame a Calificaciones»",
  secretario: "Por ejemplo: «¿Cuántas cuotas están vencidas este mes?» o «Abrí el legajo de Lucía Gómez»",
  admin: "Por ejemplo: «¿Cuánto se cobró este mes?» o «Llevame a Configuración»",
};

interface Props {
  abierto: boolean;
  onCerrar: () => void;
  // El asistente ofrece un tutorial guiado: se cierra el panel y arranca (lo decide el armazón, dueño de los tutoriales).
  alMostrarTutorial: (id: string) => void;
}

// Panel lateral del asistente. Está siempre montado (cerrado solo se oculta) para que la conversación no se pierda al cerrarlo
// ni al cambiar de pantalla. El texto sin enviar no cuenta como "cambios sin guardar".
export function AsistentePanel({ abierto, onCerrar, alMostrarTutorial }: Props) {
  const { usuario } = useAuth();
  const [texto, setTexto] = useState("");
  const fin = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  // En el celular el panel tapa la pantalla: al llevarte a otra, se cierra para que la veas.
  const { mensajes, enviar, nuevaConversacion, pensando, confirmarPropuesta, cancelarPropuesta, resolviendoPropuesta } = useAsistente(
    () => {
      if (window.matchMedia("(max-width: 767px)").matches) onCerrar();
    },
    alMostrarTutorial,
  );

  // Dictado: lo que se escucha va a la caja (al final, si ya había algo) y NO se envía solo: la persona lo revisa y lo manda.
  const grabadora = useGrabadora((dictado) => {
    setTexto((actual) => `${actual.trim() ? `${actual.trimEnd()} ` : ""}${dictado}`.slice(0, MAX_MENSAJE_ASISTENTE));
    enfocarAlVolver.current = true;
  });
  // La caja se vuelve a dibujar cuando termina la grabación: recién entonces se le puede dar el foco.
  const enfocarAlVolver = useRef(false);
  const reloj = `${Math.floor(grabadora.segundos / 60)}:${String(grabadora.segundos % 60).padStart(2, "0")}`;

  // El panel cerrado solo se oculta (sigue montado): cerrarlo mientras se graba descarta la grabación y apaga el micrófono.
  const { estado: estadoDeLaGrabadora, descartar: descartarGrabacion } = grabadora;
  useEffect(() => {
    if (!abierto && estadoDeLaGrabadora === "grabando") descartarGrabacion();
  }, [abierto, estadoDeLaGrabadora, descartarGrabacion]);

  useEffect(() => {
    if (grabadora.estado === "inactivo" && enfocarAlVolver.current) {
      enfocarAlVolver.current = false;
      campo.current?.focus();
    }
  }, [grabadora.estado, texto]);

  useEffect(() => {
    fin.current?.scrollIntoView({ block: "end" });
  }, [mensajes, pensando, abierto]);

  useEffect(() => {
    if (abierto) campo.current?.focus();
  }, [abierto]);

  // En el celular el panel ocupa toda la pantalla: la página de atrás no se desplaza. En una pantalla ancha es un panel lateral y la
  // página se sigue usando al lado.
  useEffect(() => {
    if (!abierto || !window.matchMedia("(max-width: 767px)").matches) return;
    return bloquearScroll();
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [abierto, onCerrar]);

  const mandar = () => {
    if (enviar(texto)) setTexto("");
  };

  return (
    <aside
      role="dialog"
      aria-label="Asistente"
      aria-hidden={!abierto}
      hidden={!abierto}
      data-asistente="panel"
      className="fixed right-0 top-0 z-40 flex h-dvh w-full max-w-[400px] flex-col border-l shadow-xl"
      style={{ background: "var(--bg)", borderColor: "var(--border-hex)" }}
    >
      <div className="flex h-[60px] shrink-0 items-center gap-2 border-b px-4" style={{ borderColor: "var(--border-hex)" }}>
        <h2 className="text-[14.5px] font-semibold">Asistente</h2>
        <div className="ml-auto flex items-center gap-1">
          <button type="button" onClick={nuevaConversacion} disabled={pensando || mensajes.length === 0} data-asistente="nueva" className="flex items-center gap-1.5 rounded px-2 py-1.5 text-[12.5px] text-muted-foreground hover:bg-muted disabled:opacity-40">
            <SquarePen size={14} /> Nueva conversación
          </button>
          <button type="button" onClick={onCerrar} aria-label="Cerrar el asistente" data-asistente="cerrar" className="rounded p-1.5 text-muted-foreground hover:bg-muted">
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4" data-asistente="hilo">
        {mensajes.length === 0 && !pensando && (
          <p className="text-[13px] text-muted-foreground" data-asistente="bienvenida">
            Hola, soy el asistente de Babylon. Te respondo con los datos del sistema y puedo llevarte a una pantalla.
            <span className="mt-2 block text-[12.5px]">{EJEMPLOS[usuario?.rol ?? "padre"]}</span>
          </p>
        )}
        {mensajes.map((m) => (
          <div key={m.id} className="space-y-2">
            <div className={cn("flex", m.autor === "usuario" ? "justify-end" : "justify-start")}>
              <div
                data-asistente={m.autor === "usuario" ? "mensaje-propio" : m.error ? "error" : "mensaje"}
                className={cn("max-w-[85%] whitespace-pre-wrap rounded-md px-3 py-2 text-[13.5px] leading-snug", m.autor === "usuario" ? "text-white" : m.error ? "border" : "bg-muted")}
                style={m.autor === "usuario" ? { background: "var(--brand)" } : m.error ? { borderColor: "var(--danger)", color: "var(--danger)", background: "var(--danger-soft)" } : undefined}
              >
                {m.texto}
              </div>
            </div>
            {m.propuesta && (
              <div className="flex justify-start">
                <TarjetaDePropuesta propuesta={m.propuesta} ocupada={resolviendoPropuesta} onConfirmar={() => confirmarPropuesta(m.propuesta!.id)} onCancelar={() => cancelarPropuesta(m.propuesta!.id)} />
              </div>
            )}
          </div>
        ))}
        {pensando && (
          <div className="flex justify-start">
            <div data-asistente="pensando" className="rounded-md bg-muted px-3 py-2 text-[13.5px] text-muted-foreground">
              Pensando…
            </div>
          </div>
        )}
        <div ref={fin} />
      </div>

      <form
        className="shrink-0 border-t p-3"
        style={{ borderColor: "var(--border-hex)" }}
        onSubmit={(e) => {
          e.preventDefault();
          mandar();
        }}
      >
        {grabadora.estado === "inactivo" ? (
          // Los dos botones se estiran a la altura de la caja de texto (dos renglones): quedan del mismo alto y alineados.
          <div className="flex items-stretch gap-2">
            <textarea
              ref={campo}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  mandar();
                }
              }}
              maxLength={MAX_MENSAJE_ASISTENTE}
              rows={2}
              placeholder="Escribí tu pregunta…"
              aria-label="Tu pregunta"
              data-asistente="campo"
              className="input h-[60px] flex-1 resize-none text-[13.5px]"
            />
            <button type="button" onClick={() => void grabadora.iniciar()} disabled={pensando} aria-label="Dictar" title="Dictar con la voz" data-asistente="dictar" className="flex w-[52px] shrink-0 items-center justify-center rounded border text-muted-foreground hover:bg-muted disabled:opacity-40" style={{ borderColor: "var(--border-hex)" }}>
              <Mic size={16} />
            </button>
            <button type="submit" disabled={pensando || texto.trim() === ""} aria-label="Enviar" data-asistente="enviar" className="btn-primary flex w-[52px] shrink-0 items-center justify-center disabled:opacity-40">
              <Send size={16} />
            </button>
          </div>
        ) : grabadora.estado === "grabando" ? (
          <div className="flex h-[60px] items-center gap-2" data-asistente="grabando">
            <span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full" style={{ background: "var(--danger)" }} aria-hidden="true" />
            <span className="text-[13px] tabular-nums" data-asistente="reloj" aria-live="off">
              Grabando {reloj}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <button type="button" onClick={grabadora.descartar} data-asistente="descartar" className="flex items-center gap-1.5 rounded px-2 py-1.5 text-[12.5px] text-muted-foreground hover:bg-muted">
                <Trash2 size={14} /> Descartar
              </button>
              <button type="button" onClick={grabadora.detener} data-asistente="detener" className="btn-primary flex items-center gap-1.5 px-3 py-1.5 text-[12.5px]">
                <Square size={13} /> Detener
              </button>
            </div>
          </div>
        ) : (
          <div className="flex h-[60px] items-center gap-2 text-[13px] text-muted-foreground" data-asistente="escuchando" role="status">
            Escuchando…
          </div>
        )}
        {grabadora.error && (
          <p className="mt-1.5 text-[12px]" data-asistente="error-de-voz" role="alert" style={{ color: "var(--danger)" }}>
            {grabadora.error}
          </p>
        )}
        <p className="mt-1.5 text-[11px] text-muted-foreground">El asistente puede equivocarse: para algo importante, confirmalo en la pantalla.</p>
      </form>
    </aside>
  );
}
