# Asistente de IA: proveedores de modelos y FreeLLMAPI

Diseño: `docs/superpowers/specs/2026-12-10-agente-ia-v2-design.md`. Este documento cubre la Fase 1: de dónde salen los modelos,
cómo se levanta FreeLLMAPI y cómo se prueban los modelos.

## Cómo elige el sistema el modelo

`server/src/modules/agente/` define el puerto `LlmClient`. `container.ts` arma el cliente con `elegirLlmClient(leerEntornoLlm())`:

| `LLM_MODE` | Qué usa |
|---|---|
| (vacío) | Nada: el asistente responde "no está disponible" |
| `freellmapi` | El proxy FreeLLMAPI (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`) |
| `fallback` | Proveedores directos en el orden de `LLM_FALLBACK_ORDEN` (`freellmapi`, `groq`, `gemini`, `openrouter`), cada uno con su `<PROVEEDOR>_API_KEY` y `<PROVEEDOR>_MODEL`. Ante 429, 5xx, tiempo agotado o error de red, ese proveedor descansa 60 s (o lo que pida su `Retry-After`, hasta 10 min) y se prueba el siguiente. Un 400/401/403 no cambia de proveedor: es un error de configuración |
| `fake` | Respuesta fija de prueba (no se permite con `NODE_ENV=production`) |

Las variables mal cargadas no dejan arrancar la API, y el error nombra la variable, nunca su valor.

## Proveedores admitidos

Solo proveedores con nivel gratuito real y clave de su consola oficial (nada de cookies ni cuentas web). Se verificó el
2026-12-10 contra la documentación de cada uno:

| Proveedor | Consola | Gratis | Qué hacen con los datos |
|---|---|---|---|
| Groq | console.groq.com/keys | Sí, con límites por minuto y por día | Por defecto no guarda lo enviado (registros hasta 30 días solo por abuso). No dice que entrene |
| OpenRouter (modelos `:free`) | openrouter.ai | 50 pedidos por día (1.000 si se cargan 10 créditos) | No guarda los mensajes por defecto; usarlos para entrenar es optativo y viene apagado |
| Gemini (Google AI Studio) | aistudio.google.com/apikey | Sí | **El nivel gratuito usa lo enviado para mejorar sus productos y lo pueden leer revisores humanos** ("Used to improve our products: Yes" en el nivel gratuito de todos sus modelos Flash) |

Cerebras (solo una prueba de 30 días con USD 5) y Mistral (su plan gratis no incluye la API) quedaron afuera.

**Orden de la cadena (decisión de Agustín, 2026-12-10): Groq → OpenRouter → Gemini.** Gemini va último a propósito: solo se usa
si los otros dos no responden, porque es el único que declara usar lo enviado.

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
   retención ni recolección de datos. Si el modelo deja de tener uno, rechaza el pedido en vez de mandarlo a otro lado. **Si
   OpenRouter se usa a través de FreeLLMAPI** (que no agrega ese campo), activar ZDR en la configuración de privacidad de la
   cuenta de OpenRouter.
4. **Sin historial viejo:** al modelo se le mandan solo los últimos mensajes de texto, sin resultados viejos de herramientas
   (Fase 2).

## FreeLLMAPI

Proxy de código abierto (MIT) con una API compatible con OpenAI. Reparte los pedidos entre las claves cargadas y pasa a otra
cuando un proveedor da 429 o error. El proyecto se presenta como "para uso personal" y para un solo usuario. Acá lo usa un solo
cliente (la API) por la red interna, y su panel no queda expuesto.

- Imagen fija `ghcr.io/tashfeenahmed/freellmapi:v0.16.70`, sin la actualización automática de su compose original (monta el
  socket de Docker).
- Guarda todo en SQLite dentro del volumen. Las claves de los proveedores quedan cifradas con `ENCRYPTION_KEY`: si esa clave
  cambia o se pierde, hay que volver a cargarlas.
- Por su cuenta consulta cada 12 h el catálogo de modelos en `api.freellmapi.co`; según su README, ese servidor no ve los
  mensajes ni las claves. También revisa la salud de los proveedores cada ~5 minutos.

### En desarrollo

```bash
# Una sola vez: la clave de cifrado en un .env de la raíz (no se versiona)
echo "FREELLMAPI_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env
docker compose --profile ia up -d          # el "docker compose up -d" de siempre sigue levantando solo PostgreSQL
docker compose logs freellmapi             # muestra el código para crear la cuenta del panel
```

Abrir `http://localhost:3001`. Crear la cuenta del panel con el código del registro. En **Keys**, cargar solo las claves de los
proveedores de la tabla de arriba. Después:

1. Crear un perfil llamado `babylon` con solo los modelos aprobados (los que salgan bien en el script de abajo).
2. Copiar la clave unificada a `server/.env`:

```
LLM_MODE="freellmapi"
LLM_BASE_URL="http://localhost:3001/v1"
LLM_API_KEY="<clave unificada del panel>"
LLM_MODEL="auto:babylon"
```

### En producción

El servicio `freellmapi` de `deploy/docker-compose.yml` escucha solo en `127.0.0.1:3001` del servidor. La API lo usa por la red
interna con `LLM_BASE_URL=http://freellmapi:3001/v1`. Para abrir el panel desde la compu propia:

```bash
ssh -L 3001:127.0.0.1:3001 <usuario>@<servidor>     # y después http://localhost:3001
```

`respaldar.sh` copia también su carpeta de datos (`freellmapi-*.tar`).

## Probar modelos

`server/scripts/agente-probar-modelos.ts` corre 8 consultas en español contra cada modelo, con herramientas y datos
**inventados** (nunca lee la base). Para cada consulta mide:

- si pidió la herramienta correcta;
- si los argumentos son válidos;
- si la respuesta trae el dato pedido;
- si está en español y es breve;
- si no inventó montos ni un DNI;
- la demora.

```bash
cd server
pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor freellmapi --modelos auto:babylon --detalle
pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor groq --modelos llama-3.3-70b-versatile,openai/gpt-oss-120b,openai/gpt-oss-20b
pnpm exec tsx scripts/agente-probar-modelos.ts --proveedor fake --modelos x        # sin red: comprueba el script
```

Opciones:

- `--repetir N`: corre cada caso N veces.
- `--pausa MS`: espera entre llamadas (2.500 ms por defecto, para no pasarse del límite gratuito).
- `--detalle`: muestra cada respuesta.

**Candidatos (verificados el 2026-12-10):**

- **Groq:** `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `llama-3.3-70b-versatile` (de producción en su lista de modelos) y
  `qwen/qwen3.8-27b`, que Groq marca "Preview" y no recomienda para producción. Si `llama-3.3-70b-versatile` no está en el plan
  gratuito, se saca.
- **OpenRouter:** de los 11 modelos `:free` con herramientas, solo dos tienen endpoint ZDR (lista oficial
  `GET /api/v1/endpoints/zdr`): `meta/muse-ember-1.1:free` y `scaledown/toolcall:free`. Son los únicos que se usan; el resto
  quedaría bloqueado de todos modos por `zdr: true`.
- **Gemini:** `gemini-3.8-flash`. Es el Flash más nuevo, "Stable", con llamadas a funciones y nivel gratuito, y no tiene fecha de
  baja. Alternativa: `gemini-3.6-flash`, también estable. `gemini-3-flash-preview` queda descartado por ser Preview. Google no
  publica los límites del nivel gratuito de estos modelos: se ven en aistudio.google.com/rate-limit.

## Memoria (VPS de 1 GB)

Medido el 2026-12-10 en desarrollo con `docker stats`, imagen `v0.16.70`:

| Momento | FreeLLMAPI |
|---|---|
| Recién arrancado (crea la base y el catálogo) | 50 MiB |
| Ráfaga de 1.200 pedidos (25 en paralelo) | 57 MiB como máximo |
| En reposo | 56 MiB, CPU ~0 % |

Falta medir con llamadas reales a modelos, que necesitan las claves cargadas. Se espera que suba poco, porque solo reenvía JSON.

**Topes en producción:**

| Servicio | Antes | Ahora | Uso esperado |
|---|---|---|---|
| postgres | 384m | 320m (`shared_buffers=96MB`) | 60–150 MiB |
| api | 352m | 320m (`--max-old-space-size=224`) | 120–250 MiB |
| web (Caddy) | 128m | 128m | 20–40 MiB |
| freellmapi | — | 160m | 55–80 MiB |
| **Suma de topes** | 864m | 928m | **~260–520 MiB** |

Los topes no son consumo: la suma del uso esperado deja unos 300 MiB para el sistema operativo y Docker.

**Propuesta: sí, sumar 1 GB de swap como red de seguridad**, con `vm.swappiness=10`, que solo se usa si la RAM se acaba.

- **Costo:** un archivo de 1 GB en disco.
- **Qué evita:** que, ante un pico (una actualización con dos versiones de la API a la vez, o un `pg_dump` grande), el kernel
  mate un contenedor (OOM).
- **Primero revisar `free -h` en el servidor:** algunos VPS ya traen swap.

Los pasos, solo si no hay swap y con OK de Agustín:

```bash
sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf && sudo sysctl --system
```

Si con el uso real FreeLLMAPI no entra, la salida es `LLM_MODE=fallback` con Groq y OpenRouter directos, sin el contenedor.
Para eso se cambia solo `api.env`.
