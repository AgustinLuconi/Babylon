# Avisos por WhatsApp a las familias — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cuando se abre una alerta de deuda o de faltas seguidas, mandar un WhatsApp a la familia (con recordatorios, mínimo entre avisos y horario configurables), sin perder ni duplicar mensajes y sin que una prueba toque a una familia real.

**Architecture:** Módulo nuevo `server/src/modules/whatsapp/` (feature-first, 100 % propio). `AutomatizacionService` publica `alertas.abiertas` dentro de su transacción; `whatsapp/` se suscribe y deja un `EnvioWhatsapp` en el buzón de salida en esa misma transacción. Un enviador periódico (cada minuto) reclama envíos con `FOR UPDATE SKIP LOCKED`, llama al puerto `Mensajero` sin transacción abierta y guarda el resultado; la misma tarea crea los recordatorios (los dispara el tiempo). Adaptadores del puerto: Meta Cloud API (`fetch`), registro (sin credenciales) y falso (pruebas).

**Tech Stack:** TypeScript 6, Express 5, Prisma 6 + PostgreSQL 18, zod, `node:test` vía `tsx --test`, React 19 + TanStack Query + Tailwind 4. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-11-25-whatsapp-avisos-design.md`

## Global Constraints

- Feature-first: nada de carpetas `domain/`, `data/`, `presentation/`; `*.entity.ts` no importa Express ni Prisma; services reciben repositorios por constructor y lanzan errores de `core/errors.ts`; `container.ts` es el único lugar que instancia repositorios. server y client no comparten código.
- Todo método de repositorio acepta `tx?: unknown` al final y los services lo reenvían a **cada** llamada dentro de `runInTransaction`. Publicar anuncios siempre dentro de la transacción y pasando `tx`.
- Hora de Argentina siempre vía `core/fechas` (`fechaHoraEnArgentina`, `hoyISOEnArgentina`); nunca `getHours()`/`getUTC*` sobre un instante.
- Sin dependencias nuevas (`fetch` nativo, `node:crypto` para la firma).
- Sin credenciales (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`) el sistema funciona y solo registra. El adaptador de Meta envía de verdad solo con `WHATSAPP_ENTORNO=produccion`; con otro entorno y credenciales, solo a los números de `WHATSAPP_SOLO_A` (lista separada por comas); el resto queda `omitido` con motivo "entorno de prueba". **Nunca** loguear el token ni la respuesta completa de Meta.
- Una sola migración, con respaldo `pg_dump -Fc` en `~/respaldos-babylon/` antes de aplicarla. Nada retroactivo: solo alertas con `abiertaEn` posterior a `Configuracion.whatsappActivadoDesde` (o con esa fecha todavía null = nunca conectado: se registra).
- Valores por defecto: franja 09:00–20:00 (`whatsappHoraDesde` 9, `whatsappHoraHasta` 20), `diasEntreAvisos` 7 (1–90), `recordarCadaDias` null (2–90), `maximoDeRecordatorios` 3 (1–10), reintentos hasta 6 intentos o 24 h.
- Plantillas (categoría Utilidad, idioma `es_AR`): `babylon_cuotas_vencidas` (parámetros: responsable, alumno, cantidad), `babylon_faltas_seguidas` (responsable, alumno, cantidad, curso), `babylon_cuotas_vencidas_recordatorio` (responsable, alumno, cantidad), `babylon_faltas_seguidas_recordatorio` (responsable, alumno, cantidad, curso). Textos exactos en la spec.
- Solo `admin` ve y configura todo esto. Ninguna señal en vivo, pantalla ni endpoint de WhatsApp llega a una familia.
- Pruebas: los scripts de base de datos usan el mundo `prueba-tmp-av` (`_mundo-avisos.ts`), imprimen `etiqueta: real (esperado X)`, y **nunca llaman a Meta** (usan `MensajeroFalso`). `pnpm test` solo cubre funciones puras. Ejecutar lo de la base solo contra datos de prueba y revertir lo que se abra sobre alumnos reales.

## Review Focus

1. Un responsable con celular nulo o malformado no rompe la transacción que abre la alerta: queda `sin-telefono` (Task 4).
2. Un envío reclamado por un enviador no lo reclama otro dentro del arriendo de 5 minutos, y uno cuyo enviador murió vuelve a estar disponible después (Task 2 y 5).
3. Recordatorios no se vuelven acoso: apagar y prender la regla (alertas reabiertas) no reinicia la cuenta ni salta el mínimo entre avisos; nunca con la alerta cerrada; nunca más del máximo (Task 5).
4. Cambiar la configuración con envíos pendientes: apagar los recordatorios o la regla cancela los recordatorios pendientes (`omitido`) (Task 6).
5. La franja horaria se calcula en Argentina aunque el servidor corra en UTC; los bordes 08:59/09:00 y 19:59/20:00 (Task 1).
6. El token nunca aparece en logs, errores guardados ni respuestas de la API (Task 3 y 6).
7. Al conectar por primera vez (de registro a Meta) las alertas ya registradas no reciben recordatorios reales (Task 5).

---

### Task 1: Reglas puras del aviso

**Files:**
- Create: `server/src/modules/whatsapp/whatsapp.entity.ts`, `server/src/modules/whatsapp/whatsapp.reglas.ts`
- Test: `server/tests/whatsapp-reglas.test.ts`

**Interfaces:**
- Produces (`whatsapp.entity.ts`, solo tipos): `ReglaDeFamilia = "deuda_cuotas" | "inasistencias_seguidas"`; `PlantillaId` (las cuatro de arriba); `EstadoEnvio = "pendiente"|"enviado"|"entregado"|"leido"|"fallido"|"omitido"|"sin-telefono"|"error"`; `ModoWhatsapp = "conectado"|"solo-pruebas"|"sin-conectar"`; `EnvioWhatsapp { id; alertaId; numero: number; regla: ReglaDeFamilia; alumnoId: string; padreId: string|null; telefono: string|null; plantilla: PlantillaId; parametros: string[]; estado: EstadoEnvio; intentos: number; proximoIntentoEn: Date; mensajeIdMeta: string|null; detalle: string|null; creadoEn: Date; enviadoEn: Date|null }` (`detalle` = motivo de `omitido`/`sin-telefono` o error corto, nunca credenciales); `ConfigDeAviso { avisarPorWhatsapp: boolean; diasEntreAvisos: number; recordarCadaDias: number|null; maximoDeRecordatorios: number }`; `FranjaHoraria { horaDesde: number; horaHasta: number }`.
- Produces (`whatsapp.reglas.ts`, puras): `telefonoParaMeta(telefono: string|null): string|null`; `dentroDeLaFranja(ahora: Date, franja: FranjaHoraria): boolean`; `proximoMomentoPermitido(desde: Date, franja: FranjaHoraria): Date`; `alertaElegible(abiertaEn: Date, activadoDesde: Date|null): boolean`; `decidirAvisoInicial(a: { config: ConfigDeAviso; abiertaEn: Date; activadoDesde: Date|null; ultimoEnvioDelCaso: Date|null; ahora: Date }): { crear: true } | { crear: false; motivo: "apagado"|"no-activado"|"repetido" }`; `recordatorioCorresponde(a: { config: ConfigDeAviso; abiertaEn: Date; activadoDesde: Date|null; ultimo: { estado: EstadoEnvio; creadoEn: Date; enviadoEn: Date|null } | null; inicialEnviado: boolean; recordatoriosHechos: number; hayPendiente: boolean; ahora: Date }): boolean`; `esperaDeReintentoMs(intentos: number): number`; `reintentosAgotados(intentos: number, primerIntento: Date, ahora: Date): boolean`; `plantillaPara(regla: ReglaDeFamilia, numero: number): PlantillaId`; `parametrosDePlantilla(a: { regla: ReglaDeFamilia; responsable: string; alumno: string; nivel: number; curso: string|null }): string[]`.

- [ ] **Step 1: Escribir los tests (fallan)** en `whatsapp-reglas.test.ts`, usando instantes UTC (el servidor puede estar en cualquier huso; Argentina = UTC−3). Casos con sus valores:
  - `telefonoParaMeta`: `"+5491155551234"` → `"5491155551234"`; `null` → `null`; `"1155551234"` y `"abc"` → `null` (solo se acepta el formato ya normalizado `+549` + 10 dígitos).
  - `dentroDeLaFranja` con franja 9–20: `2026-11-25T11:59:00Z` false; `…T12:00:00Z` true; `…T22:59:00Z` true; `…T23:00:00Z` false.
  - `proximoMomentoPermitido`: `…T07:00:00Z` (04:00 AR) → `2026-11-25T12:00:00Z`; `…T23:30:00Z` (20:30 AR) → `2026-11-26T12:00:00Z`; dentro de la franja devuelve el mismo instante.
  - `decidirAvisoInicial`: `{ crear: true }` con regla encendida, alerta posterior a `activadoDesde` y sin envío previo; `motivo "apagado"` con `avisarPorWhatsapp: false`; `"no-activado"` si `abiertaEn` es anterior a `activadoDesde`; `"repetido"` si el último envío del caso fue hace 6 días con `diasEntreAvisos: 7`, y `{ crear: true }` si fue hace exactamente 7 días; `activadoDesde: null` es elegible.
  - `recordatorioCorresponde`: true cuando el último envío fue `enviado` hace exactamente `recordarCadaDias` días; false hace un día menos; false con `recordatoriosHechos === maximoDeRecordatorios`; false con `hayPendiente`; false con `inicialEnviado: false`; false con `recordarCadaDias: null`; false con `avisarPorWhatsapp: false`; false si la alerta no es elegible; el "hace N días" se mide desde `enviadoEn` y, si es null, no corresponde.
  - `esperaDeReintentoMs(1..5)` = 1, 5, 15, 60, 180 minutos en ms; `reintentosAgotados(6, …)` true; `reintentosAgotados(2, hace 25 h, ahora)` true; `reintentosAgotados(2, hace 1 h, ahora)` false.
  - `plantillaPara("deuda_cuotas", 0)` = `babylon_cuotas_vencidas`, `("deuda_cuotas", 2)` = `babylon_cuotas_vencidas_recordatorio`, y lo análogo para faltas; `parametrosDePlantilla` deuda → `["Marta","Tomás Pérez","3"]`; faltas → `["Marta","Tomás Pérez","3","Inglés Kids"]` (curso null → `"su curso"`).
- [ ] **Step 2: Correr** `cd server && pnpm exec tsx --test tests/whatsapp-reglas.test.ts`. Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implementar** `whatsapp.entity.ts` y `whatsapp.reglas.ts` con las firmas de Interfaces. La franja usa `fechaHoraEnArgentina(...).hora` (`horaDesde <= hora < horaHasta`); `proximoMomentoPermitido` avanza hasta la próxima `horaDesde:00` de Argentina (sin horario de verano, un día = 24 h). `recordatorioCorresponde` y `decidirAvisoInicial` comparan en milisegundos con `ahora - referencia >= días * 86_400_000`.
- [ ] **Step 4: Correr** el mismo comando y luego `pnpm test`. Expected: PASS, suite completa verde.
- [ ] **Step 5: Commit** `git add server/src/modules/whatsapp server/tests/whatsapp-reglas.test.ts && git commit -m "WhatsApp: reglas puras del aviso (franja, mínimo entre avisos, recordatorios, reintentos)"`.

---

### Task 2: Base de datos y repositorio del buzón de salida

**Files:**
- Modify: `server/prisma/schema.prisma` (`Automatizacion`, `Configuracion`, nuevo `EnvioWhatsapp`), `server/src/modules/automatizaciones/automatizacion.entity.ts` (`ConfigDeRegla`), `server/src/modules/automatizaciones/automatizacion.repository.ts` y `.prisma.ts` (`aConfig`, `actualizarConfig`), `server/src/modules/configuraciones/configuracion.entity.ts`, `server/scripts/_mundo-avisos.ts` (`limpiarMundo` borra los envíos de las alertas del mundo antes que las alertas)
- Create: migración `whatsapp_avisos`, `server/src/modules/whatsapp/whatsapp.repository.ts`, `whatsapp.repository.prisma.ts`, `server/scripts/_whatsapp-repo.ts`

**Interfaces:**
- Consumes: tipos de la Task 1.
- Produces: `ConfigDeRegla` gana `avisarPorWhatsapp`, `diasEntreAvisos`, `recordarCadaDias`, `maximoDeRecordatorios` (mismos nombres y defaults que `ConfigDeAviso`); `actualizarConfig(regla, cambios: Partial<Pick<ConfigDeRegla, …los cuatro nuevos + "activa"|"umbral"|"ultimaRevisionEn">>, tx?)`. `Configuracion` gana `whatsappActivadoDesde: Date|null`, `whatsappHoraDesde: number`, `whatsappHoraHasta: number`. Modelo Prisma `EnvioWhatsapp` con columnas = campos de la entidad, `@@unique([alertaId, numero])`, `mensajeIdMeta` único, FK `alertaId` → `AlertaAutomatica` RESTRICT (`alumnoId`/`padreId` son texto sin FK: el historial sobrevive a un borrado), índice `[estado, proximoIntentoEn]`.
- Produces (`whatsapp.repository.ts`): `interface EnvioWhatsappRepository extends Repository<EnvioWhatsapp>` con `crearSiNoExiste(envio: EnvioWhatsapp, tx?): Promise<boolean>` (`createMany skipDuplicates`; true si insertó); `ultimoEnvioDelCaso(regla, alumnoId, cursoId: string|null, tx?): Promise<Date|null>` (`creadoEn` del más reciente en estado pendiente/enviado/entregado/leido, uniendo con `AlertaAutomatica` por el curso); `reclamarPendientes(ahora: Date, limite: number, tx?): Promise<EnvioWhatsapp[]>` (selecciona `pendiente` con `proximoIntentoEn <= ahora` `FOR UPDATE SKIP LOCKED`, y en la misma sentencia corre `proximoIntentoEn` 5 minutos adelante e incrementa `intentos`: es el arriendo); `actualizarParcial(id, cambios: Cambios<EnvioWhatsapp>, tx?)`; `buscarPorMensajeIdMeta(id, tx?)`; `cancelarRecordatoriosPendientes(regla: ReglaDeFamilia, detalle: string, tx?): Promise<number>` (los `pendiente` con `numero > 0` pasan a `omitido`); `candidatosARecordar(reglas: ReglaDeFamilia[], tx?): Promise<{ alertaId; regla; alumnoId; cursoId: string|null; nivel: number; abiertaEn: Date; ultimo: {…}|null; inicialEnviado: boolean; recordatoriosHechos: number; hayPendiente: boolean }[]>` (alertas abiertas de esas reglas con sus datos de envíos); `listarRecientes(pagina: number, porPagina: number, tx?): Promise<{ filas: (EnvioWhatsapp & { alumnoNombre: string|null; responsableNombre: string|null })[]; total: number }>`.

- [ ] **Step 1: Respaldo.** `mkdir -p ~/respaldos-babylon && docker exec <contenedor postgres> pg_dump -U <usuario> -Fc <base> > ~/respaldos-babylon/antes-whatsapp-$(date +%Y%m%d).dump` (credenciales de `server/.env`). Verificar que el archivo no está vacío. Expected: archivo > 0 bytes.
- [ ] **Step 2: Escribir `scripts/_whatsapp-repo.ts` (falla)** con el mundo de prueba: (a) `crearSiNoExiste` el mismo `(alertaId, numero)` dos veces → `true` y luego `false`, una sola fila; (b) `reclamarPendientes` dos veces seguidas sin esperar → la segunda devuelve 0 (arriendo) y la fila queda con `intentos: 1`; con `proximoIntentoEn` en el pasado de nuevo, vuelve a salir; (c) dos `reclamarPendientes` concurrentes (`Promise.all`) sobre 5 envíos devuelven conjuntos disjuntos que suman 5; (d) `ultimoEnvioDelCaso` ignora los `omitido`/`sin-telefono`; (e) `cancelarRecordatoriosPendientes` toca solo `numero > 0`. Correr `pnpm exec tsx scripts/_whatsapp-repo.ts | python3 ../pruebas/bin/chequear.py`. Expected: falla (no existe).
- [ ] **Step 3: Esquema y migración.** Editar `schema.prisma` como indica Interfaces; `cd server && pnpm prisma:migrate --name whatsapp_avisos`; revisar el SQL generado (no debe borrar nada); `pnpm prisma:generate`. Expected: migración aplicada, `pnpm typecheck` con errores solo en lo que falta implementar.
- [ ] **Step 4: Implementar** el puerto y `PrismaEnvioWhatsappRepository` (`client(tx)`: `(tx as Prisma.TransactionClient | undefined) ?? this.prisma`; el `reclamar` con `$queryRaw` + `UPDATE … RETURNING`), y ajustar `aConfig`/`actualizarConfig` de automatizaciones y la entidad `Configuracion`; `obtener()` de `PrismaConfiguracionRepository` ya devuelve las columnas nuevas. Actualizar `limpiarMundo`.
- [ ] **Step 5: Correr** el script (Expected: todo "bien"), `pnpm typecheck` y `pnpm test` (Expected: verdes).
- [ ] **Step 6: Commit** `git add server/prisma server/src server/scripts && git commit -m "WhatsApp: tabla de envíos, configuración por regla y repositorio del buzón de salida"`.

---

### Task 3: Puerto `Mensajero` y sus adaptadores

**Files:**
- Create: `server/src/modules/whatsapp/whatsapp.mensajero.ts`, `whatsapp.mensajero.meta.ts`, `whatsapp.mensajero.registro.ts`, `whatsapp.mensajero.falso.ts`, `whatsapp.entorno.ts`
- Test: `server/tests/whatsapp-mensajero.test.ts`

**Interfaces:**
- Consumes: `PlantillaId`, `ModoWhatsapp` (Task 1).
- Produces: `PedidoDeEnvio { destino: string; plantilla: PlantillaId; idioma: "es_AR"; parametros: string[] }`; `ResultadoDeEnvio = { ok: true; mensajeId: string } | { ok: false; definitivo: boolean; motivo: string }`; `interface Mensajero { readonly modo: ModoWhatsapp; permiteEnviarA(destino: string): boolean; enviarPlantilla(pedido: PedidoDeEnvio): Promise<ResultadoDeEnvio> }`.
  `EntornoWhatsapp { token?: string; phoneNumberId?: string; entorno?: string; soloA: string[]; appSecret?: string; verifyToken?: string; versionGraph: string }` y `leerEntorno(env: NodeJS.ProcessEnv = process.env): EntornoWhatsapp`; `elegirMensajero(e: EntornoWhatsapp, fetchFn?: typeof fetch, baseUrl?: string): Mensajero` (sin token o sin phoneNumberId → `MensajeroDeRegistro`, modo `sin-conectar`; con credenciales y entorno `produccion` → `MensajeroMeta`, `conectado`, `permiteEnviarA` siempre true; con credenciales y otro entorno → `MensajeroMeta` con `permiteEnviarA` solo para `soloA`, modo `solo-pruebas`). `MensajeroFalso` con `constructor(respuestas: ResultadoDeEnvio[] | ((p: PedidoDeEnvio) => ResultadoDeEnvio))` y `enviados: PedidoDeEnvio[]`; `MensajeroDeRegistro` responde `{ ok: true, mensajeId: "registro:<uuid>" }` y deja constancia con `console.log` sin el teléfono completo.

- [ ] **Step 1: Escribir tests (fallan)** con un `http.createServer` local como Graph API falsa (baseUrl `http://127.0.0.1:<puerto>`): (a) `MensajeroMeta` manda `POST /<versión>/<phoneNumberId>/messages` con `Authorization: Bearer <token>`, `to`, `type: "template"`, nombre e idioma de la plantilla y los parámetros de texto en orden (el cuerpo exacto se toma de la documentación oficial vigente de la Cloud API al implementar, ya que la spec lo deja al implementador; el test fija ese cuerpo); respuesta 200 `{"messages":[{"id":"wamid.ABC"}]}` → `{ ok: true, mensajeId: "wamid.ABC" }`; (b) 429, 500 y conexión rechazada → `definitivo: false`; (c) 400 con error de Meta "número sin WhatsApp" (código 131026) y 400 de plantilla inexistente (132001) → `definitivo: true`; (d) con el token `"TOKEN-SECRETO"`, ni el `motivo` devuelto ni lo que se imprime en consola lo contienen, y el `motivo` tiene como máximo 200 caracteres; (e) `elegirMensajero`: sin credenciales → modo `sin-conectar`; credenciales + `produccion` → `conectado`; credenciales + `staging` con `soloA: ["5491155551234"]` → `solo-pruebas`, `permiteEnviarA("5491155551234")` true y `permiteEnviarA("5493515550000")` false; `leerEntorno` parte `WHATSAPP_SOLO_A="a, b ,c"` en `["a","b","c"]`.
- [ ] **Step 2: Correr** `pnpm exec tsx --test tests/whatsapp-mensajero.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implementar** los cuatro archivos y `whatsapp.entorno.ts`. `MensajeroMeta` usa `fetch` con timeout de 15 s (`AbortSignal.timeout`); clasifica transitorio = error de red, 408, 429, 5xx; definitivo = el resto de los 4xx. Para el `motivo` toma solo `error.message`/`error.code` de la respuesta, recortado, jamás el cuerpo entero ni los encabezados. Versión de Graph por defecto: la vigente al implementar, configurable con `WHATSAPP_GRAPH_VERSION`.
- [ ] **Step 4: Correr** el test y `pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `git add server/src/modules/whatsapp server/tests/whatsapp-mensajero.test.ts && git commit -m "WhatsApp: puerto Mensajero con adaptadores de Meta, registro y falso"`.

---

### Task 4: Encolar el aviso inicial al abrirse una alerta

**Files:**
- Modify: `server/src/modules/automatizaciones/automatizacion.eventos.ts` (anuncio `alertas.abiertas`), `automatizacion.service.ts` (`evaluar` lo publica), `server/src/eventos.ts` (suma `EventosWhatsapp`), `server/src/container.ts`
- Create: `server/src/modules/whatsapp/whatsapp.eventos.ts`, `whatsapp.destinos.ts` (puerto), `whatsapp.destinos.prisma.ts`, `whatsapp.service.ts`, `whatsapp.suscripciones.ts`, `server/scripts/_whatsapp-encolar.ts`

**Interfaces:**
- Consumes: Task 1 (reglas), Task 2 (`EnvioWhatsappRepository`, `ConfigDeRegla`), `AutomatizacionRepository.obtenerConfig`, `ConfiguracionRepository.obtener`.
- Produces: anuncio `"alertas.abiertas": { alertas: { id: string; regla: ReglaId; alumnoId: string|null; cursoId: string|null; nivel: number; abiertaEn: Date }[] }`, publicado dentro de la transacción de `evaluar` solo si `cambios.abrir.length > 0`. Puerto `DestinosDeAviso { destinoDe(alumnoId: string, cursoId: string|null, tx?): Promise<{ padreId: string|null; responsable: string; telefono: string|null; alumno: string; curso: string|null } | null>; estadoDeAlerta(alertaId: string, tx?): Promise<{ abierta: boolean; nivel: number } | null> }` (lectura cruzada sobre Prisma, como `reportes/`; un adulto que estudia solo usa su propia ficha porque su `padreId` es ella misma). `class WhatsappService { constructor(envios: EnvioWhatsappRepository, automatizaciones: AutomatizacionRepository, configuracion: ConfiguracionRepository, destinos: DestinosDeAviso, mensajero: Mensajero, unitOfWork: UnitOfWork, anuncios: Publicador<EventosCambios> = sinAnuncios()); encolarAvisos(alertas: AlertaAbierta[], tx: unknown, ahora?: Date): Promise<void> }`. `suscribirWhatsapp(tablero, servicio)` registra `alPublicarse("alertas.abiertas")`; en `container.ts` va **después** de `suscribirAutomatizaciones` y `suscribirAvisos` y no toma ningún bloqueo de regla.

- [ ] **Step 1: Escribir `_whatsapp-encolar.ts` (falla)** sobre el mundo de prueba con `MensajeroFalso`: (a) con `avisarPorWhatsapp` encendido y `whatsappActivadoDesde` en el pasado, abrir una alerta de deuda (`evaluar`) deja exactamente 1 envío `pendiente` con `numero 0`, plantilla `babylon_cuotas_vencidas`, teléfono en formato Meta y parámetros `[responsable, alumno, "2"]`; revisar la regla otras 3 veces no suma envíos; (b) con la regla apagada para WhatsApp no se crea nada; (c) una alerta con `abiertaEn` anterior a `whatsappActivadoDesde` no se avisa; (d) apagar y prender la regla (alertas reabiertas) dentro de `diasEntreAvisos` no crea envío nuevo; con `diasEntreAvisos: 1` y el envío viejo con `creadoEn` de hace 2 días sí; (e) responsable con `telefono` null o `"basura"` → fila `sin-telefono` con `detalle`, y la alerta igual queda abierta (no rompe la transacción); (f) abierta de madrugada (instante a las 04:00 AR) → `proximoIntentoEn` a las 09:00; (g) inasistencias → plantilla de faltas con el curso como 4º parámetro; (h) un adulto que estudia solo recibe en su propia ficha; (i) si `evaluar` falla después de encolar, no queda ni el envío ni la alerta (rollback). Correr. Expected: falla.
- [ ] **Step 2: Implementar** el anuncio en `automatizacion.eventos.ts` y su publicación en `evaluar` (después de `crearAlertas`, con las alertas abiertas de esta pasada); `WhatsappService.encolarAvisos` (solo `deuda_cuotas` e `inasistencias_seguidas`: lee la config de la regla, `decidirAvisoInicial` con `ultimoEnvioDelCaso`, `destinoDe`, `telefonoParaMeta`, `proximoMomentoPermitido`, `crearSiNoExiste`); `PrismaDestinosDeAviso`; wiring en `container.ts` (exponer `whatsappService` y `mensajero`: `elegirMensajero(leerEntorno())`) y en `eventos.ts`.
- [ ] **Step 3: Correr** el script (Expected: todo "bien"), `pnpm typecheck`, `pnpm test`, y `pnpm exec tsx scripts/_automatizacion-bloqueos.ts | python3 ../pruebas/bin/chequear.py` (Expected: sin "mal": el orden de bloqueos no cambió).
- [ ] **Step 4: Commit** `git add server && git commit -m "WhatsApp: se encola el aviso inicial dentro de la transacción que abre la alerta"`.

---

### Task 5: Enviador, reintentos y recordatorios

**Files:**
- Modify: `server/src/modules/whatsapp/whatsapp.service.ts`, `server/src/server.ts` (arranca el enviador), `server/src/container.ts`
- Create: `server/src/modules/whatsapp/whatsapp.scheduler.ts`, `server/scripts/_whatsapp-enviar.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces (en `WhatsappService`): `enviarPendientes(ahora?: Date): Promise<number>` (cantidad enviada); `crearRecordatorios(ahora?: Date): Promise<number>` (cantidad creada); `fijarActivacionSiCorresponde(ahora?: Date): Promise<void>` (si `mensajero.modo !== "sin-conectar"` y `Configuracion.whatsappActivadoDesde` es null, lo fija en `ahora`; se llama al arrancar y al encender una regla). `iniciarWhatsapp(servicio: WhatsappService): void` en `whatsapp.scheduler.ts`: `fijarActivacionSiCorresponde` al arrancar y cada 60 s `programarTareaPeriodica("whatsapp", 60_000, …)` corre `crearRecordatorios` y luego `enviarPendientes`; además `container` expone un `dispararEnvio()` que el anuncio post-confirmación de `alertas.abiertas` usa (`alConfirmarse`) para enviar enseguida.
- Flujo de `enviarPendientes`: si `!dentroDeLaFranja(ahora, franja)` devuelve 0; reclama hasta 20 en una transacción corta (`reclamarPendientes`); **por cada uno, fuera de toda transacción**: lee `estadoDeAlerta` y, si la alerta está cerrada, o (`numero > 0`) los recordatorios de la regla ya no están activos, marca `omitido` con `detalle`; si `!mensajero.permiteEnviarA(telefono)` marca `omitido` "entorno de prueba"; si no, `enviarPlantilla`. Resultado ok → `enviado` + `mensajeIdMeta` + `enviadoEn`; transitorio → si `reintentosAgotados(intentos, creadoEn, ahora)` queda `error`, si no `proximoIntentoEn = proximoMomentoPermitido(ahora + esperaDeReintentoMs(intentos))`; definitivo → `error` con el motivo. Cada actualización corre en su transacción y publica `datos.cambiaron` `{ dato: "whatsapp", accion: "estado", ids: {} }`. No toma el bloqueo de ninguna regla.
- Flujo de `crearRecordatorios`: `candidatosARecordar`, y para cada uno `recordatorioCorresponde` (config de su regla); crea `numero = recordatoriosHechos + 1` con `plantillaPara`, el `nivel` **actual** de la alerta y el destino actual, `crearSiNoExiste`.

- [ ] **Step 1: Escribir `_whatsapp-enviar.ts` (falla)** con `MensajeroFalso`: (a) `enviarPendientes` con un pendiente vencido lo pasa a `enviado` con `mensajeIdMeta` y `enviadoEn`, y el falso recibió 1 pedido; (b) fuera de la franja (ahora a las 03:00 AR) envía 0; (c) alerta cerrada antes de enviar → `omitido` y el falso no recibe nada; (d) transitorio → sigue `pendiente`, `intentos` 1 y `proximoIntentoEn` posterior; al 6º transitorio → `error`; definitivo → `error` al primer intento; (e) dos `enviarPendientes` concurrentes con 5 pendientes mandan cada uno una sola vez (el falso recibe 5 pedidos distintos); (f) un envío reclamado cuyo enviador "murió" (no se actualizó) no se reenvía antes de 5 min y sí después; (g) recordatorios: con `recordarCadaDias: 3`, aviso inicial `enviado` hace 3 días y alerta abierta → `crearRecordatorios` crea `numero 1` con plantilla `…_recordatorio` y el nivel actual (subir la deuda a 4 → parámetro `"4"`); correrlo dos veces no crea otro; con `maximoDeRecordatorios: 1` el segundo ciclo no crea nada; con la alerta cerrada no crea; con el inicial `sin-telefono`/`omitido`/`error` no crea; con un pendiente existente no crea; (h) apagar y prender la regla (alerta reabierta) no reinicia: no se crea aviso inicial por el mínimo entre avisos y el reabierto no recibe recordatorio sin inicial enviado propio; (i) conexión por primera vez: con `whatsappActivadoDesde` null y modo `sin-conectar`, las alertas registradas se tratan como elegibles; tras `fijarActivacionSiCorresponde` con un mensajero `conectado`, esas alertas viejas ya no generan recordatorios; con `sin-conectar` no fija nada; (j) un envío de modo registro queda `enviado` con `mensajeIdMeta` que empieza con `registro:`. Correr. Expected: falla.
- [ ] **Step 2: Implementar** los métodos de servicio, el scheduler y su arranque en `server.ts` (junto a `iniciarAutomatizaciones`), y el anuncio post-confirmación en el wiring de `container.ts`.
- [ ] **Step 3: Correr** el script (Expected: todo "bien"), `pnpm typecheck` y `pnpm test`.
- [ ] **Step 4: Commit** `git add server && git commit -m "WhatsApp: enviador con reintentos, arriendo de envíos y recordatorios"`.

---

### Task 6: Configuración y API (solo administración)

**Files:**
- Modify: `server/src/modules/automatizaciones/automatizacion.schema.ts`, `automatizacion.service.ts` (`actualizar`, `ReglaConEstado`), `automatizacion.entity.ts` (`DefinicionDeRegla.avisaFamilia: boolean`), `automatizacion.eventos.ts`, `server/src/modules/cambios/cambio.entity.ts` (`TipoDato` suma `"whatsapp"`), `cambio.destinatarios.prisma.ts` (solo `admin`), `server/src/server.ts`, `server/src/container.ts`, `server/scripts/_ciclo-bloqueado.ts` (clasificar `PATCH /api/whatsapp/horario` como exenta)
- Create: `server/src/modules/whatsapp/whatsapp.controller.ts`, `whatsapp.routes.ts`, `whatsapp.schema.ts`, `server/scripts/_whatsapp-http.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: `PATCH /api/automatizaciones/:regla` acepta además `avisarPorWhatsapp: boolean`, `diasEntreAvisos: number` (1–90), `recordarCadaDias: number|null` (null o 2–90), `maximoDeRecordatorios: number` (1–10); sigue siendo `.strict()` y se rechaza (400) cualquiera de estos campos en una regla con `avisaFamilia: false` y un valor fuera de rango. `ReglaConEstado` suma `avisaFamilia` y los cuatro campos. Al cambiar cualquiera de ellos se publica `"alertas.avisoConfigurado": { regla: ReglaId }` (dentro de la transacción) y `whatsapp/` lo atiende: si `avisarPorWhatsapp` pasa a false, o `recordarCadaDias` pasa a null, o la regla se apaga, `cancelarRecordatoriosPendientes(regla, "Recordatorios desactivados")`; al encender por primera vez llama `fijarActivacionSiCorresponde`. `GET /api/whatsapp/estado` → `{ modo: ModoWhatsapp; activadoDesde: string|null; horaDesde: number; horaHasta: number }` (nunca devuelve token ni ids de Meta); `GET /api/whatsapp/envios?pagina=` → `{ envios: { id; numero; regla; plantilla; estado; detalle; alumnoNombre; responsableNombre; creadoEn; enviadoEn }[]; total; porPagina: 20 }` (sin teléfono completo: solo los últimos 4 dígitos); `PATCH /api/whatsapp/horario` `{ horaDesde, horaHasta }` (enteros 0–23, desde < hasta, `.strict()`). Todo `requireRole("admin")`.

- [ ] **Step 1: Escribir `_whatsapp-http.ts` (falla)** por HTTP con las cuentas del mundo de prueba: admin puede todo; secretaría, profesor y padre reciben 403 en las tres rutas y en el PATCH con campos de WhatsApp; `diasEntreAvisos: 0` y `91`, `recordarCadaDias: 1` y `91`, `maximoDeRecordatorios: 11` → 400; `avisarPorWhatsapp` sobre `alumno_en_riesgo` → 400; `recordarCadaDias: null` → 200 y cancela un recordatorio `pendiente` (queda `omitido`) pero no toca los avisos iniciales pendientes; apagar la regla cancela los recordatorios pendientes; horario `{10, 10}` y `{20, 9}` → 400; la respuesta de `/estado` no contiene la cadena del token cuando `WHATSAPP_TOKEN` está seteado en el entorno de la prueba; `/envios` no expone el teléfono completo; el cambio llega por SSE solo al admin (`datos.cambiaron` dato `whatsapp`), no a secretaría ni a una familia. Correr. Expected: falla.
- [ ] **Step 2: Implementar** schema, service (`actualizar` valida rangos con la misma forma que el umbral y publica el anuncio), suscripción, controller, routes, montaje en `server.ts` (`app.use("/api/whatsapp", …)`), `TipoDato`, destinatarios, y la clasificación en `_ciclo-bloqueado.ts` (rutas exentas: no pertenecen a un ciclo).
- [ ] **Step 3: Correr** `bash ../pruebas/bin/api.sh start`, el script (Expected: todo "bien"), `_ciclo-bloqueado.ts` (Expected: sin "ruta sin clasificar"), `_cambios-destinatarios.ts`, `pnpm typecheck`, `pnpm test`; `bash ../pruebas/bin/api.sh stop`.
- [ ] **Step 4: Commit** `git add server && git commit -m "WhatsApp: configuración por regla, horario y API de estado y envíos (solo admin)"`.

---

### Task 7: Webhook de estados de Meta

**Files:**
- Modify: `server/src/server.ts` (ruta del webhook montada **antes** de `express.json()` con `express.raw({ type: "application/json" })`), `server/src/modules/whatsapp/whatsapp.service.ts`, `server/scripts/_ciclo-bloqueado.ts` (clasificar `POST /api/whatsapp/webhook` como exenta y sin sesión)
- Create: `server/src/modules/whatsapp/whatsapp.webhook.ts` (puro: `firmaValida`, `estadosDeMeta`), `whatsapp.webhook.routes.ts`, `server/tests/whatsapp-webhook.test.ts`, `server/scripts/_whatsapp-webhook-http.ts`

**Interfaces:**
- Consumes: `EnvioWhatsappRepository.buscarPorMensajeIdMeta`/`actualizarParcial`, `EntornoWhatsapp.appSecret`/`verifyToken`.
- Produces: `firmaValida(cuerpoCrudo: Buffer, encabezado: string|undefined, appSecret: string|undefined): boolean` (HMAC-SHA256 hex con `crypto.timingSafeEqual`; sin secreto o sin encabezado → false); `estadosDeMeta(cuerpo: unknown): { mensajeId: string; estado: "entregado"|"leido"|"fallido"; motivo?: string }[]` (lee `entry[].changes[].value.statuses[]`; el formato exacto se confirma en la documentación oficial al implementar); `WhatsappService.registrarEstadoDeMeta(cambios): Promise<void>` (monótono: `enviado` → `entregado` → `leido`; `fallido` pisa a `enviado`/`entregado`; nunca retrocede; un id desconocido se ignora). `GET /api/whatsapp/webhook` responde el `hub.challenge` solo si `hub.mode === "subscribe"` y `hub.verify_token` coincide, si no 403; `POST` responde 403 con firma inválida y 200 con válida.

- [ ] **Step 1: Escribir tests (fallan)**: puros (`firmaValida` válida/ inválida/ sin encabezado/ sin secreto/ cuerpo alterado en un byte; `estadosDeMeta` con un payload de ejemplo del formato de Meta, con varios statuses y con un payload sin statuses → `[]`) y por HTTP (GET con token correcto devuelve el challenge, incorrecto 403; POST con firma válida actualiza `enviado` → `entregado` → `leido`, un `delivered` posterior a `read` no retrocede, `failed` marca `fallido` con el motivo recortado; POST sin firma 403 y no cambia nada; el endpoint no pide sesión pero tampoco acepta una sesión como reemplazo de la firma). Correr. Expected: falla.
- [ ] **Step 2: Implementar** el módulo puro, la ruta (con el cuerpo crudo para firmar; después `JSON.parse`) y el método de servicio; publicar `datos.cambiaron` `whatsapp/estado` dentro de la transacción de la actualización.
- [ ] **Step 3: Correr** `pnpm test`, `bash ../pruebas/bin/api.sh start`, el script HTTP y `_ciclo-bloqueado.ts` (Expected: todo "bien", sin ruta sin clasificar); `bash ../pruebas/bin/api.sh stop`.
- [ ] **Step 4: Commit** `git add server && git commit -m "WhatsApp: webhook de estados con verificación de firma"`.

---

### Task 8: Pantalla del administrador

**Files:**
- Modify: `client/src/features/automatizaciones/types.ts`, `automatizacionService.ts`, `components/TarjetaDeRegla.tsx`, `components/PanelAutomatizaciones.tsx`, `client/src/features/cambios/types.ts`, `claves.ts` (`whatsapp: [["whatsapp"]]`), `mensajes.ts` (texto de `whatsapp/estado`)
- Create: `client/src/features/automatizaciones/components/AvisoPorWhatsapp.tsx`, `EnviosDeWhatsapp.tsx`, `hooks/useEstadoWhatsapp.ts`, `hooks/useEnviosWhatsapp.ts`, `hooks/useActualizarHorarioWhatsapp.ts`, `pruebas/recorridos/e2e-whatsapp.js`

**Interfaces:**
- Consumes: la API de la Task 6 (mismos nombres que el server; no se comparte código).
- Produces: tipos `ReglaConEstado` con `avisaFamilia`, `avisarPorWhatsapp`, `diasEntreAvisos`, `recordarCadaDias: number|null`, `maximoDeRecordatorios`; `ActualizarAutomatizacionInput` con esos campos opcionales; `EstadoWhatsapp`, `EnvioDeWhatsapp`, `EnviosDeWhatsappPagina`; `whatsappService.estado()`, `.envios(pagina)`, `.actualizarHorario({ horaDesde, horaHasta })`; `<AvisoPorWhatsapp regla estado />` (solo se renderiza si `regla.avisaFamilia`); `<EnviosDeWhatsapp />` dentro de `PanelAutomatizaciones`.

- [ ] **Step 1: Escribir `e2e-whatsapp.js` (falla)** con el mundo de prueba (`_mundo-avisos.ts crear`; leer `e2e-automatizaciones.js` como modelo de login y espera): el admin ve el interruptor "Avisar a la familia por WhatsApp" solo en las tarjetas de deuda e inasistencias; con el sistema sin conectar ve el aviso "solo se registrará"; enciende, guarda "No repetir antes de 5 días" y "Recordar cada 4 días" y al recargar quedan; vaciar "Recordar cada" guarda null; un valor fuera de rango muestra el error del servidor y no guarda; Enter en cada campo guarda (cada grupo es un `<form>` con botón `type="submit"`); la lista "Envíos de WhatsApp" muestra el envío creado al abrirse una alerta (insertarla por SQL o por servicio) distinguiendo "Aviso" de "Recordatorio" y sin teléfono completo; editar la franja a 10–21 se refleja; con recordatorio pendiente y un cambio hecho en otra pestaña la lista se actualiza sola (señal en vivo). Secretaría no ve el panel. Correr `bash ../pruebas/bin/api.sh start; bash ../pruebas/bin/client.sh start; bash ../pruebas/bin/e2e.sh ../pruebas/recorridos/e2e-whatsapp.js`. Expected: falla.
- [ ] **Step 2: Implementar** tipos, servicio, hooks (`queryKey: ["whatsapp", …]`, invalidar `["automatizaciones"]` y `["whatsapp"]` al guardar), componentes con los patrones del panel actual (`Panel`, formularios con `onSubmit`, `useSinGuardar` si el formulario lo usa) y los mapeos de cambios en vivo. Validación de rangos en la pantalla igual que el server pero el servidor es la autoridad.
- [ ] **Step 3: Correr** `cd client && pnpm typecheck && pnpm lint && pnpm build`, y el recorrido (Expected: todo "bien"); limpiar con `_mundo-avisos.ts borrar` y `bash ../pruebas/bin/client.sh stop; bash ../pruebas/bin/api.sh stop`; verificar por PID que no quedaron procesos colgados.
- [ ] **Step 4: Commit** `git add client pruebas && git commit -m "WhatsApp: panel de avisos por WhatsApp, recordatorios y lista de envíos"`.

---

### Task 9: Documentación, batería y cierre

**Files:**
- Modify: `pruebas/bin/bateria.sh` (suma `_whatsapp-repo _whatsapp-encolar _whatsapp-enviar` a la lista de scripts de base, `_whatsapp-http _whatsapp-webhook-http` a la de HTTP), `pruebas/README.md`, `CLAUDE.md` (sección "WhatsApp: avisos a las familias" con módulo, anuncios, buzón de salida, arriendo, franja, recordatorios, entorno seguro, webhook, tabla de API y pantallas, y la regla "una escritura de alerta nueva que avise a familias pasa por `alertas.abiertas`"), `server/.env.example` (`WHATSAPP_*` comentadas)
- Create: `docs/whatsapp-meta.md` (trámite para el instituto: coexistencia del número con la app de WhatsApp Business actualizada, app de Meta y token permanente, las cuatro plantillas con su texto exacto y categoría, URL pública y token de verificación del webhook, variables de entorno, cómo pasar de `sin-conectar` a `solo-pruebas` a `conectado`, costo por mensaje a confirmar)

**Interfaces:**
- Consumes: todo lo anterior.

- [ ] **Step 1: Escribir** la documentación y las variables de ejemplo (todas comentadas: sin valores reales).
- [ ] **Step 2: Correr** la verificación completa: `cd server && pnpm typecheck && pnpm test`; `cd ../client && pnpm typecheck && pnpm lint && pnpm build`; `bash ../pruebas/bin/bateria.sh` (los cuatro tests intermitentes históricos pueden fallar de forma aislada: repetirlos solos antes de darlos por rotos). Expected: sin "mal" en los scripts de WhatsApp ni en `_automatizacion-*`, `_ciclo-bloqueado`, `_cambios-*`.
- [ ] **Step 3: Revisar la base real**: confirmar con una consulta que no quedaron filas `prueba-tmp-av` ni envíos de prueba, y que ninguna `Automatizacion` real quedó con `avisarPorWhatsapp` en true. Expected: 0 y 0.
- [ ] **Step 4: Commit** `git add -A && git commit -m "WhatsApp: documentación del trámite en Meta, batería y CLAUDE.md"`.
