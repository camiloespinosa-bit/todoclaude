// Diagnóstico de oído gratis (Nivel 0 del programa de adultos). Ver diagnostico/README.md.
// La base decide quién puede entrar y guarda todo (migración 046). La lectura la califica la
// función del servidor `diagnostico` (Azure). Todo se pinta como texto, nunca como HTML.

const DG_VERSION_CLAVE = "diagnostico-datos";
const DG_MAX_ESCUCHAS = 3;
const DG_MAX_SEG = 20;
const $ = (id) => document.getElementById(id);

const DG_ERRORES = {
  SIN_AUTORIZACION: "Para seguir, marca la casilla de autorización.",
  NOMBRE_INVALIDO: "Escribe tu nombre.",
};

let dg = { intento: null, items: [], version: null, fila: { dictado: [], pares: [], lectura: [] }, i: 0 };

function vista(id) {
  for (const s of document.querySelectorAll("main > section")) s.hidden = s.id !== id;
  window.scrollTo(0, 0);
}
function progreso(n) {
  const p = $("progreso");
  p.hidden = !n;
  [...p.children].forEach((el, k) => { el.className = k + 1 < n ? "ok" : k + 1 === n ? "on" : ""; });
  $("paso").textContent = n ? `${n} de 3` : "";
}
function mensaje(e) {
  return e?.message || "No se pudo. Revisa la conexión e inténtalo otra vez.";
}
const rpc = (f, a) => mgRpc(f, a);
function sonar(archivo) {
  return new Promise((ok) => {
    const a = new Audio(`audio/${archivo}`);
    a.onended = ok; a.onerror = ok;
    a.play().catch(ok);
  });
}

// ---------- Entrada ----------
async function iniciar() {
  const guardado = JSON.parse(localStorage.getItem(DG_VERSION_CLAVE) || "null");
  if (guardado?.nombre) $("nombre").value = guardado.nombre;
  if (guardado?.acepta) $("acepta").checked = true;

  if (!mgSesion?.access_token) { vista("v-entrada"); return; }
  let estado;
  try { estado = await rpc("diag_estado"); }
  catch (e) {
    if (e.codigo === "SESION") { mgGuardar(null); mgSesion = null; vista("v-entrada"); return; }
    vista("v-entrada"); $("msg-entrada").textContent = mensaje(e); return;
  }
  dg.version = estado.version;
  if (!estado.puede) { $("btn-salir-cerrado").hidden = false; vista("v-cerrado"); return; }
  if (estado.intento?.terminado) { mostrarResultado(estado.intento.resultado, estado.intento.nombre); return; }

  $("sin-sesion").hidden = true;
  $("btn-empezar").hidden = false;
  if (estado.intento?.nombre) $("nombre").value = estado.intento.nombre;
  vista("v-entrada");
  // Si volvió de Google o del correo con todo listo, sigue de una vez.
  if (guardado?.acepta && $("nombre").value.trim().length >= 2 && guardado?.seguir) empezar();
}

function datosListos() {
  const nombre = $("nombre").value.trim();
  if (nombre.length < 2) { $("msg-entrada").textContent = DG_ERRORES.NOMBRE_INVALIDO; return null; }
  if (!$("acepta").checked) { $("msg-entrada").textContent = DG_ERRORES.SIN_AUTORIZACION; return null; }
  $("msg-entrada").textContent = "";
  localStorage.setItem(DG_VERSION_CLAVE, JSON.stringify({ nombre, acepta: true, seguir: true }));
  return nombre;
}

$("btn-google").onclick = () => { if (datosListos()) mgEntrarConGoogle(); };
$("btn-correo").onclick = async () => {
  if (!datosListos()) return;
  const correo = $("correo").value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) { $("msg-entrada").textContent = "Revisa tu correo."; return; }
  $("btn-correo").disabled = true;
  const volver = location.origin + location.pathname;
  const r = await fetch(`${MG_CONFIG.supabaseUrl}/auth/v1/otp?redirect_to=${encodeURIComponent(volver)}`, {
    method: "POST",
    headers: { apikey: MG_CONFIG.supabaseAnonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email: correo, create_user: true }),
  }).catch(() => null);
  $("btn-correo").disabled = false;
  $("msg-entrada").textContent = r?.ok
    ? "Listo. Abre el enlace que te llegó al correo desde este mismo celular."
    : "No se pudo enviar el enlace. Espera un minuto e inténtalo otra vez, o entra con Google.";
};
$("btn-empezar").onclick = () => { if (datosListos()) empezar(); };
$("btn-salir-cerrado").onclick = () => mgSalir();

async function empezar() {
  const g = JSON.parse(localStorage.getItem(DG_VERSION_CLAVE) || "{}");
  localStorage.setItem(DG_VERSION_CLAVE, JSON.stringify({ ...g, seguir: false }));
  $("btn-empezar").disabled = true;
  try {
    const d = await rpc("diag_empezar", { p_nombre: $("nombre").value.trim(), p_acepta: $("acepta").checked, p_version: dg.version });
    dg.intento = d.intento;
    dg.items = d.items;
    for (const p of ["dictado", "pares", "lectura"]) dg.fila[p] = d.items.filter((it) => it.parte === p && !it.hecho);
    siguienteParte();
  } catch (e) { $("msg-entrada").textContent = mensaje(e); }
  $("btn-empezar").disabled = false;
}

function siguienteParte() {
  if (dg.fila.dictado.length) return mostrarDictado();
  if (dg.fila.pares.length) return mostrarPar();
  if (dg.fila.lectura.length) return mostrarLectura();
  terminar();
}
function total(parte) { return dg.items.filter((it) => it.parte === parte).length; }
function numero(parte) { return total(parte) - dg.fila[parte].length + 1; }

// ---------- Dictado ----------
let escuchas = 0;
function mostrarDictado() {
  progreso(1); vista("v-dictado");
  escuchas = 0;
  $("dic-kick").textContent = `Parte 1 · Frase ${numero("dictado")} de ${total("dictado")}`;
  $("dic-texto").value = "";
  pintarEscuchas();
}
function pintarEscuchas() {
  const d = $("dic-dots"); d.replaceChildren();
  for (let k = 0; k < DG_MAX_ESCUCHAS; k++) { const i = document.createElement("i"); if (k < escuchas) i.className = "off"; d.append(i); }
  d.append(document.createTextNode(` quedan ${DG_MAX_ESCUCHAS - escuchas} de ${DG_MAX_ESCUCHAS} escuchas`));
  $("dic-play").disabled = escuchas >= DG_MAX_ESCUCHAS;
}
$("dic-play").onclick = async () => {
  if (escuchas >= DG_MAX_ESCUCHAS) return;
  escuchas++; pintarEscuchas(); $("dic-play").disabled = true;
  await sonar(dg.fila.dictado[0].audio);
  $("dic-play").disabled = escuchas >= DG_MAX_ESCUCHAS;
};
$("dic-sig").onclick = async () => {
  if (!escuchas) { $("dic-kick").textContent = "Primero toca el botón para escuchar"; return; }
  $("dic-sig").disabled = true;
  try {
    await rpc("diag_responder", { p_intento: dg.intento, p_item: dg.fila.dictado[0].id, p_texto: $("dic-texto").value });
    dg.fila.dictado.shift(); siguienteParte();
  } catch (e) { alertar(e); }
  $("dic-sig").disabled = false;
};

// ---------- Pares ----------
function mostrarPar() {
  progreso(2); vista("v-pares");
  $("par-kick").textContent = `Parte 2 · Par ${numero("pares")} de ${total("pares")}`;
  $("par-play").disabled = false; $("par-igual").disabled = true; $("par-dif").disabled = true;
}
$("par-play").onclick = async () => {
  $("par-play").disabled = true;
  await sonar(dg.fila.pares[0].audio);
  $("par-igual").disabled = false; $("par-dif").disabled = false;
};
async function responderPar(igual) {
  $("par-igual").disabled = true; $("par-dif").disabled = true;
  try {
    await rpc("diag_responder", { p_intento: dg.intento, p_item: dg.fila.pares[0].id, p_igual: igual });
    dg.fila.pares.shift(); siguienteParte();
  } catch (e) { alertar(e); $("par-igual").disabled = false; $("par-dif").disabled = false; }
}
$("par-igual").onclick = () => responderPar(true);
$("par-dif").onclick = () => responderPar(false);

// ---------- Lectura ----------
let grabando = false, tope;
function mostrarLectura() {
  progreso(3); vista("v-lectura");
  $("lec-kick").textContent = `Parte 3 · Frase ${numero("lectura")} de ${total("lectura")}`;
  $("lec-frase").textContent = dg.fila.lectura[0].texto;
  $("lec-estado").textContent = "Toca para grabar · toca otra vez para parar";
  $("lec-sig").disabled = true; $("lec-rec").disabled = false;
}
$("lec-rec").onclick = async () => {
  if (!grabando) {
    try { await Grabadora.empezar(); }
    catch { $("lec-estado").textContent = "Necesitamos permiso para usar el micrófono. Revisa el permiso del navegador."; return; }
    grabando = true; $("lec-rec").classList.add("grabando");
    $("lec-estado").textContent = "Grabando… toca para parar";
    tope = setTimeout(() => grabando && $("lec-rec").click(), DG_MAX_SEG * 1000);
    return;
  }
  clearTimeout(tope);
  grabando = false; $("lec-rec").classList.remove("grabando");
  const { wav, segundos } = Grabadora.parar();
  if (segundos < 0.8) { $("lec-estado").textContent = "Muy corto. Toca, lee la frase completa y vuelve a tocar."; return; }
  $("lec-rec").disabled = true;
  $("lec-estado").textContent = "Oki está escuchando…";
  const ok = await enviarLectura(wav);
  $("lec-rec").disabled = false;
  if (ok) { $("lec-estado").textContent = "Listo. Si quieres, grábala otra vez."; $("lec-sig").disabled = false; }
  else $("lec-estado").textContent = "No se pudo enviar. Toca y graba otra vez.";
};
async function enviarLectura(wav, reintento = true) {
  const it = dg.fila.lectura[0];
  const r = await fetch(`${MG_CONFIG.supabaseUrl}/functions/v1/diagnostico?intento=${dg.intento}&item=${it.id}`, {
    method: "POST",
    headers: { apikey: MG_CONFIG.supabaseAnonKey, Authorization: `Bearer ${mgSesion?.access_token}`, "Content-Type": "audio/wav" },
    body: wav,
  }).catch(() => null);
  if (r?.status === 401 && reintento && (await mgRenovar())) return enviarLectura(wav, false);
  return !!r?.ok;
}
$("lec-sig").onclick = () => { dg.fila.lectura.shift(); siguienteParte(); };

// ---------- Resultado ----------
async function terminar() {
  progreso(0);
  try { mostrarResultado(await rpc("diag_terminar", { p_intento: dg.intento }), $("nombre").value.trim()); }
  catch (e) { alertar(e); }
}

function caja(numero, etiqueta) {
  const d = mgCrear("div"); d.append(mgCrear("b", "", numero), mgCrear("span", "", etiqueta)); return d;
}
function barra(titulo, ok, tot) {
  const d = mgCrear("div", "dg-bar"), t = mgCrear("div", "t");
  t.append(mgCrear("span", "", titulo), mgCrear("span", "", `${ok} de ${tot}`));
  const b = mgCrear("div", "b"), i = mgCrear("i", tot && ok / tot < 0.6 ? "bajo" : "");
  i.style.width = `${tot ? Math.round((ok / tot) * 100) : 0}%`;
  b.append(i); d.append(t, b); return d;
}
function mostrarResultado(r, nombre) {
  progreso(0); vista("v-resultado");
  if (!r) return;
  $("res-kick").textContent = nombre ? `Tu mapa de oído · ${nombre}` : "Tu mapa de oído";
  $("res-score").replaceChildren(
    caja(`${r.dictado.ok}/${r.dictado.total}`, "oíste bien"),
    caja(`${r.pares.ok}/${r.pares.total}`, "pares"),
    caja(`${r.lectura.ok}/${r.lectura.total}`, "se te entendió"));
  const a = r.pares.areas ?? {};
  const barras = [];
  if (a.vocales) barras.push(barra("Vocales (ship / sheep)", a.vocales.ok, a.vocales.total));
  if (a.consonantes) barras.push(barra("Consonantes (berry / very)", a.consonantes.ok, a.consonantes.total));
  if (a.finales) barras.push(barra("Finales (play / played)", a.finales.ok, a.finales.total));
  barras.push(barra("Palabras que se pegan (frases completas)", r.dictado.frases_completas, r.dictado.frases));
  $("res-barras").replaceChildren(...barras);

  const c = $("res-costaron"); c.replaceChildren();
  if (r.lectura.costaron?.length) {
    c.append(mgCrear("p", "dg-suave", "Al leer, estas palabras costaron:"));
    const w = mgCrear("div", "dg-words");
    for (const x of r.lectura.costaron) w.append(mgCrear("u", "", x.palabra));
    c.append(w);
  }
}
$("btn-nivel0").onclick = () => { $("msg-nivel0").textContent = "Muy pronto podrás inscribirte aquí mismo."; };

function alertar(e) {
  const v = [...document.querySelectorAll("main > section")].find((s) => !s.hidden);
  let m = v?.querySelector(".dg-msg");
  if (!m) { m = mgCrear("p", "dg-msg"); v?.append(m); }
  m.textContent = mensaje(e);
}

iniciar();
