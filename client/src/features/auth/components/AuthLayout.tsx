import type { ReactNode } from "react";
import { Escudo } from "@/core/components/layout/Escudo";
import { Logotipo } from "@/core/components/layout/Logotipo";
import { ACCESO } from "./acceso";

// Escudo y logotipo del instituto en dorado (los dos se pintan por máscara: el color sale del CSS). Miden un porcentaje
// del ancho del arco (`cqw`: el arco es un contenedor), como en el diseño: así guardan la proporción en cualquier pantalla.
function Marca() {
  return (
    <div className="flex flex-col items-center">
      <Escudo ancho="42cqw" color={ACCESO.dorado} />
      <div className="mt-1.5">
        <Logotipo ancho="40cqw" color={ACCESO.dorado} />
      </div>
    </div>
  );
}

function Titular() {
  return (
    <div>
      <h1
        className="font-serif text-[clamp(44px,13vw,76px)] leading-[0.95] lg:text-[clamp(72px,calc(4vw+5vh),116px)]"
        style={{ color: ACCESO.crema, fontWeight: 400, letterSpacing: "-0.01em" }}
      >
        Every
        <br />
        language
        <br />
        <em style={{ color: ACCESO.doradoClaro, fontWeight: 400 }}>opens</em>
        <br />a door.
      </h1>

      <div className="mt-8 flex items-center gap-4 lg:mt-10">
        <span style={{ width: 42, height: 1, background: ACCESO.doradoClaro }} />
        <span
          className="text-[12px] sm:text-[13.5px] lg:text-[clamp(14px,0.95vw,17px)]"
          style={{ color: ACCESO.doradoClaro, fontWeight: 500, letterSpacing: "0.22em", textTransform: "uppercase" }}
        >
          Sistema de gestión académica
        </span>
      </div>

      <p
        className="mt-8 hidden max-w-[380px] text-[14.5px] leading-[1.6] sm:block lg:max-w-[clamp(380px,26vw,470px)] lg:text-[clamp(14.5px,0.85vw,16.5px)]"
        style={{ color: "rgba(243,235,221,0.72)" }}
      >
        Cada idioma abre una puerta. Esta es la de Babylon: asistencia, calificaciones y cuotas, para administrativos,
        profesores y familias.
      </p>
    </div>
  );
}

// Armazón de la pantalla de ingreso: titular a la izquierda y, a la derecha, un arco color crema apoyado en el borde
// inferior con el escudo y el formulario. Se adapta a la pantalla: en escritorio (lg) el arco ocupa todo el alto
// (menos el margen de sus contornos) pero nunca más del doble de su ancho (`200cqw`: así, cuando el ancho llega a su
// tope, el arco se achica entero y conserva su forma, también con el zoom del navegador alejado), su ancho crece con
// la altura (372 a 560 px) y el contenido va centrado; el
// titular crece con el ancho y el alto. En celulares y tablets el titular va arriba, con un tamaño que sigue al ancho,
// y el arco debajo con la altura de su contenido (ocupar toda la pantalla dejaría el formulario fuera de la vista).
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div
      className="grid min-h-screen overflow-x-clip lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
      style={{ background: ACCESO.fondo }}
    >
      <div className="flex items-center px-7 pb-10 pt-12 sm:px-12 lg:px-[5.5vw] lg:py-16">
        <Titular />
      </div>

      <div className="flex items-end justify-center px-5 pt-6 sm:px-8 lg:justify-start lg:pl-[3vw] lg:pt-12">
        <div className="@container relative w-full max-w-[372px] sm:max-w-[420px] lg:w-[clamp(372px,calc(40vh+60px),560px)] lg:max-w-none">
          {/* Dos contornos finos que repiten la forma del arco por fuera. */}
          <span
            aria-hidden
            className="pointer-events-none absolute"
            style={{
              inset: "-15px -15px 0 -15px",
              border: "1px solid rgba(201,168,102,0.38)",
              borderBottom: "none",
              borderRadius: "9999px 9999px 0 0",
            }}
          />
          <span
            aria-hidden
            className="pointer-events-none absolute"
            style={{
              inset: "-31px -31px 0 -31px",
              border: "1px solid rgba(201,168,102,0.16)",
              borderBottom: "none",
              borderRadius: "9999px 9999px 0 0",
            }}
          />

          <div
            className="relative px-8 pb-10 pt-24 sm:px-10 lg:flex lg:min-h-[min(calc(100dvh-56px),200cqw)] lg:flex-col lg:justify-center lg:px-12 lg:pb-[clamp(28px,4vh,48px)] lg:pt-[clamp(64px,calc(18vh-58px),140px)]"
            style={{ background: ACCESO.crema, borderRadius: "9999px 9999px 0 0", color: ACCESO.tinta }}
          >
            <Marca />
            <div className="mt-7">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
