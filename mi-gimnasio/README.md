# Mi Gimnasio: la app del estudiante (base de datos)

Mi Gimnasio es la app donde cada estudiante (o su familia) ve en qué clase va, con qué docente es la
próxima, las retros del profe, sus errores con la forma correcta y su meta de fluidez. El diseño está
en el lienzo de la propuesta; aquí está la parte de la base de datos. Las pantallas llegan en un PR
aparte.

Todo cuelga de la ficha única `estudiantes` (migración 022, ver `observaciones/README.md`).

## Migraciones

| Archivo | Qué hace |
|---|---|
| `supabase/migrations/023_cuentas_familias.sql` | Cuentas con Google y roles (administración, docente, familia), vínculo cuenta → ficha, puerta de autorización para menores. |
| `supabase/migrations/024_docente_asistencia.sql` | Docente por sesión, asistencia por reserva, vínculo reserva → ficha y la agenda del panel maestro. |
| `supabase/migrations/025_cierre_clase.sql` | Cierre de clase (tema, retro, fluidez, reto y hasta 5 errores) y el resumen que lee la app. |

Se corren en orden en Supabase > SQL Editor. Se pueden correr varias veces.

## Quién puede qué

| Acción | Administración | Docente | Familia |
|---|---|---|---|
| Crear cuentas y vincular fichas | Sí | No | No |
| Asignar docente a una sesión | Sí | No | No |
| Unir una reserva con una ficha | Sí | No | No |
| Ver teléfono y correo de las reservas | Sí | No | No |
| Marcar asistencia y cerrar clase | Sí | Solo sus sesiones | No |
| Ver la app de un estudiante | Sí | Sí | Solo sus fichas, y si es menor, con autorización |

Mover y cancelar clases sigue en el panel de reservas de siempre; en el panel maestro serán solo de
administración.

## Reglas que no se cambian sin hablar con Camilo

- Entrar con Google no da acceso: la cuenta la crea administración (solo se registran quienes pagan).
  La clase gratuita sigue por el enlace de reservas de siempre y no cuenta como clase vista.
- Un menor no aparece en la app hasta que su acudiente acepta la autorización. La tabla
  `app_versiones_autorizacion` empieza vacía: mientras el abogado no apruebe el texto, la puerta de
  los menores está cerrada. Cuando se apruebe, se agrega la versión con un insert.
- Solo cuentan como clases vistas las reservas con asistencia "asistió". Cerrar una clase la marca así.
- Metas de fluidez (12 dic 2026): Rookie 2 a 4 min, Rookie+ 4 a 6, Gladiator 6 a 8, Gladiator+ 8 a 10,
  Avenger 10 o más.
- En este repositorio no van datos de estudiantes: ni nombres de pila en código ni en documentos.

## Puesta en marcha (una sola vez)

1. Correr 022, 023, 024 y 025 en el SQL Editor.
2. Activar Google en Supabase > Authentication > Providers > Google. Pide un "OAuth client" de Google
   Cloud (ID y secreto). Verifica los pasos actuales en la documentación de Supabase, cambian seguido.
3. Entrar una vez con Google y volverse administración con el insert que está al inicio de
   `023_cuentas_familias.sql` (cambiando correo y nombre en el editor, nunca en el repositorio).
4. Desde ahí, las demás cuentas se crean con `adm_cuenta_guardar` (la persona tiene que haber
   entrado una vez con Google).

## Pendiente

- Pantallas: app del estudiante y panel maestro (PR siguiente).
- Pagos con Bold: esperan la confirmación de Bold sobre Bre-B y el webhook.
- Texto de la autorización de la app, aprobado por el abogado.
