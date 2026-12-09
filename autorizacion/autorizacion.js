// Consentimiento informado de los programas individualizados — El Gimnasio del Cerebro.
// La familia abre un enlace personal (autorizacion/#t=...), lee el documento, marca cada
// autorización y firma. La prueba queda en Supabase (supabase/migrations/019_autorizacion_programas.sql).
//
// Seguridad:
// - El enlace va después de "#": el navegador no lo manda al servidor de la página, solo a Supabase.
// - Al abrirlo se quita de la barra de direcciones (queda solo en esta pestaña), para que no salga
//   en una captura de pantalla ni en el historial.
// - Todo se pinta como texto (textContent), nunca como HTML.

const CONFIG = window.CONFIG_RESERVAS ?? {};
const VERSION = "pi-2026-12-v1"; // cambia junto con el texto y con la lista de 019_autorizacion_programas.sql
const CLAVE_TOKEN = "autorizacion-enlace";

const $ = (id) => document.getElementById(id);
const form = $("form-aut");
const estado = $("estado");
const mensaje = $("mensaje");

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
    const codigo = ["ENLACE_INVALIDO", "YA_FIRMADA", "VERSION_INVALIDA", "DATOS_INVALIDOS"].find((c) => texto.includes(c));
    throw new Error(codigo ?? "RED");
  }
  return datos;
}

function mostrar(id) {
  estado.hidden = true;
  for (const s of ["sin-enlace", "ya-firmada", "form-aut"]) $(s).hidden = s !== id;
}

function ponerNombre(nombre) {
  for (const el of document.querySelectorAll(".js-nombre")) el.textContent = nombre;
}

function leerRespuestas() {
  const f = form.elements;
  const radio = (n) => form.querySelector(`input[name="${n}"]:checked`)?.value ?? null;
  const bool = (n) => (radio(n) === null ? null : radio(n) === "true");
  return {
    participacion: bool("participacion"),
    datos_sensibles: bool("datos_sensibles"),
    herramientas_digitales: bool("herramientas_digitales"),
    fotos_familia: bool("fotos_familia"),
    fotos_redes: radio("fotos_redes"),
    whatsapp: bool("whatsapp"),
    opinion_estudiante: radio("opinion_estudiante"),
    estudiante_nombre: f.estudiante_nombre.value.trim(),
    firma_nombre: f.firma_nombre.value.trim(),
    firma_documento: f.firma_documento.value.trim(),
    firma_parentesco: f.firma_parentesco.value,
    firma_telefono: f.firma_telefono.value.trim(),
    segundo_cuidador: f.segundo_cuidador.value.trim(),
    declaracion: f.declaracion.checked,
  };
}

// Devuelve el primer campo que falta, para llevar a la persona allí.
function primerFaltante(d) {
  for (const n of ["participacion", "datos_sensibles", "herramientas_digitales", "fotos_familia", "fotos_redes", "whatsapp", "opinion_estudiante"]) {
    if (d[n] === null) return { el: form.querySelector(`[data-campo="${n}"]`), texto: "Falta marcar una opción en el punto 7." };
  }
  if (d.estudiante_nombre.length < 2) return { el: form.elements.estudiante_nombre, texto: "Falta el nombre completo del estudiante." };
  if (d.firma_nombre.length < 3) return { el: form.elements.firma_nombre, texto: "Falta tu nombre completo." };
  if (d.firma_documento.length < 4) return { el: form.elements.firma_documento, texto: "Falta tu documento de identidad." };
  if (!d.firma_parentesco) return { el: form.elements.firma_parentesco, texto: "Falta el parentesco." };
  if (!d.declaracion) return { el: form.elements.declaracion, texto: "Falta marcar la declaración antes de firmar." };
  return null;
}

function fechaLegible(iso) {
  return new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", dateStyle: "long", timeStyle: "short" }).format(new Date(iso));
}

async function iniciar() {
  if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) { estado.textContent = "La página no está configurada."; return; }
  const token = leerToken();
  if (!/^[0-9a-f]{64}$/.test(token)) { mostrar("sin-enlace"); return; }
  let info;
  try {
    info = await rpc("pi_autorizacion_ver", { p_token: token });
  } catch {
    estado.textContent = "No pudimos abrir el documento. Revisa la conexión y vuelve a cargar la página.";
    return;
  }
  if (!info) { mostrar("sin-enlace"); return; }
  ponerNombre(info.nombre);
  if (info.firmada) { mostrar("ya-firmada"); return; }
  mostrar("form-aut");

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const d = leerRespuestas();
    const falta = primerFaltante(d);
    if (falta) {
      mensaje.textContent = falta.texto;
      falta.el.scrollIntoView({ behavior: "smooth", block: "center" });
      falta.el.classList?.add("aut-falta");
      return;
    }
    const boton = $("btn-firmar");
    boton.disabled = true;
    mensaje.textContent = "Guardando...";
    try {
      const r = await rpc("pi_autorizacion_firmar", { p_token: token, p_version: VERSION, p_datos: d });
      for (const el of form.querySelectorAll("input, select")) el.disabled = true;
      boton.hidden = true;
      mensaje.textContent = "";
      $("hecho-texto").textContent = `Guardamos el consentimiento de ${d.firma_nombre} (${d.firma_parentesco.toLowerCase()}) para ${info.nombre}. Fecha y hora: ${fechaLegible(r.aceptado_en)}`;
      $("hecho").hidden = false;
      $("hecho").scrollIntoView({ behavior: "smooth", block: "start" });
      try { sessionStorage.removeItem(CLAVE_TOKEN); } catch { /* nada */ }
    } catch (e) {
      boton.disabled = false;
      mensaje.textContent = {
        ENLACE_INVALIDO: "Este enlace venció. Escríbenos por WhatsApp y te enviamos uno nuevo.",
        YA_FIRMADA: "Esta autorización ya estaba firmada.",
        VERSION_INVALIDA: "El documento cambió. Vuelve a cargar la página.",
        DATOS_INVALIDOS: "Revisa que todo esté completo.",
      }[e.message] ?? "No se pudo guardar. Revisa la conexión e inténtalo otra vez.";
    }
  });

  form.addEventListener("change", (ev) => {
    ev.target.closest(".aut-falta")?.classList.remove("aut-falta");
    if (ev.target.classList.contains("aut-falta")) ev.target.classList.remove("aut-falta");
  });
}

$("btn-copia").addEventListener("click", () => window.print());
iniciar();
