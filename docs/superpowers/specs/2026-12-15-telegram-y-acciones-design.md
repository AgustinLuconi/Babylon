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
