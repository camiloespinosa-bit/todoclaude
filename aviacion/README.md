# Aviation English (gimnasiodelcerebro.co/aviacion/)

Exámenes interactivos del libro *Express Series: English for Aviation* (Oxford University Press). Página pública sin enlace en el menú y con `noindex`.

- `index.html`: portada con tablero de salidas; cada unidad es un "vuelo" y muestra el avance guardado en el navegador del estudiante.
- `unidad-1/` y `unidad-2/`: un archivo HTML cada uno, sin dependencias. Las respuestas se guardan en `localStorage` (`u1-checkride-v2`, `u2-checkride-v1`). Si cambias las secciones, sube la versión de la clave.
- `assets/sky.css`: el cielo animado (nubes, avión, luces de pista), con los colores de CCA.
- Audio: los botones ▶ Audio enlazan a un video de YouTube que no es de Oxford. No subir el audio del CD al repositorio: tiene derechos de autor.
- Las respuestas de escucha salen de la transcripción automática de ese video; el profe debe confirmarlas con el audio.
- Unidad nueva: copiar la estructura de una unidad, añadir su fila en el tablero (`index.html`) y su clave en `data-key`.

## Resultados en Supabase (mismo proyecto que los juegos)

- **Instalación, una sola vez**: el profe ejecuta `aviacion/aviacion.sql` en Supabase → SQL Editor. Crea `avi_students`, `avi_state`, `avi_results`, cerradas con RLS; solo se usan funciones `avi_*`.
- **Códigos**: en `profe.html` (misma clave del Panel del profe de los juegos) el profe crea un código de 8 caracteres y envía el enlace `gimnasiodelcerebro.co/aviacion/?c=CODIGO`. El nombre del estudiante se guarda solo en el navegador del profe (`avi-notes`); a la base va únicamente el código.
- **Estudiante**: el código queda en su navegador (`avi-code`). Cada cambio se sube (`avi_put_state`) y al abrir una unidad se usa la copia más nueva, local o en la nube, para seguir desde otro equipo. Cada "Check section" envía el puntaje y el detalle por ítem (pregunta, respuesta, correcta) a `avi_check`; sin internet queda en cola (`avi-outbox`). El nombre escrito en "Pilot" nunca se envía.
- **Panel**: avance por unidad, último intento de cada sección con los errores, número de intentos, "lo que más falla el grupo", pausar, reactivar y borrar (borra también sus resultados).
- **Ver en vivo**: botón en cada estudiante del panel. Cada cambio del estudiante sube a Supabase con el detalle de las secciones que tiene empezadas (`state.live`, con `cur` = la sección que está trabajando) y el panel lo lee con `avi_watch` cada 4 s. Si la base se instaló antes de esta función, basta con ejecutar `aviacion/envivo.sql`.
- `assets/avi.js` reúne todo; si no hay base de datos, los exámenes funcionan igual que antes.
- Pruebas locales: `?db=http://localhost:PUERTO` (solo en localhost) apunta a un servidor falso; `window.__AVI_TEST_TOKEN` salta el login solo en localhost.
- Menores de edad: se necesita autorización de los padres para tratar sus datos (Ley 1581 de 2012).
