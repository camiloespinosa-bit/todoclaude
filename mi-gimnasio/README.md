# Mi Gimnasio: la app del estudiante (base de datos)

Mi Gimnasio es la app donde cada estudiante (o su familia) ve en qué clase va, con qué docente es la
próxima, las retros del profe, sus errores con la forma correcta y su meta de fluidez. El diseño está
en el lienzo de la propuesta.

Páginas (direcciones nuevas desde el 17 dic 2026; las viejas `mi-gimnasio/index.html`, `panel.html` y
`registro.html` solo redirigen a estas). El código (JS y CSS) sigue en esta carpeta `mi-gimnasio/`.

Páginas:
- `familias/index.html` (gimnasiodelcerebro.co/familias/): la app del estudiante o la familia (Hoy, Ruta, Profe, Errores, Juegos).
- `admin/index.html` (gimnasiodelcerebro.co/admin/): el Panel administrativo del equipo (clases del día, docente, asistencia, cierre
  de clase y, para administración, cuentas y familias).
- `registro-familias/index.html` (gimnasiodelcerebro.co/registro-familias/, con `registro.js` y `registro.css` de esta carpeta): el enlace que se manda a las familias.
  El papá o la mamá entra con Google, deja sus datos, registra a su hijo firmando la autorización y
  llena la historia del desarrollo. La ficha se crea sola y aparece en "Registros nuevos" del panel.
- `mi-gimnasio/historia.js`: las preguntas de la historia del desarrollo (las usan el registro y el panel).
- `mi-gimnasio/sesion.js`: entrar con Google y llamar a la base, compartido por todas.

Todo cuelga de la ficha única `estudiantes` (migración 022, ver `observaciones/README.md`).

## Migraciones

| Archivo | Qué hace |
|---|---|
| `supabase/migrations/023_cuentas_familias.sql` | Cuentas con Google y roles (administración, docente, familia), vínculo cuenta → ficha, puerta de autorización para menores. |
| `supabase/migrations/024_docente_asistencia.sql` | Docente por sesión, asistencia por reserva, vínculo reserva → ficha y la agenda del panel administrativo. |
| `supabase/migrations/025_cierre_clase.sql` | Cierre de clase (tema, retro, fluidez, reto y hasta 5 errores) y el resumen que lee la app. |
| `supabase/migrations/028_registro_familias.sql` | Registro de familias desde el enlace: datos del acudiente, ficha automática, firma de la autorización pi-2026-12-v1 e historia del desarrollo. Requiere 027. |
| `supabase/migrations/030_admin_reservas.sql` | Administración entra a las reservas (función `reservar`) con su cuenta de Google, desde la pestaña "Reservas y horarios". |
| `supabase/migrations/029_corregir_nombre.sql` | Corregir el nombre de pila de un niño registrado (la familia o administración). La firma guardada no cambia. |
| `supabase/migrations/031_reservas_familias.sql` | Las familias registradas reservan las clases de sus hijos desde la pestaña "Clases" de /familias/, sin formulario (`fam_reservar`, que llama la función del servidor `reservar` con la acción `familia_reservar`), y ven sus próximas clases (`fam_mis_reservas`). |
| `supabase/migrations/033_para_casa.sql` | Pestaña "Para casa" (`mi-gimnasio/casa.js`, reemplaza "Juegos"): actividades hechas para cada niño después de cada clase, que la familia abre y marca como hechas. Ver `profe/README.md`. |
| `supabase/migrations/032_familias_cancelan.sql` | La familia cancela o reprograma una clase de sus hijos desde la app hasta 4 horas antes (`fam_cancelar`, `fam_mover`; acciones `familia_cancelar` y `familia_mover` de la función `reservar`). Requiere 031. |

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
| Reservar clases (clase o bloque) desde la app | No (usa el panel) | No | Solo sus fichas, con autorización. Cancelar o reprogramar: hasta 4 horas antes |

La pestaña "Reservas y horarios" del Panel administrativo es el panel de reservas de siempre
(`reservas/panel.html?embebido=1`) dentro del panel, con la misma sesión de Google. La dirección
`/reservas/panel.html` sigue funcionando con correo y contraseña para los docentes que la usan.
Mover y cancelar clases sigue en ese panel de reservas; en el panel administrativo serán solo de
administración.

## Reglas que no se cambian sin hablar con Camilo

- Registro de familias (decisión de Camilo, 16 dic 2026): cualquiera con el enlace `/registro-familias/`
  puede registrar a su hijo; queda como cuenta de familia y su ficha llega a "Registros nuevos".
  Administración la revisa al elegirle profe. Registrarse no cambia el rol de una cuenta de
  administración o docente.
- La autorización del registro es la MISMA que hoy firman las familias (`autorizacion/index.html`,
  versión pi-2026-12-v1). El registro la trae de esa página, no la copia. Si cambia de versión, hay
  que cambiar `VERSION` en `registro.js` y `fam_registrar_hijo` en la base. Sin el Sí en
  participación no se guarda nada del niño. Sin el Sí en datos sensibles no se pide la historia.
- La historia del desarrollo es dato de salud de menores: la ven la familia, administración y el
  docente asignado a ese niño (nadie más).
- Un menor no aparece en la app hasta que su acudiente acepta la autorización (la del registro, o la
  de la app cuando el abogado apruebe un texto y se agregue a `app_versiones_autorizacion`).
- Solo cuentan como clases vistas las reservas con asistencia "asistió". Cerrar una clase la marca así.
- Metas de fluidez (12 dic 2026): Rookie 2 a 4 min, Rookie+ 4 a 6, Gladiator 6 a 8, Gladiator+ 8 a 10,
  Avenger 10 o más.
- En este repositorio no van datos de estudiantes: ni nombres de pila en código ni en documentos.

## Puesta en marcha (una sola vez)

1. Correr 022 a 025 (y 027 y 028 para el panel del docente y el registro de familias) en el SQL Editor.
2. Activar Google en Supabase > Authentication > Providers > Google. Pide un "OAuth client" de Google
   Cloud (ID y secreto). Verifica los pasos actuales en la documentación de Supabase, cambian seguido.
3. En Supabase > Authentication > URL Configuration, agregar a "Redirect URLs":
   `https://gimnasiodelcerebro.co/familias/`, `https://gimnasiodelcerebro.co/admin/` y
   `https://gimnasiodelcerebro.co/registro-familias/`.
   Sin esto, Google no puede devolver a la persona a la página.
4. Volverse administración: el insert está al inicio de `023_cuentas_familias.sql` como COMENTARIO
   (líneas con `--`), así que correr la 023 no lo ejecuta. Hay que copiarlo sin los `--`, poner el
   correo en el editor (nunca en el repositorio) y correrlo aparte. El correo tiene que existir en
   `auth.users` (`select email from auth.users;`).
5. Desde ahí, las demás cuentas se crean con `adm_cuenta_guardar` (la persona tiene que haber
   entrado una vez con Google).

## Reservas de las familias (17 dic 2026)

- La página pública `/reservas/` es para la clase de prueba gratis. Las familias que ya pagan reservan
  en `/familias/` > Clases: el nombre del niño, el celular y el correo salen del registro, y la fase
  del grupo sale de la ficha. Las reglas de siempre (grupos de 5, fase, modalidad, 24 horas,
  festivos) las revisa `reservar` en la base de datos.
- Cancelar y reprogramar (regla de Camilo, 17 dic 2026): la familia lo hace desde la app hasta
  4 horas antes de la clase. Si no cancela 4 horas antes, la clase se da por vista. El límite vive
  en `fam_limite_cambio()` (032). Reprogramar usa las mismas reglas que reservar.
- Sin límite de clases por ahora (decisión de Camilo); cuando llegue el pago con Bold se pondrá el
  cupo del plan.
- Las reservas hechas antes por la página pública no tienen ficha: no salen en la pestaña Clases
  hasta que administración las une con la ficha.
- "Clase" y "Bloque" se quitarán de `/reservas/` cuando todas las familias que pagan estén
  registradas; mientras tanto la página muestra un enlace a la app.

## Desactivar y borrar personas (22 dic 2026)

En `/admin/` > **Niños** (fichas: desactivar en la ficha, borrar en Inactivos) y **Familias** / **Equipo** (cuentas) (`personas.js`, migración 042):

- **Desactivar** (lo normal, se puede deshacer): la ficha o la cuenta deja de entrar y sale de las listas; la historia se guarda. Con una ficha se pueden cancelar sus clases reservadas (se actualiza Google Calendar con la función `reservar`) y desactivar las cuentas de familia que se quedan sin otra ficha activa. Un profe con clases futuras asignadas no se puede desactivar hasta cambiarles el profe; al desactivarlo, sus niños quedan sin profe asignado.
- **Borrar definitivamente**: solo desde Inactivos, escribiendo el código de la ficha o el correo de la cuenta. Lo hace la función `clases` (acciones `borrar_estudiante` y `borrar_cuenta`): la base borra los datos en cascada y anonimiza las reservas pasadas; la función borra los archivos del bucket `clases` y el acceso con Google. Las carpetas de Drive se borran a mano.
- Nunca se puede desactivar ni borrar la cuenta propia ni la última cuenta de administración activa.
- Para activarlo: correr `042_desactivar_borrar_personas.sql` y hacer redeploy de la función `clases`.

## Reservas a nombre del niño (22 dic 2026)

Migración 043. Cuando un papá o una mamá registrados reservan en la página pública, la base une sola la reserva con la ficha del niño (trigger en `reservas`): primero por el correo de su cuenta de Google, si no por el celular de su registro (últimos 10 dígitos), y si la familia tiene varios hijos activos, por la fase elegida al reservar. Si aun así hay duda, queda sin ficha y el panel muestra "¿Cuál hijo?" con un botón por hijo (une también sus clases fijas). Las reservas activas sin ficha de los últimos 60 días en adelante se unen al correr 043 y otra vez cuando una familia se registra o cambia su celular.

- `reservas.nombre` no cambia: el evento de Google y el correo siguen con el nombre del adulto. Nada vuelve a quien reserva (su correo no está verificado). El nombre del niño solo sale en `pm_agenda` (administración y su docente).
- Inicio no muestra reservas de fichas desactivadas; en Clases salen con la etiqueta "Desactivado" (historia intacta).
- Para activarlo: correr `043_reservas_a_nombre_del_nino.sql` (dice cuántas reservas unió). No hay funciones que desplegar.

## Pendiente

- Que la tarea de la mañana y /profe/ lean la historia del desarrollo (si Camilo lo pide).
- Traer las respuestas de la historia que las familias ya dieron en la plataforma anterior.
- Juegos con los errores propios de cada estudiante.
- Pagos con Bold: esperan la confirmación de Bold sobre Bre-B y el webhook.
- Texto de la autorización de la app, aprobado por el abogado.

## Panel administrativo: rediseño (22 dic 2026)

Aprobado por Camilo con la imagen `disenos/panel-admin-propuesta.png` (carpeta del proyecto). Barra
lateral con íconos (azul profundo, solo colores oficiales y planos) y estas secciones:

- **Inicio** (`inicio.js`): clases de hoy, registros nuevos, sugerencias de los profes y tres números.
  "Por revisar" (planes de línea base listos y familias sin autorización) se apaga con `IN_POR_REVISAR = false`.
- **Clases** y **Reservas y horarios**: como antes.
- **Niños** (`ninos.js`): una tarjeta por niño con su estado y su ficha con carpetas de Drive
  (antes "Carpetas y profes"), familia y app, profe y línea base, y desactivar. "La familia puede ver
  la app" se apaga con `NN_APP_VISIBLE = false`.
- **Familias** y **Equipo**: cuentas, autorizaciones y personas (antes "Fichas y cuentas").

No usa funciones nuevas de la base. Los docentes solo ven Clases.
