# Voz (T4b): notas de voz al asistente — diseño aprobado (2026-12-18)

Aprobado por Agustín. Se empieza por **Telegram**; la **web** es una fase aparte. Nada de esto está implementado hasta que cada fase se confirme.

## Hechos verificados en la documentación oficial

| Dato | Fuente | Valor |
|---|---|---|
| Modelo | Groq | `whisper-large-v3-turbo` (multilingüe), 0,04 USD/hora en plan pago |
| Endpoint | Groq | `POST https://api.groq.com/openai/v1/audio/transcriptions` |
| Formatos | Groq | flac, mp3, mp4, mpeg, mpga, m4a, ogg, wav, webm |
| Tamaño máximo | Groq | 25 MB (plan gratis) / 100 MB (plan de pago) |
| Facturación mínima | Groq | 10 s por pedido |
| Parámetros útiles | Groq | `language` (ISO-639-1) mejora precisión y latencia; `prompt` ≤ 224 tokens; `response_format` `verbose_json` trae `no_speech_prob` y `avg_logprob`; `temperature` 0 |
| **Límites plan gratis (whisper-large-v3 y turbo)** | Groq | **10 pedidos/min, 100 pedidos/día, 1.800 s de audio/hora, 7.200 s de audio/día** (a nivel organización) |
| Retención | Groq | No guarda por defecto; hasta 30 días de registros por confiabilidad y abuso; retención cero (ZDR) activable por el cliente; el endpoint de transcripción es compatible |
| Nota de voz | Telegram | objeto `Voice`: `file_id`, `file_unique_id`, `duration`, `mime_type`, `file_size`; formato OGG con Opus |
| Descarga | Telegram | `getFile` baja hasta 20 MB; el enlace vale al menos 1 hora |

**No confirmado en la documentación:** que Groq acepte Opus dentro de OGG (lista `ogg`, no dice el códec). Se prueba primero con una nota de voz real (Fase V0). Si Groq la rechaza no se agrega `ffmpeg` ni otra dependencia pesada sin consultar: se presentan las opciones y su costo en RAM del VPS (1 GB).

**Corrección sobre el diseño anterior:** los límites de Whisper en el plan gratis son los de arriba (el cupo de ~1.000 pedidos/día medido en los modelos de chat no aplica a Whisper). El tope diario del sistema se calcula contra **100 pedidos/día y 7.200 s/día**.

## Decisiones de Agustín

1. Retención cero en Groq: la activa él en la consola si el plan gratis lo permite (y avisa).
2. Topes: **10 audios por cuenta por día y 60 s cada uno.** Global del instituto como se propuso.
3. Web: la transcripción va a la caja de texto para corregirla; **no se envía sola**.
4. **Gemini queda afuera de la voz.**
5. Primero la prueba real con una nota de voz por su bot (V0).

## Diseño

- **Entrada:** solo notas de voz (`voice`) en chat privado. Audios de archivo y videomensajes: «Solo entiendo texto o notas de voz».
- **Topes antes de bajar nada:** `duration` ≤ 60 s y `file_size` ≤ ~1 MB; se vuelven a comprobar con los bytes reales (lo declara quien envía).
- **Sin disco:** el audio vive en memoria (Buffer), va a Groq y se descarta. No se guarda audio ni archivo.
- **Puerto `Transcriptor`** (`modules/agente/`), adaptador de Groq con `fetch` + `FormData` (sin dependencias nuevas, misma `GROQ_API_KEY`) y adaptador falso para pruebas. Parámetros: `language=es`, `temperature=0`, `verbose_json`; el `prompt` lleva solo vocabulario fijo (cuotas, notas, Kids, Teens, Unit, test…), **nunca nombres de alumnos**.
- **Modelos:** `whisper-large-v3-turbo` → `whisper-large-v3` → mensaje amable «No pude entender el audio ahora, escribímelo». Sin Gemini. Whisper local no es viable en 1 GB.
- **Audio dudoso:** texto vacío o `no_speech_prob` alto → «No te escuché bien, ¿lo repetís o me lo escribís?» sin llamar al asistente.
- **Qué ve el usuario:** «🎤 Entendí: «…»» y la respuesta sale por el flujo de texto de siempre (mismos permisos, verificador y filtro de datos personales).
- **Topes de uso:** por cuenta 10 audios/día (día de Argentina) y 60 s cada uno; global ~80 audios/día y ~1.440 s/hora (margen sobre los 100/día y 1.800 s/hora de Groq); cada audio cuenta al menos 10 s (facturación mínima). Al llegar al tope global: «Hoy ya usamos muchos audios, escribime el mensaje».
- **Auditoría:** solo duración, tamaño, modelo, resultado y error; nunca el audio ni el texto.
- **Datos que pasan por un modelo:** a Groq (transcripción) el audio sin metadatos (sin cuenta, sin nombres en el `prompt`, sin teléfono); a los modelos de chat, el texto transcripto ya filtrado (DNI, celulares y emails tapados). Las acciones de T4 **nunca** se ejecutan solo con lo transcripto: siempre propuesta con datos del sistema y botones Confirmar/Cancelar; un nombre ambiguo se pregunta.
- **Variables nuevas (solo en `.env.example`):** modelo, segundos máximos y topes por día.

## Fases

- **V0 — prueba real (primero):** una nota de voz real contra Groq para confirmar Opus en OGG, medir latencia y leer los encabezados `x-ratelimit-*` (confirma 100/día). (Cambio de plan: sin script suelto; la prueba se hace directamente con el bot, ver V1.)
- **V1 — Telegram (integrada 2026-12-18, falta la prueba real de Agustín):** puerto, adaptador, topes, auditoría, mensaje «🎤 Entendí».
- **V2 — web (aparte):** botón de micrófono en `AsistentePanel` con `MediaRecorder` (webm/opus o mp4), corte a los 60 s, solo HTTPS o localhost, la transcripción va a la caja de texto.

## Pruebas

Incluyen frases con palabras en inglés para ver si Whisper las deforma, p. ej. «¿Cómo le fue a Tomasav en el Unit 4 test?», «¿Cuándo es el mock exam de Teens A2?», «¿Tiene cuotas vencidas de Kids?». Se comparan texto esperado y obtenido y se anota qué se deforma (candidatos a ir en el `prompt` de vocabulario).
