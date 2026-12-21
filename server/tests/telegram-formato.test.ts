// cubre: agente
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { textoPlanoParaTelegram } from "../src/modules/agente/agente.formato";

describe("textoPlanoParaTelegram", () => {
  test("saca asteriscos de negrita y cursiva y las comillas invertidas", () => {
    assert.equal(textoPlanoParaTelegram("**Pruebaav Kids** tiene *una* cuota `vencida`."), "Pruebaav Kids tiene una cuota vencida.");
    assert.equal(textoPlanoParaTelegram("__Importante__: llevar el libro"), "Importante: llevar el libro");
  });
  test("saca los # de los títulos y convierte las viñetas con símbolo", () => {
    assert.equal(textoPlanoParaTelegram("## Notas\n- Unit 3 test: 7\n* Unit 4 test: 8\n+ Mock: 9"), "Notas\n• Unit 3 test: 7\n• Unit 4 test: 8\n• Mock: 9");
  });
  test("agrega el espacio que falta después de un punto (Telegram vuelve enlace «test.No»)", () => {
    assert.equal(textoPlanoParaTelegram("Unit 3 test.No hay nota registrada."), "Unit 3 test. No hay nota registrada.");
    assert.equal(textoPlanoParaTelegram("Rindió el mock exam.Sacó 8. ¿Algo más?Sí."), "Rindió el mock exam. Sacó 8. ¿Algo más? Sí.");
  });
  test("no toca números, siglas, horas ni dominios", () => {
    for (const t of ["Debe $1.500 y $12.000,50.", "Babylon S.A. abre a las 9.30 hs", "Escribinos a info@babylon.com.ar", "Es el A1.2 del curso", "Tomasav K. faltó ayer"]) {
      assert.equal(textoPlanoParaTelegram(t), t);
    }
  });
  test("los espacios raros (U+202F, U+00A0) pasan a espacios comunes y no quedan dobles", () => {
    assert.equal(textoPlanoParaTelegram("a\u202fb\u00a0c  d"), "a b c d");
  });
  test("las horas se ven juntas: «14 : 00» vuelve a «14:00» y las que ya están bien no se tocan", () => {
    assert.equal(textoPlanoParaTelegram("Martes de 14 : 00 a 15 : 00."), "Martes de 14:00 a 15:00.");
    assert.equal(textoPlanoParaTelegram("Martes de 14:00 a 15:00."), "Martes de 14:00 a 15:00.");
    assert.equal(textoPlanoParaTelegram("Horarios: martes y jueves"), "Horarios: martes y jueves");
    assert.equal(textoPlanoParaTelegram("Aula 2 : cupo 20"), "Aula 2 : cupo 20");
  });
  test("no se come saltos de línea ni deja texto vacío raro", () => {
    assert.equal(textoPlanoParaTelegram("Línea uno.\nLínea dos."), "Línea uno.\nLínea dos.");
    assert.equal(textoPlanoParaTelegram("**  **"), "");
  });
});
