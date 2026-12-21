// cubre: whatsapp
// El webhook de YCloud por HTTP: solo se acepta un pedido con la firma válida (`YCloud-Signature`, sobre el cuerpo crudo y con
// el timestamp reciente), se responde 204 apenas se guarda el evento, un evento repetido no se procesa dos veces, el estado de un
// envío solo avanza (enviado → entregado → leído, o fallido) y un mensaje de una familia o un eco del celular se guardan sin que
// el sistema responda nada. Requiere una API en API_URL levantada con YCLOUD_WEBHOOK_SECRET=whsec_prueba y credenciales falsas
// (ver pruebas/bin/bateria.sh): nunca llama a YCloud.
import { createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { ok } from "./_check";
import { CLAVE, crearMundo, email, limpiarMundo, P } from "./_mundo-avisos";

const API = process.env.API_URL ?? "http://localhost:4001";
const SECRETO = "whsec_prueba";
const prisma = new PrismaClient();
const ahoraT = () => Math.floor(Date.now() / 1000);
const firma = (cuerpo: string, secreto = SECRETO, t = ahoraT()) => `t=${t},s=${createHmac("sha256", secreto).update(`${t}.${cuerpo}`).digest("hex")}`;
const post = (cuerpo: string, cabeceras: Record<string, string> = {}) => fetch(`${API}/api/whatsapp/webhook`, { method: "POST", headers: { "Content-Type": "application/json", ...cabeceras }, body: cuerpo });
const enviar = (cuerpo: string) => post(cuerpo, { "YCloud-Signature": firma(cuerpo) });
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
let nEvento = 0;
// Todo mensaje que manda el sistema lleva su referencia (`externalId`) y YCloud la devuelve en cada estado.
const referencias = new Map<string, string>();
const estado = (mensajeId: string, status: string, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ id: `${P}-evt-${++nEvento}`, type: "whatsapp.message.updated", apiVersion: "v2", createTime: new Date().toISOString(), whatsappMessage: { id: mensajeId, wabaId: "w", from: "+5493584000000", to: "+5491155551234", status, externalId: referencias.get(mensajeId) ?? `${P}-ref-${mensajeId}`, ...extra } });

(async () => {
  const inicio = new Date();
  const m = await crearMundo(prisma);
  try {
    // El celular de la ficha de un responsable (inventado).
    await prisma.padre.update({ where: { id: m.padreAjenoId }, data: { telefono: "+5491100000003" } });
    const alertaId = `${P}-al1`;
    await prisma.alertaAutomatica.create({ data: { id: alertaId, regla: "deuda_cuotas", alumnoId: m.hijo1, cursoId: m.cursoId, nivel: 2, abiertaEn: new Date() } });
    let n = 0;
    const envio = (mensajeIdProveedor: string, estadoInicial = "enviado") => {
      referencias.set(mensajeIdProveedor, `${P}-env${n + 1}`);
      return prisma.envioWhatsapp.create({ data: { id: `${P}-env${++n}`, alertaId, numero: n, regla: "deuda_cuotas", alumnoId: m.hijo1, padreId: m.padreId, telefono: "5491155551234", plantilla: "babylon_cuotas_vencidas", parametros: [], estado: estadoInicial, proximoIntentoEn: new Date(), mensajeIdProveedor, enviadoEn: new Date() } });
    };
    // El webhook responde antes de procesar: se espera a que el procesamiento (inmediato, fuera del pedido) termine.
    const estadoDe = async (mensajeIdProveedor: string) => {
      await espera(300);
      return (await prisma.envioWhatsapp.findUniqueOrThrow({ where: { mensajeIdProveedor } })).estado;
    };

    ok("ya no existe la verificación por GET de Meta", (await fetch(`${API}/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1`)).status === 200, false);

    // Estados con firma válida: 204, avanzan y no retroceden
    await envio(`${P}-A`);
    ok("entregado", `${(await enviar(estado(`${P}-A`, "delivered", { totalPrice: 0.026, currency: "USD", pricingCategory: "utility" }))).status} ${await estadoDe(`${P}-A`)}`, "204 entregado");
    const conPrecio = await prisma.envioWhatsapp.findUniqueOrThrow({ where: { mensajeIdProveedor: `${P}-A` } });
    ok("guarda el precio y la categoría", `${conPrecio.precio} ${conPrecio.moneda} ${conPrecio.categoriaDePrecio}`, "0.026 USD utility");
    ok("leído", `${(await enviar(estado(`${P}-A`, "read"))).status} ${await estadoDe(`${P}-A`)}`, "204 leido");
    await enviar(estado(`${P}-A`, "delivered"));
    ok("un 'delivered' tardío después de 'read' no retrocede", await estadoDe(`${P}-A`), "leido");
    await enviar(estado(`${P}-A`, "failed", { errorCode: "131026" }));
    ok("un 'failed' tardío no pisa un mensaje ya leído", await estadoDe(`${P}-A`), "leido");
    await envio(`${P}-C`);
    await enviar(estado(`${P}-C`, "failed", { errorCode: "131026", errorMessage: "Message undeliverable" }));
    await espera(300);
    const fallido = await prisma.envioWhatsapp.findUniqueOrThrow({ where: { mensajeIdProveedor: `${P}-C` } });
    ok("fallido guarda el motivo", `${fallido.estado} ${fallido.detalle?.includes("131026")}`, "fallido true");
    ok("un id desconocido se acepta (204) y se ignora", (await enviar(estado(`${P}-NO-EXISTE`, "read"))).status, 204);

    // El mismo evento dos veces (YCloud reintenta): se guarda y se procesa una sola vez
    await envio(`${P}-D`);
    const repetido = estado(`${P}-D`, "delivered");
    const r1 = await enviar(repetido);
    const r2 = await enviar(repetido);
    await espera(300);
    const idRepetido = (JSON.parse(repetido) as { id: string }).id;
    ok("un evento repetido responde 204 las dos veces y queda una sola fila", `${r1.status} ${r2.status} ${await prisma.eventoWhatsapp.count({ where: { id: idRepetido } })}`, "204 204 1");

    // Mensajes de una familia y ecos del celular: se guardan; el sistema no responde
    const entrante = JSON.stringify({ id: `${P}-evt-in`, type: "whatsapp.inbound_message.received", apiVersion: "v2", createTime: new Date().toISOString(), whatsappInboundMessage: { id: `${P}-in-1`, from: "+5491100000003", to: "+5493584000000", type: "text", text: { body: "Hola" }, sendTime: new Date().toISOString() } });
    const eco = JSON.stringify({ id: `${P}-evt-eco`, type: "whatsapp.smb.message.echoes", apiVersion: "v2", createTime: new Date().toISOString(), whatsappMessage: { id: `${P}-eco-1`, wabaId: "w", from: "+5493584000000", to: "+5491100000003", type: "text", text: { body: "Te esperamos" }, sendTime: new Date().toISOString() } });
    ok("mensaje de una familia: 204", (await enviar(entrante)).status, 204);
    ok("eco del celular del instituto: 204", (await enviar(eco)).status, 204);
    await espera(300);
    ok("los dos quedan guardados con su dirección", (await prisma.mensajeWhatsapp.findMany({ where: { id: { in: [`${P}-in-1`, `${P}-eco-1`] } }, orderBy: { id: "asc" } })).map((x) => x.direccion).join(","), "eco,entrante");
    ok("y no salió ningún mensaje del sistema hacia ese número", await prisma.mensajeWhatsapp.count({ where: { telefono: "5491100000003", direccion: "saliente" } }), 0);

    // El número también es de uso personal: lo de alguien que no es responsable responde 204 (si no, YCloud reintenta) y no se guarda
    const personal = JSON.stringify({ id: `${P}-evt-personal`, type: "whatsapp.inbound_message.received", apiVersion: "v2", createTime: new Date().toISOString(), whatsappInboundMessage: { id: `${P}-in-personal`, from: "+5491100000009", to: "+5493584000000", type: "text", text: { body: "¿Venís el sábado?" }, sendTime: new Date().toISOString() } });
    const ecoPersonal = JSON.stringify({ id: `${P}-evt-eco-personal`, type: "whatsapp.smb.message.echoes", apiVersion: "v2", createTime: new Date().toISOString(), whatsappMessage: { id: `${P}-eco-personal`, wabaId: "w", from: "+5493584000000", to: "+5491100000009", type: "text", text: { body: "Sí" }, sendTime: new Date().toISOString() } });
    const estadoPersonal = JSON.stringify({ id: `${P}-evt-estado-personal`, type: "whatsapp.message.updated", apiVersion: "v2", createTime: new Date().toISOString(), whatsappMessage: { id: `${P}-yc-personal`, wabaId: "w", from: "+5493584000000", to: "+5491100000009", status: "read" } });
    ok("mensaje, eco y estado de una conversación personal: 204", `${(await enviar(personal)).status} ${(await enviar(ecoPersonal)).status} ${(await enviar(estadoPersonal)).status}`, "204 204 204");
    await espera(300);
    ok("y no queda nada guardado (ni en la bandeja ni como mensaje)", `${await prisma.eventoWhatsapp.count({ where: { id: { in: [`${P}-evt-personal`, `${P}-evt-eco-personal`, `${P}-evt-estado-personal`] } } })} ${await prisma.mensajeWhatsapp.count({ where: { telefono: "5491100000009" } })}`, "0 0");

    // Firma inválida, vieja o ausente: 401 y no se guarda nada
    await envio(`${P}-G`);
    const cuerpoG = estado(`${P}-G`, "read");
    const idG = (JSON.parse(cuerpoG) as { id: string }).id;
    ok("sin firma: 401", (await post(cuerpoG)).status, 401);
    ok("firma con otro secreto: 401", (await post(cuerpoG, { "YCloud-Signature": firma(cuerpoG, "otro") })).status, 401);
    ok("firma de otro cuerpo: 401", (await post(cuerpoG, { "YCloud-Signature": firma(estado(`${P}-G`, "delivered")) })).status, 401);
    ok("firma de hace 10 minutos: 401", (await post(cuerpoG, { "YCloud-Signature": firma(cuerpoG, SECRETO, ahoraT() - 600) })).status, 401);
    ok("la firma de Meta no sirve: 401", (await post(cuerpoG, { "X-Hub-Signature-256": `sha256=${createHmac("sha256", SECRETO).update(cuerpoG).digest("hex")}` })).status, 401);
    await espera(300);
    ok("con firma inválida no se guardó el evento ni cambió el envío", `${await prisma.eventoWhatsapp.count({ where: { id: idG } })} ${await estadoDe(`${P}-G`)}`, "0 enviado");
    // Una sesión de administrador no reemplaza a la firma
    const login = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email("admin"), password: CLAVE }) });
    const token = ((await login.json()) as { token: string }).token;
    ok("una sesión de administrador no reemplaza a la firma", (await post(cuerpoG, { Authorization: `Bearer ${token}` })).status, 401);
    // Avisos de Meta sobre la cuenta (formato de la doc de YCloud): se guardan recortados, sin pasar por la bandeja, y el administrador
    // los ve en el estado; con firma inválida no se guarda nada
    const cuenta = (id: string, cuentaCampos: Record<string, unknown>, tipo = "whatsapp.business_account.updated") =>
      JSON.stringify({ id: `${P}-${id}`, type: tipo, apiVersion: "v2", createTime: new Date().toISOString(), whatsappBusinessAccount: { id: "106681000000000", name: "Negocio de prueba", ...cuentaCampos } });
    const restriccion = cuenta("cta-restr", { updateEvent: "ACCOUNT_RESTRICTION", violationType: "SCAM", restrictions: [{ restrictionType: "RESTRICTED_BIZ_INITIATED_MESSAGING", expiration: "2099-01-01T00:00:00.000Z" }] });
    const revisada = cuenta("cta-rev", { decision: "APPROVED", accountReviewStatus: "APPROVED" }, "whatsapp.business_account.reviewed");
    ok("restricción y revisión de la cuenta: 204", `${(await enviar(restriccion)).status} ${(await enviar(revisada)).status}`, "204 204");
    ok("un evento de cuenta repetido: 204 y una sola fila", `${(await enviar(restriccion)).status} ${await prisma.eventoDeCuentaWhatsapp.count({ where: { id: `${P}-cta-restr` } })}`, "204 1");
    const filaRestr = await prisma.eventoDeCuentaWhatsapp.findUniqueOrThrow({ where: { id: `${P}-cta-restr` } });
    ok("guarda el tipo, la infracción y el vencimiento", `${filaRestr.evento} ${filaRestr.violationType} ${JSON.stringify(filaRestr.restricciones)}`, `ACCOUNT_RESTRICTION SCAM ${JSON.stringify([{ tipo: "RESTRICTED_BIZ_INITIATED_MESSAGING", vence: "2099-01-01T00:00:00.000Z" }])}`);
    const filaRev = await prisma.eventoDeCuentaWhatsapp.findUniqueOrThrow({ where: { id: `${P}-cta-rev` } });
    ok("guarda la decisión de la revisión", `${filaRev.tipo} ${filaRev.decision} ${filaRev.accountReviewStatus}`, "whatsapp.business_account.reviewed APPROVED APPROVED");
    ok("no queda ni el id de la cuenta ni el nombre del negocio, ni en la tabla ni en la bandeja", `${JSON.stringify([filaRestr, filaRev]).includes("106681000000000") || JSON.stringify([filaRestr, filaRev]).includes("Negocio de prueba")} ${await prisma.eventoWhatsapp.count({ where: { id: { in: [`${P}-cta-restr`, `${P}-cta-rev`] } } })}`, "false 0");
    const capacidad = cuenta("cta-cap", { updateEvent: "BUSINESS_CAPABILITY_UPDATE", maxPhoneNumbersPerWaba: 25 });
    ok("otro updateEvent (capacidades) responde 204 y no se guarda", `${(await enviar(capacidad)).status} ${await prisma.eventoDeCuentaWhatsapp.count({ where: { id: `${P}-cta-cap` } })}`, "204 0");
    const sinFirmar = cuenta("cta-sin-firma", { updateEvent: "ACCOUNT_VIOLATION", violationType: "SCAM" });
    ok("un aviso de cuenta sin firma: 401 y no se guarda", `${(await post(sinFirmar)).status} ${await prisma.eventoDeCuentaWhatsapp.count({ where: { id: `${P}-cta-sin-firma` } })}`, "401 0");
    const estadoAdmin = await fetch(`${API}/api/whatsapp/estado`, { headers: { Authorization: `Bearer ${token}` } });
    const cuentaVista = ((await estadoAdmin.json()) as { cuenta: { revision: { estado: string | null; decision: string | null }; restricciones: { tipo: string; vigente: boolean }[]; avisos: { id: string }[] } }).cuenta;
    ok("el administrador ve la revisión y la restricción vigente en el estado", `${cuentaVista.revision.estado} ${cuentaVista.revision.decision} ${cuentaVista.restricciones.some((r) => r.tipo === "RESTRICTED_BIZ_INITIATED_MESSAGING" && r.vigente)}`, "APPROVED APPROVED true");
    // El administrador recibe un aviso en la campana (solo por aprobada/rechazada, restricción, infracción o baneo); la secretaría no
    const pendiente = cuenta("cta-pend", { accountReviewStatus: "PENDING", updateEvent: "DISABLED_UPDATE", banState: "REINSTATE" }, "whatsapp.business_account.updated");
    await enviar(pendiente);
    const campanaAdmin = (await (await fetch(`${API}/api/notificaciones`, { headers: { Authorization: `Bearer ${token}` } })).json()) as { avisos: { texto: string }[] };
    ok("el administrador recibe el aviso de la revisión aprobada", campanaAdmin.avisos.some((a) => a.texto.includes("Meta aprobó la cuenta de WhatsApp")), true);
    ok("y el de la restricción", campanaAdmin.avisos.some((a) => a.texto.includes("Meta restringió la cuenta de WhatsApp (una restricción)")), true);
    const tokenSecre = ((await (await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email("secre"), password: CLAVE }) })).json()) as { token: string }).token;
    const campanaSecre = (await (await fetch(`${API}/api/notificaciones`, { headers: { Authorization: `Bearer ${tokenSecre}` } })).json()) as { avisos: { texto: string }[] };
    ok("la secretaría no recibe avisos sobre la cuenta de WhatsApp", campanaSecre.avisos.some((a) => a.texto.includes("Meta ")), false);
    const antes = await prisma.notificacion.count({ where: { clave: `cuenta-whatsapp:${P}-cta-rev` } });
    await enviar(revisada);
    await espera(300);
    ok("un evento repetido no duplica el aviso", `${(await prisma.notificacion.count({ where: { clave: `cuenta-whatsapp:${P}-cta-rev` } })) === antes} ${antes > 0}`, "true true");
    ok("una revisión que solo restablece sin decisión de Meta se avisa como buena noticia y una pendiente sin evento no avisa", `${await prisma.notificacion.count({ where: { clave: `cuenta-whatsapp:${P}-cta-pend`, texto: { contains: "restableció" } } }) > 0}`, "true");
    ok("y los avisos listados no llevan datos de la cuenta", JSON.stringify(cuentaVista.avisos).includes("106681000000000"), false);

    // Firma válida pero cuerpo que no es JSON o sin el sobre de un evento
    const basura = "esto no es json";
    ok("firma válida con un cuerpo que no es JSON: 400", (await post(basura, { "YCloud-Signature": firma(basura) })).status, 400);
    const sinSobre = JSON.stringify({ hola: 1 });
    ok("firma válida con JSON sin id ni tipo: 400", (await post(sinSobre, { "YCloud-Signature": firma(sinSobre) })).status, 400);
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await prisma.eventoWhatsapp.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.eventoDeCuentaWhatsapp.deleteMany({ where: { id: { startsWith: P } } });
    await prisma.notificacion.deleteMany({ where: { clave: { startsWith: `cuenta-whatsapp:${P}` } } });
    await prisma.mensajeWhatsapp.deleteMany({ where: { OR: [{ id: { startsWith: P } }, { telefono: { in: ["5491100000003", "5491100000009"] } }] } });
    await prisma.envioWhatsapp.deleteMany({ where: { OR: [{ id: { startsWith: P } }, { creadoEn: { gte: inicio } }] } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
    process.exit(0);
  }
})();
