// Pestaña "Clases" de la app de familias: próximas clases y reservar sin formulario.
// Los datos de contacto salen del registro de la familia (migración 031, fam_reservar); aquí solo
// se eligen tipo, modalidad, días y hora. Las reglas (grupos de 5, una fase y una modalidad por
// grupo, 24 horas, festivos) las vuelve a revisar la base de datos al guardar.
// Usa de app.js: $, elegido, tarjeta, vacio. De sesion.js: mgRpc, mgCrear, mgFecha, mgHora, mgHoy...

const CL_CUPO = 5;
const CL_SEMANAS = 4;
const CL_MAX = 20;
const CL_DIAS_VISTA = 21;
const CL_DIAS = [[1, "Lun"], [2, "Mar"], [3, "Mié"], [4, "Jue"], [5, "Vie"], [6, "Sáb"]];
const CL_WHATSAPP = "https://wa.me/573014916120";
// Igual que fase_de_sesion en la base de datos.
const CL_FASE = { sensorial: "f0_2", ludica: "f3_5", logica: "f6_10", critica: "f11_15", experta: "experta", adulto_vital: "vital" };
const CL_MOTIVOS = {
  HORA_OCUPADA: "esa hora ya está ocupada",
  OTRA_MODALIDAD: "hay un grupo de la otra modalidad",
  OTRA_FASE: "hay un grupo de otra fase",
  SIN_CUPO: "el grupo está lleno",
  YA_RESERVADO: "ya tenía esa reserva",
  HORA_PASADA: "esa hora ya pasó",
  ANTICIPACION_24H: "falta menos de 24 horas",
  FUERA_DE_HORARIO: "día cerrado o fuera del horario",
  CERRADO: "ese día no hay clases",
};
const CL_ERRORES = {
  NO_AUTORIZADO: "Tu sesión no permite reservar por este perfil. Sal y vuelve a entrar.",
  FALTAN_TUS_DATOS: "Faltan tu celular o tu correo en el registro. Escríbenos por WhatsApp.",
  DEMASIADAS_CLASES: `Puedes reservar hasta ${CL_MAX} clases a la vez.`,
};

let cl = null; // estado del formulario

function clEstadoNuevo() {
  return { tipo: "clase", modalidad: "presencial", modo: "fijo", dias: new Set(), hora: null, fecha: null, sueltas: [], plan: [] };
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
  const hoy = mgHoy();
  const manana = clSumarDias(hoy, 1);
  return fecha < manana || (fecha === manana && minutos < clAhoraMinutos());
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
function clMotivo(fecha, m, agenda) {
  const minutos = cl.tipo === "bloque" ? 120 : 60;
  const franjas = clFranjas.get(fecha);
  if (!franjas) return "CERRADO";
  if (!franjas.some(([i, f]) => m >= i && m + minutos <= f)) return "FUERA_DE_HORARIO";
  if (clAntesDe24(fecha, m)) return "ANTICIPACION_24H";
  const fase = CL_FASE[elegido.fase];
  for (let h = m; h < m + minutos; h += 60) {
    if (agenda.pruebas.has(h) || agenda.pruebas.has(h + 30)) return "HORA_OCUPADA";
    const g = agenda.grupos.get(h);
    if (!g) continue;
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

// ---------- Lista de próximas clases ----------
async function pintarClases() {
  const t = $("tab-clases");
  t.replaceChildren(mgCrear("p", "mg-suave", "Cargando tus clases..."));
  let lista;
  try {
    lista = await mgRpc("fam_mis_reservas", { p_estudiante: elegido.id });
  } catch (e) {
    t.replaceChildren(vacio(e.codigo === "FUNCION_FALTA"
      ? "Las reservas desde la app se activan pronto." : e.message));
    return;
  }
  t.replaceChildren();
  const nuevo = mgCrear("button", "mg-boton", "+ Reservar clases");
  nuevo.addEventListener("click", abrirReserva);
  t.append(nuevo);

  const c = tarjeta("Próximas clases");
  // Un bloque son dos horas seguidas: se muestra una sola vez.
  const vistos = new Set();
  const clases = lista.filter((r) => !r.bloque_id || (!vistos.has(r.bloque_id) && vistos.add(r.bloque_id)));
  if (!clases.length) c.append(vacio("Todavía no hay clases reservadas."));
  for (const r of clases) {
    const fila = mgCrear("div", "mg-clase");
    const f = mgCrear("div", "mg-clase-fecha");
    f.append(mgCrear("strong", null, String(Number(r.fecha.slice(8)))));
    f.append(mgCrear("small", null, mgFecha(r.fecha).split(/[ ,.]/)[0].toUpperCase()));
    const info = mgCrear("div", "mg-clase-info");
    info.append(mgCrear("strong", null, `${mgHora(r.inicio)}${r.tipo === "bloque" ? " · 2 horas" : ""}`));
    info.append(document.createTextNode(` · ${r.modalidad === "virtual" ? "Virtual" : "Presencial"}`));
    info.append(mgCrear("div", "mg-meta", [mgFecha(r.fecha), r.docente ? `Con ${r.docente}` : null].filter(Boolean).join(" · ")));
    if (r.enlace_meet) {
      const a = mgCrear("a", "mg-meta", "Enlace de la clase");
      a.href = r.enlace_meet; a.target = "_blank"; a.rel = "noopener";
      info.append(a);
    }
    fila.append(f, info);
    c.append(fila);
  }
  const cambio = mgCrear("p", "mg-meta");
  cambio.append("¿Necesitas cambiar o cancelar una clase? ");
  const w = mgCrear("a", null, "Pídelo por WhatsApp");
  w.href = CL_WHATSAPP; w.target = "_blank"; w.rel = "noopener";
  cambio.append(w);
  c.append(cambio);
  t.append(c);
}

// ---------- Reservar ----------
function clChips(opciones, activo, alElegir, deshabilitado = () => false) {
  const cont = mgCrear("div", "mg-chips");
  for (const [valor, texto] of opciones) {
    const b = mgCrear("button", "mg-chip" + (activo(valor) ? " on" : ""), texto);
    b.type = "button";
    b.disabled = deshabilitado(valor);
    b.setAttribute("aria-pressed", activo(valor) ? "true" : "false");
    b.addEventListener("click", () => alElegir(valor));
    cont.append(b);
  }
  return cont;
}

async function abrirReserva() {
  cl = clEstadoNuevo();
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

function pintarReserva() {
  const t = $("tab-clases");
  t.replaceChildren();
  const atras = mgCrear("button", "mg-link", "‹ Volver a mis clases");
  atras.addEventListener("click", pintarClases);
  t.append(atras);

  const c1 = tarjeta("¿Qué clase?");
  c1.append(clChips([["clase", "Clase de 1 hora"], ["bloque", "Bloque de 2 horas"]], (v) => cl.tipo === v,
    (v) => { cl.tipo = v; cl.hora = null; cl.sueltas = []; pintarReserva(); }));
  c1.append(mgCrear("p", "mg-meta", "Modalidad"));
  c1.append(clChips([["presencial", "Presencial"], ["virtual", "Virtual"]], (v) => cl.modalidad === v,
    (v) => { cl.modalidad = v; cl.sueltas = []; pintarReserva(); }));
  t.append(c1);

  const c2 = tarjeta("¿Cómo?");
  c2.append(clChips([["fijo", "Fijas cada semana"], ["sueltas", "Fechas sueltas"]], (v) => cl.modo === v,
    (v) => { cl.modo = v; pintarReserva(); }));
  t.append(c2);

  if (cl.modo === "fijo") pintarFijo(c2, t);
  else pintarSueltas(c2, t);
}

// Días de la semana + una hora, durante 4 semanas.
function pintarFijo(c2, t) {
  c2.append(mgCrear("p", "mg-meta", "Días (hasta 5)"));
  c2.append(clChips(CL_DIAS, (d) => cl.dias.has(d), (d) => {
    if (cl.dias.has(d)) cl.dias.delete(d); else if (cl.dias.size < 5) cl.dias.add(d);
    cl.hora = null; pintarReserva();
  }));
  if (!cl.dias.size) return;
  // Horas que existen en todos los días elegidos (según la primera fecha abierta de cada día).
  const fechas = [...clFranjas.keys()].sort();
  let horas = null;
  for (const d of cl.dias) {
    const f = fechas.find((x) => clDiaSemana(x) === d);
    const h = new Set(f ? clHorasDelDia(f) : []);
    horas = horas ? new Set([...horas].filter((x) => h.has(x))) : h;
  }
  c2.append(mgCrear("p", "mg-meta", "Hora"));
  if (!horas.size) { c2.append(vacio("No hay una hora en común para esos días. Prueba con otros.")); return; }
  c2.append(clChips([...horas].sort((a, b) => a - b).map((m) => [m, mgHora(m)]), (m) => cl.hora === m,
    (m) => { cl.hora = m; pintarReserva(); }));
  if (cl.hora !== null) calcularPlan(t);
}

async function calcularPlan(t) {
  const resumen = tarjeta("Se reservan estas");
  resumen.append(mgCrear("p", "mg-suave", "Revisando cupos..."));
  t.append(resumen);
  const desde = clSumarDias(mgHoy(), 1);
  const plan = [];
  for (const d of [...cl.dias].sort()) {
    // Primera fecha de ese día de la semana con 24 h de anticipación.
    let f = desde;
    while (clDiaSemana(f) !== d || clAntesDe24(f, cl.hora)) f = clSumarDias(f, 1);
    for (let s = 0; s < CL_SEMANAS; s++) plan.push(clSumarDias(f, s * 7));
  }
  plan.sort();
  const filas = [];
  for (const fecha of plan) {
    const motivo = clFranjas.has(fecha) ? clMotivo(fecha, cl.hora, await clAgenda(fecha)) : "CERRADO";
    filas.push({ fecha, inicio: cl.hora, motivo });
  }
  cl.plan = filas;
  pintarResumen(resumen, filas);
}

// Fechas sueltas: se toca un día y luego una hora; se van sumando a la lista.
async function pintarSueltas(c2, t) {
  const fechas = [...clFranjas.keys()].sort().slice(0, CL_DIAS_VISTA);
  c2.append(mgCrear("p", "mg-meta", "Día"));
  c2.append(clChips(fechas.map((f) => [f, mgFecha(f)]), (f) => cl.fecha === f, (f) => { cl.fecha = f; pintarReserva(); }));
  const resumen = tarjeta(cl.sueltas.length ? "Se reservan estas" : null);
  if (cl.fecha) {
    const agenda = await clAgenda(cl.fecha);
    const horas = clHorasDelDia(cl.fecha).map((m) => [m, mgHora(m), clMotivo(cl.fecha, m, agenda)]);
    c2.append(mgCrear("p", "mg-meta", "Hora"));
    const ya = (m) => cl.sueltas.some((s) => s.fecha === cl.fecha && s.inicio === m);
    c2.append(clChips(horas.map(([m, txt, motivo]) => [m, motivo ? `${txt} · ${CL_MOTIVOS[motivo]}` : txt]), ya, (m) => {
      if (ya(m)) cl.sueltas = cl.sueltas.filter((s) => !(s.fecha === cl.fecha && s.inicio === m));
      else if (cl.sueltas.length < CL_MAX) {
        // Dos clases del mismo día no se pueden cruzar.
        const largo = cl.tipo === "bloque" ? 120 : 60;
        cl.sueltas = cl.sueltas.filter((s) => s.fecha !== cl.fecha || s.inicio + largo <= m || m + largo <= s.inicio);
        cl.sueltas.push({ fecha: cl.fecha, inicio: m, motivo: null });
        cl.sueltas.sort((a, b) => (a.fecha + a.inicio).localeCompare(b.fecha + b.inicio));
      }
      pintarReserva();
    }, (m) => Boolean(horas.find((h) => h[0] === m)[2]) && !ya(m)));
  }
  if (cl.sueltas.length) {
    t.append(resumen);
    pintarResumen(resumen, cl.sueltas);
  }
}

function pintarResumen(c, filas) {
  c.replaceChildren(mgCrear("h2", null, "Se reservan estas"));
  const ul = mgCrear("ul", "mg-plan");
  for (const f of filas) {
    const li = mgCrear("li", f.motivo ? "no" : null,
      `${mgFecha(f.fecha)} · ${mgHora(f.inicio)}${f.motivo ? ` · no: ${CL_MOTIVOS[f.motivo] ?? f.motivo}` : ""}`);
    ul.append(li);
  }
  c.append(ul);
  const buenas = filas.filter((f) => !f.motivo);
  c.append(mgCrear("p", "mg-meta", [cl.modalidad === "virtual" ? "Virtual" : "Presencial",
    cl.tipo === "bloque" ? "Bloque de 2 horas" : "Clase de 1 hora", `Para ${elegido.nombre}`].join(" · ")));
  const b = mgCrear("button", "mg-boton", buenas.length === 1 ? "Reservar 1 clase" : `Reservar ${buenas.length} clases`);
  b.disabled = !buenas.length;
  b.addEventListener("click", () => guardar(buenas, b));
  c.append(b);
  c.append(mgCrear("p", "mg-meta", "Tus datos ya están en tu registro: no hay formulario."));
  const m = mgCrear("p", "mg-aviso");
  m.id = "m-reserva";
  m.setAttribute("role", "status");
  c.append(m);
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

async function guardar(clases, boton) {
  boton.disabled = true;
  const m = $("m-reserva");
  m.textContent = "Reservando...";
  try {
    const { ok, datos } = await clLlamarServidor({
      accion: "familia_reservar", estudiante: elegido.id, tipo: cl.tipo, modalidad: cl.modalidad,
      items: clases.map((c) => ({ fecha: c.fecha, inicio: c.inicio })),
    });
    const fallidas = (datos.resultados ?? []).filter((r) => !r.ok);
    if (!ok) {
      m.textContent = CL_ERRORES[datos.error] ?? (CL_MOTIVOS[datos.error]
        ? `No se pudo: ${CL_MOTIVOS[datos.error]}. Elige otra hora.` : "No se pudo reservar. Inténtalo otra vez.");
      boton.disabled = false;
      return;
    }
    const hechas = clases.length - fallidas.length;
    const t = $("tab-clases");
    t.replaceChildren();
    const c = tarjeta("¡Listo!", "mg-destacada");
    c.append(mgCrear("p", "mg-grande", hechas === 1 ? "1 clase reservada" : `${hechas} clases reservadas`));
    c.append(mgCrear("p", null, "Te llega la invitación al correo de tu registro."));
    for (const f of fallidas) {
      c.append(mgCrear("p", null, `No se pudo el ${mgFecha(f.fecha)} a las ${mgHora(f.inicio)}: ${CL_MOTIVOS[f.error] ?? "inténtalo otra vez"}.`));
    }
    const v = mgCrear("button", "mg-boton mg-boton-borde", "Ver mis clases");
    v.addEventListener("click", pintarClases);
    c.append(v);
    t.append(c);
  } catch {
    m.textContent = "No se pudo. Revisa la conexión e inténtalo otra vez.";
    boton.disabled = false;
  }
}
