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
LLM_FALLBACK_ORDEN="groq,openrouter,gemini"
GROQ_API_KEY="…"         GROQ_MODEL="openai/gpt-oss-120b,qwen/qwen3.8-27b"
OPENROUTER_API_KEY="…"   OPENROUTER_MODEL="meta/muse-ember-1.1:free"
GEMINI_API_KEY="…"       GEMINI_MODEL="gemini-3.8-flash"
```

## Proveedores admitidos

Solo proveedores con nivel gratuito real y clave de su consola oficial (nada de cookies ni cuentas web). Se verificó el
2026-12-10/11 contra la documentación de cada uno y con las claves del instituto:

| Proveedor | Consola | Cupo gratuito (medido) | Qué hacen con los datos |
|---|---|---|---|
| Groq | console.groq.com/keys | 1.000 pedidos por día **por modelo** y 8.000 tokens por minuto (encabezados `x-ratelimit-*`) | Por defecto no guarda lo enviado (registros hasta 30 días solo por abuso). No dice que entrene |
| OpenRouter (modelos `:free`) | openrouter.ai | 50 pedidos por día entre todos los `:free` (1.000 si se cargan 10 créditos) | No guarda los mensajes por defecto; usarlos para entrenar es optativo y viene apagado |
| Z.ai (GLM), **en evaluación** | z.ai/manage-apikey/apikey-list ("Standard API Key") | GLM-4.7-Flash figura "Free" en su tabla de precios; los límites solo se ven con sesión iniciada (z.ai/manage-apikey/rate-limits) | Procesa en **Singapur**; por la API (servicio "Business") no entrena con lo enviado salvo para prevenir abusos o seguridad; lo guarda solo lo necesario, sin plazo fijo |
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
