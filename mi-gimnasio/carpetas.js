// Pestaña "Carpetas y profes" del panel administrativo (/admin/). Solo administración.
//
// Decisión de Camilo (21 dic 2026): los docentes no tocan nada del Drive. Administración une a cada
// niño con sus dos carpetas de Drive (Buzón y Clases) y con su profe, y el profe recibe su panel
// (/profe/) ya listo. Antes esto estaba en /profe/ > Organizar; ahora vive solo aquí.
//
// Usa las mismas funciones de la migración 027 (adm_pd_resumen, adm_pd_drive, adm_pd_asignar,
// adm_pd_sugerencia_leida). La base de datos ya exige administración: la página solo las muestra.
// Las carpetas se guardan en Supabase, nunca en este repositorio.

Object.assign(MG_ERRORES, {
  CARPETA_INVALIDA: "Ese enlace no parece de una carpeta de Drive. Ábrela en Drive y copia la dirección del navegador.",
});

// Saca el id de un enlace de carpeta de Drive (o deja el texto si ya es un id).
function cpIdDeCarpeta(texto) {
  const t = (texto ?? "").trim();
  const m = t.match(/\/folders\/([A-Za-z0-9_-]{10,80})/) ?? t.match(/[?&]id=([A-Za-z0-9_-]{10,80})/);
  return m ? m[1] : t;
}

function cpEnlace(id) {
  return id ? `https://drive.google.com/drive/folders/${id}` : "";
}

function cpAviso(texto, ok = false) {
  const m = document.getElementById("m-carpetas");
  m.textContent = texto;
  m.classList.toggle("ok", ok);
}

// Guarda las dos carpetas de un niño. Devuelve true si quedaron guardadas (o borradas a propósito).
async function cpGuardarCarpetas(estudianteId, buzon, clases) {
  const b = cpIdDeCarpeta(buzon);
  const c = cpIdDeCarpeta(clases);
  if ((b && !c) || (!b && c)) throw new Error("Faltan las dos carpetas: el Buzón y Clases.");
  await mgRpc("adm_pd_drive", { p_estudiante: estudianteId, p_buzon: b, p_clases: c });
  return Boolean(b && c);
}

function cpCampo(etiqueta, valor) {
  const l = mgCrear("label", "cp-campo");
  l.append(mgCrear("span", null, etiqueta));
  const i = mgCrear("input");
  i.type = "url";
  i.placeholder = "https://drive.google.com/drive/folders/…";
  i.value = cpEnlace(valor);
  l.append(i);
  return [l, i];
}

let cpDatos = null;

// Con `recargar` no borra el mensaje de lo que se acaba de guardar.
async function cargarCarpetas(recargar = false) {
  if (!recargar) cpAviso("Cargando…");
  try { cpDatos = await mgRpc("adm_pd_resumen"); if (!recargar) cpAviso(""); }
  catch (e) { cpAviso(e.message); return; }
  pintarCarpetas();
}

function pintarCarpetas() {
  const datos = cpDatos;
  if (!datos) return;
  const caja = document.getElementById("lista-carpetas");
  const filtro = document.getElementById("cp-buscar").value.trim().toLowerCase();
  const soloFaltan = document.getElementById("cp-faltan").checked;
  caja.replaceChildren();

  const lista = (datos.estudiantes ?? []).filter((e) => {
    const listo = e.carpeta_buzon && e.carpeta_clases && e.docentes.length;
    if (soloFaltan && listo) return false;
    return !filtro || `${e.nombre} ${e.codigo}`.toLowerCase().includes(filtro);
  });
  if (!datos.estudiantes?.length) {
    caja.append(mgCrear("p", "mg-suave", "No hay fichas activas. Llegan solas cuando una familia se registra, o se crean en Fichas y cuentas."));
  } else if (!lista.length) {
    caja.append(mgCrear("p", "mg-suave", soloFaltan ? "Todos los niños ya tienen carpetas y profe." : "Ningún niño coincide con la búsqueda."));
  }

  for (const e of lista) {
    const card = mgCrear("article", "mg-card cp-nino");
    const cab = mgCrear("div", "cp-cab");
    cab.append(mgCrear("h2", null, `${e.nombre} · ${e.codigo}`));
    const tags = mgCrear("p", "mg-tags");
    const conCarpetas = Boolean(e.carpeta_buzon && e.carpeta_clases);
    tags.append(mgCrear("span", "mg-etiqueta " + (conCarpetas ? "ok" : "falta"), conCarpetas ? "Carpetas unidas" : "Faltan carpetas"));
    tags.append(mgCrear("span", "mg-etiqueta " + (e.docentes.length ? "ok" : "falta"), e.docentes.length ? "Con profe" : "Sin profe"));
    cab.append(tags);

    const [lb, ib] = cpCampo("Carpeta Buzón (donde llegan las fotos del registro)", e.carpeta_buzon);
    const [lc, ic] = cpCampo("Carpeta Clases (donde la tarea deja las clases y Para casa)", e.carpeta_clases);
    const guardar = mgCrear("button", "mg-boton mg-boton-chico", "Guardar carpetas");
    guardar.type = "button";
    guardar.addEventListener("click", async () => {
      guardar.disabled = true;
      try {
        const quedaron = await cpGuardarCarpetas(e.id, ib.value, ic.value);
        cpAviso(quedaron ? `✓ Carpetas de ${e.nombre} guardadas.` : `Se quitaron las carpetas de ${e.nombre}.`, true);
        cargarCarpetas(true);
      } catch (err) { cpAviso(err.message); }
      finally { guardar.disabled = false; }
    });

    const profes = mgCrear("div", "cp-profes");
    profes.append(mgCrear("span", "mg-suave", "Profe:"));
    for (const d of datos.docentes ?? []) {
      const l = mgCrear("label", "cp-profe");
      const c = mgCrear("input");
      c.type = "checkbox";
      c.checked = e.docentes.includes(d.user_id);
      c.addEventListener("change", async () => {
        try {
          await mgRpc("adm_pd_asignar", { p_docente: d.user_id, p_estudiante: e.id, p_asignar: c.checked });
          cpAviso(`✓ ${e.nombre} ${c.checked ? "quedó con" : "ya no está con"} ${d.nombre}.`, true);
          cargarCarpetas(true);
        } catch (err) { c.checked = !c.checked; cpAviso(err.message); }
      });
      l.append(c, document.createTextNode(` ${d.nombre}`));
      profes.append(l);
    }

    card.append(cab, lb, lc, guardar, profes);
    caja.append(card);
  }

  // Sugerencias que dejan los profes en /profe/ sobre las clases preparadas.
  const ul = document.getElementById("lista-sugerencias");
  ul.replaceChildren();
  document.getElementById("n-sugerencias").textContent = String(datos.sugerencias_sin_leer ?? 0);
  if (!datos.sugerencias?.length) ul.append(mgCrear("li", "mg-suave", "Todavía no hay sugerencias de los profes."));
  for (const s of datos.sugerencias ?? []) {
    const li = mgCrear("li", s.leida ? "" : "nueva");
    const fecha = new Date(s.creado_en).toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: MG_ZONA });
    li.append(mgCrear("small", "mg-meta", `${s.estudiante} · ${s.autor} · ${s.numero ? `clase ${s.numero} · ` : ""}${fecha}`),
      mgCrear("p", null, s.texto));
    if (!s.leida) {
      const b = mgCrear("button", "mg-link", "Marcar como leída");
      b.addEventListener("click", async () => {
        try { await mgRpc("adm_pd_sugerencia_leida", { p_id: s.id }); li.classList.remove("nueva"); b.remove(); }
        catch (err) { cpAviso(err.message); }
      });
      li.append(b);
    }
    ul.append(li);
  }
}

document.getElementById("cp-buscar").addEventListener("input", pintarCarpetas);
document.getElementById("cp-faltan").addEventListener("change", pintarCarpetas);
