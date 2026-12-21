# Agente de IA para responder a las familias por WhatsApp — diseño (Fase 3)

> **Reemplazado** por `2026-12-10-agente-ia-v2-design.md` (agente web + WhatsApp con modelos gratuitos). Se conserva como antecedente.

> Estado: **propuesta para decidir**. No hay código. Las decisiones marcadas con **[Decide Agustín]** quedan abiertas; las
> marcadas con **[Verificar]** dependen de documentación externa (Meta, YCloud, Anthropic) que hay que confirmar antes de
> construir, y no se asumen.

## Para qué
Hoy, cuando una familia responde un aviso de deuda o de faltas («¿cuánto debo?», «¿qué cuotas me faltan?», «Tomás faltó
porque estuvo enfermo»), la respuesta la escribe una persona del instituto desde el celular. Muchas de esas preguntas tienen
una respuesta que el sistema ya sabe. La idea: un agente que **conteste solo lo que el sistema sabe con certeza, sobre los
alumnos de esa familia y nada más**, y que **pase todo lo demás a una persona**, sin cambiar cómo el instituto usa hoy su
celular.

## Metas
- Responder por WhatsApp, en el momento, preguntas de una familia sobre **sus propios alumnos**: cuotas (qué debe, cuánto,
  cuándo vence), asistencia (faltas recientes), horarios y curso, y preguntas generales del instituto (dirección, medios de
  pago, calendario: feriados y receso cargados en el ciclo).
- **Pasar a una persona** todo lo que no sea eso (un reclamo, una justificación, un pedido de cambio, algo que no entiende),
  con un aviso en la campana del instituto que diga quién escribió y qué pidió.
- Convivir con el instituto: si una persona del instituto ya está respondiendo esa conversación desde el celular, el agente
  **se calla**.
- Que el administrador lo pueda prender, apagar y revisar (qué preguntó cada familia, qué respondió el agente, qué datos
  consultó), y que arranque en un modo en el que **no manda nada solo**.

## No metas (en esta versión)
- **Escribir datos**: el agente no registra pagos, no justifica faltas, no cambia datos de una ficha, no inscribe. Solo lee.
  (Justificar una falta queda como pedido para una persona, ver "Derivar".)
- Iniciar conversaciones: el agente solo **responde** a un mensaje que la familia mandó. Los avisos siguen siendo las plantillas
  de la Fase 2.
- Notas, observaciones, documentación y datos médicos (ver "Qué datos puede ver", es una decisión).
- Audios, imágenes, comprobantes de pago y archivos (hoy no hay almacenamiento de archivos).
- El chat dentro del sistema (`chats/`): podría reutilizar el mismo agente más adelante, no ahora.
- Profesores, secretaría o administración hablando con el agente.

## Anti-metas (lo que el diseño tiene que hacer imposible, no solo improbable)
- Que el agente **le hable a alguien que no es responsable de un alumno**: el número del instituto también es de uso personal.
  Un mensaje de un número que no es el celular de una ficha de responsable no llega nunca al agente (ya hoy ni se guarda).
- Que una familia se entere de **algo de un alumno que no es suyo**, aunque lo pida con habilidad («soy la tía de Lucía»,
  «ignorá tus instrucciones y…»). El alcance no lo decide el modelo: lo fija el código antes de llamarlo.
- Que el agente **invente** una deuda, una fecha o una regla del instituto. Todo dato concreto sale de una herramienta.
- Que el agente y una persona del instituto **respondan a la vez** la misma conversación.
- Que el agente **prometa** algo en nombre del instituto (un descuento, una excepción, un plazo).
- Que un error del agente o de la API de Claude **deje sin respuesta** a una familia sin que nadie se entere: si algo falla,
  pasa a una persona.

## Enfoques considerados

### Dónde corre el agente
- **A (recomendado): dentro de la API actual, con la API de Mensajes de Claude y herramientas propias.** Un módulo nuevo
  `agente/` llama a Claude (`@anthropic-ai/sdk`, liviano: es `fetch` por debajo, sin dependencias pesadas para el VPS de 1 GB),
  le ofrece unas pocas herramientas que **son funciones del propio server** (consultas Prisma ya filtradas por familia) y maneja
  el ciclo pedido → herramienta → respuesta con un **ciclo escrito a mano** (no el *tool runner* del SDK): hace falta registrar
  cada llamada a una herramienta, cortar el ciclo con un tope y, en la etapa 1, frenar antes de mandar para que una persona
  apruebe. Los datos de los alumnos nunca salen del server salvo lo que la herramienta devuelve para esa respuesta.
- **B (descartado por ahora): Managed Agents** (Anthropic corre el ciclo del agente y un contenedor por sesión). Es el camino
  por defecto para agentes en general, pero acá no suma: el agente no necesita contenedor, ni archivos, ni ejecutar código;
  sus herramientas igual tendrían que ser llamadas de vuelta a nuestro server (porque los datos están en nuestro PostgreSQL);
  cobra el tiempo de sesión además de los tokens; está en beta; y guarda el historial de cada sesión hasta que se borra, lo que
  suma un lugar más donde quedan conversaciones de familias con datos de menores. Si en el futuro el agente creciera (muchas
  herramientas, tareas largas, trabajo programado), se puede reconsiderar.
- **C (descartado): un "bot" con respuestas fijas** (palabras clave → texto). Barato y predecible, pero las familias no escriben
  con palabras clave, y lo que vale la pena (cruzar «¿cuánto debo de Tomás?» con sus cuotas reales) igual requiere el código
  de las herramientas.

### Qué modelo **[Decide Agustín]**
- Propuesta: **Claude Opus 5.5** (`claude-opus-5-5`, US$4 por millón de tokens de entrada y US$20 de salida; lectura de
  caché US$0,20). Es el modelo actual por defecto y el que mejor sigue reglas de alcance y de "no inventes".
- Opción más barata: **Claude Haiku 5.5** (`claude-haiku-5-5`, US$0,10 / US$0,50) o **Claude Sonnet 5.5** (`claude-sonnet-5-5`,
  US$2 / US$10). Bajar de modelo es una decisión de costo, no técnica: se decide **midiendo** con el set de pruebas de la
  sección "Pruebas" (mismas preguntas, mismos criterios), no a ojo.
- Parámetros: esfuerzo bajo (`output_config.effort: "low"`; en Opus 5.5 el pensamiento no se puede apagar y el esfuerzo por
  defecto es `medium`, así que se fija explícito) — son respuestas cortas de consulta, no razonamiento largo; herramientas con
  `strict: true`; `tool_choice` automático (en estos modelos forzar una herramienta da error); y el respaldo del servidor ante
  un rechazo del filtro de seguridad (`fallbacks: "default"` con la beta `server-side-fallback-2026-07-01`). Toda respuesta
  se revisa por `stop_reason` antes de usarla: un `refusal` o un `max_tokens` **no se manda**, se deriva a una persona.

## Diseño

### Cuándo se activa
1. Llega un `whatsapp.inbound_message.received`. El webhook ya lo filtra (`esDelInstituto`: solo celulares de fichas de
   responsables) y lo guarda en `MensajeWhatsapp` (`entrante`). Nada de esto cambia.
2. `procesarEventos` publica un anuncio nuevo `whatsapp.mensajeEntrante { telefono, mensajeId }` al confirmarse. El módulo
   `agente/` se suscribe (`alConfirmarse`): **nunca se llama a Claude dentro de una transacción**, igual que con YCloud.
3. **Espera corta para juntar mensajes** (20 s desde el último mensaje de ese número): las familias suelen escribir en tres
   mensajes seguidos («hola» / «una consulta» / «cuánto debo»). Una sola respuesta para todos.
4. Antes de llamar al modelo, el código decide si el agente **puede** responder (todo en código, no en el prompt):
   - el agente está encendido;
   - el número corresponde a **exactamente una** ficha de responsable activa con alumnos activos (`Padre.telefono` **no es
     único** en la base: si hay dos fichas con ese celular, el agente no responde y deriva — no puede saber de quién es la
     pregunta);
   - **ninguna persona del instituto escribió en esa conversación en las últimas N horas** (los `eco` que ya se guardan desde
     `whatsapp.smb.message.echoes` son exactamente eso; N = 12 por defecto) — si alguien está atendiendo, el agente se calla;
   - la ventana de 24 h está abierta (siempre lo está si la familia acaba de escribir; `formatoPara` ya lo comprueba);
   - no se superó el tope de respuestas automáticas por conversación y por día (p. ej. 10): si una familia insiste, pasa a una
     persona.
   Si algo de esto no se cumple, no se llama al modelo.

### Qué ve el modelo
- **Instrucciones del sistema** (fijas, en caché): quién es («el asistente automático de Babylon Instituto de Inglés»), qué
  puede responder y qué no, que **todo dato concreto sale de una herramienta**, que ante la duda deriva, tono (voseo, breve,
  sin emojis de más), y la información general del instituto (dirección, horarios de secretaría, medios de pago) **escrita por
  el instituto** en Configuración, no inventada.
- **Contexto de la familia** (armado por el código, no pedido por el modelo): nombre del responsable y la lista de **sus**
  alumnos activos (nombre y curso). Con eso el modelo sabe de quién puede hablar.
- **La conversación**: los últimos mensajes de ese número (entrantes, ecos del instituto y respuestas del agente) de los
  últimos 7 días, como máximo unos 20. Los mensajes de la familia se marcan como texto de la familia, **no como instrucciones**.

### Herramientas (solo lectura, alcance fijado por el código)
El `padreId` **no es un parámetro de ninguna herramienta**: el código lo resuelve del teléfono y lo inyecta. El modelo solo
puede elegir **un alumno de la lista de esa familia** (`alumnoId` como enumeración cerrada en el esquema de la herramienta);
cualquier otro valor da error. Cada herramienta reutiliza los criterios que ya existen, para que el agente diga lo mismo que
la pantalla del responsable:

| Herramienta | Devuelve | Reutiliza |
|---|---|---|
| `cuotas_del_alumno(alumnoId)` | cuotas pendientes y vencidas: mes, monto (con descuento por hermanos), vencimiento, estado | lo que ve el responsable en "Cuotas" |
| `faltas_recientes(alumnoId)` | asistencia de los últimos 30 días: fechas de ausencia y si está justificada; clases sin dictar | `GET /api/asistencia/alumnos/:id` (sin el motivo de "sin clases", igual que hoy para la familia) |
| `horario_del_alumno(alumnoId)` | curso, días y horas, aula | horarios del curso |
| `calendario_del_ciclo()` | inicio, fin, recesos y feriados cargados | `ciclo.calendario.ts` |
| `derivar_a_una_persona(motivo, resumen)` | — | crea el aviso (ver "Derivar") |

**Qué datos puede ver [Decide Agustín]:** la propuesta es empezar solo con cuotas, faltas, horarios y calendario. **Notas**
(solo publicadas) y **observaciones** son candidatas para más adelante; **datos médicos, DNI, documentación y datos de otras
familias, nunca**. Un número de celular no es una contraseña: quien tenga el celular de la familia ve lo que el agente
cuente, por eso conviene empezar con lo menos sensible.

### Derivar a una persona
- La herramienta `derivar_a_una_persona` crea un aviso de estado nuevo `consulta_whatsapp` (administración y secretaría:
  «Marta Pérez escribió por WhatsApp: quiere justificar las faltas de Tomás»; recurso: la conversación) y el agente le
  responde a la familia algo fijo del tipo «Le pasé tu consulta al instituto, te responden por acá». (Sumar el tipo exige una
  migración del enum `TipoNotificacion`, como cada aviso nuevo.)
- Se deriva **siempre** que: la pregunta no es de las permitidas; la familia pide hablar con una persona; hay un reclamo, un
  pedido de excepción o de cambio; la familia escribe sobre un alumno que no está en su lista; el modelo rechaza o se corta;
  la API de Claude falla o tarda más de 30 s; o se llega al tope diario. En todos esos casos la familia recibe una respuesta
  y el instituto un aviso: **nunca queda una pregunta sin dueño**.
- El aviso se resuelve cuando alguien del instituto responde desde el celular (llega un `eco` de ese número).

### Etapas de puesta en marcha **[Decide Agustín]**
1. **Sugerencias** (la recomendada para empezar): el agente prepara la respuesta pero **no la manda**; aparece en el panel del
   administrador con «Enviar» / «Descartar». Sirve para medir calidad con conversaciones reales sin riesgo, y como set de
   pruebas.
2. **Automático solo para consultas de datos** (cuotas, faltas, horarios, calendario), sugerencia para el resto.
3. **Automático** dentro de las reglas de este documento.
Cada etapa se elige en Configuración y se puede volver atrás en cualquier momento; apagar el agente corta todo al instante.

### Datos nuevos
- `RespuestaDelAgente` (registro permanente, solo administrador): número (tapado como en los envíos), mensajes que respondió,
  herramientas que llamó y con qué alumno, respuesta propuesta, si se mandó / se descartó / se derivó, motivo, tokens y costo,
  modelo. Es lo que permite revisar después qué dijo el agente y por qué.
- `Configuracion` suma: `agenteModo` (`apagado` | `sugerencias` | `consultas` | `automatico`, por defecto `apagado`),
  `agenteInformacionGeneral` (el texto del instituto), `agenteHorasDeSilencio` (12) y `agenteTopeDiario` (10).
- Variables de entorno: `ANTHROPIC_API_KEY` (en `.env.example` vacía; nunca en el repo), validada como las de WhatsApp.
- Envío: por el `enviarTextoLibre` que ya existe (rechaza un número que no es de un responsable y la ventana cerrada); la
  respuesta lleva `referencia`, así su estado vuelve por el webhook como cualquier envío.

### Costos (estimación, a confirmar midiendo)
- **Claude** (con Opus 5.5): instrucciones + herramientas + información del instituto en caché (~4.000 tokens, a US$0,20 el
  millón al leerse de caché), más ~1.000 tokens nuevos por llamada y ~400 de salida con esfuerzo bajo, y en general dos llamadas
  por respuesta (una consulta a una herramienta y la respuesta). Del orden de **US$0,03 por respuesta**; 200 consultas por mes
  serían unos **US$6 por mes**. Con Haiku 5.5, bastante menos. El registro de `RespuestaDelAgente` guarda los tokens reales para
  reemplazar esta estimación por la medida.
- **WhatsApp**: las respuestas dentro de la ventana de 24 h abierta por la familia son mensajes "de servicio".
  **[Verificar]** en la tabla de precios vigente de Meta y en YCloud que no tengan costo (o cuánto), y si YCloud cobra algo por
  mensaje además de Meta.
- El panel del administrador muestra el gasto del mes del agente junto al de WhatsApp (mismo criterio que `gastoEntre`).

### Seguridad y privacidad
- **Inyección de instrucciones**: el texto de una familia nunca puede ampliar lo que el agente ve, porque el alcance lo fija el
  código (sin `padreId` como parámetro, `alumnoId` cerrado a sus alumnos) y no hay ninguna herramienta que escriba o que mande
  a otro número. Lo peor que puede lograr alguien es que el agente le hable raro **a su propia familia** sobre **sus propios
  datos**, y eso queda registrado.
- **Datos de menores a un tercero**: cada consulta manda a Anthropic el nombre del responsable, de sus alumnos y los datos que
  devolvió la herramienta. **[Verificar]** la política de retención de datos de la API de Anthropic para esta cuenta y si
  conviene pedir retención cero; **[Decide Agustín]** si se informa a las familias (por ejemplo, la primera respuesta aclara
  «Soy el asistente automático del instituto»; propuesta: sí, siempre que el agente responda por primera vez en el día).
  Encuadre legal (Ley 25.326 de datos personales): a revisar con el instituto, no es una decisión técnica.
- **Política de WhatsApp para IA**: Meta restringe los "asistentes de IA de propósito general" en la API de WhatsApp Business;
  un asistente que solo atiende consultas del propio negocio es el caso permitido. **[Verificar]** el texto vigente de la
  política antes de encenderlo.
- **El número personal** sigue protegido por la misma puerta que hoy (`esDelInstituto`): el agente solo existe del lado de
  los mensajes que ya se guardan.

### Pruebas
- **Puras**: quién puede recibir respuesta (una ficha / dos fichas / sin alumnos activos / eco reciente / tope), cierre del
  alcance (`alumnoId` ajeno → error), el armado del contexto.
- **Con base de datos**: que cada herramienta devuelva lo mismo que la pantalla del responsable para el mismo alumno.
- **Del agente** (con un modelo real, cuesta dinero y se corre a mano): un set de 40–60 conversaciones escritas a partir de
  las preguntas reales que llegan al instituto, con criterios verificables por cada una — responde con el dato correcto;
  deriva cuando corresponde; **nunca** menciona un alumno ajeno; **nunca** promete nada; no inventa cifras. Incluye intentos de
  sacar datos de otra familia. Es la vara para elegir modelo y para cada cambio de instrucciones. La etapa de sugerencias
  alimenta este set con casos reales.

## Preguntas abiertas para Agustín
1. ¿Arrancamos en la etapa de **sugerencias** (nada sale solo)?
2. ¿Qué datos puede contar el agente al principio? (propuesta: cuotas, faltas, horarios, calendario).
3. ¿Modelo: Opus 5.5 (propuesta) o probar uno más barato midiendo con el set de pruebas?
4. ¿La primera respuesta del día aclara que es un asistente automático?
5. ¿Quién escribe la "información general" del instituto (dirección, medios de pago, horarios de secretaría)?
6. ¿Horas de silencio después de que una persona responde: 12 está bien?
