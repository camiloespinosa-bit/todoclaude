// Panel administrativo, pestaña "Niños" (rediseño aprobado por Cami el 22 dic 2026,
// /mnt/project-files/disenos/panel-admin-propuesta.png en el proyecto).
//
// - Cada niño es una tarjeta con su estado a la vista: carpetas de Drive, si su familia puede ver la
//   app, su etapa (línea base o clases) y cuántas clases lleva de verdad (pd_progreso, migración 045).
// - Al tocarla se abre su ficha con todo junto: carpetas (antes "Carpetas y profes"), familia y app,
//   profe y línea base, y desactivar (antes al final de "Fichas y cuentas").
// - No hay funciones nuevas en la base: usa adm_pd_resumen y adm_lineas_base (carpetas.js),
//   adm_personas (personas.js) y adm_cuentas. Todo se pinta como texto, nunca como HTML.

// Idea "La familia puede ver la app" (22 dic). Para quitarla de las tarjetas, la ficha y el filtro
// "Les falta algo", pon false.
const NN_APP_VISIBLE = true;

const NN_COLORES = ["verde", "naranja", "azul", "azul-oscuro"];
let nnCuentas = [];        // adm_cuentas: de aquí sale si la ficha tiene la autorización para la app
let nnFiltro = "todos";
let nnAbierto = null;      // id del niño cuya ficha está abierta
let nnCargando = null;

function nnEl(id) { return document.getElementById(id); }

function nnAviso(texto, ok = true) {
  const enFicha = !nnEl("nn-ficha-vista").hidden;
  const m = nnEl(enFicha ? "m-carpetas" : "m-ninos");
  m.textContent = texto;
  m.classList.toggle("ok", ok);
}

// Carga todo lo que pinta la pestaña. Varias llamadas a la vez comparten la misma carga.
function nnRecargar() {
  if (nnCargando) return nnCargando;
  nnCargando = (async () => {
    const [, , cuentas] = await Promise.all([
      cargarCarpetas(true),
      cargarPersonas(),
      mgRpc("adm_cuentas").catch(() => []),
    ]);
    nnCuentas = cuentas ?? [];
    nnPintar();
  })().finally(() => { nnCargando = null; });
  return nnCargando;
}

// Estado de un niño, calculado con lo que ya devuelve la base.
function nnEstado(e) {
  const pers = (psDatos?.estudiantes ?? []).find((p) => p.id === e.id) ?? null;
  const familias = (pers?.familias ?? []).filter((f) => f.activa);
  const autorizado = nnCuentas.some((c) => (c.estudiantes ?? []).some((x) => x.id === e.id && x.autorizado));
  const app = !familias.length ? "sin" : autorizado ? "ok" : "falta";
  const linea = cpDatos?.lineas?.[e.id] ?? null;
  const clases = Number(e.clases) || 0;
  const etapa = linea && linea.estado !== "aprobada" ? (linea.estado === "terminada" ? "plan" : "linea") : clases ? "clases" : "sin";
  const conCarpetas = Boolean(e.carpeta_buzon && e.carpeta_clases);
  const conProfe = e.docentes.length > 0;
  const falta = !conCarpetas || !conProfe || (NN_APP_VISIBLE && app !== "ok");
  const profes = (cpDatos?.docentes ?? []).filter((d) => e.docentes.includes(d.user_id)).map((d) => d.nombre);
  return { pers, familias, app, linea, clases, etapa, conCarpetas, conProfe, falta, profes };
}

// Lista de niños activos con su estado (también la usa Inicio).
function nnNinos() {
  return (cpDatos?.estudiantes ?? []).map((e) => ({ e, s: nnEstado(e) }));
}

const NN_ETAPA = {
  linea: ["linea", "Línea base en curso"],
  plan: ["linea", "Plan por aprobar"],
  clases: ["ok", "Línea base hecha"],
  sin: ["gris", "Sin etapa todavía"],
};
const NN_APP = {
  ok: ["ok", "Familia ve la app"],
  falta: ["no", "Falta autorización"],
  sin: ["no", "Sin cuenta de familia"],
};

function nnPunto(tipo, texto) {
  const s = mgCrear("span", `ad-est ${tipo}`);
  s.append(mgCrear("i", "ad-punto", tipo === "ok" ? "✓" : tipo === "no" ? "!" : "•"), document.createTextNode(texto));
  return s;
}

function nnAvatar(nombre, i, clase = "") {
  return mgCrear("span", `ad-av ${NN_COLORES[i % NN_COLORES.length]} ${clase}`, (nombre || "?").slice(0, 1).toUpperCase());
}

function nnSub(e, s) {
  const p = s.pers;
  return [PS_FASE[p?.fase], s.profes.length ? s.profes.join(", ") : null].filter(Boolean).join(" · ");
}

function nnTarjeta(e, s, i) {
  const b = mgCrear("button", `ad-nino${s.falta ? " falta" : ""}`);
  b.type = "button";
  const cab = mgCrear("div", "ad-nino-cab");
  const t = mgCrear("div");
  const nom = mgCrear("strong", null, `${e.nombre} · ${e.codigo}`);
  if (s.pers?.es_prueba) nom.append(" ", mgCrear("span", "mg-etiqueta", "de prueba"));
  t.append(nom, mgCrear("small", s.conProfe ? null : "ad-no", s.conProfe ? nnSub(e, s) : `${PS_FASE[s.pers?.fase] ?? ""} · Sin profe`.replace(/^ · /, "")));
  cab.append(nnAvatar(e.nombre, i), t);
  const est = mgCrear("div", "ad-ests");
  est.append(nnPunto(s.conCarpetas ? "ok" : "no", s.conCarpetas ? "Carpetas unidas" : "Faltan carpetas"));
  if (NN_APP_VISIBLE) est.append(nnPunto(...NN_APP[s.app]));
  est.append(nnPunto(...NN_ETAPA[s.etapa]));
  const n = mgCrear("span", "ad-est");
  if (e.progreso) n.append(mgCrear("i", "ad-punto azul", String(e.progreso.total)), document.createTextNode(`${e.progreso.total === 1 ? "clase" : "clases"} · va en ciclo ${e.progreso.ciclo}, clase ${e.progreso.clase}`));
  else n.append(mgCrear("i", "ad-punto azul", String(s.clases ? "…" : 0)), document.createTextNode(s.clases ? "En clases" : "Sin clases"));
  est.append(n);
  b.append(cab, est);
  b.addEventListener("click", () => nnAbrirFicha(e.id));
  return b;
}

function nnTarjetaInactiva(p, i) {
  const c = mgCrear("div", "ad-nino inactivo");
  const cab = mgCrear("div", "ad-nino-cab");
  const t = mgCrear("div");
  t.append(mgCrear("strong", null, `${p.nombre} · ${p.codigo}`),
    mgCrear("small", null, `Ficha inactiva${p.desactivado_en ? ` desde el ${psFechaCorta(p.desactivado_en)}` : ""}`));
  cab.append(nnAvatar(p.nombre, i, "gris"), t);
  const acc = mgCrear("div", "ps-botones");
  const act = mgCrear("button", "mg-boton mg-boton-chico mg-boton-claro", "Activar");
  act.type = "button";
  act.addEventListener("click", () => psActivar("estudiante", p));
  const bor = mgCrear("button", "mg-boton mg-boton-chico ps-boton-borrar", "Borrar");
  bor.type = "button";
  bor.addEventListener("click", () => psBorrarEstudiante(p));
  acc.append(act, bor);
  c.append(cab, acc);
  return c;
}

function nnPintar() {
  if (!cpDatos) return;
  const ninos = nnNinos();
  const faltan = ninos.filter((x) => x.s.falta).length;
  const badge = nnEl("n-ninos-falta");
  badge.textContent = String(faltan);
  badge.hidden = !faltan;
  const inactivos = (psDatos?.estudiantes ?? []).filter((p) => !p.activo);
  const cuenta = {
    todos: ninos.length, faltan,
    linea: ninos.filter((x) => x.s.etapa === "linea" || x.s.etapa === "plan").length,
    clases: ninos.filter((x) => x.s.etapa === "clases").length,
    inactivos: inactivos.length,
  };
  const nombres = { todos: "Todos", faltan: "Les falta algo", linea: "En línea base", clases: "En clases", inactivos: "Inactivos" };
  for (const b of document.querySelectorAll("#nn-chips button")) {
    b.textContent = `${nombres[b.dataset.f]} ${cuenta[b.dataset.f]}`;
    b.classList.toggle("activo", b.dataset.f === nnFiltro);
  }
  nnEl("nn-resumen").textContent = `${ninos.length} ${ninos.length === 1 ? "activo" : "activos"} · toca uno para ver su ficha`;

  const q = nnEl("cp-buscar").value.trim().toLowerCase();
  const coincide = (x) => !q || `${x.nombre} ${x.codigo}`.toLowerCase().includes(q);
  const lista = nnEl("nn-lista");
  lista.replaceChildren();
  if (nnFiltro === "inactivos") {
    const vis = inactivos.filter(coincide);
    vis.forEach((p, i) => lista.append(nnTarjetaInactiva(p, i)));
    if (!vis.length) lista.append(mgCrear("p", "mg-suave", q ? "Nadie coincide con la búsqueda." : "No hay fichas inactivas."));
  } else {
    const vis = ninos.filter(({ e, s }) => coincide(e) && (
      nnFiltro === "todos" || (nnFiltro === "faltan" && s.falta)
      || (nnFiltro === "linea" && (s.etapa === "linea" || s.etapa === "plan")) || (nnFiltro === "clases" && s.etapa === "clases")));
    vis.forEach(({ e, s }, i) => lista.append(nnTarjeta(e, s, i)));
    if (!ninos.length) lista.append(mgCrear("p", "mg-suave", "No hay fichas activas. Llegan solas cuando una familia se registra, o crea una con + Nueva ficha."));
    else if (!vis.length) lista.append(mgCrear("p", "mg-suave", nnFiltro === "faltan" ? "A ningún niño le falta nada." : "Ningún niño coincide."));
  }

  if (nnAbierto) {
    const e = (cpDatos.estudiantes ?? []).find((x) => x.id === nnAbierto);
    if (e) nnPintarFicha(e); else nnCerrarFicha();
  }
  if (typeof inPintarNinos === "function") inPintarNinos();
}

// ---------- Ficha ----------

function nnCaja(titulo) {
  const c = mgCrear("article", "mg-card ad-caja");
  c.append(mgCrear("h2", "ad-h2", titulo));
  return c;
}

function nnFilaCarpeta(nombre, desc, color, id) {
  const f = mgCrear("div", "ad-fila");
  const ic = mgCrear("span", `ad-ic ${color}`);
  ic.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/></svg>';
  const t = mgCrear("div", "ad-fila-txt");
  t.append(mgCrear("strong", null, nombre), mgCrear("small", null, desc));
  f.append(ic, t, mgCrear("span", `mg-etiqueta ${id ? "ok" : "falta"}`, id ? "Unida" : "Falta"));
  if (id) {
    const a = mgCrear("a", "mg-boton mg-boton-chico mg-boton-borde", "Abrir");
    a.href = cpEnlace(id); a.target = "_blank"; a.rel = "noopener";
    f.append(a);
  }
  return f;
}

function nnPintarFicha(e) {
  const s = nnEstado(e);
  const i = Math.max(0, (cpDatos.estudiantes ?? []).findIndex((x) => x.id === e.id));
  const caja = nnEl("nn-ficha");
  cpCampos = [];
  caja.replaceChildren();

  // Encabezado
  const cab = mgCrear("div", "ad-fcab");
  const t = mgCrear("div");
  t.append(mgCrear("h1", null, `${e.nombre} · ${e.codigo}`),
    mgCrear("p", null, [PS_FASE[s.pers?.fase], PS_PROGRAMA[s.pers?.programa ?? e.programa], s.profes.length ? s.profes.join(", ") : "Sin profe"].filter(Boolean).join(" · ")));
  const tags = mgCrear("div", "ad-ftags");
  if (NN_APP_VISIBLE) tags.append(mgCrear("span", `ad-tw ${s.app === "ok" ? "ok" : "no"}`, s.app === "ok" ? "✓ La familia puede ver la app" : s.app === "falta" ? "La familia aún no ve la app: falta la autorización" : "Sin cuenta de familia"));
  tags.append(mgCrear("span", "ad-tw", s.etapa === "clases" ? cpTextoClases(e) : NN_ETAPA[s.etapa][1]));
  if (!s.conCarpetas) tags.append(mgCrear("span", "ad-tw no", "Faltan carpetas"));
  if (s.pers?.es_prueba) tags.append(mgCrear("span", "ad-tw", "De prueba"));
  cab.append(nnAvatar(e.nombre, i, "grande"), t, tags);

  const grid = mgCrear("div", "ad-tres");

  // Carpetas de Drive: se ven como "Unida · Abrir"; los enlaces largos solo al cambiarlos.
  const cc = nnCaja("Carpetas de Drive");
  cc.append(
    nnFilaCarpeta("Buzón", "Llegan las fotos del registro", "azul", e.carpeta_buzon),
    nnFilaCarpeta("Clases", "Clases preparadas y Para casa", "verde", e.carpeta_clases),
    nnFilaCarpeta("Línea base", "Lo que sube el profe en la línea base", "naranja", e.carpeta_linea_base));
  const editor = cpEditor(e);
  const abrirEditor = !s.conCarpetas;
  editor.hidden = !abrirEditor;
  const cambiar = mgCrear("button", "mg-link ad-cambiar", abrirEditor ? "Pega los enlaces de sus carpetas:" : "Cambiar un enlace");
  cambiar.type = "button";
  cambiar.addEventListener("click", () => { editor.hidden = !editor.hidden; });
  cc.append(cambiar, editor);

  // Familia y app
  const cf = nnCaja("Familia y app");
  if (!s.pers?.familias?.length) {
    cf.append(mgCrear("p", "mg-suave", "Todavía no tiene una cuenta de familia vinculada."));
    const ir = mgCrear("button", "mg-boton mg-boton-chico mg-boton-borde", "Vincular en Familias");
    ir.type = "button";
    ir.addEventListener("click", () => irA("familias"));
    cf.append(ir);
  }
  for (const f of s.pers?.familias ?? []) {
    const cuenta = (psDatos?.cuentas ?? []).find((c) => c.user_id === f.user_id);
    const fila = mgCrear("div", "ad-fila");
    const ic = mgCrear("span", "ad-ic azul-oscuro");
    ic.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20c.5-3.5 3-5 6-5s5.5 1.5 6 5M14 20c.3-2.5 1.5-4 3.5-4S21 17.5 22 20"/></svg>';
    const tx = mgCrear("div", "ad-fila-txt");
    tx.append(mgCrear("strong", null, `${f.nombre || "Sin nombre"} (${f.relacion === "acudiente" ? "acudiente" : "la persona"})`),
      mgCrear("small", null, [cuenta?.correo, f.activa ? null : "cuenta inactiva"].filter(Boolean).join(" · ")));
    fila.append(ic, tx);
    cf.append(fila);
  }
  if (NN_APP_VISIBLE && s.pers?.familias?.length) {
    cf.append(mgCrear("p", s.app === "ok" ? "ad-ok" : "ad-no",
      s.app === "ok" ? "✓ Autorización firmada: la familia puede ver la app."
        : s.app === "falta" ? "Falta la autorización: la familia entra, pero aún no ve las clases de este niño."
        : "La cuenta de familia está inactiva."));
  }
  const historia = mgCrear("button", "mg-boton mg-boton-chico mg-boton-borde", "Ver historia del desarrollo");
  historia.type = "button";
  historia.addEventListener("click", () => verHistoria({ id: e.id, nombre: e.nombre }));
  cf.append(historia);

  // Profe y etapa (los botones y la línea base son los de siempre, de carpetas.js)
  const cp = nnCaja("Profe y etapa");
  cp.append(cpProfes(e), cpLineaBase(e, s.linea, cpDatos.docentes ?? []));

  grid.append(cc, cf, cp);

  // Desactivar (se puede deshacer; borrar queda en Niños > Inactivos)
  const pie = mgCrear("div", "ad-fpie");
  if (s.pers) {
    const des = mgCrear("button", "mg-boton mg-boton-chico mg-boton-borde", `Desactivar a ${e.nombre}`);
    des.type = "button";
    des.addEventListener("click", () => psDesactivarEstudiante(s.pers));
    pie.append(mgCrear("span", "mg-suave", "Desactivar se puede deshacer. Borrar para siempre solo aparece en Niños > Inactivos."), des);
  }

  caja.append(cab, grid, pie);
  cpNombres();
}

function nnAbrirFicha(id, aviso = "") {
  nnAbierto = id;
  nnEl("nn-lista-vista").hidden = true;
  nnEl("nn-ficha-vista").hidden = false;
  nnEl("m-carpetas").textContent = aviso;
  nnEl("m-carpetas").classList.toggle("ok", Boolean(aviso));
  const e = (cpDatos?.estudiantes ?? []).find((x) => x.id === id);
  if (e) nnPintarFicha(e);
  window.scrollTo(0, 0);
}

function nnCerrarFicha() {
  nnAbierto = null;
  nnEl("nn-ficha-vista").hidden = true;
  nnEl("nn-lista-vista").hidden = false;
  nnEl("nn-ficha").replaceChildren();
}

function nnPonerFiltro(f) {
  nnFiltro = f;
  nnCerrarFicha();
  nnPintar();
}

nnEl("nn-volver").addEventListener("click", () => { nnCerrarFicha(); nnPintar(); window.scrollTo(0, 0); });
nnEl("cp-buscar").addEventListener("input", nnPintar);
for (const b of document.querySelectorAll("#nn-chips button")) b.addEventListener("click", () => nnPonerFiltro(b.dataset.f));
