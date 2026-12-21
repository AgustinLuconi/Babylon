// cubre: documentos
import assert from "node:assert/strict";
import { test } from "node:test";
import { EXTENSIONES, MAX_BYTES_DE_DOCUMENTO as TOPE_DEL_SERVER, TEXTOS_DE_ARCHIVO } from "../src/modules/documentos/documento.archivo";
import { MAX_BYTES_DE_DOCUMENTO as TOPE_DEL_CLIENT, TIPOS_DE_ARCHIVO_ADMITIDOS, problemaDelArchivo } from "../../client/src/features/documentos/archivo";

test("el tope y los tipos admitidos del cliente son los del servidor", () => {
  assert.equal(TOPE_DEL_CLIENT, TOPE_DEL_SERVER);
  assert.deepEqual([...TIPOS_DE_ARCHIVO_ADMITIDOS].sort(), Object.keys(EXTENSIONES).sort());
});

test("problemaDelArchivo usa los mismos textos que el servidor", () => {
  assert.equal(problemaDelArchivo({ type: "image/png", size: 10 }), null);
  assert.equal(problemaDelArchivo({ type: "application/pdf", size: TOPE_DEL_SERVER }), null);
  assert.equal(problemaDelArchivo({ type: "image/gif", size: 10 }), TEXTOS_DE_ARCHIVO.tipo);
  assert.equal(problemaDelArchivo({ type: "", size: 10 }), TEXTOS_DE_ARCHIVO.tipo);
  assert.equal(problemaDelArchivo({ type: "application/pdf", size: TOPE_DEL_SERVER + 1 }), TEXTOS_DE_ARCHIVO.tamano);
  assert.equal(problemaDelArchivo({ type: "application/pdf", size: 0 }), TEXTOS_DE_ARCHIVO.vacio);
});
