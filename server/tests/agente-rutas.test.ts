// cubre: agente
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { RUTAS_PERMITIDAS, rutaPermitida } from "../../client/src/features/agente/rutasPermitidas";
import { destinosDelRol, rutaDeDestino, rutaDeLegajo } from "../src/modules/agente/agente.rutas";

const ROLES = ["admin", "secretario", "profesor", "padre"] as const;

describe("lista blanca de rutas del asistente", () => {
  test("cada destino del servidor está en la lista del cliente para ese rol (y la lista del cliente no tiene más)", () => {
    for (const rol of ROLES) {
      const delServidor = destinosDelRol(rol).map((d) => rutaDeDestino(rol, d)!);
      assert.deepEqual([...delServidor].sort(), [...RUTAS_PERMITIDAS[rol]].sort(), rol);
    }
  });

  test("una clave que no es del rol (o un nombre de Object) no tiene ruta", () => {
    assert.equal(rutaDeDestino("padre", "usuarios"), null);
    assert.equal(rutaDeDestino("secretario", "configuracion"), null);
    assert.equal(rutaDeDestino("profesor", "alumnos"), null);
    assert.equal(rutaDeDestino("admin", "constructor"), null);
    assert.equal(rutaDeDestino("admin", "__proto__"), null);
    assert.equal(rutaDeDestino("padre", "legajo"), null);
  });

  test("el cliente acepta las de su rol, el legajo solo de administración y secretaría, y nada raro", () => {
    assert.ok(rutaPermitida("padre", "/mis-hijos/cuotas"));
    assert.ok(!rutaPermitida("padre", "/cuotas"));
    assert.ok(!rutaPermitida("profesor", "/configuracion"));
    assert.ok(rutaPermitida("secretario", rutaDeLegajo("prueba-al-1")));
    assert.ok(rutaPermitida("admin", rutaDeLegajo("0b6f1c9e-1111-4222-8333-444455556666")));
    assert.ok(!rutaPermitida("padre", "/alumnos/abc"));
    assert.ok(!rutaPermitida("profesor", "/alumnos/abc"));
    // Lo que no es una ruta interna sencilla nunca se navega.
    for (const raro of ["https://ejemplo.com", "//ejemplo.com", "/alumnos/a/b", "/alumnos/", "/alumnos/a?x=1", "/cuotas#x", "javascript:alert(1)", "/cuotas ", "", null, undefined, 3]) {
      assert.ok(!rutaPermitida("admin", raro), String(raro));
    }
  });

  test("/alumnos/inscribir es la pantalla de inscribir, no el legajo de un alumno llamado así", () => {
    assert.ok(rutaPermitida("secretario", "/alumnos/inscribir"));
    assert.ok(!rutaPermitida("profesor", "/alumnos/inscribir"));
  });
});
