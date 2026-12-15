import { useEffect, useRef, useState } from "react";
import { CircleHelp } from "lucide-react";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { tutorialesDelRol } from "./catalogo";
import { useTutoriales } from "./useTutoriales";

// El menú «Ayuda» de la barra superior: los tutoriales de la cuenta, según su rol. Se cierra al elegir, al tocar afuera o con Esc.
export function AyudaMenu() {
  const { usuario } = useAuth();
  const { iniciar, verBienvenida } = useTutoriales();
  const [abierto, setAbierto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const alTocarAfuera = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAbierto(false);
    };
    const alApretarTecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAbierto(false);
    };
    document.addEventListener("mousedown", alTocarAfuera);
    document.addEventListener("keydown", alApretarTecla);
    return () => {
      document.removeEventListener("mousedown", alTocarAfuera);
      document.removeEventListener("keydown", alApretarTecla);
    };
  }, [abierto]);

  if (!usuario) return null;
  const tutoriales = tutorialesDelRol(usuario.rol);
  const elegir = (accion: () => void) => {
    setAbierto(false);
    // Un instante para que el menú termine de cerrarse antes de que el tutorial lo busque todo en pantalla.
    setTimeout(accion, 50);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-label="Ayuda"
        aria-haspopup="menu"
        aria-expanded={abierto}
        data-tour="layout.ayuda"
        className="flex items-center gap-1.5 rounded px-2 py-1.5 text-[12.5px] text-muted-foreground hover:bg-muted"
      >
        <CircleHelp size={16} />
        <span className="hidden sm:inline">Ayuda</span>
      </button>
      {abierto && (
        <div
          role="menu"
          aria-label="Tutoriales"
          className="absolute right-0 top-full z-30 mt-1 w-72 max-w-[90vw] overflow-hidden rounded border bg-background shadow-lg"
          style={{ borderColor: "var(--border-hex)" }}
        >
          <p className="border-b px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground" style={{ borderColor: "var(--border-hex)" }}>
            Tutoriales paso a paso
          </p>
          <div className="max-h-[60vh] overflow-y-auto py-1">
            {tutoriales.map((t) => (
              <button key={t.id} type="button" role="menuitem" data-tutorial={t.id} onClick={() => elegir(() => iniciar(t.id))} className="block w-full px-4 py-2 text-left hover:bg-accent">
                <span className="block text-[13px] font-medium">{t.titulo}</span>
                <span className="block text-[11.5px] text-muted-foreground">{t.descripcion}</span>
              </button>
            ))}
          </div>
          <div className="border-t py-1" style={{ borderColor: "var(--border-hex)" }}>
            <button type="button" role="menuitem" data-tutorial="bienvenida" onClick={() => elegir(verBienvenida)} className="block w-full px-4 py-2 text-left text-[13px] hover:bg-accent">
              Ver la bienvenida otra vez
            </button>
          </div>
          <p className="border-t px-4 py-2 text-[11px] text-muted-foreground" style={{ borderColor: "var(--border-hex)" }}>
            Los tutoriales nunca guardan nada. Esc los cierra.
          </p>
        </div>
      )}
    </div>
  );
}
