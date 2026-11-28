# Contexto: juegos de inglés y laboratorios (léeme primero)

Este archivo resume lo que ya existe, cómo se trabaja y hacia dónde va el proyecto, para que un chat nuevo no empiece de cero. Es público (está en el sitio web): no pongas aquí claves, tokens ni datos personales.

## 1. Visión
- Hoy: videojuegos 3D de inglés para una clase privada de dos niños (Jero y Luciana, nivel A1+ → A2), un bloque del curso por juego, más un laboratorio en vivo para dos estudiantes adultas (Paula y Luisa).
- Mañana: ofrecerlo a colegios, de primero a once, y a otras materias (biología, matemáticas, química). El profesor dicta su clase normal y el juego sirve de apoyo en casa; el panel le da un reporte automático.
- Principios de aprendizaje con buena evidencia que queremos usar (verificar las fuentes antes de citarlas en una propuesta):
  - Repetición espaciada (práctica distribuida). Fuente: Cepeda y colegas, 2006, *Psychological Bulletin*.
  - Práctica de recuperación (recordar, no releer). Fuente: Roediger y Karpicke, 2006, *Psychological Science*.
  - Retroalimentación inmediata, intercalar temas y producción oral.
- Ideas por aterrizar (no hechas): entrar a casas y edificios (interiores con retos), versiones por edad (primaria baja con más voz y dibujos; bachillerato con estética menos infantil), repaso espaciado automático de los retos fallados, reporte por tema para el profesor.

## 2. Juegos de los niños (gimnasiodelcerebro.co/juegos/)
| Bloque | Página | Mundos |
|---|---|---|
| 1 · Me and My World | `me-town.html` | Hello Park, Describe It Town, My Day Street |
| 2 · My World Around Me | `my-world.html` | My House, My Neighborhood, Compare City |
| 3 · My Stories | `my-stories.html` | Yesterday Town, Detective City, Story Street |
| 4 · The World is Mine | `time-travel.html` | Pasado, presente, futuro y final |
| 5 · Conectores (lo visto en clase: but, so, because, however, although) | `connect-city.html` | Because & So Bridge, But & However Hill, Connect Stage + graduación |
| 5 · I Am Ready completo (para otro curso) | `beta/i-am-ready.html` (beta) | Connect City, Pro Talk Plaza, Grand Finale Stage |

- Mecánicas del motor (tipos de reto): stones (pisar la respuesta), zones (correr a la zona), ladder (pista que se dice en voz alta), order (ordenar una historia), collect (recoger objetos con First/Then/Finally), interview (escoger pregunta, decirla en voz alta, oír la respuesta), opinion, talk (escenario con estrellas del profe), places / follow / guide (direcciones en el pueblo), carry (llevar objetos dentro de la casa), actions, stations, portal.
- Los personajes hablan con la voz en inglés del navegador (🔊 para repetir). No hay reconocimiento de voz: lo que dice el niño lo califica el profe con estrellas.
- Medidor de voz: en la pista, las estaciones, las preguntas de las entrevistas y las opiniones, el juego espera a que el niño hable (una barra se llena mientras suena su voz). Solo mide el volumen en el momento: no graba ni envía nada y no entiende palabras. Sin micrófono vuelve al conteo; Enter/OK no lo saltan (el profe sí, con K, y el modo prueba). Si el micrófono no oye nada en 20 s, sigue y lo anota.
- Cámara: árboles, casas y el molino entre la cámara y el niño se vuelven transparentes; no hay árboles en las zonas de los retos.
- My Look: vestidor con tienda. Cristales = dinero (+1 por cristal recogido, +2 por acierto, +5 por estrella del profe, +10 por mundo, regalo de graduación en el Bloque 5). Cada objeto tiene estilos y colores (gratis); solo se paga el objeto.
- En línea: código de clase o enlace firmado por el profe. Vista del profe en vivo, los niños se ven en el mismo mundo y se saludan (👋). Salir, continuar y reiniciar.
- Base de datos (Supabase, mismo proyecto de /reservas): historial de partidas, cofre de cristales por niño, notas de prueba. No se guardan nombres (0 = Jero, 1 = Luciana).
- Panel del profe: `juegos/profe.html` (crear códigos y enlaces, ver en vivo, historial, CSV, informe para padres, probar juegos, notas de prueba).
- Modo prueba (`?prueba=1`, necesita la clave del profe en el dispositivo): partida y cristales aparte, 🧭 saltar a cualquier reto, 📝 dejar notas. Las notas abiertas se leen con la función `saga_notes_open`.
- Beta: los juegos nuevos salen primero en `juegos/beta/`; pasan a `juegos/` cuando el profe dice "pásalo a los niños".

## 3. Código y cómo se publica
- El código fuente NO está en `main` (main es el sitio web). Está en la rama `claude/install-claude-council-skill-gkkqke`, carpeta `clases-ingles/s24-time-travel-stage/`:
  - `src/engine.js` (motor), `src/games/b1.js` … `b5.js` y `b5c.js` (Connect City) (contenido de cada bloque), `src/looks.js` (My Look), `src/admin.js` (panel), `src/pass.js` (firmas), `src/db.js`, `supabase/saga.sql` y `supabase/notas.sql`.
  - Compilar: `npm install` y `node build.mjs` (escribe `juegos/*.html`). Beta: `BETA=1 node build.mjs b5` (solo escribe en `juegos/beta/`). Ojo: `node build.mjs` también escribe `juegos/i-am-ready.html`; ese archivo no se publica mientras el Bloque 5 completo siga en beta.
  - Pruebas: `test/verify_b1.mjs` (Me Town), `test/verify.mjs` (Time Travel), `test/verify_mates.mjs` (dos niños en línea). Necesitan la clave del profe en `PROFE_KEY` para la parte del profe; sin ella, usar una compilación de prueba con una clave temporal (nunca publicarla).
- Publicar: rama nueva desde el `main` más reciente, copiar SOLO los archivos de los juegos que cambiaron (`juegos/me-town.html`, `my-world.html`, `my-stories.html`, `time-travel.html`, `connect-city.html`, `profe.html`, `beta/...`), abrir PR, el profe hace el merge y luego se verifica en GitHub.
- Clave del profe: la de ahora empieza con `PUB = "BNW1yN2F..."` en `src/pass.js`, y su huella en Supabase empieza con `311384da...`. Cualquier otro valor es de la clave anterior, que ya no sirve: antes de compilar, comprobar que `pass.js` tiene el valor de arriba. La clave misma nunca va al repositorio.
- No tocar ni sobrescribir: `juegos/lab.html`, `juegos/lab-data.js`, `juegos/progreso.html`, `juegos/what-if.html`, y conservar el enlace "English Lab" en `juegos/index.html`.

## 4. Laboratorio de adultos (English Lab)
- `juegos/lab.html` (clase en vivo 1 a 1) y `juegos/progreso.html` (progreso de cada estudiante, solo lectura). Contenido en `juegos/lab-data.js`; base de datos con `clases-ingles/laboratorio-adultos/lab.sql`.
- Paula (B1 → B2) y Luisa (A1 → A2), 12 unidades cada una, 11 juegos de clase, progreso New / Practicing / Mastered. Detalle en `clases-ingles/laboratorio-adultos/README.md`.
- Se construyó en otro chat: antes de cambiarlo, leer ese README y el código.
- `juegos/what-if.html` (The What-If Room) también es de otro chat.

## 5. Pendientes conocidos
- Bloque 5 completo (I Am Ready) queda en beta para otro curso; los niños usan Connect City.
- Probar el medidor de voz en la casa de los niños (ruido de fondo, celulares).
- Informe final para la mamá con videos de clase: falta que el profe comparta la carpeta de Drive.
- Exámenes orales finales de los 5 bloques: `clases-ingles/examenes-orales/` en la rama de trabajo.

## 6. Cómo trabajar con el profe (Camilo)
- Responder en español, directo, sin guiones largos, sin vender humo. Decir qué se probó y qué no.
- No inventar fuentes ni cifras. Si algo no está claro, preguntar.
- Probar en computador y celular antes de abrir el PR. Pedirle al profe el merge y luego verificar en GitHub que quedó publicado.
