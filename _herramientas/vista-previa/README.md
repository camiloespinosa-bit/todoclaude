# Vista previa con Oki

Regla (Camilo, 17 dic 2026): todo enlace del sitio que se comparta por WhatsApp o redes muestra a Oki.

- `aplicar.py`: pone favicon y etiquetas `og:*` en todas las páginas. Córrelo al crear o mover una página. Con `--revisar` solo lista lo que falta.
- `generar_imagenes.py`: crea `assets/img/og/og-oki.png` (general), `og-familias.png`, `og-equipo.png` y `og-oki-colegios.png`, más `favicon.ico` y el ícono de Apple.

WhatsApp guarda en memoria la vista previa de un enlace ya compartido. Para ver la nueva, comparte el enlace con `?v=2` al final.
