// cubre: telegram
import assert from "node:assert/strict";
import { test } from "node:test";
import { TEXTO_MEDIOS_DE_PAGO as delServer } from "../src/core/mediosDePago";
import { TEXTO_MEDIOS_DE_PAGO as delClient } from "../../client/src/features/cuotas/mediosDePago";

test("el texto de los medios de pago es el mismo en la app y en los avisos", () => {
  assert.equal(delServer, delClient);
});
