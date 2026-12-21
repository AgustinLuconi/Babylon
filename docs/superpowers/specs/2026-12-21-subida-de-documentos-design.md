# Subida real de documentos (formulario de inscripción y copia de DNI)

Fecha: 2026-12-21 · Estado: propuesta, falta OK

## Objetivo

Hoy "Cargado" en Documentación es solo un estado: no se sube ningún archivo y "Ver" avisa que no hay nada. Se quiere una versión **rápida y sencilla para mostrar**, que se pueda cambiar después (por ejemplo a un almacenamiento externo) sin tocar las reglas de negocio.

Alcance: `formulario_inscripcion` y `copia_dni`. La autorización de imagen sigue como está (es una firma digital o manual, no un archivo).

## Decisiones

1. **Dónde se guardan:** en disco, en una carpeta del servidor (`ARCHIVOS_DIR`, por defecto `./archivos` en desarrollo y `/app/archivos` en producción), montada en producción como **volumen de Docker** `archivos_data` en el contenedor `api`. Nunca dentro de `client/` ni servida por Caddy como archivo estático.
2. **Puerto `AlmacenDeArchivos`** (`core/archivos.ts`: `guardar(clave, bytes)`, `leer(clave)`, `borrar(clave)`) con un único adaptador `AlmacenEnDisco`. Cambiar a S3 u otro servicio = otro adaptador elegido en `container.ts`; el service no se entera.
3. **Sin dependencias nuevas** (sin multer): mismo patrón que el dictado por voz, `express.raw` solo en la ruta de subida, el archivo viaja crudo en el cuerpo con su `Content-Type`.
4. **Formatos y tamaño:** PDF, JPG, PNG y WebP; hasta **5 MB**. El tipo se comprueba por los **primeros bytes** (firma del archivo), no solo por el encabezado; si no coincide, 400.
5. **Nombre en disco:** `documentos/<alumnoId>/<tipo>-<uuid>.<ext>`. Nunca se usa el nombre que mandó el navegador (evita rutas raras como `../`). La base guarda esa **clave** en `Documento.urlArchivo` (el campo ya existe: no hace falta migración; se puede renombrar más adelante) y el tipo de contenido en una columna nueva `tipoArchivo` (migración chica).
6. **Reemplazar:** subir de nuevo reemplaza el archivo anterior (se borra del disco **después de confirmar** la transacción, con `alConfirmarse`). Se respeta la regla que ya muestra la pantalla: **la familia solo sube si el documento está pendiente**; reemplazar uno ya cargado es de administración y secretaría (409 para la familia).
7. **Ver el archivo:** `GET /api/documentos/alumnos/:alumnoId/:tipo/archivo` devuelve los bytes con su `Content-Type`, `Content-Disposition: inline` y `Cache-Control: private, no-store`. Como la sesión va en el encabezado `Authorization` (no hay cookie), el cliente lo baja con `fetch`, arma una URL `blob:` y la abre en una pestaña nueva. **Nunca un enlace público ni el token en la dirección.**
8. **Permisos:** los mismos de hoy. Administración y secretaría, cualquier alumno; la familia, solo sus hijos (`AuthorizationError` 403); el profesor no tiene acceso (son datos de menores).
9. **"Marcar como recibido" sin archivo** se mantiene para administración y secretaría (cuando el papel llega y no se escanea): el documento queda `cargado` sin archivo y "Ver" sigue diciendo que no hay archivo. Para la familia el botón pasa a ser "Subir archivo" (ya no se puede marcar como cargado sin subir nada).
10. **Ciclo bloqueado:** no aplica (documentos está entre lo que no se bloquea). `_ciclo-bloqueado.ts` necesita clasificar la ruta nueva.

## API

| Método y ruta | Rol | Qué hace |
|---|---|---|
| `PUT /api/documentos/alumnos/:alumnoId/:tipo/archivo` | admin, secretario, padre | Cuerpo crudo (≤5 MB, `Content-Type` de la lista). Guarda el archivo y deja el documento `cargado` con `fechaCarga`. 400 tipo/tamaño/firma; 403 alumno ajeno; 409 la familia reemplazando uno ya cargado |
| `GET /api/documentos/alumnos/:alumnoId/:tipo/archivo` | admin, secretario, padre | Devuelve el archivo; 404 si no hay archivo |
| `PATCH /api/documentos/alumnos/:alumnoId/cargar` | admin, secretario | Sigue: marcar recibido sin archivo (se le quita el rol `padre`) |

`listarPorAlumno` agrega `tieneArchivo: boolean` y no devuelve la clave interna del disco.

## Orden de escritura (para no dejar basura)

1. Validar permisos, tipo, firma y tamaño (antes de escribir nada).
2. Escribir el archivo nuevo en disco.
3. Transacción: actualizar o crear el `Documento` y publicar `datos.cambiaron` como hoy.
4. Al confirmar: borrar el archivo anterior, si había. Si la transacción falla: borrar el archivo nuevo.

Un archivo huérfano por un corte en el medio es aceptable en esta versión (se anota como limitación).

## Cliente

- `ParentDashboardPage` (pestaña Docs) y el legajo (`AlumnoDetailPage`, pestaña Documentación): botón "Subir archivo" con `<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp">` oculto; el tamaño y el tipo se comprueban antes de mandar (mensaje amable); estado "Subiendo…".
- "Ver": `apiClient.descargar(path)` → `Blob` → `URL.createObjectURL` → pestaña nueva (se libera la URL al minuto).
- Legajo: "Reemplazar archivo" y "Marcar como recibido (sin archivo)" para administración y secretaría.
- `apiClient.enviarArchivo(path, file)` generaliza el `enviarAudio` actual (método `PUT`).

## Producción y respaldos

- `deploy/docker-compose.yml`: volumen `archivos_data:/app/archivos` en `api` y `ARCHIVOS_DIR=/app/archivos`. En el `Dockerfile`, crear la carpeta con dueño el usuario que corre la API.
- Caddy: subir el tope del cuerpo del proxy a `/api` si hiciera falta (5 MB entra en el valor por defecto).
- **Respaldos:** el volumen tiene que entrar en `respaldar.sh` (un `tar` del volumen junto al `pg_dump`). Sin eso, perder el servidor = perder los archivos aunque la base se restaure.
- Desarrollo: `server/archivos/` en `.gitignore`.

## Pruebas

- Pura: `tipoPorFirma(bytes)` (PDF `%PDF`, JPG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF….WEBP`) y el armado de la clave.
- `server/scripts/_documentos-archivos.ts` (HTTP, solo alumnos `prueba-tmp-av-*`, carpeta temporal como `ARCHIVOS_DIR`): sube y baja un PDF, firma que no coincide → 400, 6 MB → 400, alumno ajeno → 403, la familia reemplazando → 409, admin reemplaza y el archivo viejo desaparece del disco, el profesor → 403.
- Recorrido `e2e-documentos.js`: la familia sube el DNI y lo ve; admin reemplaza.

## Fuera de esta versión (para después)

Almacenamiento externo (S3/R2) y URLs firmadas, antivirus, varias páginas o varios archivos por documento, vista previa embebida, historial de versiones, borrar un archivo sin reemplazarlo, limpieza automática de huérfanos.

## Estimación

Server ~5 archivos tocados + 1 nuevo (`core/archivos.ts`) + 1 migración chica; cliente 2 pantallas + `apiClient`; compose, Dockerfile y respaldos. Medio día de implementación más las pruebas.
