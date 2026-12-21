export function Interruptor({
  activo,
  onClick,
  deshabilitado,
  titulo,
  etiqueta,
  tour,
}: {
  activo: boolean;
  onClick: () => void;
  deshabilitado?: boolean;
  titulo?: string;
  // Nombre accesible cuando no hay un texto visible asociado al interruptor.
  etiqueta?: string;
  // Marca el interruptor para los tutoriales guiados (`data-tour`).
  tour?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={activo}
      aria-label={etiqueta}
      data-tour={tour}
      title={titulo}
      disabled={deshabilitado}
      onClick={onClick}
      className="relative inline-flex shrink-0 grow-0 items-center disabled:cursor-not-allowed disabled:opacity-60"
      style={{
        width: 30,
        minWidth: 30,
        height: 18,
        minHeight: 18,
        background: activo ? "var(--brand)" : "var(--border-strong)",
        borderRadius: 999,
        transition: "background 150ms ease",
      }}
    >
      <span
        className="absolute"
        style={{
          width: 12,
          height: 12,
          background: "#fff",
          borderRadius: 999,
          left: activo ? 15 : 3,
          transition: "left 150ms ease",
        }}
      />
    </button>
  );
}
