import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { actualizarConfiguracionSchema } from "../src/modules/configuraciones/configuracion.schema";

describe("actualizarConfiguracionSchema: datos del instituto", () => {
  test("cada dato se guarda recortado; el email, en minúsculas", () => {
    const r = actualizarConfiguracionSchema.parse({ institutoDireccion: "  Calle 123  ", institutoEmail: " Info@Babylon.TEST " });
    assert.equal(r.institutoDireccion, "Calle 123");
    assert.equal(r.institutoEmail, "info@babylon.test");
  });

  test("vacío o null borra el dato; ausente no lo toca", () => {
    const r = actualizarConfiguracionSchema.parse({ institutoTelefono: "", institutoHorario: null, institutoDireccion: "   " });
    assert.equal(r.institutoTelefono, null);
    assert.equal(r.institutoHorario, null);
    assert.equal(r.institutoDireccion, null);
    assert.equal("institutoEmail" in r && r.institutoEmail !== undefined, false);
  });

  test("email inválido, texto largo y campos desconocidos se rechazan; sin nada para guardar, también", () => {
    assert.throws(() => actualizarConfiguracionSchema.parse({ institutoEmail: "no-es-un-email" }));
    assert.throws(() => actualizarConfiguracionSchema.parse({ institutoHorario: "x".repeat(201) }));
    assert.throws(() => actualizarConfiguracionSchema.parse({ institutoWeb: "x" }));
    assert.throws(() => actualizarConfiguracionSchema.parse({}));
  });

  test("lo de la cuota sigue igual y se puede mandar junto", () => {
    assert.deepEqual(actualizarConfiguracionSchema.parse({ valorCuota: 30000 }), { valorCuota: 30000 });
    assert.throws(() => actualizarConfiguracionSchema.parse({ diaVencimiento: 29 }));
  });
});
