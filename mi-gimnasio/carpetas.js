// Carpetas de Drive y profe de cada niño en el panel administrativo (/admin/). Solo administración.
// Se muestran dentro de la ficha de cada niño (pestaña Niños, ninos.js).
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
  LINEA_BASE_NO_EN_CURSO: "Esa línea base ya no está en curso. Recarga la página.",
  LINEA_BASE_SIN_TERMINAR: "Primero hay que terminar la línea base (lo toca el profe, o tú con \"Terminarla por el profe\").",
  SESIONES_INVALIDAS: "El número de sesiones debe estar entre 1 y 20.",
  SIN_CARPETA_LINEA_BASE: "Primero une su carpeta Línea base de Drive (arriba) y guarda las carpetas.",
  SIN_CARPETAS: "Primero guarda las carpetas Buzón y Clases.",
  CARPETA_REPETIDA: "Ese enlace de Drive ya está guardado en otra casilla. Cada carpeta es de un solo niño y una sola casilla.",
  TIENE_CLASES: "Este niño ya tiene clases en el panel: su línea base ya se hizo.",
});

// Deja en el buzón de Drive el aviso de la línea base para la tarea de cada hora (función `clases`).
// Si falla, la función lo reintenta sola cada 15 minutos: aquí no hace falta insistir.
async function cpAvisarDrive(estudianteId) {
  const llamar = () => fetch(`${MG_CONFIG.supabaseUrl}/functions/v1/clases`, {
    method: "POST",
    headers: { apikey: MG_CONFIG.supabaseAnonKey, Authorization: `Bearer ${mgSesion?.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ accion: "linea_base", estudiante: estudianteId }),
  }).catch(() => null);
  let r = await llamar();
  if (r?.status === 401 && (await mgRenovar())) r = await llamar();
  return Boolean(r?.ok && (await r.json().catch(() => ({})))?.aviso);
}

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
  const enFicha = !document.getElementById("nn-ficha-vista")?.hidden;
  const m = document.getElementById(enFicha ? "m-carpetas" : "m-ninos");
  m.textContent = texto;
  m.classList.toggle("ok", ok);
}

// Guarda las dos carpetas de un niño. Devuelve true si quedaron guardadas (o borradas a propósito).
// Antes de guardar: ¿algún enlace ya está en otra casilla de este niño o en la ficha de otro?
// (migración 040 lo rechaza también en la base de datos; aquí se dice dónde está).
function cpRepetida(estudianteId, valores) {
  const nuevos = Object.entries(valores).map(([casilla, v]) => [casilla, cpIdDeCarpeta(v)]).filter(([, id]) => id);
  for (let i = 0; i < nuevos.length; i++) {
    for (let j = i + 1; j < nuevos.length; j++) {
      if (nuevos[i][1] === nuevos[j][1]) return `Pusiste el mismo enlace en "${nuevos[i][0]}" y en "${nuevos[j][0]}". Cada casilla lleva una carpeta distinta.`;
    }
  }
  const casillas = { carpeta_buzon: "Buzón", carpeta_clases: "Clases", carpeta_linea_base: "Línea base" };
  for (const otro of cpDatos?.estudiantes ?? []) {
    if (otro.id === estudianteId) continue;
    for (const [campo, nombre] of Object.entries(casillas)) {
      const hallado = nuevos.find(([, id]) => id === otro[campo]);
      if (hallado) return `El enlace de "${hallado[0]}" ya es la carpeta ${nombre} de ${otro.nombre}. Revisa que sea la carpeta de este niño.`;
    }
  }
  return null;
}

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
  const d = mgCrear("span", "cp-drive");
  l.append(i, d);
  cpCampos.push([i, d]);
  i.addEventListener("change", () => cpNombres([i, d]));
  return [l, i];
}

// Nombre real de cada carpeta en Drive y la carpeta que la contiene (función `clases`, acción
// carpetas_info), para ver de un vistazo que el enlace pegado es el de ese niño y esa casilla.
let cpCampos = [];
const cpInfo = new Map();

function cpPintarNombre(input, span) {
  const id = cpIdDeCarpeta(input.value);
  span.className = "cp-drive";
  if (!id) { span.textContent = ""; return; }
  const x = cpInfo.get(id);
  if (x === undefined) { span.textContent = "Buscando la carpeta en Drive…"; return; }
  if (x === null) { span.textContent = ""; return; }   // la función no respondió: no se muestra nada
  if (x.error) { span.textContent = "⚠️ Drive no encuentra esta carpeta. Revisa el enlace."; span.classList.add("mal"); return; }
  if (x.papelera) { span.textContent = `⚠️ "${x.nombre}" está en la papelera de Drive.`; span.classList.add("mal"); return; }
  if (!x.es_carpeta) { span.textContent = `⚠️ "${x.nombre}" es un archivo, no una carpeta.`; span.classList.add("mal"); return; }
  span.textContent = `📁 ${x.nombre}${x.dentro ? ` · dentro de "${x.dentro}"` : ""}`;
}

async function cpNombres(...pares) {
  const lista = pares.length ? pares : cpCampos;
  const faltan = [...new Set(lista.map(([i]) => cpIdDeCarpeta(i.value)).filter((id) => id && !cpInfo.has(id)))];
  lista.forEach(([i, d]) => cpPintarNombre(i, d));
  if (!faltan.length) return;
  const llamar = () => fetch(`${MG_CONFIG.supabaseUrl}/functions/v1/clases`, {
    method: "POST",
    headers: { apikey: MG_CONFIG.supabaseAnonKey, Authorization: `Bearer ${mgSesion?.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ accion: "carpetas_info", ids: faltan }),
  }).catch(() => null);
  let r = await llamar();
  if (r?.status === 401 && (await mgRenovar())) r = await llamar();
  const datos = r?.ok ? await r.json().catch(() => null) : null;
  for (const id of faltan) cpInfo.set(id, datos?.carpetas?.[id] ?? null);
  lista.forEach(([i, d]) => cpPintarNombre(i, d));
}

let cpDatos = null;
let cpTrasCargar = "";   // aviso para mostrar cuando termine de cargar (lo usa "Elegir profe")

function cpFecha(iso) {
  return iso ? new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: MG_ZONA }) : "";
}

function cpBoton(texto, clase, accion) {
  const b = mgCrear("button", clase, texto);
  b.type = "button";
  b.addEventListener("click", async () => {
    b.disabled = true;
    try { await accion(); } catch (err) { cpAviso(err.message); } finally { b.disabled = false; }
  });
  return b;
}

// Conteo real de clases (migración 045): ciclo actual, clase en que va y total de todos los ciclos.
// Lo cuenta la función `clases` en la carpeta Clases de Drive cada 15 minutos.
function cpTextoClases(e) {
  const p = e.progreso;
  if (!p) return Number(e.clases) > 0 ? "En clases" : "Sin clases";
  return `Ciclo ${p.ciclo} · clase ${p.clase} · ${p.total} en total`;
}

// La frase larga: cuántas se han dado y de qué ciclos.
function cpDetalleClases(e) {
  const p = e.progreso;
  if (!p) return Number(e.clases) > 0 ? "Ya va en el ciclo de clases. El conteo de clases aparece en unos minutos." : "";
  const ciclos = Object.entries(p.por_ciclo ?? {}).sort((a, b) => Number(a[0]) - Number(b[0]));
  const partes = ciclos.map(([c, n]) => `${n} del ciclo ${c}`);
  const lista = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : partes[0];
  const base = `Lleva ${p.total} ${p.total === 1 ? "clase" : "clases"} (${lista}).`;
  return p.actual_dada
    ? `${base} La clase ${p.clase} del ciclo ${p.ciclo} ya se dio; la siguiente se prepara sola.`
    : `${base} La clase ${p.clase} del ciclo ${p.ciclo} está preparada y espera su reporte, así que se han dado ${p.dadas}.`;
}

// Línea base (migración 037): ponerla, terminarla por el profe, aprobar el plan y elegir el profe del ciclo.
function cpLineaBase(e, l, docentes) {
  const caja = mgCrear("div", "cp-lb");
  caja.append(mgCrear("h3", null, "Línea base"));
  if (!l && Number(e.clases) > 0) {
    caja.append(mgCrear("p", "mg-suave", `${cpDetalleClases(e)} Su línea base ya se hizo.`));
    return caja;
  }
  if (!l) {
    caja.append(mgCrear("p", "mg-suave", "Todavía no tiene clases. Si apenas empieza, ponlo en línea base: su profe verá las sesiones en vez de clases, y lo que suba llega directo a su carpeta Línea base."));
    const fila = mgCrear("div", "cp-lb-fila");
    const sel = mgCrear("select");
    for (let i = 1; i <= 8; i++) { const o = mgCrear("option", null, `${i} ${i === 1 ? "sesión" : "sesiones"}`); o.value = i; sel.append(o); }
    sel.value = "4";
    fila.append(sel, cpBoton("Poner en línea base", "mg-boton mg-boton-chico", async () => {
      await mgRpc("adm_linea_base", { p_estudiante: e.id, p_activa: true, p_sesiones: Number(sel.value) });
      cpAviso(`✓ ${e.nombre} quedó en línea base (${sel.value} sesiones).`, true);
      cargarCarpetas(true);
    }));
    caja.append(fila);
    return caja;
  }
  const con = l.con_reporte ?? [];
  const reportes = `Sesiones con reporte: ${con.length ? con.join(", ") : "ninguna todavía"} de ${l.sesiones}.`;
  if (l.estado === "en_curso") {
    caja.append(mgCrear("p", null, `En curso desde el ${cpFecha(l.creada_en)}. ${reportes}`));
    const fila = mgCrear("div", "cp-lb-fila");
    fila.append(
      cpBoton("Terminarla por el profe", "mg-boton mg-boton-chico", async () => {
        if (!window.confirm(`¿Terminar la línea base de ${e.nombre}? La tarea prepara el informe para la familia y el plan.`)) return;
        await mgRpc("pd_linea_base_terminar", { p_estudiante: e.id });
        const avisado = await cpAvisarDrive(e.id);
        cpAviso(`✓ Línea base de ${e.nombre} terminada.${avisado ? "" : " El aviso al Drive se reintenta solo en unos minutos."}`, true);
        cargarCarpetas(true);
      }),
      cpBoton("Quitar línea base", "mg-link", async () => {
        if (!window.confirm(`¿Quitar la línea base de ${e.nombre}? Queda en el ciclo de clases de siempre.`)) return;
        await mgRpc("adm_linea_base", { p_estudiante: e.id, p_activa: false });
        cpAviso(`Se quitó la línea base de ${e.nombre}.`, true);
        cargarCarpetas(true);
      }));
    caja.append(fila);
    return caja;
  }
  if (l.estado === "terminada") {
    caja.classList.add("cp-lb-lista");
    caja.append(
      mgCrear("p", null, `${l.terminada_por ?? "El profe"} la terminó el ${cpFecha(l.terminada_en)}. ${reportes}`),
      mgCrear("p", "mg-suave", "En la próxima revisión de la hora, la tarea deja en Drive los borradores del informe para la familia (carpeta Informes) y del plan (carpeta Línea base), y te avisa. Revísalos y corrígelos allí. El informe lo envían ustedes: el profe no lo manda."));
    if (l.aviso_pendiente) caja.append(mgCrear("p", "mg-suave", `⏳ El aviso al Drive todavía no sale${l.aviso_error ? ` (${l.aviso_error})` : ""}. Se reintenta solo cada 15 minutos.`));
    const fila = mgCrear("div", "cp-lb-fila");
    const sel = mgCrear("select");
    sel.append(Object.assign(mgCrear("option", null, "Elige el profe de las clases…"), { value: "" }));
    for (const d of docentes) { const o = mgCrear("option", null, d.nombre); o.value = d.user_id; sel.append(o); }
    if (e.docentes.length === 1) sel.value = e.docentes[0];
    fila.append(sel, cpBoton("Aprobar plan y empezar clases", "mg-boton mg-boton-chico cp-lb-aprobar", async () => {
      if (!sel.value) throw new Error("Elige primero el profe que seguirá con las clases.");
      if (!window.confirm(`¿Ya revisaste el plan de ${e.nombre}? Con esto la tarea prepara la Clase 1 y ${sel.selectedOptions[0].textContent} queda como su profe.`)) return;
      await mgRpc("adm_linea_base_aprobar", { p_estudiante: e.id, p_docente: sel.value });
      const avisado = await cpAvisarDrive(e.id);
      cpAviso(`✓ Plan de ${e.nombre} aprobado. La Clase 1 aparece en el panel de su profe después de la próxima revisión.${avisado ? "" : " El aviso al Drive se reintenta solo en unos minutos."}`, true);
      cargarCarpetas(true);
    }));
    caja.append(fila);
    return caja;
  }
  caja.append(mgCrear("p", "mg-suave", `Plan aprobado el ${cpFecha(l.aprobada_en)}. ${l.aviso_pendiente ? "⏳ El aviso al Drive se reintenta solo." : "Ya está en el ciclo de clases."}`));
  return caja;
}

// Con `recargar` no borra el mensaje de lo que se acaba de guardar.
async function cargarCarpetas(recargar = false) {
  if (!recargar) cpAviso("Cargando…");
  try {
    const [resumen, lineas] = await Promise.all([
      mgRpc("adm_pd_resumen"),
      mgRpc("adm_lineas_base").catch(() => []), // sin la migración 037: nadie en línea base
    ]);
    cpDatos = { ...resumen, lineas: Object.fromEntries(lineas.map((l) => [l.estudiante_id, l])) };
    if (!recargar) cpAviso(cpTrasCargar);
    cpTrasCargar = "";
  } catch (e) { cpAviso(e.message); return; }
  pintarCarpetas();
}

// Desde el rediseño del 22 dic 2026 no hay pestaña "Carpetas y profes": cada niño tiene su ficha en
// la pestaña Niños (ninos.js), que usa estas piezas. Las sugerencias de los profes van en Inicio.
function pintarCarpetas() {
  if (!cpDatos) return;
  cpCampos = [];
  if (typeof nnPintar === "function") nnPintar();
  cpPintarSugerencias();
}

// Las tres carpetas de un niño para pegar o cambiar los enlaces, con su botón Guardar.
function cpEditor(e) {
  const datos = cpDatos;
  const caja = mgCrear("div", "cp-editor");
  const [lb, ib] = cpCampo("Carpeta Buzón (donde llegan las fotos del registro)", e.carpeta_buzon);
  const [lc, ic] = cpCampo("Carpeta Clases (donde la tarea deja las clases y Para casa)", e.carpeta_clases);
  const [ll, il] = cpCampo("Carpeta Línea base (ahí llega directo lo que sube el profe durante la línea base)", e.carpeta_linea_base);
  // Niño sin clases ni línea base: al pegar su carpeta Línea base, ¿empieza la línea base o ya la hizo?
  let etapa = null;
  let campoEtapa = "";
  if (!datos.lineas?.[e.id] && !Number(e.clases)) {
    const le = mgCrear("label", "cp-campo");
    le.append(mgCrear("span", null, "Al guardar la carpeta Línea base"));
    etapa = mgCrear("select");
    etapa.append(new Option("Empieza su línea base (4 sesiones)", "si"), new Option("Ya hizo su línea base: va directo a clases", "no"));
    le.append(etapa);
    campoEtapa = le;
  }
  const guardar = mgCrear("button", "mg-boton mg-boton-chico", "Guardar carpetas");
  guardar.type = "button";
  guardar.addEventListener("click", async () => {
    const repetida = cpRepetida(e.id, { "Buzón": ib.value, "Clases": ic.value, "Línea base": il.value });
    if (repetida) return cpAviso(repetida);
    guardar.disabled = true;
    try {
      const quedaron = await cpGuardarCarpetas(e.id, ib.value, ic.value);
      // La tercera (migración 037) solo se guarda si cambió, así la página sirve aunque falte la 037.
      const lbNueva = cpIdDeCarpeta(il.value);
      let entro = false;
      if (quedaron && lbNueva !== (e.carpeta_linea_base ?? "")) {
        const args = { p_estudiante: e.id, p_carpeta: lbNueva };
        if (etapa?.value === "no") args.p_entrar = false;   // requiere la migración 041
        const r = await mgRpc("adm_pd_drive_linea_base", args);
        entro = Boolean(r?.entro_linea_base);
      }
      cpAviso(!quedaron ? `Se quitaron las carpetas de ${e.nombre}.`
        : entro ? `✓ Carpetas de ${e.nombre} guardadas. Como aún no tiene clases, quedó en línea base (4 sesiones). Su profe ya lo ve así.`
        : `✓ Carpetas de ${e.nombre} guardadas.`, true);
      cargarCarpetas(true);
    } catch (err) { cpAviso(err.message); }
    finally { guardar.disabled = false; }
  });
  caja.append(lb, lc, ll, campoEtapa, guardar);
  return caja;
}

// Los profes del niño: un botón por profe que se prende o se apaga (adm_pd_asignar).
function cpProfes(e) {
  const profes = mgCrear("div", "cp-profes");
  for (const d of cpDatos.docentes ?? []) {
    const l = mgCrear("label", "cp-profe");
    const c = mgCrear("input");
    c.type = "checkbox";
    c.checked = e.docentes.includes(d.user_id);
    l.classList.toggle("on", c.checked);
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
  if (!cpDatos.docentes?.length) profes.append(mgCrear("span", "mg-suave", "No hay profes activos. Crea su cuenta en Equipo."));
  return profes;
}

// Sugerencias que dejan los profes en /profe/ sobre las clases preparadas (se ven en Inicio).
function cpPintarSugerencias() {
  const datos = cpDatos;
  const ul = document.getElementById("lista-sugerencias");
  if (!ul || !datos) return;
  ul.replaceChildren();
  document.getElementById("n-sugerencias").textContent = String(datos.sugerencias_sin_leer ?? 0);
  if (!datos.sugerencias?.length) ul.append(mgCrear("li", "mg-suave", "Todavía no hay sugerencias de los profes."));
  for (const s of (datos.sugerencias ?? []).slice(0, 8)) {
    const li = mgCrear("li", s.leida ? "" : "nueva");
    const fecha = new Date(s.creado_en).toLocaleDateString("es-CO", { day: "numeric", month: "short", timeZone: MG_ZONA });
    li.append(mgCrear("small", "mg-meta", `${s.estudiante} · ${s.autor} · ${s.numero ? `clase ${s.numero} · ` : ""}${fecha}`),
      mgCrear("p", null, s.texto));
    if (!s.leida) {
      const b = mgCrear("button", "mg-link", "Marcar como leída");
      b.addEventListener("click", async () => {
        try {
          await mgRpc("adm_pd_sugerencia_leida", { p_id: s.id });
          s.leida = true;
          datos.sugerencias_sin_leer = Math.max(0, (datos.sugerencias_sin_leer ?? 1) - 1);
          cpPintarSugerencias();
        } catch (err) { cpAviso(err.message); }
      });
      li.append(b);
    }
    ul.append(li);
  }
}
