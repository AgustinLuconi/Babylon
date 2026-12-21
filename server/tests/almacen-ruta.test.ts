// cubre: documentos
import assert from "node:assert/strict";
import { test } from "node:test";
import { rutaDentroDe } from "../src/core/adapters/almacenEnDisco";

test("rutaDentroDe acepta claves dentro de la base", () => {
  assert.equal(rutaDentroDe("/tmp/a", "documentos/x/y.pdf"), "/tmp/a/documentos/x/y.pdf");
  const r = rutaDentroDe("./archivos", "documentos/x.pdf");
  assert.ok(r.startsWith("/"));
  assert.ok(r.endsWith("/archivos/documentos/x.pdf"));
});

test("rutaDentroDe rechaza claves que se escapan, absolutas o vacías", () => {
  for (const clave of ["../b", "documentos/../../b", "/etc/passwd", ""]) {
    assert.throws(() => rutaDentroDe("/tmp/a", clave), undefined, clave);
  }
});
