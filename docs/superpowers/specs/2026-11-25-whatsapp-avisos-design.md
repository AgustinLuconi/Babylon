# Avisos por WhatsApp a las familias — diseño

## Para qué
Las alertas de deuda y de faltas seguidas hoy solo aparecen en la campana del equipo del instituto. El pedido (a partir de lo que dijo el cliente): que **apenas salta una alerta, el sistema le mande un WhatsApp automático a la familia**, desde el número de WhatsApp Business que el instituto ya usa para hablar con ellas, sin que nadie del instituto tenga que tocar nada.

## Metas
- Cuando se abre una alerta de **cuotas vencidas** (`deuda_cuotas`) o de **faltas seguidas** (`inasistencias_seguidas`), se manda un mensaje al celular del responsable del alumno.
- Un mensaje por episodio: que la deuda suba de 2 a 3 cuotas no vuelve a avisar; sí lo hace un episodio nuevo (la situación se resolvió y volvió a darse).
- El instituto sigue usando ese mismo número desde el celular como hoy (**coexistencia** de WhatsApp Business: la app y la API conviven en el mismo número).
- El administrador puede encender o apagar el aviso por WhatsApp por regla, y ve qué se mandó, a quién y si salió bien.
- Nunca se pierde un mensaje por una caída (del servidor o de Meta) ni se manda dos veces por el mismo episodio.
- Sin credenciales de Meta cargadas, el sistema funciona igual y solo registra lo que enviaría (así se desarrolla y se prueba).

## No metas
- Casilla de consentimiento por familia (**decisión del usuario: sin casilla**; se manda a todos los responsables con celular).
- Recibir respuestas de las familias dentro del sistema (siguen llegando a la app del celular del instituto) ni un chat de WhatsApp en pantalla.
- Otras alertas (alumno en riesgo, evaluación sin notas, documentación, etc.) ni avisos al equipo por WhatsApp.
- Botones, imágenes o archivos en los mensajes; recordatorios periódicos mientras la alerta siga abierta.
- Proveedor intermediario (Twilio, 360dialog, etc.): se usa la API de Meta directa.

## Anti-metas
- Que un mensaje de prueba o de desarrollo llegue a una familia real: la base de desarrollo tiene celulares reales.
- Que al encender la función salgan de golpe mensajes por todas las alertas que ya estaban abiertas.
- Que a una familia le llegue el nombre de un alumno que no es su hijo, o un mensaje de madrugada.
- Que un mensaje se repita porque el administrador apagó y prendió una regla o cambió su número (eso hoy reabre las alertas).

## Enfoques considerados
- **A (elegido): API de Meta directa (Cloud API), detrás de un puerto `Mensajero`.** Sin mensualidad de terceros; el costo es el de Meta por mensaje. El puerto permite un adaptador de Meta, uno que solo registra (desarrollo/pruebas) y uno falso para las pruebas.
- **B (descartado): proveedor intermediario** (Twilio, 360dialog, Wati). Onboarding más guiado, pero mensualidad y una dependencia más para ~130 alumnos.
- **Cómo se manda:** buzón de salida (*outbox*) guardado en la misma transacción que abre la alerta, y un enviador aparte lo vacía. Se descartó mandar el mensaje dentro de la operación (una llamada de red adentro de una transacción la alarga y, si Meta falla, o se pierde el aviso o se deshace la alerta).

## Diseño

### Datos
- Entidad `EnvioWhatsapp` en un módulo nuevo `whatsapp/` (principal `EnvioWhatsapp`): `id`, `alertaId` (FK a `AlertaAutomatica`, **único**: un envío por episodio), `regla`, `alumnoId`, `padreId`, `telefono` (el destino, normalizado al formato de Meta: solo dígitos con `549…`), `plantilla`, `parametros` (jsonb), `estado`, `intentos`, `proximoIntentoEn`, `mensajeIdMeta`, `error` (texto corto, sin credenciales), `creadoEn`, `enviadoEn`.
- Estados: `pendiente` → `enviado` (Meta lo aceptó) → `entregado` / `leido` / `fallido` (por el webhook, ver más abajo); o `omitido` (con motivo), `sin-telefono`, `error` (agotó los reintentos).
- `Automatizacion` suma `avisarPorWhatsapp` (boolean, por defecto **false**) y la configuración global `Configuracion.whatsappActivadoDesde` (fecha; null = nunca encendido). Una migración, con respaldo `pg_dump -Fc` antes.

### Reglas (puras, `whatsapp.reglas.ts`, con tabla de casos en `server/tests/`)
- **Quién y a qué:** solo `deuda_cuotas` y `inasistencias_seguidas`. Destino: el celular de `Padre.telefono` del `Alumno.padreId` (un adulto que estudia solo es su propio responsable, así que usa su ficha). Sin responsable o sin celular: se registra `sin-telefono` y no se manda.
- **No inundar al encender:** solo se crea envío para alertas con `abiertaEn` posterior a `whatsappActivadoDesde`; las ya abiertas nunca se avisan retroactivamente. `whatsappActivadoDesde` se fija la primera vez que se enciende algo con el sistema conectado.
- **Sin repetir por reaperturas:** no se crea un envío para el mismo (regla, alumno, curso) si ya hubo uno enviado o pendiente en los últimos **7 días** (`DIAS_ENTRE_AVISOS`). Cubre apagar y prender la regla o cambiar su número, que reabren las alertas.
- **Horario:** se envía entre las 09:00 y las 20:00 de Argentina (`core/fechas`); lo que se abre fuera de ese rango queda `pendiente` hasta la mañana (la revisión de las 03:00 abre alertas de madrugada).
- **Alerta ya cerrada:** si al momento de enviar la alerta ya no está abierta (se pagó o corrigió), el envío pasa a `omitido` y no se manda.
- **Reintentos:** un fallo transitorio (red, 5xx, límite de Meta) se reintenta con espera creciente hasta **6 intentos o 24 horas**; uno definitivo (número inexistente en WhatsApp, plantilla rechazada, parámetro inválido) pasa a `error` sin reintentar.

### Cómo se conecta
- `AutomatizacionService` publica un anuncio nuevo `alertas.abiertas` (dentro de la transacción, con las alertas que recién se abrieron: id, regla, alumno, curso, nivel). El módulo `whatsapp/` se suscribe y crea los envíos en la misma transacción (`alPublicarse`), así abrir la alerta y encolar el aviso son todo o nada. `automatizaciones/` no conoce a `whatsapp/`.
- **Enviador** (`whatsapp.scheduler.ts`, sobre `programarTareaPeriodica` de `core/tareaDiaria.ts`): cada minuto toma los envíos `pendiente` cuyo momento llegó, con `FOR UPDATE SKIP LOCKED` y marcándolos antes de llamar a Meta, para que dos corridas nunca manden el mismo. Además corre una vez al confirmarse la operación que encoló. Mientras Meta responde, no hay ninguna transacción abierta.
- **Puerto** `Mensajero` (`whatsapp.mensajero.ts`): `enviarPlantilla({ destino, plantilla, idioma, parametros }) → { mensajeId } | error { definitivo: boolean, motivo }`. Adaptadores: `MensajeroMeta` (HTTP a la Cloud API con `fetch`, sin dependencia nueva), `MensajeroDeRegistro` (solo deja constancia en el log y marca `enviado`: es el de desarrollo y el que se usa sin credenciales) y uno falso para las pruebas. `container.ts` decide cuál.
- **Seguridad de entorno:** el adaptador de Meta solo se usa si están cargadas `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` y `WHATSAPP_ENTORNO=produccion`. Con cualquier otro entorno que tenga credenciales, **solo se envía a los números de `WHATSAPP_SOLO_A`** (lista separada por comas); el resto queda `omitido` con motivo "entorno de prueba". Nunca se loguean el token ni el cuerpo de la respuesta de Meta completo.
- **Webhook de estados** (`GET`/`POST /api/whatsapp/webhook`, sin sesión pero con **verificación de la firma** `X-Hub-Signature-256` con `WHATSAPP_APP_SECRET` y token de verificación de la suscripción): actualiza `entregado`/`leido`/`fallido` por `mensajeIdMeta`. Sin dirección pública (por ejemplo en desarrollo) simplemente no recibe nada y los envíos se quedan en `enviado`.

### Plantillas (se crean a mano en el administrador de Meta, categoría Utilidad, idioma `es_AR`)
- `babylon_cuotas_vencidas`: "Hola {{1}}, te escribimos de Babylon English Institute. {{2}} tiene {{3}} cuotas vencidas sin pagar. Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá."
- `babylon_faltas_seguidas`: "Hola {{1}}, te escribimos de Babylon English Institute. {{2}} faltó a las últimas {{3}} clases de {{4}}. Si hubo un motivo, avisanos respondiendo este mensaje."
- Los parámetros salen del responsable (nombre), el alumno (nombre), el nivel de la alerta (cantidad) y el curso. El texto de las plantillas y los pasos para crearlas quedan en `docs/` para quien haga el trámite en Meta. Si el cliente quiere cambiar el texto, hay que volver a aprobar la plantilla.

### API y pantallas (solo `admin`)
- `GET /api/whatsapp/estado`: si está conectado y en qué modo (`conectado`, `solo-pruebas`, `sin-conectar`), cuándo se encendió por primera vez.
- `GET /api/whatsapp/envios?pagina=`: los envíos recientes (alumno, responsable, plantilla, estado, fecha), de a 20.
- `PATCH /api/automatizaciones/:regla` acepta `avisarPorWhatsapp` (400 en una regla que no manda a familias).
- **Configuración → Automatizaciones:** en las tarjetas de deuda e inasistencias, un interruptor "Avisar a la familia por WhatsApp" con el estado de la conexión, y una sección "Envíos de WhatsApp" con la lista y los estados. Sin conexión, el interruptor existe pero aclara que solo se registrará.
- La señal en vivo es `datos.cambiaron` con un dato nuevo `whatsapp` (solo administración). Los envíos y las pantallas nunca le llegan a una familia.

### Pruebas
- Puras: tabla de casos de `whatsapp.reglas.ts` (destino, ventana horaria con bordes, cooldown de 7 días, reintentos, parámetros por plantilla, normalización del celular a formato Meta).
- Con base de datos (`server/scripts/_*.ts`): abrir una alerta encola un envío (uno solo aunque se revise la regla varias veces); reabrir por apagar/prender no duplica; las alertas previas a `whatsappActivadoDesde` no se avisan; sin celular queda `sin-telefono`; fuera de horario queda pendiente; alerta cerrada antes de enviar queda `omitido`; dos enviadores a la vez mandan una sola vez; fallo transitorio reintenta y definitivo no; fuera de `WHATSAPP_SOLO_A` en entorno de prueba no se manda; ciclo y datos de prueba nunca llaman a Meta.
- Adaptador de Meta probado con un servidor HTTP local falso (sin red): cuerpo del pedido, errores transitorios y definitivos, el token no aparece en el log. Webhook probado por HTTP: firma válida e inválida, token de verificación.
- Recorrido de navegador del interruptor y la lista de envíos. Se actualizan la batería, `pruebas/README.md` y el CLAUDE.md.

## Lo que queda al implementador
Nombres exactos de archivos y componentes siguiendo las convenciones del proyecto, el índice y el orden de bloqueos (el enviador no debe tomar el bloqueo de ninguna regla), el formato exacto del cuerpo de la Cloud API y de las firmas del webhook (se leen de la documentación oficial al implementar), y cómo ver la versión de la API de Graph vigente.

## Decisiones mías para revisar
- Horario de envío de 09:00 a 20:00 y 7 días entre avisos por el mismo caso.
- Solo desde la fecha en que se enciende: nada retroactivo.
- Un adulto que estudia solo recibe el aviso en su propio celular.
- El interruptor es por regla y nace apagado; con el sistema sin conectar solo registra.
- Fuera de producción solo se manda a una lista de números de prueba.
- El webhook de estados entra en el alcance, pero va último y es opcional hasta que haya dirección pública.
- Sin forma de que una familia pida no recibir más avisos dentro del sistema (consecuencia de "sin casilla"): si lo pide, el instituto la bloquea desde la app del celular, y la familia también puede bloquear el número en WhatsApp.

## Pendiente de trámite (no es código, lo hace el instituto o quien tenga acceso)
Cuenta de Meta del instituto con el número en modo coexistencia (app de WhatsApp Business actualizada), la app de Meta con el token permanente, las dos plantillas aprobadas, y la dirección pública para el webhook cuando se despliegue. Hasta entonces el sistema queda en modo registro.
