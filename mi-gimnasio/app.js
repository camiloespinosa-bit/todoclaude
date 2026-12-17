// Mi Gimnasio: la app del estudiante. Lee mi_cuenta y mg_resumen (migraciones 023 y 025).
// Lo que se ve lo decide la base de datos: una familia solo recibe sus fichas, y un menor sin
// autorización no se puede abrir.

const $ = (id) => document.getElementById(id);
const VISTAS = ["v-entrar", "v-sin-cuenta", "v-equipo", "v-perfiles", "v-app"];
let cuenta = null;
let elegido = null;

function ver(id) {
  for (const v of VISTAS) $(v).hidden = v !== id;
  document.body.classList.toggle("en-app", id === "v-app");
  $("btn-salir").hidden = id === "v-entrar";
  $("btn-perfil").hidden = !(id === "v-app" && (cuenta?.estudiantes?.length ?? 0) > 1);
}

async function iniciar() {
  if (!MG_CONFIG.supabaseUrl) { ver("v-entrar"); $("m-entrar").textContent = "Falta la conexión con Supabase."; return; }
  if (!mgSesion?.access_token) { ver("v-entrar"); return; }
  try {
    cuenta = await mgRpc("mi_cuenta");
  } catch (e) {
    mgGuardar(null);
    ver("v-entrar");
    $("m-entrar").textContent = e.codigo === "SESION" ? "Tu sesión venció. Entra de nuevo." : e.message;
    return;
  }
  if (!cuenta.rol) return ver("v-sin-cuenta");
  if (cuenta.rol !== "familia") return ver("v-equipo");
  if (!cuenta.estudiantes.length) { location.replace("../registro-familias/"); return; }  // familia sin hijos: a registrarlos
  const guardado = sessionStorage.getItem("mg-perfil");
  const previo = cuenta.estudiantes.find((e) => e.id === guardado && e.autorizado);
  if (previo) return abrir(previo);
  if (cuenta.estudiantes.length === 1 && cuenta.estudiantes[0].autorizado) return abrir(cuenta.estudiantes[0]);
  mostrarPerfiles();
}

function mostrarPerfiles() {
  ver("v-perfiles");
  const lista = $("lista-perfiles");
  lista.replaceChildren();
  for (const e of cuenta.estudiantes) {
    const b = mgCrear("button", "mg-perfil" + (e.autorizado ? "" : " bloqueado"));
    b.append(mgCrear("span", "mg-inicial", (e.nombre ?? "?").slice(0, 1)));
    const t = mgCrear("span", "mg-perfil-texto");
    t.append(mgCrear("strong", null, e.nombre));
    t.append(mgCrear("small", null, e.autorizado
      ? [MG_PROGRAMAS[e.programa], MG_NIVELES[e.nivel]].filter(Boolean).join(" · ")
      : "Falta la autorización de la familia"));
    b.append(t);
    if (e.autorizado) b.addEventListener("click", () => abrir(e));
    else b.disabled = true;
    lista.append(b);
  }
  if (cuenta.estudiantes.some((e) => !e.autorizado)) {
    lista.append(mgCrear("p", "mg-suave",
      "Los perfiles de menores de edad se abren cuando su acudiente acepta la autorización. Te avisaremos cuando esté lista para firmar aquí mismo."));
  }
}

async function abrir(est) {
  elegido = est;
  hoy = { r: null, reservas: null, casa: null };
  sessionStorage.setItem("mg-perfil", est.id);
  ver("v-app");
  $("a-nombre").textContent = `Hola, ${est.nombre}`;
  $("a-programa").textContent = [MG_PROGRAMAS[est.programa], MG_NIVELES[est.nivel]].filter(Boolean).join(" · ");
  $("m-app").textContent = "Cargando...";
  try {
    const r = await mgRpc("mg_resumen", { p_estudiante: est.id });
    $("m-app").textContent = "";
    pintarHoy(r); pintarRuta(r); pintarProfe(r); pintarErrores(r);
    pintarClases(); pintarParaCasa();
  } catch (e) {
    $("m-app").textContent = e.message;
  }
}

function tarjeta(titulo, clase = "") {
  const c = mgCrear("article", "mg-card " + clase);
  if (titulo) c.append(mgCrear("h2", null, titulo));
  return c;
}

function vacio(texto) { return mgCrear("p", "mg-suave", texto); }

// Hoy: próxima clase, mensaje del profe, lo de Para casa y tres números. clases.js y casa.js
// avisan con hoyAviso() cuando cargan, y Hoy se vuelve a pintar con lo nuevo.
let hoy = { r: null, reservas: null, casa: null };

function hoyAviso(datos) {
  Object.assign(hoy, datos);
  if (hoy.r) pintarHoy(hoy.r);
}

function pintarHoy(r) {
  hoy.r = r;
  const t = $("tab-hoy");
  t.replaceChildren();

  const prox = tarjeta("Tu próxima clase", "mg-destacada");
  const sig = r.proxima ?? hoy.reservas?.[0] ?? null;
  if (sig) {
    prox.append(mgCrear("p", "mg-grande", `${mgFecha(sig.fecha)} · ${mgHora(sig.inicio)}`));
    prox.append(mgCrear("p", null, [sig.modalidad === "virtual" ? "Virtual" : "Presencial",
      sig.docente ? `con ${sig.docente}` : null].filter(Boolean).join(" · ")));
    if (sig.enlace_meet) {
      const a = mgCrear("a", "mg-boton mg-boton-claro", "Abrir enlace de la clase");
      a.href = sig.enlace_meet; a.target = "_blank"; a.rel = "noopener";
      prox.append(a);
    }
    const ir = mgCrear("a", "hoy-link", "Reprogramar o cancelar");
    ir.href = "#"; ir.addEventListener("click", (e) => { e.preventDefault(); irA("clases"); });
    prox.append(ir);
  } else {
    prox.append(mgCrear("p", null, "No tienes clases reservadas."));
    const ir = mgCrear("a", "hoy-link", "Reservar clases");
    ir.href = "#"; ir.addEventListener("click", (e) => { e.preventDefault(); irA("clases"); });
    prox.append(ir);
  }
  t.append(prox);

  const ultima = r.retros[0];
  if (ultima?.retro || ultima?.reto) {
    const c = mgCrear("article", "mg-card hoy-msg");
    c.append(mgCrear("p", "hoy-kicker", "Mensaje de tu profe"));
    if (ultima.retro) c.append(mgCrear("p", "hoy-cita", `“${ultima.retro}”`));
    if (ultima.reto) c.append(mgCrear("p", "mg-reto", `Reto: ${ultima.reto}`));
    c.append(mgCrear("p", "mg-meta", [ultima.docente, ultima.fecha ? `después de la clase del ${mgFecha(ultima.fecha)}` : null].filter(Boolean).join(" · ")));
    t.append(c);
  }

  if (hoy.casa) t.append(hoyCasa(hoy.casa));

  const stats = mgCrear("div", "mg-stats");
  stats.append(stat(String(r.clases_vistas), "clases vistas", "azul"));
  if (hoy.casa?.length) stats.append(stat(String(hoy.casa.filter((a) => a.hecha).length), "hechas en casa", "verde"));
  if (hoy.reservas) stats.append(stat(String(hoy.reservas.length), "reservadas", "naranja"));
  if (r.meta_fluidez) {
    stats.append(stat(r.ultima_fluidez_seg != null ? mgMinutos(r.ultima_fluidez_seg) : "Sin medir",
      `fluidez · meta ${metaTexto(r.meta_fluidez)}`));
  }
  if (r.sesion_malla) stats.append(stat(`${r.sesion_malla}/20`, "sesión del nivel"));
  t.append(stats);
}

// Lo de Para casa de la clase más reciente: cuántas hojas, actividades en familia y juegos faltan.
function hoyCasa(lista) {
  const c = mgCrear("article", "mg-card");
  const cab = mgCrear("div", "hoy-cab");
  cab.append(mgCrear("h2", null, "Para casa"));
  c.append(cab);
  if (!lista.length) {
    c.append(mgCrear("p", "mg-suave", "Después de cada clase llegan aquí actividades hechas para ti."));
    return c;
  }
  const pendientes = lista.filter((a) => !a.hecha);
  if (!pendientes.length) {
    c.append(mgCrear("p", null, "¡Todo hecho! Pronto llegan actividades nuevas."));
    return c;
  }
  const max = Math.max(...pendientes.map((a) => a.numero ?? 0));
  const deClase = pendientes.filter((a) => (a.numero ?? 0) === max);
  cab.append(mgCrear("span", "mg-meta", max ? `Clase ${max}` : "Plan especial"));
  const ul = mgCrear("ul", "hoy-lista");
  for (const [tipo, uno, varios, color] of [["hoja", "hoja para imprimir", "hojas para imprimir", "naranja"],
    ["familia", "actividad en familia", "actividades en familia", "azul"], ["juego", "juego en casa", "juegos en casa", "verde"],
    ["guia", "actividad", "actividades", "azul"]]) {
    const n = deClase.filter((a) => a.tipo === tipo).length;
    if (!n) continue;
    const li = mgCrear("li");
    li.append(mgCrear("b", `hoy-n ${color}`, String(n)), document.createTextNode(n === 1 ? uno : varios));
    ul.append(li);
  }
  c.append(ul);
  const b = mgCrear("button", "hoy-empezar", "Empezar");
  b.type = "button";
  b.addEventListener("click", () => irA("casa"));
  c.append(b);
  return c;
}

function stat(valor, etiqueta, color = "") {
  const s = mgCrear("div", "mg-stat " + color);
  s.append(mgCrear("strong", null, valor), mgCrear("span", null, etiqueta));
  return s;
}

function metaTexto(m) {
  return m.max ? `${m.min / 60} a ${m.max / 60} min` : `${m.min / 60}+ min`;
}

function pintarRuta(r) {
  const t = $("tab-ruta");
  t.replaceChildren();
  if (!r.estudiante.nivel) {
    const c0 = tarjeta("Tu ruta");
    c0.append(vacio("Tu ruta por niveles aparece cuando tu docente registre tu nivel."));
    t.append(c0);
    return;
  }
  const c = tarjeta("Tus niveles");
  const pills = mgCrear("div", "mg-pills");
  for (const [k, nombre] of Object.entries(MG_NIVELES)) {
    pills.append(mgCrear("span", "mg-pill" + (k === r.estudiante.nivel ? " actual" : ""), nombre));
  }
  c.append(pills);
  if (r.meta_fluidez) c.append(mgCrear("p", "mg-suave", `Meta de fluidez de ${MG_NIVELES[r.estudiante.nivel]}: ${metaTexto(r.meta_fluidez)} hablando sin parar.`));
  t.append(c);

  const g = tarjeta(`Sesiones de ${MG_NIVELES[r.estudiante.nivel]}`);
  const grid = mgCrear("div", "mg-grid");
  for (let i = 1; i <= 20; i++) {
    const estado = !r.sesion_malla ? "" : i < r.sesion_malla ? " vista" : i === r.sesion_malla ? " actual" : "";
    grid.append(mgCrear("span", "mg-celda" + estado, String(i)));
  }
  g.append(grid);
  g.append(mgCrear("p", "mg-suave", r.sesion_malla ? `Vas en la sesión ${r.sesion_malla} de 20.` : "Tu docente marca la sesión al cerrar cada clase."));
  t.append(g);
}

function pintarProfe(r) {
  const t = $("tab-profe");
  t.replaceChildren();
  if (!r.retros.length) { t.append(vacio("Aquí verás lo que tu profe anota después de cada clase.")); return; }
  for (const x of r.retros) {
    const c = tarjeta(null);
    c.append(mgCrear("p", "mg-meta", [mgFecha(x.fecha), x.sesion_malla ? `Sesión ${x.sesion_malla}` : null, x.docente].filter(Boolean).join(" · ")));
    if (x.tema) c.append(mgCrear("h2", null, x.tema));
    if (x.retro) c.append(mgCrear("p", null, x.retro));
    if (x.fluidez_seg != null) c.append(mgCrear("p", "mg-suave", `Fluidez: ${mgMinutos(x.fluidez_seg)}`));
    if (x.reto) c.append(mgCrear("p", "mg-reto", `Reto: ${x.reto}`));
    t.append(c);
  }
}

function pintarErrores(r) {
  const t = $("tab-errores");
  t.replaceChildren();
  if (!r.errores.length) { t.append(vacio("Cuando tu profe anote un error, aquí verás cómo decirlo mejor y por qué.")); return; }
  t.append(mgCrear("p", "mg-suave", "Equivocarse es parte de entrenar. Léelos en voz alta con la forma mejor."));
  for (const x of r.errores) {
    const c = tarjeta(null, "mg-error");
    c.append(mgCrear("p", "mg-dijo", x.dijo));
    c.append(mgCrear("p", "mg-mejor", x.mejor));
    if (x.porque) c.append(mgCrear("p", "mg-suave", x.porque));
    c.append(mgCrear("p", "mg-meta", mgFecha(x.fecha)));
    t.append(c);
  }
}

// ---------- Eventos ----------
$("btn-google").addEventListener("click", mgEntrarConGoogle);
$("btn-salir").addEventListener("click", () => { sessionStorage.removeItem("mg-perfil"); mgSalir(); });
$("btn-perfil").addEventListener("click", () => { sessionStorage.removeItem("mg-perfil"); mostrarPerfiles(); });
// Cada pestaña tiene su Oki arriba. En Para casa el encabezado lo pone la propia pestaña.
const OKI_TAB = { hoy: "oki-base-saludo", clases: "oki-pensando", ruta: "oki-senalando", profe: "oki-empatia", errores: "oki-pensando", casa: "oki-leyendo" };

function irA(tab) {
  for (const o of document.querySelectorAll(".mg-nav button")) {
    const si = o.dataset.tab === tab;
    o.classList.toggle("activo", si);
    if (si) o.setAttribute("aria-current", "page"); else o.removeAttribute("aria-current");
  }
  for (const k of Object.keys(OKI_TAB)) $(`tab-${k}`).hidden = k !== tab;
  $("a-oki").src = `../assets/img/oki/${OKI_TAB[tab]}.svg`;
  $("a-saludo").hidden = tab === "casa";
  window.scrollTo(0, 0);
}

for (const b of document.querySelectorAll(".mg-nav button")) b.addEventListener("click", () => irA(b.dataset.tab));

iniciar();
