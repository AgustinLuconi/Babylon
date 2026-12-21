import { test } from "node:test";
import assert from "node:assert/strict";
import { aTextoPlano } from "../src/modules/agente/agente.formato";

test("aTextoPlano: la respuesta real con negritas, viñetas y cursivas sale en texto plano", () => {
  const modelo = [
    "Hay **7 alumnos en alerta** en el sistema:",
    "",
    "* **Con deuda (2 cuotas vencidas):**",
    "  * **Tomasav Pruebaav** (Pruebaav Kids)",
    "* *Grammar Midterm* en Teens A1.",
  ].join("\n");
  assert.equal(
    aTextoPlano(modelo),
    ["Hay 7 alumnos en alerta en el sistema:", "", "• Con deuda (2 cuotas vencidas):", "  • Tomasav Pruebaav (Pruebaav Kids)", "• Grammar Midterm en Teens A1."].join("\n"),
  );
});

test("aTextoPlano: títulos, guiones de lista y __negrita__", () => {
  assert.equal(aTextoPlano("## Cuotas\n- Octubre: $35.000\n- __Noviembre__: $35.000"), "Cuotas\n• Octubre: $35.000\n• Noviembre: $35.000");
});

test("aTextoPlano: no toca lo que no es markdown", () => {
  for (const t of ["Tiene $70.000 vencidos (octubre y noviembre 2026).", "2 * 3 = 6", "Kids 1 — Lunes y Miércoles 10:00", "-5 grados no es una lista"]) assert.equal(aTextoPlano(t), t);
});
