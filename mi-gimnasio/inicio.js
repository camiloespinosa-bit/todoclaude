// Panel administrativo, pestaña "Inicio" (rediseño aprobado por Cami el 22 dic 2026). Solo administración.
// Lo de hoy y lo que necesita atención: clases de hoy (pm_agenda), registros nuevos (panel.js),
// sugerencias de los profes (carpetas.js) y los niños a los que les falta algo (ninos.js).
// No usa funciones nuevas de la base. Todo se pinta como texto.

// Idea "Por revisar" (22 dic): planes de línea base listos para aprobar y familias sin autorización.
// Para quitarla, pon false.
const IN_POR_REVISAR = true;

function inEl(id) { return document.getElementById(id); }

function inSaludo() {
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: MG_ZONA, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  inEl("in-saludo").textContent = hora < 12 ? "Buenos días" : hora < 19 ? "Buenas tardes" : "Buenas noches";
  const fecha = new Intl.DateTimeFormat("es-CO", { timeZone: MG_ZONA, weekday: "long", day: "numeric", month: "long" }).format(new Date());
  inEl("in-fecha").textContent = fecha.charAt(0).toUpperCase() + fecha.slice(1);
}

async function inClasesHoy() {
  const caja = inEl("in-clases");
  caja.replaceChildren(mgCrear("p", "mg-suave", "Cargando…"));
  let sesiones = [];
  try { sesiones = (await mgRpc("pm_agenda", { p_desde: mgHoy(), p_hasta: mgHoy() })) ?? []; }
  catch (e) { caja.replaceChildren(mgCrear("p", "mg-aviso", e.message)); inEl("in-n-clases").textContent = "–"; return; }
  // Quien está desactivado no sale como pendiente (su historia sigue en la ficha y en Clases).
  sesiones = sesiones
    .map((s) => ({ ...s, asistentes: (s.asistentes ?? []).filter((a) => a.activo !== false) }))
    .filter((s) => s.asistentes.length);
  inEl("in-n-clases").textContent = String(sesiones.length);
  caja.replaceChildren();
  if (!sesiones.length) caja.append(mgCrear("p", "mg-suave", "Hoy no hay clases con reservas."));
  for (const s of sesiones) {
    const f = mgCrear("div", "ad-fila");
    f.append(mgCrear("span", "ad-hora", mgHora(s.inicio)));
    const t = mgCrear("div", "ad-fila-txt");
    // A nombre del niño cuando la reserva ya está unida a su ficha (043); abajo, quién reservó.
    const nombres = s.asistentes.map((a) => (a.nino || a.nombre) + (a.personas > 1 ? ` (+${a.personas - 1})` : "")).join(", ");
    const reservaron = s.asistentes.filter((a) => a.nino && a.nino !== a.nombre).map((a) => a.nombre);
    t.append(mgCrear("strong", null, nombres || (s.clase === "prueba" ? "Clase de prueba" : "Clase")),
      mgCrear("small", null, [reservaron.length ? `Reservó ${reservaron.join(", ")}` : null, s.clase === "prueba" ? "Clase de prueba" : null,
        s.docente || null, s.modalidad === "virtual" ? "virtual" : "presencial"].filter(Boolean).join(" · ")));
    // Familia con varios hijos sin saber de cuál es: un botón por hijo (une también sus clases fijas).
    for (const a of s.asistentes.filter((x) => !x.estudiante_id && (x.opciones ?? []).length > 1)) {
      const g = mgCrear("div", "mg-grupo-botones");
      for (const o of a.opciones) {
        const b = mgCrear("button", "mg-boton mg-boton-chico mg-boton-borde", `Es de ${o.nombre}`);
        b.type = "button";
        b.addEventListener("click", async () => {
          try { await mgRpc("adm_reserva_estudiante", { p_reserva: a.id, p_estudiante: o.id, p_iguales: true }); inClasesHoy(); }
          catch (e) { alertar(e.message); }
        });
        g.append(b);
      }
      t.append(g);
    }
    f.append(t);
    if (!s.docente_id) f.append(mgCrear("span", "mg-etiqueta falta", "Sin profe"));
    else if (s.asistentes.some((a) => !a.estudiante_id && (a.opciones ?? []).length > 1)) f.append(mgCrear("span", "mg-etiqueta falta", "¿Cuál hijo?"));
    else if (s.asistentes.some((a) => !a.estudiante_id)) f.append(mgCrear("span", "mg-etiqueta falta", "Sin ficha"));
    caja.append(f);
  }
}

// Lo pinta ninos.js cada vez que cambian los datos de los niños.
function inPintarNinos() {
  const ninos = nnNinos();
  inEl("in-n-faltan").textContent = String(ninos.filter((x) => x.s.falta).length);
  if (IN_POR_REVISAR) inPorRevisar(ninos);
}

function inPorRevisar(ninos) {
  const card = inEl("in-revisar");
  card.hidden = false;
  const lista = inEl("in-revisar-lista");
  lista.replaceChildren();
  const items = [];
  for (const { e, s } of ninos) {
    if (s.etapa === "plan") items.push(["azul", `Plan de ${e.nombre}`, "Línea base terminada: revisa el plan y apruébalo", "Revisar", e.id]);
  }
  for (const { e, s } of ninos) {
    if (s.app === "falta") items.push(["naranja", `Familia de ${e.nombre}`, "Falta la autorización para ver la app", "Ver ficha", e.id]);
  }
  inEl("n-revisar").textContent = String(items.length);
  if (!items.length) lista.append(mgCrear("p", "mg-suave", "Nada por revisar. ¡Todo al día!"));
  for (const [color, titulo, detalle, boton, id] of items) {
    const f = mgCrear("div", "ad-fila");
    const ic = mgCrear("span", `ad-ic ${color}`);
    ic.innerHTML = color === "azul"
      ? '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M9 12h6M9 16h6"/></svg>'
      : '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20l4-1 11-11-3-3L5 16z"/></svg>';
    const t = mgCrear("div", "ad-fila-txt");
    t.append(mgCrear("strong", null, titulo), mgCrear("small", null, detalle));
    const b = mgCrear("button", `mg-boton mg-boton-chico${color === "azul" ? "" : " mg-boton-borde"}`, boton);
    b.type = "button";
    b.addEventListener("click", () => { irA("ninos"); nnAbrirFicha(id); });
    f.append(ic, t, b);
    lista.append(f);
  }
}

async function inCargar() {
  inSaludo();
  await Promise.all([inClasesHoy(), cargarNuevos(), nnRecargar().catch(() => null)]);
}

for (const b of document.querySelectorAll("#p-inicio [data-ir]")) {
  b.addEventListener("click", () => {
    const ir = b.dataset.ir;
    if (ir === "nuevos") { inEl("p-nuevos").scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (ir === "faltan") { irA("ninos"); nnPonerFiltro("faltan"); return; }
    irA(ir);
  });
}
