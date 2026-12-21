import { createContext, useContext } from "react";

interface ContextoDeTutoriales {
  // Arranca un tutorial por su id (si es de este rol). Devuelve false si no existe o no corresponde.
  iniciar: (id: string) => boolean;
  // Vuelve a mostrar la bienvenida del rol.
  verBienvenida: () => void;
}

export const Contexto = createContext<ContextoDeTutoriales | null>(null);

export function useTutoriales(): ContextoDeTutoriales {
  const c = useContext(Contexto);
  if (!c) throw new Error("useTutoriales debe usarse dentro de <TutorialesProvider>");
  return c;
}
