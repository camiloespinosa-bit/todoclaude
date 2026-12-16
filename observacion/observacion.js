// Observación del estudiante (línea base y seguimiento) — El Gimnasio del Cerebro.
// El docente abre la observación en observacion/docente.html y el estudiante la hace en el
// gimnasio, en este mismo dispositivo, con el enlace personal (observacion/#t=...).
//
// Seguridad:
// - El enlace va después de "#": el navegador no lo manda al servidor de la página, solo a Supabase.
//   Al abrirlo se quita de la barra de direcciones (queda solo en esta pestaña).
// - Solo se usan las funciones obs_ver y obs_guardar (supabase/migrations/022 y 026), que piden el
//   enlace. El estudiante no ve puntajes: el índice lo calcula y lo guarda el servidor.
// - Todo se pinta como texto (textContent), nunca como HTML.

const CONFIG = window.CONFIG_RESERVAS ?? {};
const VERSION_APP = "obs-dc-2026-12-16";
const CLAVE_TOKEN = "observacion-enlace";
const PREFIJO_PENDIENTE = "observacion-pendiente-";

const $ = (id) => document.getElementById(id);
const zona = $("zona");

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

function leerToken() {
  const enHash = new URLSearchParams(location.hash.replace(/^#/, "")).get("t");
  if (enHash) {
    try { sessionStorage.setItem(CLAVE_TOKEN, enHash); } catch { /* sin almacenamiento */ }
    history.replaceState(null, "", location.pathname + location.search);
    return enHash.toLowerCase();
  }
  try { return (sessionStorage.getItem(CLAVE_TOKEN) ?? "").toLowerCase(); } catch { return ""; }
}

async function rpc(funcion, args) {
  const r = await fetch(`${CONFIG.supabaseUrl}/rest/v1/rpc/${funcion}`, {
    method: "POST",
    headers: { apikey: CONFIG.supabaseAnonKey, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const datos = await r.json().catch(() => null);
  if (!r.ok) {
    const texto = datos?.message ?? "";
    throw new Error(["ENLACE_INVALIDO", "TAREA_INVALIDA", "DATOS_INVALIDOS"].find((c) => texto.includes(c)) ?? "RED");
  }
  return datos;
}

// Resultados que no se pudieron guardar (sin señal): quedan en este navegador hasta que se guarden.
function pendientes(token) {
  const lista = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const clave = localStorage.key(i);
      if (clave?.startsWith(PREFIJO_PENDIENTE + token.slice(0, 16))) lista.push(clave);
    }
  } catch { /* sin almacenamiento */ }
  return lista;
}

async function guardar(token, tarea, datos) {
  const clave = `${PREFIJO_PENDIENTE}${token.slice(0, 16)}-${tarea}`;
  try { localStorage.setItem(clave, JSON.stringify(datos)); } catch { /* sin almacenamiento */ }
  for (let intento = 0; intento < 3; intento++) {
    try {
      await rpc("obs_guardar", { p_token: token, p_tarea: tarea, p_metricas: datos, p_version_app: VERSION_APP });
      try { localStorage.removeItem(clave); } catch { /* nada */ }
      return true;
    } catch (e) {
      if (e.message !== "RED") throw e;
      await new Promise((ok) => setTimeout(ok, 1500 * (intento + 1)));
    }
  }
  return false;
}

async function guardarPendientes(token) {
  for (const clave of pendientes(token)) {
    const tarea = clave.slice(clave.lastIndexOf("-critica.") + 1);
    let datos = null;
    try { datos = JSON.parse(localStorage.getItem(clave)); } catch { /* dañado */ }
    if (!datos || !tarea) continue;
    try { await guardar(token, tarea, datos); } catch { /* lo intenta la próxima vez */ }
  }
}

// ---------- Pantallas ----------
function aviso(titulo, texto) {
  const caja = crear("section", "obs-aviso");
  caja.append(crear("h1", "", titulo));
  if (texto) caja.append(crear("p", "", texto));
  zona.replaceChildren(caja);
}

let enCurso = false;
window.addEventListener("beforeunload", (ev) => { if (enCurso) { ev.preventDefault(); ev.returnValue = ""; } });

async function lista(token) {
  let info;
  try {
    info = await rpc("obs_ver", { p_token: token });
  } catch {
    aviso("No hay conexión", "Revisa el internet y vuelve a cargar la página.");
    return;
  }
  if (!info) {
    aviso("Este enlace ya no sirve", "Pídele al profe que abra la observación otra vez.");
    return;
  }
  const tareas = (info.tareas ?? []).filter((t) => window.TAREAS_DC[t.id]);
  const siguiente = tareas.find((t) => !t.hecha);

  const caja = crear("section", "obs-inicio");
  caja.append(crear("h1", "", `¡Hola, ${info.nombre}!`));
  caja.append(crear("p", "obs-intro", siguiente
    ? "Vas a hacer unos retos para conocer cómo piensas hoy. No es un examen: no hay notas. Haz cada uno con calma y con toda tu atención."
    : "¡Terminaste todos los retos! Gracias. Avísale al profe."));
  const ol = crear("ol", "obs-lista");
  for (const t of tareas) {
    const li = crear("li", t.hecha ? "obs-lista__item obs-lista__item--hecha" : "obs-lista__item");
    li.append(crear("span", "obs-lista__nombre", t.nombre));
    if (t.hecha) li.append(crear("span", "obs-lista__marca", "✓ Hecho"));
    else if (t === siguiente) li.append(boton("boton boton--primario", "Empezar", () => instrucciones(token, t)));
    else li.append(crear("span", "obs-lista__marca obs-lista__marca--espera", "Después"));
    ol.append(li);
  }
  caja.append(ol);
  zona.replaceChildren(caja);
}

function instrucciones(token, tarea) {
  const def = window.TAREAS_DC[tarea.id];
  const caja = crear("section", "obs-instrucciones");
  caja.append(crear("h1", "", tarea.nombre));
  const ul = crear("ol", "");
  for (const paso of def.instrucciones) ul.append(crear("li", "", paso));
  caja.append(ul);
  caja.append(crear("p", "obs-ejemplo", def.ejemplo));
  const acciones = crear("div", "obs-acciones");
  acciones.append(
    boton("boton boton--fantasma", "Volver", () => lista(token)),
    boton("boton boton--primario", "Estoy listo", () => correr(token, tarea)),
  );
  caja.append(acciones);
  zona.replaceChildren(caja);
}

async function correr(token, tarea) {
  enCurso = true;
  document.body.classList.add("obs-en-tarea");
  let datos;
  try {
    datos = await window.TAREAS_DC[tarea.id].correr(zona);
  } finally {
    document.body.classList.remove("obs-en-tarea");
  }
  aviso("Guardando...", "");
  let ok = false;
  try {
    ok = await guardar(token, tarea.id, datos);
  } catch (e) {
    enCurso = false;
    aviso("No se pudo guardar", e.message === "ENLACE_INVALIDO"
      ? "La observación se cerró o venció. Avísale al profe."
      : "Avísale al profe.");
    return;
  }
  enCurso = false;
  if (!ok) {
    const caja = crear("section", "obs-aviso");
    caja.append(crear("h1", "", "No hay conexión"));
    caja.append(crear("p", "", "Tu reto quedó guardado en este dispositivo. Cuando vuelva el internet, toca Reintentar."));
    caja.append(boton("boton boton--primario", "Reintentar", async () => { await guardarPendientes(token); lista(token); }));
    zona.replaceChildren(caja);
    return;
  }
  const caja = crear("section", "obs-aviso obs-aviso--bien");
  caja.append(crear("h1", "", "¡Reto terminado!"));
  caja.append(crear("p", "", "Respira un momento. Cuando estés listo, sigue con el próximo."));
  caja.append(boton("boton boton--primario", "Continuar", () => lista(token)));
  zona.replaceChildren(caja);
}

// ---------- Inicio ----------
(async () => {
  const token = leerToken();
  if (!/^[0-9a-f]{64}$/.test(token)) {
    aviso("Falta el enlace", "Esta página se abre con el enlace que crea el profe.");
    return;
  }
  if (!CONFIG.supabaseUrl) {
    aviso("Falta la conexión", "La página todavía no está conectada a Supabase.");
    return;
  }
  await guardarPendientes(token);
  lista(token);
})();
