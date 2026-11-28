# Time Travel Saga · un juego 3D por bloque (CCA, Jero y Luciana)

Mismo motor y mismas mecánicas en todos los bloques (caminar, saltar, pisar la respuesta, hablar en el escenario, portal). Cada bloque es un archivo de contenido en `src/games/`.

| Bloque | Archivo | Estado |
|---|---|---|
| 1 · Me and My World | `Bloque1_MeTown.html` | Listo · en línea: gimnasiodelcerebro.co/juegos/me-town.html |
| 2 · My World Around Me | `Bloque2_MyWorld.html` | Listo · gimnasiodelcerebro.co/juegos/my-world.html |
| 3 · My Stories | `Bloque3_MyStories.html` | Listo · gimnasiodelcerebro.co/juegos/my-stories.html |
| 4 · The World is Mine | `S24_TimeTravelStage.html` | Listo · gimnasiodelcerebro.co/juegos/time-travel.html |
| 5 · I Am Ready (conectores) | `Bloque5_ConnectCity.html` | Listo · gimnasiodelcerebro.co/juegos/connect-city.html |
| 5 · I Am Ready (completo, otro curso) | `Bloque5_IAmReady.html` | Beta · gimnasiodelcerebro.co/juegos/beta/i-am-ready.html |

## Bloque 1 · Me Town
- **HELLO PARK:** Presentation Stations (S1), Meet 3 new friends (S2: escucha al amigo, escoge 2 preguntas, las dice en voz alta y oye la respuesta), Question Stones (do/does), Report Stones (he likes / she plays).
- **DESCRIBE IT TOWN:** Opposites Run con objetos 3D (S3), Describe Stones, I Like It Because... (S7).
- **MY DAY STREET:** My Day Track (S5), Your Day: meet 3 neighbors (S6), I or He / She?, He Wakes Up! (tercera persona, do/does/don't/doesn't), My 1-Minute Show (S8).

## Bloque 5 · I Am Ready (beta)
- **CONNECT CITY:** Connector Stones (but, so, because, because of, as a result, however, although), Connect the Story (orden por los conectores), Feelings Park (I feel ... because / I was ... when).
- **PRO TALK PLAZA:** Ask Like a Pro (Could you tell me where the library is?), The Help Desk (preguntas educadas en voz alta), Opinion Arena (In my opinion ... because), The Big Interview (respuesta corta o respuesta pro) y entrevista en el escenario.
- **GRAND FINALE STAGE:** A Great Story (inicio, problema, solución, final), My Year in English (First, Then, Finally), The Grand Finale Show (4 minutos) y certificado de graduación con regalo de cristales.

## Probar antes que los niños (modo prueba y beta)
- **Beta:** `BETA=1 node build.mjs b5` publica en `juegos/beta/` con el letrero BETA. Los enlaces de los niños siguen abriendo `juegos/`. Para pasar una beta a los niños: `node build.mjs b5` y copiar el archivo de `juegos/`.
- **Modo prueba:** en el Panel, "Probar juegos". Abre el juego con `?prueba=1` y la clave del profe del dispositivo: partida y cristales aparte (999), nada en el historial, 🧭 para saltar a cualquier reto y 📝 para dejar notas.
- **Notas:** se guardan en Supabase (`supabase/notas.sql`, también al final de `saga.sql`). El Panel las lista y las marca como resueltas. Las notas abiertas se pueden leer con la llave pública (`saga_notes_open`): no escribir datos personales.

## Panel del profe y modo en línea
La página web está cerrada: sin enlace o código de clase nadie puede jugar.
1. Profe: abre `gimnasiodelcerebro.co/juegos/profe.html` y entra con la clave del profe (no está en el repositorio; el dispositivo la recuerda).
2. "Crear código": eliges el juego y cuánto tiempo vale (1 día, 1 semana, 1 mes, 3 meses). Sale el código de 4 letras y el enlace para los niños, con botones para copiar o enviar por WhatsApp.
3. El enlace lleva una firma del profe: abre el juego directo y funciona aunque el panel esté cerrado, hasta la fecha elegida. Si alguien cambia el código o la fecha del enlace, deja de funcionar.
4. "Ver en vivo" abre la vista del profe de esa clase: en qué reto va cada niño, aciertos y errores, estrellas, terminar la charla, pausar o saltar un reto, y el CSV.

Privacidad: los mensajes van cifrados con el código de clase y sin nombres (p0 / p1). La llave para firmar enlaces está cifrada con la clave del profe. El candado vive en el navegador: frena a cualquier visitante, pero no es un login de servidor.

## Salir, reiniciar y continuar
- **Salir:** botón Exit (o `Esc`) en el juego. Pregunta antes; el avance queda guardado.
- **Reiniciar:** en la vista en vivo, botón "Reiniciar" en la tarjeta de cada niño. Su dispositivo vuelve al menú y la tarjeta queda limpia.
- **Continuar:** el avance se guarda al terminar cada reto. Al escoger el nombre sale "Continue" (sigue en el reto donde iba) o "Start again". Funciona en el mismo dispositivo y, con la base de datos activa, desde otro dispositivo con el mismo enlace de clase.

## Base de datos (Supabase)
1. Abre tu proyecto en supabase.com > SQL Editor.
2. Pega todo `supabase/saga.sql` y pulsa Run (se puede repetir sin problema).
3. Listo: cada partida se guarda (avance y resultados) y el Panel del profe muestra el "Historial de partidas" con CSV.
Las tablas quedan cerradas a la llave pública; la página solo usa 3 funciones (guardar, continuar, historial). El historial pide el token del profe, que sale de la clave del profe. No se guardan nombres (0 = Jerónimo, 1 = Luciana).

## Motor de repaso (repetición espaciada)
Apagado en los juegos de los niños. Se prende con `?repaso=1` en cualquier juego (también en modo prueba) y siempre está prendido en las compilaciones beta. `?repaso=0` lo apaga en una beta.
- **Qué guarda:** cada frase de los retos Stones y Zones, por niño. Cuenta solo la primera respuesta de cada vez que la ve (si se equivoca y luego acierta, cuenta como error).
- **Cajas:** acertar a la primera sube la frase una caja, fallar la devuelve a la caja 0. Solo sube si ya le tocaba (acertar dos veces el mismo día no cuenta doble). Días hasta que vuelve: caja 0 = el próximo juego, 1 = 1 día, 2 = 3 días, 3 = 7 días, 4 = 16 días, 5 = 35 días. Son un punto de partida: ajustarlos con los datos reales.
- **Dominada:** caja 3 o más (acertó a la primera en 3 juegos distintos, repartidos en al menos 4 días).
- **En el juego:** al empezar (no al continuar), si hay frases para hoy de cualquier bloque, sale "Warm-up Review" como primer reto del primer mundo, con hasta 5 frases. Dentro de cada reto, las frases que le tocan salen primero, luego las nuevas.
- **Base de datos:** correr `supabase/repaso.sql` en Supabase (también está al final de `saga.sql`). Sin ella el repaso funciona igual en el dispositivo y se sube cuando haya conexión.
- **Panel:** sección "Repaso por tema": acierto a la primera por tema, frases para hoy, dominadas, última vez que repasó cada niño (en rojo si pasó más de una semana) y "Para empezar la próxima clase" (los 3 temas más débiles con las frases que más fallaron).
- **Prueba:** `node test/verify_review.mjs` (lógica, juego en computador y celular, panel).
- **Código:** `src/review.js` (cajas y copia en el dispositivo), `src/review-report.js` (resumen del panel), ganchos en `src/engine.js` (buscar `reviewMark`, `reviewOrder`, `setWarmup`).

## Cámaras
Tecla `C` o el botón de la cámara: Normal, Aerial (desde arriba), Side (lateral) y Close (cerca). Las flechas siempre siguen la pantalla.

Sin internet, el archivo HTML funciona igual con doble clic (sin la vista del profe).

# S24 · The Time Travel Stage (CCA, Show Bloque 4)

Abrir `S24_TimeTravelStage.html` con doble clic (Chrome o Edge). Funciona sin internet y sin servidor.

## Versión juego (S24_TimeTravelStage.html) · Bloque 4 completo
El niño maneja a su viajero del tiempo por 4 mundos. Mismas mecánicas en todos: caminar, saltar, pisar la respuesta, hablar en el escenario y entrar al portal. Una flecha amarilla y un rayo de luz guían al siguiente reto. Extras: trampolines y cristales del tiempo (bonus).

| Mundo | Retos (sesión) |
|---|---|
| YESTERDAY LAND (past) | Find 3 things · Word Stones (pasado) · Escenario · Portal |
| TODAY TOWN (present) | What are they doing? (S13, personajes animados con las 12 acciones) · Every day or right now? (S14) · Can Stones (S17) · Opinion Corner (S21) · Escenario · Portal |
| TOMORROW CITY (future) | Pick 3 dreams (S19 + S20) · Prediction Track (S15) · Today or tomorrow? (S15) · Advice Clinic (S18) · Escenario · Portal |
| ULTIMATE CHALLENGE | Ultimate Stones: 5 preguntas mezcladas (S16 + S22) · Portal dorado al final |

El contenido sale de los materiales de clase y está en `src/content.js` (fácil de editar).

| Quién | Teclas |
|---|---|
| Niño | Flechas o WASD = caminar, Espacio = saltar (también funciona un control de videojuego) |
| Profe, en el escenario | `1` `2` `3` estrellas (fila de números o teclado numérico; `0` borra) o clic en las estrellas, `Enter` termina la charla, `R` reinicia el reloj |
| Profe, resultados | Clic en las estrellas de cada mundo para corregirlas (el CSV se actualiza) |
| Profe, Opinion Corner | `Enter` pasa a la siguiente opinión (o espera 10 s) |
| Profe, siempre | `P` pausa, `K` salta el reto actual, `H` ayuda, `F` pantalla completa, `M` música |
| Resultados | `D` descarga CSV, `N` siguiente jugador |

CSV: `player, world, challenge, score, max, details, date`. Una fila por reto (puntaje al primer intento), estrellas de cada charla y cristales. Incluye a todos los niños de la sesión.

Para practicar con menos tiempo de charla: `S24_TimeTravelStage.html?t=10`.

## Versión simple (S24_TimeTravelStage_v1.html)
La primera versión "escenario": 3 islas, elegir objetos y presentar 1 minuto por isla. Queda como respaldo.

## Desarrollo
```
npm install
npm run build          # genera los dos HTML (three.js + Poppins embebidos)
npm run verify         # recorre el juego completo en Playwright, capturas en test/shots
node test/verify_v1.mjs
```
