# Observaciones (línea base y seguimiento)

Trae a la plataforma nueva las observaciones cognitivas de la plataforma anterior (Lovable), por
partes y con la arquitectura de este sitio. Se llaman **observación** y **reporte de avance**, nunca
"evaluación". La primera observación de cada estudiante es su **línea base**: cómo llega.

Los puntajes son tamizaje con umbrales de diseño, no diagnóstico ni normas por edad. Todavía no hay
baremos por grado.

## Qué hay hoy

- Paso 1, base de datos: `supabase/migrations/022_observaciones.sql`.
- Paso 2, las 5 tareas de DC (funciones ejecutivas) de la Fase Crítica: `supabase/migrations/026_observaciones_dc.sql`
  y la carpeta `observacion/` (ver más abajo). HL e IE siguen apagadas hasta que se construyan.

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
  de 0 a 100 lo calcula el servidor al guardar (026).

## Cómo se hace una observación (DC de Crítica)

Se hace en el gimnasio, con el profe al lado.

1. El profe entra a `observacion/docente.html` con el mismo usuario del panel de reservas y del
   registro de clase. Ahí crea la ficha (o la edita) y toca **Abrir observación**.
2. Toca **Empezar en este dispositivo** (o copia el enlace para la tableta del gimnasio). El
   estudiante ve sus 5 retos en orden: Secuencias Complejas, Freno de Emergencia, Cambio de Reglas,
   Camaleón Mental y Código Veloz. Toma unos 10 a 15 minutos.
3. El estudiante no ve puntajes. El profe los ve en **Ver resultados**: índice de 0 a 100 y
   semáforo (Avanzado 75+, Esperado 50+, En desarrollo 25+, Necesita atención).

Las tareas (`observacion/tareas.js`) repiten las reglas del tamizaje de la plataforma anterior
(rama `claude/friendly-hypatia-9rb4en` de centrocognitivo, `screeningConfig` y los componentes
`TaskDigitalSpy`, `TaskActiveRadar`, `TaskStroopMission`, `TaskMentalChameleon` y `TaskSpeedCode`) y
guardan los datos con los mismos nombres de campo. El servidor (`obs_indice`) vuelve a calificar cada
ensayo desde los datos crudos con la fórmula corregida (`criticalTaskScoring.ts`), sin confiar en
los totales del navegador. La versión de la fórmula queda guardada (`critica-dc-v1`).

Cosas que hay que saber:
- La referencia de Código Veloz (40 correctos por minuto) es provisional: hay que calibrarla con
  datos reales.
- En el nivel 2 de Freno de Emergencia (X solo después de A) los objetivos salen muy pocas veces,
  igual que en la plataforma anterior. Se dejó igual para no cambiar el instrumento.


## Autorización de la familia

Sin autorización no se puede abrir una observación (`SIN_AUTORIZACION`). Cuenta la última
autorización firmada de su ficha del registro de clase, con participación = Sí y en una versión que
cubra observaciones. La tabla de esas versiones (`obs_versiones_autorizacion`) **empieza vacía**: la
versión actual (`pi-2026-12-v1`) es de los programas individualizados y no habla de observaciones.
También cuenta la firma única de la familia en Mi Gimnasio (`app_autorizaciones`, migración 023), si
su versión está en `obs_versiones_autorizacion`: así una sola firma cubre la app y las
observaciones. Cuando el abogado apruebe una versión que las cubra, se agrega con:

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
tarea guarda la última.

Paso 2 (16 de diciembre de 2026), en la misma base local con 018, 019, 022, 023 y 026:
- El índice del servidor se comparó con la fórmula original (`criticalTaskScoring.ts`, corrida con
  Node) en 600 resultados simulados y en los 5 que produjo la página en el navegador: dan igual. La
  única diferencia es de redondeo en Código Veloz (57,5 da 58 en el servidor y 57 en el original,
  por cómo JavaScript guarda los decimales); nunca cambia el semáforo.
- Datos dañados se guardan sin índice (no rompen nada); solo están activas las 5 de DC; la firma de
  Mi Gimnasio autoriza solo si su versión está en la lista y deja de autorizar si la familia la
  retira.
- Las dos páginas se recorrieron completas en Chromium con la base de datos simulada (sin errores,
  en computador y en celular).

**Falta probarlo con el Supabase real y con un estudiante de verdad** (tiempos en una tableta real).

## Lo que sigue

1. Las 8 tareas que faltan de la Fase Crítica (HL e IE). Necesitan los bancos de preguntas, que se
   cargan en Supabase desde la plataforma anterior, nunca aquí.
2. Una pestaña de observaciones en el panel del docente y el reporte de avance para la familia.
3. Historia del desarrollo para padres (solo con autorización expresa de datos de salud).
4. Las demás fases.

Los datos del piloto anterior no se traen hasta que el abogado diga si se pueden usar.
