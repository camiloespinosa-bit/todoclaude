# Registro de clase (programas individualizados)

Página: **gimnasiodelcerebro.co/registro/** (no aparece en buscadores).

El facilitador (Camilo o Adriana) la llena en el celular al terminar la clase. Reemplaza la foto del
"Registro rápido" escrito a mano: el dato queda limpio, no hay que leer letra en una foto y se puede
medir el avance clase a clase.

## Qué se registra

- Estudiante, número de clase y fecha.
- Caritas de 1 a 5: llega, durante, termina.
- Objetivos de la guía, cada uno con "logró X de Y" (opcional) y una nota. La clase siguiente se
  llenan solos con los objetivos de la anterior, para no escribirlos otra vez. Si no se escribe
  cuántas veces lo logró, queda como "no se midió" (no como cero).
- Lo que salió bien, lo que le costó, otras observaciones.
- Una marca "algo para revisar con calma" (posible alerta del desarrollo, algo de la familia...).

Lo que se va escribiendo queda guardado en el celular hasta que se guarda (si se cae la señal no se
pierde). "Salir" borra la sesión y los borradores de ese celular.

## Privacidad (léelo antes de cambiar algo)

- Este repositorio es **público**: aquí está solo el código. Los registros viven en Supabase.
- Las tablas `pi_estudiantes` y `pi_registros` están cerradas para todos. Solo se leen y guardan con
  las funciones `pi_*`, que revisan que quien llama inició sesión y está en la tabla `docentes`.
- Solo se guarda nombre de pila y un código corto. Nada de apellidos, documentos, teléfonos ni datos
  de los papás: eso sigue en el expediente de Drive.
- Probado en una base Postgres local (9 de diciembre de 2026): sin sesión y con un usuario que no es
  docente, todo queda bloqueado; las validaciones rechazan caritas fuera de 1 a 5, fechas futuras,
  objetivos sin texto y "logró" mayor que "de"; corregir una clase no la duplica. El formulario se
  probó en computador y en un iPhone simulado contra esas mismas funciones. **Falta probarlo con el
  Supabase real.**

## Activarlo (una sola vez)

1. Supabase > tu proyecto (el mismo de reservas) > **SQL Editor**: pega todo
   `supabase/migrations/018_registro_clases.sql` y dale **Run**. Se puede repetir sin problema.
2. En el mismo SQL Editor, da de alta a Zara (y luego a los demás):

   ```sql
   insert into pi_estudiantes (codigo, nombre_pila, programa) values ('ZAR', 'Zara', 'Lectoescritura');
   insert into pi_estudiantes (codigo, nombre_pila, programa) values ('ANT', 'Antonio', 'Inglés (phonics)');
   ```

3. Tú ya tienes usuario (el del panel de reservas). Para Adriana: **Authentication > Users > Add user
   > Create new user** con su correo y una contraseña segura (marca **Auto Confirm User**), y luego:

   ```sql
   insert into docentes (user_id) select id from auth.users where email = 'CORREO_DE_ADRIANA';
   ```

   Ojo: con eso Adriana también entra al panel de reservas (es la misma lista de docentes).

4. Recomendado: activar la verificación en dos pasos (MFA) para las dos cuentas.

## Consentimiento de las familias (autorizacion/)

Página para la familia: **gimnasiodelcerebro.co/autorizacion/** (no aparece en buscadores y no sirve sin
un enlace personal).

- En el registro, debajo de la lista de estudiantes, está **Autorizaciones de las familias**. Ahí se ve
  quién firmó, qué marcó en cada punto, y se crea el enlace para mandar por WhatsApp.
- El enlace sirve una sola vez y vence en 14 días. Crear uno nuevo anula el anterior sin usar.
- La familia lee el consentimiento (versión general de los programas individualizados, `pi-2026-12-v1`),
  marca Sí o No en cada autorización por separado y firma con su nombre y documento. Queda la prueba en
  Supabase: quién, cuándo, qué versión y qué marcó.
- Si la familia no autoriza datos de salud o herramientas digitales (Drive e IA), el panel lo avisa: lo que
  no autorizó no se sube a Drive ni pasa por la IA.
- El texto vive en `autorizacion/index.html`. Si se cambia, se crea una versión nueva (en la página, en
  `autorizacion.js` y en la lista de `pi_autorizacion_firmar` de la migración 019).
- Probado en la base Postgres local (9 de diciembre de 2026): sin enlace o con un enlace inventado,
  vencido o ya usado no se ve ni se firma nada; sin sesión de docente no se crean enlaces ni se ve el
  estado; falta una respuesta o la declaración y no se guarda; del enlace solo queda la huella. También
  de punta a punta en un iPhone simulado. **Falta probarlo con el Supabase real.**

Para activarlo: después del paso 1, pega y corre también `supabase/migrations/019_autorizacion_programas.sql`.
Antonio tiene que estar dado de alta en `pi_estudiantes` (por ejemplo, código `ANT`).

## Lo que falta (siguiente paso)

- **Puente con la tarea de las 5:47 a.m.** Hoy esa tarea lee el registro desde Drive. Mientras se
  construye el puente, el botón "Copiar como texto" da el registro listo para pegar en un Google Doc
  llamado `Clase N · Registro` dentro de la carpeta `Clases` del estudiante.
  El puente definitivo (que la tarea lea los registros directo de Supabase con una llave de solo
  lectura, sin pasar por Drive) va en el repositorio privado.
- Gráfica de avance por estudiante (caritas y objetivos clase a clase).
- Reglas de borrado de registros viejos, como ya existen para reservas.
