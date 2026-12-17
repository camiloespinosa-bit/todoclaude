// Reservas — El Gimnasio del Cerebro.
// Con los datos de Supabase en config.js la página lee la agenda real y guarda las reservas
// (que llegan a Google Calendar). Sin esos datos funciona como prototipo con datos de ejemplo.

const CONFIG = window.CONFIG_RESERVAS ?? {};
const CONECTADO = Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);

// ---------- Configuración (ajustar con el horario real) ----------
const TIPOS = {
  prueba: { nombre: "Clase de prueba gratis", minutos: 30 },
  clase: { nombre: "Clase", minutos: 60 },
  bloque: { nombre: "Bloque", minutos: 120 },
};

// Franjas de atención por día de la semana (0 = domingo), solo para el modo prototipo:
// conectada, la página usa el horario guardado en la base de datos. Minutos desde medianoche.
// De 12 m. a 2 p.m. no hay clases. Lunes a viernes 6–12 y 2–8 p.m.; sábado 8–12 y 2–5.
const HORARIO = {
  1: [[360, 720], [840, 1200]],
  2: [[360, 720], [840, 1200]],
  3: [[360, 720], [840, 1200]],
  4: [[360, 720], [840, 1200]],
  5: [[360, 720], [840, 1200]],
  6: [[480, 720], [840, 1020]],
};

const CUPO_MAXIMO = 5; // estudiantes al mismo tiempo

// Cada grupo es de una sola fase. Debe coincidir con fase_de_programa en la base de datos.
function faseDe(programa) {
  const fases = [
    ["Fase 0 a 2 años", "f0_2"], ["Fase 3 a 5 años", "f3_5"], ["Fase 6 a 10 años", "f6_10"],
    ["Fase 11 a 15 años", "f11_15"], ["Fase Experta", "experta"], ["Adulto Vital", "vital"],
  ];
  return fases.find(([inicio]) => programa.startsWith(inicio))?.[1] ?? null;
}
// Versión de privacidad.html que acepta quien reserva. Cambiarla cuando se publique una nueva.
const POLITICA_VERSION = "2026-10-v2";
const DIAS_A_MOSTRAR = 21;
const ZONA = "America/Bogota";

// ---------- Utilidades de fecha (todo en hora de Bogotá) ----------
function hoyEnBogota() {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date())
    .reduce((acc, x) => ({ ...acc, [x.type]: x.value }), {});
  return { fecha: `${p.year}-${p.month}-${p.day}`, minutos: Number(p.hour) * 60 + Number(p.minute) };
}

function sumarDias(fecha, n) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function diaSemana(fecha) {
  return new Date(`${fecha}T12:00:00Z`).getUTCDay();
}

function formatear(fecha, opciones) {
  return new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", ...opciones }).format(new Date(`${fecha}T12:00:00Z`));
}

function textoHora(minutos) {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  const sufijo = h < 12 ? "a.m." : h === 12 && m === 0 ? "m." : "p.m.";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${sufijo}`;
}

// ---------- Agenda de ejemplo ----------
// Como hay un solo docente, las clases son grupos que empiezan en punto (8:00, 9:00...):
// todos los que reservan esa hora entran al mismo grupo. El primero que reserva define si
// el grupo es presencial o virtual y su fase. Las clases de prueba son 1 a 1, de 30 minutos, y solo
// van en horas sin grupo. Datos de ejemplo, fijos para la misma fecha.
function agendaDelDia(fecha) {
  const grupos = new Map(); // hora en punto -> { modalidad, fase, inscritos }
  const fases = ["f0_2", "f3_5", "f6_10", "f11_15", "experta", "vital"];
  const pruebas = new Set(); // inicio de cada clase de prueba ya reservada
  let semilla = [...fecha].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) >>> 0;
  for (let h = 480; h < 1200; h += 60) {
    semilla = (semilla * 1103515245 + 12345) >>> 0;
    const dado = semilla % 20;
    if (dado < 6) grupos.set(h, { modalidad: dado % 2 ? "virtual" : "presencial", fase: fases[(semilla >>> 4) % 6], inscritos: 1 + ((semilla >>> 8) % 5) });
    else if (dado < 8) pruebas.add(h + (dado % 2) * 30);
  }
  return { grupos, pruebas };
}

const NOMBRE_MODALIDAD = { presencial: "presencial", virtual: "virtual" };

// Devuelve las horas de inicio para el tipo, la modalidad y la fase elegidos.
// Cada opción: { minutos, disponible, detalle }.
// Las clases se reservan con 24 horas de anticipación, presenciales y virtuales (la base de
// datos también lo revisa).
// Administración y docentes no tienen esa regla (migración 034): ver revisarEquipo().
function antesDe24Horas(fecha, minutos) {
  if (TOKEN_EQUIPO) return false;
  const { fecha: hoy, minutos: ahora } = hoyEnBogota();
  const manana = sumarDias(hoy, 1);
  return fecha < manana || (fecha === manana && minutos < ahora);
}

function horasDisponibles(fecha, tipo, modalidad, fase, { grupos, pruebas }) {
  const franjas = franjasDe(fecha);
  const ahora = hoyEnBogota();
  const minutosClase = TIPOS[tipo].minutos;
  const opciones = [];

  for (const [inicio, fin] of franjas) {
    const paso = tipo === "prueba" ? 30 : 60;
    // Las clases empiezan en punto y la de prueba en punto o a la media, aunque la franja
    // empiece a las y media (por ejemplo, el viernes desde las 4:30 p.m.).
    for (let m = Math.ceil(inicio / paso) * paso; m + minutosClase <= fin; m += paso) {
      if (fecha === ahora.fecha && m <= ahora.minutos) continue;
      if (antesDe24Horas(fecha, m)) {
        opciones.push({ minutos: m, disponible: false, detalle: "Con 24 h de anticipación" });
        continue;
      }

      if (tipo === "prueba") {
        const hora = m - (m % 60);
        if (!grupos.has(hora) && !pruebas.has(m)) opciones.push({ minutos: m, disponible: true, detalle: "Disponible" });
        continue;
      }

      let quedan = CUPO_MAXIMO;
      let hayGrupo = false;
      let bloqueo = null;
      for (let h = m; h < m + minutosClase; h += 60) {
        if (pruebas.has(h) || pruebas.has(h + 30)) { bloqueo = "oculta"; break; }
        const g = grupos.get(h);
        if (!g) continue;
        hayGrupo = true;
        if (g.modalidad !== modalidad) { bloqueo = `Grupo ${NOMBRE_MODALIDAD[g.modalidad]}`; break; }
        if (g.fase !== fase) { bloqueo = "Grupo de otra fase"; break; }
        if (g.inscritos >= CUPO_MAXIMO) { bloqueo = "Lleno"; break; }
        quedan = Math.min(quedan, CUPO_MAXIMO - g.inscritos);
      }
      if (bloqueo === "oculta") continue;
      if (bloqueo) { opciones.push({ minutos: m, disponible: false, detalle: bloqueo }); continue; }
      const cupos = quedan === 1 ? "queda 1 cupo" : `quedan ${quedan} cupos`;
      opciones.push({ minutos: m, disponible: true, detalle: hayGrupo ? `Grupo ${NOMBRE_MODALIDAD[modalidad]}, ${cupos}` : `Grupo nuevo, ${cupos}` });
    }
  }
  return opciones;
}

// ---------- Datos reales (Supabase) ----------
let franjasPorFecha = new Map(); // fecha -> [[inicio, fin], ...]

async function llamar(ruta, cuerpo, token = null) {
  const cabeceras = { apikey: CONFIG.supabaseAnonKey, "Content-Type": "application/json" };
  // Las llaves antiguas (JWT, empiezan por "eyJ") también van en Authorization.
  if (CONFIG.supabaseAnonKey.startsWith("eyJ")) cabeceras.Authorization = `Bearer ${CONFIG.supabaseAnonKey}`;
  if (token) cabeceras.Authorization = `Bearer ${token}`;
  const r = await fetch(`${CONFIG.supabaseUrl}${ruta}`, { method: "POST", headers: cabeceras, body: JSON.stringify(cuerpo) });
  const datos = await r.json().catch(() => null);
  if (!r.ok) throw new Error(datos?.error ?? datos?.message ?? `HTTP_${r.status}`);
  return datos;
}

function franjasDe(fecha) {
  return CONECTADO ? franjasPorFecha.get(fecha) ?? [] : HORARIO[diaSemana(fecha)] ?? [];
}

async function cargarFranjas(desde, hasta) {
  const filas = await llamar("/rest/v1/rpc/dias_abiertos", { p_desde: desde, p_hasta: hasta });
  franjasPorFecha = new Map();
  for (const { fecha, inicio, fin } of filas) {
    if (!franjasPorFecha.has(fecha)) franjasPorFecha.set(fecha, []);
    franjasPorFecha.get(fecha).push([inicio, fin]);
  }
}

async function cargarAgenda(fecha) {
  if (!CONECTADO) return agendaDelDia(fecha);
  const filas = await llamar("/rest/v1/rpc/agenda_publica", { p_fecha: fecha });
  const grupos = new Map();
  const pruebas = new Set();
  for (const f of filas) {
    if (f.clase === "grupo") grupos.set(f.inicio, { modalidad: f.modalidad, fase: f.fase, inscritos: f.ocupados });
    else pruebas.add(f.inicio);
  }
  return { grupos, pruebas };
}

// ---------- Pantalla de inicio ----------
// Se muestra una vez por visita. Con movimiento reducido se quita de inmediato.
(function pantallaInicio() {
  const inicio = document.querySelector("[data-inicio]");
  if (!inicio) return;
  let yaVista = false;
  try { yaVista = sessionStorage.getItem("inicio-visto") === "1"; } catch {}
  const reducir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (yaVista || reducir) { inicio.remove(); return; }
  try { sessionStorage.setItem("inicio-visto", "1"); } catch {}
  setTimeout(() => {
    inicio.setAttribute("data-saliendo", "");
    inicio.addEventListener("transitionend", () => inicio.remove(), { once: true });
  }, 1800);
})();

// ---------- Formulario ----------
const form = document.getElementById("form-reserva");
const contDias = document.getElementById("dias");
const contHoras = document.getElementById("horas");
const seleccion = document.getElementById("seleccion");
const mensaje = document.getElementById("mensaje");
const seccionListo = document.getElementById("listo");
const btnReservar = document.getElementById("btn-reservar");
const campoPersonas = document.querySelector("[data-solo-prueba]");

const campoFase = document.getElementById("fase");
const opcionesModo = document.getElementById("modo");
const bloqueFijo = document.getElementById("bloque-fijo");
const bloqueUna = document.getElementById("bloque-una");
const contSemana = document.getElementById("dias-semana");
const contHorasFijas = document.getElementById("horas-fijas");
const listaPlan = document.getElementById("plan");

const SEMANAS_REPETIR = 4;
const MAX_CLASES = 20; // las que acepta el servidor en una reserva
const MAX_DIAS_SEMANA = 5; // 5 días x 4 semanas = 20 clases
const DIAS_SEMANA = [[1, "Lun"], [2, "Mar"], [3, "Mié"], [4, "Jue"], [5, "Vie"], [6, "Sáb"]];

// Dos formas de reservar:
//   "fijo": días de la semana + una hora, durante 4 semanas (lo normal para los estudiantes).
//   "una": fechas sueltas, cada clase con su día y su hora del calendario. La clase de prueba
//   siempre va así y es una sola.
// fecha es el día que se está viendo en el calendario; sueltas, las clases elegidas.
const estado = { tipo: null, modalidad: null, programa: null, modo: "fijo", fecha: null, sueltas: [], dias: new Set(), horaFija: null };
let plan = [];

const clave = (x) => `${x.fecha} ${x.hora}`;
const ordenar = (lista) => lista.sort((a, b) => clave(a).localeCompare(clave(b)));
const textoFecha = (x) => `${formatear(x.fecha, { weekday: "short", day: "numeric", month: "short" }).replace(",", "")} · ${textoHora(x.hora)}`;
const fechaLarga = (fecha) => formatear(fecha, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");

function marcar(contenedor, elegido) {
  for (const b of contenedor.querySelectorAll("button")) b.setAttribute("aria-checked", String(b === elegido));
}

const modoActual = () => (estado.tipo === "prueba" ? "una" : estado.modo);

// Lo que se va a reservar, sin repetidos.
function clasesAReservar() {
  if (modoActual() === "una") return ordenar([...estado.sueltas]);
  const lista = plan.flatMap((p) => (p.estado === "ok" ? [p] : p.estado === "cerrado" && p.cambio ? [p.cambio] : []));
  const vistas = new Set();
  return ordenar(lista.filter((x) => !vistas.has(clave(x)) && vistas.add(clave(x))).map(({ fecha, hora }) => ({ fecha, hora })));
}

function actualizarResumen() {
  const partes = [];
  if (estado.tipo) partes.push(`${TIPOS[estado.tipo].nombre} (${TIPOS[estado.tipo].minutos} min)`);
  if (estado.modalidad) partes.push(estado.modalidad === "virtual" ? "Virtual" : "Presencial");
  if (estado.programa) partes.push(estado.programa);
  const clases = clasesAReservar();
  if (clases.length === 1) {
    partes.push(formatear(clases[0].fecha, { weekday: "long", day: "numeric", month: "long" }), textoHora(clases[0].hora));
  } else if (clases.length > 1) {
    partes.push(`${clases.length} clases`);
  }
  seleccion.textContent = partes.length ? partes.join(" · ") : "Elige tipo de clase, modalidad, fase, día y hora.";
  btnReservar.textContent = clases.length > 1 ? `Reservar ${clases.length} clases` : "Reservar";
}

// Cambiar tipo, modalidad o fase cambia qué horas sirven.
function refrescarPaso3() {
  const prueba = estado.tipo === "prueba";
  opcionesModo.hidden = prueba;
  bloqueFijo.hidden = modoActual() !== "fijo";
  bloqueUna.hidden = modoActual() !== "una";
  if (modoActual() === "fijo") {
    pintarHorasFijas();
    calcularPlan();
  } else {
    pintarHoras();
  }
  actualizarResumen();
}

for (const grupo of document.querySelectorAll("[data-grupo]")) {
  grupo.addEventListener("click", (e) => {
    const boton = e.target.closest("button");
    if (!boton) return;
    estado[grupo.dataset.grupo] = boton.dataset.valor;
    marcar(grupo, boton);
    campoPersonas.hidden = estado.tipo !== "prueba";
    reiniciarSueltas();
    refrescarPaso3();
  });
}

campoFase.addEventListener("change", () => {
  estado.programa = campoFase.value || null;
  reiniciarSueltas();
  refrescarPaso3();
});

opcionesModo.addEventListener("click", (e) => {
  const boton = e.target.closest("button");
  if (!boton) return;
  estado.modo = boton.dataset.modo;
  marcar(opcionesModo, boton);
  mensaje.textContent = "";
  refrescarPaso3();
});

// ---------- Fechas sueltas ----------
const contSueltas = document.getElementById("sueltas");
const listaSueltas = document.getElementById("lista-sueltas");

// Cambiar tipo, modalidad o fase cambia qué horas sirven: se empieza de nuevo.
function reiniciarSueltas() {
  estado.sueltas = [];
  pintarSueltas();
}

const seCruzan = (a, b) => a.fecha === b.fecha
  && a.hora < b.hora + TIPOS[estado.tipo].minutos && b.hora < a.hora + TIPOS[estado.tipo].minutos;

function alternarSuelta(fecha, hora) {
  mensaje.textContent = "";
  const ya = estado.sueltas.findIndex((x) => x.fecha === fecha && x.hora === hora);
  if (ya >= 0) {
    estado.sueltas.splice(ya, 1);
  } else if (estado.tipo === "prueba") {
    estado.sueltas = [{ fecha, hora }];
  } else if (estado.sueltas.length >= MAX_CLASES) {
    mensaje.textContent = `Puedes reservar hasta ${MAX_CLASES} clases de una vez. Quita una para agregar otra.`;
    return;
  } else if (estado.sueltas.some((x) => seCruzan(x, { fecha, hora }))) {
    mensaje.textContent = "Esa hora se cruza con otra de tus clases de ese día.";
    return;
  } else {
    estado.sueltas.push({ fecha, hora });
  }
  for (const b of contHoras.querySelectorAll(".hora")) {
    b.setAttribute("aria-pressed", String(estado.sueltas.some((x) => x.fecha === estado.fecha && x.hora === Number(b.dataset.hora))));
  }
  pintarSueltas();
}

function pintarSueltas() {
  listaSueltas.replaceChildren();
  contSueltas.hidden = !estado.sueltas.length;
  document.getElementById("ayuda-sueltas").hidden = estado.tipo === "prueba";
  for (const x of ordenar([...estado.sueltas])) {
    const li = document.createElement("li");
    li.className = "elegida";
    const texto = document.createElement("span");
    texto.textContent = textoFecha(x);
    const quitar = document.createElement("button");
    quitar.type = "button";
    quitar.textContent = "×";
    quitar.setAttribute("aria-label", `Quitar ${textoFecha(x)}`);
    quitar.addEventListener("click", () => {
      estado.sueltas = estado.sueltas.filter((y) => clave(y) !== clave(x));
      pintarSueltas();
      if (x.fecha === estado.fecha) pintarHoras();
    });
    li.append(texto, quitar);
    listaSueltas.append(li);
  }
  actualizarResumen();
}

function pintarDias() {
  const { fecha: hoy } = hoyEnBogota();
  for (let i = 0; i < DIAS_A_MOSTRAR; i++) {
    const fecha = sumarDias(hoy, i);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dia";
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", "false");
    btn.setAttribute("aria-label", formatear(fecha, { weekday: "long", day: "numeric", month: "long" }));
    btn.disabled = !franjasDe(fecha).length;
    btn.innerHTML = `
      <span class="dia-semana">${i === 0 ? "Hoy" : formatear(fecha, { weekday: "short" })}</span>
      <span class="dia-num">${formatear(fecha, { day: "numeric" })}</span>
      <span class="dia-mes">${formatear(fecha, { month: "short" })}</span>`;
    btn.addEventListener("click", () => {
      estado.fecha = fecha;
      marcar(contDias, btn);
      pintarHoras();
    });
    contDias.append(btn);
  }
}

let consulta = 0; // evita pintar una respuesta vieja si cambian de día rápido

async function pintarHoras() {
  const mia = ++consulta;
  contHoras.replaceChildren();
  const falta = !estado.tipo || !estado.modalidad || !estado.programa ? "Primero elige el tipo de clase, la modalidad y la fase."
    : !estado.fecha ? "Elige un día para ver las horas libres." : null;
  if (falta) {
    contHoras.innerHTML = `<p class="horas__vacio">${falta}</p>`;
    return;
  }
  contHoras.innerHTML = `<p class="horas__vacio">Buscando horas libres…</p>`;
  let agenda;
  try {
    agenda = await cargarAgenda(estado.fecha);
  } catch {
    if (mia === consulta) contHoras.innerHTML = `<p class="horas__vacio">No pudimos cargar las horas. Revisa tu conexión e intenta de nuevo.</p>`;
    return;
  }
  if (mia !== consulta) return;
  contHoras.replaceChildren();
  const opciones = horasDisponibles(estado.fecha, estado.tipo, estado.modalidad, faseDe(estado.programa), agenda);
  if (!opciones.some((o) => o.disponible)) {
    contHoras.innerHTML = `<p class="horas__vacio">No quedan horas libres ese día para esta opción. Prueba otro día.</p>`;
    return;
  }
  const fecha = estado.fecha;
  for (const { minutos: m, disponible, detalle } of opciones) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "hora";
    btn.dataset.hora = String(m);
    btn.setAttribute("aria-pressed", String(estado.sueltas.some((x) => x.fecha === fecha && x.hora === m)));
    btn.disabled = !disponible;
    btn.innerHTML = `${textoHora(m)}<small>${detalle}</small>`;
    btn.addEventListener("click", () => alternarSuelta(fecha, m));
    contHoras.append(btn);
  }
}

// ---------- Clases fijas cada semana ----------
// Horas en las que empieza una clase de este tipo ese día de la semana: las de todas sus
// fechas próximas, para que un día cerrado o unas horas bloqueadas en una sola semana no
// quiten la hora de las demás (el plan muestra qué semanas no se pueden).
function horasDelHorario(dia) {
  const { fecha: hoy } = hoyEnBogota();
  const paso = 60;
  const minutos = TIPOS[estado.tipo].minutos;
  const horas = new Set();
  for (let i = 0; i < DIAS_A_MOSTRAR + 7 * SEMANAS_REPETIR; i++) {
    const fecha = sumarDias(hoy, i);
    if (diaSemana(fecha) !== dia) continue;
    for (const [inicio, fin] of franjasDe(fecha)) {
      for (let m = Math.ceil(inicio / paso) * paso; m + minutos <= fin; m += paso) horas.add(m);
    }
  }
  return [...horas].sort((a, b) => a - b);
}

(function pintarSemana() {
  for (const [dia, nombre] of DIAS_SEMANA) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "dia";
    btn.textContent = nombre;
    btn.setAttribute("aria-pressed", "false");
    btn.addEventListener("click", () => {
      mensaje.textContent = "";
      if (estado.dias.has(dia)) {
        estado.dias.delete(dia);
      } else if (estado.dias.size >= MAX_DIAS_SEMANA) {
        mensaje.textContent = `Puedes elegir hasta ${MAX_DIAS_SEMANA} días por semana. Para más, haz otra reserva.`;
        return;
      } else {
        estado.dias.add(dia);
      }
      btn.setAttribute("aria-pressed", String(estado.dias.has(dia)));
      pintarHorasFijas();
      calcularPlan();
    });
    contSemana.append(btn);
  }
})();

function pintarHorasFijas() {
  contHorasFijas.replaceChildren();
  const falta = !estado.tipo || !estado.modalidad || !estado.programa ? "Primero elige el tipo de clase, la modalidad y la fase."
    : !estado.dias.size ? "Elige uno o varios días de la semana." : null;
  if (falta) {
    estado.horaFija = null;
    contHorasFijas.innerHTML = `<p class="horas__vacio">${falta}</p>`;
    return;
  }
  // Solo las horas que existen en todos los días elegidos.
  const listas = [...estado.dias].map(horasDelHorario);
  const comunes = listas.reduce((a, b) => a.filter((m) => b.includes(m)));
  if (!comunes.includes(estado.horaFija)) estado.horaFija = null;
  if (!comunes.length) {
    contHorasFijas.innerHTML = `<p class="horas__vacio">Esos días no tienen una hora en común. Elige otra combinación de días o reserva cada día por separado.</p>`;
    return;
  }
  for (const m of comunes) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "hora";
    btn.textContent = textoHora(m);
    btn.setAttribute("aria-pressed", String(m === estado.horaFija));
    btn.addEventListener("click", () => {
      estado.horaFija = m;
      for (const b of contHorasFijas.querySelectorAll(".hora")) b.setAttribute("aria-pressed", String(b === btn));
      calcularPlan();
    });
    contHorasFijas.append(btn);
  }
}

// La primera clase de cada día elegido: la próxima fecha con ese día de la semana, desde
// hoy si la hora todavía no ha pasado.
// La primera clase de cada día elegido: la próxima fecha con ese día de la semana que todavía
// se puede reservar (con 24 horas de anticipación).
function primerasClases() {
  const { fecha: hoy } = hoyEnBogota();
  return [...estado.dias].map((dia) => {
    for (let i = 0; i < 14; i++) {
      const fecha = sumarDias(hoy, i);
      if (diaSemana(fecha) === dia && !antesDe24Horas(fecha, estado.horaFija)) return { fecha, hora: estado.horaFija };
    }
    return { fecha: sumarDias(hoy, 7), hora: estado.horaFija };
  });
}

// Cada día elegido se repite 4 semanas. Si una fecha está cerrada (por ejemplo, un lunes
// festivo), se ofrece el siguiente día abierto de esa semana, a la misma hora si se puede.
let calculo = 0;

async function calcularPlan() {
  const mio = ++calculo;
  plan = [];
  if (modoActual() !== "fijo" || !estado.dias.size || estado.horaFija === null) {
    pintarPlan();
    actualizarResumen();
    return;
  }
  listaPlan.innerHTML = `<li class="plan__no">Revisando las próximas semanas…</li>`;
  const tipo = estado.tipo, modalidad = estado.modalidad, fase = faseDe(estado.programa);
  const agendas = new Map();
  const agendaDe = (fecha) => {
    if (!agendas.has(fecha)) agendas.set(fecha, cargarAgenda(fecha));
    return agendas.get(fecha);
  };
  const nuevo = [];
  try {
    for (const x of primerasClases()) {
      for (let k = 0; k < SEMANAS_REPETIR; k++) {
        const fecha = sumarDias(x.fecha, 7 * k);
        const item = { fecha, hora: x.hora };
        if (!franjasDe(fecha).length) {
          item.estado = "cerrado";
          item.alternativa = await buscarAlternativa(fecha, agendaDe, tipo, modalidad, fase);
          item.cambio = item.alternativa?.opciones.includes(x.hora) ? { fecha: item.alternativa.fecha, hora: x.hora } : null;
        } else {
          const opcion = horasDisponibles(fecha, tipo, modalidad, fase, await agendaDe(fecha)).find((o) => o.minutos === x.hora);
          item.estado = opcion?.disponible ? "ok" : "no";
          item.motivo = opcion ? opcion.detalle : "Fuera del horario";
        }
        nuevo.push(item);
      }
    }
  } catch {
    if (mio === calculo) listaPlan.innerHTML = `<li class="plan__no">No pudimos revisar las próximas semanas. Revisa tu conexión e intenta de nuevo.</li>`;
    return;
  }
  if (mio !== calculo) return;
  plan = ordenar(nuevo);
  // Si el reemplazo propuesto ya es otra clase del plan, no se propone dos veces.
  const yaEnPlan = new Set(plan.filter((o) => o.estado === "ok").map(clave));
  for (const p of plan) if (p.cambio && yaEnPlan.has(clave(p.cambio))) p.cambio = null;
  pintarPlan();
  actualizarResumen();
}

async function buscarAlternativa(fecha, agendaDe, tipo, modalidad, fase) {
  for (let d = 1; d < 7; d++) {
    const otra = sumarDias(fecha, d);
    if (!franjasDe(otra).length) continue;
    const opciones = horasDisponibles(otra, tipo, modalidad, fase, await agendaDe(otra))
      .filter((o) => o.disponible).map((o) => o.minutos);
    return opciones.length ? { fecha: otra, opciones } : null;
  }
  return null;
}

function pintarPlan() {
  listaPlan.replaceChildren();
  if (!plan.length) return;
  const titulo = document.createElement("li");
  titulo.className = "plan__titulo";
  titulo.textContent = "Tus clases de las próximas 4 semanas:";
  listaPlan.append(titulo);
  for (const p of plan) {
    const li = document.createElement("li");
    if (p.estado === "ok") {
      li.textContent = `✓ ${textoFecha(p)}`;
    } else if (p.estado === "no") {
      li.className = "plan__no";
      li.textContent = `✗ ${textoFecha(p)}: ${p.motivo.toLowerCase()}. No se reserva.`;
    } else if (!p.alternativa) {
      li.className = "plan__no";
      li.textContent = `✗ ${textoFecha(p)}: ese día es festivo o está cerrado, y no hay otra hora libre esa semana.`;
    } else {
      li.className = "plan__cerrado";
      const pregunta = document.createElement("strong");
      pregunta.textContent = `Ojo: el ${fechaLarga(p.fecha)} es festivo o está cerrado. ¿Quieres reemplazar esa clase?`;
      li.append(pregunta);
      const etiqueta = document.createElement("label");
      etiqueta.append("Reemplazar por:");
      const lista = document.createElement("select");
      // Sin las horas que ya están en el plan ese día.
      const yaEnPlan = new Set(plan.filter((o) => o.estado === "ok").map(clave));
      for (const m of p.alternativa.opciones.filter((m) => !yaEnPlan.has(clave({ fecha: p.alternativa.fecha, hora: m })))) {
        lista.add(new Option(textoFecha({ fecha: p.alternativa.fecha, hora: m }), String(m), false, p.cambio?.hora === m));
      }
      lista.add(new Option("No, no reservar esa semana", "", false, !p.cambio));
      lista.addEventListener("change", () => {
        p.cambio = lista.value ? { fecha: p.alternativa.fecha, hora: Number(lista.value) } : null;
        actualizarTotal();
        actualizarResumen();
      });
      etiqueta.append(lista);
      li.append(etiqueta);
    }
    listaPlan.append(li);
  }
  const total = document.createElement("li");
  total.className = "plan__total";
  listaPlan.append(total);
  actualizarTotal();
}

function actualizarTotal() {
  const total = listaPlan.querySelector(".plan__total");
  if (!total) return;
  const n = clasesAReservar().length;
  total.textContent = n === 1 ? "Se reservará 1 clase." : `Se reservarán ${n} clases.`;
}

// Enlace "Agregar a Google Calendar" con la plantilla pública de eventos de Google.
function enlaceCalendario(datos, clase) {
  const tipo = TIPOS[estado.tipo];
  const aTexto = (min) => `${clase.fecha.replaceAll("-", "")}T${String(Math.floor(min / 60)).padStart(2, "0")}${String(min % 60).padStart(2, "0")}00`;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `${tipo.nombre} — El Gimnasio del Cerebro`,
    dates: `${aTexto(clase.hora)}/${aTexto(clase.hora + tipo.minutos)}`,
    ctz: ZONA,
    details: `${datos.programa}. Modalidad: ${estado.modalidad}.`,
    location: estado.modalidad === "presencial" ? "Rionegro, Antioquia" : "Google Meet",
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

const ERRORES = {
  HORA_OCUPADA: "Esa hora se acaba de ocupar. Elige otra.",
  OTRA_MODALIDAD: "Esa hora ya tiene un grupo de la otra modalidad. Elige otra hora.",
  OTRA_FASE: "Esa hora ya tiene un grupo de otra fase. Elige otra hora.",
  PROGRAMA_INVALIDO: "Elige la fase del estudiante.",
  SIN_CUPO: "Ese grupo se acaba de llenar. Elige otra hora.",
  YA_RESERVADO: "Ya tienes una reserva en esa hora con este correo.",
  HORA_PASADA: "Esa hora ya pasó. Elige otra.",
  ANTICIPACION_24H: "Las clases se reservan con 24 horas de anticipación. Elige otra hora.",
  FUERA_DE_HORARIO: "Esa hora está fuera del horario de atención.",
  PERSONAS_INVALIDAS: "Revisa el número de personas (de 1 a 5).",
  AUTORIZACION_REQUERIDA: "Para reservar debes autorizar el tratamiento de tus datos.",
  DEMASIADAS_CLASES: "Son demasiadas clases de una vez. Quita algunas e intenta de nuevo.",
};
const ERRORES_DE_AGENDA = ["HORA_OCUPADA", "OTRA_MODALIDAD", "OTRA_FASE", "SIN_CUPO", "HORA_PASADA", "FUERA_DE_HORARIO", "ANTICIPACION_24H"];

// Motivo corto para la lista de clases que no se pudieron reservar.
const MOTIVOS = {
  HORA_OCUPADA: "esa hora ya está ocupada",
  OTRA_MODALIDAD: "hay un grupo de la otra modalidad",
  OTRA_FASE: "hay un grupo de otra fase",
  SIN_CUPO: "el grupo está lleno",
  YA_RESERVADO: "ya tenías esa reserva",
  HORA_PASADA: "esa hora ya pasó",
  ANTICIPACION_24H: "falta menos de 24 horas",
  FUERA_DE_HORARIO: "día cerrado o fuera del horario",
};

async function guardarReserva(datos, clases) {
  if (!CONECTADO) return { ok: true, calendario: false, prototipo: true };
  return llamar("/functions/v1/reservar", {
    tipo: estado.tipo,
    modalidad: estado.modalidad,
    items: clases.map((c) => ({ fecha: c.fecha, inicio: c.hora })),
    nombre: datos.nombre,
    telefono: datos.telefono,
    correo: datos.correo,
    programa: datos.programa,
    personas: estado.tipo === "prueba" ? Number(datos.personas) : 1,
    acepta_whatsapp: datos.whatsapp === "on",
    politica_version: datos.autoriza_datos === "on" ? POLITICA_VERSION : "",
    sitio_web: datos.sitio_web,
  }, TOKEN_EQUIPO);
}

function llenarLista(ul, textos) {
  ul.replaceChildren(...textos.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  mensaje.textContent = "";
  const clases = clasesAReservar();
  if (!estado.tipo || !estado.modalidad || !estado.programa || !clases.length) {
    mensaje.textContent = "Te falta elegir tipo de clase, modalidad, fase, día u hora.";
    return;
  }
  if (!form.checkValidity()) {
    mensaje.textContent = "Revisa tus datos: nombre, WhatsApp, correo y la autorización de datos son obligatorios.";
    form.reportValidity();
    return;
  }
  const datos = Object.fromEntries(new FormData(form));
  const textoBoton = btnReservar.textContent;
  btnReservar.disabled = true;
  btnReservar.textContent = "Reservando…";
  let resultado;
  try {
    resultado = await guardarReserva(datos, clases);
  } catch (error) {
    mensaje.textContent = ERRORES[error.message] ?? "No pudimos guardar la reserva. Intenta de nuevo o escríbenos por WhatsApp.";
    if (ERRORES_DE_AGENDA.includes(error.message)) refrescarPaso3();
    btnReservar.disabled = false;
    btnReservar.textContent = textoBoton;
    return;
  }
  btnReservar.disabled = false;
  btnReservar.textContent = textoBoton;

  const resultados = (resultado.resultados ?? clases.map((c) => ({ fecha: c.fecha, inicio: c.hora, ok: true })))
    .map((r) => ({ fecha: r.fecha, hora: Number(r.inicio), ok: r.ok, error: r.error }));
  const hechas = resultados.filter((r) => r.ok);
  const fallidas = resultados.filter((r) => !r.ok);
  const virtual = estado.modalidad === "virtual";
  const una = hechas.length === 1;

  document.getElementById("listo-titulo").textContent = estado.tipo === "prueba" ? "¡Tu clase de prueba gratis quedó reservada!"
    : una ? "¡Tu clase quedó reservada!" : `¡Quedaron reservadas tus ${hechas.length} clases!`;
  const resumenTipo = seleccion.textContent.split(" · ").slice(0, 3).join(" · ");
  document.getElementById("listo-detalle").textContent = una
    ? `${resumenTipo} · ${formatear(hechas[0].fecha, { weekday: "long", day: "numeric", month: "long" })} · ${textoHora(hechas[0].hora)}. ${datos.nombre.trim()}, te escribiremos al WhatsApp ${datos.telefono}.`
    : `${resumenTipo}. ${datos.nombre.trim()}, te escribiremos al WhatsApp ${datos.telefono}.`;
  const lista = document.getElementById("listo-lista");
  lista.hidden = una;
  if (!una) llenarLista(lista, hechas.map(textoFecha));
  const cajaFallidas = document.getElementById("listo-fallidas");
  cajaFallidas.hidden = !fallidas.length;
  llenarLista(document.getElementById("listo-fallidas-lista"), fallidas.map((f) => `${textoFecha(f)}: ${MOTIVOS[f.error] ?? "no se pudo reservar"}`));

  const nota = document.getElementById("listo-nota");
  const meet = document.getElementById("btn-meet");
  const calendario = document.getElementById("btn-calendario");
  if (resultado.calendario) {
    nota.textContent = una
      ? `Te enviamos la invitación de Google Calendar a ${datos.correo}.${virtual ? " Ahí está el enlace de Google Meet." : ""}`
      : `Te enviamos una invitación de Google Calendar por cada clase a ${datos.correo}.${virtual ? " Cada una tiene su enlace de Google Meet." : ""}`;
    calendario.hidden = true;
  } else {
    nota.textContent = resultado.prototipo ? "" : "Tus cupos quedaron guardados. Las invitaciones de calendario te llegarán en un rato.";
    calendario.hidden = !una;
    if (una) calendario.href = enlaceCalendario(datos, hechas[0]);
  }
  if (una && resultado.meet) {
    meet.href = resultado.meet;
    meet.hidden = false;
  }
  form.hidden = true;
  seccionListo.hidden = false;
  window.scrollTo({ top: 0, behavior: "smooth" });
});

document.getElementById("btn-otra").addEventListener("click", () => location.reload());

// Si en este navegador Cami (administración) o un docente entró al Panel administrativo con
// Google, esta página lo reconoce y deja reservar para hoy mismo, sin las 24 horas. El servidor
// vuelve a revisar que la cuenta sea del equipo antes de saltarse la regla.
let TOKEN_EQUIPO = null;
const CLAVE_SESION = "mi-gimnasio-sesion";

async function revisarEquipo() {
  let sesion = null;
  try { sesion = JSON.parse(localStorage.getItem(CLAVE_SESION) ?? "null"); } catch { /* nada */ }
  if (!sesion?.access_token) return;
  const rol = async (token) => {
    const r = await fetch(`${CONFIG.supabaseUrl}/rest/v1/rpc/mi_cuenta`, {
      method: "POST",
      headers: { apikey: CONFIG.supabaseAnonKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
    }).catch(() => null);
    return r?.ok ? (await r.json())?.rol ?? null : r?.status === 401 ? "vencida" : null;
  };
  let r = await rol(sesion.access_token);
  if (r === "vencida" && sesion.refresh_token) {
    // La sesión dura una hora: se renueva igual que en la app y el panel.
    const n = await fetch(`${CONFIG.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: CONFIG.supabaseAnonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: sesion.refresh_token }),
    }).catch(() => null);
    if (n?.ok) {
      const d = await n.json();
      sesion = { access_token: d.access_token, refresh_token: d.refresh_token };
      try { localStorage.setItem(CLAVE_SESION, JSON.stringify(sesion)); } catch { /* nada */ }
      r = await rol(sesion.access_token);
    }
  }
  if (r !== "admin" && r !== "docente") return;
  TOKEN_EQUIPO = sesion.access_token;
  const aviso = document.createElement("p");
  aviso.className = "aviso-equipo";
  aviso.textContent = "Modo equipo: puedes reservar para hoy mismo, sin las 24 horas de anticipación.";
  document.getElementById("form-reserva").before(aviso);
}

(async function iniciar() {
  if (CONECTADO) {
    document.querySelector(".aviso-prototipo")?.remove();
    await revisarEquipo().catch(() => {});
    const { fecha: hoy } = hoyEnBogota();
    try {
      // Hasta 4 semanas después del último día que se puede elegir, para repetir clases.
      await cargarFranjas(hoy, sumarDias(hoy, DIAS_A_MOSTRAR + 7 * SEMANAS_REPETIR));
    } catch {
      mensaje.textContent = "No pudimos cargar el horario. Recarga la página o escríbenos por WhatsApp.";
    }
  }
  pintarDias();
  refrescarPaso3();
})();
