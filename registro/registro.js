// Registro de clase — El Gimnasio del Cerebro (programas individualizados).
// El facilitador lo llena en el celular al terminar la clase. Reemplaza la foto del
// "Registro rápido" escrito a mano.
//
// Seguridad:
// - Inicio de sesión con Supabase Auth (el mismo usuario del panel de reservas).
// - Los datos se leen y guardan solo con las funciones pi_* de
//   supabase/migrations/018_registro_clases.sql, que revisan que quien llama sea docente.
// - Todo se pinta como texto (textContent), nunca como HTML.
// - El borrador sin guardar queda en este navegador hasta que se guarda o se toca "Salir".

const CONFIG = window.CONFIG_RESERVAS ?? {};
const ZONA = "America/Bogota";
const CLAVE_SESION = "panel-docente-sesion"; // la misma del panel: si ya entraste allí, entras aquí
const PREFIJO_BORRADOR = "registro-borrador-";

// ---------- Utilidades ----------
function hoyEnBogota() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// Fecha corta en Bogotá a partir de un instante (por ejemplo "2026-12-10T02:30:00Z").
function formatearInstante(iso) {
  return new Intl.DateTimeFormat("es-CO", { timeZone: ZONA, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
}

function formatearFecha(fecha) {
  return new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" })
    .format(new Date(`${fecha}T12:00:00Z`));
}

function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

function leerJSON(clave) {
  try { return JSON.parse(localStorage.getItem(clave)); } catch { return null; }
}

function escribirJSON(clave, valor) {
  try {
    if (valor === null) localStorage.removeItem(clave);
    else localStorage.setItem(clave, JSON.stringify(valor));
  } catch { /* sin almacenamiento: no pasa nada */ }
}

// ---------- Sesión (Supabase Auth) ----------
let sesionActual = leerJSON(CLAVE_SESION);

function guardarSesion(sesion) {
  escribirJSON(CLAVE_SESION, sesion);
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

const ERRORES = {
  NO_AUTORIZADO: "Tu usuario no tiene acceso al registro.",
  FUNCION_FALTA: "Falta activar esta parte en Supabase (ver registro/README.md).",
  ESTUDIANTE_NO_EXISTE: "Ese estudiante no está activo.",
  FECHA_INVALIDA: "Revisa la fecha: no puede ser futura.",
  OBJETIVOS_INVALIDOS: "Revisa los objetivos: cada uno necesita texto, y \"logró\" no puede ser mayor que \"de\".",
};

// Llama una función pi_* de la base de datos con la sesión del docente.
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
    if (!codigo && r.status === 404) codigo = "FUNCION_FALTA"; // la migración todavía no se corrió
    if (r.status === 401 || codigo === "NO_AUTORIZADO") {
      guardarSesion(null);
      mostrarEntrar(ERRORES.NO_AUTORIZADO + " Entra de nuevo con tu usuario de docente.");
      throw new Error("NO_AUTORIZADO");
    }
    throw new Error(codigo ? ERRORES[codigo] : "No se pudo guardar. Revisa la conexión e inténtalo otra vez.");
  }
  return datos;
}

// ---------- Elementos ----------
const $ = (id) => document.getElementById(id);
const seccionEntrar = $("entrar");
const pasoEstudiante = $("paso-estudiante");
const formRegistro = $("form-registro");
const pasoHistoria = $("paso-historia");
const pasoAutorizaciones = $("paso-autorizaciones");
const btnSalir = $("btn-salir");
const contObjetivos = $("objetivos");
const mensajeRegistro = $("mensaje-registro");

let estudiante = null;  // { id, codigo, nombre, programa, ultima_clase }
let historia = [];      // registros anteriores del estudiante
let caritas = { animo_llega: null, animo_durante: null, animo_termina: null };

// ---------- Pantallas ----------
function mostrarEntrar(mensaje = "") {
  seccionEntrar.hidden = false;
  pasoEstudiante.hidden = true;
  formRegistro.hidden = true;
  pasoHistoria.hidden = true;
  pasoAutorizaciones.hidden = true;
  btnSalir.hidden = true;
  $("mensaje-entrar").textContent = mensaje;
}

async function mostrarEstudiantes() {
  seccionEntrar.hidden = true;
  formRegistro.hidden = true;
  pasoHistoria.hidden = true;
  pasoEstudiante.hidden = false;
  btnSalir.hidden = false;
  const lista = $("lista-estudiantes");
  const mensaje = $("mensaje-estudiantes");
  lista.replaceChildren();
  mensaje.textContent = "Cargando...";
  let estudiantes;
  try {
    estudiantes = (await rpc("pi_estudiantes_lista")) ?? [];
  } catch (e) {
    if (e.message !== "NO_AUTORIZADO") mensaje.textContent = e.message;
    return;
  }
  mensaje.textContent = estudiantes.length ? "" : "No hay estudiantes activos. Agrégalos en Supabase (ver registro/README.md).";
  for (const est of estudiantes) {
    const boton = crear("button", "reg-estudiante");
    boton.type = "button";
    boton.append(crear("strong", "", est.nombre));
    const detalle = [est.programa, est.ultima_clase ? `última: clase ${est.ultima_clase}` : "sin registros"].filter(Boolean).join(" · ");
    boton.append(crear("small", "", detalle));
    boton.addEventListener("click", () => abrirRegistro(est));
    lista.append(boton);
  }
  mostrarAutorizaciones();
}

// ---------- Autorizaciones de las familias ----------
const RESPUESTAS = [
  ["participacion", "Participación"],
  ["datos_sensibles", "Salud y desarrollo"],
  ["herramientas_digitales", "Drive e IA"],
  ["fotos_familia", "Fotos para la familia"],
  ["whatsapp", "WhatsApp"],
];
const REDES = { con_cara: "Redes: sí, con cara", sin_cara: "Redes: sí, sin cara", no: "Redes: no" };

function enlaceFamilia(token) {
  return `${new URL("../autorizacion/", location.href).href}#t=${token}`;
}

async function mostrarAutorizaciones() {
  const lista = $("lista-autorizaciones");
  const mensaje = $("mensaje-autorizaciones");
  pasoAutorizaciones.hidden = false;
  lista.replaceChildren();
  mensaje.textContent = "Cargando...";
  let filas;
  try {
    filas = (await rpc("pi_autorizaciones_estado")) ?? [];
  } catch (e) {
    if (e.message !== "NO_AUTORIZADO") mensaje.textContent = e.message;
    return;
  }
  mensaje.textContent = "";
  for (const est of filas) {
    const li = crear("li", "reg-aut__fila");
    const cabeza = crear("div", "reg-aut__cabeza");
    cabeza.append(crear("strong", "", est.nombre));
    const a = est.autorizacion;
    if (a) {
      cabeza.append(crear("span", "reg-aut__ok", `Firmada ${formatearInstante(a.aceptado_en)} · ${a.firma_parentesco}`));
    } else if (est.enlace_vence) {
      cabeza.append(crear("span", "reg-aut__pendiente", `Enlace enviado, vence ${formatearInstante(est.enlace_vence)}`));
    } else {
      cabeza.append(crear("span", "reg-aut__pendiente", "Sin autorización"));
    }
    li.append(cabeza);
    if (a) {
      const chips = crear("div", "reg-aut__chips");
      for (const [campo, texto] of RESPUESTAS) {
        chips.append(crear("span", a[campo] ? "reg-aut__si" : "reg-aut__no", `${texto}: ${a[campo] ? "sí" : "no"}`));
      }
      chips.append(crear("span", a.fotos_redes === "no" ? "reg-aut__no" : "reg-aut__si", REDES[a.fotos_redes] ?? ""));
      li.append(chips);
      if (!a.datos_sensibles || !a.herramientas_digitales) {
        li.append(crear("p", "reg-aut__aviso", "Ojo: esta familia no autorizó todo. No subas a Drive ni pases por la IA lo que no autorizó."));
      }
    }
    const boton = crear("button", "boton boton--fantasma boton--chico", a || est.enlace_vence ? "Crear enlace nuevo" : "Crear enlace");
    boton.type = "button";
    const caja = crear("div", "reg-aut__enlace");
    caja.hidden = true;
    boton.addEventListener("click", () => crearEnlace(est, boton, caja));
    li.append(boton, caja);
    lista.append(li);
  }
}

async function crearEnlace(est, boton, caja) {
  if (est.autorizacion && !confirm(`${est.nombre} ya tiene una autorización firmada. ¿Crear un enlace para firmar otra vez (por ejemplo, si la familia quiere cambiar algo)?`)) return;
  boton.disabled = true;
  caja.hidden = false;
  caja.replaceChildren(crear("p", "panel-ayuda", "Creando el enlace..."));
  try {
    const r = await rpc("pi_autorizacion_enlace_crear", { p_estudiante: est.id });
    const enlace = enlaceFamilia(r.token);
    const texto = `Hola. Este es el consentimiento informado y la autorización de datos del programa de ${est.nombre} en El Gimnasio del Cerebro. Léelo con calma y fírmalo desde el celular: ${enlace} (sirve una sola vez y vence en 14 días). Si tienes preguntas, escríbenos por aquí.`;
    const campo = document.createElement("input");
    campo.type = "text";
    campo.readOnly = true;
    campo.value = enlace;
    campo.className = "reg-aut__campo";
    campo.setAttribute("aria-label", `Enlace para la familia de ${est.nombre}`);
    const copiar = crear("button", "boton boton--fantasma boton--chico", "Copiar mensaje");
    copiar.type = "button";
    copiar.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(texto); copiar.textContent = "Copiado"; } catch { campo.select(); }
    });
    const whatsapp = crear("a", "boton boton--primario boton--chico", "Enviar por WhatsApp");
    whatsapp.href = `https://wa.me/?text=${encodeURIComponent(texto)}`;
    whatsapp.target = "_blank";
    whatsapp.rel = "noopener";
    caja.replaceChildren(
      crear("p", "panel-ayuda", "Este enlace solo se muestra ahora. Mándalo ya; si lo pierdes, crea otro."),
      campo, crear("div", "reg-aut__botones"),
    );
    caja.lastChild.append(whatsapp, copiar);
  } catch (e) {
    if (e.message !== "NO_AUTORIZADO") caja.replaceChildren(crear("p", "panel-mensaje", e.message));
  } finally {
    boton.disabled = false;
  }
}

// ---------- Formulario ----------
function pintarCaritas() {
  for (const grupo of formRegistro.querySelectorAll(".reg-caritas")) {
    for (const boton of grupo.querySelectorAll(".reg-carita")) {
      boton.setAttribute("aria-pressed", String(caritas[grupo.dataset.campo] === Number(boton.dataset.valor)));
    }
  }
}

function prepararCaritas() {
  for (const grupo of formRegistro.querySelectorAll(".reg-caritas")) {
    const campo = grupo.dataset.campo;
    for (let v = 1; v <= 5; v++) {
      const boton = crear("button", "reg-carita", String(v));
      boton.type = "button";
      boton.dataset.valor = String(v);
      boton.setAttribute("aria-label", `${grupo.firstElementChild.textContent}: ${v}`);
      boton.addEventListener("click", () => {
        caritas[campo] = caritas[campo] === v ? null : v; // tocar otra vez la borra
        pintarCaritas();
        guardarBorrador();
      });
      grupo.append(boton);
    }
  }
}

function agregarObjetivo(obj = {}) {
  const fila = crear("div", "reg-objetivo");
  const campo = (texto, nombre, tipo, extra = {}) => {
    const label = crear("label", extra.clase ?? "", texto);
    const input = document.createElement("input");
    input.name = nombre;
    input.type = tipo;
    Object.assign(input, extra.attrs ?? {});
    if (obj[nombre] !== undefined && obj[nombre] !== null) input.value = obj[nombre];
    input.addEventListener("input", guardarBorrador);
    label.append(input);
    return label;
  };
  fila.append(
    campo("Objetivo", "texto", "text", { clase: "reg-texto-obj", attrs: { maxLength: 200, placeholder: "Ej.: lee la, le, li, lo, lu" } }),
    campo("Logró", "logrado", "number", { attrs: { min: 0, max: 50, inputMode: "numeric" } }),
    campo("de", "total", "number", { attrs: { min: 1, max: 50, inputMode: "numeric" } }),
  );
  const quitar = crear("button", "reg-quitar", "✕");
  quitar.type = "button";
  quitar.setAttribute("aria-label", "Quitar objetivo");
  quitar.addEventListener("click", () => { fila.remove(); guardarBorrador(); });
  fila.append(quitar);
  fila.append(campo("Nota (opcional)", "nota", "text", { clase: "reg-nota", attrs: { maxLength: 300 } }));
  contObjetivos.append(fila);
}

function leerFormulario() {
  const f = formRegistro.elements;
  const numero = (v) => (v === "" || v === null ? null : Number(v));
  const objetivos = [...contObjetivos.querySelectorAll(".reg-objetivo")]
    .map((fila) => {
      const val = (n) => fila.querySelector(`[name="${n}"]`).value.trim();
      const o = { texto: val("texto") };
      const total = numero(val("total"));
      const logrado = numero(val("logrado"));
      if (total !== null && logrado !== null) { o.total = total; o.logrado = logrado; } // sin "logró" = no se midió
      if (val("nota")) o.nota = val("nota");
      return o;
    })
    .filter((o) => o.texto);
  return {
    clase_n: numero(f.clase_n.value),
    fecha: f.fecha.value,
    ...caritas,
    objetivos,
    logro: f.logro.value.trim(),
    le_costo: f.le_costo.value.trim(),
    observaciones: f.observaciones.value.trim(),
    alerta: f.alerta.checked,
  };
}

function llenarFormulario(datos) {
  const f = formRegistro.elements;
  f.clase_n.value = datos.clase_n ?? "";
  f.fecha.value = datos.fecha ?? hoyEnBogota();
  caritas = {
    animo_llega: datos.animo_llega ?? null,
    animo_durante: datos.animo_durante ?? null,
    animo_termina: datos.animo_termina ?? null,
  };
  pintarCaritas();
  contObjetivos.replaceChildren();
  for (const o of datos.objetivos ?? []) agregarObjetivo(o);
  if (!(datos.objetivos ?? []).length) agregarObjetivo();
  f.logro.value = datos.logro ?? "";
  f.le_costo.value = datos.le_costo ?? "";
  f.observaciones.value = datos.observaciones ?? "";
  f.alerta.checked = Boolean(datos.alerta);
}

function guardarBorrador() {
  if (estudiante) escribirJSON(PREFIJO_BORRADOR + estudiante.id, leerFormulario());
}

function borrarBorradores() {
  try {
    for (const clave of Object.keys(localStorage)) if (clave.startsWith(PREFIJO_BORRADOR)) localStorage.removeItem(clave);
  } catch { /* nada */ }
}

async function abrirRegistro(est) {
  estudiante = est;
  pasoEstudiante.hidden = true;
  pasoAutorizaciones.hidden = true;
  formRegistro.hidden = false;
  mensajeRegistro.textContent = "Cargando clases anteriores...";
  $("titulo-registro").textContent = `Registro de ${est.nombre}`;
  try {
    historia = (await rpc("pi_registros_lista", { p_estudiante: est.id, p_limite: 12 })) ?? [];
  } catch (e) {
    historia = [];
    if (e.message === "NO_AUTORIZADO") return;
    mensajeRegistro.textContent = e.message;
  }
  pintarHistoria();

  const borrador = leerJSON(PREFIJO_BORRADOR + est.id);
  if (borrador) {
    llenarFormulario(borrador);
    mensajeRegistro.textContent = "Recuperé lo que llevabas escrito sin guardar.";
  } else {
    // Clase nueva: número siguiente y los mismos objetivos de la última clase (sin resultados).
    const ultima = historia[0];
    llenarFormulario({
      clase_n: (est.ultima_clase ?? 0) + 1,
      fecha: hoyEnBogota(),
      objetivos: (ultima?.objetivos ?? []).map((o) => ({ texto: o.texto, total: o.total ?? null })),
    });
    mensajeRegistro.textContent = ultima ? `Los objetivos vienen de la clase ${ultima.clase_n}: ajústalos a la guía de hoy.` : "";
  }
  formRegistro.scrollIntoView({ behavior: "smooth", block: "start" });
}

function textoCaritas(r) {
  const v = (x) => (x ?? "–");
  return `caritas ${v(r.animo_llega)} · ${v(r.animo_durante)} · ${v(r.animo_termina)}`;
}

function pintarHistoria() {
  const lista = $("historia");
  lista.replaceChildren();
  pasoHistoria.hidden = historia.length === 0;
  for (const r of historia) {
    const li = crear("li");
    const cabeza = crear("div", "reg-historia__cabeza");
    cabeza.append(crear("strong", "", `Clase ${r.clase_n}`), crear("span", "reg-historia__dato", formatearFecha(r.fecha)),
      crear("span", "reg-historia__dato", textoCaritas(r)));
    const conTotal = (r.objetivos ?? []).filter((o) => o.total);
    if (conTotal.length) {
      const logrado = conTotal.reduce((s, o) => s + (o.logrado ?? 0), 0);
      const total = conTotal.reduce((s, o) => s + o.total, 0);
      cabeza.append(crear("span", "reg-historia__dato", `${logrado} de ${total} en objetivos medidos`));
    }
    if (r.alerta) cabeza.append(crear("span", "reg-historia__alerta", "Para revisar"));
    li.append(cabeza);
    if (r.le_costo) li.append(crear("p", "reg-historia__texto", `Le costó: ${r.le_costo}`));
    const editar = crear("button", "boton boton--fantasma boton--chico reg-historia__editar", "Ver o corregir");
    editar.type = "button";
    editar.addEventListener("click", () => {
      llenarFormulario(r);
      mensajeRegistro.textContent = `Estás corrigiendo la clase ${r.clase_n}. Al guardar se reemplaza.`;
      formRegistro.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    li.append(editar);
    lista.append(li);
  }
}

function comoTexto(d) {
  const lineas = [`Registro · ${estudiante.nombre} · Clase ${d.clase_n} · ${d.fecha}`, `Caritas (llega, durante, termina): ${textoCaritas(d).replace("caritas ", "")}`, "", "Objetivos:"];
  for (const o of d.objetivos) {
    lineas.push(`- ${o.texto}${o.total ? `: ${o.logrado ?? 0} de ${o.total}` : ""}${o.nota ? ` (${o.nota})` : ""}`);
  }
  if (d.logro) lineas.push("", `Salió bien: ${d.logro}`);
  if (d.le_costo) lineas.push("", `Le costó: ${d.le_costo}`);
  if (d.observaciones) lineas.push("", `Observaciones: ${d.observaciones}`);
  if (d.alerta) lineas.push("", "Hay algo para revisar con calma.");
  return lineas.join("\n");
}

// ---------- Eventos ----------
$("form-entrar").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const f = ev.currentTarget.elements;
  const boton = ev.currentTarget.querySelector("button");
  boton.disabled = true;
  $("mensaje-entrar").textContent = "";
  try {
    guardarSesion(await pedirToken("password", { email: f.correo.value.trim(), password: f.clave.value }));
    f.clave.value = "";
    await mostrarEstudiantes();
  } catch (e) {
    $("mensaje-entrar").textContent = e.message === "Invalid login credentials" ? "Correo o contraseña incorrectos." : e.message;
  } finally {
    boton.disabled = false;
  }
});

btnSalir.addEventListener("click", () => {
  guardarSesion(null);
  borrarBorradores();
  estudiante = null;
  mostrarEntrar();
});

$("btn-otro").addEventListener("click", () => { estudiante = null; mostrarEstudiantes(); });
$("btn-objetivo").addEventListener("click", () => { agregarObjetivo(); guardarBorrador(); });
formRegistro.addEventListener("input", guardarBorrador);

$("btn-copiar").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(comoTexto(leerFormulario()));
    mensajeRegistro.textContent = "Copiado.";
  } catch {
    mensajeRegistro.textContent = "Este navegador no dejó copiar.";
  }
});

formRegistro.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const d = leerFormulario();
  if (!d.clase_n || d.clase_n < 1) { mensajeRegistro.textContent = "Falta el número de la clase."; return; }
  if (!d.fecha) { mensajeRegistro.textContent = "Falta la fecha."; return; }
  if (d.objetivos.some((o) => o.total && (o.logrado < 0 || o.logrado > o.total))) {
    mensajeRegistro.textContent = ERRORES.OBJETIVOS_INVALIDOS;
    return;
  }
  const boton = $("btn-guardar");
  boton.disabled = true;
  mensajeRegistro.textContent = "Guardando...";
  try {
    await rpc("pi_registro_guardar", {
      p_estudiante: estudiante.id, p_clase_n: d.clase_n, p_fecha: d.fecha,
      p_animo_llega: d.animo_llega, p_animo_durante: d.animo_durante, p_animo_termina: d.animo_termina,
      p_objetivos: d.objetivos, p_logro: d.logro, p_le_costo: d.le_costo,
      p_observaciones: d.observaciones, p_alerta: d.alerta,
    });
    escribirJSON(PREFIJO_BORRADOR + estudiante.id, null);
    estudiante.ultima_clase = Math.max(estudiante.ultima_clase ?? 0, d.clase_n);
    historia = (await rpc("pi_registros_lista", { p_estudiante: estudiante.id, p_limite: 12 })) ?? [];
    pintarHistoria();
    mensajeRegistro.textContent = `Registro de la clase ${d.clase_n} guardado.`;
  } catch (e) {
    if (e.message !== "NO_AUTORIZADO") mensajeRegistro.textContent = `${e.message} Lo que escribiste sigue guardado en este celular.`;
  } finally {
    boton.disabled = false;
  }
});

// ---------- Inicio ----------
prepararCaritas();
if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) mostrarEntrar("Falta configurar Supabase en reservas/config.js.");
else if (sesionActual?.access_token) mostrarEstudiantes();
else mostrarEntrar();
