// Pestaña "Para casa" de la app de familias (migración 033): actividades hechas para cada niño
// después de cada clase (hojas para imprimir, actividades en familia y, más adelante, juegos).
// Las prepara la tarea programada en la subcarpeta "Para casa" de la carpeta Clases del niño y la
// función del servidor `clases` las copia aquí. La familia las abre y las marca como hechas.
// Usa de app.js: $, elegido, tarjeta, vacio. De sesion.js: mgRpc, mgCrear, mgFecha, mgRenovar...

const CASA_TIPOS = {
  hoja: ["📄", "Hoja para imprimir", "casa-hoja"],
  familia: ["👨‍👩‍👧", "En familia", "casa-familia"],
  juego: ["🧩", "Juego", "casa-juego"],
  guia: ["⭐", "Actividad", "casa-guia"],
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

  if (pendientes.length) {
    const c = tarjeta("Por hacer");
    for (const a of pendientes) c.append(casaFila(a));
    t.append(c);
  }
  if (hechas.length) {
    const c = tarjeta("Ya hechas");
    for (const a of hechas) c.append(casaFila(a));
    t.append(c);
  }
}

function casaFila(a) {
  const [icono, etiqueta, clase] = CASA_TIPOS[a.tipo] ?? CASA_TIPOS.guia;
  const f = mgCrear("div", `casa-fila ${clase}${a.hecha ? " casa-hecha" : ""}`);
  f.append(mgCrear("span", "casa-icono", icono));
  const info = mgCrear("div", "casa-info");
  info.append(mgCrear("b", null, a.titulo));
  info.append(mgCrear("small", null, [etiqueta, a.numero ? `clase ${a.numero}` : null, mgFecha(new Intl.DateTimeFormat("en-CA", { timeZone: MG_ZONA }).format(new Date(a.fecha)), false)].filter(Boolean).join(" · ")));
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
