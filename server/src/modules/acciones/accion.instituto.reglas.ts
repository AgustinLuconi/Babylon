// Reglas puras de las acciones de secretaría y administración (tanda A3), con tabla en server/tests/acciones-instituto.test.ts.

export type MedioDePago = "efectivo" | "transferencia" | "mercadopago" | "otro";

export const MAX_ALUMNOS_POR_COBRO = 10;
export const MAX_CUOTAS_POR_COBRO = 24;
// Mensajes a familias por hora por cuenta (como el tope del responsable al instituto).
export const MAX_MENSAJES_A_FAMILIAS_POR_HORA = 20;

export const ETIQUETA_DE_MEDIO: Record<MedioDePago, string> = { efectivo: "efectivo", transferencia: "transferencia", mercadopago: "Mercado Pago", otro: "otro" };

const sinTildes = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

// «Mercado pago», «transf.», «en efectivo» → el medio de pago; null si no dijo uno reconocible (no se asume ninguno).
export function resolverMedio(texto: string): MedioDePago | null {
  const t = sinTildes(texto).replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (t === "") return null;
  if (/\befectivo\b|\bcash\b/.test(t)) return "efectivo";
  if (/\bmercado\s*pago\b|\bmercadopago\b|\bmp\b/.test(t)) return "mercadopago";
  if (/\btransf/.test(t) || /\bbanco\b/.test(t)) return "transferencia";
  if (/^otro\b|\botro medio\b/.test(t)) return "otro";
  return null;
}

// El id de una cuenta en «Sin cuenta»: la ficha (responsable o profesor) a la que se le abre el formulario de crear cuenta.
// Misma regla en el cliente (`features/agente/rutasPermitidas.ts`); la prueba las compara.
export const REGLA_DE_CLAVE_DE_CUENTA = /^(padre|profesor):[\w-]+$/;
export const esClaveDeCuenta = (clave: unknown): clave is string => typeof clave === "string" && clave.length <= 120 && REGLA_DE_CLAVE_DE_CUENTA.test(clave);

// Lo que se guardó de una cuota al proponer: si cambió el estado o el monto antes de confirmar, no se cobra.
export const huellaDeCuota = (c: { estado: string; montoFinal: number }): string => `${c.estado}|${c.montoFinal}`;

export const pesos = (n: number): string => `$${Math.round(n).toLocaleString("es-AR")}`;

// El vínculo con el alumno: solo los tres que valen para otra persona (propio se hace desde la app).
export type VinculoElegido = { ok: true; vinculo: "padre" | "madre" | "tutor" } | { ok: false; decir: string };
export function resolverVinculo(texto: string): VinculoElegido {
  const t = sinTildes(texto).replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (t === "") return { ok: false, decir: "¿Qué vínculo tiene con el alumno: padre, madre o tutor?" };
  if (/^(propio|el mismo|ella misma|el propio|propia)\b/.test(t)) return { ok: false, decir: "Para inscribir a un adulto como su propio responsable hacelo desde la app." };
  if (/^(madre|mama|mami)\b/.test(t)) return { ok: true, vinculo: "madre" };
  if (/^(padre|papa|papi)\b/.test(t)) return { ok: true, vinculo: "padre" };
  if (/^(tutor|tutora|tutores|encargado|encargada)\b/.test(t)) return { ok: true, vinculo: "tutor" };
  return { ok: false, decir: "¿Qué vínculo tiene con el alumno: padre, madre o tutor?" };
}
