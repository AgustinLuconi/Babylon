import { useEffect, useRef, useState } from "react";
import { Send, SquarePen, X } from "lucide-react";
import { bloquearScroll } from "@/core/lib/bloquearScroll";
import { cn } from "@/core/lib/utils";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useAsistente } from "../hooks/useAsistente";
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
        <div className="flex items-end gap-2">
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
            className="input min-h-[44px] flex-1 resize-none text-[13.5px]"
          />
          <button type="submit" disabled={pensando || texto.trim() === ""} aria-label="Enviar" data-asistente="enviar" className="btn-primary flex h-[44px] w-[44px] shrink-0 items-center justify-center disabled:opacity-40">
            <Send size={16} />
          </button>
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">El asistente puede equivocarse: para algo importante, confirmalo en la pantalla.</p>
      </form>
    </aside>
  );
}
