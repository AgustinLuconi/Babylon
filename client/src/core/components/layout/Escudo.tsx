import silueta from "@/assets/babylon-logo-tinta-blanca.png";

// Escudo del instituto. El PNG es una silueta con transparencia y se usa como máscara: el color lo pone quien lo
// usa (`color`, por defecto el del texto), así sirve para cualquier fondo sin una imagen por color.
// `ancho` en px o cualquier largo de CSS (por ejemplo un `clamp()` que crezca con la pantalla).
export function Escudo({ ancho, color = "currentColor" }: { ancho: number | string; color?: string }) {
  return (
    <div
      aria-hidden
      className="shrink-0"
      style={{
        width: ancho,
        aspectRatio: "1497 / 1564",
        background: color,
        maskImage: `url(${silueta})`,
        maskSize: "contain",
        maskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskImage: `url(${silueta})`,
        WebkitMaskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
      }}
    />
  );
}
