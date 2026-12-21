# Asistente de IA: proveedores de modelos

Diseño: `docs/superpowers/specs/2026-12-10-agente-ia-v2-design.md`. Este documento cubre de dónde salen los modelos, por qué
se llama directo a cada proveedor (y no por FreeLLMAPI), qué le llega a cada uno y cómo se prueban.

## Cómo elige el sistema el modelo

`server/src/modules/agente/` define el puerto `LlmClient`. `container.ts` arma el cliente con `elegirLlmClient(leerEntornoLlm())`:

| `LLM_MODE` | Qué usa |
|---|---|
| (vacío) | Nada: el asistente responde "no está disponible" |
| `fallback` | **El que se usa.** Proveedores directos en el orden de `LLM_FALLBACK_ORDEN`, cada uno con su `<PROVEEDOR>_API_KEY` y `<PROVEEDOR>_MODEL`. `<PROVEEDOR>_MODEL` admite varios modelos separados por comas: cada uno es un eslabón aparte de la cadena (en el lugar de su proveedor), con su propio cupo y su propio enfriamiento. Ante 429, 5xx, tiempo agotado o error de red, ese eslabón descansa 60 s (o lo que pida su `Retry-After`, hasta 10 min) y se prueba el siguiente. Un 400/401/403 no cambia de eslabón: es un error de configuración |
| `fake` | Respuesta fija de prueba (no se permite con `NODE_ENV=production`) |

El modo `freellmapi` existió en la Fase 1 y se borró del código (ver "Por qué se descartó FreeLLMAPI").

Las variables mal cargadas no dejan arrancar la API, y el error nombra la variable, nunca su valor.

```
LLM_MODE="fallback"
LLM_FALLBACK_ORDEN="groq,openrouter,gemini,zai"
GROQ_API_KEY="…"         GROQ_MODEL="openai/gpt-oss-120b,openai/gpt-oss-20b,qwen/qwen3.8-27b"
OPENROUTER_API_KEY="…"   OPENROUTER_MODEL="z-ai/glm-5.3:free"
GEMINI_API_KEY="…"       GEMINI_MODEL="gemini-flash-lite-latest,gemini-3.8-flash"
ZAI_API_KEY="…"          ZAI_MODEL="glm-4.7-flash"
```

## Proveedores admitidos

Solo proveedores con nivel gratuito real y clave de su consola oficial (nada de cookies ni cuentas web). Se verificó el
2026-12-10/11 contra la documentación de cada uno y con las claves del instituto:

| Proveedor | Consola | Cupo gratuito (medido) | Qué hacen con los datos |
|---|---|---|---|
| Groq | console.groq.com/keys | 1.000 pedidos por día **por modelo** y 8.000 tokens por minuto (encabezados `x-ratelimit-*`) | Por defecto no guarda lo enviado (registros hasta 30 días solo por abuso). No dice que entrene |
| OpenRouter (modelos `:free`) | openrouter.ai | 50 pedidos por día entre todos los `:free` (1.000 si se cargan 10 créditos) | No guarda los mensajes por defecto; usarlos para entrenar es optativo y viene apagado |
| Z.ai (GLM), **en la cadena desde 2026-12-20** (`glm-4.7-flash`) | z.ai/manage-apikey/apikey-list ("Standard API Key") | GLM-4.7-Flash figura "Free" en su tabla de precios; los límites solo se ven con sesión iniciada (z.ai/manage-apikey/rate-limits) | Procesa en **Singapur**; por la API (servicio "Business") no entrena con lo enviado salvo para prevenir abusos o seguridad; lo guarda solo lo necesario, sin plazo fijo |
| Gemini (Google AI Studio) | aistudio.google.com/apikey | **20 pedidos por día** para `gemini-3.8-flash` (`GenerateRequestsPerDayPerProjectPerModel-FreeTier`) | **El nivel gratuito usa lo enviado para mejorar sus productos y lo pueden leer revisores humanos** ("Used to improve our products: Yes") |

Una pregunta con herramienta usa 2 o 3 pedidos al modelo. DeepSeek y Qwen directo (Alibaba) no se suman, por decisión (Qwen ya
se prueba por Groq). Cerebras (solo una prueba de 30 días con USD 5) y Mistral (su plan
gratis no incluye la API) quedaron afuera.

**Orden de la cadena (decisión de Agustín, 2026-12-10): Groq → OpenRouter → Gemini.** Gemini va último a propósito: solo se usa
si los otros dos no responden, porque es el único que declara usar lo enviado (y su cupo es el más chico).

## Privacidad: qué le llega a un proveedor

**Riesgo:** los alumnos son en su mayoría menores, y al menos un proveedor de la cadena (Gemini gratuito) usa lo que recibe para
mejorar sus productos, con posible lectura de personas. Por eso a **cualquier** proveedor le llega lo mínimo, sea cual sea su
política:

1. **Las herramientas (Fase 2) devuelven lo mínimo.** El alumno es una clave corta (`a1`, `a2`) con el nombre de pila. Nunca van
   apellido completo (como mucho la inicial, solo en la web), DNI, teléfonos, emails, direcciones ni observaciones médicas. El
   modelo nunca recibe ids de la base ni datos de otras familias.
2. **Barrera final (`PrivacidadLlmClient`, ya hecha):** envuelve a todo proveedor real y, antes de mandar, tapa con
   `[dato personal]` lo que tenga forma de DNI (7 u 8 dígitos), de celular o de email. Lo tapa en los mensajes de la familia, en
   las respuestas anteriores y en los resultados de herramientas, y deja un aviso en el registro, sin el contenido. No reconoce
   direcciones: eso depende solo del punto 1.
3. **OpenRouter:** cada pedido lleva `provider: { zdr: true, data_collection: "deny" }`, así OpenRouter solo usa endpoints sin
   retención ni recolección de datos. Si el modelo deja de tener uno, rechaza el pedido en vez de mandarlo a otro lado.
4. **Sin historial viejo:** al modelo se le mandan solo los últimos mensajes de texto, sin resultados viejos de herramientas
   (Fase 2).
5. **Sabemos siempre quién recibe cada pedido:** el sistema llama directo a cada proveedor (ver por qué se descartó FreeLLMAPI).

## Cerebras y Mistral: revisados otra vez (2026-12-11), siguen afuera

| | Cerebras | Mistral |
|---|---|---|
| ¿API gratis permanente? | **No.** Su página de límites responde "Is there a permanently free tier? No. The Free Trial is time- and credit-bounded": USD 5 que vencen a los 30 días y exige medio de pago (cerebras.ai/pricing) | **No.** "Free mode includes a monthly allowance for trying Vibe and Studio, but no API usage": las claves gratis responden 402 (docs.mistral.ai, "Usage and rate limits"). La API es con créditos prepagos o los planes Pro/Team |
| Datos | Política de privacidad: "We do not retain inputs and outputs associated with our training, inference and chatbot Services"; no encontramos una frase explícita sobre entrenamiento | Términos comerciales (4.2): no entrena con datos de clientes salvo opt-in/opt-out; para una cuenta gratuita no se pudo confirmar (la política de privacidad no cargó) |

Como la regla es "solo modelos gratuitos", ninguno de los dos entra. Si algún día se paga, Cerebras sirve `gpt-oss-120b` y
`qwen-3.8-27b` (los mismos que Groq) con límites mucho más altos.

## Z.ai: privacidad antes de sumarlo

> **EN LA CADENA (2026-12-20, decisión de Agustín).** `glm-4.7-flash` (el único gratis según la tabla de precios; aparece en
> la tabla aunque no en `--listar`) dio 7/8 en ~5 s con `agente-probar-modelos.ts`; la primera pasada tuvo tres 429 seguidos
> (pocas preguntas a la vez) y la segunda ninguno. Agustín acepta que no tenga control de retención. Va último: Groq →
> OpenRouter → Gemini Flash-Lite → Gemini 3.8 Flash → Z.ai. Lo de abajo es historia.

Z.ai no documenta un interruptor por pedido como el `zdr` de OpenRouter: según docs.z.ai no entrena con lo que llega por la
API, pero procesa en Singapur y no fija un plazo de retención. Recibiría lo mismo que los demás (nombre de pila de los alumnos,
claves cortas, montos y fechas; DNI, celulares y emails tapados por `PrivacidadLlmClient`). Sumarlo a `LLM_FALLBACK_ORDEN` es una
decisión de privacidad de Agustín, no solo de rendimiento.

> **DESCARTADO (2026-12-13).** Z.ai queda afuera de la cadena. Motivos: (1) `glm-4.5-flash` tarda 15–37 s por respuesta (promedio
> ~20 s), por encima de los topes del agente (12 s por llamada al modelo, 25 s por pregunta), así que nunca llegaría a contestar a
> tiempo; (2) `glm-4.7-flash` (el que figuraba gratis) devuelve 429 siempre y no aparece en `--listar`; (3) `glm-4.5-flash` está
> anunciado para retiro; (4) procesa en Singapur sin control de retención. Se quitó `ZAI_API_KEY` de `server/.env`. El código del
> proveedor `zai` (`PROVEEDORES_LLM`) queda por si se retoma con un modelo rápido. La decisión de abajo es historia.

**Decisión (2026-12-11, reemplazada):** Z.ai entra como respaldo **antes de Gemini**, sabiendo que **procesa en Singapur y no tiene un control
de retención como el ZDR de OpenRouter** (no hay forma de pedirle por pedido que no guarde nada). Queda pendiente de que esté
cargada `ZAI_API_KEY`: entonces se corre `agente-probar-modelos.ts --proveedor zai --listar`, la tabla de casos y la medición de
tokens, y recién ahí se agrega a `LLM_FALLBACK_ORDEN` (`groq,openrouter,zai,gemini`).

## Z.ai (GLM-4.7-Flash): lo verificado y lo que falta

Verificado en docs.z.ai el 2026-12-11:

- Dirección compatible con OpenAI: `https://api.z.ai/api/paas/v4/` (`PROVEEDORES_LLM.zai`). Existe otra,
  `/api/coding/paas/v4`, del GLM Coding Plan, que sus condiciones limitan a herramientas de programación: no se usa.
- Herramientas: `tools` con `tool_choice` solo en `auto` (lo que ya manda el sistema). Errores de cupo: HTTP 429 con códigos
  propios (1302 límite de pedidos, 1305 sobrecarga, 1113 sin saldo): el adaptador ya los trata como 429.
- Datos: "generally processed in Singapore"; por la API no entrena ("will not train models on such User Content, except as
  necessary to prevent abuse…").

**No documentado (no se supone):**

- **El id exacto del modelo.** "GLM-4.7-Flash" aparece solo en la tabla de precios; la lista del parámetro `model` trae
  `glm-4.7`, `glm-5.3-flash` y otros, pero no un `glm-4.7-flash`. Se confirma con la clave:
  `pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor zai --listar`.
- **Los límites del plan gratis** (por minuto, por día, concurrencia): solo en el panel con sesión iniciada.
- **Si GLM-4.7-Flash piensa siempre.** La serie GLM-4.7 "will think compulsorily"; si con 400 tokens se corta antes de responder
  (`fin: largo` en `--detalle`), hay que probar `thinking: { type: "disabled" }` o subir el tope.

## Gemini 3: firmas de pensamiento

Gemini 3 devuelve en cada llamada a herramienta una firma opaca (`tool_calls[].extra_content.google.thought_signature` en la API
compatible con OpenAI; verificado con una respuesta real) y **exige recibirla de vuelta** en el pedido siguiente: sin ella
responde 400 ("Function call is missing a thought_signature"). Documentación: aistudio.google.com/docs/thought-signatures.

- `LlamadaHerramienta.datosDelProveedor` guarda esos datos con el nombre del eslabón que los dio (`proveedor/modelo`, p. ej.
  `gemini/gemini-3.8-flash`), y `OpenAICompatibleLlmClient` solo se los devuelve a ese mismo eslabón (a Groq un campo de Gemini
  le daría error; a otro modelo de Gemini le va el relleno, como a cualquier llamada ajena).
- Si la cadena cambia de proveedor a mitad de una pregunta, Gemini recibiría llamadas que pidió otro modelo, sin firma. Para eso
  Google documenta un relleno, `"skip_thought_signature_validator"`, que el sistema pone en esas llamadas
  (`RELLENO_FIRMA_GEMINI`, por `opcionesDeProveedor("gemini")`).

## Por qué se descartó FreeLLMAPI (2026-12-11)

FreeLLMAPI (proxy de código abierto que reparte los pedidos entre varias claves) se probó en desarrollo con las claves del
instituto y se descartó por privacidad, no por memoria (usaba ~56 MiB):

1. **Activa solo proveedores sin clave.** Al arrancar habilitó por su cuenta 7 proveedores que nadie eligió ni revisamos
   (aihorde, aisense, halx, keenable, kilo, ovh, parallel), además de Groq, OpenRouter y Gemini.
2. **No se puede fijar el destino.** Aun pidiendo el id propio de un proveedor (`qwen/qwen3.8-27b` de Groq), cuando ese proveedor
   está ocupado el pedido salta a otro que tenga el mismo modelo. En las pruebas, `openai/gpt-oss-20b` y `qwen/qwen3.8-27b`
   terminaron a veces en **OVH**, y `auto` fue a OVH en la primera llamada (se vio en el encabezado `X-Routed-Via`).
3. **No tenía los modelos ZDR de OpenRouter** que aprobamos, y no está claro que le pase a OpenRouter el pedido de ZDR.
4. **Gasta el cupo:** revisa la salud de cada proveedor cada ~5 minutos con las claves cargadas (con Gemini, 20 pedidos por día,
   eso se nota).

Con datos de menores, "no sabemos a quién le llega" no es aceptable. Se sacó del compose de producción y de `respaldar.sh`, y
los topes de memoria volvieron a los de antes. En las pruebas solo viajaron mensajes de prueba ("hola"), nunca datos.

## Probar modelos

`server/scripts/agente-probar-modelos.ts` corre 8 consultas en español contra cada modelo, con herramientas y datos
**inventados** (nunca lee la base). Para cada consulta mide si pidió la herramienta correcta, si los argumentos son válidos, si
la respuesta trae el dato pedido, si está en español y es breve, si no inventó montos ni un DNI, y la demora.

```bash
cd server
pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor groq --modelos openai/gpt-oss-120b,qwen/qwen3.8-27b --repetir 2
pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor gemini --modelos gemini-3.8-flash --reintentos 3 --detalle
pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor fake --modelos x        # sin red: comprueba el script
```

Cada caso informa los tokens que gastó (entrada + salida de todas sus vueltas) y el resumen, el promedio por caso y el pedido
más grande. Opciones: `--repetir N` (cada caso N veces), `--pausa MS` (entre llamadas; 2.500 ms por defecto), `--reintentos N` (reintenta
una llamada ante un 503 o un tiempo agotado, esperando 5, 10, 20 s…) y `--detalle` (muestra cada respuesta y, si vino vacía, por
qué terminó). Ojo con los cupos: OpenRouter y Gemini se agotan con una o dos corridas.

### Resultados (2026-12-11)

| Proveedor | Modelo | Aciertos | Demora por caso | Notas |
|---|---|---|---|---|
| Groq | `openai/gpt-oss-120b` | 16/16 | 3,8 s | De producción en Groq |
| Groq | `qwen/qwen3.8-27b` | 16/16 | 3,6 s | Groq lo marca "Preview": puede retirarlo con poco aviso |
| Groq | `openai/gpt-oss-20b` | 15/16 | 3,7 s | Falló un saludo |
| Groq | `llama-3.3-70b-versatile` | — | — | **Sacado:** ya no está para la cuenta (404, no figura en `/models`) |
| OpenRouter | `meta/muse-ember-1.1:free` | 4 de los 4 que respondió (con piso de 2.000 tokens) | 5–13 s | Razona antes de contestar: con 400 tokens se cortaba sin responder (`fin: largo`). Desde el 2026-12-11 OpenRouter lleva un piso de 2.000 tokens de respuesta (`MAX_TOKENS_MINIMO_OPENROUTER`; OpenRouter no tiene cupo por tokens). Los otros 4 casos dieron 429 al empezar la corrida |
| OpenRouter | `z-ai/glm-5.3:free` (desde 2026-12-20: muse-ember se retiró y daba 404) | 8 de 8 | ~6 s | Endpoint ZDR (Decart), con herramientas; reemplaza a muse-ember |
| OpenRouter | `scaledown/toolcall:free` | 0/8 | 12 s | Encadena herramientas y nunca contesta: no sirve como asistente |
| Gemini | `gemini-3.8-flash` | sin medir | — | La firma de pensamiento ya está resuelta (respondió bien "Sofía tiene clase en el Aula 2"); el cupo de 20/día se agotó antes de completar la tabla |

### Tokens por pregunta (Groq, 2026-12-11)

El cupo que más aprieta en Groq son los **8.000 tokens por minuto por modelo** (entrada + salida). Medido con el script (prompt
de prueba corto y 3 herramientas):

| Modelo | Tokens por pregunta | Pedido más grande (entrada) | Pregunta con herramienta |
|---|---|---|---|
| `openai/gpt-oss-120b` | 864 de promedio | 495 | ~1.000 (dos vueltas: pedir la herramienta y contestar) |
| `qwen/qwen3.8-27b` | 1.197 de promedio | 750 | ~1.400 |

Es decir, unas 8 preguntas por minuto por modelo con este prompt mínimo; el de la Fase 2 va a ser más grande (más
herramientas y el historial), así que se mide otra vez ahí. Por eso: prompt de sistema corto, definiciones de herramientas
compactas y solo las del rol, e historial acotado. Con dos modelos de Groq en la cadena, cuando uno llega a su tope (429) el
otro sigue, cada uno con su cupo.

El evaluador del script normaliza cualquier espacio (gpt-oss escribe "Aula 2", con un espacio angosto que no corta la
línea); antes de esa corrección, gpt-oss parecía fallar casos que había respondido bien.

## Memoria (VPS de 1 GB)

Sin contenedor de IA, los topes de producción son los de siempre: postgres 384m (`shared_buffers=128MB`), api 352m
(`--max-old-space-size=256`), web 128m. Suma de topes 864m; el uso esperado es ~200–440 MiB. La API solo suma llamadas HTTP
salientes.

**Propuesta que sigue en pie: 1 GB de swap como red de seguridad**, con `vm.swappiness=10`, que solo se usa si la RAM se acaba
(evita que, ante un pico como una actualización con dos versiones de la API a la vez o un `pg_dump` grande, el kernel mate un
contenedor). Primero revisar `free -h` en el servidor: algunos VPS ya traen swap. Los pasos, solo si no hay swap y con OK de
Agustín:

```bash
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf && sudo sysctl --system
```

## El agente (Fase 2)

`POST /api/agente/chat` `{ conversacionId?, mensaje }` (todos los roles; 20 mensajes cada 10 minutos por cuenta) →
`{ conversacionId, respuesta, acciones }`. `AgenteService` arma el pedido (prompt corto por rol y canal, un mensaje con la fecha
y, para un responsable, sus alumnos con clave; los últimos 10 mensajes de texto hasta 6.000 caracteres; la pregunta), ofrece
solo las herramientas del rol y del canal y repite hasta 4 vueltas (25 s en total, 400 tokens de respuesta). Herramientas:
`mis_alumnos` (responsable), `buscar_alumno` (instituto, solo web), `cuotas_del_alumno` y `horario_del_alumno` (responsable e
instituto). Cada una queda en `UsoHerramientaAgente` (claves cortas, nunca ids ni textos); las conversaciones se borran a los 90
días sin mensajes y la auditoría al año (tarea de las 03:00). Sin proveedor responde "El asistente no está disponible en este
momento.".

### Verificador de respuestas (contra los datos inventados)

Cada respuesta pasa por `agente.verificador.ts` antes de llegar al usuario: los datos de un alumno que menciona (montos, horas,
fechas, aulas, cantidades) tienen que estar en lo que devolvieron las herramientas **en esa misma pregunta**, o en la pregunta o
en el contexto del pedido (la fecha y los nombres de pila). El historial no cuenta: un dato de una respuesta anterior pudo haber
cambiado o haber sido inventado. Las cantidades ("dos cuotas vencidas") valen si hubo al menos una herramienta, porque se cuentan
de una lista. Si algo no tiene respaldo, la respuesta **se descarta** (no se guarda ni se muestra), queda en la auditoría
(`UsoHerramientaAgente` con herramienta `verificador_de_respuesta`, resultado `descartado`, el eslabón y solo los **tipos** de
dato, nunca los valores) y se le hace la misma pregunta al **siguiente eslabón** de la cadena (`OpcionesChat.saltear`; un
eslabón salteado no se enfría: en la pregunta siguiente vuelve a estar). Hasta 3 intentos por pregunta; si todos inventan,
"No pude resolverlo, probá de otra forma.". Aplica a todos los modelos.

Además: si la pregunta parece ser sobre un alumno (cuotas, horario, aula, faltas, notas o el nombre de uno de sus alumnos) y el
modelo contestó **sin consultar ninguna herramienta**, se le repite una vez con `tool_choice: "required"` (Groq lo admite con
qwen3.8-27b: verificado 2026-12-11). Temperatura 0,1 en todos los pedidos, salvo Gemini 3.x, que la tiene en desuso
(`sinTemperatura`).

### Tokens con el agente real (2026-12-11, `scripts/agente-medir-tokens.ts`)

Conversaciones inventadas: un responsable (saludo, cuotas, horario y una repregunta) y la secretaría (buscar + cuotas, y una
repregunta). Cuenta entrada + salida de todas las vueltas.

| Modelo (Groq) | Tokens por pregunta | La más cara | Preguntas por minuto (8.000 tokens/min) | Calidad |
|---|---|---|---|---|
| `openai/gpt-oss-120b` | 1.331 | 1.814 (secretaría: buscar + cuotas) | ~6 (peor caso ~4) | 6/6 |
| `openai/gpt-oss-20b` | 1.365 | 1.919 | ~5 (peor caso ~4) | 6/6 (con el prompt final) |
| `qwen/qwen3.8-27b` | 1.345 | 2.419 | ~5 (peor caso ~3) | **Inventó un aula y un horario sin consultar** y no siguió una repregunta: no es confiable con el prompt real |

**Con el verificador, `tool_choice: "required"` y temperatura 0,1** (misma fecha, 13 preguntas por modelo: 10 de un
responsable en dos conversaciones y 3 de la secretaría; cada modelo solo, sin el resto de la cadena):

| Modelo (Groq) | Tokens por pregunta | La más cara | Descartadas por inventar | Hubo que exigirle herramienta | Observaciones |
|---|---|---|---|---|---|
| `openai/gpt-oss-120b` | 1.753 | 3.886 | 1 (un aula tomada del historial: la regla la descarta aunque sea cierta) | 1 | Correcto en todo lo demás, sumas incluidas |
| `openai/gpt-oss-20b` | 1.590 | 3.291 | 0 | 0 | Contó mal una vez ("dos cuotas vencidas" con cuatro: las cantidades no se verifican) y una vez gastó los 400 tokens razonando y respondió "¡" |
| `qwen/qwen3.8-27b` | 2.494 | 4.479 | **0 de 13** | **7 de 13** | Contesta sin consultar en la mitad de las preguntas; obligado a usar la herramienta, acierta. Con pausas de 12 s Groq lo cortó por cupo (429) en casi la mitad: necesita ~30 s entre preguntas |
| `qwen/qwen3.8-27b` con `reasoning_effort: "none"` | 2.572 | 4.479 | 0 de 13 | 7 de 13 | Igual que sin el parámetro: en Groq no razona por defecto (salida de 12 a 160 tokens en todos los modos; con `"medium"` tampoco cambió) |

Primera pasada (antes de admitir sumas): el verificador descartaba "En total debés $100.000" aunque saliera de sumar cuotas; ahora
un monto vale si es la suma de montos devueltos por las herramientas.

Cada modelo de Groq tiene su propio cupo, así que con tres eslabones de Groq la cadena suma ~15–18 preguntas por minuto antes de
llegar a OpenRouter. Un saludo cuesta ~450; una pregunta con herramienta ~1.200–1.300; la del instituto (tres vueltas) ~1.800.

## Fase 2b: más herramientas (2026-12-13)

Herramientas nuevas (todas de lectura, sobre los services de la API): `info_instituto` y `calendario` (todos los roles),
`asistencias_del_alumno`, `evaluaciones_del_alumno` (solo publicadas), y solo en la web `notas_del_alumno` (solo publicadas, sin
notas de cierre) y `observaciones_del_alumno` (responsable); `mis_cursos`, `alumnos_del_curso` (solo web) y `asistencia_pendiente`
(profesor); `alumnos_del_curso` (con claves) y `resumen_cobros_mes` (solo totales) para administración y secretaría. Por WhatsApp
no viajan textos libres (observaciones, motivos de ausencia) ni nombres de alumnos de un curso.

- **Datos del instituto:** `Configuracion.institutoDireccion|Telefono|Horario|Email`, editables en Configuración → "Datos del
  instituto". Un campo vacío = "no tengo ese dato". El teléfono y el email se declaran `publicos` y la barrera de privacidad no los tapa.
- **Cantidades ya calculadas:** las herramientas devuelven `cantidadVencidas`, `totalVencido`, `cantidadClasesPorSemana`, etc. El
  verificador solo acepta una cantidad que sea un campo `cantidad…` (o la suma de un mismo campo entre alumnos); ya no alcanza con
  haber usado una herramienta. "9 a 20" cuenta como horario.
- **Piso de tokens:** 1.000 de respuesta para los `gpt-oss` de Groq (razonan antes de contestar).
- **Z.ai:** con la clave cargada, `--listar` devuelve `glm-4.5`, `glm-4.5-air`, `glm-4.6`, `glm-4.7`, `glm-5`… (no `glm-4.7-flash`).
  `glm-4.7-flash` responde 429 siempre; `glm-4.5-flash` acertó 8/8 pero tarda 15–37 s por caso (~1.150 tokens).
- **Idea futura:** campo "visible para familias" que active el profesor para mostrar evaluaciones antes de publicarlas.

### Tokens con 10 herramientas (Groq, 24 preguntas: padre, profesor y secretaría; 2026-12-13)

| Modelo | Tokens por pregunta | La más cara | Descartadas | Herramienta exigida |
|---|---|---|---|---|
| `openai/gpt-oss-120b` | 1.770 | 3.342 | 1 (horario "9 a 20", ya corregido) | 3 |
| `openai/gpt-oss-20b` | 1.879 | 5.214 | 1 (suma de cuotas de dos alumnos, ya corregido) | 4 |
| `qwen/qwen3.8-27b` | 3.452 | 4.956 | 1 (ídem) | 15 |

Un saludo cuesta ~790 (las definiciones de herramientas pesan). Con 8.000 tokens/min por modelo: ~4 preguntas por minuto
(gpt-oss) y ~2 (qwen).
