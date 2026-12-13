import type { HerramientaLlm, LlmClient, MensajeLlm, OpcionesChat, RespuestaLlm } from "./agente.llm";

// Última barrera antes de que un mensaje salga hacia un proveedor gratuito (algunos usan lo enviado para mejorar sus
// productos, ver docs/agente-ia.md). La protección principal es que las herramientas nunca devuelven DNI, teléfonos, emails ni
// direcciones; esto tapa lo que no controlamos: lo que escribe la familia, o un error futuro en una herramienta.
// No reconoce direcciones (no tienen una forma fija): esas dependen solo de las herramientas.

const TAPADO = "[dato personal]";

const PATRONES: RegExp[] = [
  // Emails.
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  // Celulares argentinos: 10 a 13 dígitos con o sin +54/9, 0, 15, espacios, guiones o paréntesis.
  /(?<![\w$.])(?:\+?54[\s-]?)?(?:9[\s-]?)?\(?0?\d{2,4}\)?[\s-]?(?:15[\s-]?)?\d{3,4}[\s-]?\d{4}(?![\w.])/g,
  // DNI: 7 u 8 dígitos, con o sin puntos de miles. No si va después de "$" (un monto).
  /(?<![\w$.\/])\d{1,2}\.?\d{3}\.?\d{3}(?![\w.\/])/g,
];

export function taparDatosPersonales(texto: string): string {
  return PATRONES.reduce((t, p) => t.replace(p, TAPADO), texto);
}

// Tapa el texto salvo los fragmentos que la herramienta declaró públicos: se reemplazan por marcas, se tapa y se vuelven a poner.
function taparSalvo(texto: string, publicos: string[]): string {
  const marcas = publicos.filter((p) => p !== "").map((p, i) => ({ p, marca: `\u0000PUBLICO${i}\u0000` }));
  const protegido = marcas.reduce((t, m) => t.split(m.p).join(m.marca), texto);
  return marcas.reduce((t, m) => t.split(m.marca).join(m.p), taparDatosPersonales(protegido));
}

function tapar<T extends string | null>(t: T, contar: () => void, publicos: string[] = []): T {
  if (t === null) return t;
  const r = publicos.length > 0 ? taparSalvo(t, publicos) : taparDatosPersonales(t);
  if (r !== t) contar();
  return r as T;
}

// Envuelve a cualquier cliente (siempre el de más afuera, ver `elegirLlmClient`). `alTapar` recibe cuántos mensajes se
// taparon, para dejar registro sin el contenido.
export class PrivacidadLlmClient implements LlmClient {
  readonly nombre: string;

  constructor(
    readonly interno: LlmClient,
    private readonly alTapar: (mensajesTapados: number) => void = () => {},
  ) {
    this.nombre = interno.nombre;
  }

  chat(mensajes: MensajeLlm[], herramientas: HerramientaLlm[], opciones?: OpcionesChat): Promise<RespuestaLlm> {
    let tapados = 0;
    const contar = () => tapados++;
    const limpios = mensajes.map((m): MensajeLlm => {
      if (m.rol === "herramienta") return { rol: m.rol, llamadaId: m.llamadaId, contenido: tapar(m.contenido, contar, m.publicos) };
      if (m.rol === "asistente") return { ...m, texto: tapar(m.texto, contar) };
      // El prompt del sistema lo escribimos nosotros: no lleva datos personales y no se toca.
      if (m.rol === "sistema") return m;
      return { ...m, texto: tapar(m.texto, contar) };
    });
    if (tapados > 0) this.alTapar(tapados);
    return this.interno.chat(limpios, herramientas, opciones);
  }
}
