// cubre: whatsapp
// El webhook de estados de Meta: se verifica la suscripción con el token, solo se aceptan pedidos con la firma válida, el estado de un
// envío solo avanza (enviado → entregado → leído, o fallido) y un id desconocido se ignora. Requiere una API en API_URL levantada con
//   PORT=4001 WHATSAPP_APP_SECRET=secreto-de-prueba WHATSAPP_VERIFY_TOKEN=verifica-123 (y credenciales falsas: nunca llama a Meta).
import { createHmac } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { ok } from "./_check";
import { CLAVE, crearMundo, email, limpiarMundo, P } from "./_mundo-avisos";

const API = process.env.API_URL ?? "http://localhost:4001";
const SECRETO = "secreto-de-prueba";
const VERIFICA = "verifica-123";
const prisma = new PrismaClient();
const firma = (cuerpo: string, secreto = SECRETO) => `sha256=${createHmac("sha256", secreto).update(cuerpo).digest("hex")}`;
const estados = (...s: { id: string; status: string; errors?: unknown[] }[]) => JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", statuses: s } }] }] });
const post = (cuerpo: string, cabeceras: Record<string, string> = {}) => fetch(`${API}/api/whatsapp/webhook`, { method: "POST", headers: { "Content-Type": "application/json", ...cabeceras }, body: cuerpo });

(async () => {
  const inicio = new Date();
  const m = await crearMundo(prisma);
  try {
    const alertaId = `${P}-al1`;
    await prisma.alertaAutomatica.create({ data: { id: alertaId, regla: "deuda_cuotas", alumnoId: m.hijo1, cursoId: m.cursoId, nivel: 2, abiertaEn: new Date() } });
    let n = 0;
    const envio = (mensajeIdMeta: string, estado = "enviado") =>
      prisma.envioWhatsapp.create({ data: { id: `${P}-env${++n}`, alertaId, numero: n, regla: "deuda_cuotas", alumnoId: m.hijo1, padreId: m.padreId, telefono: "5491155551234", plantilla: "babylon_cuotas_vencidas", parametros: [], estado, proximoIntentoEn: new Date(), mensajeIdMeta, enviadoEn: new Date() } });
    const estadoDe = async (mensajeIdMeta: string) => (await prisma.envioWhatsapp.findUniqueOrThrow({ where: { mensajeIdMeta } })).estado;
    const enviar = (cuerpo: string) => post(cuerpo, { "X-Hub-Signature-256": firma(cuerpo) });

    // Verificación de la suscripción (GET)
    const ver = (q: string) => fetch(`${API}/api/whatsapp/webhook?${q}`);
    const bien = await ver(`hub.mode=subscribe&hub.verify_token=${VERIFICA}&hub.challenge=12345`);
    ok("GET con el token correcto devuelve el desafío", `${bien.status} ${await bien.text()}`, "200 12345");
    ok("GET con otro token: 403", (await ver("hub.mode=subscribe&hub.verify_token=otro&hub.challenge=1")).status, 403);
    ok("GET con otro modo: 403", (await ver(`hub.mode=unsubscribe&hub.verify_token=${VERIFICA}&hub.challenge=1`)).status, 403);
    ok("GET sin nada: 403", (await ver("")).status, 403);

    // Estados con firma válida: avanzan y no retroceden
    await envio("wamid.A");
    ok("entregado", `${(await enviar(estados({ id: "wamid.A", status: "delivered" }))).status} ${await estadoDe("wamid.A")}`, "200 entregado");
    ok("leído", `${(await enviar(estados({ id: "wamid.A", status: "read" }))).status} ${await estadoDe("wamid.A")}`, "200 leido");
    await enviar(estados({ id: "wamid.A", status: "delivered" }));
    ok("un 'delivered' tardío después de 'read' no retrocede", await estadoDe("wamid.A"), "leido");
    await enviar(estados({ id: "wamid.A", status: "failed", errors: [{ code: 1, title: "x" }] }));
    ok("un 'failed' tardío no pisa un mensaje ya leído", await estadoDe("wamid.A"), "leido");
    await envio("wamid.B");
    await enviar(estados({ id: "wamid.B", status: "read" }));
    ok("leído directo desde enviado (sin 'delivered' antes)", await estadoDe("wamid.B"), "leido");
    await envio("wamid.C");
    await enviar(estados({ id: "wamid.C", status: "failed", errors: [{ code: 131026, title: "Message undeliverable", message: "no tiene WhatsApp" }] }));
    const fallido = await prisma.envioWhatsapp.findUniqueOrThrow({ where: { mensajeIdMeta: "wamid.C" } });
    ok("fallido guarda el motivo", `${fallido.estado} ${fallido.detalle?.includes("131026")}`, "fallido true");
    await envio("wamid.D");
    await enviar(estados({ id: "wamid.D", status: "delivered" }));
    await enviar(estados({ id: "wamid.D", status: "failed", errors: [{ code: 2, title: "y" }] }));
    ok("fallido pisa a entregado", await estadoDe("wamid.D"), "fallido");
    const desconocido = await enviar(estados({ id: "wamid.NO-EXISTE", status: "read" }));
    ok("un id desconocido se ignora con 200", desconocido.status, 200);
    const varios = await enviar(estados({ id: "wamid.E", status: "delivered" }, { id: "wamid.F", status: "read" }));
    ok("varios estados en un pedido sin envíos conocidos: 200", varios.status, 200);

    // Firma inválida o ausente: 403 y no cambia nada
    await envio("wamid.G");
    const cuerpoG = estados({ id: "wamid.G", status: "read" });
    ok("sin firma: 403", (await post(cuerpoG)).status, 403);
    ok("firma con otro secreto: 403", (await post(cuerpoG, { "X-Hub-Signature-256": firma(cuerpoG, "otro") })).status, 403);
    ok("firma de otro cuerpo: 403", (await post(cuerpoG, { "X-Hub-Signature-256": firma(estados({ id: "wamid.G", status: "delivered" })) })).status, 403);
    ok("con firma inválida el envío no cambió", await estadoDe("wamid.G"), "enviado");
    // Una sesión de administrador no reemplaza a la firma
    const login = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email("admin"), password: CLAVE }) });
    const token = ((await login.json()) as { token: string }).token;
    ok("una sesión de administrador no reemplaza a la firma", (await post(cuerpoG, { Authorization: `Bearer ${token}` })).status, 403);
    // Firma válida pero cuerpo que no es JSON
    const basura = "esto no es json";
    ok("firma válida con un cuerpo que no es JSON: 400", (await post(basura, { "X-Hub-Signature-256": firma(basura) })).status, 400);
    ok("un pedido con firma válida y JSON sin statuses: 200", (await enviar(JSON.stringify({ object: "whatsapp_business_account", entry: [] }))).status, 200);
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await prisma.envioWhatsapp.deleteMany({ where: { OR: [{ id: { startsWith: P } }, { creadoEn: { gte: inicio } }] } });
    await limpiarMundo(prisma);
    await prisma.$disconnect();
    process.exit(0);
  }
})();
