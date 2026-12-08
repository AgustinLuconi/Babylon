import logotipo from "@/assets/babylon-logotipo.png";

// Logotipo oficial del instituto ("BABYLON" en letras con contorno + "INSTITUTO DE INGLÉS"), del archivo del logo
// que entregó el instituto. El PNG es una silueta con transparencia y se usa como máscara: el color lo pone quien lo
// usa (`color`, por defecto el del texto) y el interior de las letras deja ver el fondo, como en el original.
// `ancho` en px o cualquier largo de CSS (por ejemplo un `clamp()` que crezca con la pantalla).
export function Logotipo({ ancho, color = "currentColor" }: { ancho: number | string; color?: string }) {
  return (
    <div
      role="img"
      aria-label="Babylon Instituto de Inglés"
      className="shrink-0"
      style={{
        width: ancho,
        aspectRatio: "900 / 257",
        background: color,
        maskImage: `url(${logotipo})`,
        maskSize: "contain",
        maskRepeat: "no-repeat",
        maskPosition: "center",
        WebkitMaskImage: `url(${logotipo})`,
        WebkitMaskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
      }}
    />
  );
}
