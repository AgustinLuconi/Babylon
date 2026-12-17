// Imprime "etiqueta: real (esperado X)": python3 $SCRATCH/chequear.py compara ambos valores.
// Un valor de varias líneas (un mensaje) se imprime con "\n" escrito, para que cada comprobación siga siendo una sola línea.
const enUnaLinea = (v: unknown) => String(v).replace(/\n/g, "\\n");
export const ok = (etiqueta: string, real: unknown, esperado: unknown) => console.log(`${etiqueta}: ${enUnaLinea(real)} (esperado ${enUnaLinea(esperado)})`);
export const si = (b: boolean) => (b ? "sí" : "no");
