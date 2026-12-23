# Diagnóstico de oído gratis (Nivel 0 del programa de adultos)

Página: `gimnasiodelcerebro.co/diagnostico/`. Diseño aprobado por Camilo el 23 dic 2026
(5 pantallas: entrada, dictado, pares, lectura, resultado). Todo pasa dentro de la página.

- **Entrada:** nombre, casilla de autorización (datos, grabaciones y "una IA analiza mi voz") y
  entrar con Google o con un enlace al correo.
- **Dictado:** 10 frases, máximo 3 escuchas, escribe lo que suena.
- **Pares:** 20 pares, una escucha, "Igual" o "Diferente" (6 suenan igual).
- **Lectura:** 10 frases grabadas, calificadas en la función `diagnostico`. Hoy se transcriben con
  OpenAI (`gpt-4o-mini-transcribe`, la misma clave de las notas de voz) sin darle la frase, y se
  compara palabra por palabra: mide si una máquina entiende lo que dijo, no los sonidos. Puede salir
  algo mejor de lo real si el transcriptor adivina una palabra por contexto. Si algún día hay clave de
  Azure (`AZURE_SPEECH_KEY`), la función usa su evaluación de pronunciación. Azure no le abrió la
  cuenta a Camilo el 23 dic. La grabación se guarda en el bucket privado `diagnostico` para el piloto.
- **Resultado (mapa de oído):** palabras del dictado, pares por área (vocales, consonantes,
  finales), frases completas del dictado (palabras que se pegan), palabras que la IA entendió y
  las que costaron. Se muestran palabras, no notas por sonido: no hay estudio verificado de qué tan
  confiable es Azure con hispanohablantes, así que en el piloto se compara con el oído del docente.

## Reglas

- Quien hace el diagnóstico **no es estudiante**: no se crea en `cuentas` ni en `estudiantes`; no sale
  en /admin/. Solo ve su diagnóstico (regla del 12 dic: solo los que pagan se registran).
- **Cerrado al público** hasta que un abogado revise el texto de la autorización (y la política de
  datos, Ley 1581 de 2012). Mientras tanto solo entran cuentas de administración o docentes.
  Abrirlo: `update public.diag_config set abierto = true;`. Si el texto cambia, cambiar
  `version_autorizacion` en `diag_config`.
- Las frases y la clave de respuestas viven en el repositorio privado
  (`gimnasio-cerebro-privado/diagnostico/items.sql`), nunca aquí.
- Voces de la prueba (Google Chirp 3 HD, nunca se usan en clase): `en-US-Chirp3-HD-Sulafat` y
  `en-GB-Chirp3-HD-Fenrir`. Audios en `diagnostico/audio/` con nombres neutros.

## Puesta en marcha

1. Supabase > SQL Editor: correr `supabase/migrations/046_diagnostico_oido.sql`.
2. Supabase > SQL Editor: correr `diagnostico/items.sql` del repositorio privado.
3. Secretos: usa `OPENAI_API_KEY`, que ya está en Supabase. Solo si se consigue Azure: agregar
   `AZURE_SPEECH_KEY` y `AZURE_SPEECH_REGION` (`eastus`) en Edge Functions > Secrets.
4. La política de datos debe decir que la voz la procesa un proveedor de IA (OpenAI o Azure): que la
   revise el abogado.
5. Supabase > Edge Functions: crear la función `diagnostico` con
   `supabase/functions/diagnostico/index.ts`, **Verify JWT apagado**, y Deploy.
6. Supabase > Authentication > URL Configuration > Redirect URLs: agregar
   `https://gimnasiodelcerebro.co/diagnostico/`.
7. Entrar con email: Supabase manda el enlace con su correo de prueba, que permite muy pocos correos
   por hora. Antes de abrirlo al público hay que configurar un SMTP propio (Authentication > SMTP).

## Pendiente

- Borrar las grabaciones de más de 6 meses (lo promete la autorización). Falta la tarea automática
  que lo haga; mientras tanto, a mano en Supabase > Storage > diagnostico.
- Texto de autorización revisado por el abogado.
- Página de inscripción al Nivel 0 (el botón del resultado por ahora dice "muy pronto").
- Prueba de salida (tipo `salida` en `diag_intentos`) al final de la sesión 8.
