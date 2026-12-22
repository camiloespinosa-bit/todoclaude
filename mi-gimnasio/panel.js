// Panel administrativo de Mi Gimnasio. Un solo panel con roles (decisión de Camilo, 15 dic 2026):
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
  document.querySelector(".ad-top-entrar").hidden = true;
  document.querySelector(".ad-entrar").hidden = true;
  $("v-panel").hidden = false;
  $("p-rol").hidden = false;
  $("p-rol").textContent = rol === "admin" ? "Administración" : "Docente";
  $("nota-rol").textContent = rol === "admin" ? "Ves todas las clases." : "Ves solo tus clases.";
  for (const el of document.querySelectorAll("[data-solo-admin]")) el.hidden = rol !== "admin";
  $("dia").value = mgHoy();
  await Promise.all([cargarFichas(), rol === "admin" ? cargarDocentes() : null]);
  const pedida = location.hash.slice(1);
  const valida = document.querySelector(`.ad-nav button[data-p="${pedida}"]:not([hidden])`);
  irA(valida ? pedida : rol === "admin" ? "inicio" : "agenda");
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
  // A nombre del niño cuando la reserva está unida a su ficha (043); quién reservó va en el detalle.
  nom.append(mgCrear("strong", null, (a.nino || a.nombre) + (a.personas > 1 ? ` (+${a.personas - 1})` : "")));
  const det = [a.nino && a.nino !== a.nombre ? `Reservó ${a.nombre}` : null, a.codigo ? `Ficha ${a.codigo}` : null,
    MG_NIVELES[a.nivel], a.programa, a.telefono].filter(Boolean).join(" · ");
  if (det) nom.append(mgCrear("div", "mg-meta", det));
  f.append(nom);
  if (a.activo === false) f.append(mgCrear("span", "mg-etiqueta", "Desactivado"));

  if (!a.estudiante_id) {
    if (rol === "admin" && (a.opciones ?? []).length > 1) f.append(botonesHijo(a));
    else if (rol === "admin") f.append(selectorFicha(a));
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

// La familia tiene varios hijos y no se supo de cuál es la reserva: un botón por hijo. Une también
// las demás reservas con el mismo nombre y teléfono (clases fijas), como "Unir con ficha".
function botonesHijo(a) {
  const cont = mgCrear("div", "mg-grupo-botones");
  cont.append(mgCrear("span", "mg-etiqueta falta", "¿Cuál hijo?"));
  for (const o of a.opciones) {
    const b = mgCrear("button", "mg-boton mg-boton-chico mg-boton-borde", `Es de ${o.nombre}`);
    b.type = "button";
    b.addEventListener("click", async () => {
      try {
        const r = await mgRpc("adm_reserva_estudiante", { p_reserva: a.id, p_estudiante: o.id, p_iguales: true });
        $("m-agenda").textContent = `Listo: ${r.unidas} reserva(s) unidas.`;
        cargarAgenda();
      } catch (e) { alertar(e.message); }
    });
    cont.append(b);
  }
  return cont;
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
  // En Familias se ven las cuentas de familia; en Equipo, las de docentes y administración.
  const deFamilia = psGrupo !== "equipo";
  for (const c of cuentas) {
    if ((c.rol === "familia") !== deFamilia) continue;
    const card = mgCrear("article", "mg-card");
    card.append(mgCrear("h2", null, `${c.nombre || "(sin nombre)"} · ${nombres[c.rol]}${c.activa ? "" : " · inactiva"}`));
    card.append(mgCrear("p", "mg-meta", c.correo));
    for (const e of c.estudiantes ?? []) {
      const nombre = fichas.find((f) => f.id === e.id)?.nombre;
      const p = mgCrear("p", null, `${nombre ? `${nombre} (${e.codigo})` : e.codigo} · ${e.relacion === "acudiente" ? "acudiente" : "la persona"} `);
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
    cargarCuentas(); cargarDocentes(); cargarPersonas();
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
    const codigo = $("f-codigo").value.toUpperCase();
    ev.target.reset();
    $("d-ficha").close();
    await cargarFichas();
    cargarAgenda();
    await nnRecargar();
    nnAviso(`Ficha ${codigo} creada. Ya la puedes unir a sus reservas en Clases.`);
  } catch (e) { $("m-ficha").textContent = e.message; }
});

$("btn-nueva-ficha").addEventListener("click", () => {
  $("m-ficha").textContent = "";
  cargarPi();
  $("d-ficha").showModal();
});
$("f-ficha-cancelar").addEventListener("click", () => $("d-ficha").close());

$("f-vincular").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  try {
    await mgRpc("adm_vincular", { p_correo: $("v-correo").value, p_estudiante: $("v-ficha").value, p_relacion: $("v-relacion").value });
    $("m-cuentas").textContent = "Ficha vinculada.";
    ev.target.reset();
    cargarCuentas();
    cargarPersonas();
  } catch (e) { $("m-cuentas").textContent = e.message; }
});

// ---------- Eventos ----------
// ---------- Registros nuevos (familias que se registraron con el enlace, migración 028) ----------
const FASES = { sensorial: "Fase Sensorial", ludica: "Fase Lúdica", logica: "Fase Lógica", critica: "Fase Crítica", experta: "Fase Experta" };
let registroProfe = null;

function edad(mes) {
  const [a, m] = mgHoy().split("-").map(Number);
  const [na, nm] = mes.split("-").map(Number);
  const meses = (a - na) * 12 + (m - nm);
  return meses >= 12 ? `${Math.floor(meses / 12)} años` : `${meses} meses`;
}

async function cargarNuevos() {
  $("enlace-registro").textContent = new URL("../registro-familias/", location.href).href;
  let lista = [];
  try { lista = (await mgRpc("adm_registros_nuevos")) ?? []; }
  catch (e) { $("p-nuevos").hidden = false; $("m-nuevos").textContent = e.message; return; }
  $("p-nuevos").hidden = false;
  $("n-nuevos").textContent = String(lista.length);
  $("in-n-nuevos").textContent = String(lista.length);
  $("n-nuevos").classList.toggle("cero", !lista.length);
  const caja = $("lista-nuevos");
  caja.replaceChildren();
  if (!lista.length) caja.append(mgCrear("p", "mg-suave", "No hay registros nuevos. Manda el enlace de abajo a las familias por WhatsApp."));
  const total = MG_HISTORIA.length;
  for (const r of lista) {
    const fila = mgCrear("div", "mg-nuevo");
    const info = mgCrear("div", "mg-nuevo-info");
    info.append(mgCrear("strong", null, `${r.nombre} · ${edad(r.nacimiento_mes)}`));
    const a = r.acudiente;
    info.append(mgCrear("p", "mg-meta", [FASES[r.fase], a ? `${a.parentesco.toLowerCase()} ${a.nombre}` : null, a?.celular,
      `código ${r.codigo}`].filter(Boolean).join(" · ")));
    const tags = mgCrear("p", "mg-tags");
    tags.append(mgCrear("span", "mg-etiqueta " + (r.autorizado ? "ok" : "falta"), r.autorizado ? "Autorización firmada" : "Falta autorización"));
    const n = r.secciones?.length ?? 0;
    tags.append(mgCrear("span", "mg-etiqueta " + (!r.datos_sensibles ? "" : n >= total ? "ok" : "falta"),
      !r.datos_sensibles ? "Historia no autorizada" : n >= total ? "Historia completa" : `Historia ${n} de ${total}`));
    if (a?.whatsapp) tags.append(mgCrear("span", "mg-etiqueta", "Acepta WhatsApp"));
    info.append(tags);
    const botones = mgCrear("div", "mg-nuevo-botones");
    const elegir = mgCrear("button", "mg-boton mg-boton-chico", "Elegir profe");
    elegir.addEventListener("click", () => abrirProfe(r));
    botones.append(elegir);
    if (r.datos_sensibles) {
      const verH = mgCrear("button", "mg-boton mg-boton-chico mg-boton-borde", "Ver historia");
      verH.addEventListener("click", () => verHistoria(r));
      botones.append(verH);
    }
    const corregir = mgCrear("button", "mg-boton mg-boton-chico mg-boton-borde", "Corregir nombre");
    corregir.addEventListener("click", () => corregirNombre(r, info, corregir));
    botones.append(corregir);
    fila.append(info, botones);
    caja.append(fila);
  }
}

// Corregir el nombre de pila (migración 029). La firma guardada no cambia.
function corregirNombre(r, info, boton) {
  boton.disabled = true;
  const form = mgCrear("form", "mg-filtros");
  const campo = mgCrear("input");
  campo.value = r.nombre; campo.maxLength = 40; campo.setAttribute("aria-label", "Nombre de pila");
  form.append(campo, mgCrear("button", "mg-boton mg-boton-chico", "Guardar"));
  info.append(form);
  campo.focus();
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    try {
      await mgRpc("fam_hijo_nombre", { p_estudiante: r.id, p_nombre: campo.value.trim() });
      $("m-nuevos").textContent = "Nombre corregido.";
      cargarNuevos();
      cargarFichas();
    } catch (e) { $("m-nuevos").textContent = e.message; }
  });
}

$("btn-copiar-enlace").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText($("enlace-registro").textContent); $("m-nuevos").textContent = "Enlace copiado."; }
  catch { $("m-nuevos").textContent = "No se pudo copiar. Selecciona el enlace y cópialo a mano."; }
});

function abrirProfe(r) {
  registroProfe = r;
  $("pf-nombre").textContent = r.nombre;
  $("m-profe").textContent = docentes.length ? "" : "No hay docentes activos. Crea la cuenta del profe en Equipo.";
  const sel = $("pf-docente");
  sel.replaceChildren(new Option("Elige el profe", ""));
  for (const d of docentes) sel.append(new Option(d.nombre || "Sin nombre", d.user_id));
  $("d-profe").showModal();
}

$("f-profe").addEventListener("submit", async (ev) => {
  if (ev.submitter?.value !== "guardar") return;
  ev.preventDefault();
  const docente = $("pf-docente").value;
  if (!docente) { $("m-profe").textContent = "Elige un profe."; return; }
  ev.submitter.disabled = true;
  try {
    await mgRpc("adm_pd_asignar", { p_docente: docente, p_estudiante: registroProfe.id, p_asignar: true });
    await mgRpc("adm_registro_revisado", { p_estudiante: registroProfe.id });
    $("d-profe").close();
    $("m-nuevos").textContent = `${registroProfe.nombre} ya está en el panel de su profe.`;
    cargarNuevos();
    cargarFichas();
    // Las carpetas se ponen en la ficha del niño (pestaña Niños): lleva directo a ella.
    const r = registroProfe;
    irA("ninos");
    await nnRecargar();
    nnAbrirFicha(r.id, `${r.nombre} ya tiene profe. Ahora pega sus carpetas de Drive y toca Guardar carpetas.`);
  } catch (e) { $("m-profe").textContent = e.message; }
  finally { ev.submitter.disabled = false; }
});

async function verHistoria(r) {
  $("hv-titulo").textContent = `Historia del desarrollo de ${r.nombre}`;
  $("hv-nota").textContent = "Datos sensibles de salud. Solo para planear sus clases; no se comparten.";
  const cuerpo = $("hv-cuerpo");
  cuerpo.replaceChildren(mgCrear("p", "mg-suave", "Cargando..."));
  $("d-historia").showModal();
  let h = null;
  try { h = await mgRpc("historia_ver", { p_estudiante: r.id }); }
  catch (e) { cuerpo.replaceChildren(mgCrear("p", "mg-aviso", e.message)); return; }
  const resp = h?.respuestas ?? {};
  cuerpo.replaceChildren();
  for (const s of MG_HISTORIA) {
    const bloque = mgCrear("section");
    const lista = h?.secciones?.includes(s.id);
    bloque.append(mgCrear("h3", null, `${s.titulo}${lista ? "" : " (sin terminar)"}`));
    const d = resp[s.id] ?? {};
    let alguna = false;
    for (const p of s.preguntas) {
      if (!d[p.id]) continue;
      alguna = true;
      const fila = mgCrear("p");
      fila.append(mgCrear("span", "mg-meta", p.q + " "), mgCrear("strong", null, d[p.id] + (d[`${p.id}_cual`] ? `: ${d[`${p.id}_cual`]}` : "")));
      bloque.append(fila);
    }
    if (!alguna) bloque.append(mgCrear("p", "mg-suave", "Sin respuestas todavía."));
    cuerpo.append(bloque);
  }
}

// ---------- Reservas y horarios ----------
// Es el panel de reservas de siempre (/reservas/panel.html?embebido=1): misma lógica de calendario,
// cancelar, mover, avisos y cerrar días. Entra con la sesión de Google de este panel.
function abrirReservas() {
  const marco = $("marco-reservas");
  if (marco.src) return;
  marco.addEventListener("load", () => {
    const doc = marco.contentDocument;
    if (!doc) return;
    const ajustar = () => { marco.style.height = `${doc.documentElement.scrollHeight + 20}px`; };
    new ResizeObserver(ajustar).observe(doc.body);
    ajustar();
  });
  marco.src = "../reservas/panel.html?embebido=1";
}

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
// ---------- Barra lateral ----------
// Familias y Equipo comparten la misma sección (cuentas y personas), cada una con su grupo.
const SECCIONES = { inicio: "p-inicio", agenda: "p-agenda", reservas: "p-reservas", ninos: "p-ninos", familias: "p-cuentas", equipo: "p-cuentas" };

function irA(p) {
  for (const o of document.querySelectorAll(".ad-nav button")) o.classList.toggle("activo", o.dataset.p === p);
  for (const id of new Set(Object.values(SECCIONES))) $(id).hidden = id !== SECCIONES[p];
  if (location.hash.slice(1) !== p) history.replaceState(null, "", `#${p}`);
  if (p === "inicio") inCargar();
  if (p === "agenda") cargarAgenda();
  if (p === "reservas") abrirReservas();
  if (p === "ninos") nnCerrarFicha();
  if (p === "ninos") nnRecargar().catch((e) => nnAviso(e.message, false));
  if (p === "familias" || p === "equipo") {
    psGrupo = p;
    $("cu-titulo").textContent = p === "familias" ? "Familias" : "Equipo";
    for (const c of document.querySelectorAll(".ps-chips button")) c.hidden = c.dataset.g !== p && c.dataset.g !== "inactivos";
    cargarPersonas(); cargarCuentas();
  }
  window.scrollTo(0, 0);
}

for (const b of document.querySelectorAll(".ad-nav button")) b.addEventListener("click", () => irA(b.dataset.p));
$("btn-salir-panel").addEventListener("click", mgSalir);

iniciar();
