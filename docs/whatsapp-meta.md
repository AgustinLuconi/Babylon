# WhatsApp: lo que hay que hacer en Meta (trámite del instituto)

El sistema ya sabe armar y mandar los avisos (cuotas vencidas y faltas seguidas). Para que salgan de verdad hace falta conectarlo con
el número de WhatsApp Business del instituto. Hasta entonces funciona en **modo registro**: guarda cada aviso y deja constancia de
que se mandaría, pero no sale nada. Esto lo hace quien tenga acceso a la cuenta de Meta del instituto; el sistema no se toca.

Referencias oficiales (los pasos y pantallas de Meta cambian: conviene seguir siempre su documentación):
- [Plantillas de mensaje](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview)
- [Códigos de error](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes)

## 1. El número en modo coexistencia
El instituto ya usa un número con la app de **WhatsApp Business** en el celular. La **coexistencia** permite que ese mismo número siga
andando en la app (para conversar con las familias como hoy) y, a la vez, mande los avisos automáticos por la API.
- Actualizar la app de WhatsApp Business del celular a la última versión.
- Desvincular los dispositivos vinculados (WhatsApp Web, etc.) si Meta lo pide al conectar.
- Conectar el número a una cuenta de WhatsApp Business de Meta (la cuenta del instituto) siguiendo el asistente de Meta.
- Los mensajes que manda la API **se cobran por mensaje** (el valor para Argentina hay que confirmarlo en la tabla de precios vigente de Meta).
- Las respuestas de las familias siguen llegando a la app del celular, no al sistema.

## 2. La app de Meta y el token
- Crear (o usar) una app de Meta con el producto WhatsApp y asociarla a la cuenta del instituto.
- Generar un **token permanente** (de usuario del sistema) con permiso para enviar mensajes de WhatsApp.
- Anotar el **ID del número de teléfono** (*Phone number ID*) y, para el webhook, el **secreto de la app** (*App Secret*).

## 3. Las cuatro plantillas (categoría **Utilidad**, idioma **es_AR**)
Meta exige que cada mensaje que inicia la conversación sea una plantilla aprobada. Se crean a mano con **estos nombres y textos
exactos** (los números entre llaves son las variables):

1. `babylon_cuotas_vencidas` — "Hola {{1}}, te escribimos de Babylon English Institute. {{2}} tiene {{3}} cuotas vencidas sin pagar. Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá."
2. `babylon_faltas_seguidas` — "Hola {{1}}, te escribimos de Babylon English Institute. {{2}} faltó a las últimas {{3}} clases de {{4}}. Si hubo un motivo, avisanos respondiendo este mensaje."
3. `babylon_cuotas_vencidas_recordatorio` — "Hola {{1}}, te recordamos que {{2}} sigue teniendo {{3}} cuotas vencidas sin pagar en Babylon English Institute. Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá."
4. `babylon_faltas_seguidas_recordatorio` — "Hola {{1}}, te escribimos de Babylon English Institute: {{2}} sigue sin asistir a {{4}} (ya son {{3}} clases seguidas). Si hay algo que debamos saber, respondé este mensaje."

Qué lleva cada variable: {{1}} el nombre del responsable, {{2}} el nombre del alumno, {{3}} la cantidad (cuotas vencidas o clases
seguidas) y {{4}} el curso. Si se cambia un texto hay que volver a aprobar la plantilla, y los nombres y el orden de las variables no
se pueden cambiar sin cambiar también el sistema.

## 4. Variables de entorno del servidor (`server/.env`)
| Variable | Para qué |
|---|---|
| `WHATSAPP_TOKEN` | El token permanente. **Nunca** se sube al repositorio ni se comparte. |
| `WHATSAPP_PHONE_NUMBER_ID` | El ID del número de teléfono. |
| `WHATSAPP_ENTORNO` | `produccion` para mandar a cualquier número. Con cualquier otro valor solo se manda a `WHATSAPP_SOLO_A`. |
| `WHATSAPP_SOLO_A` | Números de prueba (formato `549…`, separados por coma): lo único que recibe mensajes fuera de producción. |
| `WHATSAPP_APP_SECRET` y `WHATSAPP_VERIFY_TOKEN` | Para el webhook de estados (ver el punto 6). |
| `WHATSAPP_GRAPH_VERSION` | Versión de la API de Meta (opcional; por defecto la vigente al implementar). |

## 5. De "registro" a "enviando de verdad" (en este orden)
1. **Sin credenciales**: modo *sin conectar*. Los avisos se registran.
2. **Con credenciales y sin `WHATSAPP_ENTORNO=produccion`**: modo *solo pruebas*. Solo reciben mensajes los números de `WHATSAPP_SOLO_A`
   (poner los celulares del equipo). Probar con una alerta real de prueba y ver el mensaje en el celular.
3. **Con `WHATSAPP_ENTORNO=produccion`**: modo *conectado*. Recién ahí los avisos llegan a las familias.
En Configuración → Automatizaciones, cada regla tiene el interruptor "Avisar a la familia por WhatsApp" (nace **apagado**). Al conectar
por primera vez el sistema fija la fecha de activación: **solo se avisan las alertas que se abran desde esa fecha**; las que ya
estaban abiertas no se avisan nunca de forma retroactiva.

## 6. Webhook de estados (opcional, va último)
Sirve para ver si cada mensaje fue **entregado**, **leído** o **falló**. Necesita que el servidor tenga una dirección pública.
- URL a cargar en Meta: `https://<dirección-pública>/api/whatsapp/webhook`
- Token de verificación: el valor de `WHATSAPP_VERIFY_TOKEN`.
- Suscribir el campo de mensajes. Cada pedido llega firmado con el secreto de la app (`WHATSAPP_APP_SECRET`) y el sistema descarta los
  que no tengan la firma correcta.
Sin webhook los envíos se quedan en "Enviado": todo lo demás funciona igual.

## 7. Qué ve y qué controla el administrador
- Interruptor por regla, "No repetir el aviso antes de N días" (por defecto 7), "Recordar cada N días mientras siga la situación"
  (vacío = no recordar) y "Máximo de recordatorios" (por defecto 3).
- Horario de envío (por defecto de 09:00 a 20:00, hora de Argentina): lo que se abre fuera de horario espera a que llegue.
- La lista "Envíos de WhatsApp" con el estado de cada mensaje (nunca muestra el teléfono completo).
- Sin casilla de consentimiento (decisión del instituto): si una familia pide no recibir más avisos, se la bloquea desde la app del
  celular del instituto o ella bloquea el número en WhatsApp.
