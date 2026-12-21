// cubre: whatsapp
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const SCRIPT = "scripts/whatsapp-prueba-real.ts";

// El script que manda un WhatsApp real (que se cobra) nunca corre solo ni sin un flag explícito.
describe("whatsapp-prueba-real.ts", () => {
  test("preparar y enviar sin el flag no hacen nada y salen con código 2", () => {
    for (const comando of ["preparar", "enviar"]) {
      const r = spawnSync("node", ["--import", "tsx", SCRIPT, comando], { encoding: "utf8", env: { ...process.env, DATABASE_URL: "postgresql://nadie:nada@127.0.0.1:1/nada" } });
      assert.equal(r.status, 2, `${comando}: ${r.stderr}`);
      assert.match(r.stderr, /--confirmo-envio-pago/);
      assert.match(r.stderr, /No se hizo nada/);
    }
  });

  test("la batería y el selector de pruebas no lo nombran (nunca corre en ella)", () => {
    for (const archivo of ["../pruebas/bin/bateria.sh", "../pruebas/bin/seleccion.mjs", "../pruebas/bin/navegador.sh", "../pruebas/bin/api.sh"]) {
      assert.ok(!readFileSync(archivo, "utf8").includes("whatsapp-prueba-real"), archivo);
    }
  });

  test("su nombre no empieza con guion bajo (la convención de las pruebas de la batería)", () => {
    assert.ok(!SCRIPT.split("/").pop()!.startsWith("_"));
  });
});
