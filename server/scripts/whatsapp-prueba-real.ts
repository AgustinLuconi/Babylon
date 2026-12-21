// Prueba real, a mano, del aviso de deuda por WhatsApp con YCloud. NO es parte de la batería (manda un mensaje que se cobra).
//
//   pnpm exec tsx scripts/whatsapp-prueba-real.ts preparar
//       Arma un responsable y un alumno de prueba (prefijo prueba-tmp-av, ciclo activo) con el celular de WHATSAPP_SOLO_A,
//       les da dos cuotas vencidas, enciende el aviso de deuda por WhatsApp y revisa la regla: se abre UNA alerta y el aviso queda
//       en el buzón como `pendiente`. No manda nada (ningún enviador corre acá).
//   pnpm exec tsx scripts/whatsapp-prueba-real.ts enviar
//       Corre UNA pasada del enviador (un solo intento, sin reintentos: no queda ningún proceso vivo para repetirlo).
//   pnpm exec tsx scripts/whatsapp-prueba-real.ts estado
//       Muestra cómo quedó el envío (estado, precio, detalle). No manda nada.
//   pnpm exec tsx scripts/whatsapp-prueba-real.ts limpiar
//       Borra todo lo de la prueba y deja la configuración de WhatsApp como estaba.
//
// `preparar` y `enviar` EXIGEN el flag --confirmo-envio-pago (el mensaje real se cobra y lo recibe un número de verdad): sin él
// no hacen nada y salen con código 2. `estado` y `limpiar` no lo necesitan. Nunca entra en la batería (`pruebas/bin/bateria.sh` no
// lo nombra y una prueba de `pnpm test` lo verifica).
//
// Nunca imprime el teléfono completo ni credenciales.
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { container } from "../src/container";
import { fechaHoraEnArgentina } from "../src/core/fechas";
import { leerEntorno } from "../src/modules/whatsapp/whatsapp.entorno";
import { crearMundo, limpiarMundo, P } from "./_mundo-avisos";

const prisma = new PrismaClient();
const uow = new PrismaUnitOfWork(prisma);
const tapado = (t: string) => `…${t.slice(-4)}`;

// Cómo estaba la configuración antes de la prueba (verificado el 2026-12-13): el aviso apagado y nunca conectado.
const ORIGINAL = { avisarPorWhatsapp: false, diasEntreAvisos: 7, recordarCadaDias: null, maximoDeRecordatorios: 3 };

async function restaurarConfiguracion(): Promise<void> {
  await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: ORIGINAL });
  await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: null, whatsappSinSaldoDesde: null } });
}

async function preparar(): Promise<void> {
  const entorno = leerEntorno();
  if (entorno.enPausa) throw new Error("WhatsApp está en pausa (WHATSAPP_EN_PAUSA): la prueba real no corre mientras dure.");
  if (!entorno.apiKey || entorno.soloA.length !== 1) throw new Error("Hace falta la clave de YCloud y exactamente un número en WHATSAPP_SOLO_A.");
  const [numero] = entorno.soloA;
  const previos = await prisma.envioWhatsapp.count({ where: { estado: "pendiente" } });
  if (previos > 0) throw new Error(`Ya hay ${previos} envíos pendientes en el buzón: no sigo para no mandar nada más que lo de la prueba.`);

  const m = await crearMundo(prisma);
  await prisma.padre.update({ where: { id: m.padreId }, data: { telefono: `+${numero}`, nombre: "Responsable", apellido: "De Prueba" } });
  // Un solo alumno con deuda: el otro hijo del mundo queda sin cuotas.
  const hoy = new Date();
  for (const i of [1, 2]) {
    await prisma.cuota.create({ data: { id: `${P}-wa-q${i}`, alumnoId: m.hijo1, mes: i + 2, anio: 2026, montoBase: 1000, descuento: 0, montoFinal: 1000, vencimiento: new Date(`2026-0${i + 2}-10T00:00:00Z`), estado: "vencida" } });
  }
  await prisma.automatizacion.update({ where: { regla: "deuda_cuotas" }, data: { avisarPorWhatsapp: true, diasEntreAvisos: 7, recordarCadaDias: null } });
  await prisma.configuracion.update({ where: { id: "instituto" }, data: { whatsappActivadoDesde: new Date(hoy.getTime() - 60_000) } });
  await uow.runInTransaction((tx) => container.automatizacionService.evaluar(["deuda_cuotas"], tx, "revision", hoy));

  const envios = await prisma.envioWhatsapp.findMany({ where: { alumnoId: m.hijo1 } });
  console.log(`Alerta de deuda abierta y ${envios.length} envío(s) en el buzón para el alumno de prueba:`);
  for (const e of envios) console.log(`  ${e.plantilla} → ${tapado(e.telefono)} · estado ${e.estado} · parámetros ${JSON.stringify(e.parametros)}`);
  const f = fechaHoraEnArgentina(hoy);
  console.log(`Hora en Argentina: ${f.hora}:00 (franja de envío 9–20). Pendientes en total: ${await prisma.envioWhatsapp.count({ where: { estado: "pendiente" } })}`);
}

async function enviar(): Promise<void> {
  const pendientes = await prisma.envioWhatsapp.findMany({ where: { estado: "pendiente" } });
  if (pendientes.length !== 1 || !pendientes[0].alertaId) throw new Error(`Esperaba exactamente 1 envío pendiente y hay ${pendientes.length}: no mando nada.`);
  console.log(`Mando 1 mensaje (${pendientes[0].plantilla}) a ${tapado(pendientes[0].telefono)}…`);
  const n = await container.whatsappService.enviarPendientes(new Date());
  console.log(`El enviador procesó ${n} envío(s).`);
  await estado();
}

async function estado(): Promise<void> {
  const envios = await prisma.envioWhatsapp.findMany({ where: { alertaId: { not: undefined }, alerta: { alumnoId: { startsWith: P } } } });
  if (envios.length === 0) console.log("No hay envíos de la prueba.");
  for (const e of envios) {
    console.log(`  ${e.plantilla} → ${tapado(e.telefono)} · ${e.estado} · intentos ${e.intentos} · precio ${e.precio ?? "—"} ${e.moneda ?? ""} · detalle: ${e.detalle ?? "—"} · id de YCloud ${e.mensajeIdProveedor ? "sí" : "no"}`);
  }
}

async function limpiar(): Promise<void> {
  await limpiarMundo(prisma);
  await restaurarConfiguracion();
  const quedan = await prisma.alumno.count({ where: { id: { startsWith: P } } });
  console.log(`Limpieza hecha. Alumnos de prueba que quedan: ${quedan}. Configuración restaurada.`);
}

export const FLAG_DE_ENVIO_PAGO = "--confirmo-envio-pago";

(async () => {
  const comando = process.argv[2];
  let codigo = 0;
  // Antes de tocar nada: lo que arma o manda un mensaje real no corre sin el flag explícito.
  if ((comando === "preparar" || comando === "enviar") && !process.argv.includes(FLAG_DE_ENVIO_PAGO)) {
    console.error(`"${comando}" prepara o manda un WhatsApp real que se cobra. Si es lo que querés, agregá ${FLAG_DE_ENVIO_PAGO}. No se hizo nada.`);
    process.exit(2);
  }
  try {
    if (comando === "preparar") await preparar();
    else if (comando === "enviar") await enviar();
    else if (comando === "estado") await estado();
    else if (comando === "limpiar") await limpiar();
    else console.log("Uso: preparar | enviar | estado | limpiar");
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    codigo = 1;
  } finally {
    await prisma.$disconnect();
  }
  process.exit(codigo);
})();
