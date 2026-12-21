# Subida real de documentos — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el formulario de inscripción y la copia de DNI se suban como archivo real (PDF/JPG/PNG/WebP, hasta 5 MB), se guarden en disco (volumen de Docker en producción) y se puedan ver desde el legajo y desde el panel de la familia.

**Architecture:** Un puerto `AlmacenDeArchivos` en `core/archivos.ts` con un único adaptador `AlmacenEnDisco` (`core/adapters/almacenEnDisco.ts`) que `container.ts` le pasa a `DocumentoService` por constructor. La ruta de subida recibe el archivo crudo con `express.raw` (mismo patrón que el dictado por voz, sin dependencias nuevas); el tipo se comprueba por los primeros bytes (función pura). Orden: validar → escribir archivo → transacción (fila + anuncios) → borrar el anterior al confirmar (`alConfirmar`) / borrar el nuevo si la transacción falla. La API nunca devuelve la clave de disco: devuelve `tieneArchivo`. El cliente baja el archivo con `fetch` + `Blob` y lo abre en una pestaña.

**Tech Stack:** Express 5, Prisma 6, PostgreSQL 18, Zod 4, Node 24 (`node:fs/promises`, `node:crypto`); React 19, TanStack Query; Docker Compose + Caddy en producción.

**Spec:** `docs/superpowers/specs/2026-12-21-subida-de-documentos-design.md`

**Rama:** `subida-de-documentos` (desde `main`). Tarea 0: `git switch -c subida-de-documentos` y commitear el diseño y este plan (`git add docs/superpowers/specs/2026-12-21-subida-de-documentos-design.md docs/superpowers/plans/2026-12-21-subida-de-documentos.md`, mensaje `Documentos: diseño y plan de la subida real de archivos`).

## Global Constraints

- Antes de cualquier comando: `source ~/.nvm/nvm.sh && nvm use`. Server: `pnpm typecheck`, `pnpm test`. Client: `pnpm typecheck`, `pnpm lint`, `pnpm build`.
- **Sin dependencias nuevas** (ni multer ni nada): `express.raw`, `node:fs/promises`, `node:crypto`, `fetch`.
- Feature-first: nada de carpetas `domain/`, `data/`, `presentation/`. `core/` solo lo transversal (el puerto y el adaptador de disco); las reglas de documentos en `modules/documentos/`. El service recibe todo por constructor y lanza errores de `core/errors.ts`; `container.ts` es el único que instancia el almacén y los repositorios. Todo método de repositorio lleva `tx?: unknown` y el service lo reenvía a **cada** llamada dentro de `runInTransaction`.
- Formatos y tope (del diseño): `application/pdf`, `image/jpeg`, `image/png`, `image/webp`; **5 MB = 5 × 1024 × 1024 bytes**. Firmas: PDF `25 50 44 46` (`%PDF`), JPG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `52 49 46 46 ?? ?? ?? ?? 57 45 42 50` (`RIFF….WEBP`).
- Clave en disco: `documentos/<alumnoId>/<tipo>-<uuid>.<ext>` (ext `pdf|jpg|png|webp`, sale del tipo detectado por la firma). Se guarda en la columna existente `Documento.urlArchivo` (no se renombra) y el tipo de contenido en la columna nueva `Documento.tipoArchivo`. **Nunca** se usa el nombre de archivo que manda el navegador.
- **Nunca exponer la clave de disco**: toda respuesta de documentos lleva `tieneArchivo: boolean` y no lleva `urlArchivo` ni `tipoArchivo`. El archivo se baja solo por `GET …/archivo` con `Cache-Control: private, no-store`, `Content-Disposition: inline` y `X-Content-Type-Options: nosniff`. Nunca el token en la dirección ni un enlace público.
- Permisos: administración y secretaría, cualquier alumno; la familia solo sus hijos (403); el profesor sin acceso (403 por `requireRole`). La familia sube solo si el documento **no** está `cargado` (si no, 409). `PATCH …/cargar` (marcar recibido sin archivo) queda solo para `admin` y `secretario`.
- Textos exactos (servidor → `error` de la respuesta; el cliente muestra el `message` de `ApiError`):
  - `"No llegó ningún archivo."` (cuerpo vacío o sin `Content-Type` admitido)
  - `"Solo se aceptan archivos PDF, JPG, PNG o WebP."`
  - `"El archivo pesa más de 5 MB."`
  - `"El archivo no es un PDF, JPG, PNG o WebP válido."` (la firma no coincide con el `Content-Type`)
  - `"Este documento ya está cargado: para reemplazarlo, comunicate con secretaría."` (409 familia)
  - Botones: `"Subir archivo"`, `"Subiendo…"`, `"Ver"`, `"Reemplazar archivo"`, `"Marcar como recibido (sin archivo)"`. Aviso de "Ver" sin archivo: `"Se recibió en papel: no hay archivo para ver"`.
- Datos: las pruebas usan solo el mundo `prueba-tmp-av-*` (`server/scripts/_mundo-avisos.ts`) y una carpeta temporal como `ARCHIVOS_DIR` (`/tmp/babylon-archivos-pruebas`); nunca tocan datos reales ni `server/.env` (no editar `server/.env`: tiene claves; solo `.env.example`). Respaldo `pg_dump -Fc` en `~/respaldos-babylon/` antes de aplicar la migración.
- Las baterías HTTP necesitan el puerto 4000 libre (`pruebas/bin/api.sh start` se niega si `pnpm dev` está corriendo; detenerlo antes).
- Scripts nuevos `server/scripts/_*.ts` se versionan con `git add -f`. Cada prueba lleva `// cubre: …` en sus primeras líneas.
- Commits en español, terminan con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. No push.

## Review Focus

- **Clave de disco filtrada**: ninguna respuesta (listar, marcar cargado, autorizar, revocar, autorización manual, subir) trae `urlArchivo`/`tipoArchivo` — Task 3 lo prueba sobre el JSON crudo de cada endpoint en `_documentos-archivos`.
- **Archivo huérfano o perdido al reemplazar**: si la transacción falla, el archivo nuevo se borra; si confirma, el anterior desaparece del disco y el nuevo queda — Task 3 (prueba HTTP que lista la carpeta del alumno antes y después).
- **Archivo disfrazado** (un `.exe` o HTML mandado como `image/png`, o un PNG mandado como `application/pdf`): 400 por firma — Task 1 (pura) y Task 3 (HTTP).
- **Carpeta sin permisos en producción** (volumen de Docker creado con dueño root): la imagen crea `/app/archivos` con dueño `node` y el server avisa al arrancar si no puede escribir — Task 6 (verificación manual con `docker compose run`).
- **Ventana emergente bloqueada al "Ver"**: la pestaña se abre en el clic (antes del `await`) y después navega a la URL `blob:`; si el navegador la bloquea, se cae a un enlace — Task 5 y el recorrido de Task 7.

---

### Task 1: Datos y reglas puras del archivo

**Files:**
- Create: `server/prisma/migrations/20261221120000_documento_tipo_archivo/migration.sql`
- Modify: `server/prisma/schema.prisma` (model `Documento`), `server/src/modules/documentos/documento.entity.ts`, `server/src/modules/documentos/documento.repository.prisma.ts`
- Create: `server/src/modules/documentos/documento.archivo.ts`
- Test: `server/tests/documento-archivo.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // documento.entity.ts — Documento suma:
  tipoArchivo?: string;
  export type TipoConArchivo = "formulario_inscripcion" | "copia_dni";
  export type DocumentoVisible = Omit<Documento, "urlArchivo" | "tipoArchivo"> & { tieneArchivo: boolean };

  // documento.archivo.ts (puro, sin imports externos salvo tipos de la entidad)
  export type TipoDeArchivo = "application/pdf" | "image/jpeg" | "image/png" | "image/webp";
  export const EXTENSIONES: Record<TipoDeArchivo, "pdf" | "jpg" | "png" | "webp">;
  export const MAX_BYTES_DE_DOCUMENTO = 5 * 1024 * 1024;
  export const TEXTOS_DE_ARCHIVO: { vacio; tipo; tamano; firma; yaCargado }; // los 5 textos de Global Constraints
  export function tipoDeclarado(contentType: string | undefined): TipoDeArchivo | null; // "image/PNG; x=1" → "image/png"
  export function tipoPorFirma(bytes: Uint8Array): TipoDeArchivo | null;
  export function validarArchivo(bytes: Uint8Array, contentType: string | undefined):
    { ok: true; tipo: TipoDeArchivo } | { ok: false; motivo: string };
  export function claveDeArchivo(alumnoId: string, tipo: TipoConArchivo, tipoArchivo: TipoDeArchivo, id: string): string;
  export function aDocumentoVisible(documento: Documento): DocumentoVisible;
  ```

- [ ] **Step 1: Escribir la prueba `server/tests/documento-archivo.test.ts`** (`// cubre: documentos`, `node:test` + `assert/strict`, como `tests/medios-de-pago.test.ts`). Casos:
  - `tipoPorFirma`: `%PDF-1.7…` → `application/pdf`; `FF D8 FF E0 …` → `image/jpeg`; `89 50 4E 47 0D 0A 1A 0A …` → `image/png`; `RIFF` + 4 bytes cualquiera + `WEBP` → `image/webp`; `RIFF….WAVE` → `null`; `<html>` → `null`; `MZ` → `null`; 0 a 3 bytes → `null`.
  - `tipoDeclarado`: `"image/PNG; charset=binary"` → `image/png`; `"image/jpg"` → `null`; `"image/svg+xml"` → `null`; `undefined` → `null`.
  - `validarArchivo`: vacío → motivo `vacio`; `text/plain` → `tipo`; `MAX_BYTES_DE_DOCUMENTO + 1` bytes con firma PDF y `application/pdf` → `tamano`; exactamente `MAX_BYTES_DE_DOCUMENTO` → ok; bytes PNG declarados `application/pdf` → `firma`; bytes PDF declarados `application/pdf` → `{ ok: true, tipo: "application/pdf" }`. Orden de chequeo: vacío → tipo declarado → tamaño → firma.
  - `claveDeArchivo("prueba-tmp-av-hijo1", "copia_dni", "image/png", "1b4e28ba-2fa1-11d2-883f-0016d3cca427")` → `"documentos/prueba-tmp-av-hijo1/copia_dni-1b4e28ba-2fa1-11d2-883f-0016d3cca427.png"`; `alumnoId` con `/`, `..` o vacío lanza `Error`; `id` que no sea `[A-Za-z0-9-]+` lanza.
  - `aDocumentoVisible({ …, urlArchivo: "documentos/x/y.pdf", tipoArchivo: "application/pdf" })` no tiene las claves `urlArchivo` ni `tipoArchivo` (`assert.equal("urlArchivo" in v, false)`) y `tieneArchivo === true`; sin `urlArchivo` → `false`.
- [ ] **Step 2: Correr y ver que falla.** `cd server && pnpm test` → falla por módulo inexistente.
- [ ] **Step 3: Implementar `documento.archivo.ts`** con las firmas de arriba. `claveDeArchivo` valida `alumnoId` con `/^[A-Za-z0-9_-]{1,100}$/` e `id` con `/^[A-Za-z0-9-]{1,64}$/`. Sumar `tipoArchivo?` y los dos tipos a `documento.entity.ts` (la entidad sigue sin imports externos).
- [ ] **Step 4: Migración.** Respaldo: `mkdir -p ~/respaldos-babylon && docker exec babylon-postgres pg_dump -U babylon -Fc babylon > ~/respaldos-babylon/antes-documento-tipo-archivo-$(date +%F).dump`. En `schema.prisma`, model `Documento`: `tipoArchivo String?` debajo de `urlArchivo`. El repo escribe las migraciones a mano (ver `20261218120000_telegram_ajustes`): crear `migration.sql` con
  ```sql
  -- Tipo de contenido del archivo subido (formulario de inscripción y copia de DNI). La clave del archivo en disco va en "urlArchivo".
  ALTER TABLE "Documento" ADD COLUMN "tipoArchivo" TEXT;
  ```
  Aplicar sin preguntas: `pnpm exec prisma migrate deploy && pnpm prisma:generate`. Comprobar que el schema y la base coinciden: `pnpm exec prisma migrate diff --from-url "$(grep ^DATABASE_URL .env | cut -d= -f2- | tr -d '"')" --to-schema-datamodel prisma/schema.prisma --script` → imprime solo un comentario vacío (sin `ALTER`).
- [ ] **Step 5: Repositorio.** En `documento.repository.prisma.ts`: `aEntidad` mapea `tipoArchivo: fila.tipoArchivo ?? undefined`; `update` manda `tipoArchivo: entidad.tipoArchivo ?? null`.
- [ ] **Step 6: Verificar.** `pnpm test` (pasa la nueva) y `pnpm typecheck`.
- [ ] **Step 7: Commit** — `Documentos: columna tipoArchivo y reglas puras del archivo (firma, clave, vista sin clave)`.

---

### Task 2: Almacén de archivos en `core/`

**Files:**
- Create: `server/src/core/archivos.ts`, `server/src/core/adapters/almacenEnDisco.ts`
- Modify: `server/src/core/config.ts` (`ARCHIVOS_DIR`), `server/.env.example`, `.gitignore`
- Test: `server/tests/almacen-ruta.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // core/archivos.ts (puerto, sin imports)
  export interface AlmacenDeArchivos {
    guardar(clave: string, bytes: Uint8Array): Promise<void>;
    leer(clave: string): Promise<Uint8Array | null>; // null si no existe
    borrar(clave: string): Promise<void>;           // no falla si no existe
  }
  export function sinAlmacen(): AlmacenDeArchivos;  // guardar/leer lanzan ServicioNoDisponibleError("El almacenamiento de archivos no está configurado."); borrar no hace nada

  // core/adapters/almacenEnDisco.ts
  export function rutaDentroDe(base: string, clave: string): string; // puro: path.resolve(base, clave); lanza Error si queda fuera de base, si la clave es absoluta o vacía
  export class AlmacenEnDisco implements AlmacenDeArchivos {
    constructor(base: string);
    prepararCarpeta(): Promise<void>; // mkdir -p base y prueba escribir/borrar un archivo ".prueba-escritura"; si falla, console.error con la ruta y sigue
  }
  // config.ts: ARCHIVOS_DIR: z.string().min(1).default("./archivos")
  ```

- [ ] **Step 1: Prueba `server/tests/almacen-ruta.test.ts`** (`// cubre: documentos`): `rutaDentroDe("/tmp/a", "documentos/x/y.pdf")` → `"/tmp/a/documentos/x/y.pdf"`; lanza con `"../b"`, `"documentos/../../b"`, `"/etc/passwd"`, `""`; `rutaDentroDe("./archivos", "documentos/x.pdf")` devuelve una ruta absoluta que termina en `/archivos/documentos/x.pdf`.
- [ ] **Step 2: Correr y ver que falla** (`pnpm test`).
- [ ] **Step 3: Implementar.** `AlmacenEnDisco.guardar`: `mkdir(dirname, { recursive: true })` y escribir a un temporal `<ruta>.tmp-<uuid>` + `rename` (no deja un archivo a medias con el nombre final). `leer`: `readFile`, `ENOENT` → `null`. `borrar`: `rm(ruta, { force: true })`. La base se resuelve con `path.resolve` en el constructor (relativa al directorio de trabajo: `server/` en desarrollo). `sinAlmacen` importa `ServicioNoDisponibleError` de `./errors` (dentro de `core/`, permitido).
- [ ] **Step 4: Entorno.** `config.ts` suma `ARCHIVOS_DIR`. En `server/.env.example`, al final:
  ```
  # Carpeta donde se guardan los archivos subidos (formulario de inscripción, copia de DNI). En producción /app/archivos (volumen de Docker).
  # ARCHIVOS_DIR="./archivos"
  ```
  En `.gitignore` (raíz), bajo "Datos personales reales": `server/archivos/` con un comentario (archivos de alumnos subidos en desarrollo).
- [ ] **Step 5: Verificar** `pnpm test`, `pnpm typecheck`.
- [ ] **Step 6: Commit** — `Core: puerto AlmacenDeArchivos y adaptador en disco (ARCHIVOS_DIR)`.

---

### Task 3: Servicio, rutas y batería HTTP

**Files:**
- Modify: `server/src/modules/documentos/documento.service.ts`, `documento.controller.ts`, `documento.routes.ts`, `documento.schema.ts`, `server/src/container.ts`, `server/src/server.ts`, `pruebas/bin/api.sh`, `pruebas/bin/bateria.sh`
- Create: `server/scripts/_documentos-archivos.ts` (`git add -f`)

**Interfaces:**
- Consumes: Task 1 (`validarArchivo`, `claveDeArchivo`, `aDocumentoVisible`, `TEXTOS_DE_ARCHIVO`, `TipoConArchivo`, `DocumentoVisible`), Task 2 (`AlmacenDeArchivos`, `sinAlmacen`, `AlmacenEnDisco`, `config.ARCHIVOS_DIR`), `AlumnoRepository.bloquear(id, tx)`, `alConfirmar(tx, tarea)` de `core/alConfirmar.ts`.
- Produces (HTTP, lo consume el cliente en Task 5):
  - `PUT /api/documentos/alumnos/:alumnoId/:tipo/archivo` (admin, secretario, padre) — cuerpo crudo, `Content-Type` del archivo → 200 `DocumentoVisible`.
  - `GET /api/documentos/alumnos/:alumnoId/:tipo/archivo` (admin, secretario, padre) → bytes; 404 sin archivo.
  - `PATCH /api/documentos/alumnos/:alumnoId/cargar` pasa a `requireRole("admin", "secretario")`.
  - Todas las respuestas de documentos devuelven `DocumentoVisible` (o `DocumentoVisible | null` para la autorización de imagen).
  ```ts
  // DocumentoService
  constructor(documentoRepo, alumnoRepo, unitOfWork, anuncios = sinAnuncios(), almacen: AlmacenDeArchivos = sinAlmacen())
  subirArchivo(alumnoId: string, tipo: TipoConArchivo, bytes: Uint8Array, contentType: string | undefined, padreId?: string): Promise<DocumentoVisible>
  obtenerArchivo(alumnoId: string, tipo: TipoConArchivo, padreId?: string): Promise<{ bytes: Uint8Array; tipoArchivo: string; nombre: string }>
  marcarCargado(alumnoId: string, tipo: TipoConArchivo): Promise<DocumentoVisible> // ya sin padreId
  ```

- [ ] **Step 1: Escribir `server/scripts/_documentos-archivos.ts`** (estilo `_agente-http.ts`: `// cubre: documentos` en la línea 1, comentario de qué hace, `ok()` de `./_check`, `crearMundo`/`limpiarMundo`/`login` con `email(quien)` y `CLAVE`, `try/finally` con `limpiarMundo`, `prisma.$disconnect()` y `process.exit(0)`). `const DIR = process.env.ARCHIVOS_DIR ?? "/tmp/babylon-archivos-pruebas"`; ayudante `archivosDe(alumnoId)` = `readdirSync(join(DIR, "documentos", alumnoId))` (o `[]`). Bytes de prueba: `PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(100, 32)])`, `PNG` con la firma de 8 bytes + relleno. Al empezar y en el `finally`, `rmSync(join(DIR, "documentos", m.hijo1|m.hijo2|m.alumnoAjeno), { recursive: true, force: true })` y `prisma.documento.deleteMany` de esos alumnos. Comprobaciones (cuentas: `padre`, `ajeno`, `secre`, `admin`, `profe`):
  1. sin sesión → 401.
  2. padre sube PDF de `copia_dni` de `hijo1` → 200, cuerpo con `estado: "cargado"`, `tieneArchivo: true`, sin claves `urlArchivo`/`tipoArchivo`; `archivosDe(hijo1)` tiene 1 archivo que matchea `/^copia_dni-[0-9a-f-]+\.pdf$/` (si no, la API no usa `DIR`: la prueba lo dice en la etiqueta).
  3. padre `GET …/copia_dni/archivo` → 200, `content-type` `application/pdf`, `cache-control` `private, no-store`, `content-disposition` empieza con `inline`, bytes idénticos a `PDF`.
  4. `GET /api/documentos/alumnos/:hijo1` (padre y secre) → la fila de `copia_dni` con `tieneArchivo: true` y `JSON.stringify` del cuerpo no contiene `"urlArchivo"` ni `"documentos/"`. Lo mismo para la respuesta de `PATCH …/autorizacion-imagen/manual` (secre) y `GET …/autorizacion-imagen`.
  5. padre vuelve a subir `copia_dni` → 409 con el texto `yaCargado`; sigue 1 archivo en disco.
  6. bytes PNG con `Content-Type: application/pdf` → 400 texto `firma`; `text/plain` → 400 texto `vacio` (express.raw no lo lee); cuerpo vacío con `application/pdf` → 400 `vacio`; `MAX + 1` bytes (5 MB + 1, con firma PDF) → 400 `tamano`; 7 MB → 413. Ninguno deja archivos nuevos en disco.
  7. `ajeno` sube o baja de `hijo1` → 403; `profe` → 403 (PUT y GET); tipo `autorizacion_imagen` en la ruta → 400.
  8. secre reemplaza `copia_dni` de `hijo1` con PNG → 200; `archivosDe(hijo1)` tiene **un solo** archivo y termina en `.png` (el viejo desapareció; esperar 300 ms porque el borrado corre al confirmar); el `GET` devuelve `image/png`.
  9. padre `PATCH …/cargar` → 403; secre `PATCH …/cargar` con `formulario_inscripcion` de `hijo2` → 200 `tieneArchivo: false`; `GET …/formulario_inscripcion/archivo` → 404; luego el padre sube `formulario_inscripcion` de `hijo2` → 409 (ya cargado).
  (El borrado del archivo nuevo cuando la transacción falla no se puede provocar por HTTP sin trucos: queda para la revisión de código del Step 4; anotarlo en el comentario del script.)
- [ ] **Step 2: Agregar `ARCHIVOS_DIR=/tmp/babylon-archivos-pruebas`** a la línea de variables de `pruebas/bin/api.sh` (antes de `nohup`) y al `export` de `pruebas/bin/bateria.sh` (línea 32), y `_documentos-archivos` a la lista del segundo `for` (HTTP) de `bateria.sh`, después de `_niveles-http`. Correr con la API vieja: `bash pruebas/bin/api.sh start && cd server && pnpm exec tsx scripts/_documentos-archivos.ts | python3 ../pruebas/bin/chequear.py` → hay líneas "mal" (las rutas no existen).
- [ ] **Step 3: Esquema y rutas.** `documento.schema.ts`: `tipoConArchivoSchema = z.enum(["formulario_inscripcion", "copia_dni"])` (reusarlo en `marcarCargadoSchema`). `documento.routes.ts`:
  ```ts
  const TIPOS = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
  // Cuerpo crudo solo en esta ruta; 6 MB de margen: el tope real (5 MB) lo controla el service con un 400 claro.
  const archivo = express.raw({ type: TIPOS, limit: "6mb" });
  router.put("/alumnos/:alumnoId/:tipo/archivo", authMiddleware, requireRole("admin", "secretario", "padre"), archivo, controller.subirArchivo);
  router.get("/alumnos/:alumnoId/:tipo/archivo", authMiddleware, requireRole("admin", "secretario", "padre"), controller.verArchivo);
  ```
  Declarar `router.put(` con la ruta como primer argumento literal entre comillas dobles (así la lee `_ciclo-bloqueado.ts`; `/api/documentos` ya está en `MODULOS_SIN_CICLO`, no hace falta clasificarla). Ojo: la ruta `GET /alumnos/:alumnoId/autorizacion-imagen` existente no choca (tiene un segmento menos).
- [ ] **Step 4: Service.**
  - `aDocumentoVisible` en el retorno de **todos** los métodos públicos (`listarPorAlumno`, `marcarCargado`, `obtenerAutorizacionImagen` → `DocumentoVisible | null`, `autorizarImagen`, `marcarAutorizacionManual`, `revocarAutorizacion`, `subirArchivo`). Acción del anuncio para la subida: `"carga"` (ya existe en `AccionCambio`, el cliente dice "cargó un documento de …").
  - Ayudante privado `verificarAlumno(alumnoId, padreId?)` (404 / `AuthorizationError("Un padre solo puede ver o cargar los documentos de sus propios hijos")`) para no repetir el bloque.
  - `marcarCargado(alumnoId, tipo)`: igual que hoy sin `padreId`; si el documento ya tenía archivo lo conserva (spread de `existente`).
  - `subirArchivo`, en este orden:
    1. `verificarAlumno`; `validarArchivo(bytes, contentType)` → si `!ok`, `ValidationError(motivo)`.
    2. Si `padreId` y el existente (leído sin `tx`) está `cargado` → `ConflictError(TEXTOS_DE_ARCHIVO.yaCargado)`.
    3. `clave = claveDeArchivo(alumnoId, tipo, r.tipo, randomUUID())`; `await this.almacen.guardar(clave, bytes)`.
    4. `try { return aDocumentoVisible(await this.guardar(alumnoId, "carga", async (tx) => { … })) } catch (e) { await this.almacen.borrar(clave).catch(() => {}); throw e; }`. Dentro: `await this.alumnoRepo.bloquear(alumnoId, tx)` (serializa dos subidas del mismo alumno), releer `findByAlumnoYTipo(alumnoId, tipo, tx)`, repetir el chequeo del 409 para la familia, `update`/`create` con `estado: "cargado"`, `fechaCarga: new Date()`, `urlArchivo: clave`, `tipoArchivo: r.tipo` (en `create`, `id: randomUUID()`), y si había `anterior?.urlArchivo` distinto de `clave`: `alConfirmar(tx, () => this.almacen.borrar(anterior))`.
  - `obtenerArchivo`: `verificarAlumno`; documento sin `urlArchivo` → `EntityNotFoundError("Archivo")`; `almacen.leer` `null` → `EntityNotFoundError("Archivo")`; devuelve `{ bytes, tipoArchivo: doc.tipoArchivo ?? "application/octet-stream", nombre: \`${tipo}.${extensión de la clave}\` }`.
- [ ] **Step 5: Controller.** Resolver `padreId` con el patrón ya usado (`rol === "padre"` → `padreService.buscarPorUsuarioId`); sacarlo a un método privado `padreIdDe(req)`. `marcarCargado` deja de resolver `padreId`. `subirArchivo`: `tipo = tipoConArchivoSchema.parse(req.params.tipo)`; `bytes = Buffer.isBuffer(req.body) ? new Uint8Array(req.body) : new Uint8Array()` (sin `Content-Type` admitido `req.body` no es Buffer → el service responde "No llegó ningún archivo."); pasa `req.headers["content-type"]`. `verArchivo`: `res.set({ "Content-Type": tipoArchivo, "Content-Disposition": \`inline; filename="${nombre}"\`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }).status(200).send(Buffer.from(bytes))`.
- [ ] **Step 6: Container y arranque.** `container.ts`: `const almacenDeArchivos = new AlmacenEnDisco(config.ARCHIVOS_DIR);` y pasarlo como 5.º argumento de `new DocumentoService(documentoRepository, alumnoRepository, unitOfWork, tablero, almacenDeArchivos)`; exportarlo en el objeto del container como `almacenDeArchivos`. `server.ts`: junto a los demás arranques (donde se inician los schedulers), `void container.almacenDeArchivos.prepararCarpeta();`.
- [ ] **Step 7: Verificar.** `pnpm typecheck && pnpm test`; `bash pruebas/bin/api.sh start`; `pnpm exec tsx scripts/_documentos-archivos.ts | python3 ../pruebas/bin/chequear.py; echo "rc=$?"` → 0 mal y rc 0. Además: `pnpm exec tsx scripts/_ciclo-bloqueado.ts | python3 ../pruebas/bin/chequear.py` y `pnpm exec tsx scripts/_cambios-publicados.ts | python3 ../pruebas/bin/chequear.py` → 0 mal (la segunda usa `PATCH …/cargar` con secretaría: debe seguir andando). `bash pruebas/bin/api.sh stop`.
- [ ] **Step 8: Commit** (`git add -f server/scripts/_documentos-archivos.ts`) — `Documentos: subir y ver el archivo (PUT/GET …/archivo), tieneArchivo en vez de la clave y la familia ya no marca cargado sin archivo`.

---

### Task 4: Cliente — `apiClient`, validación y servicio de documentos

**Files:**
- Modify: `client/src/core/lib/apiClient.ts`, `client/src/features/documentos/types.ts`, `client/src/features/documentos/documentoService.ts`, `client/src/features/documentos/hooks/useMarcarCargado.ts`
- Create: `client/src/core/lib/abrirBlob.ts`, `client/src/features/documentos/archivo.ts`, `client/src/features/documentos/hooks/useSubirArchivo.ts`
- Test: `server/tests/documento-archivo-cliente.test.ts`

**Interfaces:**
- Consumes: HTTP de Task 3; `MAX_BYTES_DE_DOCUMENTO` y `EXTENSIONES` de `server/src/modules/documentos/documento.archivo.ts` (solo en la prueba cruzada).
- Produces:
  ```ts
  // apiClient.ts
  apiClient.enviarArchivo<T>(path: string, archivo: Blob, metodo?: "PUT" | "POST"): Promise<T>; // por defecto PUT; Content-Type = archivo.type
  apiClient.descargar(path: string): Promise<Blob>;
  // (enviarAudio queda y delega en enviarArchivo(path, audio, "POST"))
  // core/lib/abrirBlob.ts
  export function abrirEnPestana(obtener: () => Promise<Blob>): Promise<void>;
  // features/documentos/archivo.ts (puro, sin imports con alias "@/")
  export const TIPOS_DE_ARCHIVO_ADMITIDOS = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;
  export const ACEPTA_ARCHIVOS = TIPOS_DE_ARCHIVO_ADMITIDOS.join(",");
  export const MAX_BYTES_DE_DOCUMENTO = 5 * 1024 * 1024;
  export function problemaDelArchivo(archivo: { type: string; size: number }): string | null; // textos de Global Constraints: tipo, tamano, vacio (size 0)
  // types.ts: Documento pierde urlArchivo y suma tieneArchivo: boolean; TipoConArchivo = Exclude<TipoDocumento, "autorizacion_imagen">
  // documentoService
  subirArchivo(alumnoId: string, tipo: TipoConArchivo, archivo: File): Promise<Documento>;
  verArchivo(alumnoId: string, tipo: TipoConArchivo): Promise<void>; // abrirEnPestana(() => apiClient.descargar(...))
  // hooks/useSubirArchivo.ts
  useSubirArchivo(): UseMutationResult<Documento, Error, { alumnoId: string; tipo: TipoConArchivo; archivo: File }>;
  ```

- [ ] **Step 1: Prueba cruzada `server/tests/documento-archivo-cliente.test.ts`** (`// cubre: documentos`; importa `../../client/src/features/documentos/archivo` por ruta relativa): el tope del cliente es igual al del servidor; `TIPOS_DE_ARCHIVO_ADMITIDOS` ordenados = `Object.keys(EXTENSIONES)` ordenados; `problemaDelArchivo({ type: "image/png", size: 10 })` → `null`; `{ type: "image/gif", size: 10 }` → texto de tipo; `{ type: "", size: 10 }` → texto de tipo; `{ type: "application/pdf", size: 5 * 1024 * 1024 + 1 }` → `"El archivo pesa más de 5 MB."`; `size: 0` → `"No llegó ningún archivo."`.
- [ ] **Step 2: Correr y ver que falla** (`cd server && pnpm test`).
- [ ] **Step 3: `apiClient.ts`.** Extraer de `request` una función `pedir(path, options): Promise<Response>` que hace el `fetch` con el token y todo el manejo de `!res.ok` (401 → `irAlLogin`, `ApiError`); `request` la usa y parsea JSON/204 como hoy; `descargar` la usa y devuelve `res.blob()` (sin `Content-Type` de pedido). `enviarArchivo` pasa `headers: { "Content-Type": archivo.type }`.
- [ ] **Step 4: `abrirBlob.ts`.** Algoritmo (no lo determina la firma): abrir `const ventana = window.open("", "_blank")` **antes** del primer `await` (dentro del clic: así no la bloquea el navegador); `const url = URL.createObjectURL(await obtener())`; si hay `ventana`, `ventana.location.href = url`; si no (bloqueada), crear un `<a href={url} target="_blank" rel="noopener">`, `click()` y quitarlo; `setTimeout(() => URL.revokeObjectURL(url), 60_000)`. Si `obtener` falla: `ventana?.close()` y relanzar el error (la pantalla muestra el mensaje).
- [ ] **Step 5: `archivo.ts`, `types.ts`, `documentoService.ts`, hooks.** `useSubirArchivo` invalida `["documentos"]` (incluye `["documentos","faltantes"]`) al terminar bien; `useMarcarCargado` también pasa a invalidar `["documentos"]`.
- [ ] **Step 6: Verificar.** `cd server && pnpm test`; `cd client && pnpm typecheck` (va a fallar en las dos páginas que usan `urlArchivo`: se arreglan en Task 5; para commitear este paso, reemplazar provisionalmente esas dos lecturas por `doc?.tieneArchivo` con `documentoService.verArchivo` y dejar el resto para Task 5), `pnpm lint`.
- [ ] **Step 7: Commit** — `Cliente: enviar y descargar archivos con la sesión (apiClient), validación de documentos y abrir en pestaña`.

---

### Task 5: Cliente — pantallas de la familia y del legajo

**Files:**
- Create: `client/src/features/documentos/components/BotonSubirArchivo.tsx`
- Modify: `client/src/features/alumnos/pages/ParentDashboardPage.tsx` (pestaña `docs`, ~líneas 105 y 205-215 y 645-720), `client/src/features/alumnos/pages/AlumnoDetailPage.tsx` (~líneas 254-264 y 440-505)

**Interfaces:**
- Consumes: Task 4 (`useSubirArchivo`, `documentoService.verArchivo`, `problemaDelArchivo`, `ACEPTA_ARCHIVOS`, `TipoConArchivo`), `useMarcarCargado` (solo legajo).
- Produces:
  ```tsx
  // BotonSubirArchivo: <input type="file" hidden accept={ACEPTA_ARCHIVOS} data-subir-documento={tipo}> + <Button>
  interface Props { alumnoId: string; tipo: TipoConArchivo; etiqueta?: string; variant?: ButtonProps["variant"]; size?: ButtonProps["size"];
    onListo: (mensaje: string) => void; onError: (mensaje: string) => void }
  ```

- [ ] **Step 1: `BotonSubirArchivo`.** Al elegir archivo: `problemaDelArchivo` → `onError(texto)` sin mandar nada; si no, `mutate`; mientras `isPending`, botón deshabilitado con `"Subiendo…"`; `onSuccess` → `onListo("Archivo subido correctamente")`; `onError` → mensaje del `ApiError` o `"No se pudo subir el archivo"`. Vaciar `input.value` después de cada elección (para poder elegir el mismo archivo otra vez). Ícono `Upload` de lucide. Etiqueta por defecto `"Subir archivo"`.
- [ ] **Step 2: Familia (`ParentDashboardPage`).** Quitar `useMarcarCargado` y `onSubirArchivo`. Documento pendiente → `<BotonSubirArchivo size="sm" …>` con `onListo`/`onError` = `mostrarToast`. Documento `cargado`: botón `"Ver"` que, si `doc.tieneArchivo`, llama `documentoService.verArchivo(kid.id, tipo).catch((e) => mostrarToast(e instanceof ApiError ? e.message : "No se pudo abrir el archivo"))`; si no, `mostrarToast("Se recibió en papel: no hay archivo para ver")`. El texto del pie ("Los documentos ya cargados solo pueden ser reemplazados por la administración…") queda.
- [ ] **Step 3: Legajo (`AlumnoDetailPage`, solo administración y secretaría).** `verArchivo(doc)` pasa a usar `tieneArchivo` + `documentoService.verArchivo` (mismo aviso sin archivo). Pendiente → `<BotonSubirArchivo variant="outline">` + botón ghost `"Marcar como recibido (sin archivo)"` (el `marcarCargado.mutate` de hoy, en lugar de "Carga manual"). `cargado` → badge `Cargado`, `"Ver"` y `<BotonSubirArchivo variant="ghost" etiqueta={doc.tieneArchivo ? "Reemplazar archivo" : "Subir archivo"}>` (reemplaza al botón "Reemplazar" que hoy solo remarcaba cargado). Quitar imports que queden sin uso (`RefreshCw`, etc.).
- [ ] **Step 4: Verificar.** `cd client && pnpm typecheck && pnpm lint && pnpm build`. Prueba a mano rápida (opcional, sin datos reales): con `bash pruebas/bin/api.sh start`, `bash pruebas/bin/client.sh start` y `cd server && pnpm exec tsx scripts/_mundo-avisos.ts crear --sin-cuotas`, entrar como `prueba-tmp-av-padre@prueba.babylon.test` / `prueba1234`, subir un PDF en Docs y verlo. Luego `_mundo-avisos.ts borrar` y bajar API y Vite (`api.sh stop`, `client.sh stop`).
- [ ] **Step 5: Commit** — `Cliente: subir y ver documentos desde el panel de la familia y el legajo`.

---

### Task 6: Producción — volumen, imagen y respaldos

**Files:**
- Modify: `server/Dockerfile`, `deploy/docker-compose.yml`, `deploy/respaldar.sh`, `docs/despliegue.md`

- [ ] **Step 1: Dockerfile** (etapa `final`, antes de `USER node`): `RUN mkdir -p /app/archivos && chown node:node /app/archivos` con un comentario: un volumen nuevo de Docker toma el dueño de esta carpeta de la imagen; sin esto quedaría de root y la API (usuario `node`) no podría escribir.
- [ ] **Step 2: Compose.** En `api`: `environment` suma `ARCHIVOS_DIR: /app/archivos`; `volumes: - archivos_data:/app/archivos` (comentario: archivos subidos de los alumnos; entran en `respaldar.sh`); en `volumes:` de abajo, `archivos_data:`. Caddy no cambia: no tiene tope de cuerpo por defecto (5 MB pasan); dejarlo dicho en `docs/despliegue.md`.
- [ ] **Step 3: `respaldar.sh`.** Después del `pg_dump` exitoso, respaldar el volumen con la imagen de la API (anda aunque el contenedor esté detenido y no necesita otra imagen):
  ```bash
  ARCHIVOS="$DESTINO/babylon-archivos-$(date +%Y-%m-%d-%H%M%S).tar.gz"
  if ! "${D[@]}" compose run --rm --no-deps -T --entrypoint tar api -czf - -C /app/archivos . > "$ARCHIVOS"; then
    rm -f "$ARCHIVOS"; echo "ERROR: no se pudieron respaldar los archivos subidos." >&2; exit 1
  fi
  ```
  Mismo `chmod 600`, `chown --reference` con sudo y limpieza `find "$DESTINO" -name 'babylon-archivos-*.tar.gz' -mtime +14 -delete`; el mensaje final nombra los dos archivos.
- [ ] **Step 4: `docs/despliegue.md`.** En la sección de respaldos: qué guarda el `.tar.gz`, que sin él perder el servidor = perder los archivos aunque se restaure la base, y cómo restaurar: `docker compose run --rm --no-deps -T --entrypoint tar api -xzf - -C /app/archivos < babylon-archivos-<fecha>.tar.gz`. Verificación tras el primer despliegue con esta versión: `docker compose run --rm --no-deps --entrypoint sh api -c 'touch /app/archivos/.p && rm /app/archivos/.p && echo ok'` → `ok`. La copia afuera del servidor debe incluir también los `.tar.gz`.
- [ ] **Step 5: Verificar** `bash -n deploy/respaldar.sh`; `docker compose -f deploy/docker-compose.yml config -q` con variables de prueba (`TAG=x DOMINIO=localhost POSTGRES_PASSWORD=x docker compose -f deploy/docker-compose.yml config -q`; si falta `deploy/api.env`, copiar `deploy/api.env.example` a `deploy/api.env`, correr y **borrarlo** enseguida; no commitearlo: está en `.gitignore`). Opcional si hay tiempo: `cd server && docker build -t babylon-api-prueba .` y `docker run --rm --entrypoint stat babylon-api-prueba -c %U /app/archivos` → `node`; borrar la imagen después.
- [ ] **Step 6: Commit** — `Producción: volumen archivos_data para los documentos subidos, carpeta de la imagen y respaldo del volumen`.

---

### Task 7: Recorrido de navegador, documentación y batería final

**Files:**
- Create: `pruebas/recorridos/e2e-documentos.js`
- Modify: `pruebas/README.md` (tabla de recorridos), `CLAUDE.md`

- [ ] **Step 1: Recorrido `e2e-documentos.js`** (estilo `e2e-datos-personales.js`: `// cubre: documentos, alumnos`, `entrar(b, quien)`, `ok()`, Chrome de `/usr/bin/google-chrome`). Archivos de prueba armados en memoria (`page.setInputFiles(selector, { name, mimeType, buffer })`). Pasos:
  1. Familia (`padre`) → `/mis-hijos/documentacion`, elige Tomasav; `setInputFiles('input[data-subir-documento="copia_dni"]', PDF)`; espera el texto `Cargado el`; `ok("la familia subió el DNI", …)`.
  2. "Ver": `const [popup] = await Promise.all([p.waitForEvent("popup"), p.getByRole("button", { name: "Ver" }).first().click()])`; `await popup.waitForURL((u) => u.startsWith("blob:"))` (comparar la cadena, no `protocol`); `ok("Ver abre el archivo en una pestaña (blob:)", …, true)`.
  3. Archivo de 6 MB → toast `"El archivo pesa más de 5 MB."` y ningún `PUT` (contar pedidos con `p.on("request")` filtrando `method() === "PUT"`).
  4. `formulario_inscripcion` pendiente sigue mostrando "Subir archivo" y la copia de DNI ya no (la familia no puede reemplazar).
  5. Administración (`admin`) → `/alumnos/prueba-tmp-av-hijo1?pestana=info`; la fila de Copia de DNI dice "Reemplazar archivo"; subir un PNG; afirmar que el `PUT` fue a `/api/documentos/alumnos/prueba-tmp-av-hijo1/copia_dni/archivo` y respondió 200 (`p.waitForResponse`); en Formulario de inscripción, "Marcar como recibido (sin archivo)" → "Cargado"; "Ver" ahí muestra `"Se recibió en papel: no hay archivo para ver"`.
  6. Al terminar, borrar `/tmp/babylon-archivos-pruebas/documentos/prueba-tmp-av-hijo1` (`fs.rmSync`, `force: true`).
- [ ] **Step 2: Correr.** `bash pruebas/bin/api.sh start; bash pruebas/bin/client.sh start; cd server && pnpm exec tsx scripts/_mundo-avisos.ts borrar && pnpm exec tsx scripts/_mundo-avisos.ts crear --sin-cuotas; bash ../pruebas/bin/e2e.sh ../pruebas/recorridos/e2e-documentos.js | python3 ../pruebas/bin/chequear.py` → 0 mal.
- [ ] **Step 3: `pruebas/README.md`.** Fila `e2e-documentos` en "Qué cubre cada recorrido" y una línea en "Qué hay que saber": la API de pruebas guarda los archivos en `ARCHIVOS_DIR=/tmp/babylon-archivos-pruebas` (lo ponen `api.sh` y `bateria.sh`); `_documentos-archivos` comprueba que la API use esa carpeta.
- [ ] **Step 4: `CLAUDE.md`.** (a) Nueva subsección "### Documentos: subida de archivos (2026-12-21)" junto a "Criterio único de documentación pendiente": puerto `AlmacenDeArchivos` (`core/archivos.ts`) + `AlmacenEnDisco` (`ARCHIVOS_DIR`, volumen `archivos_data` en producción, `server/archivos/` en desarrollo e ignorado por git), clave en `Documento.urlArchivo` (nombre heredado) y `tipoArchivo`, firma por bytes (`documento.archivo.ts`), orden de escritura y `alConfirmar`, `tieneArchivo` en vez de la clave, `abrirEnPestana` en el cliente, la familia solo sube si está pendiente, "Marcar como recibido (sin archivo)" solo personal, respaldo del volumen en `respaldar.sh`, limitaciones (huérfanos ante un corte; sin S3, antivirus ni varias páginas). (b) Tabla de API: filas de `PUT`/`GET /api/documentos/alumnos/:alumnoId/:tipo/archivo` y `PATCH /api/documentos/alumnos/:alumnoId/cargar` (admin, secretario). (c) En "Chat en vivo → Pendiente para más adelante" cambiar "hoy no hay almacenamiento de archivos" por "ya existe `AlmacenDeArchivos` (ver Documentos)". (d) En "Infraestructura → Producción", mencionar el volumen `archivos_data`.
- [ ] **Step 5: Batería.** `bash pruebas/bin/bateria.sh --cambios --desde main > /tmp/bateria-documentos.log 2>&1` (toca `core/` y `schema.prisma`: corre todo, ~15 min). Revisar: ninguna línea con `mal` > 0 ni `ERROR`, y la línea `BASE:` igual a antes de empezar (`padres reales/alumnos reales/0/null/…`).
- [ ] **Step 6: Commit** — `Documentos: recorrido e2e-documentos y documentación de la subida de archivos`.

---

## Notas para quien ejecuta

- **No hay datos reales afectados**: la migración solo agrega una columna nula. Los documentos ya marcados `cargado` sin archivo siguen igual ("Ver" avisa que se recibió en papel).
- Si `prisma migrate deploy` se queja de *drift*, no correr `migrate reset` ni `migrate dev`: parar y avisar.
- `limpiarMundo` borra las filas de `Documento` del mundo pero no los archivos: cada prueba borra su carpeta en `/tmp/babylon-archivos-pruebas`.
- Limitación aceptada: si el proceso muere entre escribir el archivo y confirmar, queda un huérfano en disco (anotado en CLAUDE.md).
