// Presupuesto de tokens por minuto de todo el sistema (ventana deslizante de 60 s, en memoria: un solo servidor).
// Cuida el cupo gratuito de la cadena de modelos (Groq: 8.000 tokens por minuto por modelo), que comparte todo el instituto.
export const VENTANA_MS = 60_000;
// Lo que gasta una pregunta con herramienta: cada llamada al modelo manda el prompt, el contexto y las herramientas (~1.400
// tokens) y una pregunta hace como mínimo dos llamadas (pedir la herramienta y redactar). Se reserva antes de empezar.
export const TOKENS_ESTIMADOS_POR_PREGUNTA = 3_000;

export class PresupuestoDeTokens {
  private consumos: { en: number; tokens: number }[] = [];

  constructor(
    private readonly tokensPorMinuto: number,
    private readonly ahora: () => number = Date.now,
  ) {}

  private purgar(): number {
    const ahora = this.ahora();
    this.consumos = this.consumos.filter((c) => ahora - c.en < VENTANA_MS);
    return this.consumos.reduce((suma, c) => suma + c.tokens, 0);
  }

  // ¿Entra una pregunta más en este minuto?
  haceLugar(estimado: number = TOKENS_ESTIMADOS_POR_PREGUNTA): boolean {
    return this.purgar() + estimado <= this.tokensPorMinuto;
  }

  registrar(tokens: number): void {
    if (tokens > 0) this.consumos.push({ en: this.ahora(), tokens });
  }

  usados(): number {
    return this.purgar();
  }
}
