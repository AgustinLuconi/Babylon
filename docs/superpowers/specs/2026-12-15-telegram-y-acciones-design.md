# Telegram como canal y acciones que modifican datos — diseño

Fecha: 2026-12-15. Estado: **propuesta, sin código**. Decide Agustín (las preguntas abiertas están al final, §8).

Contexto: WhatsApp quedó **en pausa** (`WHATSAPP_EN_PAUSA`, ver CLAUDE.md) porque la cuenta sigue PENDING en Meta. Telegram se suma
como canal nuevo con la **Bot API oficial** (sin n8n ni intermediarios), reutilizando el mismo agente, las mismas herramientas y las
mismas automatizaciones.

Fuentes verificadas el 2026-12-15 (versión mostrada: Bot API 10.5): `core.telegram.org/bots/api`, `/bots/features` (Deep Linking),
`/bots/faq`. Lo que esas páginas **no dicen** está marcado como tal.

---

## 1. Piezas y dónde viven (feature-first)

Módulo nuevo `server/src/modules/telegram/`, con la misma forma que `whatsapp/`:

| Archivo | Qué hace |
|---|---|
| `telegram.entorno.ts` | Lee y valida con Zod `TELEGRAM_*` (nunca imprime valores). |
| `telegram.api.ts` | Puerto `ClienteTelegram` (`enviarMensaje`, `editarMensaje`, `responderBoton`, `obtenerActualizaciones`, `fijarWebhook`, `borrarWebhook`) + adaptador real con `fetch` (sin SDK: pocas llamadas, VPS de 1 GB) + adaptador falso para pruebas. **Solo este archivo conoce `api.telegram.org`.** |
| `telegram.entity.ts` | `VinculoTelegram`, `CodigoDeVinculo`, `EnvioTelegram`. |
| `telegram.vinculo.ts` | Reglas puras: generar código, vencimiento, un solo uso. |
| `telegram.service.ts` | Vincular, desvincular, recibir una actualización, encolar y mandar avisos. |
| `telegram.receptor.ts` | Las dos formas de recibir (long polling y webhook) que terminan en el mismo `procesarActualizacion`. |
| `telegram.webhook.routes.ts` | `POST /api/telegram/webhook` (sin sesión; verifica el secreto). |
| `telegram.routes.ts` | `POST /api/telegram/vinculo` (pedir enlace), `DELETE /api/telegram/vinculo`, `GET /api/telegram/estado`, preferencias. |
| `telegram.suscripciones.ts` | Se suscribe a `alertas.abiertas` (igual que WhatsApp). |

El agente suma el canal `"telegram"` a `CanalAgente` (`"web" | "whatsapp" | "telegram"`); `AgenteService.conversar` no cambia: el canal
solo decide qué herramientas se ofrecen y cuántos caracteres puede tener la respuesta.

Client: `features/telegram/` (tarjeta «Telegram» en **Mi cuenta**: conectar, estado, desvincular, preferencias de avisos) y, en
Configuración → Automatizaciones, el interruptor «Avisar a la familia por Telegram» de cada regla que avisa a familias.

---

## 2. Vinculación (y desvincular)

### Flujo

1. En **Mi cuenta → Telegram**, el usuario logueado toca **«Conectar Telegram»**.
2. `POST /api/telegram/vinculo` crea un `CodigoDeVinculo`:
   - código al azar de 32 caracteres en base64url (la doc permite `A-Z a-z 0-9 _ -`, **hasta 64**);
   - se guarda **solo su hash** (SHA-256), con `usuarioId`, `rol` de la sesión, `creadoEn`, `venceEn` (**10 minutos**), `usadoEn`;
   - pedir uno nuevo invalida el anterior sin usar de esa cuenta y rol.
3. La pantalla abre `https://t.me/<TELEGRAM_BOT_USUARIO>?start=<código>` (en el celular abre la app; en la compu muestra además un QR).
4. Telegram le manda al bot el mensaje **`/start <código>`** (formato documentado).
5. El bot **no vincula todavía**: responde «Vas a conectar este Telegram con la cuenta de *Lucía Peralta (Secretaría)*. ¿Confirmás?»
   con botones **Conectar / Cancelar**. Así, si el enlace se reenvió por error a otra persona, quien lo abre ve de quién es la
   cuenta y la app avisa en vivo cuando se conecta.
6. Al confirmar: se marca el código usado (una sola vez, con `UPDATE … WHERE usadoEn IS NULL`), se guarda el `VinculoTelegram`
   (`usuarioId`, `rol`, `chatId`, nombre visible de Telegram, `creadoEn`) y la pantalla de Mi cuenta se actualiza sola
   (`datos.cambiaron` `telegram`): «Conectado como *Lucía P.* desde el 15/12».

### Reglas

- **Un chat por cuenta y rol**, y un chat solo puede estar vinculado a una cuenta y rol. Vincular otra vez reemplaza el anterior
  (y al chat viejo se le avisa «Este Telegram se desconectó de la cuenta»).
- **Cuenta con más de un rol:** cada rol se conecta aparte, desde una sesión con ese rol, igual que los avisos de la campana
  van por rol (ver pregunta §8.2).
- **En cada mensaje** se vuelve a comprobar que la cuenta esté **activa** y siga teniendo ese rol. Si no, el bot responde «Tu
  cuenta no está activa» y no hace nada más. Desactivar la cuenta o quitarle el rol **borra el vínculo** (se suscribe a
  `sesiones.cerradas` con motivo `cuenta-desactivada` / `roles-cambiados`).
- Cambiar la contraseña **no** desvincula (no es una sesión). Ver pregunta §8.3.

### Desvincular

- Desde Mi cuenta («Desconectar Telegram»), desde el bot (`/desconectar`) o, si el usuario **bloquea al bot**, solo: según la doc,
  en un chat privado `my_chat_member` «se recibe solo cuando el usuario bloquea o desbloquea al bot». Bloqueado = vínculo pausado
  (no se le manda nada). La doc **no dice** el código de error al escribirle a quien lo bloqueó: el adaptador trata cualquier 403
  como «bloqueado».
- El administrador ve en Usuarios si una cuenta tiene Telegram y puede desconectarlo (para un celular perdido).

---

## 3. Alertas por Telegram

Las mismas reglas que iban por WhatsApp (**deuda de cuotas** y **faltas seguidas**), a las familias:

- **Interruptor por automatización:** `Automatizacion.avisarPorTelegram` (nace apagado), en la misma tarjeta de la regla, debajo del
  de WhatsApp (que sigue «En desarrollo»).
- **Opción de cada usuario de no recibirlas:** en Mi cuenta → Telegram, «Recibir avisos por Telegram» (por tipo: deuda / faltas).
  Se guarda como `PreferenciaTelegram` (que exista la fila = no recibir), como `NotificacionDesactivada`.
- **Diferencia clave con WhatsApp:** WhatsApp le escribía al celular de la ficha; Telegram solo le llega a un **responsable con cuenta
  activa y Telegram conectado**. Quien no tiene cuenta no recibe nada (en el panel: «sin Telegram conectado»).
- **Buzón de salida propio** (`EnvioTelegram`), creado dentro de la transacción que abre la alerta por la misma suscripción a
  `alertas.abiertas`; el enviador corre fuera de la transacción, cada minuto y apenas se confirma. Se **reutilizan las reglas puras**
  de WhatsApp que no dependen del proveedor: nada retroactivo, mínimo entre avisos, recordatorios con máximo, franja horaria, un
  mensaje por familia, reintentos. Lo que **no** hace falta: plantillas aprobadas, ventana de 24 h, saldo, precios (la FAQ dice que
  los bots les escriben a sus usuarios «sin costo»).
- **Límites** (FAQ): no más de 1 mensaje por segundo en un mismo chat y unos 30 por segundo en total. Con ~130 alumnos alcanza con
  mandar de a uno; un 429 se reintenta respetando la espera.
- **Texto** (para no mandar de más, ver §6): «Hola Lucía. Tomás tiene 2 cuotas vencidas. Podés ver el detalle en la app.» con un botón
  **«Ver en la app»** (enlace a `/mis-hijos/cuotas`) y otro **«Consultar al asistente»**. Sin montos ni datos personales.

Alternativa evaluada y descartada: generalizar `EnvioWhatsapp` a un buzón de varios canales. Mezclaría estados que solo tiene uno
(plantillas, precios, ventana) y obligaría a tocar el módulo en pausa.

---

## 4. Asistente por Telegram y «Hablar con una persona»

- Al vincular, y con `/menu`, el bot muestra dos botones: **«Consultar al asistente»** y **«Hablar con una persona»**.
- **Modo asistente** (por defecto): cada mensaje va a `AgenteService.conversar` con `canal: "telegram"` y quién pregunta **sale del
  vínculo**, nunca del texto. Mismas herramientas por rol, mismos límites (`limiteAsistente`, presupuesto de tokens), mismo verificador.
  Respuesta en texto plano, hasta 700 caracteres (como el canal WhatsApp). `navegar_a`, `abrir_legajo` y `mostrar_tutorial` no se
  ofrecen (son de la web); en su lugar, un botón con el enlace a la pantalla. Las herramientas «solo web» siguen siendo solo web
  (ver §6 y pregunta §8.4).
- **«Hablar con una persona»** (propuesta: al **chat de la app con administración**):
  - **Familias:** el mensaje de Telegram entra como un `Mensaje` normal de su conversación (`ChatService.enviarMensaje`, `rolEmisor`
    padre, marca `origen: "telegram"`), con todo lo que ya existe: aviso `mensajes_familia`, señal en vivo, número en el menú, «Visto».
    La respuesta del instituto (escrita en la app como siempre) se le reenvía al Telegram de la familia si lo tiene conectado. El bot
    queda en «modo persona» hasta que la familia toque «Volver al asistente» o pasen 24 h sin mensajes.
  - **Profesor, secretaría y administración:** hoy no hay un chat interno del instituto. Propuesta: el botón no aparece para ellos (ver
    pregunta §8.5).
  - El asistente también puede ofrecerlo: si no puede responder algo, sugiere «Hablar con una persona».

---

## 5. Webhook o long polling

| | Desarrollo (tu compu) | VPS (producción) |
|---|---|---|
| Cómo | **Long polling** (`getUpdates` con `timeout` 50 s) | **Webhook** (`setWebhook` con `secret_token`) |
| Por qué | No hace falta dirección pública ni HTTPS; anda detrás del router. | Telegram avisa al instante; no queda una conexión abierta todo el tiempo en 1 GB. |

- Las dos formas **no conviven**: la doc dice que `getUpdates` «no funciona si hay un webhook saliente configurado». `TELEGRAM_MODO`
  (`polling` | `webhook` | vacío = apagado) decide; al arrancar en `polling` se llama `deleteWebhook` (sin `drop_pending_updates`, para no
  perder lo que llegó). En `webhook`, `setWebhook` se hace **a mano** con un script (`telegram-probar.ts webhook-fijar --confirmo`),
  nunca solo al arrancar.
- Requisitos del webhook (doc): URL **HTTPS** con certificado válido, sin redirecciones, puertos **443, 80, 88 u 8443**. Caddy ya da
  HTTPS en 443: la ruta sería `https://<dominio>/api/telegram/webhook`.
- Telegram guarda las actualizaciones no entregadas **hasta 24 h**: si el server estuvo caído menos que eso, no se pierde nada.
- Igual que el webhook de YCloud: la actualización se **guarda una sola vez por `update_id`** en una bandeja y se responde 200 enseguida;
  se procesa después. Así un mensaje que tarda (el agente puede tardar 25 s) no hace que Telegram reintente.
- **Un solo servidor recibe:** el polling corre solo en `server.ts` (como `activarEnvioInmediato`), nunca en scripts ni en la batería.

---

## 6. Seguridad y qué datos se mandan

**Secretos** (en `.env`, y solo comentados en `.env.example`):

- `TELEGRAM_BOT_TOKEN`: el token de BotFather. El token va **dentro de la URL** de cada llamada (`/bot<token>/método`), así que el
  adaptador **nunca registra URLs ni errores crudos de `fetch`**: solo el método y el código. Si se filtra, se genera otro con `/token`
  en BotFather (la doc lo indica así).
- `TELEGRAM_WEBHOOK_SECRET`: 1 a 256 caracteres `A-Z a-z 0-9 _ -` (doc). Telegram lo manda en la cabecera
  **`X-Telegram-Bot-Api-Secret-Token`**; se compara con `timingSafeEqual`; distinto o ausente → 401 sin guardar nada.
- `TELEGRAM_BOT_USUARIO`: el nombre del bot (termina en «bot»; no se puede cambiar después), para armar el enlace `t.me`.
- `TELEGRAM_MODO`, `TELEGRAM_ENTORNO` (`produccion` o no) y `TELEGRAM_SOLO_A` (chats de prueba), con el mismo criterio que WhatsApp:
  fuera de producción solo se escribe a los chats de prueba.

**Mensajes que no vienen de un chat vinculado:** solo se contesta «Conectá tu cuenta desde la app (Mi cuenta → Telegram)». No se guarda
nada de quien no está vinculado. Los grupos se ignoran (el bot solo trabaja en chats privados).

**Cifrado:** las páginas oficiales de la Bot API que leí **no dicen nada** sobre cifrado de extremo a extremo. Por lo que se sabe de
Telegram en general, solo los «chats secretos» lo tienen y los bots no participan de ellos, así que hay que suponer que **Telegram puede
leer lo que el bot manda y recibe**. Eso no está en la documentación del bot: lo marco como algo a confirmar, no como un hecho verificado.

**Regla de datos propuesta para Telegram** (más estricta que la web, como el canal WhatsApp):

| Se puede mandar | No se manda nunca |
|---|---|
| Nombre de pila del alumno de esa familia, curso, horarios, cantidades (cuotas vencidas, faltas), montos de las cuotas **si los pide** el responsable, fechas de evaluaciones publicadas, datos públicos del instituto | DNI, domicilio, teléfonos, emails, datos médicos (como en la web), observaciones, notas, motivos de ausencias, nada de otra familia, listas de alumnos de un curso |

Lo que hoy es «solo web» en el agente (`notas_del_alumno`, `observaciones_del_alumno`, `buscar_alumno`, `alumnos_del_curso`) sigue
siendo solo web en Telegram, con una excepción para las acciones del §7: los nombres que el profesor escribe para cargar notas se
resuelven **en el servidor**, sin mandarle la nómina al modelo ni al chat.

---

## 7. Acciones que modifican datos (Telegram y web)

### Regla de oro

**El modelo nunca ejecuta.** Las herramientas nuevas solo **proponen**: arman una `PropuestaDeAccion` en el servidor y devuelven al
modelo `{ listo: true }` (como `navegar_a`). Quien confirma es la persona, con un botón; recién ahí corre el **caso de uso real**
(`CuotaService.registrarPago`, `CalificacionService.cargarCalificaciones`) con **los permisos de quien está logueado o vinculado**, y
queda auditado.

### Herramientas

| Herramienta | Rol | Qué recibe del modelo | Qué resuelve el servidor |
|---|---|---|---|
| `proponer_notas` | profesor | evaluación (por nombre o «la última»), lista `{ nombre, nota }` | la evaluación **entre las del profesor**, cada nombre **contra la nómina de ese curso** (sin tildes ni mayúsculas, nombre o apellido), la nota con `notaNumericaSchema` |
| `proponer_cobro` | admin, secretario | alumnos (clave de `buscar_alumno` o nombre), qué meses («octubre y noviembre», «todas las vencidas»), medio de pago | las **cuotas no pagadas** de cada alumno, con su **monto del sistema** (`montoFinal`), y el medio de pago de la lista cerrada |

- **Los montos salen del sistema, nunca del modelo:** `proponer_cobro` no tiene campo de monto. Si la persona dice «pagó $20.000» y el
  sistema dice otra cosa, la propuesta muestra el monto del sistema y la persona decide.
- **Nombre ambiguo o desconocido:** la herramienta **no crea propuesta**; devuelve `{ ambiguos: [{ nombre, opciones: [...] }] }` o
  `{ noEncontrados: [...] }` y el agente pregunta («¿Tomás Pérez de Kids 1 o Tomás Gómez de Teens A2?»). En Telegram las opciones
  van como botones.
- **Topes:** un cobro, hasta **10 alumnos** y **24 cuotas**; unas notas, **una evaluación** y hasta **50 alumnos** (el cupo máximo de un
  curso). Más que eso → «hacelo desde la pantalla de Cuotas / Calificaciones».
- Lo que la herramienta no puede resolver bien (una nota fuera de 0–10, un mes sin cuota, un alumno sin deuda) sale en la propuesta
  como **advertencia** y no se incluye, nunca se inventa.

### La propuesta

Tabla `PropuestaDeAccion`: `id`, `tipo` (`notas` | `cobro`), `usuarioId`, `rol`, `canal`, `conversacionId`, `datos` (los **ids ya
resueltos**: `cuotaIds` + monto de cada una, o `evaluacionId` + `{ alumnoId, nota, notaAnterior }`), `resumen` (lo que se muestra),
`estado` (`pendiente` → `confirmada` | `cancelada` | `vencida` | `fallida`), `creadaEn`, `venceEn` (**5 minutos**), `resueltaEn`,
`detalle` del error. Una propuesta nueva del mismo usuario cancela la anterior pendiente.

Lo que se muestra (armado por el **servidor**, no por el texto del modelo):

```
Cargar notas — Writing Test 2 (Kids 1, 10/12)
  Tomás Pérez ........ 8      (antes: sin nota)
  Luna Gómez ......... 9      (antes: 7 → se reemplaza)
  No encontré a: "Juancho"
[ Confirmar ]  [ Cancelar ]          Vence a las 18:42

Registrar cobro — Efectivo, hoy 15/12
  Tomás Pérez: octubre $25.000, noviembre $25.000
  Luna Pérez: noviembre $22.500 (10% hermanos)
  Total: $72.500
[ Confirmar ]  [ Cancelar ]          Vence a las 18:42
```

- **Web:** una tarjeta dentro del panel del asistente (`acciones: [{ type: "propuesta", id }]`; el cliente pide la propuesta por
  `GET /api/agente/propuestas/:id` y la dibuja). Botones → `POST /api/agente/propuestas/:id/confirmar|cancelar`.
- **Telegram:** el mismo resumen como mensaje con botones inline; `callback_data` = `p:<id corto>:si|no` (la doc limita `callback_data`
  a **64 bytes**). Al tocar: `answerCallbackQuery` (la doc dice que el cliente muestra un indicador de progreso hasta que se responde)
  y se **edita el mensaje** para sacar los botones y poner el resultado («Confirmado por vos a las 18:39» / «Cancelado» / «Venció»).

### Confirmar

1. `UPDATE … SET estado = 'ejecutando' WHERE id = ? AND estado = 'pendiente' AND venceEn > now() AND usuarioId = ? AND rol = ?`: dos
   toques seguidos (o la web y Telegram a la vez) **ejecutan una sola vez**; otra cuenta no puede confirmar la propuesta de otra.
2. Se **vuelve a comprobar** que nada cambió desde que se propuso: cada cuota sigue sin pagar y con el mismo monto; cada nota anterior
   sigue igual; el profesor sigue siendo dueño del curso; el ciclo no está bloqueado (eso ya lo controla el caso de uso). Si algo cambió
   → `fallida` con «Mientras tanto cambió algo: pedímelo de nuevo».
3. Se llama al **caso de uso real**, que ya es atómico (todo o nada), publica sus anuncios (`cuotas.cambiaron`, `calificaciones.cargadas`,
   `datos.cambiaron`) y respeta todas las reglas de siempre. Las pantallas de los demás se actualizan solas, con «Lucía cobró…».
4. `confirmada` o `fallida` + auditoría (`UsoHerramientaAgente`: la propuesta, la confirmación y su resultado, con ids y cantidades;
   nunca el texto de la conversación).

Detalle a revisar al implementar: los casos de uso abren su propia transacción; el paso 1 y el 4 quedan fuera de ella (por eso el estado
intermedio `ejecutando`, y una tarea que pasa a `fallida` lo que quedó `ejecutando` más de un minuto).

### ¿Deshacer por unos minutos?

| Opción | Qué implica |
|---|---|
| **A. Sin deshacer (recomendada para empezar)** | La confirmación con todos los datos ya es la protección. Las notas se corrigen como siempre desde Calificaciones. |
| B. Deshacer notas, 5 min | Volver a poner las notas anteriores. Falta un caso de uso para **borrar** una nota que antes no existía, y si la evaluación ya estaba publicada la familia ya recibió el aviso «nota publicada» (no se puede «desavisar»). |
| C. Deshacer cobros, 5 min | Hoy **no existe anular un pago**. Habría que crear ese caso de uso (devolver la cuota a pendiente o vencida, borrar el pago, recalcular avisos, reportes y alertas de deuda). Sirve también fuera del agente (un cobro mal registrado desde la pantalla); conviene diseñarlo aparte. |

Mi recomendación: **A** ahora, y **«Anular un cobro»** como mejora general de la pantalla de Cuotas más adelante (que después el agente
puede ofrecer).

---

## 8. Decisiones (2026-12-15)

Decididas por Agustín:

1. **Bot:** lo crea él con BotFather (algo como `BabylonInstitutoBot`); pasa el nombre y carga el token en su `.env`.
2. **Un Telegram por cuenta** (no por rol). Si la cuenta tiene varios roles, el bot pregunta con cuál trabajar (botones), lo recuerda
   (`VinculoTelegram.rolActivo`) y `/rol` lo cambia. Cada mensaje se atiende con el rol elegido, que se vuelve a comprobar (la cuenta
   tiene que seguir teniéndolo). Reemplaza a «un chat por cuenta y rol» del §2.
3. **Notas por Telegram: no.** Solo un aviso «Hay notas nuevas de Tomás» con un botón para verlas en la app (sin la nota).
4. **Cobro por el asistente: solo con fecha de hoy.**
5. **Topes:** 10 alumnos o 24 cuotas por cobro, 50 notas por carga, propuestas que vencen a los 5 minutos.
6. **Orden:** primero Telegram (vinculación, alertas, asistente y «Hablar con una persona» como se propuso), después las acciones:
   primero en la web y luego en Telegram. Por fases, con su OK entre cada una.

Resueltas con la recomendación (las pidió así):

7. **Cambio de contraseña:** no desconecta Telegram. Desactivar la cuenta sí la desconecta; quitar un rol solo lo saca de los roles
   elegibles (si era el elegido, el bot vuelve a preguntar).
8. **«Hablar con una persona» para el personal:** no se ofrece (no hay chat interno).
9. **Montos en los avisos:** sin montos («2 cuotas vencidas»).
10. **Deshacer:** opción A (sin deshacer). «Anular un cobro» queda como mejora aparte de la pantalla de Cuotas.

### Fases de Telegram

| Fase | Qué | Cómo se prueba sin el bot real |
|---|---|---|
| T1 | Módulo, entorno, cliente HTTP, recepción por long polling (y webhook con secreto, apagado), vinculación con confirmación, elección de rol, desvincular (app, `/desconectar`, bloqueo), Mi cuenta → Telegram | adaptador falso de `ClienteTelegram` + actualizaciones simuladas |
| T2 | Alertas de deuda y faltas por Telegram (interruptor por regla, preferencia del usuario, buzón, enviador) y el aviso «Hay notas nuevas» | ídem |
| T3 | Asistente por Telegram (canal `telegram`) y «Hablar con una persona» (al chat de la app, respuesta de vuelta) | ídem + modelo simulado |
| T4 | Webhook en el VPS (script para fijarlo, Caddy) | en el VPS |

Con el token real se hace una sola prueba manual por fase, a un chat de prueba (`TELEGRAM_SOLO_A`).

### T1 implementada (2026-12-16, falta OK) — diferencias con lo de arriba

- **Sin `TELEGRAM_ENTORNO` ni `TELEGRAM_SOLO_A`:** a diferencia de WhatsApp (donde el sistema elige el número de la ficha), el bot
  solo le escribe a un chat que **la propia cuenta conectó** con un enlace de un solo uso y confirmó desde Telegram. En la base de
  desarrollo nadie tiene Telegram conectado, así que no hay a quién escribirle por error. La prueba manual con el token real se hace
  conectando la cuenta de quien prueba.
- **El webhook queda para T4** (`TELEGRAM_MODO=webhook` hoy solo deja constancia en el log y no recibe nada); T1 recibe por long polling.
- **El código no guarda el rol** (decisión §8.2: un Telegram por cuenta; el rol se elige en el bot). Guarda en cambio el `chatId` que
  abrió el enlace: el botón «Conectar» solo vale en ese chat (un botón falsificado desde otro chat no conecta).
- **Agregados a T1 (decididos el 2026-12-16):** (a) **QR en la compu** con `lean-qr` 2.7.4 (MIT, sin dependencias, ~4 KB
  comprimido), generado en el navegador a partir del enlace (el código no vuelve a viajar); negro sobre blanco aun en tema oscuro y
  oculto en pantallas chicas (en el celular se toca «Abrir Telegram»). Se eligió frente a `uqr` (igual de liviana, menos mantenida)
  y a `qrcode` (arrastra `pngjs`, `yargs` y `dijkstrajs`); generarlo en el servidor no ahorraba nada y sumaba un pedido.
  (b) **Columna «Telegram» en Usuarios** (solo si el sistema tiene bot): «Conectado» o «Bot bloqueado» (con el nombre de Telegram
  y la fecha al pasar el mouse) y «Desconectar» con confirmación; usa `GET /api/telegram/conexiones` y
  `DELETE /api/telegram/conexiones/:usuarioId`.
- **Telegram Web (2026-12-16, tras la prueba real):** en la compu sin la app de escritorio `t.me` no abre nada, así que Mi cuenta suma
  «Abrir en Telegram Web». La documentación oficial (core.telegram.org/api/links) solo describe `t.me/<bot>?start=<código>` y
  `tg://resolve?domain=<bot>&start=<código>`; **no documenta la dirección de la web**. El formato sale del código de Web K
  (github.com/morethanwords/tweb, `appImManager.ts` y `internalLinkProcessor.ts`): `https://web.telegram.org/k/#?tgaddr=` + el `tg://resolve…`
  con `encodeURIComponent`; `resolve` pasa `start` a `openUsername` como `startParam`. Con una cuenta de Telegram sin iniciar sesión la web
  conserva el hash. Pendiente de confirmar a mano: que tras iniciar sesión aparezca el botón «Iniciar» con el código.


**Cambio de cuenta y aviso de desconexión (2026-12-16, tras la prueba real).** Un chat sigue conectado a una sola cuenta, pero si abre el enlace de otra, el bot avisa antes de confirmar a cuál cuenta está conectado y que se va a desconectar de esa; la cuenta anterior queda desconectada con su señal en vivo. El aviso de desconexión al chat sale después de confirmar; si el envío falla se anota el motivo en el log (no en silencio).

### T2 — decisiones tomadas al implementarla (2026-12-17)

- Sin recordatorios en T2 (queda para después si hace falta).
- Franja (9–20) y días entre avisos (7) son configurables por el administrador (pedido posterior, 2026-12-17); la vigencia de 3 días sigue fija. Opción solo de desarrollo `TELEGRAM_IGNORAR_FRANJA`.
- Un solo interruptor de administración por regla (`avisarPorTelegram`); el aviso de notas solo tiene la preferencia de cada responsable.
- `TELEGRAM_URL_APP` opcional para el botón «Ver en la app»; el botón «Consultar al asistente» se difiere a T3.
- El enviador corre cada minuto desde `server.ts`; no hay envío inmediato al confirmar.
- `telegram.avisos.reglas.ts` importa las reglas puras de `whatsapp.reglas`: si algún día se borra WhatsApp, hay que moverlas.

---

## 9. Ampliación pedida el 2026-12-18 (PROPUESTA, falta el OK de Agustín; no se implementó nada)

### 9.1 Criterio nuevo (cambia lo escrito en §6)

- **Pueden pasar por el modelo** (y por Telegram): notas publicadas con su evaluación, observaciones, asistencia y faltas, cuotas con montos, horarios,
  calendario, evaluaciones, promedios, nombres de pila y apellido de los alumnos **de quien pregunta**.
- **Nunca pasan por el modelo ni por el chat:** DNI, domicilio, teléfonos, email, observaciones médicas (la pantalla «Datos personales»). El asistente
  lleva a la pantalla (web) o dice dónde verlos (Telegram). `PrivacidadLlmClient` sigue tapando DNI, celulares y emails que se cuelen en un texto.
- **Reemplaza** la tabla «No se manda nunca» del §6 (que dejaba notas, observaciones y motivos de ausencia solo en la web). Riesgos que quedan **a
  decidir** (ver 9.7): Telegram (en un chat con un bot) no tiene cifrado de extremo a extremo; los proveedores gratuitos pueden guardar o usar lo que reciben (Gemini
  gratuito lo declara); un texto libre (una observación) puede traer datos que ningún filtro reconoce.

### 9.2 Consultas — herramientas por rol (web y Telegram; salvo lo marcado)

Para no quemar los 8.000 tokens/min de cada modelo de Groq, las herramientas se agrupan por tema con un parámetro (`consultar_alumno(tema)`) en vez de
una por dato: unas 6 por rol, no 15. El verificador de respuestas acepta, además de `cantidad…`, los campos `nota`, `promedio` y `porcentaje` calculados por la herramienta.

| Rol | Puede preguntar | Herramientas |
|---|---|---|
| Responsable | De cada hijo **y del conjunto** («todos»): notas publicadas (con evaluación, tipo, fecha y promedio) y notas de cierre publicadas; observaciones (autor, fecha, categoría, texto); asistencia, faltas y clases sin dictar; cuotas (mes, estado, vencimiento, monto); horarios y aula; evaluaciones próximas; calendario del ciclo; historial de cursos; qué documentación falta (solo «falta/está», nunca el contenido); últimos mensajes del instituto en el chat; datos del instituto | `mis_alumnos`, `consultar_alumno(tema)`, `calendario`, `info_instituto`, `mensajes_del_instituto`; (web) `navegar_a`, `mostrar_tutorial` |
| Profesor | De **sus** cursos: nómina; notas por evaluación y por alumno; promedios y **comparaciones** («¿quién tiene mejor promedio en Teens A1?», calculadas por el servidor, nunca por el modelo); asistencia por clase y por alumno, porcentajes, rachas, asistencia pendiente; observaciones que ve en la app; evaluaciones (próximas, sin notas, publicadas/borrador); notas de cierre (estado); horarios; calendario | `mis_cursos`, `consultar_curso(tema)`, `consultar_alumno(tema)`, `asistencia_pendiente`, `calendario`, `info_instituto` |
| Administración | Lo que ve en la app: alumnos (nombre, curso, estado; el resto al legajo), cuotas y deudores, pagos del día/mes y resumen de cobros, asistencia, notas, promedios, observaciones, evaluaciones, cursos, horarios, profesores, documentación pendiente, alumnos con datos incompletos, alertas de automatizaciones, resumen de chats (cuántas conversaciones sin leer y de quién; **no** el contenido), reportes y valor de la cuota | `buscar_alumno`, `consultar_alumno(tema)`, `consultar_curso(tema)`, `consultar_instituto(tema)` (cobros, deudores, reportes, pendientes, alertas), `calendario`, `info_instituto` |
| Secretaría | Igual que administración **sin** Reportes, Configuración, lista de profesores ni niveles | las mismas, con el `tema` recortado |

Nunca: datos de otra familia, de un curso ajeno (profesor), ni nada que la API no le dejaría leer a esa cuenta (las herramientas siguen llamando a los
services, que revalidan). Las respuestas largas se acortan y mandan a la app («son 18 alumnos: te los muestro en Cuotas»); límite de caracteres de Telegram a definir (hoy 700 para WhatsApp, 1.500 para la web).

### 9.3 Botones fijos bajo cada aviso de Telegram (sin modelo: los resuelve el servidor desde la base)

Solo para responsables. `callback_data` = `b:<tipo>:<id corto>` (límite de 64 bytes); al tocar, el servidor vuelve a comprobar que la cuenta del chat es responsable de
ese alumno (una familia nunca ve otro alumno aunque reenvíe el mensaje) y **edita o responde** con el dato.

| Aviso | Botones | Qué responde |
|---|---|---|
| Notas nuevas | **Ver notas** · Ver en la app | Las notas de esa evaluación: evaluación, fecha, nota y promedio del alumno |
| Deuda | **Ver detalle** · **Ya pagué** · Ver en la app | Cuotas vencidas: mes, vencimiento y monto. «Ya pagué» propone (con Confirmar/Cancelar) un mensaje fijo al instituto: «Aviso que ya pagué las cuotas de {mes}. Si no las ven acreditadas, avísenme.» |
| Faltas | **Ver faltas** · **Avisar el motivo** · Ver en la app | Fechas de las últimas faltas y si están justificadas (**sin** el texto del motivo). «Avisar el motivo»: el bot pide «escribí el motivo», toma **tu próximo mensaje tal cual**, arma «Motivo de las faltas de {alumno}: …» y lo propone con Confirmar/Cancelar (sin pasar por el modelo) |
| Observación nueva (**aviso nuevo de Telegram**, hoy solo existe en la campana) | **Ver observación** · Ver en la app | Autor, fecha, categoría y texto |
| Todos | **Silenciar este tipo** | Apaga esa preferencia (`PreferenciaTelegram`); se vuelve a encender en Mi cuenta |
| Todos (opcional) | **Preguntarle al asistente** | Abre la conversación con el asistente sobre ese alumno |

Un botón de un mensaje viejo sigue funcionando (es de lectura) pero con los datos de hoy y los permisos de hoy. Los botones que mandan algo («Ya pagué», «Avisar el motivo») pasan por una propuesta (9.4).

### 9.4 Acciones: siempre propuesta → Confirmar/Cancelar → caso de uso real con los permisos de la cuenta → auditoría

Mecanismo del §7 generalizado: `PropuestaDeAccion` con un registro de tipos (`resolver` los ids en el servidor, `resumen` que arma el servidor, `reverificar` al confirmar, `ejecutar` = el service de siempre). Vence a los 5 min, una pendiente por cuenta, una sola ejecución,
se confirma solo desde el canal donde se propuso y con la misma cuenta. **Lo que se confirma es lo que se ejecuta:** el servidor guarda el texto o los ids mostrados y ejecuta eso, no lo que el modelo diga después. Lo que la persona dicta (un motivo, una observación, un mensaje) se envía **textual**; el modelo solo ordena o redacta el borrador y la persona lo ve entero antes de confirmar.

| Rol | Acción | Caso de uso | Riesgo | Cuidados propios |
|---|---|---|---|---|
| Responsable | Mensaje a la institución (Mensajes) | `ChatService.enviarMensaje` | Bajo | Texto completo en la propuesta; tope de 5 por hora por la vía del asistente |
| Profesor | Cargar notas de una evaluación | `CalificacionService.cargarCalificaciones` | Medio | Evaluación entre las suyas; nombres contra la nómina; muestra «antes → después». **Si la evaluación ya está publicada, avisa que la familia recibe el aviso en el momento.** Publicar la evaluación queda en la app |
| Profesor | Cargar asistencia de una clase | `registrarAsistenciaMasiva` | Medio | Dice «ausentes: …, tarde: …, el resto presente» y la propuesta lista **todos**; una ausencia justificada exige motivo; rechaza día sin clases, clase sin dictar y fecha futura; si ya había asistencia, lo marca como «reemplaza» |
| Profesor | Escribir una observación | `ObservacionService.crearObservacion` | Medio | Texto textual; avisa «la familia la verá y recibirá un aviso»; categoría de la lista (o personalizada de ese curso) |
| Profesor | Marcar «sin clases» (extra, opcional) | `marcarSinClases` | Bajo | Solo un día con clases y sin asistencia guardada |
| Profesor | **Mensaje a la institución** | **no existe hoy** | — | **El profesor no tiene chat** (el módulo de chats es solo familia ↔ instituto). Hay que decidir (9.7, punto 5) |
| Administración / secretaría | Registrar cobro | `CuotaService.registrarPago` | Medio | Ya diseñado en §7: montos del sistema, hasta 10 alumnos y 24 cuotas |
| Administración / secretaría | Escribir una observación | `crearObservacion` | Bajo | Igual que arriba |
| Administración / secretaría | Mensaje a una familia (Chats) | `ChatService.enviarMensaje` | Medio | Texto textual; sale como mensaje del instituto |
| Administración / secretaría | Inscribir un alumno con responsable **existente** | `AlumnoService.inscribirAlumno` | Medio | Solo nombre, apellido, curso (del ciclo activo) y responsable elegido por nombre; avisa si ya hay un alumno parecido; crea la cuota del mes y puede cambiar el descuento por hermanos (lo dice en el resumen) |
| Administración / secretaría | Responsable **nuevo**, DNI, domicilio, celular | — | — | **Datos personales: no pasan por el modelo** → el asistente abre «Inscribir alumno» con lo no personal ya cargado y se completa en la app |
| Administración | **Crear cuenta** | `UsuarioService.crearCuenta` | Medio-alto | **Asistida, no ejecutada** (9.5) |

**Solo en la app** (riesgo alto o dato personal; el asistente solo puede explicar o llevar a la pantalla): desactivar o reactivar cuentas, cambiar roles, contraseñas y emails; editar datos personales de un alumno o responsable; dar de baja o reactivar un alumno; cambiar de responsable (recalcula descuentos y avisa a dos familias); crear o editar cursos y reasignar profesor; **publicar** evaluaciones o notas de cierre (avisa a las familias); cargar notas de cierre; pasar de año; bloquear/desbloquear/activar ciclos; calendario y pausas; **toda la Configuración** (valor y día de vencimiento de la cuota, datos del instituto); niveles; automatizaciones; WhatsApp y Telegram; autorización de imagen (acto de la familia); borrar cualquier cosa; anular un cobro (no existe).

### 9.5 Crear usuarios sin mandar contraseñas por el chat

La contraseña **nunca** pasa por el chat ni por el modelo, y el email de la cuenta tampoco (es un dato de contacto). Propuesta:

1. El asistente (web o Telegram) identifica la ficha sin cuenta **por nombre** (la lista «Sin cuenta» ya existe) o el rol a crear.
2. Responde «Te dejo el formulario listo» y abre `/usuarios?pestana=sin-cuenta&crear=<fichaId>` (solo ids, nada personal): `CrearCuentaModal` aparece con el email de la ficha ya cargado y **la contraseña la escribe el administrador en la app** (campo con ojito, como hoy).
3. En Telegram es un botón con enlace (necesita `TELEGRAM_URL_APP` https y que el administrador tenga sesión; sin eso, el texto dice «entrá a Usuarios → Sin cuenta»).

Alternativas que **no** recomiendo: (a) que el servidor genere una contraseña temporal y la muestre por el chat (queda guardada en Telegram y en el historial); (b) un enlace de un solo uso para que la persona elija su contraseña (cambia la decisión de que «el sistema no envía correos y nadie cambia su propia contraseña»).

### 9.6 Fases propuestas (cada una termina con resumen y OK tuyo)

| Fase | Contenido |
|---|---|
| **T3** | Asistente por Telegram (canal `telegram`, elección de rol, límites) · consultas nuevas por rol en web y Telegram (9.2) · botones fijos de lectura (9.3: Ver notas, Ver detalle, Ver faltas, Ver observación, Silenciar) + aviso de observación nueva por Telegram · actualización de las reglas de datos (§6) con lo que apruebes en 9.7 |
| **T4** | Motor de propuestas (tabla, vencimiento, confirmar/cancelar en la web y en Telegram, auditoría) · acciones del responsable (mensaje a la institución, «Ya pagué», «Avisar el motivo») y del profesor (notas, asistencia, observación, sin clases y, según 9.7-5, mensaje a la institución) |
| **T5** | Acciones de administración y secretaría: cobro, observación, mensaje a una familia, inscribir con responsable existente, asistente de «crear cuenta» e «inscribir» que abren el formulario cargado |
| **T6** | Webhook en el VPS (el T4 de antes) y prueba real de punta a punta |

Si preferís pasos más chicos, T3 se parte en T3a (canal + consultas del responsable) y T3b (profesor, administración y botones).

### 9.7 Decisiones que necesito de Agustín

1. **Telegram sin cifrado de extremo a extremo:** ¿se aceptan notas, observaciones, montos y faltas en el chat con el bot? (Antes estaba prohibido.)
2. **Proveedores gratuitos:** con datos de menores (notas, observaciones) recomiendo **sacar Gemini gratuito de la cadena** cuando la conversación ya usó esas herramientas (queda Groq y OpenRouter con ZDR) o, directamente, dejarlo solo para preguntas sin datos de alumnos. ¿Lo aplico?
3. **Observaciones:** ¿el texto pasa por el modelo (A, como pediste) o solo fecha, autor y categoría por el modelo y el texto por un botón/pantalla (B, más seguro porque es texto libre que puede traer cualquier cosa)? Recomiendo B para responsables y A para el profesor sobre lo que él mismo escribió.
4. **Motivo de una ausencia:** ¿se muestra el texto del motivo (puede ser médico)? Recomiendo solo «justificada: sí/no» y el motivo en la app.
5. **Profesor → institución:** no existe un chat del profesor. Opciones: (a) extender Chats a profesores (nueva conversación por profesor, bandeja compartida, vistos…: es una funcionalidad nueva, no un detalle); (b) un aviso a administración y secretaría con el texto del profesor (aparece en la campana; sin conversación); (c) dejarlo afuera por ahora. Recomiendo (b) para empezar.
6. **Acciones de administración por Telegram:** un teléfono perdido con Telegram abierto equivale a una sesión abierta. Recomiendo permitirlas con confirmación y los mismos topes, más un máximo de acciones confirmadas por día por cuenta (por ejemplo 30) y que la franja de las acciones sea la del instituto. ¿Aceptás eso o las acciones de administración quedan solo en la web?
7. **Montos en el chat:** los de la deuda y los cobros aparecen al tocar el botón o al preguntar (no en el aviso). ¿Bien?

---

## 10. Decisiones de Agustín sobre la sección 9 (2026-12-18) y fases definitivas

1. **Telegram sin cifrado de extremo a extremo:** aceptado. Notas, observaciones, montos y faltas pueden ir en el chat con el bot.
2. **Gemini se queda en la cadena siempre**, también cuando la conversación ya consultó datos de alumnos.
3. **Observaciones:** opción **B para responsables** (el modelo ve fecha, tipo y autor; el texto lo muestra el servidor con el botón «Ver observación») y opción **A para el profesor** sobre lo que él mismo escribió (T3b).
4. **Motivo de una ausencia:** se muestra, tanto en el botón «Ver faltas» como cuando se lo preguntan al asistente (web y Telegram; por WhatsApp sigue sin mandarse).
5. **Profesor → institución:** opción (c), queda afuera por ahora.
6. **Acciones de administración por Telegram:** sí, con los topes del §7 y un máximo de **30 confirmaciones por día por cuenta**.
7. **Montos:** no van en el aviso de deuda; se ven con «Ver detalle» o preguntándole al asistente.

| Fase | Contenido |
|---|---|
| **T3a** (hecha, falta OK) | Asistente por Telegram (canal `telegram`) **solo para responsables** + consultas del responsable en web y Telegram + botón «Ver observación» |
| **T3b** (hecha 2026-12-18, falta OK) | Consultas del profesor, administración y secretaría; botones fijos de los avisos («Ver notas», «Ver detalle», «Ver faltas», «Ver observación», «Silenciar»); aviso de observación nueva por Telegram; observaciones con texto (A) para el profesor |
| **T4** | Motor de propuestas (Confirmar/Cancelar) + acciones del responsable y del profesor (incl. «Ya pagué» y «Avisar el motivo») |
| **T4b — voz** (diseño a presentar al llegar) | Mensajes de voz (ver 10.2) |
| **T5** | Acciones de administración y secretaría (máximo 30 confirmaciones por día por cuenta en Telegram) |
| **T6** | Webhook en el VPS y prueba real de punta a punta |

### 10.1 T3a: lo que se hizo y cómo funciona

- **Canal `telegram`** (`CanalAgente`; la columna `canal` de la base es texto: no hubo migración). Mismo `AgenteService`, mismas herramientas, mismo verificador y mismo control de calidad que la web (tope de 1.500 caracteres). El presupuesto de tokens por minuto del sistema (16.000) ahora cuenta web **y** Telegram (WhatsApp sigue aparte).
- **Quién pregunta:** la cuenta vinculada al chat y el rol con el que trabaja ahí (`rolEfectivo`), nunca el mensaje. `AsistenteParaTelegram` (`agente/agente.telegram.ts`) implementa el puerto `AsistenteDeTelegram` (`telegram/telegram.asistente.ts`); `container.ts` lo conecta con `telegramService.conectarAsistente(...)`: telegram/ no conoce al agente. Otros roles reciben «Por ahora el asistente por Telegram es solo para familias…» y no llegan al modelo.
- **Conversación:** se sigue la última del chat si tuvo movimiento en las últimas 2 horas; `/nueva` empieza otra. **Límite:** 20 preguntas cada 10 minutos por cuenta (en memoria) y 600 caracteres por pregunta; un mensaje sin texto (audio, foto) responde «Por ahora solo entiendo mensajes escritos». Si el asistente falla, el chat recibe un aviso corto (nunca el error ni la pregunta en el log).
- **Herramientas del responsable por Telegram:** `mis_alumnos`, `cuotas_del_alumno` (con montos), `horario_del_alumno`, `asistencias_del_alumno` (con motivo), `evaluaciones_del_alumno`, `notas_del_alumno`, `observaciones_del_alumno`, `info_instituto`, `calendario`. No hay `navegar_a` ni `mostrar_tutorial` (no hay pantallas): el prompt manda a decir en qué sección de la app está lo que buscan. Los datos personales siguen sin existir para el modelo («No doy datos personales por Telegram… Datos personales en la app»).
- **Observaciones (opción B):** la herramienta devuelve cantidad, fecha, tipo y autor («Lucía Peralta · Secretaría»), y `nota`. En Telegram suma una acción `observaciones` (que el modelo **no** ve) y el servidor la convierte en un botón «Ver observación del 09/11 · felicitación» por cada una (hasta 5; `callback_data` = `ob:<id>`, solo si entra en 64 bytes). Al tocarlo, `TelegramService` comprueba la cuenta y el rol del chat, y `ObservacionService.obtenerDeMiHijo` devuelve el texto solo si el alumno es de ese responsable (si no, «No pude mostrar esa observación»); el texto sale en un mensaje nuevo, sin pasar por el modelo. En la web no hay botones: el texto se ve en el resumen del alumno.
- **Pruebas:** `server/tests/agente-telegram.test.ts` y `agente-herramientas.test.ts` (puras), `_telegram` (sección 17, con un asistente falso), `_telegram-asistente` (punta a punta contra la base con modelo y bot falsos) y `_agente` actualizada.

### 10.2 Fase de voz (T4b): pedido, el diseño se presenta al llegar a ella

- **Telegram:** el usuario manda un audio, el bot lo descarga, lo transcribe con Whisper de Groq (`whisper-large-v3-turbo`, plan gratuito: **hay que verificar límites y formatos aceptados en la documentación de Groq antes de diseñar**) y sigue igual que un mensaje escrito.
- **Web:** botón de micrófono en el panel del asistente que graba y manda el audio por el mismo camino.
- **Siempre antes de responder:** «🎤 Entendí: «…»» con la transcripción. Las acciones siguen exigiendo Confirmar/Cancelar.
- **Límites pedidos:** audios de hasta 1 minuto, tope por usuario por día y **el audio no se guarda** después de transcribirlo.
- A resolver en el diseño: el audio sale a un tercero (Groq) y puede traer datos personales dichos en voz (el filtro actual solo mira texto), por lo que la transcripción pasa por el mismo `PrivacidadLlmClient` antes de seguir; formato de los audios de Telegram (OGG/Opus) y de la grabación del navegador; qué hacer con un audio vacío o ininteligible.

---

## 11. Acciones para todos los roles (pedido 2026-12-18; aprobado; A1, A2 y A3 hechas y aprobadas el 2026-12-20)

Pedido: que **todas** las cuentas (responsable, profesor, secretaría y administración) puedan pedirle acciones al asistente, por la web y
por Telegram, escritas o por voz. Ejemplos: el profesor toma asistencia, carga notas, escribe una observación o crea un examen; un
responsable escribe «quiero mandarle un mensaje al instituto: …» y el mensaje llega a Mensajes. Reemplaza el reparto de §10 (T4 para
responsable y profesor, T5 para administración): ahora es **un solo motor para todos**, entregado en tandas con un OK por tanda (11.5).

### 11.1 El motor (lo de §7 y §9.4, con lo que falta para que sea seguro)

- **El modelo nunca ejecuta.** Cada herramienta de acción solo **propone**: el servidor resuelve nombres a ids (contra lo que esa cuenta
  puede ver), arma el resumen y guarda una `PropuestaDeAccion`. Al modelo vuelve `{ listo: true }` o, si algo no se pudo resolver,
  `{ decir: "…" }` con la pregunta («¿Tomás Pérez de Kids 1 o Tomás Gómez de Teens A2?»).
- **La persona confirma con un botón** (web: tarjeta en el panel del asistente; Telegram: mensaje con «Confirmar» / «Cancelar»,
  `callback_data` `p:<id corto>:si|no`). **Lo que se ejecuta es exactamente lo que se mostró** (ids y textos guardados), nunca lo que el
  modelo diga después.
- **Al confirmar:**
  1. Se toma la propuesta una sola vez: `pendiente → ejecutando` si no venció (5 min), es de esa cuenta, rol y canal.
  2. Se vuelve a comprobar que la cuenta siga activa, con ese rol (y en Telegram, conectada) y que los datos no hayan cambiado
     (cuota todavía impaga y con el mismo monto, nota anterior igual…). Si algo cambió: «Mientras tanto cambió algo: pedímelo de nuevo».
  3. Se llama al **caso de uso de siempre** (el mismo que usa la pantalla), con los permisos de la cuenta. El caso de uso ya es
     atómico, valida y publica sus anuncios, así que las pantallas de los demás se actualizan solas.
  4. Se marca `confirmada` o `fallida` y se audita (ids y cantidades, nunca el texto de la conversación).
- **Autoría (hallazgo de esta revisión):** hoy lo que entra por Telegram **no** pasa por `ejecutarComo` (solo lo hace `authMiddleware`
  en los pedidos web). Sin arreglarlo, una acción hecha desde Telegram saldría en las pantallas como «el sistema cobró…». La ejecución
  de una propuesta corre siempre dentro de `ejecutarComo({ usuarioId, rol })`.
- **Una pendiente por cuenta**: una propuesta nueva cancela la anterior. Un botón viejo responde «Esta propuesta ya no sirve».
- **Lo dictado va textual:** un mensaje, una observación o un motivo se guardan tal cual se ven en la propuesta; el modelo puede
  ordenar o redactar un borrador, pero la persona lo lee entero antes de confirmar. Con voz, la propuesta muestra el texto entendido.
- **Topes:** máximo de confirmaciones por día por cuenta en Telegram (30, decidido para administración; ver decisión 3). Los topes de
  cada acción (por ejemplo, hasta 10 alumnos y 24 cuotas en un cobro) salen de §7.
- **Sin deshacer** (opción A de §7): lo hecho se corrige desde la pantalla, como siempre.
- **Dónde vive:** módulo propio `modules/acciones/` (agregado `PropuestaDeAccion`, un registro de tipos
  `{ tipo, roles, canales, resolver, resumen, reverificar, ejecutar }`, y su controller `GET /api/acciones/:id` y
  `POST /api/acciones/:id/confirmar|cancelar`). `agente/` solo define las herramientas que proponen; `telegram/` solo dibuja los
  botones. Cada tipo llama al service de su módulo, nunca a Prisma.
- **Tokens:** cada herramienta suma unos 150 a 250 tokens por llamada y Groq recomienda de 3 a 5 herramientas. Por eso se ofrecen solo
  las del rol (unas 4 o 5 por rol, agrupadas) y se mide con `agente-medir-tokens.ts` en la primera tanda antes de sumar más.

### 11.2 Qué puede hacer cada rol

| Rol | Acción | Caso de uso | Cuidados |
|---|---|---|---|
| Responsable | Mandar un mensaje al instituto (Mensajes) | `ChatService.enviarMensaje` | Texto textual; tope de 5 por hora por esta vía |
| Responsable | Botón «Ya pagué» en el aviso de deuda | `ChatService.enviarMensaje` | Mensaje fijo «Aviso que ya pagué las cuotas de {meses} de {alumno}…» |
| Responsable | Botón «Avisar el motivo» en el aviso de faltas | `ChatService.enviarMensaje` | El bot pide el motivo y propone «Motivo de las faltas de {alumno}: …». **No** justifica la falta: eso lo decide el profesor |
| Profesor | Tomar asistencia de una clase | `registrarAsistenciaMasiva` | «Faltaron X e Y, Z llegó tarde» → la propuesta lista a **todos** («el resto presente»); fecha por defecto hoy; rechaza un día sin clases o futuro; si ya había asistencia dice «reemplaza» |
| Profesor | Justificar una falta | `registrarAsistenciaMasiva` (vuelve a guardar ese día) | Exige el motivo |
| Profesor | Crear un examen u otra evaluación | `CalificacionService.crearEvaluacion` | Curso (entre los suyos), nombre, tipo, fecha y período (julio o noviembre, deducido de la fecha); nace en **borrador** |
| Profesor | Cargar notas de una evaluación | `cargarCalificaciones` | Nombres contra la nómina; muestra «antes → después»; si la evaluación ya está publicada avisa que la familia recibe el aviso al confirmar |
| Profesor | Escribir una observación | `ObservacionService.crearObservacion` | Texto textual y categoría de la lista; avisa que la familia la ve |
| Profesor | Marcar «sin clases» | `marcarSinClases` | Solo un día con clases y sin asistencia guardada |
| Secretaría y administración | Registrar un cobro | `CuotaService.registrarPago` | Montos del sistema, nunca del modelo; hasta 10 alumnos y 24 cuotas; medio de pago de la lista |
| Secretaría y administración | Mandar un mensaje a una familia | `ChatService.enviarMensaje` | Sale como mensaje del instituto |
| Secretaría y administración | Escribir una observación | `crearObservacion` | Igual que el profesor |
| Secretaría y administración | Inscribir un alumno con un responsable **que ya existe** | `AlumnoService.inscribirAlumno` | Nombre, apellido, curso del ciclo activo y responsable por nombre; avisa si hay un alumno parecido, la cuota del mes y el descuento por hermanos |
| Administración | Crear una cuenta | — | **Asistida, no ejecutada** (§9.5): abre el formulario cargado; la contraseña nunca pasa por el chat |

**Siempre en la app** (riesgo alto o datos personales; el asistente explica o lleva a la pantalla): todo lo de la lista de §9.4
(cuentas, roles y contraseñas, datos personales, bajas, cambio de responsable, cursos, publicar, notas de cierre, ciclos, calendario,
Configuración, niveles, automatizaciones, autorización de imagen, borrar cosas).

### 11.3 Tandas (cada una termina con resumen y OK de Agustín)

| Tanda | Contenido |
|---|---|
| **A1** | Motor completo (tabla, confirmar y cancelar en la web y en Telegram, vencimiento, autoría, auditoría, topes) + las tres del responsable. Es la de menos riesgo y prueba el motor de punta a punta |
| **A2** | Profesor: asistencia, justificar, crear evaluación, notas, observación, sin clases |
| **A3** | Secretaría y administración: cobro, mensaje a una familia, observación, inscribir con responsable existente, crear cuenta asistida |

### 11.4 Decisiones que necesito de Agustín

1. **Cómo se confirma:** solo con el botón (recomendado: un «sí» escrito o dicho puede ser respuesta a otra cosa) o también escribiendo
   «confirmar».
2. **Publicar** evaluaciones y notas desde el bot: §9.4 lo dejó solo en la app porque avisa a todas las familias. ¿Se mantiene?
3. **Tope diario en Telegram:** ¿30 confirmaciones por día para todos los roles, o solo para administración y secretaría?
4. **Orden de las tandas:** A1 → A2 → A3 (recomendado), o empezar por el profesor (A2 con el motor).
5. **Web y Telegram a la vez:** recomiendo que cada acción salga en los dos canales desde su tanda (el motor es el mismo).

### 11.5 Decisiones de Agustín (2026-12-18)

1. **Se confirma solo con el botón** (Confirmar / Cancelar); un «sí» escrito o dicho no confirma nada.
2. **Publicar evaluaciones y notas también desde el bot** (cambia §9.4): el profesor puede publicar una evaluación y las notas de cierre
   de un curso y período, siempre con propuesta y botón. La propuesta avisa a cuántas familias les llega el aviso. Entra en la tanda A2.
3. **Tope de 30 confirmaciones por día por cuenta en Telegram, para todos los roles.**
4. **Orden de las tandas:** A1 → A2 → A3.
5. **Canales:** cada acción sale **en la web y en Telegram** desde su tanda: el motor es el mismo y solo cambia cómo se dibujan los
   botones (tarjeta en el panel del asistente o botones del mensaje).
