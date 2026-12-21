import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { FakeLlmClient } from "../src/modules/agente/agente.llm.falso";
import { PrivacidadLlmClient, taparDatosPersonales } from "../src/modules/agente/agente.llm.privacidad";

describe("taparDatosPersonales", () => {
  test("tapa DNI con y sin puntos", () => {
    assert.equal(taparDatosPersonales("Mi DNI es 45.123.456 y el de él 7123456"), "Mi DNI es [dato personal] y el de él [dato personal]");
  });
  test("tapa celulares en las formas habituales", () => {
    for (const cel of ["+54 9 358 412-3456", "5493584123456", "358 4123456", "(0358) 15-412-3456", "3584123456"]) {
      assert.equal(taparDatosPersonales(`llamame al ${cel} por favor`), "llamame al [dato personal] por favor", cel);
    }
  });
  test("tapa emails", () => {
    assert.equal(taparDatosPersonales("escribime a marta.perez@gmail.com"), "escribime a [dato personal]");
  });
  test("no toca montos, fechas, horas ni claves de alumno", () => {
    const t = "Debés $25.000 de noviembre (vence 10/11/2026), total $1.250.000; clase a las 18:30; a1 y a2; 22500 pesos";
    assert.equal(taparDatosPersonales(t), t);
  });
});

describe("PrivacidadLlmClient", () => {
  test("tapa lo que va al proveedor (usuario, asistente y resultados de herramientas) y avisa", async () => {
    const interno = new FakeLlmClient([{ texto: "ok", llamadas: [], modelo: "m", fin: "texto" }]);
    const avisos: number[] = [];
    const c = new PrivacidadLlmClient(interno, (n) => avisos.push(n));
    await c.chat(
      [
        { rol: "sistema", texto: "Sos el asistente." },
        { rol: "usuario", texto: "mi dni es 30111222" },
        { rol: "asistente", texto: "Anotado 30.111.222", llamadas: [{ id: "1", nombre: "x", argumentos: '{"alumno":"a1"}' }] },
        { rol: "herramienta", llamadaId: "1", contenido: '{"telefono":"5493584123456"}' },
      ],
      [],
    );
    const enviados = interno.pedidos[0]!.mensajes;
    assert.equal(JSON.stringify(enviados).match(/30\.?111\.?222|5493584123456/), null);
    assert.equal((enviados[3] as { contenido: string }).contenido, '{"telefono":"[dato personal]"}');
    assert.deepEqual(avisos, [3]);
    assert.equal(c.nombre, interno.nombre);
  });

  test("sin nada que tapar no avisa", async () => {
    const avisos: number[] = [];
    const c = new PrivacidadLlmClient(new FakeLlmClient([{ texto: "ok", llamadas: [], modelo: "m", fin: "texto" }]), (n) => avisos.push(n));
    await c.chat([{ rol: "usuario", texto: "¿debo algo de a1?" }], []);
    assert.deepEqual(avisos, []);
  });

  test("los datos públicos del instituto que la herramienta declara no se tapan; lo demás del mismo resultado sí", async () => {
    const avisos: number[] = [];
    const interno = new FakeLlmClient([{ texto: "ok", llamadas: [], modelo: "m", fin: "texto" }, { texto: "ok", llamadas: [], modelo: "m", fin: "texto" }]);
    const c = new PrivacidadLlmClient(interno, (n) => avisos.push(n));
    const contenido = '{"telefono":"351 555-1234","email":"info@babylon.test","otro":"5493584123456"}';
    const publicos = ["351 555-1234", "info@babylon.test"];
    await c.chat([{ rol: "herramienta", llamadaId: "1", contenido, publicos }], []);
    assert.equal((interno.pedidos[0]!.mensajes[0] as { contenido: string }).contenido, '{"telefono":"351 555-1234","email":"info@babylon.test","otro":"[dato personal]"}');
    assert.deepEqual(avisos, [1]);
    // El campo `publicos` no viaja al proveedor, y sin lo declarado el teléfono del instituto sí se taparía.
    assert.equal("publicos" in interno.pedidos[0]!.mensajes[0]!, false);
    await c.chat([{ rol: "herramienta", llamadaId: "1", contenido: '{"telefono":"351 555-1234"}' }], []);
    assert.equal((interno.pedidos[1]!.mensajes[0] as { contenido: string }).contenido, '{"telefono":"[dato personal]"}');
  });
});
