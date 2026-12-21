import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search, X } from "lucide-react";
import { Avatar } from "@/core/components/ui/avatar";
import { formatDni, normalizarTexto } from "@/core/lib/utils";
import { useAlumnos } from "@/features/alumnos/hooks/useAlumnos";

export function GlobalSearch() {
  const { data: alumnos } = useAlumnos();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [movil, setMovil] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const alPresionar = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", alPresionar);
    return () => window.removeEventListener("keydown", alPresionar);
  }, []);

  // Al abrir la búsqueda del celular, el campo recibe el foco (y con él el teclado).
  useEffect(() => {
    if (movil) inputRef.current?.focus();
  }, [movil]);

  const resultados = useMemo(() => {
    const termino = normalizarTexto(query.trim());
    if (!termino) return [];
    return (alumnos ?? [])
      .filter((a) => normalizarTexto(`${a.nombre} ${a.apellido} ${a.dni ?? ""}`).includes(termino))
      .slice(0, 6);
  }, [alumnos, query]);

  const irAlumno = (id: string) => {
    navigate(`/alumnos/${id}`);
    setQuery("");
    setAbierto(false);
    setMovil(false);
  };

  const cerrarMovil = () => {
    setMovil(false);
    setQuery("");
    setAbierto(false);
  };

  const lista = abierto && query && (
    <div
      className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded border bg-background shadow-lg"
      style={{ borderColor: "var(--border-hex)" }}
    >
      {resultados.length === 0 && <p className="px-4 py-3 text-[12.5px] text-muted-foreground">Sin resultados</p>}
      {resultados.map((a) => (
        <button
          key={a.id}
          onMouseDown={() => irAlumno(a.id)}
          className="flex w-full items-center gap-2.5 border-b px-3 py-2.5 text-left last:border-b-0 hover:bg-accent"
          style={{ borderColor: "var(--border-hex)" }}
        >
          <Avatar name={`${a.nombre} ${a.apellido}`} size="sm" />
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium">
              {a.nombre} {a.apellido}
            </p>
            <p className="tnum text-[11px] text-muted-foreground">{formatDni(a.dni)}</p>
          </div>
        </button>
      ))}
    </div>
  );

  const campo = (
    <>
      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        type="text"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setAbierto(true);
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        placeholder="Buscar alumnos por nombre o DNI…"
        className="w-full rounded border bg-(--bg-subtle) py-1.5 pl-8 pr-8 text-[13px] outline-hidden"
        style={{ borderColor: "var(--border-hex)" }}
      />
      {query ? (
        <button
          type="button"
          aria-label="Borrar la búsqueda"
          onClick={() => setQuery("")}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-accent"
        >
          <X size={13} />
        </button>
      ) : (
        <kbd
          className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-[3px] border bg-background px-1.5 py-px font-mono text-[10px] sm:inline"
          style={{ color: "var(--text-faint)", borderColor: "var(--border-hex)" }}
        >
          ⌘K
        </kbd>
      )}
      {lista}
    </>
  );

  return (
    <>
      {/* Escritorio: la barra de siempre en el encabezado. */}
      <div className="relative mx-auto hidden min-w-0 max-w-md flex-1 md:mx-0 md:ml-6 md:block">{!movil && campo}</div>

      {/* Celular: un ícono que abre la búsqueda sobre todo el encabezado (así no le saca lugar al asistente). */}
      <button
        type="button"
        aria-label="Buscar alumnos"
        data-tour="layout.buscar"
        onClick={() => setMovil(true)}
        className="ml-auto shrink-0 rounded p-1.5 text-muted-foreground hover:bg-muted md:hidden"
      >
        <Search size={18} />
      </button>
      {movil && (
        <div
          className="fixed inset-x-0 top-0 z-40 flex h-[60px] items-center gap-2 px-4 md:hidden"
          style={{ background: "var(--bg)", borderBottom: "1px solid var(--border-hex)" }}
        >
          <div className="relative min-w-0 flex-1">{campo}</div>
          <button type="button" onClick={cerrarMovil} className="shrink-0 rounded px-2 py-1.5 text-[13px] text-muted-foreground hover:bg-muted">
            Cancelar
          </button>
        </div>
      )}
    </>
  );
}
