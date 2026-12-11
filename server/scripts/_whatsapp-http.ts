// cubre: whatsapp, automatizaciones, cambios-en-vivo
// API de WhatsApp y su configuración por regla: solo administración, rangos validados, cancelar recordatorios pendientes al cambiar
// la configuración, nada de credenciales ni teléfonos completos en las respuestas, y la señal en vivo solo para la administración.
// Requiere una API levantada con credenciales FALSAS de YCloud y sin lista de números de prueba (nunca llama a YCloud):
//   YCLOUD_API_KEY=CLAVE-SECRETA-FALSA YCLOUD_NUMERO_REMITENTE=+5493584000000 WHATSAPP_ENTORNO=prueba (ver pruebas/bin/bateria.sh)
import { PrismaClient } from "@prisma/client";
import { CanalEnMemoria } from "../src/core/adapters/CanalEnMemoria";
import { PrismaUnitOfWork } from "../src/core/adapters/PrismaUnitOfWork";
import { TableroDeAnuncios } from "../src/core/eventos";
import type { Rol, SenalEnVivo } from "../src/core/ports";
import type { EventosDelSistema } from "../src/eventos";
import { PrismaDestinatariosDeCambios } from "../src/modules/cambios/cambio.destinatarios.prisma";
import { suscribirDifusionDeCambios } from "../src/modules/cambios/cambio.difusion";
import { ok } from "./_check";
import { CLAVE, crearMundo, email, limpiarMundo, P } from "./_mundo-avisos";

const API = process.env.API_URL ?? "http://localhost:4000";
const prisma = new PrismaClient();
type Cuenta = "admin" | "secre" | "profe" | "padre";
const tokens = {} as Record<Cuenta, string>;
async function pedir(metodo: string, ruta: string, cuenta: Cuenta, cuerpo?: unknown): Promise<{ status: number; d: any; texto: string }> {
  const r = await fetch(`${API}${ruta}`, { method: metodo, headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens[cuenta]}` }, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const texto = await r.text();
  return { status: r.status, d: texto ? JSON.parse(texto) : null, texto };
}
const estados = async (c: Cuenta, pedidos: [string, string, unknown?][]) => (await Promise.all(pedidos.map(([me, ru, cu]) => pedir(me, ru, c, cu)))).map((r) => r.status).join(",");
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FAR = new Date(Date.now() + 99 * 86_400_000);

(async () => {
  const inicio = new Date();
  const m = await crearMundo(prisma);
  const origen = {
    reglas: await prisma.automatizacion.findMany(),
    conf: await prisma.configuracion.findUnique({ where: { id: "instituto" } }),
  };
  try {
    for (const c of ["admin", "secre", "profe", "padre"] as Cuenta[]) {
      const r = await fetch(`${API}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email(c), password: CLAVE }) });
      tokens[c] = ((await r.json()) as { token: string }).token;
    }
    await prisma.automatizacion.upsert({ where: { regla: "deuda_cuotas" }, update: { activa: true, umbral: 2, avisarPorWhatsapp: false, diasEntreAvisos: 7, recordarCadaDias: null, maximoDeRecordatorios: 3 }, create: { regla: "deuda_cuotas", activa: true, umbral: 2 } });
    await prisma.padre.update({ where: { id: m.padreId }, data: { telefono: "+5491155551234" } });

    // Permisos: solo administración
    const rutas: [string, string, unknown?][] = [["GET", "/api/whatsapp/estado"], ["GET", "/api/whatsapp/envios"], ["PATCH", "/api/whatsapp/horario", { horaDesde: 9, horaHasta: 20 }], ["PATCH", "/api/automatizaciones/deuda_cuotas", { avisarPorWhatsapp: true }]];
    for (const cuenta of ["secre", "profe", "padre"] as Cuenta[]) ok(`${cuenta}: 403 en las rutas de WhatsApp y en la configuración del aviso`, await estados(cuenta, rutas), "403,403,403,403");
    ok("administración: estado, envíos y horario responden 200", await estados("admin", rutas.slice(0, 3)), "200,200,200");

    // Estado: el modo y la franja, sin credenciales
    const estado = await pedir("GET", "/api/whatsapp/estado", "admin");
    ok("el estado trae el modo, la activación, el saldo y la franja", `${estado.d.modo} ${estado.d.horaDesde} ${estado.d.horaHasta} ${"activadoDesde" in estado.d} ${"sinSaldoDesde" in estado.d}`, "solo-pruebas 9 20 true true");
    const mes = estado.d.mes;
    ok("el estado trae el gasto del mes (mensajes, avisos, costos, sin precio)", `${typeof mes?.mensajes} ${typeof mes?.avisos} ${Array.isArray(mes?.costos)} ${typeof mes?.sinPrecio} ${typeof mes?.desde}`, "number number true number string");
    ok("el estado no contiene la clave ni ninguna credencial", /CLAVE-SECRETA-FALSA|apiKey|remitente|secreto|whsec|5493584000000/i.test(estado.texto), false);

    // Rangos de la configuración por regla
    const malos: [string, unknown][] = [
      ["diasEntreAvisos 0", { diasEntreAvisos: 0 }],
      ["diasEntreAvisos 91", { diasEntreAvisos: 91 }],
      ["recordarCadaDias 1", { recordarCadaDias: 1 }],
      ["recordarCadaDias 91", { recordarCadaDias: 91 }],
      ["maximoDeRecordatorios 0", { maximoDeRecordatorios: 0 }],
      ["maximoDeRecordatorios 11", { maximoDeRecordatorios: 11 }],
      ["campo desconocido", { avisarPorWhatsapp: true, otraCosa: 1 }],
      ["avisarPorWhatsapp que no es booleano", { avisarPorWhatsapp: "si" }],
    ];
    for (const [nombre, cuerpo] of malos) ok(`${nombre}: 400`, (await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", cuerpo)).status, 400);
    for (const regla of ["alumno_en_riesgo", "evaluacion_sin_notas"]) ok(`avisarPorWhatsapp en ${regla} (no manda a familias): 400`, (await pedir("PATCH", `/api/automatizaciones/${regla}`, "admin", { avisarPorWhatsapp: true })).status, 400);

    // Guardar la configuración
    const bien = await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", { avisarPorWhatsapp: true, diasEntreAvisos: 5, recordarCadaDias: 4, maximoDeRecordatorios: 2 });
    ok("guardar la configuración del aviso", `${bien.status} ${bien.d.avisarPorWhatsapp} ${bien.d.diasEntreAvisos} ${bien.d.recordarCadaDias} ${bien.d.maximoDeRecordatorios} ${bien.d.avisaFamilia}`, "200 true 5 4 2 true");
    const lista = (await pedir("GET", "/api/automatizaciones", "admin")).d as any[];
    ok("la lista de reglas marca cuáles avisan a la familia", lista.map((r) => `${r.id}:${r.avisaFamilia}`).join(","), "deuda_cuotas:true,inasistencias_seguidas:true,evaluacion_sin_notas:false,alumno_en_riesgo:false");
    const soloUno = await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", { diasEntreAvisos: 6 });
    ok("cambiar un solo campo no toca los otros", `${soloUno.d.diasEntreAvisos} ${soloUno.d.recordarCadaDias} ${soloUno.d.avisarPorWhatsapp}`, "6 4 true");

    // Cancelar recordatorios pendientes al cambiar la configuración
    const alertaId = `${P}-al1`;
    await prisma.alertaAutomatica.create({ data: { id: alertaId, regla: "deuda_cuotas", alumnoId: m.hijo1, cursoId: m.cursoId, nivel: 2, abiertaEn: new Date() } });
    const envio = (id: string, numero: number, extra: Record<string, unknown> = {}) =>
      prisma.envioWhatsapp.create({ data: { id: `${P}-${id}`, alertaId, numero, regla: "deuda_cuotas", alumnoId: m.hijo1, padreId: m.padreId, telefono: "5491155551234", plantilla: numero === 0 ? "babylon_cuotas_vencidas" : "babylon_cuotas_vencidas_recordatorio", parametros: ["Marta", "Tomás", "2"], estado: "pendiente", proximoIntentoEn: FAR, ...extra } });
    await envio("inicial", 0);
    await envio("rec1", 1);
    const estadoDe = async (id: string) => (await prisma.envioWhatsapp.findUniqueOrThrow({ where: { id: `${P}-${id}` } })).estado;
    const sinRecordar = await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", { recordarCadaDias: null });
    ok("recordarCadaDias null: guarda null", `${sinRecordar.status} ${sinRecordar.d.recordarCadaDias}`, "200 null");
    ok("sin recordatorios: el recordatorio pendiente se cancela", await estadoDe("rec1"), "omitido");
    ok("sin recordatorios: el aviso inicial pendiente no se toca", await estadoDe("inicial"), "pendiente");
    await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", { recordarCadaDias: 4 });
    await envio("rec2", 2);
    await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", { avisarPorWhatsapp: false });
    ok("apagar el aviso por WhatsApp cancela los recordatorios pendientes", await estadoDe("rec2"), "omitido");
    ok("y también el aviso inicial que todavía no salió", await estadoDe("inicial"), "omitido");
    await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", { avisarPorWhatsapp: true });
    await envio("rec3", 3);
    // Otro aviso inicial (número 0) de otra alerta: no es un recordatorio, y apagar la regla también lo cancela.
    await prisma.alertaAutomatica.create({ data: { id: `${P}-al2`, regla: "deuda_cuotas", alumnoId: m.hijo2, cursoId: m.cursoId, nivel: 2, abiertaEn: new Date() } });
    await envio("inicial2", 0, { alertaId: `${P}-al2`, alumnoId: m.hijo2 });
    await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", { activa: false });
    ok("apagar la regla cancela los recordatorios pendientes", await estadoDe("rec3"), "omitido");
    ok("apagar la regla cancela también los avisos iniciales pendientes", await estadoDe("inicial2"), "omitido");
    await pedir("PATCH", "/api/automatizaciones/deuda_cuotas", "admin", { activa: true });

    // Lista de envíos: sin teléfono completo ni credenciales
    const envios = await pedir("GET", "/api/whatsapp/envios", "admin");
    const mios = (envios.d.envios as any[]).filter((e) => `${e.id}`.startsWith(P));
    const inicial = mios.find((e) => e.id === `${P}-inicial`);
    ok("la lista trae los envíos con alumno y responsable", `${envios.status} ${mios.length >= 5} ${inicial?.alumnoNombre} ${inicial?.responsableNombre} ${envios.d.porPagina}`, "200 true Tomasav Pruebaav Pruebaav padre 20");
    ok("la lista no muestra el teléfono completo, solo cómo termina", `${envios.texto.includes("5491155551234")} ${inicial?.telefonoFinal}`, "false 1234");
    ok("cada envío dice si fue agrupado y su costo", `${"agrupado" in (inicial ?? {})} ${"precio" in (inicial ?? {})} ${"moneda" in (inicial ?? {})}`, "true true true");
    ok("la lista no contiene credenciales", /TOKEN-SECRETO|mensajeIdProveedor/i.test(envios.texto), false);
    ok("la página 0 es 400", (await pedir("GET", "/api/whatsapp/envios?pagina=0", "admin")).status, 400);
    ok("una página sin resultados responde vacío", `${(await pedir("GET", "/api/whatsapp/envios?pagina=9999", "admin")).d.envios.length}`, "0");

    // Horario
    for (const [desde, hasta] of [[10, 10], [20, 9], [-1, 5], [9, 24], [9.5, 20]]) ok(`horario ${desde}–${hasta}: 400`, (await pedir("PATCH", "/api/whatsapp/horario", "admin", { horaDesde: desde, horaHasta: hasta })).status, 400);
    ok("horario con campos de más: 400", (await pedir("PATCH", "/api/whatsapp/horario", "admin", { horaDesde: 9, horaHasta: 20, otra: 1 })).status, 400);
    const horario = await pedir("PATCH", "/api/whatsapp/horario", "admin", { horaDesde: 10, horaHasta: 21 });
    ok("horario válido: se guarda y el estado lo refleja", `${horario.status} ${(await pedir("GET", "/api/whatsapp/estado", "admin")).d.horaDesde} ${(await pedir("GET", "/api/whatsapp/estado", "admin")).d.horaHasta}`, "200 10 21");

    // La señal en vivo (datos.cambiaron "whatsapp") llega solo a la administración
    const canal = new CanalEnMemoria(async () => true);
    const tablero = new TableroDeAnuncios<EventosDelSistema>();
    suscribirDifusionDeCambios(tablero, canal, new PrismaDestinatariosDeCambios(prisma), async () => "Alguien");
    let n = 0;
    const conectar = (usuarioId: string, rol: Rol) => {
      const recibidas: string[] = [];
      canal.registrar({ sesionId: `s${++n}`, usuarioId, rol, enviar: (s: SenalEnVivo) => void (s.tipo === "cambio" && recibidas.push(`${(s.datos as any).dato}/${(s.datos as any).accion}`)), cerrar: () => {} });
      return recibidas;
    };
    const admin = conectar(m.admin, "admin");
    const secre = conectar(m.secre, "secretario");
    const profe = conectar(m.profe, "profesor");
    const padre = conectar(m.padre, "padre");
    await new PrismaUnitOfWork(prisma).runInTransaction((tx) => tablero.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx));
    await esperar(400);
    ok("la señal de WhatsApp le llega al administrador", admin.join(), "whatsapp/estado");
    ok("y no le llega a secretaría, a un profesor ni a una familia", `${secre.length}${profe.length}${padre.length}`, "000");
  } catch (error) {
    ok("sin excepciones", String(error), "ninguna");
  } finally {
    await prisma.envioWhatsapp.deleteMany({ where: { OR: [{ id: { startsWith: P } }, { creadoEn: { gte: inicio } }] } });
    await limpiarMundo(prisma);
    await prisma.alertaAutomatica.deleteMany({ where: { abiertaEn: { gte: inicio } } });
    await prisma.alertaAutomatica.updateMany({ where: { resueltaEn: { gte: inicio } }, data: { resueltaEn: null, motivoCierre: null } });
    for (const { regla, ...resto } of origen.reglas) await prisma.automatizacion.update({ where: { regla }, data: resto });
    await prisma.configuracion.updateMany({ where: { id: "instituto" }, data: { whatsappActivadoDesde: null, whatsappHoraDesde: origen.conf?.whatsappHoraDesde ?? 9, whatsappHoraHasta: origen.conf?.whatsappHoraHasta ?? 20 } });
    // La API de esta prueba arranca con credenciales falsas y fija la fecha de activación al levantarse: se deja como estaba antes
    // de conectar (null), nunca con la fecha de la prueba.
    await prisma.$disconnect();
    process.exit(0);
  }
})();
