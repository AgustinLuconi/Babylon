// Abre en una pestaña nueva un archivo que se baja con la sesión (no se puede enlazar directo: el token no va en la dirección).
// La pestaña se abre en el clic, antes del primer await, para que el navegador no la bloquee; si igual la bloquea, se avisa con un mensaje.
/** El navegador no dejó abrir la pestaña: su mensaje se le muestra a la persona. */
export class VentanaBloqueadaError extends Error {}

export async function abrirEnPestana(obtener: () => Promise<Blob>): Promise<void> {
  const ventana = window.open("", "_blank");
  if (!ventana) {
    // Después de un await el navegador también bloquearía un enlace: se avisa en vez de no hacer nada.
    throw new VentanaBloqueadaError("El navegador bloqueó la pestaña nueva. Permití las ventanas emergentes para ver el archivo.");
  }
  let url: string;
  try {
    url = URL.createObjectURL(await obtener());
  } catch (error) {
    ventana.close();
    throw error;
  }
  ventana.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
