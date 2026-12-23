# Pruebas de verificación

Además de `pnpm test` (funciones puras), el proyecto tiene tres capas de verificación que **usan la base de datos de
desarrollo y la API real**. Sirven para comprobar una funcionalidad antes de fusionarla o después de tocarla.

| Capa | Dónde está | Qué prueba | Necesita |
|---|---|---|---|
| Funciones puras | `server/tests/*.test.ts` (`pnpm test` en `server/`) | Validadores, reconciliaciones, reglas del client | Nada |
| Scripts del servidor | `server/scripts/_*.ts` | Servicios, repositorios, permisos y HTTP contra la base real | Postgres (y la API para los que dicen "HTTP") |
| Recorridos de navegador | `pruebas/recorridos/e2e-*.js` | Lo que ve y hace cada rol en la pantalla, con varias cuentas a la vez | Postgres, API, Vite y Google Chrome |

## Cómo funcionan

**Un mundo de prueba.** Todo lo que crean estas pruebas lleva el prefijo `prueba-tmp-av` (ids) o el nombre `Pruebaav`.
`server/scripts/_mundo-avisos.ts` lo arma (`crear`), lo borra (`borrar`) y recalcula los avisos (`sincronizar`): un
administrador, una secretaria, un profesor con su curso, dos familias con tres alumnos y una cuenta con dos roles. Todas
las cuentas usan la contraseña `prueba1234` y el email `prueba-tmp-av-<quien>@prueba.babylon.test`. **Nunca tocan los
datos reales**: `borrar` solo elimina lo del prefijo, y las pruebas que editan lo hacen sobre esos registros.

**Cada comprobación imprime una línea** con el formato `etiqueta: real (esperado X)`. `pruebas/bin/chequear.py` lee esas
líneas, cuenta las que coinciden y muestra las que fallan (`N bien, M mal`). Una prueba sin ninguna línea "mal" pasó.

**Los recorridos de navegador** abren Chrome con Playwright, entran con varias cuentas del mundo de prueba (por ejemplo la
familia, la secretaria y el administrador a la vez) y verifican que un cambio hecho por una se vea en vivo en la otra. Algunos
hacen cosas por la API o por SQL para preparar o forzar una situación (por ejemplo, un mensaje de hace 16 minutos).

## Cómo correrlas

Requisitos: Postgres levantado (`docker compose up -d`), `server/.env` y `client` instalados, y Playwright disponible.
Playwright no es dependencia del proyecto: `pruebas/bin/e2e.sh` busca una carpeta `node_modules` que lo tenga en
`PLAYWRIGHT_NODE_PATH` (si no está definida, usa una caché de `npx`). Para tenerlo: `npx playwright@latest --version` una vez,
y apuntar `PLAYWRIGHT_NODE_PATH` a la carpeta `node_modules` que quede en `~/.npm/_npx/<hash>/`.

```bash
# Un script del servidor (los "HTTP" necesitan la API levantada: bash pruebas/bin/api.sh start)
cd server && pnpm exec tsx scripts/_chat-editar.ts | python3 ../pruebas/bin/chequear.py

# Un recorrido de navegador (levantar antes la API y Vite)
bash pruebas/bin/api.sh start; bash pruebas/bin/client.sh start
# (`crear` suma 2 cuotas vencidas de Tomasav y una pendiente de Lunaav para probar a mano; los recorridos usan `crear --sin-cuotas`)
cd server && pnpm exec tsx scripts/_mundo-avisos.ts borrar && pnpm exec tsx scripts/_mundo-avisos.ts crear --sin-cuotas
bash ../pruebas/bin/e2e.sh ../pruebas/recorridos/e2e-chat-editar.js | python3 ../pruebas/bin/chequear.py

# Todos los recorridos de navegador (~10 minutos)
bash pruebas/bin/navegador.sh > /tmp/navegador.log 2>&1

# Todo: compilación, pruebas puras, scripts del servidor y recorridos (~15 minutos)
bash pruebas/bin/bateria.sh > /tmp/bateria.log 2>&1
```

La batería termina con una línea `BASE:` que confirma que los datos reales siguen intactos (padres reales / alumnos
reales / restos de prueba / valor de cuota). Debe decir `3/148/0/null`.

### Correr solo lo que corresponde a un cambio

Para un cambio chico no hace falta toda la batería. `bateria.sh` elige las pruebas según lo que cambió:

```bash
bash pruebas/bin/bateria.sh --ver                      # solo muestra qué correría, no corre nada
bash pruebas/bin/bateria.sh --cambios                  # corre lo que corresponde a lo modificado y sin commitear
bash pruebas/bin/bateria.sh --cambios --desde main     # lo que difiere de main (commits y árbol de trabajo)
bash pruebas/bin/bateria.sh --archivos a.ts b.tsx      # como si hubieran cambiado esos archivos
bash pruebas/bin/bateria.sh _niveles-http e2e-niveles  # pruebas puntuales por nombre
```

- **Cómo decide:** cada prueba declara en su primera línea qué áreas cubre (`// cubre: alumnos, cursos`) y cada archivo
  que cambia activa áreas según su carpeta (módulo del servidor o feature del client). Se corre toda prueba que cubra
  alguna área activada. El vocabulario de áreas y las tablas carpeta → áreas están en `pruebas/bin/seleccion.mjs`.
- **Ante la duda corre todo:** un archivo compartido (`core/`, `container.ts`, `schema.prisma`, migraciones, `index.css`,
  `bateria.sh`, ayudantes como `_check`/`_mundo-avisos`/`_nivel`) o uno que no se reconoce activa TODO. Solo documentación
  e infraestructura (`docs/`, `*.md`, `deploy/`, Dockerfiles) no activa nada. La compilación y las pruebas puras corren siempre.
- **Probar la selección:** `node pruebas/bin/seleccionar-pruebas.mjs [--desde REF | --archivos …]` explica qué activa cada cambio.
- **Una prueba nueva** lleva su `// cubre:` en las primeras 6 líneas; `node pruebas/bin/sugerir-etiquetas.mjs` propone
  áreas para las que aún no la tienen (es una sugerencia: la decide quien escribe la prueba). Un módulo o feature nuevo
  necesita su fila en `AREAS_DE_MODULO` / `AREAS_DE_FEATURE`.
- **Tiempo de un recorrido:** cada recorrido tiene 280 s; uno más largo declara el suyo en las primeras 5 líneas
  (`// tiempo-maximo: 900`, en segundos; hoy solo `e2e-tutoriales`, que recorre todos los tutoriales a dos anchos).
- **No se desactualiza en silencio:** `pnpm test` (`server/tests/seleccion-de-pruebas.test.ts`) falla si una prueba no tiene
  etiqueta o usa un área inexistente, si una carpeta de módulo o feature no tiene su tabla, o si un script no está en la batería.
- Si una prueba se cae (sale con error) la batería lo marca `ERROR (salió con código N)`; no se confunde con "0 mal".

## Qué hay que saber antes de correrlas

- **`chequear.py` solo cuenta las líneas `etiqueta: real (esperado X)`**: un script que se cae con una excepción antes de
  llegar a imprimirlas puede mostrar `0 mal` sin haber probado nada. Al verificar a mano, mirar también el código de salida
  (`$?`) o que la cantidad de `bien` sea la de siempre.
- Las baterías que crean cursos resuelven el nivel con `nivelIdPorNombre` (`server/scripts/_nivel.ts`): los niveles que crean
  las pruebas se llaman `Pruebaav …` y `limpiarMundo` los borra (sin mirar mayúsculas). Niveles: `_niveles-cursos`,
  `_niveles-http` (servidor) y `e2e-niveles.js` (navegador).

- **Corren sobre la base de desarrollo**, no sobre una copia. Antes de una tanda que edita, conviene un respaldo
  (`docker exec babylon-postgres pg_dump -U babylon -Fc babylon > ~/respaldos-babylon/<nombre>.dump`).
- Dejan `Configuracion.valorCuota` en `null` al terminar (el programador de cuotas crearía cuotas de verdad si hubiera un valor).
- `_sesiones` usa la cuenta de prueba `p6@prueba.babylon.test` (datos de prueba 2026): la batería la activa solo durante la
  corrida y la restaura.
- `e2e-3c-version` y algunos más reinician la API con otra `APP_VERSION` (`pruebas/bin/reiniciar-api.sh`).
- Al editar por pantalla, apuntar el selector con precisión (el buscador de la barra superior no es el de la pantalla) y
  afirmar el id del recurso en la URL del `PATCH`: una prueba que editó un registro equivocado ya pasó 14 de 14.
- **Las pruebas que toman asistencia "de hoy" necesitan que hoy esté dentro del calendario del ciclo activo** (por defecto, del 1 de marzo al 30 de noviembre): fuera de esas fechas el servidor responde 400 "Ese día no hay clases" y fallan (`e2e-ciclos`, `e2e-3c-padre`, `_3d-validacion-http`). Las que usan ciclos de años inventados les ponen un calendario ancho al crearlos.
- `_ciclo-calendario-asistencia` y `_cuota-calendario` tocan de forma temporal el ciclo activo real (fechas, pausas) y la configuración de la cuota, y lo restauran al terminar. Si se matan a mitad (SIGKILL), el ciclo real queda con datos de prueba: `update "Ciclo" set inicio = null, fin = null where activo; delete from "PausaDelCiclo" where id like 'prueba-tmp-av-%';` y, para la configuración, `valorCuota` en `null` y `diaVencimiento` en 10.
- La API de pruebas guarda los archivos subidos en `ARCHIVOS_DIR=/tmp/babylon-archivos-pruebas` (lo ponen `api.sh` y `bateria.sh`); `_documentos-archivos` comprueba que la API use esa carpeta. Al elegir un hijo en el panel de la familia hay que esperar a que `?hijo=` cambie en la dirección antes de usar sus controles (si no, el selector de archivo todavía es el del otro hijo).
- Cada recorrido empieza de cero: la batería borra y vuelve a crear el mundo antes de cada uno.

## Qué cubre cada recorrido

| Recorrido | Cubre |
|---|---|
| `e2e-documentos` | Subida real de documentos: la familia sube la copia de DNI y la ve en una pestaña (`blob:`), el tope de 5 MB se frena sin pedido al servidor, la familia no puede reemplazar lo ya cargado, y administración reemplaza el archivo, marca "recibido (sin archivo)" y ve el aviso de papel |
| `e2e-cuentas-admin` | Cuentas administradas: Sin cuenta → Crear cuenta (email autocompletado), ingreso de la familia, editar contraseña y roles, Crear usuario, aviso de email existente, y que no queda recuperación ni cambio propio |
| `e2e-sesiones-pestanas` | Una sesión por pestaña: dos cuentas a la vez en el mismo navegador, recargar la conserva, cerrar sesión en una no toca la otra, una pestaña nueva arranca sin sesión |
| `e2e-filtros-tanda-2` | Filtros en la dirección de Reportes, Cursos, Observaciones y el legajo: el enlace los trae puestos, recargar los conserva y lo inválido o ajeno cae en el valor por defecto |
| `e2e-responsable-ya-registrado` | Inscribir con un responsable que ya existe: el aviso en vivo por DNI, celular o email, vincular directo a esa ficha, y que no se crea una ficha duplicada |
| `e2e-descuento-hermanos` | Descuento por hermanos: el legajo dice si lo tiene y quién paga completo; una baja de otra persona lo actualiza sin recargar y llega el aviso a la campana |
| `e2e-ciclos` | Ciclos: el administrador bloquea y desbloquea un ciclo (etiqueta), un profesor recibe 409 al guardar en un ciclo bloqueado, el asistente Pasar de año de punta a punta (el curso viejo sigue mostrando a su alumno, y el legajo muestra el historial de cursos y deja ver las notas de un año anterior, igual que el panel de la familia, que además muestra el historial de cursos; las observaciones se reparten por año) y el aviso de fin de año lleva al asistente |
| `e2e-sin-clases` | Clase sin dictar: el profesor marca una clase como "sin clases" (con motivo, confirmando con Enter) y la quita; la familia la ve en el calendario y en el detalle del mes sin el motivo, secretaría en el legajo con el motivo; mientras está marcada no se puede tomar asistencia y no queda ninguna fila de asistencia |
| `e2e-enter-modales` | Enter en los modales: guarda desde un campo de texto si el botón principal está habilitado, no hace nada si está deshabilitado, es un salto de línea en un área de texto no cobra desde el buscador del cobro, confirma con Enter sobre una cuota o método elegidos las flechas mueven el foco entre los campos, y Enter guarda los campos sueltos de Configuración (día de vencimiento, fechas del ciclo, número de una regla, año de un ciclo nuevo) |
| `e2e-menu-mi-cuenta` | "Notificaciones" y "Mi cuenta" cierran el menú lateral de los cuatro roles (en administración, debajo de Configuración), abren sus pantallas y quedan marcados como activos, y el avatar de la esquina superior derecha abre un menú (datos de la cuenta, Mi cuenta, modo claro/oscuro, cerrar sesión) que se cierra con Escape |
| `e2e-calendario-ciclo` | Calendario del ciclo: el administrador carga fechas y pausas de un ciclo de prueba (errores de la pantalla, editar, borrar, que sobrevivan a recargar), cambia el día de vencimiento de la cuota, y el profesor ve el aviso "Ese día no hay clases" (con el guardado deshabilitado) en una pausa y fuera del ciclo |
| `e2e-automatizaciones` | Automatizaciones: tres ausencias seguidas generan el aviso para administración y para el profesor del curso, justificar exige el motivo y corta la racha, dos cuotas vencidas generan el aviso de deuda, el panel de Configuración cuenta, cambia el número y muestra el historial, y las reglas extra (tarjetas sin número para riesgo, aviso del profesor por evaluación sin notas e historial con la evaluación como sujeto) |
| `e2e-asistente` | Asistente de IA (todos los roles): abrir el panel, «Pensando…», seguir la conversación, «Nueva conversación» (y preguntar antes de que termine de crearse en el servidor), navegar solo a pantallas de la lista del rol (una ruta ajena o externa se ignora), errores amables y el celular. El modelo se simula interceptando `POST /api/agente/chat`: nunca llama a un proveedor. **La batería y `api.sh` fuerzan `LLM_MODE=fake`** (y vacían las claves de los proveedores) aunque `server/.env` tenga los reales; `api.sh start` se niega si otra API ocupa el puerto 4000 (le hablarían a ella) |
| `e2e-voz-web` | Dictado por voz del asistente web: el botón de micrófono graba (Chrome con micrófono simulado: el recorrido lanza su propio navegador con `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`), «Detener» manda el audio y el texto va a la caja **sin enviarse solo**, «Descartar» no manda nada, un audio dudoso o un error salen como línea amable, el micrófono se apaga, micrófono denegado y navegador sin `MediaRecorder` (el botón está y al tocarlo explica que no se puede grabar), y cerrar el panel mientras graba no manda nada y apaga el micrófono. `POST /api/agente/voz` se simula con `page.route`: nunca llama a Groq |
| `e2e-acciones` | Acciones del asistente para la familia (web): la propuesta aparece como tarjeta con el resumen, «Confirmar» / «Cancelar» (Confirmar último), el resultado queda sin botones, una propuesta que ya no sirve se explica y el celular. El modelo y `/api/acciones/*` se simulan interceptando las rutas: no manda nada de verdad ni llama a un proveedor |
| `e2e-tutoriales` | Tutoriales guiados (todos los roles, a 1366 y a 390 px): cada tutorial se recorre completo desde «Ayuda», los globos entran en pantalla y **ninguno escribe nada** (cero pedidos que no sean GET); la bienvenida («Saltar», «No volver a mostrar», terminarla, «Ver la bienvenida otra vez»); en el celular el paso del menú abre el cajón y lo deja como estaba (al seguir, al saltar y con Esc); en una ventana, el primer Esc cierra solo el tutorial y el segundo la ventana, y si se cierra la ventana el tutorial termina solo; el foco queda en el campo; Alt + flechas; y el asistente puede mostrar un tutorial (solo uno del rol de la cuenta; el modelo se simula). Usa las cuentas `prueba-tmp-av-*` (`_mundo-avisos.ts crear --sin-cuotas`) |
| `e2e-modal-scroll` | Bloqueo del scroll de la página con ventanas abiertas (1366 y 390 px): con «Editar curso» abierta la página de atrás no se mueve (ni con la rueda sobre el fondo) y no salta al abrir ni al cerrar; el contenido largo de la ventana sí se desplaza; con dos ventanas apiladas («¿Salir igual?») cerrar la de arriba mantiene el bloqueo y cerrar la última lo restaura; el cajón del menú y el asistente lo bloquean en el celular, pero el panel lateral del asistente en escritorio no. Usa `BASE_URL` y las cuentas `prueba-tmp-av-*`; crea 20 cursos `Pruebaav Scroll` para que la lista tenga desplazamiento con cualquier base y los borra al terminar |
| `e2e-whatsapp` | WhatsApp (administración): el interruptor del aviso solo en deuda e inasistencias, guardar la configuración del aviso y del recordatorio con Enter, valores fuera de rango que no se guardan, la lista de envíos (aviso y recordatorio, sin el teléfono completo), el horario de envío y la actualización en vivo con un cambio hecho desde otra sesión |
| `e2e-chat-editar` | Corregir y eliminar mensajes del chat, quién puede, plazo de 15 minutos |
| `e2e-chat-detalles`, `e2e-chat-revision` | Chat en vivo: "Visto", no leídos, reintentos, conversación nueva |
| `e2e-3bc-vivo` | Lo en vivo de 3b y 3c: avisos del chat y "quién hizo qué" |
| `e2e-3c-*` | Pantallas al día: resaltado, avisos de nómina, versión nueva, cambios sin guardar |
| `e2e-3d-*` | Formularios: inscripción, legajo, cursos y profesores, datos incompletos, panel del responsable |
| `e2e-asistencia-fecha`, `e2e-cierre`, `e2e-profe-flujos` | Flujos del profesor |

Si se agrega una funcionalidad, lo ideal es sumar su script `server/scripts/_<tema>.ts` y, si tiene pantalla, un recorrido en
`pruebas/recorridos/`, y agregarlos a `pruebas/bin/bateria.sh`. Los scripts `_*.ts` están excluidos de git en cada compu
(`.git/info/exclude`); para versionar uno nuevo hace falta `git add -f`.


## WhatsApp: scripts que necesitan una API aparte

**WhatsApp está en pausa** (`WHATSAPP_EN_PAUSA`, ver CLAUDE.md): sin la variable no se encola ni se manda nada. La batería y `api.sh`
corren con `WHATSAPP_EN_PAUSA=no` para seguir probando la lógica guardada; `_whatsapp-pausa` arma sus propios services con la pausa
puesta y prueba que no sale nada, y `e2e-whatsapp` simula `enPausa: true` en el estado para ver el cartel «En desarrollo». Para
correr a mano una de estas pruebas fuera de la batería, poné `WHATSAPP_EN_PAUSA=no` delante.

**Telegram** (Fase T1): `_telegram` corre solo contra la base (arma su propio servicio con `ClienteTelegramFalso` y simula lo que
llegaría del bot: `/start`, botones, bloqueo); `_telegram-http` y `e2e-telegram` necesitan la API de la batería, que arranca con
`TELEGRAM_BOT_USUARIO=PruebaBabylonBot` y **sin token ni modo**: el bot no habla con nadie. Las tres usan chats inventados
(`990000000…`) y la conexión del recorrido se simula escribiendo en la base. Si tu `server/.env` tiene el token real, no corras una
API de pruebas a mano sin vaciar `TELEGRAM_BOT_TOKEN` y `TELEGRAM_MODO` (la batería ya lo hace).

`_whatsapp-repo`, `_whatsapp-encolar`, `_whatsapp-enviar`, `_whatsapp-ycloud` y `_whatsapp-pausa` corren solos contra la base (usan un mensajero falso:
**nunca llaman a YCloud**). `_whatsapp-http` y `_whatsapp-webhook-http` necesitan una API en otro puerto con credenciales **falsas**
(sin `WHATSAPP_SOLO_A`: no hay a quién mandar) y el secreto del webhook:

```bash
cd server
PORT=4001 YCLOUD_API_KEY=CLAVE-SECRETA-FALSA YCLOUD_NUMERO_REMITENTE=+5493584000000 WHATSAPP_ENTORNO=prueba \
  YCLOUD_WEBHOOK_SECRET=whsec_prueba node --import tsx src/server.ts &
API_URL=http://localhost:4001 pnpm exec tsx scripts/_whatsapp-http.ts | python3 ../pruebas/bin/chequear.py
API_URL=http://localhost:4001 pnpm exec tsx scripts/_whatsapp-webhook-http.ts | python3 ../pruebas/bin/chequear.py
kill %1   # y dejar todo como estaba: UPDATE "Configuracion" SET "whatsappActivadoDesde" = NULL, "whatsappSinSaldoDesde" = NULL
```

Con credenciales cargadas, el arranque de la API **fija `Configuracion.whatsappActivadoDesde`** (el sistema se considera conectado):
`bateria.sh` lo deja otra vez en `null`; si lo corrés a mano, hacelo vos, y nunca lo dejes fijado antes de conectar de verdad.
Sin credenciales (la API normal de `api.sh`) el sistema está en modo registro y no fija nada.
