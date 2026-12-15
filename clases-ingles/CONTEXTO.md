# Contexto: juegos de inglés y laboratorios (léeme primero)

Este archivo resume lo que ya existe, cómo se trabaja y hacia dónde va el proyecto, para que un chat nuevo no empiece de cero. Es público (está en el sitio web): no pongas aquí claves, tokens ni datos personales.

## 1. Visión
- Hoy: videojuegos 3D de inglés para una clase privada de dos niños (estudiantes A y B, nivel A1+ → A2), un bloque del curso por juego, más un laboratorio en vivo para dos estudiantes adultas (estudiantes PA y LU).
- Mañana: ofrecerlo a colegios, de primero a once, y a otras materias (biología, matemáticas, química). El profesor dicta su clase normal y el juego sirve de apoyo en casa; el panel le da un reporte automático.
- Principios de aprendizaje con buena evidencia que queremos usar (verificar las fuentes antes de citarlas en una propuesta):
  - Repetición espaciada (práctica distribuida). Fuente: Cepeda y colegas, 2006, *Psychological Bulletin*.
  - Práctica de recuperación (recordar, no releer). Fuente: Roediger y Karpicke, 2006, *Psychological Science*.
  - Retroalimentación inmediata, intercalar temas y producción oral.
- Ideas por aterrizar (no hechas): ver la sección 7.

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
- Mouse (computador): clic para caminar (un aro marca el destino), arrastrar para girar la cámara, rueda para acercar, C para volver; en My Look, arrastrar gira al personaje.
- Grabación del escenario (con autorización de los padres): lo que el niño dice en "On Stage" se graba (● REC en pantalla) y se guarda en Supabase (`supabase/voces.sql`). Solo el profe la escucha, descarga, guarda (⭐) o borra en el Panel; se borra sola a los 90 días salvo las guardadas.
- Mensajes escritos (💬 o tecla T): el niño escribe libre en inglés (con frases de apoyo opcionales por bloque); el compañero lo ve como globo. Se guardan en Supabase (`supabase/mensajes.sql`). El Panel marca las estructuras usadas (because, pasado, can...; no corrige) y el profe escribe su corrección, que solo ve él y sale en el informe para padres.
- My Look: vestidor con tienda. Cristales = dinero (+1 por cristal recogido, +2 por acierto, +5 por estrella del profe, +10 por mundo, regalo de graduación en el Bloque 5). Cada objeto tiene estilos y colores (gratis); solo se paga el objeto.
- En línea: código de clase o enlace firmado por el profe. Vista del profe en vivo, los niños se ven en el mismo mundo y se saludan (👋). Salir, continuar y reiniciar.
- Base de datos (Supabase, mismo proyecto de /reservas): historial de partidas, cofre de cristales por niño, notas de prueba. No se guardan nombres (jugador 0 y jugador 1; quién es quién está en el repositorio privado `gimnasio-cerebro-privado`).
- Panel del profe: `juegos/profe.html` (crear códigos y enlaces, ver en vivo, historial, CSV, informe para padres, probar juegos, notas de prueba).
- Modo prueba (`?prueba=1`, necesita la clave del profe en el dispositivo): partida y cristales aparte, 🧭 saltar a cualquier reto, 📝 dejar notas. Las notas abiertas se leen con la función `saga_notes_open`.
- Motor de repaso (repetición espaciada, hecho el 28 nov 2026, apagado para los niños): se prende con `?repaso=1` o en beta. Guarda cada frase de Stones y Zones por niño, la devuelve según cajas (0, 1, 3, 7, 16, 35 días), abre el juego con un "Warm-up Review" y el panel muestra "Repaso por tema". Falta correr `supabase/repaso.sql` en Supabase. Detalle en el README de `s24-time-travel-stage`.
- Beta: los juegos nuevos salen primero en `juegos/beta/`; pasan a `juegos/` cuando el profe dice "pásalo a los niños".

**Nombres en los juegos (decisión de Camilo, 15 de diciembre de 2026):** los juegos (`juegos/*.html`, `juegos/beta/`), el panel (`juegos/profe.html`) y `juegos/lab-data.js` **siguen mostrando los nombres de pila** de los estudiantes, porque se van a seguir usando con ellos. No quitarlos sin que Camilo lo pida. Se sabe que el archivo de cada página es público (en GitHub y en el sitio), aunque para jugar haga falta el código o el enlace del profe. El riesgo se aceptó porque es bajo: solo nombres de pila. En **documentos nuevos** se siguen usando códigos (ver `CLAUDE.md`).

## 3. Código y cómo se publica
- El código fuente NO está en `main` (main es el sitio web). Está en la rama `claude/install-claude-council-skill-gkkqke`, carpeta `clases-ingles/s24-time-travel-stage/`:
  - `src/engine.js` (motor), `src/games/b1.js` … `b5.js` y `b5c.js` (Connect City) (contenido de cada bloque), `src/looks.js` (My Look), `src/admin.js` (panel), `src/pass.js` (firmas), `src/db.js`, `src/review.js` y `src/review-report.js` (motor de repaso), `supabase/saga.sql`, `supabase/notas.sql` y `supabase/repaso.sql`.
  - Compilar: `npm install` y `node build.mjs` (escribe `juegos/*.html`). Beta: `BETA=1 node build.mjs b5` (solo escribe en `juegos/beta/`). Ojo: `node build.mjs` también escribe `juegos/i-am-ready.html`; ese archivo no se publica mientras el Bloque 5 completo siga en beta.
  - Pruebas: `test/verify_b1.mjs` (Me Town), `test/verify.mjs` (Time Travel), `test/verify_mates.mjs` (dos niños en línea), `test/verify_review.mjs` (motor de repaso). Necesitan la clave del profe en `PROFE_KEY` para la parte del profe; sin ella, usar una compilación de prueba con una clave temporal (nunca publicarla).
- Publicar: rama nueva desde el `main` más reciente, copiar SOLO los archivos de los juegos que cambiaron (`juegos/me-town.html`, `my-world.html`, `my-stories.html`, `time-travel.html`, `connect-city.html`, `profe.html`, `beta/...`), abrir PR, el profe hace el merge y luego se verifica en GitHub.
- Clave del profe: la de ahora empieza con `PUB = "BJDpJil4..."` en `src/pass.js`, y su huella en Supabase empieza con `db30301d...`. Cualquier otro valor es de la clave anterior, que ya no sirve: antes de compilar, comprobar que `pass.js` tiene el valor de arriba. La clave misma nunca va al repositorio.
- No tocar ni sobrescribir: `juegos/lab.html`, `juegos/lab-data.js`, `juegos/progreso.html`, `juegos/what-if.html`, y conservar el enlace "English Lab" en `juegos/index.html`.

## 4. Laboratorio de adultos (English Lab)
- `juegos/lab.html` (clase en vivo 1 a 1) y `juegos/progreso.html` (progreso de cada estudiante, solo lectura). Contenido en `juegos/lab-data.js`; base de datos con `clases-ingles/laboratorio-adultos/lab.sql`.
- PA (B1 → B2) y LU (A1 → A2), 12 unidades cada una, 11 juegos de clase, progreso New / Practicing / Mastered. Detalle en `clases-ingles/laboratorio-adultos/README.md`.
- Se construyó en otro chat: antes de cambiarlo, leer ese README y el código.
- `juegos/what-if.html` (The What-If Room) también es de otro chat.

## 5. Pendientes conocidos
- Bloque 5 completo (I Am Ready) queda en beta para otro curso; los niños usan Connect City.
- Piloto con colegios (calendario A, enero y febrero de 2027): hecho el motor de repaso. Falta: correr `supabase/repaso.sql`, que el profe lo pruebe con `?repaso=1`, lista de estudiantes por curso (hoy el sistema es para 2 niños: jugador 0 y 1), vista de grupo en el panel, banco de preguntas por grado, prueba corta al inicio y al final, autorización de los padres (Ley 1581 de 2012, que la revise un abogado).
- Probar el medidor de voz en la casa de los niños (ruido de fondo, celulares).
- Informe final para la mamá con videos de clase: falta que el profe comparta la carpeta de Drive.
- Exámenes orales finales de los 5 bloques: `clases-ingles/examenes-orales/` en la rama de trabajo.

## 6. Cómo trabajar con el profe (Camilo)
- Responder en español, directo, sin guiones largos, sin vender humo. Decir qué se probó y qué no.
- No inventar fuentes ni cifras. Si algo no está claro, preguntar.
- Probar en computador y celular antes de abrir el PR. Pedirle al profe el merge y luego verificar en GitHub que quedó publicado.

## 7. Ideas por aterrizar (nada de esto está hecho)
Conversación del 28 de noviembre de 2026. Son ideas, no tareas: el profe decide cuándo se construye algo.

### Entrar a casas y edificios
- Hoy NO existe. "Put it there!" (Bloque 2, `buildRoom` en `engine.js`) es un cuadro abierto con muebles: el niño lleva un objeto al lado del mueble, pero no cruza ninguna puerta ni entra a otro espacio.
- Lo nuevo sería: el niño camina hasta una puerta, la abre con un reto (recordar la respuesta) y la escena cambia a un interior cerrado con sus propios retos.
- Variantes:
  - cada cuarto es un tema (casa: cocina = comida, cuarto = rutina, sala = descripciones; también hospital, museo, supermercado);
  - edificio por pisos, cada piso más difícil, y el ascensor solo sube si recuerda lo del piso anterior (repaso dentro del juego).
- Otras materias: biología (entrar a una célula u órgano, cada cuarto una parte), química (laboratorio donde mezclar mal tiene consecuencias visibles), matemáticas (tienda con dinero, cambio y descuentos).
- Ojo con lo que se promete: el método de los lugares (palacio de la memoria) tiene buena evidencia para memorizar listas, sobre todo en adultos; para niños y aprendizaje escolar es más débil. El estudio de memoria por contexto con buzos (Godden y Baddeley, 1975) tiene replicaciones dudosas: verificar antes de citarlo. Los interiores se justifican mejor por motivación y por ordenar el contenido.

### Principios de aprendizaje (verificar cada fuente antes de ponerla en una propuesta)
- Práctica de recuperación: Roediger y Karpicke, 2006, *Psychological Science*.
- Repetición espaciada: Cepeda y colegas, 2006, *Psychological Bulletin*. El mejor intervalo depende de para cuándo hay que recordar (Cepeda y colegas, 2008): no hay un "1, 3, 7 días" científico; empezar con intervalos crecientes y ajustar con datos.
- Retroalimentación inmediata y específica: Hattie y Timperley, 2007, *Review of Educational Research*.
- Intercalar temas: Rohrer y Taylor, 2007 (matemáticas).
- Efecto de producción (decirlo en voz alta): MacLeod y colegas, 2010.
- Revisión general: Dunlosky y colegas, 2013, *Psychological Science in the Public Interest*.
- No usar: "estilos de aprendizaje" (sin evidencia, Pashler y colegas, 2008). No prometer que "la gamificación mejora el rendimiento" en general: la evidencia es mixta. Lo que sostiene el producto es recuperación, espaciado y retroalimentación.

### Ciclo docente, niño y panel
1. El docente da su clase normal y marca en el panel el tema de la semana (más adelante, sube sus propias preguntas).
2. El niño juega en casa sesiones cortas (10 a 15 minutos, propuesta sin dato): tema nuevo, lo que falló antes y temas viejos intercalados.
3. El juego reprograma solo: lo fallado vuelve en próximas sesiones; lo dominado aparece cada vez menos.
4. El panel dice qué hacer mañana: temas que más falló el grupo (repaso de 5 minutos al iniciar clase), quién no ha jugado, quién se estancó y en qué, resumen para padres.
- Se apoya en lo que ya existe: historial en Supabase, panel del profe y la escala New / Practicing / Mastered del English Lab.

### Versiones por edad
- 1° y 2° de primaria: casi no leen, todo con voz e imágenes, retos más cortos, lo oral lo califica el profe o los papás.
- 3° a 6°: lo que hay hoy (estudiantes A y B).
- 7° a 11°: estética menos infantil, problemas más difíciles, decisiones en la historia, retos en equipo. Base: teoría de la autodeterminación (Deci y Ryan): autonomía, competencia y conexión con otros.

### Primer paso sugerido
Repetición espaciada de los retos fallados más un reporte por tema en el panel: no necesita gráficos nuevos y es lo más defendible ante un colegio. Hecho (motor de repaso, ver sección 2).
