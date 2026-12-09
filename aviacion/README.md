# Aviation English (gimnasiodelcerebro.co/aviacion/)

Exámenes interactivos del libro *Express Series: English for Aviation* (Oxford University Press). Página pública sin enlace en el menú y con `noindex`.

- `index.html`: portada con tablero de salidas; cada unidad es un "vuelo" y muestra el avance guardado en el navegador del estudiante.
- `unidad-1/` y `unidad-2/`: un archivo HTML cada uno, sin dependencias. Las respuestas se guardan en `localStorage` (`u1-checkride-v2`, `u2-checkride-v1`). Si cambias las secciones, sube la versión de la clave.
- `assets/sky.css`: el cielo animado (nubes, avión, luces de pista), con los colores de CCA.
- Audio: los botones ▶ Audio enlazan a un video de YouTube que no es de Oxford. No subir el audio del CD al repositorio: tiene derechos de autor.
- Las respuestas de escucha salen de la transcripción automática de ese video; el profe debe confirmarlas con el audio.
- Unidad nueva: copiar la estructura de una unidad, añadir su fila en el tablero (`index.html`) y su clave en `data-key`.
