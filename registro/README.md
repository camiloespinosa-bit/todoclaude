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
   ```

3. Tú ya tienes usuario (el del panel de reservas). Para Adriana: **Authentication > Users > Add user
   > Create new user** con su correo y una contraseña segura (marca **Auto Confirm User**), y luego:

   ```sql
   insert into docentes (user_id) select id from auth.users where email = 'CORREO_DE_ADRIANA';
   ```

   Ojo: con eso Adriana también entra al panel de reservas (es la misma lista de docentes).

4. Recomendado: activar la verificación en dos pasos (MFA) para las dos cuentas.

## Lo que falta (siguiente paso)

- **Puente con la tarea de las 5:47 a.m.** Hoy esa tarea lee el registro desde Drive. Mientras se
  construye el puente, el botón "Copiar como texto" da el registro listo para pegar en un Google Doc
  llamado `Clase N · Registro` dentro de la carpeta `Clases` del estudiante.
  El puente definitivo (que la tarea lea los registros directo de Supabase con una llave de solo
  lectura, sin pasar por Drive) va en el repositorio privado.
- Gráfica de avance por estudiante (caritas y objetivos clase a clase).
- Reglas de borrado de registros viejos, como ya existen para reservas.
