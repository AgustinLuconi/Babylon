// Bloquea el desplazamiento de la página mientras hay algo encima (una ventana, el menú del celular, el asistente a pantalla
// completa). Es un contador: con dos cosas abiertas a la vez (una ventana y su pregunta «¿Salir igual?»), la página sigue bloqueada
// hasta que se cierra la última. No mueve la página: solo apaga su desplazamiento, así la posición queda como estaba, y compensa
// el ancho de la barra de desplazamiento (en escritorio) para que el contenido no se corra al abrir ni al cerrar.
// Lo que está encima puede seguir desplazándose por su cuenta (su propio `overflow-y-auto`).

let abiertos = 0;
let restaurar: (() => void) | null = null;

function bloquear(): () => void {
  const html = document.documentElement;
  const cuerpo = document.body;
  const barra = Math.max(0, window.innerWidth - html.clientWidth);
  const guardado = {
    htmlOverflow: html.style.overflow,
    cuerpoOverflow: cuerpo.style.overflow,
    cuerpoPadding: cuerpo.style.paddingRight,
  };
  if (barra > 0) cuerpo.style.paddingRight = `${(parseFloat(getComputedStyle(cuerpo).paddingRight) || 0) + barra}px`;
  html.style.overflow = "hidden";
  cuerpo.style.overflow = "hidden";
  return () => {
    html.style.overflow = guardado.htmlOverflow;
    cuerpo.style.overflow = guardado.cuerpoOverflow;
    cuerpo.style.paddingRight = guardado.cuerpoPadding;
  };
}

// Devuelve la función que libera el bloqueo (llamarla dos veces no cuenta dos veces).
export function bloquearScroll(): () => void {
  if (abiertos === 0) restaurar = bloquear();
  abiertos++;
  let liberado = false;
  return () => {
    if (liberado) return;
    liberado = true;
    abiertos--;
    if (abiertos === 0) {
      restaurar?.();
      restaurar = null;
    }
  };
}
