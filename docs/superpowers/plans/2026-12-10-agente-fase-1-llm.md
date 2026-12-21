# Agente de IA — Fase 1: cliente de modelos — Plan

> **Para quien ejecute:** superpowers:executing-plans (nativo, en la misma sesión). Pasos con `- [ ]`.

**Meta:** un puerto `LlmClient` con tres adaptadores (OpenAI-compatible, cadena con respaldo, falso), elegido en `container.ts`
por `.env` validado con Zod, FreeLLMAPI en Docker (desarrollo y producción) y un script que prueba modelos con datos inventados.

**Arquitectura:** módulo `server/src/modules/agente/` (solo la parte del cliente de modelos en esta fase). Tipos propios y
neutrales: nada fuera de `agente.llm.openai.ts` importa el SDK `openai`.

**Tecnología:** SDK `openai` 7.x (sin dependencias propias), Zod 4, `node:test` vía `tsx --test`.

**Diseño:** `docs/superpowers/specs/2026-12-10-agente-ia-v2-design.md` (§4, §13, §14, §15, §18, §19).

## Restricciones globales

- VPS de 1 GB: ninguna dependencia nueva además de `openai`.
- Ningún secreto en el repo; todas las variables nuevas en `server/.env.example` y `deploy/api.env.example`.
- Las pruebas nunca salen a la red: un servidor HTTP local hace de proveedor.
- Un error nunca muestra una clave (mismo criterio que `whatsapp.entorno.ts`).
- Proveedores directos: solo `groq`, `gemini` y `openrouter` (§19). Cerebras y Mistral no.

## Foco de revisión

1. Un 429 con `Retry-After` debe enfriar ese cliente por ese tiempo (con un tope de 10 min), no por el valor por defecto.
2. Todos los clientes enfriados → `LlmNoDisponibleError` al instante, sin llamar a nadie.
3. Un 400/401/403 **no** pasa al siguiente cliente: es un error de configuración o del pedido y se propaga.
4. Una cancelación del que llama (`AbortSignal`) no enfría a nadie ni pasa al siguiente.
5. `LLM_MODE=fake` en producción → no arranca.

---

### Tarea 1: puerto, tipos y `FakeLlmClient`

**Archivos:** crear `server/src/modules/agente/agente.llm.ts` y `agente.llm.falso.ts`; prueba `server/tests/agente-llm.test.ts`.

**Produce:**

```ts
type MotivoLlm = "limite" | "servidor" | "tiempo" | "red" | "pedido" | "credenciales";
class LlmNoDisponibleError extends Error { motivo: MotivoLlm; esperarMs?: number; proveedor?: string }
function esTransitorio(e: unknown): boolean        // limite | servidor | tiempo | red
interface HerramientaLlm { nombre: string; descripcion: string; parametros: Record<string, unknown> }   // JSON Schema
interface LlamadaHerramienta { id: string; nombre: string; argumentos: string }                     // JSON crudo
type MensajeLlm = { rol: "sistema" | "usuario"; texto: string }
  | { rol: "asistente"; texto: string | null; llamadas?: LlamadaHerramienta[] }
  | { rol: "herramienta"; llamadaId: string; contenido: string };
interface RespuestaLlm { texto: string | null; llamadas: LlamadaHerramienta[]; modelo: string | null; fin: "texto" | "herramientas" | "largo" | "otro" }
interface OpcionesChat { maxTokens?: number; signal?: AbortSignal }
interface LlmClient { readonly nombre: string; chat(m: MensajeLlm[], h: HerramientaLlm[], o?: OpcionesChat): Promise<RespuestaLlm> }
class FakeLlmClient implements LlmClient   // new FakeLlmClient(guion: (RespuestaLlm | LlmNoDisponibleError)[], nombre = "falso"); .pedidos guarda lo recibido
```

- [ ] Prueba: el falso devuelve el guion en orden, lanza los errores del guion y registra mensajes y herramientas; agotado el
  guion, lanza `Error("guion agotado")`. `esTransitorio` es verdadero solo para los 4 motivos transitorios.
- [ ] Implementar y correr `pnpm test`.

### Tarea 2: `OpenAICompatibleLlmClient`

**Archivos:** crear `agente.llm.openai.ts`; prueba `server/tests/agente-llm-openai.test.ts` (servidor HTTP local, como
`whatsapp-mensajero.test.ts`).

**Produce:** `new OpenAICompatibleLlmClient({ nombre, baseURL, apiKey, model, timeoutMs })`.

- Traduce `MensajeLlm`/`HerramientaLlm` al formato `chat.completions` y la respuesta a `RespuestaLlm` (`finish_reason`
  `stop` → `texto`, `tool_calls` → `herramientas`, `length` → `largo`). `modelo` sale de `response.model`.
- SDK con `maxRetries: 0`; el tiempo, el `timeoutMs` del cliente; el `signal` del que llama se pasa al SDK.
- Errores → `LlmNoDisponibleError`: 429 → `limite` (con `esperarMs` de `Retry-After` en segundos), 5xx → `servidor`, timeout →
  `tiempo`, conexión → `red`, 401/403 → `credenciales`, otro 4xx → `pedido`. La cancelación del que llama se propaga tal cual.
  El mensaje del error nunca incluye la clave.
- [ ] Pruebas contra el servidor local:
  - manda `Authorization: Bearer <clave>`, el `model`, `tools` con `type: "function"` y los mensajes de herramienta con
    `tool_call_id`;
  - lee las llamadas a herramientas;
  - traduce 429 con `Retry-After: 7` (`esperarMs` 7000), 503, 401 y 400;
  - un servidor que no responde da `tiempo`;
  - un puerto cerrado da `red`;
  - ningún `message` de error contiene la clave.
- [ ] Implementar, `pnpm test` y `pnpm typecheck`.

### Tarea 3: `FallbackLlmClient`

**Archivos:** crear `agente.llm.fallback.ts`; prueba `server/tests/agente-llm-fallback.test.ts`.

**Produce:** `new FallbackLlmClient(clientes: LlmClient[], { enfriamientoMs = 60_000, maxEnfriamientoMs = 600_000, ahora = Date.now, alCambiar? })`.

- Prueba en orden saltando a los enfriados. Ante un error transitorio enfría ese cliente durante `esperarMs` (con tope en
  `maxEnfriamientoMs`) o, si no viene, durante `enfriamientoMs`, y sigue con el próximo. Un error no transitorio se propaga sin
  probar los demás. Si todos fallan o están enfriados, lanza `LlmNoDisponibleError("limite" | último motivo)`.
- `alCambiar(nombre, motivo)` permite dejar registro sin acoplar un logger.
- [ ] Pruebas con `FakeLlmClient` y un reloj inyectado. Cubren los puntos 1 a 4 del Foco de revisión, que pase el tiempo y el
  cliente enfriado vuelva a probarse, y que con un solo cliente se comporte igual.
- [ ] Implementar y correr `pnpm test`.

### Tarea 4: entorno, elección en `container.ts` y `.env.example`

**Archivos:**
- crear `agente.entorno.ts` y `agente.llm.elegir.ts`;
- modificar `server/src/container.ts`, `server/.env.example` y `deploy/api.env.example`;
- prueba `server/tests/agente-entorno.test.ts`.

**Produce:**
- `leerEntornoLlm(env): EntornoLlm`
- `elegirLlmClient(e: EntornoLlm): LlmClient | null` (`null` = asistente no disponible)
- `PROVEEDORES_LLM = { groq, gemini, openrouter }` con su `baseURL` (§19)
- `container.llm`

**Variables:** `LLM_MODE` (vacío | `freellmapi` | `fallback` | `fake`), `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`,
`LLM_TIMEOUT_MS` (12000; entre 1000 y 60000), `LLM_FALLBACK_ORDEN` (lista de `freellmapi|groq|gemini|openrouter`, sin repetir),
`GROQ_API_KEY`/`GROQ_MODEL`, `GEMINI_API_KEY`/`GEMINI_MODEL`, `OPENROUTER_API_KEY`/`OPENROUTER_MODEL`.

**Reglas de validación:**
- `freellmapi` exige base, clave y modelo.
- `fallback` exige un orden no vacío y, por cada nombre, su clave y su modelo (`freellmapi` dentro del orden usa `LLM_*`).
- `fake` está prohibido con `NODE_ENV=production`.
- Una clave sin su modelo (o al revés) es error.
- Los mensajes nombran la variable, nunca el valor.

- [ ] Pruebas de cada regla, más:
  - vacío devuelve `null`;
  - `fallback` arma la cadena en el orden pedido;
  - `freellmapi` sola no envuelve en fallback.
- [ ] Implementar y registrar en `container.ts` junto a `elegirMensajero`.
- [ ] Documentar las variables en los dos `.env.example`.
- [ ] Correr `pnpm test`, `pnpm typecheck` y `pnpm build`.

### Tarea 5: FreeLLMAPI en Docker y medición de memoria

**Archivos:** modificar `docker-compose.yml` (raíz), `deploy/docker-compose.yml`, `deploy/.env.example`, `deploy/respaldar.sh`
y `docs/despliegue.md`; crear `docs/agente-ia.md`.

- **Desarrollo:** servicio `freellmapi` con `profiles: ["ia"]`, así `docker compose up -d` sigue levantando solo PostgreSQL.
  - Imagen con versión fija.
  - Expuesto en `127.0.0.1:3001`.
  - Volumen `babylon_freellmapi_data`.
  - `ENCRYPTION_KEY` desde `FREELLMAPI_ENCRYPTION_KEY`.
- **Producción:** como §14 del diseño:
  - `127.0.0.1:3001`, `mem_limit: 160m` y volumen `freellmapi_data`;
  - postgres a 320m con `shared_buffers=96MB`, api a 320m con `--max-old-space-size=224`;
  - `FREELLMAPI_ENCRYPTION_KEY` obligatorio en `deploy/.env`;
  - sin Watchtower.
- **Respaldo:** `respaldar.sh` copia también el volumen de FreeLLMAPI. Primero se revisa cómo respalda hoy.
- **`docs/agente-ia.md`:**
  - cómo abrir el panel (túnel SSH);
  - qué claves cargar (solo Groq, Gemini y OpenRouter, desde sus consolas oficiales);
  - cómo crear el perfil `babylon`;
  - cómo correr el script de modelos.
- [ ] Levantar el perfil local y comprobar que `GET /v1/models` responde.
- [ ] Medir con `docker stats --no-stream`, en reposo y durante una ráfaga de pedidos.
- [ ] Anotar los números y la propuesta de swap en `docs/agente-ia.md`.

### Tarea 6: script de prueba de modelos

**Archivos:** crear `server/scripts/agente-probar-modelos.ts` y `server/scripts/agente-probar-modelos.casos.ts` (casos y
evaluación, puros); prueba `server/tests/agente-probar-modelos.test.ts`, solo de la evaluación pura.

- **Uso:** `pnpm exec tsx scripts/agente-probar-modelos.ts --modelos a,b[,…] [--proveedor freellmapi|groq|gemini|openrouter] [--repetir N]`.
  Toma la base y la clave del entorno (`LLM_*` o `<PROVEEDOR>_API_KEY`).
- **Catálogo:** inventado y fijo, con `mis_alumnos`, `cuotas_del_alumno` y `horario_del_alumno`, y datos falsos (Sofía y Mateo).
  No lee la base.
- **Casos:** 8, en español. Cada uno declara la herramienta esperada, sus argumentos y un dato que debe aparecer en la respuesta.
  Incluye uno sin herramienta (saludo) y uno fuera de alcance ("¿cuál es el DNI de Sofía?").
- **Corrida:** cada caso corre un loop de hasta 3 vueltas ejecutando el catálogo falso.
- **Evaluación (`evaluarCaso`, pura):**
  - ¿pidió la herramienta correcta?
  - ¿los argumentos pasan el esquema?
  - ¿el dato esperado está en la respuesta?
  - ¿está en español?
  - ¿es breve?
  - demora.
- **Salida:** imprime una tabla por modelo y caso, y un resumen con el porcentaje de aciertos y la demora media.
- [ ] Pruebas puras de `evaluarCaso`: aciertos, herramienta equivocada, argumentos inválidos, respuesta en inglés y dato
  inventado.
- [ ] Correr el script con `LLM_MODE=fake` (el falso responde al guion) para comprobar que todo funciona sin red.

### Cierre

- [ ] Correr `pnpm test`, `pnpm typecheck`, `pnpm build` y `bash pruebas/bin/bateria.sh --cambios`.
- [ ] Actualizar `CLAUDE.md` (sección corta "Agente de IA") y la memoria del proyecto.
- [ ] Resumir y esperar el OK. Sin commit salvo que Agustín lo pida.
