import { useEffect, useRef, useState } from "react";

// Un campo de texto que sigue a lo guardado: si otra persona cambia el valor y este campo no se había tocado, se pone al día solo;
// lo que se está escribiendo se conserva.
export function useCampoAlDia(guardado: string): [string, (v: string) => void] {
  const [valor, setValor] = useState(guardado);
  const anterior = useRef(guardado);
  useEffect(() => {
    const previo = anterior.current;
    anterior.current = guardado;
    setValor((escrito) => (escrito === previo ? guardado : escrito));
  }, [guardado]);
  return [valor, setValor];
}
