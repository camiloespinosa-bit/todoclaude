// Pestaña "Para casa" de la app de familias (migración 033): actividades hechas para cada niño,
// agrupadas por clase (Clase 1, Clase 2...), para que la familia vea lo que se ha trabajado (hojas para imprimir, actividades en familia y, más adelante, juegos).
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

async function pintarParaCasa() {
  const t = $("tab-casa");
  t.replaceChildren(vacio("Cargando..."));
  let lista;
  try {
    lista = await mgRpc("fam_para_casa", { p_estudiante: elegido.id });
  } catch (e) {
    t.replaceChildren(vacio(e.message));
    return;
  }
  t.replaceChildren();
  if (typeof hoyAviso === "function") hoyAviso({ casa: lista });

  const pendientes = lista.filter((a) => !a.hecha);
  const hechas = lista.filter((a) => a.hecha);

  const hero = mgCrear("article", "mg-card casa-hero");
  const img = mgCrear("img");
  img.src = "../assets/img/oki/oki-leyendo.svg"; img.alt = "";
  const txt = mgCrear("div");
  txt.append(mgCrear("h2", null, "Para casa"));
  txt.append(mgCrear("p", null, lista.length
    ? (pendientes.length ? `Tienes ${pendientes.length} ${pendientes.length === 1 ? "actividad" : "actividades"} por hacer. Unos minutos al día bastan.` : "¡Todo hecho! Pronto llegan actividades nuevas.")
    : "Después de cada clase llegan aquí actividades hechas para ti."));
  if (lista.length) {
    const barra = mgCrear("div", "casa-barra");
    const relleno = mgCrear("i");
    relleno.style.width = `${Math.round((hechas.length / lista.length) * 100)}%`;
    barra.append(relleno);
    txt.append(barra);
  }
  hero.append(img, txt);
  t.append(hero);

  if (!lista.length) return;

  // Un grupo por clase, la más reciente arriba y abierta. Lo que no trae número (por ejemplo, un
  // plan de vacaciones) va primero, como "Plan especial".
  const grupos = new Map();
  for (const a of lista) {
    const k = a.numero ?? 0;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(a);
  }
  const orden = [...grupos.keys()].sort((x, y) => (x === 0 ? -1 : y === 0 ? 1 : y - x));
  orden.forEach((k, i) => {
    const items = grupos.get(k);
    const listas = items.filter((a) => a.hecha).length;
    const g = mgCrear("details", "mg-card casa-grupo");
    if (i === 0 || (k === 0) || (i === 1 && orden[0] === 0)) g.open = true;
    const sum = mgCrear("summary");
    sum.append(mgCrear("span", "casa-grupo-titulo", k ? `Clase ${k}` : "Plan especial"));
    sum.append(mgCrear("span", `casa-grupo-cuenta${listas === items.length ? " completo" : ""}`,
      listas === items.length ? "✓ Todo hecho" : `${listas} de ${items.length} hechas`));
    g.append(sum);
    for (const a of items) g.append(casaFila(a));
    t.append(g);
  });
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
