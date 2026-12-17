// Panel del docente: mis niños, la clase de hoy, la foto del registro y las sugerencias.
//
// Cómo funciona (ver profe/README.md):
// - La lista y los permisos salen de las funciones pd_* y adm_pd_* (supabase/migrations/027).
//   Esta página no decide permisos: solo muestra lo que la base le deja ver a cada cuenta.
// - La foto y los PDF de las clases pasan por la función del servidor "clases"
//   (supabase/functions/clases), que es la única que habla con Google Drive.
// - Todo se pinta como texto (textContent), nunca como HTML.

const PD_ERRORES = {
  SIN_CARPETAS: "Este niño todavía no tiene sus carpetas de Drive. Administración las pone en Organizar.",
  NO_AUTORIZADO: "Tu cuenta no tiene acceso a este niño.",
  FOTO_INVALIDA: "Eso no parece una foto. Inténtalo de nuevo.",
  FOTO_GRANDE: "La foto pesa demasiado (más de 15 MB).",
  CARPETA_INVALIDA: "Ese enlace no parece de una carpeta de Drive. Cópialo otra vez desde el navegador.",
};

// Mensajes de las funciones de la base que solo usa esta página.
Object.assign(MG_ERRORES, { CARPETA_INVALIDA: PD_ERRORES.CARPETA_INVALIDA });

const $ = (id) => document.getElementById(id);
const vistas = ["v-entrar", "v-lista", "v-nino", "v-admin"];
let rol = null;
let ninos = [];
let actual = null; // datos del niño abierto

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
  $("btn-volver-admin").onclick = () => { mostrar("v-lista"); cargarLista(); };
  $("btn-admin").onclick = abrirAdmin;
  $("in-foto").onchange = subirFoto;
  $("f-sugerencia").onsubmit = enviarSugerencia;
  $("btn-buscar").onclick = buscarEnDrive;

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

function estadoDe(n) {
  const clase = n.ultima_clase;
  const foto = n.ultima_foto;
  if (!n.con_drive) return ["gris", "Falta unir sus carpetas de Drive"];
  if (!clase) return ["gris", "Aún no hay clases en el panel"];
  if (foto && foto.numero >= clase) return ["espera", `⏳ Clase ${clase + 1} se está preparando`];
  return ["lista", `✓ Clase ${clase} lista`];
}

async function cargarLista() {
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: MG_ZONA, hour: "numeric", hour12: false }).format(new Date()));
  $("saludo").textContent = `${hora < 12 ? "Buenos días" : hora < 19 ? "Buenas tardes" : "Buenas noches"}, profe 👋`;
  $("hoy").textContent = new Intl.DateTimeFormat("es-CO", { timeZone: MG_ZONA, weekday: "long", day: "numeric", month: "long" }).format(new Date());
  aviso("m-lista", "Cargando…");
  try {
    ninos = await mgRpc("pd_mis_estudiantes");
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
      ? "Todavía no hay niños con carpetas o docente. Empieza en Organizar."
      : "Todavía no tienes niños asignados. Administración te los asigna."));
    return caja.append(v);
  }
  for (const n of ninos) {
    const t = mgCrear("button", "pd-tarjeta");
    const [clase, texto] = estadoDe(n);
    const sub = [MG_PROGRAMAS[n.programa] ?? "Programa", n.ultima_clase ? `va en la clase ${n.ultima_clase}` : null].filter(Boolean).join(" · ");
    t.append(mgCrear("h2", "", n.nombre), mgCrear("p", "pd-suave", sub), mgCrear("span", `pd-estado ${clase}`, texto));
    t.onclick = () => abrirNino(n.id);
    caja.append(t);
  }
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
  mostrar("v-nino");
  aviso("m-foto", "");
  aviso("m-sugerencia", "");
  $("h-titulo").textContent = "Cargando…";
  $("h-sub").textContent = "";
  $("h-archivos").replaceChildren();
  try {
    actual = await mgRpc("pd_estudiante", { p_estudiante: id });
  } catch (e) {
    $("h-titulo").textContent = "No se pudo abrir";
    return aviso("m-foto", e.message);
  }
  pintarNino();
}

function pintarNino() {
  const n = actual;
  $("n-nombre").textContent = n.nombre;
  const numeros = n.clases.map((c) => c.numero).filter((x) => x !== null);
  const ultima = numeros.length ? Math.max(...numeros) : null;
  const foto = n.fotos[0] ?? null;
  const yaFoto = foto && ultima && foto.numero >= ultima;

  if (ultima) {
    $("h-titulo").textContent = yaFoto ? `Clase ${ultima} (ya diste esta)` : `Clase ${ultima} de hoy`;
    $("h-sub").textContent = yaFoto
      ? `La clase ${ultima + 1} se prepara con tu foto en la próxima revisión del día.`
      : ultima > 1 ? `Preparada a partir de la foto de la clase ${ultima - 1}.` : "Lista para dar.";
  } else {
    $("h-titulo").textContent = "Todavía no hay clases aquí";
    $("h-sub").textContent = n.con_drive
      ? "Cuando se prepare la próxima clase aparecerá aquí sola."
      : "Faltan las carpetas de Drive de este niño (las pone administración).";
  }

  const archivos = $("h-archivos");
  archivos.replaceChildren();
  for (const c of n.clases.filter((c) => c.numero === ultima)) {
    const b = mgCrear("button", "pd-archivo");
    const texto = mgCrear("span");
    texto.append(document.createTextNode(c.titulo), mgCrear("small", "", "Abrir PDF"));
    b.append(mgCrear("span", "", icono(c.titulo)), texto);
    b.onclick = () => abrirArchivo("clase", c.id);
    archivos.append(b);
  }
  // Clases anteriores, por si el profe quiere repasar.
  const anteriores = n.clases.filter((c) => c.numero !== ultima).slice(0, 4);
  for (const c of anteriores) {
    const b = mgCrear("button", "pd-archivo");
    const texto = mgCrear("span");
    texto.append(document.createTextNode(c.titulo), mgCrear("small", "", "Clase anterior"));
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

async function subirFoto(ev) {
  const archivo = ev.target.files?.[0];
  ev.target.value = "";
  if (!archivo || !actual) return;
  const numero = Number($("f-numero").value) || null;
  const boton = document.querySelector(".pd-boton-foto");
  boton.classList.add("ocupado");
  aviso("m-foto", "Subiendo la foto…", true);
  try {
    const datos = new FormData();
    datos.append("estudiante", actual.id);
    if (numero) datos.append("numero", String(numero));
    datos.append("foto", await achicar(archivo));
    const r = await clases(datos);
    aviso("m-foto", r.en_drive
      ? `✓ Foto guardada en el buzón de ${actual.nombre}.`
      : "✓ Foto guardada. El Drive no respondió ahora; se reintenta sola en unos minutos.", true);
    await abrirNino(actual.id);
    aviso("m-foto", r.en_drive ? `✓ Foto guardada en el buzón de ${actual.nombre}.` : "✓ Foto guardada. Llegará al Drive en unos minutos.", true);
  } catch (e) {
    aviso("m-foto", e.message);
  } finally {
    boton.classList.remove("ocupado");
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

// ---------- Organizar (solo administración) ----------

function idDeCarpeta(texto) {
  const t = (texto ?? "").trim();
  const m = t.match(/\/folders\/([A-Za-z0-9_-]{10,80})/) ?? t.match(/[?&]id=([A-Za-z0-9_-]{10,80})/);
  return m ? m[1] : t;
}

async function abrirAdmin() {
  mostrar("v-admin");
  aviso("m-admin", "Cargando…");
  let datos;
  try {
    datos = await mgRpc("adm_pd_resumen");
    aviso("m-admin", "");
  } catch (e) {
    return aviso("m-admin", e.message);
  }
  const caja = $("admin-lista");
  caja.replaceChildren();
  if (datos.estudiantes.length === 0) {
    caja.append(mgCrear("p", "pd-suave", "No hay fichas activas. Créalas en el panel administrativo, pestaña Fichas y cuentas."));
  }
  for (const e of datos.estudiantes) {
    const card = mgCrear("article", "pd-card");
    card.append(mgCrear("h3", "", `${e.nombre} · ${e.codigo}`));
    const campos = mgCrear("div", "pd-campos");
    const lb = mgCrear("label", "", "Carpeta del buzón (donde llegan las fotos)");
    const ib = mgCrear("input");
    ib.placeholder = "https://drive.google.com/drive/folders/…";
    ib.value = e.carpeta_buzon ?? "";
    lb.append(ib);
    const lc = mgCrear("label", "", "Carpeta de Clases (donde quedan los PDF)");
    const ic = mgCrear("input");
    ic.placeholder = "https://drive.google.com/drive/folders/…";
    ic.value = e.carpeta_clases ?? "";
    lc.append(ic);
    campos.append(lb, lc);

    const docentes = mgCrear("div", "pd-docentes");
    for (const d of datos.docentes) {
      const l = mgCrear("label");
      const c = mgCrear("input");
      c.type = "checkbox";
      c.checked = e.docentes.includes(d.user_id);
      c.onchange = async () => {
        try {
          await mgRpc("adm_pd_asignar", { p_docente: d.user_id, p_estudiante: e.id, p_asignar: c.checked });
          aviso("m-admin", `✓ ${c.checked ? "Asignado a" : "Quitado de"} ${d.nombre}.`, true);
        } catch (err) {
          c.checked = !c.checked;
          aviso("m-admin", err.message);
        }
      };
      l.append(c, document.createTextNode(d.nombre));
      docentes.append(l);
    }

    const guardar = mgCrear("button", "pd-boton pd-boton-chico", "Guardar carpetas");
    guardar.onclick = async () => {
      try {
        await mgRpc("adm_pd_drive", { p_estudiante: e.id, p_buzon: idDeCarpeta(ib.value), p_clases: idDeCarpeta(ic.value) });
        aviso("m-admin", `✓ Carpetas de ${e.nombre} guardadas.`, true);
      } catch (err) {
        aviso("m-admin", err.message);
      }
    };
    card.append(campos, mgCrear("p", "pd-suave", "Docentes:"), docentes, guardar);
    caja.append(card);
  }

  const ul = $("admin-sugerencias");
  ul.replaceChildren();
  if (datos.sugerencias.length === 0) ul.append(mgCrear("li", "", "Todavía no hay sugerencias."));
  for (const s of datos.sugerencias) {
    const li = mgCrear("li", s.leida ? "" : "nueva");
    li.append(mgCrear("small", "", `${s.estudiante} · ${s.autor} · ${s.numero ? `clase ${s.numero} · ` : ""}${fechaCorta(s.creado_en)}`),
      mgCrear("span", "", s.texto));
    if (!s.leida) {
      const b = mgCrear("button", "pd-link", "Marcar como leída");
      b.onclick = async () => {
        try { await mgRpc("adm_pd_sugerencia_leida", { p_id: s.id }); li.classList.remove("nueva"); b.remove(); }
        catch (err) { aviso("m-admin", err.message); }
      };
      li.append(b);
    }
    ul.append(li);
  }
}

arrancar();
