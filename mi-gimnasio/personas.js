// Panel administrativo, pestañas "Familias" y "Equipo" (y desactivar/borrar fichas desde "Niños"): lista de personas para desactivar, volver a
// activar o borrar definitivamente (migración 042).
//
// - Desactivar es lo normal y se puede deshacer: la persona deja de entrar y sale de las listas;
//   su historia se guarda. Con una ficha se pueden cancelar sus clases reservadas y desactivar las
//   cuentas de familia que se queden sin otra ficha activa.
// - Borrar solo aparece en Inactivos y se confirma escribiendo el código (o el correo de la cuenta).
//   Lo hace la función del servidor `clases`, que además borra los archivos y el acceso con Google.
// - La base nunca deja desactivar ni borrar la cuenta propia ni la última de administración.
// Todo se pinta como texto (textContent), nunca como HTML.

Object.assign(MG_ERRORES, {
  ULTIMO_ADMIN: "Es la última cuenta de administración activa. Primero activa otra.",
  PROFE_CON_CLASES: "Este profe tiene clases futuras asignadas. Cámbiales el profe en la pestaña Clases y vuelve a intentar.",
  PRIMERO_DESACTIVAR: "Primero desactívala. Borrar solo se puede desde Inactivos.",
  CODIGO_NO_COINCIDE: "El código no coincide. Escríbelo igual al de la ficha.",
  CORREO_NO_COINCIDE: "El correo no coincide. Escríbelo igual al de la cuenta.",
});

const PS_ROL = { admin: "Administración", docente: "Docente", familia: "Familia" };
const PS_FASE = {
  sensorial: "Sensorial", ludica: "Lúdica", logica: "Lógica", critica: "Crítica", experta: "Adultos", adulto_vital: "Adulto Vital",
};
const PS_PROGRAMA = { adultos: "Inglés adultos", fase_cca: "Fase CCA", individualizado: "Programa individualizado", aviacion: "Aviation English" };

let psDatos = { estudiantes: [], cuentas: [], yo: null };
let psGrupo = "familias";   // los estudiantes se ven en la pestaña Niños (ninos.js)
let psAccion = null; // lo que se confirma en la ventana abierta

function psEl(id) { return document.getElementById(id); }

function psFechaCorta(iso) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("es-CO", { timeZone: MG_ZONA, day: "numeric", month: "short" }).format(new Date(iso));
}

async function cargarPersonas() {
  psEl("m-personas").textContent = "";
  try {
    psDatos = (await mgRpc("adm_personas")) ?? psDatos;
  } catch (e) {
    psEl("m-personas").textContent = e.message;
    return;
  }
  psPintar();
}

function psContar() {
  const n = {
    estudiantes: psDatos.estudiantes.filter((e) => e.activo).length,
    familias: psDatos.cuentas.filter((c) => c.activa && c.rol === "familia").length,
    equipo: psDatos.cuentas.filter((c) => c.activa && c.rol !== "familia").length,
    inactivos: psDatos.estudiantes.filter((e) => !e.activo).length + psDatos.cuentas.filter((c) => !c.activa).length,
  };
  const nombres = { estudiantes: "Estudiantes", familias: "Familias", equipo: "Equipo", inactivos: "Inactivos" };
  for (const b of document.querySelectorAll(".ps-chips button")) {
    b.textContent = `${nombres[b.dataset.g]} ${n[b.dataset.g]}`;
    b.classList.toggle("activo", b.dataset.g === psGrupo);
  }
}

function psFila(inicial, titulo, detalle, etiqueta, botones) {
  const fila = mgCrear("div", "ps-fila");
  fila.append(mgCrear("div", "mg-inicial", (inicial || "?").slice(0, 1).toUpperCase()));
  const t = mgCrear("div", "ps-texto");
  const h = mgCrear("span", "ps-nombre", titulo);
  if (etiqueta) h.append(" ", mgCrear("span", "mg-etiqueta falta", etiqueta));
  t.append(h, mgCrear("small", null, detalle));
  fila.append(t);
  const acc = mgCrear("div", "ps-botones");
  for (const [texto, clase, fn] of botones) {
    const b = mgCrear("button", `mg-boton mg-boton-chico ${clase}`, texto);
    b.type = "button";
    b.addEventListener("click", fn);
    acc.append(b);
  }
  fila.append(acc);
  return fila;
}

function psPintar() {
  psContar();
  const lista = psEl("ps-lista");
  lista.replaceChildren();
  const q = psEl("ps-buscar").value.trim().toLowerCase();
  const coincide = (...t) => !q || t.some((x) => (x ?? "").toLowerCase().includes(q));
  const filas = [];

  const filaEstudiante = (e) => {
    const fam = e.familias.map((f) => f.nombre).filter(Boolean).join(", ");
    const detalle = e.activo
      ? [PS_FASE[e.fase], PS_PROGRAMA[e.programa], fam && `Familia: ${fam}`].filter(Boolean).join(" · ")
      : `Ficha inactiva${e.desactivado_en ? ` desde el ${psFechaCorta(e.desactivado_en)}` : ""}`;
    const botones = e.activo
      ? [["Desactivar", "mg-boton-borde", () => psDesactivarEstudiante(e)]]
      : [["Activar", "mg-boton-claro", () => psActivar("estudiante", e)], ["Borrar", "ps-boton-borrar", () => psBorrarEstudiante(e)]];
    return psFila(e.nombre, `${e.nombre} · ${e.codigo}`, detalle, e.es_prueba ? "de prueba" : "", botones);
  };
  const filaCuenta = (c) => {
    const propia = c.user_id === psDatos.yo;
    const detalle = c.activa
      ? [c.correo, c.fichas.length ? `Fichas: ${c.fichas.join(", ")}` : ""].filter(Boolean).join(" · ")
      : `${PS_ROL[c.rol]} · inactiva${c.desactivada_en ? ` desde el ${psFechaCorta(c.desactivada_en)}` : ""} · ${c.correo}`;
    let botones;
    if (propia) botones = [];
    else if (c.activa) botones = [["Desactivar", "mg-boton-borde", () => psDesactivarCuenta(c)]];
    else botones = [["Activar", "mg-boton-claro", () => psActivar("cuenta", c)], ["Borrar", "ps-boton-borrar", () => psBorrarCuenta(c)]];
    const titulo = `${c.nombre || "(sin nombre)"} · ${PS_ROL[c.rol]}${propia ? " · tú" : ""}`;
    return psFila(c.nombre || c.correo, titulo, detalle, "", botones);
  };

  if (psGrupo === "estudiantes") {
    for (const e of psDatos.estudiantes) if (e.activo && coincide(e.nombre, e.codigo)) filas.push(filaEstudiante(e));
  } else if (psGrupo === "familias" || psGrupo === "equipo") {
    for (const c of psDatos.cuentas) {
      if (!c.activa || (psGrupo === "familias") !== (c.rol === "familia")) continue;
      if (coincide(c.nombre, c.correo, ...c.fichas)) filas.push(filaCuenta(c));
    }
  } else {
    for (const e of psDatos.estudiantes) if (!e.activo && coincide(e.nombre, e.codigo)) filas.push(filaEstudiante(e));
    for (const c of psDatos.cuentas) if (!c.activa && coincide(c.nombre, c.correo)) filas.push(filaCuenta(c));
  }
  if (!filas.length) lista.append(mgCrear("p", "mg-suave", q ? "Nadie coincide con la búsqueda." : "No hay nadie en este grupo."));
  lista.append(...filas);
}

// ---------- Desactivar ----------

function psCasilla(id, texto, marcada = true) {
  const l = mgCrear("label", "ps-casilla");
  const i = mgCrear("input");
  i.type = "checkbox"; i.id = id; i.checked = marcada;
  l.append(i, mgCrear("span", null, texto));
  return l;
}

function psAbrirDesactivar(titulo, pasa, opciones, accion) {
  psAccion = accion;
  psEl("dd-titulo").textContent = titulo;
  psEl("dd-pasa").replaceChildren(...pasa.map((t) => mgCrear("li", null, t)));
  psEl("dd-opciones").replaceChildren(...opciones);
  psEl("m-desactivar").textContent = "";
  psEl("d-desactivar").showModal();
}

function psDesactivarEstudiante(e) {
  const opciones = [];
  if (e.reservas_futuras > 0) {
    opciones.push(psCasilla("dd-reservas", `Cancelar sus ${e.reservas_futuras} clase(s) reservada(s) desde ahora (libera los cupos y avisa por el calendario)`));
  }
  const solas = e.familias.filter((f) => f.activa && !f.otras_activas);
  if (solas.length) {
    const nombres = solas.map((f) => f.nombre || "la familia").join(", ");
    opciones.push(psCasilla("dd-familias", `Desactivar también la cuenta de ${nombres}, que no tiene otra ficha activa`));
  }
  psAbrirDesactivar(`¿Desactivar a ${e.nombre} (${e.codigo})?`, [
    "No puede entrar a /familias ni reservar.",
    "Sale de las listas del profe y de la pestaña Niños (queda en Inactivos).",
    "Se guarda toda su historia: clases, fotos, línea base.",
    "La puedes activar otra vez cuando quieras.",
  ], opciones, async () => {
    const r = await mgRpc("adm_estudiante_activo", {
      p_estudiante: e.id, p_activo: false,
      p_cancelar_reservas: Boolean(psEl("dd-reservas")?.checked),
      p_desactivar_familias: Boolean(psEl("dd-familias")?.checked),
    });
    const cal = await psCalendario(r.sesiones ?? []);
    const partes = [`La ficha ${e.codigo} quedó desactivada.`];
    if (r.canceladas) partes.push(`${r.canceladas} clase(s) canceladas.`);
    if (r.cuentas) partes.push(`${r.cuentas} cuenta(s) de familia desactivadas.`);
    if (!cal) partes.push("El calendario de Google no se actualizó: revisa esas clases en Reservas y horarios.");
    return partes.join(" ");
  });
}

function psDesactivarCuenta(c) {
  const pasa = c.rol === "familia"
    ? ["No puede entrar a /familias ni reservar.", "Las fichas de sus hijos siguen activas (desactívalas aparte si hace falta).", "La puedes activar otra vez cuando quieras."]
    : ["Ya no entra a /profe ni al panel.", "Sus clases pasadas siguen con su nombre.", "Sus niños quedan sin profe asignado (se ve en la ficha de cada niño).", "La puedes activar otra vez cuando quieras."];
  if (c.clases_futuras > 0) {
    pasa.unshift(`Tiene ${c.clases_futuras} clase(s) futuras asignadas: primero cámbiales el profe en la pestaña Clases.`);
  }
  psAbrirDesactivar(`¿Desactivar a ${c.nombre || c.correo} (${PS_ROL[c.rol]})?`, pasa, [], async () => {
    await mgRpc("adm_cuenta_activa", { p_user: c.user_id, p_activa: false });
    return `La cuenta de ${c.nombre || c.correo} quedó desactivada.`;
  });
}

async function psActivar(tipo, x) {
  psEl("m-personas").textContent = "";
  try {
    if (tipo === "estudiante") await mgRpc("adm_estudiante_activo", { p_estudiante: x.id, p_activo: true });
    else await mgRpc("adm_cuenta_activa", { p_user: x.user_id, p_activa: true });
    const msj = tipo === "estudiante" ? `La ficha ${x.codigo} está activa otra vez.` : `La cuenta de ${x.nombre || x.correo} está activa otra vez.`;
    psEl("m-personas").textContent = msj;
    await psRefrescar();
    if (typeof nnAviso === "function") nnAviso(msj);
  } catch (e) { psEl("m-personas").textContent = e.message; }
}

// Las clases canceladas se actualizan en Google Calendar con la función `reservar` (como al cancelar en Reservas).
async function psCalendario(sesiones) {
  let ok = true;
  for (const sesion of sesiones) {
    const llamar = () => fetch(`${MG_CONFIG.supabaseUrl}/functions/v1/reservar`, {
      method: "POST",
      headers: { apikey: MG_CONFIG.supabaseAnonKey, Authorization: `Bearer ${mgSesion?.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "sincronizar", sesion }),
    }).catch(() => null);
    let r = await llamar();
    if (r?.status === 401 && (await mgRenovar())) r = await llamar();
    if (!r?.ok) ok = false;
  }
  return ok;
}

// ---------- Borrar definitivamente ----------

function psAbrirBorrar(titulo, lista, queda, pide, accion) {
  psAccion = accion;
  psEl("db-titulo").textContent = titulo;
  psEl("db-lista").replaceChildren(...lista.map((t) => mgCrear("li", null, t)));
  const q = psEl("db-queda");
  q.replaceChildren(mgCrear("strong", null, "Queda: "), queda);
  psEl("db-pide").textContent = pide;
  psEl("db-confirmar").value = "";
  psEl("m-borrar").textContent = "";
  psEl("d-borrar").showModal();
}

async function psLlamarClases(cuerpo) {
  const llamar = () => fetch(`${MG_CONFIG.supabaseUrl}/functions/v1/clases`, {
    method: "POST",
    headers: { apikey: MG_CONFIG.supabaseAnonKey, Authorization: `Bearer ${mgSesion?.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  }).catch(() => null);
  let r = await llamar();
  if (r?.status === 401 && (await mgRenovar())) r = await llamar();
  const datos = (await r?.json().catch(() => null)) ?? {};
  if (!r?.ok) {
    const e = new Error(MG_ERRORES[datos.error] ?? (r?.status === 404 ? MG_ERRORES.FUNCION_FALTA : "No se pudo borrar. Inténtalo otra vez."));
    throw e;
  }
  return datos;
}

function psBorrarEstudiante(e) {
  psAbrirBorrar(`Borrar para siempre a ${e.nombre} (${e.codigo})`, [
    "Ficha, historia del desarrollo y línea base",
    "Fotos de clase, clases preparadas y notas de voz guardadas en la plataforma",
    "Actividades de Para casa y objetivos",
    "Observaciones, autorizaciones y vínculo con la cuenta de la familia",
    "Sus reservas futuras (se cancelan). En las clases pasadas se borran su nombre y sus datos de contacto",
  ], "sus carpetas de Google Drive (Buzón, Clases y Línea base): esas las borras tú a mano. La cuenta de la familia sigue (bórrala aparte si lo pidió).",
  "Para confirmar, escribe su código:", async () => {
    if (psEl("db-confirmar").value.trim().toUpperCase() !== e.codigo) throw new Error(MG_ERRORES.CODIGO_NO_COINCIDE);
    const r = await psLlamarClases({ accion: "borrar_estudiante", estudiante: e.id, codigo: psEl("db-confirmar").value });
    const cal = await psCalendario(r.sesiones ?? []);
    const partes = [`La ficha ${e.codigo} se borró.`];
    if (!r.archivos) partes.push("Algunos archivos no se borraron del almacenamiento: avísale a soporte.");
    if (!cal) partes.push("El calendario de Google no se actualizó: revisa sus clases en Reservas y horarios.");
    return partes.join(" ");
  });
}

function psBorrarCuenta(c) {
  const lista = c.rol === "familia"
    ? ["La cuenta y su acceso con Google", "Sus datos de contacto (celular) y el vínculo con sus fichas"]
    : ["La cuenta y su acceso con Google", "Sus asignaciones de niños"];
  const queda = c.rol === "familia"
    ? "las fichas de sus hijos (bórralas aparte si lo pidió) y las autorizaciones que firmó."
    : "sus clases pasadas, pero sin su nombre. Con el equipo lo recomendado es solo desactivar.";
  psAbrirBorrar(`Borrar para siempre la cuenta de ${c.nombre || c.correo}`, lista, queda,
    "Para confirmar, escribe su correo:", async () => {
      if (psEl("db-confirmar").value.trim().toLowerCase() !== (c.correo ?? "").toLowerCase()) throw new Error(MG_ERRORES.CORREO_NO_COINCIDE);
      const r = await psLlamarClases({ accion: "borrar_cuenta", user: c.user_id, correo: psEl("db-confirmar").value });
      return r.acceso
        ? `La cuenta de ${c.correo} se borró.`
        : `La cuenta de ${c.correo} se borró, pero su acceso con Google quedó: ya no ve nada. Puedes quitarlo en Supabase > Authentication.`;
    });
}

// ---------- Ventanas y lista ----------

async function psRefrescar() {
  await cargarPersonas();
  if (typeof cargarCuentas === "function") cargarCuentas();
  if (typeof cargarFichas === "function") cargarFichas();
  if (typeof cargarDocentes === "function") cargarDocentes();
  // En la pestaña Niños: si la ficha abierta se desactivó, vuelve a la lista.
  if (typeof nnRecargar === "function" && !document.getElementById("p-ninos").hidden) {
    if (typeof nnCerrarFicha === "function") nnCerrarFicha();
    await nnRecargar();
  }
}

for (const [form, dialogo, aviso] of [["f-desactivar", "d-desactivar", "m-desactivar"], ["f-borrar", "d-borrar", "m-borrar"]]) {
  psEl(form).addEventListener("submit", async (ev) => {
    if (ev.submitter?.value !== "ok") return;
    ev.preventDefault();
    const boton = ev.submitter;
    boton.disabled = true;
    psEl(aviso).textContent = "Un momento...";
    try {
      const mensaje = await psAccion();
      psEl(dialogo).close();
      await psRefrescar();
      psEl("m-personas").textContent = mensaje;
      if (typeof nnAviso === "function" && !document.getElementById("p-ninos").hidden) nnAviso(mensaje);
    } catch (e) {
      psEl(aviso).textContent = e.message;
    } finally {
      boton.disabled = false;
    }
  });
}

for (const b of document.querySelectorAll(".ps-chips button")) {
  b.addEventListener("click", () => { psGrupo = b.dataset.g; psPintar(); });
}
psEl("ps-buscar").addEventListener("input", psPintar);
