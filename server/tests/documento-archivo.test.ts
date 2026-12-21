// cubre: documentos
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_BYTES_DE_DOCUMENTO,
  TEXTOS_DE_ARCHIVO,
  aDocumentoVisible,
  claveDeArchivo,
  tipoDeclarado,
  tipoPorFirma,
  validarArchivo,
} from "../src/modules/documentos/documento.archivo";
import type { Documento } from "../src/modules/documentos/documento.entity";

const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(20, 32)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([1, 2, 3, 4]), Buffer.from("WEBP"), Buffer.alloc(8)]);

test("tipoPorFirma reconoce los cuatro formatos y rechaza el resto", () => {
  assert.equal(tipoPorFirma(PDF), "application/pdf");
  assert.equal(tipoPorFirma(JPG), "image/jpeg");
  assert.equal(tipoPorFirma(PNG), "image/png");
  assert.equal(tipoPorFirma(WEBP), "image/webp");
  assert.equal(tipoPorFirma(Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE")])), null);
  assert.equal(tipoPorFirma(Buffer.from("<html>")), null);
  assert.equal(tipoPorFirma(Buffer.from("MZ")), null);
  assert.equal(tipoPorFirma(Buffer.alloc(0)), null);
  assert.equal(tipoPorFirma(Buffer.from([0xff, 0xd8])), null);
});

test("tipoDeclarado normaliza y limita los tipos admitidos", () => {
  assert.equal(tipoDeclarado("image/PNG; charset=binary"), "image/png");
  assert.equal(tipoDeclarado("image/jpg"), null);
  assert.equal(tipoDeclarado("image/svg+xml"), null);
  assert.equal(tipoDeclarado(undefined), null);
});

test("validarArchivo controla vacío, tipo, tamaño y firma en ese orden", () => {
  assert.deepEqual(validarArchivo(Buffer.alloc(0), "application/pdf"), { ok: false, motivo: TEXTOS_DE_ARCHIVO.vacio });
  assert.deepEqual(validarArchivo(PDF, "text/plain"), { ok: false, motivo: TEXTOS_DE_ARCHIVO.tipo });
  const grande = Buffer.concat([PDF, Buffer.alloc(MAX_BYTES_DE_DOCUMENTO)]);
  assert.deepEqual(validarArchivo(grande, "application/pdf"), { ok: false, motivo: TEXTOS_DE_ARCHIVO.tamano });
  const justo = Buffer.concat([PDF, Buffer.alloc(MAX_BYTES_DE_DOCUMENTO - PDF.length)]);
  assert.equal(justo.length, MAX_BYTES_DE_DOCUMENTO);
  assert.deepEqual(validarArchivo(justo, "application/pdf"), { ok: true, tipo: "application/pdf" });
  assert.deepEqual(validarArchivo(PNG, "application/pdf"), { ok: false, motivo: TEXTOS_DE_ARCHIVO.firma });
  assert.deepEqual(validarArchivo(PDF, "application/pdf"), { ok: true, tipo: "application/pdf" });
});

test("claveDeArchivo arma la ruta y rechaza valores peligrosos", () => {
  const id = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
  assert.equal(
    claveDeArchivo("prueba-tmp-av-hijo1", "copia_dni", "image/png", id),
    `documentos/prueba-tmp-av-hijo1/copia_dni-${id}.png`,
  );
  assert.throws(() => claveDeArchivo("a/b", "copia_dni", "image/png", id));
  assert.throws(() => claveDeArchivo("..", "copia_dni", "image/png", id));
  assert.throws(() => claveDeArchivo("", "copia_dni", "image/png", id));
  assert.throws(() => claveDeArchivo("x", "copia_dni", "image/png", "../x"));
});

test("aDocumentoVisible no expone la clave de disco", () => {
  const base: Documento = { id: "d", alumnoId: "a", tipo: "copia_dni", estado: "cargado" };
  const v = aDocumentoVisible({ ...base, urlArchivo: "documentos/x/y.pdf", tipoArchivo: "application/pdf" });
  assert.equal("urlArchivo" in v, false);
  assert.equal("tipoArchivo" in v, false);
  assert.equal(v.tieneArchivo, true);
  assert.equal(aDocumentoVisible(base).tieneArchivo, false);
});
