// Pestaña "Clases" de la app de familias: próximas clases, reservar, cancelar y reprogramar.
// Los datos de contacto salen del registro de la familia (migración 031, fam_reservar). Cancelar y
// reprogramar (migración 032) se puede hasta 4 horas antes de la clase. Las reglas de cupo, fase,
// modalidad, festivos y 24 horas para reservar las vuelve a revisar la base de datos al guardar.
// Usa de app.js: $, elegido, tarjeta, vacio. De sesion.js: mgRpc, mgCrear, mgFecha, mgHora, mgHoy...

const CL_CUPO = 5;
const CL_SEMANAS = 4;
const CL_MAX = 20;
const CL_DIAS_VISTA = 28;
const CL_DIAS = [[1, "L", "Lunes"], [2, "M", "Martes"], [3, "M", "Miércoles"], [4, "J", "Jueves"], [5, "V", "Viernes"], [6, "S", "Sábado"]];
const CL_WHATSAPP = "https://wa.me/573014916120";
// Igual que fase_de_sesion en la base de datos.
const CL_FASE = { sensorial: "f0_2", ludica: "f3_5", logica: "f6_10", critica: "f11_15", experta: "experta", adulto_vital: "vital" };
// Motivo largo (listas) y corto (casillas de hora).
const CL_MOTIVOS = {
  HORA_OCUPADA: ["esa hora ya está ocupada", "ocupada"],
  OTRA_MODALIDAD: ["hay un grupo de la otra modalidad", "otra modalidad"],
  OTRA_FASE: ["hay un grupo de otra fase", "otra fase"],
  SIN_CUPO: ["el grupo está lleno", "lleno"],
  YA_RESERVADO: ["ya tenía esa reserva", "ya la tienes"],
  HORA_PASADA: ["esa hora ya pasó", "pasó"],
  ANTICIPACION_24H: ["falta menos de 24 horas", "menos de 24 h"],
  FUERA_DE_HORARIO: ["día cerrado o fuera del horario", "cerrado"],
  CERRADO: ["ese día no hay clases", "cerrado"],
  MISMO_HORARIO: ["es el mismo horario que ya tiene", "es la misma"],
  MUY_TARDE: ["faltan menos de 4 horas para la clase", "muy tarde"],
};
const clMotivo = (c) => CL_MOTIVOS[c]?.[0] ?? "no se pudo";
const clMotivoCorto = (c) => CL_MOTIVOS[c]?.[1] ?? "no";
const CL_ERRORES = {
  NO_AUTORIZADO: "Tu sesión no permite hacer esto por este perfil. Sal y vuelve a entrar.",
  FALTAN_TUS_DATOS: "Faltan tu celular o tu correo en el registro. Escríbenos por WhatsApp.",
  DEMASIADAS_CLASES: `Puedes reservar hasta ${CL_MAX} clases a la vez.`,
  MUY_TARDE: "Faltan menos de 4 horas para la clase: ya no se puede cambiar desde aquí.",
  RESERVA_YA_CANCELADA: "Esa clase ya estaba cancelada.",
};

let cl = null; // estado del formulario

function clEstadoNuevo(mover = null) {
  return {
    tipo: mover?.tipo ?? "clase", modalidad: mover?.modalidad ?? "presencial", modo: mover ? "sueltas" : "fijo",
    dias: new Set(), hora: null, fecha: null, sueltas: [], mover,
  };
}

// ---------- Fechas ----------
function clSumarDias(fecha, n) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function clDiaSemana(fecha) { return ((new Date(`${fecha}T12:00:00Z`).getUTCDay() + 6) % 7) + 1; }
function clAhoraMinutos() {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: MG_ZONA, hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date()).split(":");
  return Number(p[0]) * 60 + Number(p[1]);
}
function clAntesDe24(fecha, minutos) {
  const manana = clSumarDias(mgHoy(), 1);
  return fecha < manana || (fecha === manana && minutos < clAhoraMinutos());
}
function clParte(fecha, opciones) {
  return new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", ...opciones }).format(new Date(`${fecha}T12:00:00Z`)).replace(".", "");
}

// ---------- Datos ----------
let clFranjas = new Map(); // fecha -> [[inicio, fin], ...]
const clAgendas = new Map(); // fecha -> { grupos, pruebas }

async function clCargarFranjas() {
  const desde = clSumarDias(mgHoy(), 1);
  const filas = await mgRpc("dias_abiertos", { p_desde: desde, p_hasta: clSumarDias(desde, CL_SEMANAS * 7 + 7) });
  clFranjas = new Map();
  for (const { fecha, inicio, fin } of filas) {
    if (!clFranjas.has(fecha)) clFranjas.set(fecha, []);
    clFranjas.get(fecha).push([inicio, fin]);
  }
}

async function clAgenda(fecha) {
  if (clAgendas.has(fecha)) return clAgendas.get(fecha);
  const filas = await mgRpc("agenda_publica", { p_fecha: fecha });
  const grupos = new Map(), pruebas = new Set();
  for (const f of filas) {
    if (f.clase === "grupo") grupos.set(f.inicio, { modalidad: f.modalidad, fase: f.fase, inscritos: f.ocupados });
    else pruebas.add(f.inicio);
  }
  const a = { grupos, pruebas };
  clAgendas.set(fecha, a);
  return a;
}

// ¿Se puede esa hora ese día? Devuelve null si sí, o el código del motivo.
function clPorque(fecha, m, agenda) {
  const minutos = cl.tipo === "bloque" ? 120 : 60;
  const franjas = clFranjas.get(fecha);
  if (!franjas) return "CERRADO";
  if (!franjas.some(([i, f]) => m >= i && m + minutos <= f)) return "FUERA_DE_HORARIO";
  if (clAntesDe24(fecha, m)) return "ANTICIPACION_24H";
  if (cl.mover && cl.mover.fecha === fecha && cl.mover.inicio === m) return "MISMO_HORARIO";
  const fase = CL_FASE[elegido.fase];
  for (let h = m; h < m + minutos; h += 60) {
    if (agenda.pruebas.has(h) || agenda.pruebas.has(h + 30)) return "HORA_OCUPADA";
    const g = agenda.grupos.get(h);
    if (!g) continue;
    // Al reprogramar, el niño ya cuenta en su grupo de ahora: no se le cuenta dos veces.
    if (g.modalidad !== cl.modalidad) return "OTRA_MODALIDAD";
    if (g.fase !== fase) return "OTRA_FASE";
    if (g.inscritos >= CL_CUPO) return "SIN_CUPO";
  }
  return null;
}

// Horas en punto en las que cabe la clase según el horario de ese día (sin mirar los grupos).
function clHorasDelDia(fecha) {
  const minutos = cl.tipo === "bloque" ? 120 : 60;
  const horas = [];
  for (const [i, f] of clFranjas.get(fecha) ?? []) {
    for (let m = Math.ceil(i / 60) * 60; m + minutos <= f; m += 60) horas.push(m);
  }
  return horas;
}

// ---------- Piezas de pantalla ----------
function clPaso(numero, titulo, color) {
  const c = mgCrear("article", "mg-card cl-paso");
  const cab = mgCrear("div", "cl-paso-cab");
  const n = mgCrear("span", `cl-num cl-num-${color}`, String(numero));
  cab.append(n, mgCrear("h2", null, titulo));
  c.append(cab);
  return c;
}

function clChips(opciones, activo, alElegir) {
  const cont = mgCrear("div", "cl-chips");
  for (const [valor, texto] of opciones) {
    const b = mgCrear("button", "cl-chip" + (activo(valor) ? " on" : ""), texto);
    b.type = "button";
    b.setAttribute("aria-pressed", activo(valor) ? "true" : "false");
    b.addEventListener("click", () => alElegir(valor));
    cont.append(b);
  }
  return cont;
}

// Casillas de hora en cuadrícula, separadas en mañana y tarde.
function clHoras(lista, activo, alElegir) {
  const cont = mgCrear("div", "cl-horas-bloque");
  for (const [titulo, filtro] of [["Mañana", (m) => m < 720], ["Tarde", (m) => m >= 720]]) {
    const parte = lista.filter(([m]) => filtro(m));
    if (!parte.length) continue;
    cont.append(mgCrear("p", "cl-sub", titulo));
    const g = mgCrear("div", "cl-horas");
    for (const [m, motivo] of parte) {
      const b = mgCrear("button", "cl-hora" + (activo(m) ? " on" : "") + (motivo ? " no" : ""));
      b.type = "button";
      b.append(mgCrear("strong", null, mgHora(m)));
      if (motivo) b.append(mgCrear("small", null, clMotivoCorto(motivo)));
      b.disabled = Boolean(motivo);
      if (motivo) b.title = clMotivo(motivo);
      b.addEventListener("click", () => alElegir(m));
      g.append(b);
    }
    cont.append(g);
  }
  return cont;
}

// Casillas de día tipo calendario (día de la semana, número y mes).
function clDiasCalendario(fechas, activo, marcado, alElegir) {
  const g = mgCrear("div", "cl-dias");
  for (const f of fechas) {
    const b = mgCrear("button", "cl-dia" + (activo(f) ? " on" : "") + (clDiaSemana(f) === 6 ? " sab" : ""));
    b.type = "button";
    b.append(mgCrear("small", null, clParte(f, { weekday: "short" })));
    b.append(mgCrear("strong", null, String(Number(f.slice(8)))));
    b.append(mgCrear("small", null, clParte(f, { month: "short" })));
    if (marcado(f)) b.append(mgCrear("i", "cl-punto"));
    b.addEventListener("click", () => alElegir(f));
    g.append(b);
  }
  return g;
}

// ---------- Lista de próximas clases ----------
async function pintarClases() {
  const t = $("tab-clases");
  t.replaceChildren(mgCrear("p", "mg-suave", "Cargando tus clases..."));
  let lista;
  try {
    lista = await mgRpc("fam_mis_reservas", { p_estudiante: elegido.id });
  } catch (e) {
    t.replaceChildren(vacio(e.codigo === "FUNCION_FALTA" ? "Las reservas desde la app se activan pronto." : e.message));
    return;
  }
  t.replaceChildren();
  const nuevo = mgCrear("button", "boton boton--primario cl-ancho", "+ Reservar clases");
  nuevo.addEventListener("click", () => abrirReserva());
  t.append(nuevo);

  // Un bloque son dos horas seguidas: se muestra una sola vez.
  const vistos = new Set();
  const clases = lista.filter((r) => !r.bloque_id || (!vistos.has(r.bloque_id) && vistos.add(r.bloque_id)));
  if (typeof hoyAviso === "function") hoyAviso({ reservas: clases });

  const c = mgCrear("article", "mg-card cl-lista");
  const cab = mgCrear("div", "cl-lista-cab");
  cab.append(mgCrear("h2", null, "Próximas clases"));
  cab.append(mgCrear("span", "cl-contador", String(clases.length)));
  c.append(cab);
  if (!clases.length) {
    const v = mgCrear("div", "cl-vacio");
    const img = mgCrear("img");
    img.src = "../assets/img/oki/oki-senalando.svg"; img.alt = "";
    v.append(img, mgCrear("p", null, "Todavía no hay clases reservadas. Toca \"Reservar clases\" para empezar."));
    c.append(v);
  }
  for (const r of clases) c.append(clFilaClase(r));
  const ayuda = mgCrear("p", "cl-ayuda", "Puedes cancelar o reprogramar hasta 4 horas antes de la clase. Después, la clase se da por vista.");
  c.append(ayuda);
  t.append(c);
}

function clFilaClase(r) {
  const fila = mgCrear("div", "cl-clase");
  const f = mgCrear("div", "cl-clase-fecha" + (r.modalidad === "virtual" ? " virtual" : ""));
  f.append(mgCrear("small", null, clParte(r.fecha, { weekday: "short" })));
  f.append(mgCrear("strong", null, String(Number(r.fecha.slice(8)))));
  f.append(mgCrear("small", null, clParte(r.fecha, { month: "short" })));
  const info = mgCrear("div", "cl-clase-info");
  info.append(mgCrear("strong", null, `${mgHora(r.inicio)}${r.tipo === "bloque" ? " · 2 horas" : ""}`));
  const etiquetas = mgCrear("div", "cl-etiquetas");
  etiquetas.append(mgCrear("span", "cl-etq " + (r.modalidad === "virtual" ? "turquesa" : "verde"),
    r.modalidad === "virtual" ? "Virtual" : "Presencial"));
  if (r.docente) etiquetas.append(mgCrear("span", "cl-etq azul", `Con ${r.docente}`));
  info.append(etiquetas);
  if (r.enlace_meet) {
    const a = mgCrear("a", "cl-enlace", "Entrar a la clase virtual");
    a.href = r.enlace_meet; a.target = "_blank"; a.rel = "noopener";
    info.append(a);
  }
  const acciones = mgCrear("div", "cl-acciones");
  if (r.cambiable) {
    const mover = mgCrear("button", "cl-btn cl-btn-azul", "Reprogramar");
    mover.type = "button";
    mover.addEventListener("click", () => abrirReserva(r));
    const cancelar = mgCrear("button", "cl-btn cl-btn-rojo", "Cancelar");
    cancelar.type = "button";
    cancelar.addEventListener("click", () => confirmarCancelar(r, acciones));
    acciones.append(mover, cancelar);
  } else {
    acciones.append(mgCrear("span", "cl-tarde", "Faltan menos de 4 h: ya no se puede cambiar"));
  }
  info.append(acciones);
  fila.append(f, info);
  return fila;
}

function confirmarCancelar(r, acciones) {
  acciones.replaceChildren();
  acciones.append(mgCrear("span", "cl-pregunta", "¿Cancelar esta clase?"));
  const si = mgCrear("button", "cl-btn cl-btn-rojo lleno", "Sí, cancelar");
  si.type = "button";
  const no = mgCrear("button", "cl-btn", "No");
  no.type = "button";
  no.addEventListener("click", pintarClases);
  si.addEventListener("click", async () => {
    si.disabled = no.disabled = true;
    si.textContent = "Cancelando...";
    const { ok, datos } = await clLlamarServidor({ accion: "familia_cancelar", reserva: r.id }).catch(() => ({ ok: false, datos: {} }));
    if (!ok) {
      acciones.replaceChildren(mgCrear("span", "cl-tarde", CL_ERRORES[datos.error] ?? "No se pudo cancelar. Inténtalo otra vez."));
      return;
    }
    clListo("Clase cancelada", `Se canceló la clase del ${mgFecha(r.fecha)} a las ${mgHora(r.inicio)}. Te llega el aviso al correo.`, "oki-empatia");
  });
  acciones.append(si, no);
}

// ---------- Reservar o reprogramar ----------
async function abrirReserva(mover = null) {
  cl = clEstadoNuevo(mover);
  const t = $("tab-clases");
  t.replaceChildren(mgCrear("p", "mg-suave", "Buscando horarios..."));
  try {
    clAgendas.clear();
    await clCargarFranjas();
  } catch (e) {
    t.replaceChildren(vacio(e.message));
    return;
  }
  pintarReserva();
}

async function pintarReserva() {
  const t = $("tab-clases");
  t.replaceChildren();
  const atras = mgCrear("button", "mg-link cl-atras", "‹ Volver a mis clases");
  atras.addEventListener("click", pintarClases);
  t.append(atras);

  let n = 1;
  if (cl.mover) {
    const aviso = mgCrear("article", "mg-card cl-mover");
    aviso.append(mgCrear("small", null, "Reprogramar la clase del"));
    aviso.append(mgCrear("strong", null, `${mgFecha(cl.mover.fecha)} · ${mgHora(cl.mover.inicio)}`));
    aviso.append(mgCrear("small", null, "Elige el nuevo día y la nueva hora."));
    t.append(aviso);
  } else {
    const c1 = clPaso(n++, "¿Qué clase?", "naranja");
    c1.append(clChips([["clase", "Clase de 1 hora"], ["bloque", "Bloque de 2 horas"]], (v) => cl.tipo === v,
      (v) => { cl.tipo = v; cl.hora = null; cl.sueltas = []; pintarReserva(); }));
    c1.append(clChips([["presencial", "Presencial"], ["virtual", "Virtual"]], (v) => cl.modalidad === v,
      (v) => { cl.modalidad = v; cl.sueltas = []; pintarReserva(); }));
    t.append(c1);
  }

  const c2 = clPaso(n++, cl.mover ? "Nuevo día" : "¿Qué días?", "verde");
  if (!cl.mover) {
    c2.append(clChips([["fijo", "Los mismos días cada semana"], ["sueltas", "Días sueltos"]], (v) => cl.modo === v,
      (v) => { cl.modo = v; cl.fecha = null; pintarReserva(); }));
  }
  t.append(c2);
  const c3 = clPaso(n++, "¿A qué hora?", "turquesa");

  if (cl.modo === "fijo") {
    c2.append(mgCrear("p", "cl-sub", "Toca los días (hasta 5)"));
    const fila = mgCrear("div", "cl-semana");
    for (const [d, letra, nombre] of CL_DIAS) {
      const b = mgCrear("button", "cl-letra" + (cl.dias.has(d) ? " on" : ""), letra);
      b.type = "button"; b.title = nombre; b.setAttribute("aria-label", nombre);
      b.addEventListener("click", () => {
        if (cl.dias.has(d)) cl.dias.delete(d); else if (cl.dias.size < 5) cl.dias.add(d);
        cl.hora = null; pintarReserva();
      });
      fila.append(b);
    }
    c2.append(fila);
    if (!cl.dias.size) return;
    // Horas que existen en todos los días elegidos.
    const fechas = [...clFranjas.keys()].sort();
    let horas = null;
    for (const d of cl.dias) {
      const f = fechas.find((x) => clDiaSemana(x) === d);
      const h = new Set(f ? clHorasDelDia(f) : []);
      horas = horas ? new Set([...horas].filter((x) => h.has(x))) : h;
    }
    t.append(c3);
    if (!horas.size) { c3.append(vacio("No hay una hora en común para esos días. Prueba con otros.")); return; }
    c3.append(clHoras([...horas].sort((a, b) => a - b).map((m) => [m, null]), (m) => cl.hora === m,
      (m) => { cl.hora = m; pintarReserva(); }));
    if (cl.hora !== null) await clPlanFijo(t);
    return;
  }

  // Días sueltos (o el nuevo día al reprogramar).
  const fechas = [...clFranjas.keys()].sort().slice(0, CL_DIAS_VISTA);
  c2.append(clDiasCalendario(fechas, (f) => cl.fecha === f, (f) => cl.sueltas.some((s) => s.fecha === f),
    (f) => { cl.fecha = f; pintarReserva(); }));
  if (!cl.fecha) return;
  t.append(c3);
  c3.append(mgCrear("p", "cl-sub cl-sub-dia", clParte(cl.fecha, { weekday: "long", day: "numeric", month: "long" })));
  const agenda = await clAgenda(cl.fecha);
  const ya = (m) => cl.sueltas.some((s) => s.fecha === cl.fecha && s.inicio === m);
  c3.append(clHoras(clHorasDelDia(cl.fecha).map((m) => [m, ya(m) ? null : clPorque(cl.fecha, m, agenda)]), ya, (m) => {
    if (cl.mover) cl.sueltas = [{ fecha: cl.fecha, inicio: m }];
    else if (ya(m)) cl.sueltas = cl.sueltas.filter((s) => !(s.fecha === cl.fecha && s.inicio === m));
    else if (cl.sueltas.length < CL_MAX) {
      // Dos clases del mismo día no se pueden cruzar.
      const largo = cl.tipo === "bloque" ? 120 : 60;
      cl.sueltas = cl.sueltas.filter((s) => s.fecha !== cl.fecha || s.inicio + largo <= m || m + largo <= s.inicio);
      cl.sueltas.push({ fecha: cl.fecha, inicio: m });
      cl.sueltas.sort((a, b) => (a.fecha + String(a.inicio).padStart(4, "0")).localeCompare(b.fecha + String(b.inicio).padStart(4, "0")));
    }
    pintarReserva();
  }));
  if (cl.sueltas.length) t.append(clResumen(cl.sueltas));
}

async function clPlanFijo(t) {
  const espera = mgCrear("p", "mg-suave", "Revisando cupos...");
  t.append(espera);
  const desde = clSumarDias(mgHoy(), 1);
  const plan = [];
  for (const d of [...cl.dias].sort()) {
    let f = desde;
    while (clDiaSemana(f) !== d || clAntesDe24(f, cl.hora)) f = clSumarDias(f, 1);
    for (let s = 0; s < CL_SEMANAS; s++) plan.push(clSumarDias(f, s * 7));
  }
  plan.sort();
  const filas = [];
  for (const fecha of plan) {
    filas.push({ fecha, inicio: cl.hora, motivo: clFranjas.has(fecha) ? clPorque(fecha, cl.hora, await clAgenda(fecha)) : "CERRADO" });
  }
  espera.remove();
  t.append(clResumen(filas));
}

function clResumen(filas) {
  const buenas = filas.filter((f) => !f.motivo);
  const c = mgCrear("article", "mg-card cl-resumen");
  c.append(mgCrear("h2", null, cl.mover ? "Nueva fecha" : buenas.length === 1 ? "Vas a reservar 1 clase" : `Vas a reservar ${buenas.length} clases`));
  const ul = mgCrear("ul", "cl-plan");
  for (const f of filas) {
    const li = mgCrear("li", f.motivo ? "no" : "si");
    li.append(mgCrear("span", "cl-plan-icono", f.motivo ? "✕" : "✓"));
    const txt = mgCrear("span");
    txt.append(mgCrear("strong", null, `${mgFecha(f.fecha)} · ${mgHora(f.inicio)}`));
    if (f.motivo) txt.append(mgCrear("small", null, `No se puede: ${clMotivo(f.motivo)}`));
    li.append(txt);
    ul.append(li);
  }
  c.append(ul);
  c.append(mgCrear("p", "cl-ayuda", [cl.modalidad === "virtual" ? "Virtual" : "Presencial",
    cl.tipo === "bloque" ? "Bloque de 2 horas" : "Clase de 1 hora", `Para ${elegido.nombre}`].join(" · ")));
  const texto = cl.mover ? "Mover la clase aquí" : buenas.length === 1 ? "Reservar 1 clase" : `Reservar ${buenas.length} clases`;
  const b = mgCrear("button", "boton boton--primario cl-ancho", texto);
  b.disabled = !buenas.length;
  const m = mgCrear("p", "mg-aviso");
  m.setAttribute("role", "status");
  b.addEventListener("click", () => (cl.mover ? guardarMover(buenas[0], b, m) : guardar(buenas, b, m)));
  c.append(b, m);
  return c;
}

async function clLlamarServidor(cuerpo, reintento = true) {
  const r = await fetch(`${MG_CONFIG.supabaseUrl}/functions/v1/reservar`, {
    method: "POST",
    headers: { apikey: MG_CONFIG.supabaseAnonKey, Authorization: `Bearer ${mgSesion?.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  if (r.status === 401 && reintento && (await mgRenovar())) return clLlamarServidor(cuerpo, false);
  const datos = await r.json().catch(() => null);
  return { ok: r.ok, datos: datos ?? {} };
}

function clError(datos, verbo) {
  return CL_ERRORES[datos.error] ?? (CL_MOTIVOS[datos.error] ? `No se pudo: ${clMotivo(datos.error)}. Elige otra hora.` : `No se pudo ${verbo}. Inténtalo otra vez.`);
}

// Pantalla de "¡Listo!" con Oki, en naranja.
function clListo(titulo, texto, oki = "oki-celebrando", extra = []) {
  const t = $("tab-clases");
  t.replaceChildren();
  const c = mgCrear("article", "mg-card cl-listo");
  const img = mgCrear("img");
  img.src = `../assets/img/oki/${oki}.svg`; img.alt = "";
  c.append(img, mgCrear("h2", null, titulo), mgCrear("p", null, texto));
  for (const e of extra) c.append(mgCrear("p", "cl-listo-nota", e));
  const v = mgCrear("button", "cl-btn-blanco", "Ver mis clases");
  v.type = "button";
  v.addEventListener("click", pintarClases);
  c.append(v);
  t.append(c);
}

async function guardar(clases, boton, m) {
  boton.disabled = true;
  m.textContent = "Reservando...";
  try {
    const { ok, datos } = await clLlamarServidor({
      accion: "familia_reservar", estudiante: elegido.id, tipo: cl.tipo, modalidad: cl.modalidad,
      items: clases.map((c) => ({ fecha: c.fecha, inicio: c.inicio })),
    });
    if (!ok) { m.textContent = clError(datos, "reservar"); boton.disabled = false; return; }
    const fallidas = (datos.resultados ?? []).filter((r) => !r.ok);
    const hechas = clases.length - fallidas.length;
    clListo(hechas === 1 ? "¡1 clase reservada!" : `¡${hechas} clases reservadas!`,
      "Te llega la invitación al correo de tu registro.", "oki-celebrando",
      fallidas.map((f) => `No se pudo el ${mgFecha(f.fecha)} a las ${mgHora(f.inicio)}: ${clMotivo(f.error)}.`));
  } catch {
    m.textContent = "No se pudo. Revisa la conexión e inténtalo otra vez.";
    boton.disabled = false;
  }
}

async function guardarMover(nueva, boton, m) {
  boton.disabled = true;
  m.textContent = "Moviendo la clase...";
  try {
    const { ok, datos } = await clLlamarServidor({ accion: "familia_mover", reserva: cl.mover.id, fecha: nueva.fecha, inicio: nueva.inicio });
    if (!ok) { m.textContent = clError(datos, "reprogramar"); boton.disabled = false; return; }
    clListo("¡Clase reprogramada!", `Ahora es el ${mgFecha(nueva.fecha)} a las ${mgHora(nueva.inicio)}. Te llega el cambio al correo.`);
  } catch {
    m.textContent = "No se pudo. Revisa la conexión e inténtalo otra vez.";
    boton.disabled = false;
  }
}
