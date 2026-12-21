import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { useModoDelPanel } from "@/features/alumnos/hooks/useModoDelPanel";
import { bienvenidaDelRol, buscarTutorial, type PasoDeTutorial, type Tutorial } from "./catalogo";
import { SesionDeTutorial, type MotivoDeFin } from "./motor";
import { Contexto } from "./useTutoriales";
import { bienvenidaVista, marcarBienvenidaSaltada, marcarBienvenidaVista } from "./bienvenida";

const ESPERA_BIENVENIDA_MS = 1200;

// Dueño de la sesión de tutorial en marcha (una a la vez) y de la bienvenida de la primera entrada de cada rol.
export function TutorialesProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const modo = useModoDelPanel();
  const sesion = useRef<SesionDeTutorial | null>(null);
  const [, repintar] = useState(0);

  // Los textos del responsable que estudia solo hablan de "tu" cursada.
  const adaptar = useCallback((pasos: PasoDeTutorial[]): PasoDeTutorial[] => (modo === "propio" ? pasos.map((p) => (p.textoPropio ? { ...p, texto: p.textoPropio } : p)) : pasos), [modo]);

  const arrancar = useCallback(
    (tutorial: Tutorial, alTerminar?: (motivo: MotivoDeFin) => void, botonesExtra?: { texto: string; alApretar: () => void }[]) => {
      sesion.current?.terminar("reemplazado");
      const nueva = new SesionDeTutorial(adaptar(tutorial.pasos), tutorial.ruta, {
        rutaActual: () => window.location.pathname,
        navegar: (ruta) => void navigate(ruta),
        alTerminar: (motivo) => {
          if (sesion.current === nueva) sesion.current = null;
          alTerminar?.(motivo);
          repintar((n) => n + 1);
        },
        botonesExtra,
      });
      sesion.current = nueva;
      void nueva.iniciar();
    },
    [adaptar, navigate],
  );

  const iniciar = useCallback(
    (id: string) => {
      const tutorial = buscarTutorial(id);
      if (!tutorial || !usuario || tutorial.bienvenida || !tutorial.roles.includes(usuario.rol)) return false;
      arrancar(tutorial);
      return true;
    },
    [arrancar, usuario],
  );

  const mostrarBienvenida = useCallback(
    (tutorial: Tutorial) => {
      if (!usuario) return;
      const cuenta = { usuarioId: usuario.id, rol: usuario.rol };
      const saltar = () => {
        marcarBienvenidaSaltada(cuenta);
        sesion.current?.terminar("cerrado");
      };
      const nunca = () => {
        marcarBienvenidaVista(cuenta);
        sesion.current?.terminar("cerrado");
      };
      arrancar(
        tutorial,
        (motivo) => {
          if (motivo === "completo") marcarBienvenidaVista(cuenta);
          else if (motivo !== "reemplazado") marcarBienvenidaSaltada(cuenta);
        },
        [
          { texto: "Saltar", alApretar: saltar },
          { texto: "No volver a mostrar", alApretar: nunca },
        ],
      );
    },
    [arrancar, usuario],
  );

  const verBienvenida = useCallback(() => {
    const t = usuario ? bienvenidaDelRol(usuario.rol) : undefined;
    if (t) mostrarBienvenida(t);
  }, [mostrarBienvenida, usuario]);

  // La primera vez que esta cuenta entra con este rol (en este navegador), un recorrido corto. «Saltar» lo pospone hasta la
  // próxima sesión; «No volver a mostrar» y terminarlo lo dan por visto.
  // Un navegador automatizado (las pruebas de `pruebas/`) nunca la recibe: su globo atraparía clics y Esc de recorridos que no la
  // esperan. `e2e-tutoriales.js` la prueba desactivando esa marca.
  useEffect(() => {
    if (!usuario || navigator.webdriver) return;
    const t = bienvenidaDelRol(usuario.rol);
    if (!t || bienvenidaVista({ usuarioId: usuario.id, rol: usuario.rol })) return;
    const espera = setTimeout(() => {
      if (!sesion.current && !document.querySelector("[data-modal]")) mostrarBienvenida(t);
    }, ESPERA_BIENVENIDA_MS);
    return () => clearTimeout(espera);
  }, [usuario, mostrarBienvenida]);

  // Al salir de la sesión o cambiar de cuenta, un tutorial en marcha no queda colgado.
  useEffect(() => () => sesion.current?.terminar("cerrado"), [usuario?.id]);

  const valor = useMemo(() => ({ iniciar, verBienvenida }), [iniciar, verBienvenida]);
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}
