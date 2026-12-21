// Prueba manual de la conexión con YCloud, con las credenciales de server/.env. Solo manda a números de WHATSAPP_SOLO_A (aunque
// WHATSAPP_ENTORNO sea produccion), así nunca le llega nada a una familia por error.
//
//   pnpm exec tsx scripts/whatsapp-probar.ts saldo
//       Consulta el saldo de YCloud: confirma que la clave funciona. No manda nada.
//   pnpm exec tsx scripts/whatsapp-probar.ts cuenta
//       Estado de la cuenta de WhatsApp Business del número del instituto (revisión de Meta, verificación del negocio, método de
//       pago, límite de mensajes, restricciones). Solo lee; no muestra nombres, números ni ids. No manda nada.
//   pnpm exec tsx scripts/whatsapp-probar.ts plantillas
//       Estado en YCloud de las 4 plantillas del sistema (no creada, PENDING, APPROVED, REJECTED y por qué). No manda nada.
//   pnpm exec tsx scripts/whatsapp-probar.ts plantillas-crear [--confirmo]
//       Sin --confirmo muestra lo que se va a crear (texto y ejemplo de cada una). Con --confirmo crea en YCloud las que
//       todavía no existen, con el texto de src/modules/whatsapp/whatsapp.plantillas.ts, y Meta las revisa (hasta 24 h).
//   pnpm exec tsx scripts/whatsapp-probar.ts plantilla <549…> <nombre> [idioma] [parámetro…]
//       Manda una plantilla aprobada. Ej.: plantilla 5493584123456 babylon_cuotas_vencidas es_AR "Marta" "de Tomás Pérez (2 cuotas)"
//   pnpm exec tsx scripts/whatsapp-probar.ts ventana <549…>
//       Dice si la ventana de 24 h está abierta para ese número (según los mensajes que llegaron por el webhook).
//   pnpm exec tsx scripts/whatsapp-probar.ts texto <549…> "<texto>"
//       Manda texto libre, solo si la ventana de 24 h está abierta (escribile antes desde ese número al del instituto).
//
// Cada mensaje que sale de verdad se cobra (plantillas utility, y texto libre pasados los 1.000 gratis del mes).
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { formatoPosible } from "../src/modules/whatsapp/whatsapp.reglas";
import { leerEntorno } from "../src/modules/whatsapp/whatsapp.entorno";
import { MensajeroYCloud } from "../src/modules/whatsapp/whatsapp.mensajero.ycloud";
import { CATEGORIA_DE_PLANTILLAS, IDIOMA_DE_PLANTILLAS, PLANTILLAS, textoDelMensaje } from "../src/modules/whatsapp/whatsapp.plantillas";
import { PrismaEnvioWhatsappRepository } from "../src/modules/whatsapp/whatsapp.repository.prisma";

const USO = "Uso: saldo | cuenta | plantillas | plantillas-crear [--confirmo] | plantilla <549…> <nombre> [idioma] [parámetros…] | ventana <549…> | texto <549…> \"<texto>\"";

function salir(mensaje: string, codigo = 1): never {
  console.log(mensaje);
  process.exit(codigo);
}

async function main(): Promise<void> {
  const [comando, numero, ...resto] = process.argv.slice(2);
  if (!comando) salir(USO);
  const entorno = leerEntorno();
  if (!entorno.apiKey || !entorno.remitente) salir("Faltan YCLOUD_API_KEY y YCLOUD_NUMERO_REMITENTE en server/.env");
  const ycloud = new MensajeroYCloud({ apiKey: entorno.apiKey, remitente: entorno.remitente, modo: "solo-pruebas", soloA: entorno.soloA });
  // En pausa solo se consulta (saldo, cuenta, plantillas, ventana): nada que mande un mensaje.
  if (entorno.enPausa && (comando === "plantilla" || comando === "texto")) salir("WhatsApp está en pausa (WHATSAPP_EN_PAUSA): este script no manda mensajes mientras dure.");

  if (comando === "saldo") {
    const r = await ycloud.consultarSaldo();
    salir(r.ok ? `Clave correcta. Saldo: ${r.monto} ${r.moneda}` : `No se pudo consultar el saldo: ${r.motivo}`, r.ok ? 0 : 1);
  }

  if (comando === "cuenta") {
    const remitente = await ycloud.cuentaDelRemitente();
    if (!remitente.ok) salir(`No se pudo leer la cuenta de WhatsApp: ${remitente.motivo}`);
    const r = await ycloud.consultarCuenta(remitente.wabaId);
    if (!r.ok) salir(`No se pudo leer el estado de la cuenta: ${r.motivo}`);
    const c = r.cuenta;
    const v = (x: string | null) => x ?? "(sin dato)";
    const filas: [string, string][] = [
      ["Revisión de Meta (accountReviewStatus)", v(c.accountReviewStatus)],
      ["Verificación del negocio (businessVerificationStatus)", v(c.businessVerificationStatus)],
      ["Método de pago cargado (paymentMethodAttached)", c.paymentMethodAttached === null ? "(sin dato)" : c.paymentMethodAttached ? "sí" : "no"],
      ["Id de facturación (primaryFundingId)", c.primaryFundingIdCargado ? "con valor" : "sin valor"],
      ["Moneda (currency)", v(c.currency)],
      ["Límite de mensajes (whatsappBusinessManagerMessagingLimit)", v(c.whatsappBusinessManagerMessagingLimit)],
      ["Tipo de propiedad (ownershipType)", v(c.ownershipType)],
      ["Portfolio del negocio (businessId)", c.businessIdCargado ? "con valor" : "sin valor"],
      ["Decisión (decision)", v(c.decision)],
      ["Baneo (banState / banDate)", `${v(c.banState)} / ${v(c.banDate)}`],
      ["Violación (violationType)", v(c.violationType)],
      ["Restricciones", c.restricciones.length === 0 ? "ninguna" : c.restricciones.map((x) => `${v(x.tipo)} hasta ${v(x.vence)}`).join("; ")],
    ];
    salir(filas.map(([k, x]) => `${k}: ${x}`).join("\n"), 0);
  }

  if (comando === "plantillas" || comando === "plantillas-crear") {
    const crear = comando === "plantillas-crear";
    const confirmo = crear && numero === "--confirmo";
    const cuenta = await ycloud.cuentaDelRemitente();
    if (!cuenta.ok) salir(`No se pudo leer la cuenta de WhatsApp: ${cuenta.motivo}`);
    let fallas = 0;
    for (const p of PLANTILLAS) {
      const estado = await ycloud.consultarPlantilla(cuenta.wabaId, p.nombre, IDIOMA_DE_PLANTILLAS);
      if (!estado.ok) {
        console.log(`✗ ${p.nombre}: ${estado.motivo}`);
        fallas++;
        continue;
      }
      if (estado.existe) {
        const distinto = estado.texto !== null && estado.texto !== p.texto ? "\n    ⚠ El texto en YCloud no es el del sistema: borrala en YCloud y volvé a crearla." : "";
        console.log(`• ${p.nombre}: ${estado.estado}${estado.motivo ? ` (motivo: ${estado.motivo})` : ""}${distinto}`);
        continue;
      }
      if (!crear) {
        console.log(`• ${p.nombre}: todavía no está creada`);
        continue;
      }
      console.log(`\n${p.nombre} (${CATEGORIA_DE_PLANTILLAS}, ${IDIOMA_DE_PLANTILLAS})\n  Texto:   ${p.texto}\n  Ejemplo: ${textoDelMensaje(p.texto, p.ejemplo)}`);
      if (!confirmo) continue;
      const r = await ycloud.crearPlantilla(cuenta.wabaId, { nombre: p.nombre, idioma: IDIOMA_DE_PLANTILLAS, categoria: CATEGORIA_DE_PLANTILLAS, texto: p.texto, ejemplo: p.ejemplo });
      console.log(r.ok ? `  ✓ Creada: ${r.estado} (Meta la revisa, puede tardar hasta 24 h)` : `  ✗ No se creó: ${r.motivo}`);
      if (!r.ok) fallas++;
    }
    if (crear && !confirmo) console.log("\nNo se creó nada. Si los textos están bien, repetí con --confirmo.");
    salir(fallas === 0 ? "" : `${fallas} con problemas.`, fallas === 0 ? 0 : 1);
  }

  if (!numero || !/^549\d{10}$/.test(numero)) salir(`El número va en formato 549 + 10 dígitos, sin + ni espacios.\n${USO}`);
  if (!ycloud.permiteEnviarA(numero)) salir(`${numero} no está en WHATSAPP_SOLO_A: agregalo ahí para poder probar con él.`);

  if (comando === "plantilla") {
    const [nombre, idioma = "es_AR", ...parametros] = resto;
    if (!nombre) salir(USO);
    const r = await ycloud.enviarPlantilla({ destino: numero, plantilla: nombre, idioma, parametros });
    salir(r.ok ? `YCloud aceptó la plantilla (id ${r.mensajeId}). La entrega se confirma por el webhook.` : `No salió: ${r.motivo}`, r.ok ? 0 : 1);
  }

  const prisma = new PrismaClient();
  try {
    const ultimo = await new PrismaEnvioWhatsappRepository(prisma).ultimoEntrante(numero);
    const formato = formatoPosible(ultimo, new Date());
    if (comando === "ventana") {
      salir(formato === "texto" ? `Ventana abierta: la familia escribió el ${ultimo?.toLocaleString("es-AR")}.` : "Ventana cerrada: solo se puede mandar una plantilla.", 0);
    }
    if (comando === "texto") {
      const texto = resto.join(" ").trim();
      if (!texto) salir(USO);
      if (formato !== "texto") salir("Ventana cerrada: escribile antes desde ese número al del instituto (y que llegue por el webhook).");
      const r = await ycloud.enviarTexto({ destino: numero, texto });
      if (r.ok) await prisma.mensajeWhatsapp.create({ data: { id: r.mensajeId, direccion: "saliente", telefono: numero, tipo: "text", texto, momento: new Date(), estado: "enviado" } });
      salir(r.ok ? `YCloud aceptó el texto (id ${r.mensajeId}).` : `No salió: ${r.motivo}`, r.ok ? 0 : 1);
    }
    salir(USO);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => salir(`Error: ${error instanceof Error ? error.message : String(error)}`));
