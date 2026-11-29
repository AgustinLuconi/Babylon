# Niveles gestionables desde la aplicación — diseño

Fecha: 2026-11-29. Estado: **pendiente de aprobación** (nada se construye hasta que se apruebe).

## Intención

Hoy los niveles de un curso son una **lista fija en el código**: un tipo de base de datos `NivelCurso` con seis valores
(`kids`, `teens_a1`, `teens_a2`, `adults_b1`, `adults_b2`, `cambridge_prep`) y, en el client, dos tablas escritas a mano
(`NIVEL_LABELS` con los nombres y `NIVEL_GRUPO` que los agrupa en cuatro familias de color). Para agregar, renombrar o
quitar un nivel hay que tocar código y hacer una migración. El administrador pidió poder **gestionarlos desde la
aplicación**, con una opción **"Niveles"** en el menú lateral, arriba de "Cursos".

El nivel es una **clasificación gruesa** del curso (color, filtros y el gráfico del Resumen). Lo que el instituto llama
nivel en la práctica ("A1 (8-9 años)", "PreB2 (Avanzados)") vive en el *nombre* del curso, que ya es texto libre.

## Metas

1. Pantalla **Niveles** (solo administrador): ver, crear, renombrar, cambiar el color, ordenar, desactivar/activar y borrar.
2. Cada curso apunta a un nivel de esa tabla. **Los seis niveles de hoy se conservan como las primeras filas** y **cada
   curso conserva exactamente el nivel que tenía**.
3. Todo lo que hoy muestra o usa el nivel lo lee de la tabla: Cursos, Inscribir alumno, legajo, panel del Resumen,
   reportes y el panel de la familia.
4. Panel "Composición por nivel" del Resumen: **una barra por nivel** (en vez de las cuatro familias fijas).
5. Se elimina la regla que ataba "responsable de sí mismo" al nivel del curso; la edad deja de limitar a qué curso entra un alumno (ver "Regla de responsable de sí mismo").

## No metas (fuera de alcance, a propósito)

- Precio por nivel (la cuota sigue siendo un único valor global).
- Contenidos, programa o requisitos de cada nivel; niveles dentro de niveles.
- Que la secretaría o los profesores administren niveles (solo el administrador, igual que Cursos).
- Una marca "es un nivel de adultos" (el usuario la descartó) ni ninguna otra regla que dependa del nivel.
- Niveles por ciclo lectivo: un nivel pertenece al instituto, no a un ciclo.

## Anti-metas (el diseño fracasa aunque "funcione" si ocurre)

- Algún curso real cambia de nivel o se queda sin nivel por la migración.
- Desactivar o borrar un nivel rompe un curso existente.
- La edad de un alumno vuelve a limitar a qué curso puede entrar.
- Los scripts del importador del ciclo 2025 quedan rotos: se va a **volver a cargar el 2025 en producción**.

## Enfoques considerados

- **A. Tabla `Nivel` y `Curso.nivelId` (elegido).** Única que permite agregar niveles de verdad y mantiene integridad.
- B. Dejar los seis fijos y permitir solo renombrar/recolorear: no permite agregar. Descartado.
- C. Texto libre en cada curso: se llena de variantes mal escritas y rompe filtros, colores y reportes. Descartado.

## Decisiones (todas del usuario, salvo las marcadas como "mi decisión")

### Modelo

`Nivel`: `id` (texto; UUID en datos reales, prefijo `prueba-` en datos de prueba, como el resto), `nombre` (≤ 40, único
**sin mirar mayúsculas ni tildes**; reutilizar la comparación que ya usan Inscribir y el pase de año), `color` (clave de
la paleta, texto), `orden` (entero), `activo` (booleano, por defecto verdadero).
`Curso.nivelId` (obligatorio, FK **RESTRICT**) reemplaza a `Curso.nivel`. Se elimina el tipo `NivelCurso`.

### Paleta (8 colores, elegida por clave; se puede repetir un color en dos niveles)

| Clave | Nombre | Valor (modo claro) |
|---|---|---|
| `celeste` | Celeste | `#0ea5e9` |
| `violeta` | Violeta | `#7c3aed` |
| `naranja` | Naranja | `#c2410c` |
| `ambar` | Ámbar | `#b45309` |
| `rosa` | Rosa | `#be185d` |
| `turquesa` | Turquesa | `#0f766e` |
| `indigo` | Índigo | `#4338ca` |
| `pizarra` | Pizarra | `#475569` |

Sin rojo ni verde (ya significan "vencido" y "pagado"). Cada color necesita su versión para el modo oscuro. Los cuatro
primeros son los que el sistema usa hoy. Naranja y ámbar se parecen: se conservan por continuidad.
Reemplazan a `--level-*` y a las cuatro familias de `.level-pill` del CSS.

### Niveles iniciales (los inserta la migración, **en cualquier base**, también la de producción vacía)

| Orden | Nombre | Color | Era |
|---|---|---|---|
| 1 | Kids | celeste | `kids` |
| 2 | Teens A1 | violeta | `teens_a1` |
| 3 | Teens A2 | violeta | `teens_a2` |
| 4 | Adults B1 | naranja | `adults_b1` |
| 5 | Adults B2 | naranja | `adults_b2` |
| 6 | Cambridge Prep | ámbar | `cambridge_prep` |

Se conservan los colores de las familias de hoy para que nada cambie de aspecto; después se cambian desde la pantalla.
El administrador borra los que no use (en producción ninguno tiene cursos).

### Migración (el punto más delicado)

Una sola migración de Prisma, editada a mano: crea `Nivel`; inserta los seis niveles; agrega `Curso.nivelId` nulo;
lo rellena por la correspondencia de la tabla de arriba; lo pasa a obligatorio con su FK; borra `Curso.nivel` y el tipo.
**Se prueba antes de tocar datos reales** sobre (1) una base vacía y (2) una copia restaurada de la base de desarrollo
desde un respaldo de `~/respaldos-babylon`, comparando la cantidad de cursos por nivel antes y después (hoy, entre los
reales: kids 20, teens_a2 12, adults_b1 2, adults_b2 2). Aplicarla sobre la base de desarrollo real exige respaldo previo
y autorización del usuario. En producción la corre `deploy.sh` (que ya respalda antes de migrar). Volver el código atrás
después de migrar no la deshace (limitación ya conocida de las migraciones).

### API (`/api/niveles`, nuevo módulo `niveles/` con las capas habituales)

| Ruta | Quién | Qué hace |
|---|---|---|
| `GET /api/niveles` | **admin y secretario** | Lista ordenada: `{ id, nombre, color, orden, activo }`. Solo para el administrador suma `cursos` (cantidad). Profesores y familias **no** pueden pedir la lista: ven únicamente el nivel de los cursos que ya ven (ver más abajo). |
| `POST /api/niveles` | admin | `{ nombre, color }`; nace activo y al final del orden. |
| `PATCH /api/niveles/:id` | admin | `{ nombre?, color?, activo? }` (solo lo que viene). |
| `DELETE /api/niveles/:id` | admin | Solo si no tiene cursos; si no, 409 "Tiene N cursos: desactivalo en vez de borrarlo". |
| `PUT /api/niveles/orden` | admin | `{ ids }` con **todos** los ids en el orden nuevo; todo o nada; faltantes, sobrantes o repetidos → 400. |

Esquemas `.strict()`, nombre con `textoRequerido("El nombre", 40)`, color validado contra la paleta, nombre repetido → 409.
Crear, renombrar y reordenar toman un bloqueo de la tabla (`pg_advisory_xact_lock`, como el resto del proyecto) para que
dos pedidos simultáneos no dupliquen nombres ni mezclen el orden; borrar se apoya además en la FK RESTRICT (el error
`P2003` se traduce a 409).
**Cursos:** crear exige `nivelId`; un nivel desactivado **no se puede elegir** para un curso nuevo ni para cambiarlo, pero
un curso que ya lo tiene **lo conserva** y se puede editar sin tocar el nivel. `nivelId` inexistente → 400. (Mi decisión.)
**Cada respuesta que menciona un curso trae su nivel ya incluido**, como objeto `{ id, nombre, color }` (el servidor hace el cruce): así cada rol ve solo el nivel de los cursos que ya puede ver (una familia, el de los cursos de sus hijos; un profesor, el de los suyos) y **ningún profesor ni familia necesita —ni puede— pedir la lista completa**. Esto cubre `Curso` en `GET /api/cursos` (más `nivelId` al crear y editar), `GET /api/alumnos/mios`, el legajo y los reportes. En lugar de `cursoNivel` (texto) las respuestas traen `cursoNivel: { id, nombre, color } | null`. Server y client se despliegan juntos y la franja de "versión nueva" cubre las pestañas abiertas. `composicionPorNivel` (solo administración y secretaría) pasa a estar indexada por `nivelId`; `nivelesCount` sigue siendo la cantidad de niveles distintos en uso. La entidad pura `Curso` conserva solo `nivelId`; el nivel embebido lo arma la capa de respuesta (a criterio de quien construya).
**En vivo:** toda escritura publica `datos.cambiaron` con un dato nuevo `niveles`, dentro de su transacción (regla del proyecto), que llega **solo a administración y secretaría** (son quienes pueden leer la lista). Además, **renombrar o cambiar el color** de un nivel publica también `datos.cambiaron` de `cursos`/`edicion` con los ids de los cursos de ese nivel: el mecanismo existente recorta esos ids para cada profesor y cada familia (solo reciben los suyos), y así sus pantallas, que traen el nombre y el color embebidos, se actualizan solas. Crear, desactivar, borrar y reordenar no cambian lo que ven profesores y familias, así que no les avisan. El client vuelve a pedir `["niveles"]` (y, por la señal de cursos, lo que ya hacía) y arma el mensaje "quién hizo qué" como el resto.
**Ciclos bloqueados:** no aplica (los niveles no pertenecen a un ciclo); las rutas nuevas se clasifican como
`MODULOS_SIN_CICLO` en `_ciclo-bloqueado.ts`, que si no falla por "ruta sin clasificar".

### Pantalla y navegación (client)

- Menú del administrador: "Niveles" (icono `Layers`) en el grupo **Académico**, **arriba de Cursos**. Ruta `/niveles`, solo
  `admin`; título y subtítulo en `pageTitles.ts`. Los demás roles no la ven.
- `features/niveles/`: tipos, servicio, hook `useNiveles`, `NivelesPage` y `NivelModal`. La tabla muestra flechas ▲▼ para
  ordenar (un pedido por cambio, a `PUT /orden`), el nivel como `NivelPill`, la cantidad de cursos, Editar, Desactivar/Activar
  y Borrar (con confirmación; deshabilitado con explicación si tiene cursos). El modal pide nombre y color (muestras con
  nombre) y sigue la convención de teclado de los modales del proyecto.
- Componente único `NivelPill` (recibe el objeto `{ nombre, color }` que ya trae el curso, sin consultar ninguna lista): reemplaza a los `level-pill ${NIVEL_GRUPO[...]}` sueltos. Se eliminan
  `NivelCurso`, `NIVEL_LABELS` y `NIVEL_GRUPO` del client.
- Cursos (administrador): el selector de nivel usa la lista y ofrece los activos (más el actual del curso si está desactivado); el filtro "Todos los
  niveles" filtra por `nivelId` y vive en la dirección (`?nivel=`, un valor inexistente cae en "todos").
- Resumen: una barra por nivel activo **más** los desactivados que tengan alumnos, en el orden de la pantalla; las etiquetas
  largas se recortan con el nombre completo en el título. Sin alumnos inscriptos sigue diciendo "Todavía no hay alumnos
  inscriptos".

### Regla de "responsable de sí mismo" (decisión del usuario)

"Responsable de sí mismo" (`propio`) existe **para que el alumno tenga su propio acceso al sistema**; no es una regla de
cursos. **La edad no limita el ingreso a ningún curso**: un menor se inscribe en cualquier curso, con un padre, madre o
tutor como responsable. La edad solo decide **quién puede ser su propio responsable**:

- Se **elimina** la regla que dependía del nivel: "sin fecha de nacimiento, solo un curso de adultos admite responsable de
  sí mismo". Ningún nivel interviene más en esto.
- Se **mantiene** (es la única) "un menor de 18 años no puede ser responsable de sí mismo" (400 con el mensaje de hoy, en el
  campo `fechaNacimiento`).
- **Nuevo:** elegir `propio` **exige la fecha de nacimiento**; sin ella → 400 (campo `fechaNacimiento`). Con fecha, debe ser
  de 18 años o más. No hay otro límite de edad (se conserva el rango de 2 a 100 años de `fechaNacimientoSchema`).

Detalle:
- `inscribirAlumno` con `responsable.tipo = "propio"`: fecha obligatoria y mayor de edad, en el servidor.
- `asignarResponsable` a `propio`: el pedido admite una `fechaNacimiento` opcional que completa la del alumno en la misma
  transacción; si después de eso el alumno sigue sin fecha, o es menor de 18 → 400. (Mi decisión: así el modal "Cambiar
  responsable" puede pedirla cuando falta.)
- Client: la regla se aplica **también en pantalla**. La opción "propio" deja de depender del nivel del curso
  (`esAdulto` en `InscribirAlumnoPage` y `CambiarResponsableModal` pasa a depender solo de la edad): se ofrece cuando la
  fecha de nacimiento aún no se cargó o es de 18 años o más. Al elegirla, la fecha es obligatoria; si la fecha cargada es de
  un menor, la opción no se ofrece y se explica por qué. Se quitan los textos que hablan de cursos de adultos.
- Consecuencia buscada: un menor siempre tiene un adulto como responsable, así que los avisos (incluido WhatsApp) van a ese
  adulto y no al celular del menor.

## Alcance técnico que no debe olvidarse

- **27 archivos** de scripts/seed crean cursos con `nivel: "kids"` (o similar): `prisma/seed.ts`, `datos-prueba-2026.ts`,
  el importador del 2025 (`importar.ts` y los archivos por profesor) y las baterías `_*.ts`. Un ayudante común
  `scripts/_nivel.ts` con `nivelIdPorNombre(prisma, nombre)` que **busca y, si no existe, crea** (color por defecto
  `pizarra`). El importador lo usa para no romperse si el administrador renombró un nivel.
- `_3d-menores.ts` verifica hoy el caso "`propio` sin fecha solo en un curso de adultos": se reescribe. Casos nuevos: `propio` sin fecha → 400 en cualquier curso; `propio` con fecha de menor → 400; `propio` con fecha de adulto → 201 en cualquier curso (también en uno de niños); un menor con padre o tutor se inscribe en cualquier curso (201).
- Pruebas nuevas, siguiendo las convenciones del proyecto: batería por HTTP `_niveles-http.ts` (permisos por rol —lee todo
  usuario, escribe solo el administrador—, nombre repetido sin mirar mayúsculas ni tildes → 409, color inválido → 400,
  borrar con cursos → 409, reordenar todo o nada, desactivado no elegible pero conservado por su curso, señal en vivo);
  una prueba pura de la validación del orden en `server/tests/`; recorrido de navegador `pruebas/recorridos/e2e-niveles.js`
  (y su línea en `pruebas/README.md`). Lo que crean las pruebas lleva prefijo `prueba-` y se borra al terminar.
- `CLAUDE.md`: actualizar "Alta con lo mínimo" (las reglas de `propio`), el nuevo módulo y la fila de la API, y el menú.
  `docs/despliegue.md` no cambia.

## Riesgos

- La migración sobre datos reales (mitigado: ensayo sobre copia y sobre base vacía; respaldo y autorización).
- El cambio de `cursoNivel` a `cursoNivelId` toca varias pantallas a la vez; el typecheck y el lint del client lo cubren, más
  el recorrido de navegador.
- Un script de prueba que olvide el ayudante falla al crear el curso (se nota de inmediato; la batería completa lo cubre).

## Lo que queda a criterio de quien lo construya

El icono exacto, los textos de ayuda y de error, el recorte de etiquetas largas en el gráfico, el aspecto de las muestras de
color y los nombres de las clases CSS (`.level-pill.<clave>` es la propuesta).
