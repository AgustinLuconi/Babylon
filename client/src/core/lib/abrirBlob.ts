// Abre en una pestaña nueva un archivo que se baja con la sesión (no se puede enlazar directo: el token no va en la dirección).
// La pestaña se abre en el clic, antes del primer await, para que el navegador no la bloquee; si igual la bloquea, se cae a un enlace.
export async function abrirEnPestana(obtener: () => Promise<Blob>): Promise<void> {
  const ventana = window.open("", "_blank");
  let url: string;
  try {
    url = URL.createObjectURL(await obtener());
  } catch (error) {
    ventana?.close();
    throw error;
  }
  if (ventana) {
    ventana.location.href = url;
  } else {
    const enlace = document.createElement("a");
    enlace.href = url;
    enlace.target = "_blank";
    enlace.rel = "noopener";
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
