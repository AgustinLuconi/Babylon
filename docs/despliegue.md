# Despliegue en producción (DonWeb, Docker Compose)

Todo corre en un solo servidor (1 vCPU, ~1 GB de RAM, 14 GB de disco) con tres contenedores. Las imágenes **se construyen
en GitHub Actions** (el servidor no compila nada) y el servidor solo las descarga. **Nunca se actualiza solo**: una
persona corre `deploy.sh` a propósito.

```
Internet ─► web (Caddy: HTTPS + archivos del client + proxy /api) ─► api (Node 24, puerto 4000 interno) ─► postgres 18
```

| Pieza | Dónde vive |
|---|---|
| Imágenes | `ghcr.io/agustinluconi/babylon-api` y `babylon-web` (paquetes **públicos**: sin token) |
| Construcción | `.github/workflows/imagenes.yml` (push a `main`/`despliegue-docker` o etiqueta `v*`) |
| `server/Dockerfile`, `client/Dockerfile`, `client/Caddyfile` | receta de cada imagen |
| `deploy/` | lo que se copia al servidor: `docker-compose.yml`, `deploy.sh`, `respaldar.sh`, `.env.example`, `api.env.example` |

## Reglas que no se rompen

- **Solo `web` publica puertos** (80/443). Docker se saltea `ufw` con los puertos publicados: si se publicara la base o la
  API quedarían expuestas aunque `ufw` diga lo contrario.
- **Los secretos viven solo en el servidor** (`deploy/.env` y `deploy/api.env`, `chmod 600`, no versionados). Las imágenes
  son públicas y no llevan ninguno.
- **Limpiar con `docker image prune -f`, nunca con `docker system prune --volumes`** (borraría la base de datos).
- Los datos viven en volúmenes con nombre (`babylon-prod_postgres_data`, `babylon-prod_caddy_data`): no borrarlos. Los
  certificados HTTPS están en `caddy_data` (Let's Encrypt limita cuántos se pueden pedir por semana).

## Primera vez en el servidor

1. Docker instalado (repositorio oficial) y `/etc/docker/daemon.json` con rotación de logs (`max-size 10m`, `max-file 3`).
2. Copiar `deploy/` a `~/babylon/deploy` y crear los dos archivos de entorno a partir de los `.example`:
   `POSTGRES_PASSWORD` con `openssl rand -hex 24`, `JWT_SECRET` con `openssl rand -base64 48`, `chmod 600`.
3. Paquetes de GHCR en **público** (se crean privados la primera vez: GitHub → Packages → Package settings → Change visibility).
4. `./deploy.sh sha-xxxxxxx` (la etiqueta que muestra la corrida de GitHub Actions).
5. `./crear-admin.sh` (primer administrador, ver abajo).

## Actualizar

```bash
cd ~/babylon/deploy
./deploy.sh sha-1a2b3c4
```

Respalda la base, baja las imágenes, aplica las migraciones, reinicia, espera a que todo esté sano y limpia imágenes
viejas. **Volver atrás:** `./deploy.sh <etiqueta anterior>` (la guarda en `.tag-anterior`). Volver el código atrás **no
deshace una migración**: si la versión nueva migró la base, la anterior puede no funcionar; se restaura el respaldo.

**El `docker-compose.yml` del servidor es una copia a mano** (no hay repositorio ahí): una imagen nueva puede esperar variables
que la copia vieja no pasa (así se cayó el sitio el 2026-11-29: Caddy sin `DOMINIO_RAIZ`). Por eso `deploy.sh`, antes de tocar
nada, baja el `deploy/docker-compose.yml` del repositorio público en el commit de la etiqueta y lo compara con el del servidor:
si difieren, muestra las diferencias y se detiene (se corrige copiando el del repositorio; para saltearlo a propósito,
`OMITIR_COMPARACION=1 ./deploy.sh sha-xxxxxxx`). Si no puede bajarlo (sin red) avisa y sigue. Si cambia `deploy.sh` mismo,
también hay que copiarlo al servidor: `curl -fsS https://raw.githubusercontent.com/AgustinLuconi/Babylon/<commit>/deploy/deploy.sh -o deploy.sh && chmod +x deploy.sh`.

## Respaldos

- `./respaldar.sh` deja un `pg_dump -Fc` en `~/respaldos` del usuario dueño de `~/babylon` (14 días; siempre esa carpeta, aunque se corra con `sudo`). Es un respaldo **en el mismo servidor**: no alcanza si
  el servidor se pierde. Falta la copia afuera (pendiente).
- Restaurar: `docker compose exec -T postgres pg_restore -U babylon -d babylon --clean --if-exists --no-owner < archivo.dump`
- `respaldar.sh` también deja un `babylon-archivos-<fecha>.tar.gz` con el volumen `archivos_data` (los documentos que suben las familias y el
  personal). **Sin ese archivo, perder el servidor es perder los documentos aunque se restaure la base.** Restaurar:
  `docker compose run --rm --no-deps -T --entrypoint tar api -xzf - -C /app/archivos < babylon-archivos-<fecha>.tar.gz`.
  La copia afuera del servidor debe incluir también los `.tar.gz`. Si falla el respaldo de archivos, el script sale con error.
- Subida de archivos: Caddy no limita el tamaño del cuerpo por defecto, así que los 5 MB de un documento pasan sin tocar nada.

## Para comprobar en el primer despliegue

- **Carpeta de archivos:** que la API pueda escribir en el volumen nuevo:
  `docker compose run --rm --no-deps --entrypoint sh api -c 'touch /app/archivos/.p && rm /app/archivos/.p && echo ok'` → `ok`.
- **IP real del cliente:** que `Sesion.ip` (o el log de Caddy) muestre la IP de afuera y no `172.x`. Los límites de login
  cuentan por IP: si todos llegaran con la IP de la red de Docker, 20 intentos fallidos en total bloquearían a todo el
  instituto. (El DNS solo tiene registro A: solo entra IPv4.)
- **WhatsApp (YCloud, ver `docs/whatsapp-ycloud.md`):** sin `YCLOUD_API_KEY`/`YCLOUD_NUMERO_REMITENTE` en `api.env` el sistema solo
  registra lo que enviaría. El webhook es `https://<dominio>/api/whatsapp/webhook` (Caddy ya lo pasa con el resto de `/api`).
  `WHATSAPP_ENTORNO=produccion` es lo único que manda a cualquier número: no ponerlo hasta estar listo.
- **Telegram (ver `docs/superpowers/specs/2026-12-15-telegram-y-acciones-design.md`):** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USUARIO` y
  `TELEGRAM_MODO=polling` en `api.env`. **Botón «Ver en la app» de los avisos:** Telegram solo acepta direcciones `https` en un botón
  con enlace (no `http` ni `localhost`), así que el botón sale únicamente si se carga `TELEGRAM_URL_APP=https://<dominio>` (sin barra
  final ni ruta). En desarrollo, sin esa variable, el aviso sale igual pero sin botón; en el servidor con https, al cargarla aparece
  y lleva a la pantalla que corresponde (`/mis-hijos/cuotas`, `/asistencia`, `/calificaciones`). Un valor `http` hace que la API no
  arranque (el error nombra la variable). `TELEGRAM_IGNORAR_FRANJA` es solo de desarrollo: con `NODE_ENV=production` la API no arranca.
- **Asistente de IA (ver `docs/agente-ia.md`):** sin contenedor propio: la API llama directo a Groq, OpenRouter y Gemini
  (`LLM_MODE=fallback` y las claves en `api.env`); sin `LLM_MODE` el asistente dice que no está disponible. FreeLLMAPI se
  probó y se descartó (ver ese documento); los topes de memoria siguen siendo los de antes (postgres 384m, api 352m, web 128m).
- **Primer administrador:** el servidor no crea usuarios al arrancar (ni usa `prisma/seed.ts`, que tiene cuentas de prueba
  con contraseñas conocidas). `./crear-admin.sh` pide email, nombre y contraseña por teclado (la contraseña no se muestra
  ni queda en el historial) y **solo funciona con la tabla de cuentas vacía**. Las demás cuentas se crean desde la
  pantalla Usuarios.

## Decisión: producción empieza de cero

La base de producción **no** se restaura desde la de desarrollo: esa tiene 12 cuentas `@babylon.test` con contraseñas
conocidas y datos de prueba del 2026. Se parte vacía y el ciclo 2025 (los únicos datos reales) se vuelve a cargar con el
importador (`server/scripts/importar-ciclo-2025/`, la fuente queda solo en la compu de desarrollo, fuera del repo) cuando
se decida, con autorización explícita: son datos de menores.
