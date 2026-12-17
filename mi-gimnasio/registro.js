// Registro de familias: el papá o la mamá abre este enlace, entra con Google, deja sus datos, registra
// a su hijo firmando la autorización y llena la historia del desarrollo. La ficha del niño se crea
// sola en la base (migración 028) y le aparece a administración en "Registros nuevos" del panel.
//
// - La autorización NO se copia aquí: se trae tal cual de ../autorizacion/index.html (versión
//   pi-2026-12-v1), para que haya un solo texto. Si ese texto cambia de versión, hay que cambiar
//   también VERSION y la función fam_registrar_hijo.
// - La base revisa todo (quién es, qué autorizó). Esta página solo pinta y manda.
// - Todo se pinta como texto (textContent), nunca como HTML escrito por personas.

const $ = (id) => document.getElementById(id);
const VERSION = "pi-2026-12-v1";
const VISTAS = ["v-entrar", "v-datos", "v-hijo", "v-aut", "v-no", "v-historia", "v-seccion", "v-sin-historia", "v-listo", "v-familia"];
const PASO = { "v-datos": 1, "v-hijo": 2, "v-aut": 3, "v-historia": 4, "v-seccion": 4, "v-sin-historia": 4, "v-listo": 5 };
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const FASES = { sensorial: "Fase Sensorial", ludica: "Fase Lúdica", logica: "Fase Lógica", critica: "Fase Crítica", experta: "Fase Experta" };

const SECCIONES = MG_HISTORIA;  // historia.js

let estado = null;   // respuesta de fam_estado
let nuevo = null;    // { nombre, mes } del hijo que se está registrando
let actual = null;   // hijo con el que se trabaja la historia
let respuestas = {}; // historia del hijo actual, por sección
let seccion = null;  // sección abierta

// ---------- Pantallas ----------
function ver(id) {
  for (const v of VISTAS) $(v).hidden = v !== id;
  const n = PASO[id];
  $("barra").hidden = $("paso-n").hidden = !n;
  if (n) {
    [...$("barra").children].forEach((s, i) => s.classList.toggle("on", i < n));
    $("paso-n").textContent = `Paso ${n} de 5`;
  }
  $("btn-salir").hidden = id === "v-entrar";
  vistaActual = id;
  $("btn-atras").hidden = !destinoAtras(id);
  aviso("");
  window.scrollTo(0, 0);
}

// Botón "Atrás" arriba: vuelve al paso anterior sin perder lo escrito.
let vistaActual = null;
function destinoAtras(id) {
  const conHijos = (estado?.hijos?.length ?? 0) > 0;
  return {
    "v-datos": conHijos ? mostrarFamilia : null,
    "v-hijo": conHijos ? () => { nuevo = null; mostrarFamilia(); } : pasoDatos,
    "v-aut": pasoHijo,
    "v-no": () => ver("v-aut"),
    "v-seccion": mostrarHistoria,
    "v-historia": conHijos ? mostrarFamilia : null,
  }[id] ?? null;
}
$("btn-atras").addEventListener("click", () => destinoAtras(vistaActual)?.());

function aviso(texto) { $("mensaje").textContent = texto; }

function error(e) {
  if (e.codigo === "SESION") { mgGuardar(null); ver("v-entrar"); aviso("Tu sesión venció. Entra de nuevo."); return; }
  aviso(e.codigo === "DATOS_INVALIDOS" ? "Revisa los datos marcados." : e.message);
}

async function ocupado(boton, trabajo) {
  boton.disabled = true;
  try { await trabajo(); } catch (e) { error(e); } finally { boton.disabled = false; }
}

function primerNombre(t) { return (t ?? "").trim().split(/\s+/)[0] ?? ""; }

// Chips de Sí/No: un grupo de botones que guarda su valor en data-elegido.
function chips(grupo, valor) {
  for (const b of grupo.querySelectorAll(".rg-chip")) {
    b.setAttribute("aria-pressed", String(b.dataset.valor === valor));
    b.onclick = () => {
      grupo.dataset.elegido = b.dataset.valor;
      for (const o of grupo.querySelectorAll(".rg-chip")) o.setAttribute("aria-pressed", String(o === b));
      grupo.classList.remove("rg-falta");
      grupo.dispatchEvent(new Event("cambio"));
    };
  }
  if (valor !== undefined && valor !== null) grupo.dataset.elegido = valor; else delete grupo.dataset.elegido;
}

// Al corregir un campo marcado, se quita la marca.
document.addEventListener("input", (ev) => ev.target.classList?.remove("rg-falta", "aut-falta"));
document.addEventListener("change", (ev) => ev.target.closest?.(".aut-pregunta, .aut-declaracion")?.classList.remove("aut-falta"));

// ---------- Inicio ----------
async function iniciar() {
  $("btn-google").addEventListener("click", mgEntrarConGoogle);
  $("btn-salir").addEventListener("click", mgSalir);
  if (!MG_CONFIG.supabaseUrl) { ver("v-entrar"); aviso("Falta la conexión con Supabase."); return; }
  if (!mgSesion?.access_token) { ver("v-entrar"); return; }
  try {
    estado = await mgRpc("fam_estado");
  } catch (e) {
    mgGuardar(null); ver("v-entrar");
    aviso(e.codigo === "SESION" ? "Tu sesión venció. Entra de nuevo." : e.message);
    return;
  }
  if (!estado.datos) return pasoDatos();
  if (!estado.hijos.length) return pasoHijo();
  mostrarFamilia();
}

// ---------- Paso 1: tus datos ----------
function pasoDatos() {
  const f = $("v-datos");
  const d = estado?.datos;
  f.nombre.value = d?.nombre ?? "";
  f.parentesco.value = d?.parentesco ?? "";
  f.celular.value = d?.celular ?? "";
  chips(f.querySelector('[data-campo="whatsapp"]'), d ? String(d.whatsapp) : null);
  ver("v-datos");
}

$("v-datos").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const f = ev.currentTarget;
  const grupo = f.querySelector('[data-campo="whatsapp"]');
  const faltan = [];
  if (f.nombre.value.trim().length < 3) faltan.push(f.nombre);
  if (!f.parentesco.value) faltan.push(f.parentesco);
  if (!/^\+?[0-9 ]{7,20}$/.test(f.celular.value.trim())) faltan.push(f.celular);
  if (!grupo.dataset.elegido) faltan.push(grupo);
  for (const el of f.querySelectorAll(".rg-falta")) el.classList.remove("rg-falta");
  if (faltan.length) { faltan.forEach((el) => el.classList.add("rg-falta")); aviso("Revisa los datos marcados. El celular va solo con números."); return; }
  ocupado(f.querySelector('[type="submit"]'), async () => {
    await mgRpc("fam_mis_datos_guardar", {
      p_nombre: f.nombre.value.trim(), p_parentesco: f.parentesco.value,
      p_celular: f.celular.value.trim(), p_whatsapp: grupo.dataset.elegido === "true",
    });
    estado = await mgRpc("fam_estado");
    if (estado.hijos.length) mostrarFamilia(); else pasoHijo();
  });
});

// ---------- Paso 2: el niño ----------
function llenarFecha() {
  const f = $("v-hijo");
  if (f.mes.options.length) return;
  f.mes.append(new Option("Mes", ""));
  MESES.forEach((m, i) => f.mes.append(new Option(m[0].toUpperCase() + m.slice(1), String(i + 1).padStart(2, "0"))));
  const hoy = Number(mgHoy().slice(0, 4));
  f.anio.append(new Option("Año", ""));
  for (let a = hoy; a >= hoy - 18; a--) f.anio.append(new Option(String(a), String(a)));
  f.mes.addEventListener("change", mostrarFase);
  f.anio.addEventListener("change", mostrarFase);
}

// Misma regla que fase_por_edad en la base: menos de 3 años Sensorial, de 3 a 5 Lúdica, 6 a 10 Lógica, 11 a 15 Crítica.
function fase(mes) {
  const [a, m] = mgHoy().split("-").map(Number);
  const [na, nm] = mes.split("-").map(Number);
  const meses = (a - na) * 12 + (m - nm);
  const anos = Math.floor(meses / 12);
  const id = anos < 3 ? "sensorial" : anos < 6 ? "ludica" : anos < 11 ? "logica" : anos < 16 ? "critica" : "experta";
  return { id, anos, meses };
}

function mesElegido() {
  const f = $("v-hijo");
  return f.mes.value && f.anio.value ? `${f.anio.value}-${f.mes.value}-01` : null;
}

function mostrarFase() {
  const mes = mesElegido();
  const caja = $("h-fase");
  if (!mes || mes > mgHoy()) { caja.hidden = true; return; }
  const r = fase(mes);
  const edad = r.anos >= 1 ? `${r.anos} ${r.anos === 1 ? "año" : "años"}` : `${r.meses} ${r.meses === 1 ? "mes" : "meses"}`;
  $("h-fase-texto").textContent = `${FASES[r.id]} · ${edad}`;
  caja.hidden = false;
}

function pasoHijo() {
  llenarFecha();
  const f = $("v-hijo");
  f.reset();
  if (nuevo) {
    f.nombre.value = nuevo.nombre;
    [f.anio.value, f.mes.value] = nuevo.mes.split("-");
  }
  $("btn-hijo-volver").hidden = !estado?.hijos?.length;
  mostrarFase();
  ver("v-hijo");
}

$("btn-hijo-volver").addEventListener("click", () => { nuevo = null; mostrarFamilia(); });

$("v-hijo").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const f = ev.currentTarget;
  const nombre = f.nombre.value.trim();
  const mes = mesElegido();
  for (const el of f.querySelectorAll(".rg-falta")) el.classList.remove("rg-falta");
  const faltan = [];
  if (!nombre || nombre.split(/\s+/).length > 2) faltan.push(f.nombre);
  if (!mes || mes > mgHoy()) faltan.push(f.mes, f.anio);
  if (faltan.length) { faltan.forEach((el) => el.classList.add("rg-falta")); aviso("Escribe solo su nombre de pila y elige mes y año."); return; }
  nuevo = { nombre, mes };
  pasoAutorizacion();
});

// ---------- Paso 3: autorización ----------
let autCargada = false;

async function cargarAutorizacion() {
  if (autCargada) return;
  const r = await fetch("../autorizacion/index.html", { cache: "no-cache" });
  if (!r.ok) throw new Error("No se pudo abrir la autorización. Revisa la conexión e inténtalo otra vez.");
  const doc = new DOMParser().parseFromString(await r.text(), "text/html");
  const origen = doc.getElementById("form-aut");
  const version = origen?.querySelector(".aut-version")?.textContent ?? "";
  if (!origen || !version.includes(VERSION)) throw new Error("La autorización cambió de versión. Avísanos por WhatsApp para actualizar el registro.");
  origen.querySelectorAll("script, .aut-acciones, #mensaje, #hecho").forEach((el) => el.remove());
  const destino = $("aut-texto");
  destino.replaceChildren(...[...origen.children].map((el) => document.importNode(el, true)));
  autCargada = true;
}

async function pasoAutorizacion() {
  ver("v-aut");
  try { await cargarAutorizacion(); } catch (e) { aviso(e.message); return; }
  const f = $("v-aut");
  for (const el of f.querySelectorAll(".js-nombre")) el.textContent = nuevo.nombre;
  for (const el of f.querySelectorAll(".aut-falta")) el.classList.remove("aut-falta");
  for (const r of f.querySelectorAll('input[type="radio"]')) r.checked = false;
  f.declaracion.checked = false;
  f.estudiante_nombre.value = "";
  f.firma_nombre.value = estado?.datos?.nombre ?? "";
  f.firma_documento.value = "";
  f.firma_parentesco.value = [...f.firma_parentesco.options].some((o) => o.value === estado?.datos?.parentesco) ? estado.datos.parentesco : "";
  f.firma_telefono.value = estado?.datos?.celular ?? "";
  f.segundo_cuidador.value = "";
  window.scrollTo(0, 0);
}

$("btn-aut-volver").addEventListener("click", pasoHijo);
$("btn-no-volver").addEventListener("click", () => { ver("v-aut"); });

$("v-aut").addEventListener("submit", (ev) => {
  ev.preventDefault();
  if (!autCargada) return;
  const f = ev.currentTarget;
  const faltan = [];
  for (const fs of f.querySelectorAll("fieldset.aut-pregunta")) {
    const nombre = fs.querySelector('input[type="radio"]')?.name;
    const ok = nombre && f.querySelector(`input[name="${nombre}"]:checked`);
    fs.classList.toggle("aut-falta", !ok);
    if (!ok) faltan.push(fs);
  }
  const textos = [["estudiante_nombre", 2], ["firma_nombre", 3], ["firma_documento", 4], ["firma_parentesco", 1]];
  for (const [campo, min] of textos) {
    const ok = f[campo].value.trim().length >= min;
    f[campo].classList.toggle("aut-falta", !ok);
    if (!ok) faltan.push(f[campo]);
  }
  const decl = f.declaracion.closest(".aut-declaracion");
  decl.classList.toggle("aut-falta", !f.declaracion.checked);
  if (!f.declaracion.checked) faltan.push(decl);
  if (faltan.length) {
    aviso("Falta responder o llenar lo que está marcado en naranja.");
    faltan[0].scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const radio = (n) => f.querySelector(`input[name="${n}"]:checked`).value;
  const firma = {
    participacion: radio("participacion") === "true",
    datos_sensibles: radio("datos_sensibles") === "true",
    herramientas_digitales: radio("herramientas_digitales") === "true",
    fotos_familia: radio("fotos_familia") === "true",
    fotos_redes: radio("fotos_redes"),
    whatsapp: radio("whatsapp") === "true",
    opinion_estudiante: radio("opinion_estudiante"),
    estudiante_nombre: f.estudiante_nombre.value.trim(),
    firma_nombre: f.firma_nombre.value.trim(),
    firma_documento: f.firma_documento.value.trim(),
    firma_parentesco: f.firma_parentesco.value,
    firma_telefono: f.firma_telefono.value.trim(),
    segundo_cuidador: f.segundo_cuidador.value.trim(),
    declaracion: true,
  };
  ocupado($("btn-firmar"), async () => {
    const r = await mgRpc("fam_registrar_hijo", { p_nombre: nuevo.nombre, p_nacimiento_mes: nuevo.mes, p_version: VERSION, p_firma: firma });
    if (!r.registrado) {
      $("no-texto").textContent = `Sin la autorización de participación no podemos registrar a ${nuevo.nombre}, así que no guardamos sus datos. Si tienes preguntas antes de decidir, escríbenos.`;
      ver("v-no");
      return;
    }
    actual = { id: r.id, nombre: nuevo.nombre, fase: r.fase, datos_sensibles: r.datos_sensibles, secciones: [] };
    nuevo = null;
    estado = await mgRpc("fam_estado");
    respuestas = {};
    if (actual.datos_sensibles) mostrarHistoria();
    else {
      $("sh-texto").textContent = `Marcaste "No autorizo" en la información de salud y desarrollo, así que no te pedimos la historia de ${actual.nombre}. Si cambias de opinión, escríbenos y te mandamos la autorización otra vez.`;
      ver("v-sin-historia");
    }
  });
});

$("btn-sh-seguir").addEventListener("click", () => mostrarListo());

// ---------- Paso 4: historia del desarrollo ----------
async function abrirHistoria(hijo) {
  actual = { ...hijo };
  respuestas = {};
  try {
    const h = await mgRpc("historia_ver", { p_estudiante: hijo.id });
    respuestas = h?.respuestas ?? {};
    actual.secciones = h?.secciones ?? [];
  } catch (e) { error(e); return; }
  mostrarHistoria();
}

function mostrarHistoria() {
  const hechas = actual.secciones ?? [];
  $("hi-titulo").textContent = `Historia del desarrollo de ${actual.nombre}`;
  $("hi-cuenta").textContent = hechas.length >= SECCIONES.length
    ? "¡Completa! Puedes revisar cualquier parte."
    : `Nos ayuda a preparar su primera clase. Vas en ${hechas.length} de ${SECCIONES.length}. Se guarda cada parte.`;
  const lista = $("hi-lista");
  lista.replaceChildren();
  for (const s of SECCIONES) {
    const ok = hechas.includes(s.id);
    const b = mgCrear("button", "rg-sec");
    b.type = "button";
    b.append(mgCrear("span", "rg-dot" + (ok ? " ok" : ""), ok ? "✓" : ""), mgCrear("span", null, s.titulo),
      mgCrear("span", "rg-mini", ok ? "Listo" : respuestas[s.id] ? "Empezada" : "Falta"));
    b.addEventListener("click", () => abrirSeccion(s));
    lista.append(b);
  }
  const siguiente = SECCIONES.find((s) => !hechas.includes(s.id));
  const seguir = $("btn-hi-seguir");
  seguir.textContent = siguiente ? `Seguir con ${siguiente.titulo}` : "Terminar";
  seguir.onclick = () => (siguiente ? abrirSeccion(siguiente) : mostrarListo());
  $("btn-hi-despues").hidden = !siguiente;
  ver("v-historia");
}

$("btn-hi-despues").addEventListener("click", () => mostrarListo());

function abrirSeccion(s) {
  seccion = s;
  const previas = respuestas[s.id] ?? {};
  const i = SECCIONES.indexOf(s);
  $("se-cuenta").textContent = `Historia de ${actual.nombre} · parte ${i + 1} de ${SECCIONES.length}`;
  $("se-titulo").textContent = s.titulo;
  $("se-ayuda").textContent = s.ayuda;
  $("se-ayuda").hidden = !s.ayuda;
  const caja = $("se-preguntas");
  caja.replaceChildren();
  for (const p of s.preguntas) {
    const bloque = mgCrear("div", "rg-pregunta");
    bloque.dataset.pregunta = p.id;
    bloque.append(mgCrear("span", "rg-q", p.q));
    if (p.op) {
      const grupo = mgCrear("div", "rg-opciones");
      grupo.dataset.tipo = "opciones";
      for (const o of p.op) {
        const b = mgCrear("button", "rg-chip", o);
        b.type = "button";
        b.dataset.valor = o;
        grupo.append(b);
      }
      bloque.append(grupo);
      chips(grupo, previas[p.id]);
      if (p.detalle) {
        const det = mgCrear("input", "rg-inp rg-detalle");
        det.maxLength = 300;
        det.placeholder = p.detalleQ;
        det.setAttribute("aria-label", p.detalleQ);
        det.value = previas[`${p.id}_cual`] ?? "";
        det.hidden = previas[p.id] !== p.detalle;
        grupo.addEventListener("cambio", () => { det.hidden = grupo.dataset.elegido !== p.detalle; if (!det.hidden) det.focus(); });
        bloque.append(det);
      }
    } else {
      const campo = mgCrear(p.tipo === "parrafo" ? "textarea" : "input", "rg-inp");
      campo.maxLength = p.tipo === "parrafo" ? 1000 : 200;
      campo.setAttribute("aria-label", p.q);
      campo.value = previas[p.id] ?? "";
      bloque.append(campo);
    }
    caja.append(bloque);
  }
  ver("v-seccion");
}

$("btn-se-volver").addEventListener("click", () => mostrarHistoria());

$("v-seccion").addEventListener("submit", (ev) => {
  ev.preventDefault();
  const datos = {};
  let faltan = 0;
  for (const p of seccion.preguntas) {
    const bloque = $("se-preguntas").querySelector(`[data-pregunta="${p.id}"]`);
    if (p.op) {
      const grupo = bloque.querySelector(".rg-opciones");
      const v = grupo.dataset.elegido;
      if (v) datos[p.id] = v; else faltan++;
      const det = bloque.querySelector(".rg-detalle");
      if (det && !det.hidden && det.value.trim()) datos[`${p.id}_cual`] = det.value.trim();
    } else {
      const v = bloque.querySelector(".rg-inp").value.trim();
      if (v) datos[p.id] = v;
    }
  }
  // La sección de fortalezas cuenta como lista con al menos una respuesta escrita; las demás, con todas las opciones elegidas.
  const terminada = seccion.preguntas.some((p) => p.op) ? faltan === 0 : Object.keys(datos).length > 0;
  ocupado(ev.currentTarget.querySelector('[type="submit"]'), async () => {
    const r = await mgRpc("fam_historia_guardar", { p_estudiante: actual.id, p_seccion: seccion.id, p_respuestas: datos, p_terminada: terminada });
    respuestas[seccion.id] = datos;
    actual.secciones = r.secciones ?? [];
    const h = estado?.hijos?.find((x) => x.id === actual.id);
    if (h) h.secciones = actual.secciones;
    mostrarHistoria();
    if (!terminada) aviso(`Guardamos lo que respondiste. Faltan ${faltan || "algunas"} preguntas de "${seccion.titulo}" para darla por lista.`);
  });
});

// ---------- Paso 5: listo ----------
function mostrarListo() {
  $("li-titulo").textContent = `¡Listo, ${primerNombre(estado?.datos?.nombre)}!`;
  $("li-texto").textContent = `Recibimos el registro de ${actual.nombre}. Te escribimos por WhatsApp para agendar su línea base.`;
  const r = $("li-resumen");
  r.replaceChildren(
    mgCrear("p", "rg-li", "✓ Tus datos"),
    mgCrear("p", "rg-li", `✓ ${actual.nombre} · ${FASES[actual.fase] ?? ""}`),
    mgCrear("p", "rg-li", "✓ Autorización firmada"));
  const n = actual.secciones?.length ?? 0;
  const linea = !actual.datos_sensibles ? "○ Historia del desarrollo: no autorizada"
    : n >= SECCIONES.length ? "✓ Historia del desarrollo completa"
    : `● Historia: ${n} de ${SECCIONES.length}, la puedes terminar luego con este mismo enlace`;
  const p = mgCrear("p", "rg-li", linea);
  if (actual.datos_sensibles && n < SECCIONES.length) p.style.color = "var(--naranja-profundo)";
  r.append(p);
  ver("v-listo");
}

// ---------- Familia que vuelve al enlace ----------
function mostrarFamilia() {
  $("fa-titulo").textContent = `Hola, ${primerNombre(estado.datos?.nombre)}`;
  const lista = $("fa-lista");
  lista.replaceChildren();
  for (const h of estado.hijos) {
    const fila = mgCrear("div", "rg-hijo");
    fila.append(mgCrear("span", "mg-inicial", (h.nombre ?? "?").slice(0, 1)));
    const info = mgCrear("div");
    info.append(mgCrear("strong", null, h.nombre), mgCrear("p", "rg-mini", FASES[h.fase] ?? ""));
    const tags = mgCrear("div", "rg-tags");
    tags.append(mgCrear("span", "rg-tag" + (h.autorizado ? "" : " n"), h.autorizado ? "Autorización firmada" : "Falta autorización"));
    const n = h.secciones?.length ?? 0;
    if (h.datos_sensibles) tags.append(mgCrear("span", "rg-tag" + (n >= SECCIONES.length ? "" : " n"),
      n >= SECCIONES.length ? "Historia completa" : `Historia ${n} de ${SECCIONES.length}`));
    info.append(tags);
    const corregir = mgCrear("button", "rg-enlace", "Corregir nombre");
    corregir.type = "button";
    corregir.addEventListener("click", () => corregirNombre(h, info, corregir));
    info.append(corregir);
    fila.append(info);
    if (h.datos_sensibles) {
      const b = mgCrear("button", "rg-btn rg-btn-chico" + (n >= SECCIONES.length ? " rg-btn-borde" : ""), n >= SECCIONES.length ? "Ver" : "Completar");
      b.type = "button";
      b.addEventListener("click", () => ocupado(b, () => abrirHistoria(h)));
      fila.append(b);
    }
    lista.append(fila);
  }
  ver("v-familia");
}

// Corregir el nombre de pila si la familia se equivocó (migración 029). La firma guardada no cambia.
function corregirNombre(h, info, boton) {
  boton.hidden = true;
  const form = mgCrear("form", "rg-corregir");
  const campo = mgCrear("input", "rg-inp");
  campo.value = h.nombre; campo.maxLength = 40; campo.setAttribute("aria-label", "Nombre de pila");
  const guardar = mgCrear("button", "rg-btn rg-btn-chico", "Guardar");
  form.append(campo, guardar);
  info.append(form);
  campo.focus();
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const nombre = campo.value.trim();
    if (!nombre || nombre.split(/\s+/).length > 2) { campo.classList.add("rg-falta"); aviso("Escribe solo su nombre de pila."); return; }
    ocupado(guardar, async () => {
      await mgRpc("fam_hijo_nombre", { p_estudiante: h.id, p_nombre: nombre });
      estado = await mgRpc("fam_estado");
      mostrarFamilia();
      aviso("");
    });
  });
}

$("btn-fa-otro").addEventListener("click", () => { nuevo = null; pasoHijo(); });
$("btn-otro").addEventListener("click", () => { nuevo = null; pasoHijo(); });

iniciar();
