# Tutoriales guiados en la app — diseño

Fecha: 2026-12-14. Estado: **propuesta, sin código**. Las decisiones abiertas están al final (§10) y son de Agustín.

## 1. Qué es

Son recorridos paso a paso sobre la pantalla real. Se oscurece el resto y se ilumina el elemento del que habla cada paso (un botón, un campo, una tabla), con una burbuja de texto con "Siguiente", "Atrás" y "Salir".

Hay un tutorial por tarea y por rol. Por ejemplo, para el profesor: "Tomar asistencia".

Los pasos (qué elemento se ilumina y qué texto lleva) están **escritos en el código**. El asistente de IA nunca los inventa: solo elige uno de una lista cerrada y lo arranca.

Hay tres puertas de entrada:
1. el menú **Ayuda**, con los tutoriales del rol;
2. un **recorrido corto la primera vez** que la cuenta entra con ese rol (opcional);
3. el **asistente**, con la herramienta `mostrar_tutorial`.

## 2. Tutoriales por rol (primera tanda)

Cada tutorial tiene entre 3 y 7 pasos. Los que tienen `*` necesitan datos en pantalla, como un curso con alumnos o una cuota vencida. Si no hay datos, el paso se saltea y se explica (ver §6).

### Profesor
| id | Título | Pantalla | Pasos (resumen) |
|---|---|---|---|
| `profesor.tomar-asistencia` | Tomar asistencia | `/asistencia` | Elegir curso → elegir fecha → marcar Presente/Tarde/Ausente* → "Justificada" y motivo → Guardar asistencia → "Marcar sin clases" (cuándo usarlo) |
| `profesor.cargar-notas` | Crear una evaluación y cargar notas | `/calificaciones` | Elegir curso → "Nueva evaluación" → elegir la evaluación* → tipear notas → Guardar |
| `profesor.publicar-notas` | Publicar notas | `/calificaciones` | Estado borrador/publicada → "Publicar" (qué ve la familia y cuándo) → Notas de cierre (julio/noviembre) → "Publicar notas de cierre" |
| `profesor.observacion` | Escribir una observación | `/observaciones` | Curso → alumno → categoría (y crear una propia) → texto → Guardar |

### Secretaría
| id | Título | Pantalla | Pasos |
|---|---|---|---|
| `secretario.registrar-pago` | Registrar un pago | `/cuotas` | Pestañas Vencidas/Pendientes → "Registrar pago" → buscar alumno → elegir cuotas* → método y fecha → Cobrar |
| `secretario.inscribir-alumno` | Inscribir un alumno | `/alumnos/nuevo` | Datos mínimos → curso → responsable existente/nuevo/propio → aviso de ficha parecida → Inscribir |
| `secretario.legajo` | Revisar un legajo | `/alumnos` | Buscador → filtros (cuota, documentación, datos incompletos) → abrir legajo* → pestañas |
| `secretario.chats` | Responder a una familia | `/chats` | Lista con no leídos → abrir conversación → escribir → corregir o eliminar (15 min) |

### Administración
Administración tiene, además, los cuatro de secretaría.

| id | Título | Pantalla | Pasos |
|---|---|---|---|
| `admin.configurar-cuota` | Configurar la cuota | `/configuracion` | "Cuota mensual" → valor → día de vencimiento → Guardar (rige para las que se generen después) |
| `admin.crear-usuario` | Crear un usuario | `/usuarios` | Pestañas Cuentas / Sin cuenta → "Crear usuario" → roles → ficha existente o nueva → contraseña |
| `admin.calendario` | Cargar feriados y receso | `/configuracion` | Inicio y fin del ciclo → agregar pausa → tipo (feriado/receso) |
| `admin.automatizaciones` | Avisos automáticos | `/configuracion` | Tarjeta de regla → interruptor y número → aviso por WhatsApp → historial |

### Familia
Los textos cambian según el modo del panel: `hijos`, `propio` o `mixto`, con el mismo `modoDelPanel` que ya usan los menús.

| id | Título | Pantalla | Pasos |
|---|---|---|---|
| `padre.ver-cuotas` | Ver las cuotas | `/mis-hijos/cuotas` | Selector de hijo (si hay más de uno) → estado de cada cuota → vencimiento y monto → descuento por hermanos |
| `padre.ver-notas` | Ver las notas | `/mis-hijos/calificaciones` | Selector de hijo → evaluaciones publicadas → nota de cierre → selector "Año" (si hay más de un año) |
| `padre.escribir-administracion` | Escribirle a la administración | `/chat` | Caja de texto → Enviar → "Visto" → corregir o eliminar en 15 min |
| `padre.datos-personales` | Revisar los datos | `/mis-hijos/datos` | Qué se ve → "Sin cargar" → cómo pedir una corrección |

### Recorrido de bienvenida (uno por rol, 4 o 5 pasos)
Recorre el menú lateral, la campana, el botón "Asistente", "Ayuda" y "Mi cuenta". Va en `bienvenida.<rol>`.

## 3. Dónde vive cada cosa

La organización sigue el criterio feature-first. Lo nuevo va en `client/src/features/tutoriales/`:

- `catalogo.ts`: la lista cerrada. Cada entrada es `{ id, rol[], titulo, descripcion, ruta, pasos: Paso[] }` y cada `Paso` es `{ tour: "asistencia.guardar", titulo, texto, lado?, siNoEsta?: "saltear" | "explicar" }`.
  - El texto es fijo y en castellano, con el mismo tono que el resto de la app.
  - Las variantes por modo del panel, si hacen falta, son `texto: { hijos, propio, mixto }`.
- `useTutorial.ts`: arranca el recorrido sobre la librería (§7). Primero navega a `ruta` pasando por el router, así `ProteccionSinGuardar` pregunta si hay cambios sin guardar, igual que `navegar_a`. Después espera a que la pantalla cargue y abre el primer paso.
- `AyudaMenu.tsx`: botón "Ayuda" en la barra superior, al lado de "Asistente". Abre la lista de tutoriales del rol activo con título, descripción y duración aproximada.
- Elementos marcados con `data-tour="<pantalla>.<elemento>"` en los componentes reales. Por ejemplo, `data-tour="asistencia.guardar"` en el botón "Guardar asistencia".
  - Nunca se apunta por clase CSS ni por texto: un cambio de estilo no debe romper un tutorial.

En el server no hay nada nuevo, salvo dos cosas:
- la herramienta del asistente (§5);
- si se elige guardar en la base, el registro de "ya lo vio" (§4).

## 4. Recorrido de bienvenida: cuándo se muestra

Se muestra al entrar por primera vez con ese rol: una cuenta con dos roles ve dos bienvenidas, una por rol. Se puede cerrar con "Ahora no" y repetirlo desde Ayuda.

Hay dos opciones para recordar que ya se vio (decisión en §10):

| | A. En el navegador (`localStorage`, clave por cuenta y rol) | B. En la base (`TutorialVisto { usuarioId, rol, tutorialId, vistoEn }`) |
|---|---|---|
| Esfuerzo | Mínimo; nada en el server | Tabla, migración, `GET`/`POST /api/tutoriales/vistos`, `datos.cambiaron` |
| Otra compu o el celular | Lo vuelve a mostrar | Lo recuerda en todos lados |
| Sirve para algo más | No | Sí: saber qué tutoriales se usan, y que el asistente diga "ese ya lo viste" |

**Recomiendo la A para empezar.** Si la bienvenida repetida molesta, se pasa a la B sin cambiar nada más.

## 5. Integración con el asistente

La herramienta nueva es `mostrar_tutorial`. Es para todos los roles y **solo en la web**: por WhatsApp no hay pantalla.

- Parámetro `tutorial`, un enum con **solo los ids del rol que pregunta**. Usa el mismo mecanismo que `navegar_a`: `Herramienta.parametros` como función del contexto. Cada id lleva una descripción de una línea para que el modelo elija bien: "tomar asistencia: marcar presentes, ausentes y justificar".
- La herramienta le devuelve al modelo solo `{ listo: true }`, y la acción viaja aparte, como con `navigate`: `acciones: [{ type: "tutorial", id }]`. **El modelo nunca ve los pasos ni las rutas.**
- El cliente tiene la lista blanca de ids por rol en el mismo catálogo. Una prueba compara los ids del server con los del cliente, igual que `agente-rutas.test.ts`. Un id que no está en la lista del rol del cliente no hace nada.
- El prompt suma una línea: si preguntan *cómo se hace* algo que está en la lista, se ofrece el tutorial: "Te muestro cómo, paso a paso". Si preguntan *dónde está* algo, se sigue usando `navegar_a`.
- Si la respuesta trae las dos acciones, gana el tutorial, porque ya navega solo.
- Al arrancar el tutorial, el panel del asistente se cierra (en el celular ya se cierra al navegar), porque taparía lo que se ilumina.
- El verificador y el control de calidad no cambian: el texto que acompaña ("Te muestro cómo se toma asistencia") no lleva datos.

## 6. Pasos que dependen de datos

Algunos pasos apuntan a algo que puede no estar: una cuota que elegir, un alumno en la nómina, una evaluación creada. Para cada uno, el catálogo dice qué hacer:

- `saltear`: si el elemento no aparece en 3 s, se pasa al siguiente;
- `explicar`: se muestra la burbuja centrada, sin iluminar nada, con un texto alternativo: "Cuando tengas una evaluación creada, acá vas a ver sus notas".

Los tutoriales **nunca crean ni modifican datos**: solo iluminan y explican. Apretar el botón iluminado es opcional. El tutorial no guarda nada por la persona, así no puede haber un cobro o una nota cargados "por el tutorial".

## 7. Librería

Revisé las dos candidatas en sus repositorios y en npm el 2026-12-14:

| | **driver.js 1.14.0** | **react-joyride 3.2.0** |
|---|---|---|
| Licencia | MIT | MIT |
| Peso | 47 KB min / **15,2 KB gzip** | 75 KB min / 25,6 KB gzip |
| Dependencias | **0** | 10 (entre ellas floating-ui) |
| Última versión | 2026-11-13 (varias en oct–nov) | 2026-07-09 |
| React | Agnóstica: hace falta un envoltorio chico (`useTutorial`) | Nativa; peer React 16.8–19 |
| Interés / issues abiertos | 27,4 k estrellas, 2 abiertos | 7,9 k estrellas |
| Lo que trae | Recorte del resto de la pantalla, desplazamiento hasta el elemento, sigue al elemento en paneles con scroll, accesibilidad (teclado, foco, lector de pantalla) | Spotlight SVG, componentes React para la burbuja |
| Celular | **No está documentado** | **No está documentado** |

**Recomiendo driver.js**: pesa la mitad, no suma dependencias (importa en un VPS de 1 GB y para la cadena de suministro), tiene mantenimiento activo y es MIT. El envoltorio React son unas decenas de líneas.

Lo que hay que **probar antes de decidir**:
1. El comportamiento en un celular de 390 px. En el celular el menú lateral está dentro de un cajón cerrado, así que un paso que apunte al menú tiene que abrirlo o tener otro elemento para pantallas chicas (`tour` por tamaño de pantalla).
2. Que la burbuja no quede tapada por el teclado del celular en los pasos con campos de texto.
3. Que conviva con el `Modal` propio: foco atrapado y Esc. Por ejemplo, el paso "elegir cuotas" ilumina algo **dentro** del modal de cobro.

Se puede hacer como una prueba corta de una tarde, sin integrarla, antes de comprometerse.

## 8. Pruebas

1. **Pura** (`pnpm test`):
   - cada paso del catálogo tiene un `data-tour` que existe en el código del cliente (se busca el texto `data-tour="x"` en `client/src`);
   - no hay ids repetidos;
   - cada tutorial tiene al menos un rol;
   - los ids del enum del asistente coinciden con los del catálogo para cada rol.
2. **Recorrido de navegador** (`pruebas/recorridos/e2e-tutoriales.js`, sobre el mundo de prueba):
   - para cada tutorial de cada rol, lo abre desde Ayuda y avanza paso a paso;
   - comprueba que cada elemento que debe iluminarse **está visible** en pantalla, o que el paso se salteó o se explicó como dice el catálogo;
   - lo hace en 1366 px y en 390 px.
   Así, un cambio de pantalla que rompe un tutorial hace fallar la batería.
3. **Asistente**: casos en `_agente`, con el modelo simulado:
   - "¿cómo tomo asistencia?" del profesor → acción `tutorial` con su id;
   - un id de otro rol → `denegado`;
   - por WhatsApp la herramienta no se ofrece.

## 9. Costo en tokens

- **Fijo por pregunta en la web**: la definición de la herramienta viaja en cada llamada al modelo. Con 3 a 8 ids y una línea por id son **unos 80 a 130 tokens por llamada**. La comparación medida: `navegar_a` y `abrir_legajo` juntas sumaron ~150. Hoy una llamada ronda los 1.000 a 1.400 tokens según el rol, así que esto es un **+6 a 10 %** en todas las preguntas web, se use o no.
- **Cuando se usa**: es una pregunta con herramienta como cualquier otra. Son dos llamadas (~3.000 tokens, lo que ya reserva el presupuesto) y el resultado es `{ listo: true }`, unos 5 tokens.
- **WhatsApp**: costo cero, porque no se ofrece.
- **Alternativa más barata**: sumar el tutorial como un parámetro opcional de `navegar_a` (`destino` + `tutorial?`) en vez de una herramienta aparte. Se ahorran ~40 tokens de la definición, pero el modelo tiene que elegir dos cosas en una sola herramienta, y con los modelos chicos de la cadena eso suele salir peor. **Recomiendo la herramienta aparte** y medir con `agente-medir-tokens.ts`. Si el presupuesto aprieta, se pasa a la otra.
- **El menú Ayuda y la bienvenida no usan el modelo**: costo cero.

## 10. Decisiones para Agustín

1. ¿La lista de tutoriales de §2 está bien, o sacás o sumás alguno?
2. ¿Se recuerda la bienvenida en el navegador (A) o en la base (B)?
3. ¿Querés el recorrido de bienvenida, o solo el menú Ayuda y el asistente?
4. ¿driver.js, después de la prueba corta en el celular?
5. ¿`mostrar_tutorial` como herramienta aparte (recomendado) o como parámetro de `navegar_a`?
6. ¿Va antes o después de la Fase 4 (WhatsApp)? No depende de ella.
