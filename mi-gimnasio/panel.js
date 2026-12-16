// Panel maestro de Mi Gimnasio. Un solo panel con roles (decisión de Camilo, 15 dic 2026):
// - Administración: todas las clases, asigna docente, une reservas con fichas, crea cuentas.
// - Docente: solo sus clases, marca asistencia y cierra clase; no ve teléfonos ni correos.
// La base de datos aplica estos permisos (migraciones 023 a 025); la página solo esconde botones.

const $ = (id) => document.getElementById(id);
let rol = null;
let fichas = [];     // est_lista (para unir reservas y vincular cuentas)
let docentes = [];   // adm_docentes
let cierreActual = null;

const ASISTENCIA = [["asistio", "Asistió"], ["falto", "Faltó"], ["excusa", "Excusa"]];

async function iniciar() {
  if (!mgSesion?.access_token) return verEntrar();
  try {
    rol = await mgRpc("cuenta_rol");
  } catch (e) {
    mgGuardar(null);
    return verEntrar(e.codigo === "SESION" ? "Tu sesión venció. Entra de nuevo." : e.message);
  }
  if (rol !== "admin" && rol !== "docente") {
    return verEntrar("Tu cuenta no es de docente ni de administración. Si eres estudiante o familia, entra a Mi Gimnasio.", true);
  }
  $("v-entrar").hidden = true;
  $("v-panel").hidden = false;
  $("btn-salir").hidden = false;
  $("p-rol").hidden = false;
  $("p-rol").textContent = rol === "admin" ? "Administración" : "Docente";
  $("nota-rol").textContent = rol === "admin" ? "Ves todas las clases." : "Ves solo tus clases.";
  for (const el of document.querySelectorAll("[data-solo-admin]")) el.hidden = rol !== "admin";
  $("dia").value = mgHoy();
  await Promise.all([cargarFichas(), rol === "admin" ? cargarDocentes() : null]);
  cargarAgenda();
}

function verEntrar(mensaje = "", conSesion = false) {
  $("v-entrar").hidden = false;
  $("v-panel").hidden = true;
  $("btn-salir").hidden = !conSesion;
  $("m-entrar").textContent = mensaje;
}

async function cargarFichas() {
  try { fichas = (await mgRpc("est_lista")) ?? []; } catch { fichas = []; }
  const sel = $("v-ficha");
  sel.replaceChildren(new Option("Elige la ficha", ""));
  for (const f of fichas) sel.append(new Option(`${f.codigo} · ${f.nombre}`, f.id));
}

// Estudiantes del registro de clase (programas individualizados), para enlazar su autorización.
async function cargarPi() {
  let pi = [];
  try { pi = (await mgRpc("pi_estudiantes_lista")) ?? []; } catch { pi = []; }
  const usados = new Set(fichas.map((f) => f.pi_estudiante_id).filter(Boolean));
  const sel = $("f-pi");
  sel.replaceChildren(new Option("Sin vínculo con el registro de clase", ""));
  for (const p of pi) if (!usados.has(p.id)) sel.append(new Option(`Registro: ${p.codigo} · ${p.nombre}`, p.id));
}

async function cargarDocentes() {
  try { docentes = (await mgRpc("adm_docentes")) ?? []; } catch { docentes = []; }
}

// ---------- Clases ----------
async function cargarAgenda() {
  const dia = $("dia").value || mgHoy();
  const lista = $("lista-sesiones");
  lista.replaceChildren();
  $("m-agenda").textContent = "Cargando...";
  let sesiones;
  try {
    sesiones = (await mgRpc("pm_agenda", { p_desde: dia, p_hasta: dia })) ?? [];
  } catch (e) {
    $("m-agenda").textContent = e.message;
    return;
  }
  $("m-agenda").textContent = sesiones.length ? "" : "No hay clases con reservas este día.";
  for (const s of sesiones) lista.append(pintarSesion(s, dia));
}

function pintarSesion(s, dia) {
  const c = mgCrear("article", "mg-card mg-sesion");
  const cab = mgCrear("div", "mg-sesion-cab");
  cab.append(mgCrear("h2", null, `${mgHora(s.inicio)} · ${s.clase === "prueba" ? "Clase de prueba" : "Clase"} · ${s.modalidad === "virtual" ? "Virtual" : "Presencial"}`));
  if (rol === "admin") {
    const sel = mgCrear("select");
    sel.setAttribute("aria-label", "Docente de la clase");
    sel.append(new Option("Sin docente", ""));
    for (const d of docentes) sel.append(new Option(d.nombre || "Docente sin nombre", d.user_id));
    sel.value = s.docente_id ?? "";
    sel.addEventListener("change", async () => {
      try { await mgRpc("adm_sesion_docente", { p_sesion: s.id, p_docente: sel.value || null }); }
      catch (e) { alertar(e.message); sel.value = s.docente_id ?? ""; }
    });
    cab.append(sel);
  } else if (s.docente) {
    cab.append(mgCrear("span", "mg-etiqueta", s.docente));
  }
  c.append(cab);

  const pasada = dia <= mgHoy();
  for (const a of s.asistentes ?? []) c.append(pintarAsistente(a, pasada));
  return c;
}

function pintarAsistente(a, pasada) {
  const f = mgCrear("div", "mg-fila");
  const nom = mgCrear("div", "mg-fila-nombre");
  nom.append(mgCrear("strong", null, a.nombre + (a.personas > 1 ? ` (+${a.personas - 1})` : "")));
  const det = [a.codigo ? `Ficha ${a.codigo}` : null, MG_NIVELES[a.nivel], a.programa, a.telefono].filter(Boolean).join(" · ");
  if (det) nom.append(mgCrear("div", "mg-meta", det));
  f.append(nom);

  if (!a.estudiante_id) {
    if (rol === "admin") f.append(selectorFicha(a));
    else f.append(mgCrear("span", "mg-etiqueta falta", "Sin ficha"));
  }

  if (pasada) {
    const grupo = mgCrear("div", "mg-grupo-botones");
    for (const [valor, texto] of ASISTENCIA) {
      const b = mgCrear("button", "mg-boton mg-boton-chico mg-boton-borde", texto);
      b.setAttribute("aria-pressed", String(a.asistencia === valor));
      b.addEventListener("click", async () => {
        const nuevo = a.asistencia === valor ? null : valor;
        try {
          await mgRpc("doc_asistencia", { p_reserva: a.id, p_valor: nuevo });
          a.asistencia = nuevo;
          for (const o of grupo.children) o.setAttribute("aria-pressed", String(o === b && nuevo !== null));
        } catch (e) { alertar(e.message); }
      });
      grupo.append(b);
    }
    f.append(grupo);
    if (a.estudiante_id) {
      const b = mgCrear("button", "mg-boton mg-boton-chico" + (a.cerrada ? " mg-boton-claro" : ""), a.cerrada ? "Clase cerrada · editar" : "Cerrar clase");
      b.addEventListener("click", () => abrirCierre(a));
      f.append(b);
    }
  }
  return f;
}

function selectorFicha(a) {
  const cont = mgCrear("div", "mg-grupo-botones");
  const sel = mgCrear("select");
  sel.setAttribute("aria-label", "Unir con ficha");
  sel.append(new Option("Unir con ficha…", ""));
  for (const fi of fichas) sel.append(new Option(`${fi.codigo} · ${fi.nombre}`, fi.id));
  sel.addEventListener("change", async () => {
    if (!sel.value) return;
    const iguales = confirm("¿Unir también las demás reservas con el mismo nombre y teléfono (clases fijas)?");
    try {
      const r = await mgRpc("adm_reserva_estudiante", { p_reserva: a.id, p_estudiante: sel.value, p_iguales: iguales });
      $("m-agenda").textContent = `Listo: ${r.unidas} reserva(s) unidas.`;
      cargarAgenda();
    } catch (e) { alertar(e.message); sel.value = ""; }
  });
  cont.append(sel);
  return cont;
}

// ---------- Cierre de clase ----------
function filaError(e = {}) {
  const fila = mgCrear("div", "mg-error-fila");
  for (const [k, ph, max] of [["dijo", "Lo que dijo", 200], ["mejor", "Forma mejor", 200], ["porque", "Por qué", 300]]) {
    const i = mgCrear("input");
    i.placeholder = ph; i.maxLength = max; i.dataset.k = k; i.value = e[k] ?? "";
    fila.append(i);
  }
  return fila;
}

async function abrirCierre(a) {
  cierreActual = a;
  $("cierre-quien").textContent = a.codigo ? `· ${a.codigo}` : "";
  $("m-cierre").textContent = "";
  for (const id of ["k-malla", "k-tema", "k-retro", "k-fluidez", "k-reto"]) $(id).value = "";
  $("k-errores").replaceChildren(filaError());
  $("d-cierre").showModal();
  if (!a.cerrada) return;
  try {
    const c = await mgRpc("doc_cierre_ver", { p_reserva: a.id });
    if (!c) return;
    $("k-malla").value = c.sesion_malla ?? "";
    $("k-tema").value = c.tema; $("k-retro").value = c.retro; $("k-reto").value = c.reto;
    $("k-fluidez").value = c.fluidez_seg != null ? `${Math.floor(c.fluidez_seg / 60)}:${String(c.fluidez_seg % 60).padStart(2, "0")}` : "";
    $("k-errores").replaceChildren(...(c.errores.length ? c.errores.map(filaError) : [filaError()]));
  } catch (e) { $("m-cierre").textContent = e.message; }
}

$("k-mas").addEventListener("click", () => {
  if ($("k-errores").children.length < 5) $("k-errores").append(filaError());
});

$("f-cierre").addEventListener("submit", async (ev) => {
  if (ev.submitter?.value !== "guardar") return;
  ev.preventDefault();
  const flu = $("k-fluidez").value.trim();
  let fluidez = null;
  if (flu) {
    const m = flu.match(/^(\d{1,2}):(\d{2})$/);
    if (!m || Number(m[2]) > 59) { $("m-cierre").textContent = "Escribe la fluidez como minutos:segundos, por ejemplo 4:20."; return; }
    fluidez = Number(m[1]) * 60 + Number(m[2]);
  }
  const errores = [...$("k-errores").children].map((fila) => {
    const o = {}; for (const i of fila.querySelectorAll("input")) o[i.dataset.k] = i.value.trim(); return o;
  }).filter((e) => e.dijo || e.mejor);
  if (errores.some((e) => !e.dijo || !e.mejor)) { $("m-cierre").textContent = "Cada error necesita lo que dijo y la forma mejor."; return; }
  $("m-cierre").textContent = "Guardando...";
  try {
    await mgRpc("doc_cerrar_clase", {
      p_reserva: cierreActual.id, p_sesion_malla: $("k-malla").value ? Number($("k-malla").value) : null,
      p_tema: $("k-tema").value, p_retro: $("k-retro").value, p_fluidez_seg: fluidez, p_reto: $("k-reto").value,
      p_errores: errores,
    });
    $("d-cierre").close();
    cargarAgenda();
  } catch (e) { $("m-cierre").textContent = e.message; }
});

// ---------- Cuentas (administración) ----------
async function cargarCuentas() {
  const lista = $("lista-cuentas");
  lista.replaceChildren();
  let cuentas;
  try { cuentas = (await mgRpc("adm_cuentas")) ?? []; } catch (e) { $("m-cuentas").textContent = e.message; return; }
  const nombres = { admin: "Administración", docente: "Docente", familia: "Familia" };
  for (const c of cuentas) {
    const card = mgCrear("article", "mg-card");
    card.append(mgCrear("h2", null, `${c.nombre || "(sin nombre)"} · ${nombres[c.rol]}${c.activa ? "" : " · inactiva"}`));
    card.append(mgCrear("p", "mg-meta", c.correo));
    for (const e of c.estudiantes ?? []) {
      const p = mgCrear("p", null, `${e.codigo} · ${e.relacion === "acudiente" ? "acudiente" : "la persona"} `);
      p.append(mgCrear("span", "mg-etiqueta " + (e.autorizado ? "ok" : "falta"), e.autorizado ? "Puede ver la app" : "Falta autorización"));
      card.append(p);
    }
    lista.append(card);
  }
}

$("f-cuenta").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    await mgRpc("adm_cuenta_guardar", { p_correo: $("c-correo").value, p_rol: $("c-rol").value, p_nombre: $("c-nombre").value, p_activa: true });
    $("m-cuentas").textContent = "Cuenta guardada.";
    ev.target.reset();
    cargarCuentas(); cargarDocentes();
  } catch (e) { $("m-cuentas").textContent = e.message; }
});

$("f-ficha").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const mes = $("f-nacimiento").value;
  try {
    await mgRpc("est_guardar", {
      p_id: null, p_codigo: $("f-codigo").value, p_nombre: $("f-nombre").value,
      p_nacimiento_mes: mes ? `${mes}-01` : null, p_fase: $("f-fase").value, p_programa: $("f-programa").value,
      p_nivel: $("f-nivel").value || null, p_pi_estudiante: $("f-pi").value || null, p_es_prueba: $("f-prueba").checked,
    });
    $("m-cuentas").textContent = `Ficha ${$("f-codigo").value.toUpperCase()} creada. Ya la puedes unir a sus reservas en Clases.`;
    ev.target.reset();
    await cargarFichas();
    cargarPi();
    cargarAgenda();
  } catch (e) { $("m-cuentas").textContent = e.message; }
});

$("f-vincular").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    await mgRpc("adm_vincular", { p_correo: $("v-correo").value, p_estudiante: $("v-ficha").value, p_relacion: $("v-relacion").value });
    $("m-cuentas").textContent = "Ficha vinculada.";
    ev.target.reset();
    cargarCuentas();
  } catch (e) { $("m-cuentas").textContent = e.message; }
});

// ---------- Eventos ----------
function alertar(m) { $("m-agenda").textContent = m; }

function moverDia(n) {
  const d = new Date(`${$("dia").value || mgHoy()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  $("dia").value = d.toISOString().slice(0, 10);
  cargarAgenda();
}

$("btn-google").addEventListener("click", mgEntrarConGoogle);
$("btn-salir").addEventListener("click", mgSalir);
$("dia").addEventListener("change", cargarAgenda);
$("dia-ant").addEventListener("click", () => moverDia(-1));
$("dia-sig").addEventListener("click", () => moverDia(1));
$("dia-hoy").addEventListener("click", () => { $("dia").value = mgHoy(); cargarAgenda(); });
for (const b of document.querySelectorAll(".mg-pestanas button")) {
  b.addEventListener("click", () => {
    for (const o of document.querySelectorAll(".mg-pestanas button")) o.classList.toggle("activo", o === b);
    $("p-agenda").hidden = b.dataset.p !== "agenda";
    $("p-cuentas").hidden = b.dataset.p !== "cuentas";
    if (b.dataset.p === "cuentas") { cargarCuentas(); cargarPi(); }
  });
}

iniciar();
