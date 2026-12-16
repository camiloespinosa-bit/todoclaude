# Observaciones (línea base y seguimiento)

Trae a la plataforma nueva las observaciones cognitivas de la plataforma anterior (Lovable), por
partes y con la arquitectura de este sitio. Se llaman **observación** y **reporte de avance**, nunca
"evaluación". La primera observación de cada estudiante es su **línea base**: cómo llega.

Los puntajes son tamizaje con umbrales de diseño, no diagnóstico ni normas por edad. Todavía no hay
baremos por grado.

## Qué hay hoy (paso 1)

Solo la base de datos: `supabase/migrations/022_observaciones.sql`. Todavía no hay páginas.

- **Ficha única de estudiante** (`estudiantes`): una por estudiante, para todos los programas. La
  app del estudiante, las reservas, el registro de clase y las observaciones se cuelgan de ella.
  Guarda código, nombre de pila, mes y año de nacimiento, fase, programa, nivel de inglés (si aplica)
  y, si existe, el enlace con su ficha del registro de clase (`pi_estudiantes`). Las cuentas de
  familia, los pagos y la asistencia llegan en las migraciones 023 a 025.
- **Tareas** (`obs_tareas`): las 13 del tamizaje de la Fase Crítica (11 a 15 años). Solo nombres y
  orden. El contenido de las tareas y los bancos de preguntas **nunca** van en este repositorio
  público: se verían las respuestas.
- **Observaciones** (`obs_sesiones`) y **resultados** (`obs_resultados`): el docente abre una
  observación y recibe un enlace personal para el estudiante (vence en 14 días o al cerrarla). El
  estudiante guarda los datos crudos de cada tarea; si repite una tarea, queda la última. El índice
  de 0 a 100 lo calculará el servidor en el paso siguiente.

## Autorización de la familia

Sin autorización no se puede abrir una observación (`SIN_AUTORIZACION`). Cuenta la última
autorización firmada de su ficha del registro de clase, con participación = Sí y en una versión que
cubra observaciones. La tabla de esas versiones (`obs_versiones_autorizacion`) **empieza vacía**: la
versión actual (`pi-2026-12-v1`) es de los programas individualizados y no habla de observaciones.
Cuando el abogado apruebe una versión que las cubra, se agrega con:

```sql
insert into obs_versiones_autorizacion (version) values ('VERSION_APROBADA');
```

Las fichas de prueba (`es_prueba`) no necesitan autorización: son personas inventadas, para probar.

## Seguridad

- Tablas cerradas para todos; solo se usan con funciones. Las de docente piden sesión y estar en
  `docentes` (como reservas y registro). Las del estudiante piden el enlace, del que solo se guarda
  la huella.
- Solo nombre de pila, código y mes y año de nacimiento. Nada de apellidos, documentos ni teléfonos.
- Nunca escribas aquí datos de estudiantes: este repositorio es público.

## Probado

En una base Postgres 16 local (16 de diciembre de 2026), con 018, 019 y 022 aplicadas y 022 corrida
dos veces: anónimos y usuarios que no son docentes quedan bloqueados; las fichas rechazan código,
fase, programa, nivel y fecha inválidos y códigos repetidos; una ficha real sin autorización, o con
la autorización `pi-2026-12-v1`, no puede abrir observaciones, y con una versión agregada sí; la
primera observación es línea base y la siguiente seguimiento; un enlace inventado, cerrado o
reemplazado no sirve; una tarea de otra fase o datos que no son un objeto se rechazan; repetir una
tarea guarda la última. **Falta probarlo con el Supabase real.**

## Lo que sigue

1. Las 13 tareas de la Fase Crítica como páginas del sitio, por bloques (DC, HL, IE), con la fórmula
   corregida de la rama `claude/friendly-hypatia-9rb4en` de la plataforma anterior y el índice
   calculado en el servidor. Los bancos de preguntas se cargan en Supabase, no aquí.
2. Una pestaña de observaciones en el panel del docente y el reporte de avance para la familia.
3. Historia del desarrollo para padres (solo con autorización expresa de datos de salud).
4. Las demás fases.

Los datos del piloto anterior no se traen hasta que el abogado diga si se pueden usar.
