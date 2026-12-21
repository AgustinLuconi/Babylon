// Cupo por minuto de cada modelo de los proveedores que lo tienen (ventana deslizante de 60 s, en memoria: un solo servidor).
// Groq cuenta tokens por minuto POR MODELO (≈8.000 cada uno, lo comparte todo el instituto): cada eslabón de la cadena lleva su propia
// cuenta y un eslabón lleno no frena a los otros. OpenRouter y Gemini tienen cupo por día, no por minuto: no se cuentan acá. La decisión
// es por llamada: antes de cada una, la cadena saltea el eslabón al que no le entra (`OpcionesChat.cupoLleno`, ver `AgenteService`).
export const PROVEEDORES_CON_CUPO_POR_MINUTO: readonly string[] = ["groq"];

// El proveedor de un eslabón de la cadena: lo que va antes de la primera "/" de su nombre ("groq/openai/gpt-oss-120b" → "groq").
export const proveedorDe = (eslabon: string): string => eslabon.split("/")[0]!;

// ¿Los tokens de este eslabón cuentan contra su cupo por minuto?
export const cuentaContraElPresupuesto = (eslabon: string): boolean => PROVEEDORES_CON_CUPO_POR_MINUTO.includes(proveedorDe(eslabon));

export const VENTANA_MS = 60_000;
// Lo que gasta una llamada al modelo (prompt, contexto, herramientas y respuesta). Medido: 2.200 a 2.800 tokens.
export const TOKENS_ESTIMADOS_POR_LLAMADA = 2_800;

export class PresupuestoDeTokens {
  private readonly consumos = new Map<string, { en: number; tokens: number }[]>();

  // `tokensPorMinuto`: el límite de CADA modelo con cupo por minuto.
  constructor(
    private readonly tokensPorMinuto: number,
    private readonly ahora: () => number = Date.now,
  ) {}

  private purgar(eslabon: string): number {
    const ahora = this.ahora();
    const vigentes = (this.consumos.get(eslabon) ?? []).filter((c) => ahora - c.en < VENTANA_MS);
    this.consumos.set(eslabon, vigentes);
    return vigentes.reduce((suma, c) => suma + c.tokens, 0);
  }

  // ¿Le entra una llamada más a este eslabón en este minuto? Un eslabón sin cupo por minuto siempre tiene lugar.
  haceLugar(eslabon: string, estimado: number = TOKENS_ESTIMADOS_POR_LLAMADA): boolean {
    return !cuentaContraElPresupuesto(eslabon) || this.purgar(eslabon) + estimado <= this.tokensPorMinuto;
  }

  // Lo que gastó de verdad una llamada. Lo de un eslabón sin cupo por minuto no se anota.
  registrar(eslabon: string, tokens: number): void {
    if (tokens <= 0 || !cuentaContraElPresupuesto(eslabon)) return;
    const lista = this.consumos.get(eslabon) ?? [];
    lista.push({ en: this.ahora(), tokens });
    this.consumos.set(eslabon, lista);
  }

  usados(eslabon: string): number {
    return this.purgar(eslabon);
  }
}
