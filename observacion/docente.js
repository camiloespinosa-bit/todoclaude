// Observaciones (página del docente) — El Gimnasio del Cerebro.
// El docente crea la ficha del estudiante, abre la observación y la empieza en este mismo
// dispositivo (o copia el enlace para la tableta del gimnasio). Después ve el índice y el semáforo.
//
// Seguridad:
// - Inicio de sesión con Supabase Auth (el mismo usuario del panel de reservas y del registro).
// - Solo se usan las funciones est_* y obs_* de supabase/migrations/022 y 026, que revisan que
//   quien llama sea docente.
// - El enlace del estudiante sale una sola vez de la base de datos. Se guarda solo en esta pestaña
//   (sessionStorage) para poder retomarlo si el estudiante hace una pausa.
// - Todo se pinta como texto (textContent), nunca como HTML.

const CONFIG = window.CONFIG_RESERVAS ?? {};
const ZONA = "America/Bogota";
const CLAVE_SESION = "panel-docente-sesion"; // la misma del panel y del registro
const CLAVE_ENLACES = "observacion-enlaces-docente";

const FASES = { sensorial: "Sensorial", ludica: "Lúdica", logica: "Lógica", critica: "Crítica", experta: "Experta", adulto_vital: "Adulto Vital" };
const PROGRAMAS = { fase_cca: "Fase CCA", individualizado: "Individualizado", adultos: "Inglés adultos", aviacion: "Aviación" };
const TIPOS = { linea_base: "Línea base", seguimiento: "Seguimiento" };
const SEMAFORO = { avanzado: "Avanzado", esperado: "Esperado", en_desarrollo: "En desarrollo", necesita_atencion: "Necesita atención" };

const ERRORES = {
  NO_AUTORIZADO: "Tu usuario no tiene acceso a las observaciones.",
  FUNCION_FALTA: "Falta activar esta parte en Supabase (ver observaciones/README.md).",
  DATOS_INVALIDOS: "Revisa la ficha: el código va de 2 a 8 letras o números, y falta el nombre, la fase o el programa.",
  CODIGO_EN_USO: "Ese código ya lo tiene otra ficha.",
  FECHA_INVALIDA: "Revisa el mes de nacimiento.",
  ESTUDIANTE_NO_EXISTE: "Esa ficha ya no está activa.",
  SIN_AUTORIZACION: "Falta la autorización de la familia para observaciones. El texto todavía espera al abogado; mientras tanto solo se pueden usar fichas de prueba.",
  FASE_SIN_TAREAS: "Por ahora solo hay retos para la Fase Crítica (11 a 15 años).",
  YA_HAY_UNA_ABIERTA: "Este estudiante ya tiene una observación empezada. Ciérrala primero o termínala con su enlace.",
  SESION_NO_EXISTE: "Esa observación ya no existe.",
};

// ---------- Utilidades ----------
const $ = (id) => document.getElementById(id);

function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

function boton(clase, texto, alTocar) {
  const b = crear("button", clase, texto);
  b.type = "button";
  b.addEventListener("click", alTocar);
  return b;
}

function formatearInstante(iso) {
  return new Intl.DateTimeFormat("es-CO", { timeZone: ZONA, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

function leerJSON(almacen, clave) {
  try { return JSON.parse(almacen.getItem(clave)); } catch { return null; }
}

function escribirJSON(almacen, clave, valor) {
  try {
    if (valor === null) almacen.removeItem(clave);
    else almacen.setItem(clave, JSON.stringify(valor));
  } catch { /* sin almacenamiento */ }
}

// Enlaces de observaciones abiertas en esta pestaña: { [sesionId]: token }
const enlaces = () => leerJSON(sessionStorage, CLAVE_ENLACES) ?? {};
function guardarEnlace(sesionId, token) {
  const e = enlaces();
  if (token) e[sesionId] = token; else delete e[sesionId];
  escribirJSON(sessionStorage, CLAVE_ENLACES, e);
}
const urlEstudiante = (token) => new URL(`./#t=${token}`, location.href).href;

// ---------- Sesión (Supabase Auth) ----------
let sesionActual = leerJSON(localStorage, CLAVE_SESION);

function guardarSesion(sesion) {
  escribirJSON(localStorage, CLAVE_SESION, sesion);
  sesionActual = sesion;
}

async function pedirToken(tipo, cuerpo) {
  const r = await fetch(`${CONFIG.supabaseUrl}/auth/v1/token?grant_type=${tipo}`, {
    method: "POST",
    headers: { apikey: CONFIG.supabaseAnonKey, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  const datos = await r.json().catch(() => null);
  if (!r.ok) throw new Error(datos?.error_description ?? datos?.msg ?? "No se pudo iniciar sesión");
  return { access_token: datos.access_token, refresh_token: datos.refresh_token, correo: datos.user?.email ?? "" };
}

async function renovarSesion() {
  if (!sesionActual?.refresh_token) return false;
  try {
    guardarSesion(await pedirToken("refresh_token", { refresh_token: sesionActual.refresh_token }));
    return true;
  } catch {
    return false;
  }
}

async function rpc(funcion, args, reintento = true) {
  const r = await fetch(`${CONFIG.supabaseUrl}/rest/v1/rpc/${funcion}`, {
    method: "POST",
    headers: {
      apikey: CONFIG.supabaseAnonKey,
      Authorization: `Bearer ${sesionActual?.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args ?? {}),
  });
  if (r.status === 401 && reintento && (await renovarSesion())) return rpc(funcion, args, false);
  const datos = await r.json().catch(() => null);
  if (!r.ok) {
    let codigo = Object.keys(ERRORES).find((c) => (datos?.message ?? "").includes(c));
    if (!codigo && r.status === 404) codigo = "FUNCION_FALTA";
    if (r.status === 401 || codigo === "NO_AUTORIZADO") {
      guardarSesion(null);
      mostrarEntrar(ERRORES.NO_AUTORIZADO + " Entra de nuevo con tu usuario de docente.");
      throw new Error("NO_AUTORIZADO");
    }
    throw new Error(codigo ? ERRORES[codigo] : "No se pudo completar. Revisa la conexión e inténtalo otra vez.");
  }
  return datos;
}

// ---------- Pantallas ----------
const secciones = ["entrar", "paso-fichas", "form-ficha", "paso-resultados"];
function mostrar(id) {
  for (const s of secciones) $(s).hidden = s !== id;
  $("btn-salir").hidden = id === "entrar";
  window.scrollTo(0, 0);
}

function mostrarEntrar(mensaje = "") {
  mostrar("entrar");
  $("mensaje-entrar").textContent = mensaje;
}

let fichas = [];

async function mostrarFichas(mensaje = "") {
  mostrar("paso-fichas");
  const lista = $("lista-fichas");
  const aviso = $("mensaje-fichas");
  lista.replaceChildren();
  aviso.textContent = "Cargando...";
  try {
    fichas = (await rpc("est_lista")) ?? [];
  } catch (e) {
    if (e.message !== "NO_AUTORIZADO") aviso.textContent = e.message;
    return;
  }
  aviso.textContent = mensaje || (fichas.length ? "" : "Todavía no hay fichas. Crea la primera con \"+ Nueva ficha\".");
  for (const f of fichas) lista.append(pintarFicha(f));
}

function pintarFicha(f) {
  const li = crear("li", "obs-ficha");
  const cabeza = crear("div", "obs-ficha__cabeza");
  cabeza.append(crear("strong", "", f.nombre), crear("span", "obs-ficha__dato", `${f.codigo} · ${FASES[f.fase] ?? f.fase} · ${PROGRAMAS[f.programa] ?? f.programa}`));
  if (f.es_prueba) cabeza.append(crear("span", "obs-ficha__prueba", "Prueba"));
  else cabeza.append(f.obs_autorizado
    ? crear("span", "obs-ficha__ok", "Autorizado")
    : crear("span", "obs-ficha__falta", "Falta autorización"));
  li.append(cabeza);

  const sesiones = crear("ul", "obs-sesiones");
  const misEnlaces = enlaces();
  for (const s of f.observaciones ?? []) {
    const fila = crear("li", "obs-sesion");
    fila.append(crear("span", "", `${TIPOS[s.tipo] ?? s.tipo} · ${formatearInstante(s.creado_en)} · ${s.tareas_hechas} retos`));
    if (s.abierta) {
      fila.append(crear("span", "obs-sesion__abierta", "Abierta"));
      if (misEnlaces[s.id]) fila.append(boton("boton boton--primario boton--chico", "Seguir en este dispositivo", () => empezar(misEnlaces[s.id])));
      fila.append(boton("boton boton--fantasma boton--chico", "Cerrar", () => cerrar(s)));
    }
    if (s.tareas_hechas > 0) fila.append(boton("boton boton--fantasma boton--chico", "Ver resultados", () => verResultados(f, s)));
    sesiones.append(fila);
  }
  if (sesiones.children.length) li.append(sesiones);

  const acciones = crear("div", "obs-ficha__acciones");
  const hayAbierta = (f.observaciones ?? []).some((s) => s.abierta);
  if (!hayAbierta) acciones.append(boton("boton boton--primario boton--chico", "Abrir observación", (ev) => abrir(f, li, ev.currentTarget)));
  acciones.append(boton("boton boton--fantasma boton--chico", "Editar ficha", () => editarFicha(f)));
  li.append(acciones);
  return li;
}

// ---------- Observaciones ----------
function empezar(token) {
  // replace: con "atrás" el estudiante no vuelve a esta página.
  location.replace(urlEstudiante(token));
}

async function abrir(f, li, btn) {
  btn.disabled = true;
  $("mensaje-fichas").textContent = "";
  let s;
  try {
    s = await rpc("obs_sesion_crear", { p_estudiante: f.id });
  } catch (e) {
    btn.disabled = false;
    if (e.message !== "NO_AUTORIZADO") $("mensaje-fichas").textContent = `${f.nombre}: ${e.message}`;
    return;
  }
  guardarEnlace(s.id, s.token);
  btn.remove();
  const caja = crear("div", "obs-enlace");
  caja.append(crear("p", "", `Observación abierta (${TIPOS[s.tipo] ?? s.tipo}). El enlace sirve 14 días o hasta que la cierres.`));
  const acciones = crear("div", "obs-ficha__acciones");
  acciones.append(
    boton("boton boton--primario boton--chico", "Empezar en este dispositivo", () => empezar(s.token)),
    boton("boton boton--fantasma boton--chico", "Copiar enlace para otra tableta", async (ev) => {
      try {
        await navigator.clipboard.writeText(urlEstudiante(s.token));
        ev.currentTarget.textContent = "Copiado";
      } catch {
        ev.currentTarget.textContent = "Este navegador no dejó copiar";
      }
    }),
  );
  caja.append(acciones);
  li.append(caja);
}

async function cerrar(s) {
  if (s.tareas_hechas < 5 && !confirm("¿Cerrar esta observación? El enlace dejará de servir.")) return;
  try {
    await rpc("obs_sesion_cerrar", { p_sesion: s.id });
    guardarEnlace(s.id, null);
    await mostrarFichas("Observación cerrada.");
  } catch (e) {
    if (e.message !== "NO_AUTORIZADO") $("mensaje-fichas").textContent = e.message;
  }
}

async function verResultados(f, s) {
  mostrar("paso-resultados");
  $("titulo-resultados").textContent = `${f.nombre} · ${TIPOS[s.tipo] ?? s.tipo} · ${formatearInstante(s.creado_en)}`;
  const cuerpo = $("tabla-resultados");
  cuerpo.replaceChildren();
  let filas;
  try {
    filas = (await rpc("obs_resultados_ver", { p_sesion: s.id })) ?? [];
  } catch (e) {
    if (e.message !== "NO_AUTORIZADO") cuerpo.append(crear("tr", "", e.message));
    return;
  }
  for (const r of filas) {
    const tr = crear("tr");
    tr.append(crear("td", "", r.nombre));
    tr.append(crear("td", "", r.indice ?? "Sin dato"));
    const td = crear("td");
    if (r.semaforo) td.append(crear("span", `obs-semaforo obs-semaforo--${r.semaforo}`, SEMAFORO[r.semaforo] ?? r.semaforo));
    else td.textContent = "Sin dato";
    tr.append(td);
    cuerpo.append(tr);
  }
}

// ---------- Ficha ----------
let fichaEditando = null;
let piCargados = false;

async function cargarPi() {
  if (piCargados) return;
  try {
    const lista = (await rpc("pi_estudiantes_lista")) ?? [];
    const sel = $("form-ficha").elements.pi;
    for (const p of lista) sel.append(new Option(`${p.nombre} (${p.codigo})`, p.id));
    piCargados = true;
  } catch { /* sin programas individualizados: el campo queda en "No" */ }
}

async function editarFicha(f) {
  fichaEditando = f;
  const form = $("form-ficha");
  form.reset();
  $("mensaje-ficha").textContent = "";
  $("titulo-ficha").textContent = f ? `Editar ficha de ${f.nombre}` : "Nueva ficha";
  mostrar("form-ficha");
  await cargarPi();
  const el = form.elements;
  if (f) {
    el.codigo.value = f.codigo;
    el.nombre.value = f.nombre;
    el.nacimiento.value = f.nacimiento_mes ? f.nacimiento_mes.slice(0, 7) : "";
    el.fase.value = f.fase;
    el.programa.value = f.programa;
    el.nivel.value = f.nivel ?? "";
    el.pi.value = f.pi_estudiante_id ?? "";
    el.prueba.checked = !!f.es_prueba;
  }
  el.codigo.focus();
}

$("form-ficha").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const el = ev.currentTarget.elements;
  const enviar = ev.currentTarget.querySelector("button[type=submit]");
  enviar.disabled = true;
  $("mensaje-ficha").textContent = "Guardando...";
  try {
    await rpc("est_guardar", {
      p_id: fichaEditando?.id ?? null,
      p_codigo: el.codigo.value.trim().toUpperCase(),
      p_nombre: el.nombre.value.trim(),
      p_nacimiento_mes: el.nacimiento.value ? `${el.nacimiento.value}-01` : null,
      p_fase: el.fase.value,
      p_programa: el.programa.value,
      p_nivel: el.nivel.value || null,
      p_pi_estudiante: el.pi.value || null,
      p_es_prueba: el.prueba.checked,
    });
    await mostrarFichas("Ficha guardada.");
  } catch (e) {
    if (e.message !== "NO_AUTORIZADO") $("mensaje-ficha").textContent = e.message;
  } finally {
    enviar.disabled = false;
  }
});

// ---------- Botones ----------
$("btn-nueva").addEventListener("click", () => editarFicha(null));
$("btn-cancelar").addEventListener("click", () => mostrarFichas());
$("btn-volver").addEventListener("click", () => mostrarFichas());
$("btn-salir").addEventListener("click", () => {
  guardarSesion(null);
  escribirJSON(sessionStorage, CLAVE_ENLACES, null);
  mostrarEntrar();
});

$("form-entrar").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.currentTarget.elements;
  const b = ev.currentTarget.querySelector("button");
  b.disabled = true;
  $("mensaje-entrar").textContent = "";
  try {
    guardarSesion(await pedirToken("password", { email: f.correo.value.trim(), password: f.clave.value }));
    f.clave.value = "";
    await mostrarFichas();
  } catch (e) {
    $("mensaje-entrar").textContent = e.message === "Invalid login credentials" ? "Correo o contraseña incorrectos." : e.message;
  } finally {
    b.disabled = false;
  }
});

// ---------- Inicio ----------
if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) mostrarEntrar("Falta configurar Supabase en reservas/config.js.");
else if (sesionActual?.access_token) mostrarFichas();
else mostrarEntrar();
