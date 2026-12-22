# Panel del docente (`/profe/`)

El ciclo diario de los programas individualizados, sin que los docentes entren al Drive:

1. El profe entra a `gimnasiodelcerebro.co/profe/` con su cuenta de Google y ve solo a sus niños.
2. Abre la clase del día (los PDF que preparó la tarea programada) y la da.
3. Al terminar, arma el **reporte de la clase**: toma una foto por cada hoja (o elige varias de la
   galería) y, si quiere, agrega una nota de voz. Nada sale hasta tocar **Enviar reporte**; entonces
   todo se sube seguido, con `hoja 1 de 3` en el nombre de cada foto (pedido de Camilo, 21 dic 2026).
   Si algo falla a mitad, lo que falta se queda en el panel para reintentar. Antes era una foto a la vez.
   Cada foto llega sola a la carpeta del buzón de ese niño en el Drive, con el nombre
   `Clase N · Registro · fecha · hoja 1 de 3.jpg`.
4. La tarea programada "Borrador de la clase siguiente" revisa el buzón cada hora, ordena la foto y
   prepara la clase siguiente en la carpeta Clases del niño.
5. Cada 15 minutos el panel copia de esa carpeta las dos clases más recientes. El profe las ve sin
   que nadie tenga que aprobarlas.
3b. Si quiere contar más de lo que cabe en la hoja, graba una **nota de voz** (máximo 5 minutos)
   con el botón "Grabar nota de voz". Llega al mismo buzón (`Clase N · Nota de voz · fecha.webm`) y
   se transcribe sola: al lado queda `Clase N · Nota de voz (texto) · fecha.txt`, que la tarea lee
   al preparar la clase siguiente. El profe ve lo que quedó escrito en su panel. Transcribe
   `gpt-4o-mini-transcribe` de OpenAI con la clave `OPENAI_API_KEY` (migración 035, pedido de
   Camilo el 21 dic 2026). Cuando el audio y el texto ya están en Drive, el audio se borra del
   bucket. Si Drive o la transcripción fallan, se reintenta cada 15 minutos durante 7 días.
   Videos: todavía no, hasta que el abogado confirme que la autorización cubre grabaciones.
6. El profe puede dejar sugerencias sobre la clase. Administración las lee en el panel administrativo (`/admin/`), pestaña **Inicio** (Sugerencias de los profes).
7. La misma tarea deja actividades para la casa (hoja para imprimir, actividad en familia) en la
   subcarpeta **"Para casa"** de la carpeta Clases del niño, con nombres como
   `Para casa · Clase 8 · Hoja para imprimir · <tema>.pdf`. La función `clases` las copia cada
   15 minutos a la pestaña "Para casa" de la app de la familia (migración 033), agrupadas por clase.
   Un PDF sin número de clase (por ejemplo, un plan de vacaciones) sale arriba como "Plan especial".
   La tarea completa de a poco las clases anteriores que no tengan Para casa. Llegan sin
   aprobación (decisión de Camilo, 17 dic 2026); si algún día se quiere aprobar antes:
   `select adm_casa_aprobar(true)` y publicar con `adm_casa_publicar`.
8. Refuerzo clase por clase (migración 036, pedido por Camilo el 21 dic 2026). La hoja de registro
   trae cada objetivo de la clase con tres casillas (Lo logró / En proceso / Aún no). La tarea lee la
   foto y deja en "Para casa" un archivo de texto por clase, `Para casa · Clase 7 · Objetivos.txt`:

       logrado | Leer sílabas con m
       proceso | Leer sílabas con p
       aun_no | Escribir su nombre sin modelo
       actividad | Sílabas pa, pe, pi, po, pu | Leer sílabas con p

   Las actividades se hacen solo para lo que quedó en proceso o aún no; la línea `actividad` dice qué
   objetivo refuerza cada PDF (por su tema corto). La función `clases` lo copia a `casa_objetivos` y
   a `casa_actividades.objetivo`. La familia ve en Para casa "En clase trabajamos", "Refuerza: …" y
   la vista **Recorrido** (cada objetivo: clase → casa → clase siguiente). El profe corrige en
   `/profe/` lo que el agente leyó mal (tarjeta "Lo que leyó el agente"): lo que corrige el profe no se
   vuelve a pisar y la función lo escribe de vuelta en el archivo (`# Corregido por el profe ...`)
   para que la tarea lo tenga en cuenta al preparar la clase siguiente.

Nunca se escriben aquí nombres ni datos de los niños: este repositorio es público. Quién es quién y
qué carpetas tiene cada uno se guarda en Supabase desde el panel administrativo (`/admin/`), pestaña
la **ficha de cada niño** (pestaña Niños; antes "Carpetas y profes"). Los docentes nunca tocan el Drive ni esa pantalla (decisión de Camilo,
21 dic 2026: administración les entrega el panel ya listo). Antes estaba en `/profe/` > Organizar.

## Piezas

| Archivo | Qué hace |
|---|---|
| `profe/index.html`, `profe.js`, `profe.css` | La página. Usa `../mi-gimnasio/sesion.js` para entrar con Google. |
| `supabase/migrations/027_panel_docente.sql` | Niños por docente, carpetas de Drive por niño, fotos, clases copiadas y sugerencias. Bucket privado `clases`. |
| `supabase/functions/clases/index.ts` | La única pieza que habla con Google Drive: sube la foto al buzón, copia los PDF y da enlaces temporales (10 min). |
| `supabase/migrations/033_para_casa.sql` | Actividades "Para casa" por niño (`casa_actividades`), lo que ve la familia y quién puede abrir cada PDF. |
| `supabase/migrations/035_notas_de_voz.sql` | Notas de voz del profe (`pd_notas`) con su transcripción; `pd_estudiante` ahora también las entrega. |
| `supabase/migrations/036_para_casa_objetivos.sql` | Objetivos de cada clase y cómo quedaron (`casa_objetivos`), qué refuerza cada actividad, y la corrección del profe. |
| `supabase/migrations/045_conteo_real_y_reemplazos.sql` | Conteo real: `pd_progreso` (ciclo actual, clase en que va y total de clases de todos los ciclos, contado por la función `clases` en la carpeta Clases cada 15 min; una clase = un número dentro de un ciclo, con uno o varios PDF). La clase actual cuenta como dada cuando llega su reporte después de prepararse. Profe de reemplazo: el docente de una clase que no es profe fijo del niño lo ve en `/profe/` con la etiqueta "Reemplazo" el día antes y el día de la clase (`pd_reemplazo`, `pd_puede_clase`): abre la clase preparada y sube el reporte, sin ver sugerencias, objetivos, línea base ni lo que subieron otros profes. No toca `pd_docente_estudiantes`, así que la 044 no lo toma como profe fijo. Requiere redesplegar `clases`. |
| `supabase/migrations/041_etapa_al_pegar_linea_base.sql` | Al pegar la carpeta Línea base de un niño sin clases, /admin/ pregunta si empieza su línea base o ya la hizo (`p_entrar`). Las carpetas se ponen solo en la ficha del niño (pestaña Niños): "Elegir profe" ya no las pide y lleva a esa ficha. |
| Función `clases`, acción `carpetas_info` | Solo administración: nombre real de cada carpeta de Drive y de la que la contiene. /admin/ lo muestra debajo de cada casilla ("📁 Línea base · dentro de …") y avisa si Drive no la encuentra, si es un archivo o si está en la papelera. |
| `supabase/migrations/040_carpetas_sin_repetir.sql` | El mismo enlace de Drive no puede quedar en dos casillas (ni del mismo niño ni de otro): CARPETA_REPETIDA. /admin/ avisa antes de guardar en qué niño y casilla está. Termina con la lista de enlaces que hoy ya están repetidos. |
| `supabase/migrations/039_linea_base_sin_cruces.sql` | Un niño con clases no puede quedar en línea base: quita esas marcas (sin tocar clases ni reportes), `adm_linea_base` responde TIENE_CLASES y `adm_pd_resumen` dice cuántas clases tiene cada niño. Termina con una tabla de revisión. |
| `supabase/migrations/038_linea_base_automatica.sql` | Un niño sin clases entra solo a la línea base (4 sesiones) al pegar su carpeta Línea base; los que ya tienen clases no se tocan. `pd_lineas_base` devuelve qué sesiones ya tienen reporte. |
| `supabase/migrations/037_linea_base.sql` | La línea base como etapa propia (`pd_linea_base`): carpeta Línea base de cada niño, sesiones previstas, "Terminé", aprobación del plan y profe del ciclo. |
| `supabase/setup/panel_docente.sql` | Tarea de cada 15 minutos que llama a la función con `sincronizar_todo`. |

## Quién puede qué

| Acción | Administración | Docente asignado | Otro docente | Familia |
|---|---|---|---|---|
| Ver al niño, sus clases y fotos | Sí | Sí | No | No |
| Subir la foto del registro | Sí | Sí | No | No |
| Dejar sugerencias | Sí | Sí | No | No |
| Unir carpetas, asignar docentes, leer todas las sugerencias | Sí | No | No | No |
| Tocar "Terminé la línea base" | Sí | Sí | No | No |
| Poner en línea base, aprobar el plan y elegir el profe del ciclo | Sí | No | No | No |

## La línea base (desde el 21 dic 2026)

Desde el 22 dic (038): pegar la carpeta Línea base de un niño **sin clases** lo deja en línea base con 4 sesiones, sin otro paso. Desde el 22 dic (039), el inicio de `/profe/` tiene un solo botón "Línea base" que abre el listado de los niños a los que ese profe les hace la línea base; debajo, "Mis clases". Un niño sin etapa ya no dice "Todavía no hay clases aquí", sino "Aún no empieza".

Antes del ciclo de clases, el niño hace su línea base (4 sesiones por defecto). Mientras tanto no hay
clases diseñadas, así que el panel muestra la etapa en vez de "Buscar clases nuevas".

1. Administración une la carpeta **Línea base** de Drive del niño (tercer enlace, junto al Buzón y
   Clases) y lo pone en línea base en `/admin/` > Niños > su ficha.
2. El profe ve "Línea base · Sesión N de 4" y sube el reporte de cada sesión como siempre. Llega
   DIRECTO a la carpeta Línea base del niño (nunca al buzón, decisión de Camilo) como
   `Línea base · Sesión N · Registro · <fecha>` (y la nota de voz igual). No se arma ninguna clase.
   Si falta esa carpeta, no se envía nada y el profe ve el aviso.
3. En la última sesión el profe toca **Terminé la línea base** (o administración lo hace por él). La
   función deja en la carpeta Línea base `Línea base · Terminada por el profe · <fecha>.txt` y la tarea prepara los
   borradores del informe para la familia (Informes) y del plan del niño (Línea base). Camilo los
   revisa y corrige en Drive. El informe lo envía la empresa, nunca el profe.
4. Administración elige el profe del ciclo (puede ser otro: el niño queda solo con ese profe) y toca
   **Aprobar plan y empezar clases**. La función deja en la misma carpeta `Línea base · Plan aprobado por administración ·
   <fecha>.txt` y la tarea prepara la Clase 1 con el plan como currículo. Desde ahí, el ciclo de siempre.

Si un aviso no llega a Drive, la función lo reintenta en la sincronización de cada 15 minutos.
Las sesiones a las que el niño no vino salen como "sin reporte" (cuentan igual, regla de las 4 horas).

## Cómo se reconoce el número de la clase

Por el nombre del PDF en la carpeta Clases: `Clase 8 · Guía`, `<nombre> · Clase 12 · ...`,
`... · Sesión 5 · ...`, `Ciclo2_Sesion3_..._Materiales`. Si el nombre trae `Ciclo N`, solo cuenta el
ciclo más reciente. Un PDF sin número no aparece en el panel.

## Puesta en marcha (una sola vez)

1. Supabase > SQL Editor: correr `027_panel_docente.sql`.
2. Google Cloud (el mismo proyecto de las reservas): activar **Google Drive API** y sacar en
   OAuth Playground un refresh token nuevo con el permiso `https://www.googleapis.com/auth/drive`.
3. Supabase > Edge Functions > Secrets: `GOOGLE_DRIVE_CLIENT_ID`, `GOOGLE_DRIVE_CLIENT_SECRET` y
   `GOOGLE_DRIVE_REFRESH_TOKEN` (del cliente con el que se sacó el permiso de Drive; si es el mismo
   del calendario, bastan `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`), y `TAREAS_CLAVE` si no está.
4. Supabase > Edge Functions: crear la función `clases` con `supabase/functions/clases/index.ts` y
   desactivar **Verify JWT** (la función revisa la sesión ella misma).
5. Supabase > Authentication > URL Configuration > Redirect URLs: agregar
   `https://gimnasiodelcerebro.co/profe/`.
6. SQL Editor: correr `supabase/setup/panel_docente.sql`.
6b. Notas de voz: correr `supabase/migrations/035_notas_de_voz.sql`, agregar el secreto
   `OPENAI_API_KEY` (cuenta de pago en platform.openai.com) y volver a desplegar la función `clases`.
7. Entrar al panel administrativo (`/admin/`) > **Niños** > ficha del niño: pegar los enlaces de las
   carpetas Buzón y Clases de cada niño y marcar su docente. Para un registro nuevo de una familia,
   **Registros nuevos > Elegir profe** hace lo mismo en un paso (profe y, si se quiere, carpetas).
   La cuenta del docente se crea antes en **Equipo**.
