import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { enlaceParaTelegramWeb } from "../../client/src/features/telegram/enlaces";

describe("enlace de conexión para Telegram Web", () => {
  test("arma el hash tgaddr con el tg://resolve codificado", () => {
    assert.equal(
      enlaceParaTelegramWeb("https://t.me/BabylonInstitutobot?start=abc_DEF-123"),
      "https://web.telegram.org/k/#?tgaddr=tg%3A%2F%2Fresolve%3Fdomain%3DBabylonInstitutobot%26start%3Dabc_DEF-123",
    );
  });
  test("al decodificar el valor vuelve el tg:// original", () => {
    const web = enlaceParaTelegramWeb("https://t.me/PruebaBabylonBot?start=Z9_-")!;
    const valor = new URLSearchParams(web.split("#?")[1]).get("tgaddr");
    assert.equal(valor, "tg://resolve?domain=PruebaBabylonBot&start=Z9_-");
  });
  test("sin código, sin bot o con caracteres raros no arma nada", () => {
    for (const x of ["https://t.me/bot", "https://t.me/?start=abc", "https://t.me/bot?start=a%26b", "https://t.me/b%20t?start=abc", "no es un enlace", ""]) {
      assert.equal(enlaceParaTelegramWeb(x), null, x);
    }
  });
});
