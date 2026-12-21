# Panel del docente (`/profe/`)

El ciclo diario de los programas individualizados, sin que los docentes entren al Drive:

1. El profe entra a `gimnasiodelcerebro.co/profe/` con su cuenta de Google y ve solo a sus niños.
2. Abre la clase del día (los PDF que preparó la tarea programada) y la da.
3. Al terminar, toma la foto del registro con el botón naranja. La foto llega sola a la carpeta del
   buzón de ese niño en el Drive, con el nombre `Clase N · Registro · fecha.jpg`.
4. La tarea programada "Borrador de la clase siguiente" revisa el buzón cada hora, ordena la foto y
   prepara la clase siguiente en la carpeta Clases del niño.
5. Cada 15 minutos el panel copia de esa carpeta las dos clases más recientes. El profe las ve sin
   que nadie tenga que aprobarlas.
6. El profe puede dejar sugerencias sobre la clase. Administración las lee en el panel administrativo (`/admin/`), pestaña **Carpetas y profes**.
7. La misma tarea deja actividades para la casa (hoja para imprimir, actividad en familia) en la
   subcarpeta **"Para casa"** de la carpeta Clases del niño, con nombres como
   `Para casa · Clase 8 · Hoja para imprimir · <tema>.pdf`. La función `clases` las copia cada
   15 minutos a la pestaña "Para casa" de la app de la familia (migración 033), agrupadas por clase.
   Un PDF sin número de clase (por ejemplo, un plan de vacaciones) sale arriba como "Plan especial".
   La tarea completa de a poco las clases anteriores que no tengan Para casa. Llegan sin
   aprobación (decisión de Camilo, 17 dic 2026); si algún día se quiere aprobar antes:
   `select adm_casa_aprobar(true)` y publicar con `adm_casa_publicar`.

Nunca se escriben aquí nombres ni datos de los niños: este repositorio es público. Quién es quién y
qué carpetas tiene cada uno se guarda en Supabase desde el panel administrativo (`/admin/`), pestaña
**Carpetas y profes**. Los docentes nunca tocan el Drive ni esa pantalla (decisión de Camilo,
21 dic 2026: administración les entrega el panel ya listo). Antes estaba en `/profe/` > Organizar.

## Piezas

| Archivo | Qué hace |
|---|---|
| `profe/index.html`, `profe.js`, `profe.css` | La página. Usa `../mi-gimnasio/sesion.js` para entrar con Google. |
| `supabase/migrations/027_panel_docente.sql` | Niños por docente, carpetas de Drive por niño, fotos, clases copiadas y sugerencias. Bucket privado `clases`. |
| `supabase/functions/clases/index.ts` | La única pieza que habla con Google Drive: sube la foto al buzón, copia los PDF y da enlaces temporales (10 min). |
| `supabase/migrations/033_para_casa.sql` | Actividades "Para casa" por niño (`casa_actividades`), lo que ve la familia y quién puede abrir cada PDF. |
| `supabase/setup/panel_docente.sql` | Tarea de cada 15 minutos que llama a la función con `sincronizar_todo`. |

## Quién puede qué

| Acción | Administración | Docente asignado | Otro docente | Familia |
|---|---|---|---|---|
| Ver al niño, sus clases y fotos | Sí | Sí | No | No |
| Subir la foto del registro | Sí | Sí | No | No |
| Dejar sugerencias | Sí | Sí | No | No |
| Unir carpetas, asignar docentes, leer todas las sugerencias | Sí | No | No | No |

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
7. Entrar al panel administrativo (`/admin/`) > **Carpetas y profes**: pegar los enlaces de las
   carpetas Buzón y Clases de cada niño y marcar su docente. Para un registro nuevo de una familia,
   **Registros nuevos > Elegir profe** hace lo mismo en un paso (profe y, si se quiere, carpetas).
   La cuenta del docente se crea antes en **Fichas y cuentas**.
