// Pestaña "Para casa" de la app de familias (migraciones 033 y 036): actividades hechas para cada
// niño, agrupadas por clase (Clase 1, Clase 2...). En cada clase, los objetivos que se trabajaron y
// cómo quedaron (lo logró / en proceso / aún no), y qué objetivo refuerza cada actividad. La vista
// "Recorrido" sigue cada objetivo: clase → casa → clase siguiente.
// Las prepara la tarea programada en la subcarpeta "Para casa" de la carpeta Clases del niño y la
// función del servidor `clases` las copia aquí. La familia las abre y las marca como hechas.
// Usa de app.js: $, elegido, tarjeta, vacio. De sesion.js: mgRpc, mgCrear, mgFecha, mgRenovar...

// Íconos de línea en blanco sobre el color de cada tipo (naranja, azul, verde, azul oscuro).
const CASA_TIPOS = {
  hoja: ['<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>', "Hoja para imprimir", "casa-hoja"],
  familia: ['<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20a5 5 0 0 1 10 0M13 20a4 4 0 0 1 8 0"/>', "En familia", "casa-familia"],
  juego: ['<rect x="3" y="7" width="18" height="11" rx="4"/><path d="M8 11v3M6.5 12.5h3M15 12h.01M18 13h.01"/>', "Juego en casa", "casa-juego"],
  guia: ['<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>', "Actividad", "casa-guia"],
};

// Estados de cada objetivo, como se le dicen a la familia (nunca "lo hizo mal").
const CASA_ESTADOS = {
  logrado: ["✓ Lo logró", "logrado"],
  proceso: ["En proceso", "proceso"],
  aun_no: ["Aún no", "aun-no"],
};
let casaVista = "clase"; // "clase" | "recorrido"

const casaClave = (t) => (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

async function pintarParaCasa() {
  const t = $("tab-casa");
  t.replaceChildren(vacio("Cargando..."));
  let lista, objetivos;
  try {
    [lista, objetivos] = await Promise.all([
      mgRpc("fam_para_casa", { p_estudiante: elegido.id }),
      // Si la base todavía no tiene la migración 036, la pestaña sigue funcionando sin objetivos.
      mgRpc("fam_casa_objetivos", { p_estudiante: elegido.id }).catch(() => []),
    ]);
  } catch (e) {
    t.replaceChildren(vacio(e.message));
    return;
  }
  t.replaceChildren();
  if (typeof hoyAviso === "function") hoyAviso({ casa: lista });

  const pendientes = lista.filter((a) => !a.hecha);
  const hechas = lista.filter((a) => a.hecha);
  const recorrido = casaVista === "recorrido" && objetivos.length;

  const hero = mgCrear("article", "mg-card casa-hero");
  const img = mgCrear("img");
  img.src = recorrido ? "../assets/img/oki/oki-senalando.svg" : "../assets/img/oki/oki-leyendo.svg"; img.alt = "";
  const txt = mgCrear("div");
  txt.append(mgCrear("h2", null, recorrido ? "Tu recorrido" : "Para casa"));
  txt.append(mgCrear("p", null, recorrido ? "Cómo avanza cada objetivo, clase a clase."
    : !lista.length ? "Después de cada clase llegan aquí actividades hechas para ti."
    : objetivos.length && pendientes.length ? "Refuerza en casa lo que se trabajó en cada clase. Unos minutos al día bastan."
    : pendientes.length ? `Tienes ${pendientes.length} ${pendientes.length === 1 ? "actividad" : "actividades"} por hacer. Unos minutos al día bastan.`
    : "¡Todo hecho! Pronto llegan actividades nuevas."));
  if (lista.length && !recorrido) {
    const barra = mgCrear("div", "casa-barra");
    const relleno = mgCrear("i");
    relleno.style.width = `${Math.round((hechas.length / lista.length) * 100)}%`;
    barra.append(relleno);
    txt.append(barra);
  }
  hero.append(img, txt);
  t.append(hero);

  // Por clase | Recorrido (solo si ya hay objetivos).
  if (objetivos.length) {
    const seg = mgCrear("div", "casa-seg");
    seg.setAttribute("role", "tablist");
    for (const [k, etiqueta] of [["clase", "Por clase"], ["recorrido", "Recorrido"]]) {
      const b = mgCrear("button", null, etiqueta);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", casaVista === k ? "true" : "false");
      b.addEventListener("click", () => { if (casaVista !== k) { casaVista = k; pintarParaCasa(); } });
      seg.append(b);
    }
    t.append(seg);
  }

  if (recorrido) return casaRecorrido(t, lista, objetivos);
  if (!lista.length && !objetivos.length) return;

  // Un grupo por clase, la más reciente arriba y abierta. Lo que no trae número (por ejemplo, un
  // plan de vacaciones) va primero, como "Plan especial".
  const grupos = new Map();
  const grupo = (k) => { if (!grupos.has(k)) grupos.set(k, { items: [], objetivos: [] }); return grupos.get(k); };
  for (const a of lista) grupo(a.numero ?? 0).items.push(a);
  for (const o of objetivos) grupo(o.numero).objetivos.push(o);
  const orden = [...grupos.keys()].sort((x, y) => (x === 0 ? -1 : y === 0 ? 1 : y - x));
  orden.forEach((k, i) => {
    const { items, objetivos: objs } = grupos.get(k);
    const listas = items.filter((a) => a.hecha).length;
    const g = mgCrear("details", "mg-card casa-grupo");
    if (i === 0 || (k === 0) || (i === 1 && orden[0] === 0)) g.open = true;
    const sum = mgCrear("summary");
    const fechas = items.map((a) => a.fecha).sort();
    const dia = fechas.length ? new Intl.DateTimeFormat("es-CO", { timeZone: MG_ZONA, day: "numeric", month: "short" }).format(new Date(fechas[0])).replace(".", "") : "";
    sum.append(mgCrear("span", "casa-grupo-titulo", k ? `Clase ${k}${dia ? ` · ${dia}` : ""}` : "Plan especial"));
    if (items.length) {
      sum.append(mgCrear("span", `casa-grupo-cuenta${listas === items.length ? " completo" : ""}`,
        listas === items.length ? "✓ Todo hecho" : `${listas} de ${items.length} hechas`));
    }
    g.append(sum);
    if (objs.length) {
      g.append(mgCrear("p", "casa-kicker", "En clase trabajamos"));
      for (const o of objs) {
        const [etiqueta, clase] = CASA_ESTADOS[o.estado] ?? CASA_ESTADOS.proceso;
        const f = mgCrear("div", `casa-obj ${clase}`);
        f.append(mgCrear("i"), mgCrear("span", null, o.objetivo), mgCrear("b", null, etiqueta));
        g.append(f);
      }
      if (items.length) g.append(mgCrear("p", "casa-kicker", "Para reforzar en casa"));
      else if (objs.every((o) => o.estado === "logrado")) g.append(mgCrear("p", "mg-suave casa-nota", "Lo logró todo: esta clase no deja refuerzo."));
    }
    for (const a of items) g.append(casaFila(a));
    t.append(g);
  });
}

// Vista Recorrido: cada objetivo, de la clase a la casa y de vuelta a la clase siguiente.
function casaRecorrido(t, lista, objetivos) {
  const ley = mgCrear("div", "casa-leyenda");
  for (const [clase, texto] of [["logrado", "Lo logró"], ["proceso", "En proceso"], ["aun-no", "Aún no"], ["casa", "Casa"]]) {
    const s = mgCrear("span", clase);
    s.append(mgCrear("i"), document.createTextNode(texto));
    ley.append(s);
  }
  t.append(ley);

  // Un objetivo puede aparecer en varias clases: se agrupa por su texto (sin tildes ni mayúsculas).
  const porObjetivo = new Map();
  for (const o of objetivos) {
    const k = casaClave(o.objetivo);
    if (!porObjetivo.has(k)) porObjetivo.set(k, { texto: o.objetivo, clases: [] });
    porObjetivo.get(k).clases.push(o);
  }
  // Primero lo que se está trabajando ahora (la clase más reciente arriba).
  const filas = [...porObjetivo.values()].map((x) => ({ ...x, clases: x.clases.sort((a, b) => a.numero - b.numero) }))
    .sort((a, b) => b.clases.at(-1).numero - a.clases.at(-1).numero || a.texto.localeCompare(b.texto, "es"));

  for (const fila of filas) {
    const card = mgCrear("article", "mg-card casa-ruta");
    card.append(mgCrear("h3", null, fila.texto));
    const cadena = mgCrear("div", "casa-cadena");
    const nodos = [];
    fila.clases.forEach((o) => {
      const [etiqueta, clase] = CASA_ESTADOS[o.estado] ?? CASA_ESTADOS.proceso;
      nodos.push([`Clase ${o.numero}`, etiqueta, clase]);
      const refuerzo = lista.filter((a) => a.numero === o.numero && casaClave(a.objetivo) === casaClave(fila.texto));
      if (refuerzo.length) {
        const n = refuerzo.filter((a) => a.hecha).length;
        nodos.push(["Casa", n === refuerzo.length ? `✓ ${n} ${n === 1 ? "hecha" : "hechas"}` : `${n} de ${refuerzo.length}`, n === refuerzo.length ? "casa" : "casa-falta"]);
      }
    });
    const ultima = fila.clases.at(-1);
    const domina = fila.clases.every((o) => o.estado === "logrado");
    if (ultima.estado !== "logrado") nodos.push([`Clase ${ultima.numero + 1}`, "se revisa", "siguiente"]);
    nodos.forEach(([arriba, abajo, clase], i) => {
      if (i) cadena.append(mgCrear("span", "casa-flecha", "→"));
      const n = mgCrear("span", `casa-nodo ${clase}`);
      n.append(mgCrear("b", null, arriba), mgCrear("small", null, abajo));
      cadena.append(n);
    });
    if (domina) cadena.append(mgCrear("span", "casa-domina", "Sin refuerzo: ya lo domina"));
    card.append(cadena);
    t.append(card);
  }
}

function casaFila(a) {
  const [icono, etiqueta, clase] = CASA_TIPOS[a.tipo] ?? CASA_TIPOS.guia;
  const f = mgCrear("div", `casa-fila ${clase}${a.hecha ? " casa-hecha" : ""}`);
  const ico = mgCrear("span", "casa-icono");
  ico.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icono}</svg>`;  // texto fijo de CASA_TIPOS, nunca datos
  f.append(ico);
  const info = mgCrear("div", "casa-info");
  info.append(mgCrear("b", null, a.titulo));
  info.append(mgCrear("small", null, [etiqueta, mgFecha(new Intl.DateTimeFormat("en-CA", { timeZone: MG_ZONA }).format(new Date(a.fecha)), false)].filter(Boolean).join(" · ")));
  if (a.objetivo) info.append(mgCrear("span", "casa-refuerza", `Refuerza: ${a.objetivo}`));
  f.append(info);

  const acciones = mgCrear("div", "casa-acciones");
  const abrir = mgCrear("button", "casa-abrir", a.tipo === "hoja" ? "Abrir e imprimir" : "Abrir");
  abrir.type = "button";
  abrir.addEventListener("click", () => casaAbrir(a.id, abrir));
  const hecho = mgCrear("button", "casa-check", a.hecha ? "✓ Hecho" : "Marcar hecho");
  hecho.type = "button";
  hecho.setAttribute("aria-pressed", a.hecha ? "true" : "false");
  hecho.addEventListener("click", async () => {
    hecho.disabled = true;
    try {
      await mgRpc("fam_casa_hecha", { p_actividad: a.id, p_hecha: !a.hecha });
      await pintarParaCasa();
    } catch (e) {
      hecho.disabled = false;
      hecho.textContent = e.message;
    }
  });
  acciones.append(abrir, hecho);
  f.append(acciones);
  return f;
}

async function casaAbrir(id, boton, reintento = true) {
  // Se abre la pestaña antes de esperar, para que el navegador no la bloquee.
  const ventana = reintento ? window.open("", "_blank") : null;
  const texto = boton.textContent;
  boton.disabled = true;
  boton.textContent = "Abriendo…";
  try {
    const r = await fetch(`${MG_CONFIG.supabaseUrl}/functions/v1/clases`, {
      method: "POST",
      headers: { apikey: MG_CONFIG.supabaseAnonKey, Authorization: `Bearer ${mgSesion?.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "abrir", tipo: "casa", id }),
    });
    if (r.status === 401 && reintento && (await mgRenovar())) {
      ventana?.close();
      boton.disabled = false; boton.textContent = texto;
      return casaAbrir(id, boton, false);
    }
    const datos = await r.json().catch(() => null);
    if (!r.ok || !datos?.url) throw new Error("No se pudo abrir. Inténtalo otra vez.");
    if (ventana) ventana.location = datos.url; else location.href = datos.url;
    boton.textContent = texto;
  } catch (e) {
    ventana?.close();
    boton.textContent = e.message;
  } finally {
    boton.disabled = false;
  }
}
