export interface MiniBarsProps {
  data: number[];
  labels: string[];
  colors?: string[];
  height?: number;
}

// Barras verticales llenas, apoyadas en una línea de base. El color de cada barra es el de su categoría (por ejemplo el token
// `var(--nivel-<clave>)`): se usa entero, sin agregarle transparencia, porque a una variable de CSS no se le puede pegar un
// sufijo hexadecimal (el navegador descartaba ese relleno y solo quedaba el borde de arriba). Las puntas de arriba van redondeadas
// y la de abajo, recta contra la base. Una barra con valor 0 no se dibuja; los valores se leen en la leyenda de al lado.
export function MiniBars({ data, labels, colors, height = 140 }: MiniBarsProps) {
  const max = Math.max(1, ...data);
  return (
    <div>
      <div className="flex items-end gap-3" style={{ height, borderBottom: "1px solid var(--border-hex)" }}>
        {data.map((v, i) => (
          <div key={i} className="flex h-full flex-1 items-end justify-center">
            {v > 0 && (
              <div
                className="w-full max-w-[44px]"
                style={{
                  height: `${Math.max((v / max) * 100, 2)}%`,
                  background: colors?.[i] ?? "var(--brand)",
                  borderRadius: "4px 4px 0 0",
                }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-3">
        {labels.map((l, i) => (
          <span key={i} className="flex-1 truncate text-center text-[10px]" style={{ color: "var(--text-faint)" }} title={l}>
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}
