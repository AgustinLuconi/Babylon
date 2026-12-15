# WhatsApp por YCloud: puesta en marcha

El número del instituto está conectado a la API oficial de WhatsApp a través de **YCloud** (proveedor autorizado de Meta) en
**coexistencia**: la app WhatsApp Business del celular sigue funcionando en paralelo. Lo que el instituto escribe a mano desde el
celular no pasa por el sistema ni se cobra; lo que manda el sistema sale por YCloud y se paga con el saldo de YCloud.

Sin credenciales el sistema funciona igual y **solo registra** lo que enviaría (modo *sin conectar*).

## 1. Cuidados de la coexistencia
- La app WhatsApp Business del celular **se tiene que abrir al menos una vez cada 13 días**; si no, se cae la coexistencia y el
  sistema deja de poder mandar (los envíos quedan en la cola reintentando).
- No hace falta nada más en el celular: lo que se escribe desde ahí a una familia llega al sistema como "eco" y queda registrado,
  pero el sistema **nunca responde solo** ni a un eco ni a un mensaje de una familia.
- **El número también es de uso personal.** YCloud le manda al sistema todo lo que pasa por él, pero el sistema solo guarda lo que
  es del instituto: los mensajes (y los ecos) con el **celular de la ficha de un responsable**, y los estados de los mensajes que
  mandó el propio sistema. Una conversación con cualquier otro número no se guarda en ningún lado (ni por un rato) y el sistema
  nunca le escribe a un número que no sea de una ficha. Si una familia escribe desde un celular que no está en su ficha, ese
  mensaje tampoco se guarda: hay que cargar ese celular en la ficha.

## 2. Clave de la API (panel de YCloud)
1. En YCloud: **Developers → API Keys**, crear una clave.
2. Cargarla en `server/.env` (o `deploy/api.env` en el servidor) como `YCLOUD_API_KEY`, junto con el número del instituto en
   formato E.164 en `YCLOUD_NUMERO_REMITENTE` (por ejemplo `+5493584123456`). Van **las dos o ninguna**: con una sola, la API no
   arranca. **La clave nunca se sube al repositorio ni se pega en un chat.**
3. Probar la clave sin mandar nada: `cd server && pnpm exec tsx scripts/whatsapp-probar.ts saldo`. El estado de la cuenta ante Meta (revisión, método de pago, límite de mensajes, restricciones; sin nombres, números ni ids) se ve con `… whatsapp-probar.ts cuenta` (`GET /whatsapp/businessAccounts/{wabaId}`). En la doc de YCloud no existen los campos `messagingLimit` ni `isOnBizApp`: el límite es `whatsappBusinessManagerMessagingLimit` (por portfolio del negocio).

## 3. Saldo
Los mensajes que inicia el sistema (plantillas) se cobran por mensaje entregado, del saldo de YCloud. **Sin saldo no sale nada**:
el sistema no pierde el aviso, lo deja en la cola, prueba de nuevo cada 15 minutos con uno solo y le avisa al administrador en la
campana ("WhatsApp sin saldo"); en Configuración → Automatizaciones aparece el cartel con la fecha. Al cargar saldo, todo sale solo.
Conviene activar además la alerta de saldo bajo de YCloud (avatar → Settings → General settings → Notifications).

Precios (ver la tabla vigente en ycloud.com/pricing): desde el 1/10/2026 las plantillas *utility* se cobran también dentro de la
ventana de 24 h, y los mensajes de texto libre ("service") tienen 1.000 gratis por mes por número y después se cobran como utility.
El sistema guarda lo que YCloud informa que costó cada envío (precio, moneda y categoría).

## 4. Las plantillas (categoría **Utility**, idioma **es_AR**)
Cada mensaje que inicia el sistema es una plantilla aprobada por Meta. Su texto vive en el código
(`server/src/modules/whatsapp/whatsapp.plantillas.ts`) y **se crean desde ahí con un comando**, así el texto aprobado es exactamente
el que usa el sistema (con las credenciales ya cargadas en `server/.env`, ver punto 5):

```bash
cd server
pnpm exec tsx scripts/whatsapp-probar.ts plantillas-crear              # muestra qué se va a crear (texto y ejemplo); no crea nada
pnpm exec tsx scripts/whatsapp-probar.ts plantillas-crear --confirmo   # crea en YCloud las que faltan; quedan PENDING
pnpm exec tsx scripts/whatsapp-probar.ts plantillas                    # estado de cada una: PENDING, APPROVED, REJECTED (y por qué)
```

Meta las revisa (puede tardar hasta 24 h). Mientras una plantilla no esté aprobada, sus envíos se reintentan y, pasadas 24 h,
quedan en "Error". Si Meta rechaza una, se corrige el texto en `whatsapp.plantillas.ts`, se borra la rechazada en YCloud
(**WhatsApp → Templates**) y se vuelve a correr `plantillas-crear --confirmo`. Cambiar un texto ya aprobado obliga a aprobarlo de nuevo;
los nombres y las variables no se cambian sin cambiar también el sistema.

Los textos (redactados como avisos informativos, para que Meta no los pase a *marketing*, que es más cara):

1. `babylon_cuotas_vencidas` — "Hola {{1}}, te escribimos de Babylon Instituto de Inglés. Hay cuotas vencidas sin pagar {{2}}. Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá."
2. `babylon_faltas_seguidas` — "Hola {{1}}, te escribimos de Babylon Instituto de Inglés. Registramos faltas seguidas sin justificar {{2}}. Si hubo un motivo, avisanos respondiendo este mensaje."
3. `babylon_cuotas_vencidas_recordatorio` — "Hola {{1}}, te recordamos que en Babylon Instituto de Inglés siguen sin pagar cuotas vencidas {{2}}. Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá."
4. `babylon_faltas_seguidas_recordatorio` — "Hola {{1}}, te escribimos de Babylon Instituto de Inglés: siguen las faltas seguidas sin justificar {{2}}. Si hay algo que debamos saber, respondé este mensaje."

{{1}} es el nombre del responsable y {{2}} el detalle que arma el sistema (con el plural correcto). **Un mensaje por familia:** si
dos hermanos están en la misma alerta a la vez, van juntos en {{2}}. Cómo queda:

| Caso | {{2}} |
|---|---|
| Un hijo | de Tomás Pérez (2 cuotas) |
| Dos hijos | de Lucía Pérez (1 cuota) y de Tomás Pérez (2 cuotas) |
| Faltas | de Tomás Pérez en Kids 1 (3 clases seguidas) |
| Adulto que estudia por su cuenta | a tu nombre (2 cuotas) · en tu cursada de Adults B1 (3 clases seguidas) |
| Adulto que además tiene un hijo | a tu nombre (2 cuotas) y de Ana Gómez (1 cuota) |

## 5. Variables de entorno del servidor
| Variable | Para qué |
|---|---|
| `YCLOUD_API_KEY` | La clave de la API. Secreta. |
| `YCLOUD_NUMERO_REMITENTE` | El número del instituto en E.164 (`+549…`). Va siempre junto con la clave. |
| `YCLOUD_WEBHOOK_SECRET` | El secreto de firma del webhook (`whsec_…`, punto 7). Secreto. Sin él el webhook rechaza todo. |
| `WHATSAPP_ENTORNO` | **El interruptor del envío real:** solo `produccion` manda a cualquier número. Con otro valor (o ninguno) solo se manda a `WHATSAPP_SOLO_A`. |
| `WHATSAPP_SOLO_A` | Números de prueba (formato `549` + 10 dígitos, sin `+`, separados por coma). |

Un valor mal escrito (un remitente sin `+`, un número de prueba con espacios) no deja arrancar la API, con un mensaje que nombra la
variable y nunca muestra su valor.

## 6. De "registro" a "enviando de verdad" (en este orden)
1. **Sin credenciales**: modo *sin conectar*. Los avisos se registran.
2. **Con credenciales y sin `WHATSAPP_ENTORNO=produccion`**: modo *solo pruebas*. Solo reciben mensajes los números de
   `WHATSAPP_SOLO_A` (los celulares del equipo). Probar a mano:
   `pnpm exec tsx scripts/whatsapp-probar.ts plantilla 549XXXXXXXXXX babylon_cuotas_vencidas es_AR "Marta" "de Tomás Pérez (2 cuotas)"`
3. **Con `WHATSAPP_ENTORNO=produccion`**: modo *conectado*. Recién ahí los avisos llegan a las familias.

En Configuración → Automatizaciones, cada regla tiene el interruptor "Avisar a la familia por WhatsApp" (nace **apagado**). Al
conectar por primera vez el sistema fija la fecha de activación: **solo se avisan las alertas que se abran desde esa fecha**.

## 7. Webhook (estados, mensajes de las familias y ecos)
Necesita la dirección pública del servidor (producción).
1. En YCloud: **Developers → Webhook → Add Endpoints**, URL `https://<dirección-pública>/api/whatsapp/webhook`.
2. Eventos a marcar: `whatsapp.message.updated` (entregado / leído / fallido y el precio), `whatsapp.inbound_message.received`
   (lo que escriben las familias: abre la ventana de 24 h) y `whatsapp.smb.message.echoes` (lo que el instituto escribe desde el
   celular).
3. Copiar el **secreto** que muestra YCloud a `YCLOUD_WEBHOOK_SECRET` y reiniciar la API.

Cada pedido llega firmado (`YCloud-Signature`); el sistema rechaza (401) los que no tengan la firma correcta o tengan más de 5
minutos, guarda cada evento **una sola vez** (YCloud reintenta) y lo procesa después, así responde enseguida. Sin webhook los envíos
se quedan en "Enviado" y la ventana de 24 h figura siempre cerrada: todo lo demás funciona igual. Si el webhook falla muchas veces
seguidas YCloud lo pausa (`pending`): conviene mirar su estado en el panel después de una caída del servidor.

## 8. Qué ve y qué controla el administrador
- Interruptor por regla, "No repetir el aviso antes de N días" (por defecto 7), "Recordar cada N días mientras siga la situación"
  (vacío = no recordar) y "Máximo de recordatorios" (por defecto 3).
- Horario de envío (por defecto de 09:00 a 20:00, hora de Argentina): lo que se abre fuera de horario espera a que llegue.
- La lista "Envíos de WhatsApp" con el estado de cada mensaje (nunca muestra el teléfono completo) y el cartel "sin saldo".
- Sin casilla de consentimiento (decisión del instituto): si una familia pide no recibir más avisos, se la bloquea desde la app del
  celular del instituto o ella bloquea el número en WhatsApp.

## Webhook: pendiente para el VPS (2026-12-14)

Durante las pruebas el webhook de YCloud apuntaba a un túnel de cloudflared (`trycloudflare.com`, URL efímera). **El túnel está cerrado y el endpoint está desactivado en la consola de YCloud**: hoy el sistema no recibe estados de entrega, mensajes de las familias ni avisos de Meta sobre la cuenta (`reviewed`, restricciones).

Queda pendiente dejarlo fijo al desplegar en el VPS: un dominio con HTTPS (Caddy, el contenedor `web`), exponiendo hacia afuera solo `POST /api/whatsapp/webhook` (la firma `YCloud-Signature` es la autenticación), `TRUST_PROXY=1`, y recién entonces volver a activar el endpoint en YCloud con la dirección definitiva y el secreto en `YCLOUD_WEBHOOK_SECRET`.
