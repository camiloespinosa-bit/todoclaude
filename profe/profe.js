// Panel del docente: mis niños, la clase de hoy, la foto del registro y las sugerencias.
//
// Cómo funciona (ver profe/README.md):
// - La lista y los permisos salen de las funciones pd_* y adm_pd_* (supabase/migrations/027).
//   Esta página no decide permisos: solo muestra lo que la base le deja ver a cada cuenta.
// - La foto y los PDF de las clases pasan por la función del servidor "clases"
//   (supabase/functions/clases), que es la única que habla con Google Drive.
// - Todo se pinta como texto (textContent), nunca como HTML.

const PD_ERRORES = {
  SIN_CARPETAS: "Este niño todavía no tiene sus carpetas de Drive. Administración las pone en el panel administrativo.",
  NO_AUTORIZADO: "Tu cuenta no tiene acceso a este niño.",
  FOTO_INVALIDA: "Eso no parece una foto. Inténtalo de nuevo.",
  FOTO_GRANDE: "La foto pesa demasiado (más de 15 MB).",
  NOTA_INVALIDA: "La nota de voz no se pudo leer o pesa demasiado. Graba otra vez.",
  SIN_CARPETA_LINEA_BASE: "Falta unir la carpeta Línea base de este niño. Avísale a administración: no se envió nada.",
};
Object.assign(MG_ERRORES, {
  LINEA_BASE_NO_EN_CURSO: "Esta línea base ya estaba terminada.",
});

const $ = (id) => document.getElementById(id);
const vistas = ["v-entrar", "v-lista", "v-nino"];
let rol = null;
let ninos = [];
let actual = null; // datos del niño abierto
let verLineaBase = false;   // inicio: false = Mis clases, true = listado de Línea base
let lineas = {};   // línea base por niño (migración 037); sin entrada = ciclo de clases

// Sin la migración 037, nadie está en línea base.
async function cargarLineas() {
  try { lineas = Object.fromEntries((await mgRpc("pd_lineas_base")).map((l) => [l.estudiante_id, l])); }
  catch { lineas = {}; }
}

// La línea base manda mientras no haya clases: aprobada y sin clases = "la Clase 1 se está preparando".
function enLineaBase(lb, hayClases) {
  return Boolean(lb && (lb.estado !== "aprobada" || !hayClases));
}

function mostrar(id) {
  for (const v of vistas) $(v).hidden = v !== id;
  window.scrollTo(0, 0);
}

function aviso(id, texto, ok = false) {
  $(id).textContent = texto ?? "";
  $(id).classList.toggle("ok", ok);
}

function fechaCorta(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: MG_ZONA, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
  }).format(new Date(iso));
}

// Llama la función del servidor "clases". Lanza un Error con un mensaje en español.
async function clases(cuerpo, reintento = true) {
  const esForm = cuerpo instanceof FormData;
  const r = await fetch(`${MG_CONFIG.supabaseUrl}/functions/v1/clases`, {
    method: "POST",
    headers: {
      apikey: MG_CONFIG.supabaseAnonKey,
      Authorization: `Bearer ${mgSesion?.access_token}`,
      ...(esForm ? {} : { "Content-Type": "application/json" }),
    },
    body: esForm ? cuerpo : JSON.stringify(cuerpo),
  }).catch(() => null);
  if (r?.status === 401 && reintento && (await mgRenovar())) return clases(cuerpo, false);
  const datos = await r?.json().catch(() => null);
  if (!r?.ok) {
    const e = new Error(PD_ERRORES[datos?.error] ?? (r?.status === 404
      ? "Falta activar la función del servidor (ver profe/README.md)."
      : datos?.detalle ? `No se pudo: ${datos.detalle}`
      : r ? `No se pudo (error ${r.status}). Inténtalo otra vez.`
      : "No se pudo. Revisa la conexión e inténtalo otra vez."));
    e.codigo = datos?.error;
    throw e;
  }
  return datos;
}

// ---------- Entrar ----------

async function arrancar() {
  $("btn-google").onclick = mgEntrarConGoogle;
  $("btn-salir").onclick = mgSalir;
  $("btn-volver").onclick = () => { mostrar("v-lista"); cargarLista(); };
  $("in-foto").onchange = agregarFotos;
  $("in-galeria").onchange = agregarFotos;
  $("rep-enviar").onclick = enviarReporte;
  $("rep-vaciar").onclick = () => { if (confirmarVaciar()) vaciarReporte(); };
  window.addEventListener("beforeunload", (ev) => { if (hayReporte()) { ev.preventDefault(); ev.returnValue = ""; } });
  $("f-sugerencia").onsubmit = enviarSugerencia;
  $("btn-buscar").onclick = buscarEnDrive;
  $("btn-terminar").onclick = terminarLineaBase;
  $("btn-voz").onclick = empezarNota;
  $("voz-detener").onclick = detenerNota;
  $("voz-enviar").onclick = () => {
    if (!vozBlob) return;
    reporte.estudiante = actual.id;
    reporte.nota = { blob: vozBlob, duracion: vozDuracion };
    cerrarGrabadora();
    pintarReporte();
  };
  $("voz-borrar").onclick = borrarNota;
  $("in-voz").onchange = (ev) => {
    const archivo = ev.target.files?.[0];
    ev.target.value = "";
    if (archivo && actual) { reporte.estudiante = actual.id; reporte.nota = { blob: archivo, duracion: null, nombre: archivo.name }; pintarReporte(); }
  };

  if (!mgSesion?.access_token) return mostrar("v-entrar");
  try {
    rol = await mgRpc("cuenta_rol");
  } catch (e) {
    mostrar("v-entrar");
    return aviso("m-entrar", e.codigo === "SESION" ? "Tu sesión venció. Entra otra vez." : e.message);
  }
  if (rol !== "admin" && rol !== "docente") {
    mostrar("v-entrar");
    $("btn-salir").hidden = false;
    return aviso("m-entrar", "Esta página es para docentes. Si eres docente, pídele a administración que active tu cuenta.");
  }
  $("btn-salir").hidden = false;
  $("t-rol").hidden = false;
  $("t-rol").textContent = rol === "admin" ? "Administración" : "Docente";
  $("btn-admin").hidden = rol !== "admin";
  mostrar("v-lista");
  cargarLista();
}

// ---------- Mis estudiantes ----------

// Profe de reemplazo (migración 045): "Reemplazo · hoy 9 am" o "Reemplazo · mañana 3 pm".
function textoReemplazo(r) {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: MG_ZONA }).format(new Date());
  const h = Math.floor(r.inicio / 60), m = r.inicio % 60;
  const hora = `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "am" : "pm"}`;
  return `Reemplazo · ${r.fecha === hoy ? "hoy" : "mañana"} ${hora}`;
}

// "Ciclo 2 · clase 4" con el conteo real (migración 045); si aún no hay conteo, "clase 4".
function textoClase(n, clase) {
  const p = n.progreso;
  if (p && p.clase === clase) return `Ciclo ${p.ciclo} · clase ${clase}`;
  return `clase ${clase}`;
}

// ¿Ya se dio la clase actual? Con el conteo real se mira que el reporte sea de después de prepararla
// (así una foto de la clase 4 del ciclo 1 no cuenta para la clase 4 del ciclo 2).
function claseDada(n, clase, foto) {
  if (n.progreso && n.progreso.clase === clase) return Boolean(n.progreso.actual_dada);
  return Boolean(foto && foto.numero >= clase);
}

function estadoDe(n) {
  const clase = n.ultima_clase;
  const foto = n.ultima_foto;
  if (!n.con_drive) return ["gris", "Falta unir sus carpetas de Drive"];
  const lb = lineas[n.id];
  if (enLineaBase(lb, Boolean(clase))) {
    if (lb.estado === "en_curso") return ["lb", `Línea base · ${lb.sesiones} sesiones`];
    if (lb.estado === "terminada") return ["espera", "Línea base terminada · la revisa administración"];
    return ["espera", "⏳ Clase 1 se está preparando"];
  }
  if (!clase) return ["gris", "Aún no empieza · lo pone en marcha administración"];
  if (claseDada(n, clase, foto)) return ["espera", `⏳ Clase ${clase + 1} se está preparando`];
  return ["lista", `✓ Clase ${clase} lista`];
}

async function cargarLista() {
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: MG_ZONA, hour: "numeric", hour12: false }).format(new Date()));
  $("saludo").textContent = `${hora < 12 ? "Buenos días" : hora < 19 ? "Buenas tardes" : "Buenas noches"}, profe 👋`;
  $("hoy").textContent = new Intl.DateTimeFormat("es-CO", { timeZone: MG_ZONA, weekday: "long", day: "numeric", month: "long" }).format(new Date());
  aviso("m-lista", "Cargando…");
  try {
    [ninos] = await Promise.all([mgRpc("pd_mis_estudiantes"), cargarLineas()]);
    aviso("m-lista", "");
  } catch (e) {
    return aviso("m-lista", e.message);
  }
  const caja = $("tarjetas");
  caja.replaceChildren();
  if (ninos.length === 0) {
    const v = mgCrear("div", "pd-vacio");
    const img = mgCrear("img");
    img.src = "../assets/img/oki/oki-pensando.svg";
    img.alt = "";
    v.append(img, mgCrear("p", "", rol === "admin"
      ? "Todavía no hay niños con carpetas o docente. Únelos en el panel administrativo, pestaña Carpetas y profes."
      : "Todavía no tienes niños asignados. Administración te los asigna."));
    return caja.append(v);
  }
  const enLb = ninos.filter((n) => enLineaBase(lineas[n.id], Boolean(n.ultima_clase)));
  const enClases = ninos.filter((n) => !enLb.includes(n));

  if (verLineaBase) {
    const volver = mgCrear("button", "pd-boton-volver", "← Volver a mis clases");
    volver.onclick = () => { verLineaBase = false; cargarLista(); };
    caja.append(volver, mgCrear("h2", "pd-grupo-titulo pd-lb-titulo", "📋 Línea base"),
      mgCrear("p", "pd-suave", "Los niños a los que les estás haciendo la línea base. Lo que subas va directo a su carpeta Línea base."));
    const lista = mgCrear("div", "pd-tarjetas");
    for (const n of enLb) lista.append(tarjetaLineaBase(n, lineas[n.id]));
    if (!enLb.length) lista.append(mgCrear("p", "pd-suave", "No tienes niños en línea base ahora. Administración te los asigna."));
    return caja.append(lista);
  }

  const boton = mgCrear("button", "pd-boton-lb");
  boton.append(mgCrear("span", "pd-boton-lb-titulo", "📋 Línea base"),
    mgCrear("span", "pd-boton-lb-sub", enLb.length
      ? `${enLb.length} ${enLb.length === 1 ? "niño" : "niños"} por hacer →`
      : "Ninguno ahora"));
  boton.onclick = () => { verLineaBase = true; cargarLista(); window.scrollTo(0, 0); };
  caja.append(boton, mgCrear("h2", "pd-grupo-titulo pd-clases-titulo", "📚 Mis clases"));
  const lista = mgCrear("div", "pd-tarjetas");
  for (const n of enClases) {
    const t = mgCrear("button", "pd-tarjeta");
    const [clase, texto] = estadoDe(n);
    const sub = [MG_PROGRAMAS[n.programa] ?? "Programa", n.ultima_clase ? `va en ${textoClase(n, n.ultima_clase)}` : null].filter(Boolean).join(" · ");
    if (n.reemplazo) {
      t.classList.add("pd-tarjeta-reemplazo");
      t.append(mgCrear("span", "pd-chip-reemplazo", textoReemplazo(n.reemplazo)));
    }
    t.append(mgCrear("h2", "", n.nombre), mgCrear("p", "pd-suave", sub), mgCrear("span", `pd-estado ${clase}`, texto));
    t.onclick = () => abrirNino(n.id);
    lista.append(t);
  }
  if (!enClases.length) lista.append(mgCrear("p", "pd-suave", "Todavía no tienes niños en el ciclo de clases."));
  caja.append(lista);
}

// Tarjeta de un niño en línea base: botón directo al reporte de la sesión de hoy.
function tarjetaLineaBase(n, lb) {
  const t = mgCrear("button", "pd-tarjeta pd-tarjeta-lb");
  const hechas = (lb.con_reporte ?? []).filter((x) => x <= lb.sesiones);
  const hoy = Math.min(lb.sesiones, Math.max(0, ...hechas) + 1);
  const [clase, texto] = estadoDe(n);
  const sub = lb.estado === "en_curso" ? `Sesión ${hoy} de ${lb.sesiones}` : MG_PROGRAMAS[n.programa] ?? "Programa";
  t.append(mgCrear("h2", "", n.nombre), mgCrear("p", "pd-suave", sub));
  if (lb.estado === "en_curso") t.append(mgCrear("span", "pd-tarjeta-accion", "Subir reporte de línea base →"));
  else t.append(mgCrear("span", `pd-estado ${clase}`, texto));
  t.onclick = () => abrirNino(n.id);
  return t;
}

// ---------- Un estudiante ----------

function icono(titulo) {
  const t = titulo.toLowerCase();
  if (t.includes("material")) return "🧩";
  if (t.includes("gu")) return "📄";
  if (t.includes("retro")) return "📝";
  return "📘";
}

async function abrirNino(id) {
  if (reporte.estudiante && reporte.estudiante !== id) vaciarReporte();
  mostrar("v-nino");
  aviso("m-foto", "");
  aviso("m-sugerencia", "");
  $("h-titulo").textContent = "Cargando…";
  $("h-sub").textContent = "";
  $("h-archivos").replaceChildren();
  try {
    [actual] = await Promise.all([mgRpc("pd_estudiante", { p_estudiante: id }), cargarLineas()]);
  } catch (e) {
    $("h-titulo").textContent = "No se pudo abrir";
    return aviso("m-foto", e.message);
  }
  pintarNino();
  if (!actual.reemplazo) cargarObjetivos(id);
}

// ---------- Objetivos de cada clase (migración 036) ----------
// La tarea lee en la foto cómo quedó cada objetivo; aquí el profe lo corrige si leyó mal.

const PD_ESTADOS = [["logrado", "Lo logró"], ["proceso", "En proceso"], ["aun_no", "Aún no"]];

async function cargarObjetivos(id) {
  $("obj-card").hidden = true;
  aviso("m-obj", "");
  let lista;
  try {
    lista = await mgRpc("pd_casa_objetivos", { p_estudiante: id });
  } catch {
    return; // Sin la migración 036 o sin permiso: la tarjeta no aparece.
  }
  if (!lista.length || actual?.id !== id) return;
  // Las dos clases más recientes con objetivos.
  const numeros = [...new Set(lista.map((o) => o.numero))].sort((a, b) => b - a).slice(0, 2);
  $("obj-titulo").textContent = `Clase ${numeros[0]} · lo que leyó el agente`;
  const caja = $("obj-lista");
  caja.replaceChildren();
  numeros.forEach((n, i) => {
    if (i) caja.append(mgCrear("p", "pd-obj-clase", `Clase ${n}`));
    for (const o of lista.filter((x) => x.numero === n)) caja.append(filaObjetivo(o));
  });
  $("obj-card").hidden = false;
}

function filaObjetivo(o) {
  const f = mgCrear("div", "pd-obj");
  const texto = mgCrear("span", "pd-obj-texto", o.objetivo);
  if (o.fuente === "profe") texto.append(mgCrear("small", "", "Corregido por el profe"));
  const botones = mgCrear("div", "pd-obj-estados");
  botones.setAttribute("role", "group");
  for (const [valor, etiqueta] of PD_ESTADOS) {
    const b = mgCrear("button", `pd-obj-estado ${valor}`, etiqueta);
    b.type = "button";
    b.setAttribute("aria-pressed", o.estado === valor ? "true" : "false");
    b.onclick = async () => {
      if (o.estado === valor) return;
      for (const x of botones.children) x.disabled = true;
      try {
        await mgRpc("pd_casa_objetivo_estado", { p_objetivo: o.id, p_estado: valor });
        o.estado = valor;
        o.fuente = "profe";
        f.replaceWith(filaObjetivo(o));
        aviso("m-obj", "Listo. La familia ya lo ve así.", true);
      } catch (e) {
        for (const x of botones.children) x.disabled = false;
        aviso("m-obj", e.message);
      }
    };
    botones.append(b);
  }
  f.append(texto, botones);
  return f;
}

// "Ciclo2_Sesion2_Emilia_Materiales" → "Ciclo 2 · Sesión 2 · Emilia · Materiales", para que se lea
// y quepa en el celular. Solo cambia cómo se ve: el nombre en Drive sigue igual.
function tituloLegible(titulo) {
  return String(titulo ?? "")
    .replace(/_+/g, " · ")
    .replace(/\b(ciclo|sesi[oó]n|clase)(\d)/gi, (_, p, n) => `${p} ${n}`)
    .replace(/\bsesion\b/gi, (m) => (m[0] === "S" ? "Sesión" : "sesión"))
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Línea base (migración 037) ----------

// Sesiones con algo subido desde el panel (foto o nota de voz).
function sesionesConReporte(n) {
  return new Set([...n.fotos, ...(n.notas ?? [])].map((x) => x.numero).filter((x) => x));
}

function pintarLineaBase(n, lb) {
  const hechas = sesionesConReporte(n);
  const mayor = Math.max(0, ...[...hechas].filter((x) => x <= lb.sesiones));
  const hoy = Math.min(lb.sesiones, mayor + 1);
  $("pd-hero").classList.add("lb");
  $("h-chip").hidden = false;
  $("btn-buscar").hidden = true;
  if (lb.estado === "en_curso") {
    $("h-titulo").textContent = hechas.has(lb.sesiones) ? `Sesión ${lb.sesiones} de ${lb.sesiones} (ya la diste)` : `Sesión ${hoy} de ${lb.sesiones}`;
    $("h-sub").textContent = "Todavía no hay clases: se arman solas cuando administración cierre la línea base.";
  } else if (lb.estado === "terminada") {
    $("h-titulo").textContent = "Línea base terminada";
    $("h-sub").textContent = "Administración revisa el informe y el plan. Después aparece aquí la Clase 1.";
  } else {
    $("h-titulo").textContent = "La Clase 1 se está preparando";
    $("h-sub").textContent = "Administración ya aprobó el plan. La clase aparece aquí sola en la próxima revisión del día.";
  }
  const ol = $("h-sesiones");
  ol.hidden = false;
  ol.replaceChildren();
  for (let i = 1; i <= lb.sesiones; i++) {
    const hecha = hechas.has(i);
    const esHoy = lb.estado === "en_curso" && !hecha && i === hoy;
    const li = mgCrear("li", hecha ? "hecha" : esHoy ? "hoy" : "");
    const sinReporte = !hecha && i < mayor;
    li.append(mgCrear("b", "", hecha ? "✓" : sinReporte ? "–" : String(i)),
      document.createTextNode(esHoy ? "Hoy" : sinReporte ? `Sesión ${i} · sin reporte` : `Sesión ${i}`));
    ol.append(li);
  }
  $("rep-titulo").textContent = lb.estado === "en_curso" ? `Reporte de la sesión ${hoy}` : "Reporte de la línea base";
  $("t-numero").textContent = "Es el registro de la sesión";
  $("f-numero").value = hechas.has(hoy) && hoy === lb.sesiones ? lb.sesiones : hoy;
  $("f-nota").textContent = `Llega sola a la carpeta Línea base de ${n.nombre}. Sin entrar a Drive.`;
  $("lb-card").hidden = lb.estado !== "en_curso";
  $("btn-terminar").disabled = false;
  aviso("m-lb", "");

  $("c-titulo").textContent = `La línea base de ${n.nombre}`;
  const pasos = [
    [hechas.size ? "hecho" : "ahora", `Sesiones con reporte: ${hechas.size ? [...hechas].sort((a, b) => a - b).join(", ") : "ninguna todavía"} de ${lb.sesiones}`],
    [lb.estado === "en_curso" ? "ahora" : "hecho", "Tú tocas \"Terminé la línea base\" al acabar la última sesión"],
    [lb.estado === "terminada" ? "ahora" : lb.estado === "aprobada" ? "hecho" : "luego", "Se preparan el informe para la familia y el plan; administración los revisa"],
    [lb.estado === "aprobada" ? "ahora" : "luego", "Administración aprueba el plan y elige el profe de las clases"],
    ["luego", "La Clase 1 aparece aquí sola"],
  ];
  const lista = $("ciclo");
  lista.replaceChildren();
  pasos.forEach(([estado, texto], i) => {
    const li = mgCrear("li", estado === "hecho" ? "" : estado);
    li.append(mgCrear("b", "", String(i + 1)), mgCrear("span", "", texto));
    lista.append(li);
  });
}

async function terminarLineaBase() {
  if (!window.confirm(`¿Ya diste la última sesión de la línea base de ${actual.nombre}? Administración recibe el aviso.`)) return;
  const b = $("btn-terminar");
  b.disabled = true;
  aviso("m-lb", "Avisando…");
  try {
    await mgRpc("pd_linea_base_terminar", { p_estudiante: actual.id });
  } catch (e) {
    b.disabled = false;
    return aviso("m-lb", e.message);
  }
  // El aviso al Drive: si falla aquí, la función lo reintenta sola en la próxima sincronización.
  await clases({ accion: "linea_base", estudiante: actual.id }).catch(() => null);
  await abrirNino(actual.id);
  aviso("m-foto", "✓ Listo: administración ya sabe que terminaste la línea base.", true);
}

function pintarNino() {
  const n = actual;
  $("n-nombre").textContent = n.nombre;
  $("pd-hero").classList.remove("lb");
  $("h-chip").hidden = !n.reemplazo;
  $("h-chip").textContent = n.reemplazo ? textoReemplazo(n.reemplazo) : "Línea base";
  $("sug-card").hidden = Boolean(n.reemplazo);
  $("obj-card").hidden = true;
  $("h-sesiones").hidden = true;
  $("btn-buscar").hidden = false;
  $("lb-card").hidden = true;
  $("rep-titulo").textContent = "Reporte de la clase";
  $("t-numero").textContent = "Es el registro de la clase";
  const numeros = n.clases.map((c) => c.numero).filter((x) => x !== null);
  const ultima = numeros.length ? Math.max(...numeros) : null;
  const foto = n.fotos[0] ?? null;
  const yaFoto = Boolean(ultima) && claseDada(n, ultima, foto);
  const nombreClase = textoClase(n, ultima).replace(/^c/, "C");

  if (ultima) {
    $("h-titulo").textContent = yaFoto ? `${nombreClase} (ya se dio)` : `${nombreClase} de hoy`;
    $("h-sub").textContent = yaFoto
      ? `La clase ${ultima + 1} se prepara con tu foto en la próxima revisión del día.`
      : ultima > 1 ? `Preparada a partir de la foto de la clase ${ultima - 1}.` : "Lista para dar.";
  } else {
    $("h-titulo").textContent = "Aún no empieza";
    $("btn-buscar").hidden = true;
    $("h-sub").textContent = n.con_drive
      ? "Primero va la línea base: la activa administración al pegar su carpeta Línea base. Después llegan aquí las clases solas."
      : "Faltan las carpetas de Drive de este niño (las pone administración).";
  }

  const archivos = $("h-archivos");
  archivos.replaceChildren();
  for (const c of n.clases.filter((c) => c.numero === ultima)) {
    const b = mgCrear("button", "pd-archivo");
    const texto = mgCrear("span");
    texto.append(document.createTextNode(tituloLegible(c.titulo)), mgCrear("small", "", "Abrir PDF"));
    b.append(mgCrear("span", "", icono(c.titulo)), texto);
    b.onclick = () => abrirArchivo("clase", c.id);
    archivos.append(b);
  }
  // Clases anteriores, por si el profe quiere repasar.
  const anteriores = n.clases.filter((c) => c.numero !== ultima).slice(0, 4);
  for (const c of anteriores) {
    const b = mgCrear("button", "pd-archivo");
    const texto = mgCrear("span");
    texto.append(document.createTextNode(tituloLegible(c.titulo)), mgCrear("small", "", "Clase anterior"));
    b.append(mgCrear("span", "", "🗂️"), texto);
    b.onclick = () => abrirArchivo("clase", c.id);
    archivos.append(b);
  }

  $("f-numero").value = ultima ?? "";
  $("f-nota").textContent = `Llega sola a la carpeta de ${n.nombre} en el buzón. Sin entrar a Drive.`;
  $("c-titulo").textContent = `El ciclo de ${n.nombre}`;

  const pasos = [];
  if (foto) {
    pasos.push(["hecho", `Foto del registro${foto.numero ? ` de la clase ${foto.numero}` : ""} · recibida ${fechaCorta(foto.subida_en)}`]);
    pasos.push(foto.en_drive
      ? ["hecho", "Guardada en el Drive (buzón)"]
      : ["ahora", "Llegando al Drive: si falló, se reintenta sola en unos minutos"]);
  } else {
    pasos.push(["luego", "Aún no hay fotos del registro desde este panel"]);
  }
  if (ultima) {
    const c = n.clases.find((x) => x.numero === ultima);
    pasos.push(["hecho", `Clase ${ultima} preparada · ${fechaCorta(c.drive_modificado)}`]);
    pasos.push(yaFoto ? ["hecho", `Clase ${ultima} dada · foto recibida`] : ["ahora", `Clase ${ultima}: falta la foto del registro`]);
    pasos.push(["luego", `Clase ${ultima + 1} se prepara en la próxima revisión del día`]);
  }
  const ol = $("ciclo");
  ol.replaceChildren();
  pasos.forEach(([estado, texto], i) => {
    const li = mgCrear("li", estado === "hecho" ? "" : estado);
    li.append(mgCrear("b", "", String(i + 1)), mgCrear("span", "", texto));
    ol.append(li);
  });

  const lb = lineas[n.id];
  if (enLineaBase(lb, n.clases.length > 0)) pintarLineaBase(n, lb);

  pintarNotas(n.notas ?? []);

  const ul = $("sugerencias");
  ul.replaceChildren();
  for (const s of n.sugerencias.slice(0, 5)) {
    const li = mgCrear("li");
    li.append(mgCrear("small", "", `${s.autor} · ${s.numero ? `clase ${s.numero} · ` : ""}${fechaCorta(s.creado_en)}`), mgCrear("span", "", s.texto));
    ul.append(li);
  }
}

async function abrirArchivo(tipo, id) {
  // Se abre la pestaña antes de esperar, para que el navegador no la bloquee.
  const ventana = window.open("", "_blank");
  try {
    const { url } = await clases({ accion: "abrir", tipo, id });
    if (ventana) ventana.location = url; else location.href = url;
  } catch (e) {
    ventana?.close();
    aviso("m-foto", e.message);
  }
}

async function buscarEnDrive() {
  const b = $("btn-buscar");
  b.disabled = true;
  b.textContent = "Buscando en el Drive…";
  try {
    const r = await clases({ accion: "sincronizar", estudiante: actual.id });
    b.textContent = r.copiados ? `Listo: ${r.copiados} archivo(s) nuevo(s)` : "No hay clases nuevas todavía";
    if (r.copiados) await abrirNino(actual.id);
  } catch (e) {
    b.textContent = e.message;
  }
  setTimeout(() => { b.disabled = false; b.textContent = "Buscar clases nuevas en el Drive"; }, 4000);
}

// Achica la foto (lado mayor 2400 px, JPEG) para que suba rápido. Si el navegador no la puede leer, va tal cual.
async function achicar(archivo) {
  try {
    const img = await createImageBitmap(archivo);
    const escala = Math.min(1, 2400 / Math.max(img.width, img.height));
    if (escala === 1 && archivo.size < 3e6) return archivo;
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(img.width * escala);
    lienzo.height = Math.round(img.height * escala);
    lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
    const blob = await new Promise((ok) => lienzo.toBlob(ok, "image/jpeg", 0.85));
    return blob ? new File([blob], "registro.jpg", { type: "image/jpeg" }) : archivo;
  } catch {
    return archivo;
  }
}

// ---------- Reporte de la clase: varias fotos y la nota de voz, enviados juntos ----------
// Pedido de Camilo (21 dic 2026): el registro tiene varias hojas. Las fotos se juntan aquí y se envían
// todas seguidas al tocar "Enviar reporte", con "hoja 1 de 3" en el nombre, para que la tarea las lea
// como un solo registro. Si una falla, las que faltan se quedan aquí para reintentar.

const reporte = { estudiante: null, fotos: [], nota: null, enviadas: 0 }; // enviadas: fotos que ya llegaron (si hubo un fallo a mitad)

function hayReporte() {
  return reporte.fotos.length > 0 || reporte.nota !== null;
}

function confirmarVaciar() {
  return !hayReporte() || window.confirm("¿Quitar las fotos y la nota que no has enviado?");
}

function vaciarReporte() {
  for (const f of reporte.fotos) URL.revokeObjectURL(f.url);
  reporte.fotos = [];
  reporte.nota = null;
  reporte.estudiante = null;
  reporte.enviadas = 0;
  pintarReporte();
}

function agregarFotos(ev) {
  const archivos = [...(ev.target.files ?? [])].filter((a) => a.type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp)$/i.test(a.name));
  ev.target.value = "";
  if (!actual || !archivos.length) return;
  reporte.estudiante = actual.id;
  for (const a of archivos) reporte.fotos.push({ archivo: a, url: URL.createObjectURL(a) });
  const n = reporte.enviadas + reporte.fotos.length;
  aviso("m-foto", archivos.length > 1
    ? `✓ ${archivos.length} fotos agregadas. Si falta alguna hoja, toca "+ Otra hoja". Cuando estén todas, toca Enviar reporte.`
    : `✓ Hoja ${n} agregada. Si hay más hojas, toca "+ Otra hoja". Cuando estén todas, toca Enviar reporte.`, true);
  pintarReporte();
  $("reporte").scrollIntoView({ behavior: "smooth", block: "center" });
}

function pintarReporte() {
  const n = reporte.fotos.length;
  $("reporte").hidden = !hayReporte();
  $("t-foto").textContent = n ? "Tomar foto de otra hoja" : "Tomar foto de una hoja";
  const partes = [];
  if (n) partes.push(n === 1 ? "1 foto" : `${n} fotos`);
  if (reporte.nota) partes.push("1 nota de voz");
  $("rep-cuenta").textContent = partes.length ? `En el reporte: ${partes.join(" y ")}` : "";
  const caja = $("rep-fotos");
  caja.replaceChildren();
  reporte.fotos.forEach((f, j) => {
    const i = reporte.enviadas + j;
    const fig = mgCrear("figure", "pd-rep-foto");
    const img = mgCrear("img");
    img.src = f.url;
    img.alt = `Hoja ${i + 1}`;
    const quitar = mgCrear("button", "pd-rep-quitar", "×");
    quitar.type = "button";
    quitar.setAttribute("aria-label", `Quitar la hoja ${i + 1}`);
    quitar.onclick = () => { URL.revokeObjectURL(f.url); reporte.fotos.splice(j, 1); pintarReporte(); };
    fig.append(img, mgCrear("figcaption", "", `Hoja ${i + 1}`), quitar);
    caja.append(fig);
  });
  // Casilla grande para la siguiente hoja: abre la cámara otra vez.
  if (reporte.fotos.length) {
    const otra = mgCrear("button", "pd-rep-otra");
    otra.type = "button";
    otra.append(mgCrear("b", "", "+"), mgCrear("span", "", "Otra hoja"));
    otra.onclick = () => $("in-foto").click();
    caja.append(otra);
  }
  const nota = $("rep-nota");
  nota.hidden = !reporte.nota;
  nota.replaceChildren();
  if (reporte.nota) {
    nota.append(document.createTextNode(`🎙️ Nota de voz${reporte.nota.duracion ? ` de ${minutos(reporte.nota.duracion)}` : ""} `));
    const quitar = mgCrear("button", "pd-link", "Quitar");
    quitar.type = "button";
    quitar.onclick = () => { reporte.nota = null; pintarReporte(); };
    nota.append(quitar);
  }
  $("rep-enviar").textContent = n || reporte.nota ? "Enviar reporte" : "Enviar";
}

async function enviarReporte() {
  if (!actual || !hayReporte()) return;
  const numero = Number($("f-numero").value) || null;
  const boton = $("rep-enviar");
  boton.disabled = true;
  document.querySelectorAll(".pd-boton-foto, .pd-boton-galeria").forEach(b => b.classList.add("ocupado"));
  const total = reporte.enviadas + reporte.fotos.length;
  let enDrive = true;
  let transcrita = null;
  try {
    while (reporte.fotos.length) {
      const hoja = reporte.enviadas + 1;
      aviso("m-foto", `Subiendo la foto ${hoja} de ${total}…`, true);
      const datos = new FormData();
      datos.append("estudiante", actual.id);
      if (numero) datos.append("numero", String(numero));
      if (total > 1) { datos.append("hoja", String(hoja)); datos.append("total", String(total)); }
      datos.append("foto", await achicar(reporte.fotos[0].archivo));
      const r = await clases(datos);
      enDrive = enDrive && r.en_drive;
      URL.revokeObjectURL(reporte.fotos[0].url);
      reporte.fotos.shift();
      reporte.enviadas++;
      pintarReporte();
    }
    if (reporte.nota) {
      aviso("m-foto", "Enviando la nota de voz y transcribiéndola…", true);
      const { blob, duracion, nombre } = reporte.nota;
      const datos = new FormData();
      datos.append("estudiante", actual.id);
      if (numero) datos.append("numero", String(numero));
      if (duracion) datos.append("duracion", String(duracion));
      const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
      datos.append("nota", blob, nombre || `nota.${ext}`);
      const r = await clases(datos);
      enDrive = enDrive && r.en_drive;
      transcrita = r.transcrita;
      reporte.nota = null;
      pintarReporte();
    }
    vaciarReporte();
    await abrirNino(actual.id);
    const que = [total ? (total === 1 ? "la foto" : `las ${total} fotos`) : null, transcrita !== null ? "la nota de voz" : null]
      .filter(Boolean).join(" y ");
    aviso("m-foto", enDrive
      ? `✓ Reporte enviado: ${que} ya están en ${enLineaBase(lineas[actual.id], actual.clases.length > 0) ? "la carpeta Línea base" : "el buzón"} de ${actual.nombre}.` +
        (transcrita === false ? " La transcripción se reintenta sola en unos minutos." : "")
      : `✓ Reporte guardado. Algo no llegó todavía al Drive; se reintenta solo en unos minutos.`, true);
  } catch (e) {
    aviso("m-foto", `${e.message} Lo que falta sigue aquí: toca Enviar reporte otra vez.`);
  } finally {
    boton.disabled = false;
    document.querySelectorAll(".pd-boton-foto, .pd-boton-galeria").forEach(b => b.classList.remove("ocupado"));
  }
}

async function enviarSugerencia(ev) {
  ev.preventDefault();
  const texto = $("s-texto").value.trim();
  if (texto.length < 3) return;
  const numero = Number($("f-numero").value) || null;
  try {
    await mgRpc("pd_sugerir", { p_estudiante: actual.id, p_numero: numero, p_texto: texto });
    $("s-texto").value = "";
    actual = await mgRpc("pd_estudiante", { p_estudiante: actual.id });
    pintarNino();
    aviso("m-sugerencia", "✓ Gracias. Quedó guardada.", true);
  } catch (e) {
    aviso("m-sugerencia", e.message);
  }
}

// ---------- Notas de voz (migración 035) ----------
// Se graba en el navegador (MediaRecorder): webm en Android y computador, mp4 en iPhone. Máximo
// 5 minutos. Si el navegador no sabe grabar, se abre la grabadora del teléfono (in-voz).

const VOZ_MAX_SEG = 300;
let grabadora = null;
let trozos = [];
let vozBlob = null;
let vozInicio = 0;
let vozDuracion = 0;
let vozReloj = null;

function tipoDeGrabacion() {
  if (typeof MediaRecorder === "undefined") return null;
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return "";
}

function minutos(seg) {
  return `${Math.floor(seg / 60)}:${String(Math.floor(seg % 60)).padStart(2, "0")}`;
}

async function empezarNota() {
  if (!actual) return;
  const tipo = tipoDeGrabacion();
  if (tipo === null || !navigator.mediaDevices?.getUserMedia) return $("in-voz").click();
  let micro;
  try {
    micro = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return aviso("m-foto", "No se pudo usar el micrófono. Dale permiso al navegador para usarlo e inténtalo otra vez.");
  }
  trozos = [];
  vozBlob = null;
  grabadora = new MediaRecorder(micro, tipo ? { mimeType: tipo } : undefined);
  grabadora.ondataavailable = (e) => { if (e.data.size) trozos.push(e.data); };
  grabadora.onstop = () => {
    micro.getTracks().forEach((t) => t.stop());
    clearInterval(vozReloj);
    vozDuracion = Math.round((Date.now() - vozInicio) / 1000);
    vozBlob = new Blob(trozos, { type: (grabadora.mimeType || tipo || "audio/webm").split(";")[0] });
    const audio = $("voz-audio");
    audio.src = URL.createObjectURL(vozBlob);
    audio.hidden = false;
    $("voz-estado").textContent = `Nota de ${minutos(vozDuracion)} lista. Escúchala si quieres y agrégala al reporte.`;
    $("voz-detener").hidden = true;
    $("voz-enviar").hidden = false;
  };
  grabadora.start(1000);
  vozInicio = Date.now();
  $("btn-voz").hidden = true;
  $("voz-panel").hidden = false;
  $("voz-audio").hidden = true;
  $("voz-detener").hidden = false;
  $("voz-enviar").hidden = true;
  $("voz-estado").replaceChildren(mgCrear("span", "pd-punto"), " Grabando ", mgCrear("b", "", "0:00"), " ", mgCrear("span", "pd-suave", "de 5:00"));
  const reloj = $("voz-estado").querySelector("b");
  vozReloj = setInterval(() => {
    const seg = (Date.now() - vozInicio) / 1000;
    reloj.textContent = minutos(seg);
    if (seg >= VOZ_MAX_SEG) detenerNota();
  }, 500);
  aviso("m-foto", "");
}

function detenerNota() {
  if (grabadora?.state === "recording") grabadora.stop();
}

function borrarNota() {
  if (grabadora?.state === "recording") { grabadora.onstop = null; grabadora.stop(); grabadora.stream.getTracks().forEach((t) => t.stop()); }
  clearInterval(vozReloj);
  grabadora = null;
  vozBlob = null;
  $("voz-panel").hidden = true;
  $("btn-voz").hidden = false;
}

// Cierra el panel de grabación sin borrar la nota (ya pasó al reporte).
function cerrarGrabadora() {
  clearInterval(vozReloj);
  grabadora = null;
  vozBlob = null;
  $("voz-panel").hidden = true;
  $("btn-voz").hidden = false;
}

function pintarNotas(notas) {
  $("c-notas").hidden = notas.length === 0;
  const ul = $("notas");
  ul.replaceChildren();
  for (const nt of notas.slice(0, 5)) {
    const li = mgCrear("li");
    const estado = nt.texto_en_drive ? "Transcrita y en el buzón" : nt.en_drive ? "En el buzón · transcribiendo" : "Llegando al Drive";
    li.append(mgCrear("small", "", `${nt.numero ? `Clase ${nt.numero} · ` : ""}${fechaCorta(nt.subida_en)}` +
      `${nt.duracion_seg ? ` · ${minutos(nt.duracion_seg)}` : ""} · ${estado}`));
    if (nt.transcripcion) {
      const d = mgCrear("details");
      d.append(mgCrear("summary", "", "Ver lo que quedó escrito"), mgCrear("p", "", nt.transcripcion));
      li.append(d);
    }
    ul.append(li);
  }
}

arrancar();
