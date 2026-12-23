// Sesión con Google (Supabase Auth) y llamadas a la base de datos, para Mi Gimnasio y el panel administrativo.
//
// Cómo funciona:
// - "Entrar con Google" manda a Supabase, que manda a Google y vuelve a esta misma página con la
//   sesión en el enlace (después del #). La guardamos en este navegador y limpiamos el enlace.
// - Todo se lee y se guarda con las funciones de supabase/migrations/023 a 025, que revisan el rol
//   de quien llama. Esta página no decide permisos: solo muestra lo que la base le deja ver.
// - Todo se pinta como texto (textContent), nunca como HTML.

const MG_CONFIG = window.CONFIG_RESERVAS ?? {};
const MG_ZONA = "America/Bogota";
const MG_CLAVE = "mi-gimnasio-sesion";

const MG_ERRORES = {
  NO_AUTORIZADO: "Tu cuenta no tiene acceso a esto.",
  CUENTA_SIN_ENTRAR: "Esa persona todavía no ha entrado con Google. Pídele que entre una vez y vuelve a intentar.",
  CUENTA_NO_EXISTE: "Primero crea la cuenta de esa persona.",
  NO_PUEDES_QUITARTE_ADMIN: "No puedes quitarte el rol de administración a ti mismo.",
  DOCENTE_NO_EXISTE: "Ese docente no está activo.",
  SESION_NO_EXISTE: "Esa clase ya no existe.",
  RESERVA_NO_EXISTE: "Esa reserva ya no está activa.",
  ESTUDIANTE_NO_EXISTE: "Esa ficha no existe.",
  RESERVA_SIN_FICHA: "Esta reserva no está unida a una ficha. Administración debe unirla primero.",
  CLASE_FUTURA: "La clase todavía no ha pasado.",
  ERRORES_INVALIDOS: "Máximo 5 errores, cada uno con lo que dijo y la forma mejor.",
  VERSION_NO_VIGENTE: "Esa versión de la autorización ya no está vigente.",
  DATOS_INVALIDOS: "Revisa los datos: código de 2 a 8 letras o números y nombre de pila.",
  CODIGO_EN_USO: "Ese código ya lo tiene otra ficha.",
  FECHA_INVALIDA: "Revisa el mes de nacimiento.",
  FALTAN_TUS_DATOS: "Primero guarda tus datos.",
  DEMASIADOS_HIJOS: "Ya tienes muchos registros. Escríbenos por WhatsApp para agregar más.",
  VERSION_INVALIDA: "La autorización cambió de versión. Recarga la página.",
  SIN_DATOS_SENSIBLES: "Para guardar la historia del desarrollo hace falta el Sí en la información de salud y desarrollo.",
  SIN_CODIGOS: "No se pudo crear el código. Inténtalo otra vez.",
  FUNCION_FALTA: "Falta activar esta parte en Supabase (ver mi-gimnasio/README.md).",
  // Diagnóstico de oído (migración 046)
  SIN_AUTORIZACION: "Para seguir, marca la casilla de autorización.",
  NOMBRE_INVALIDO: "Escribe tu nombre.",
  SIN_ITEMS: "El diagnóstico aún no tiene sus frases cargadas.",
};

function mgLeer() {
  try { return JSON.parse(localStorage.getItem(MG_CLAVE)); } catch { return null; }
}
function mgGuardar(s) {
  try { s ? localStorage.setItem(MG_CLAVE, JSON.stringify(s)) : localStorage.removeItem(MG_CLAVE); } catch { /* nada */ }
}

let mgSesion = mgLeer();

// Si volvemos de Google, la sesión viene en el enlace: #access_token=...&refresh_token=...
(function recibirSesion() {
  if (!location.hash.includes("access_token=")) return;
  const p = new URLSearchParams(location.hash.slice(1));
  mgSesion = { access_token: p.get("access_token"), refresh_token: p.get("refresh_token") };
  mgGuardar(mgSesion);
  history.replaceState(null, "", location.pathname + location.search);
})();

function mgEntrarConGoogle() {
  const volver = location.origin + location.pathname;
  location.href = `${MG_CONFIG.supabaseUrl}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(volver)}`;
}

function mgSalir() {
  mgSesion = null;
  mgGuardar(null);
  location.reload();
}

async function mgRenovar() {
  // Si otra página del sitio (por ejemplo la pestaña Reservas) ya renovó la sesión, se usa esa:
  // renovar dos veces con la misma llave hace que Supabase la invalide.
  const guardada = mgLeer();
  if (guardada?.access_token && guardada.access_token !== mgSesion?.access_token) { mgSesion = guardada; return true; }
  if (!mgSesion?.refresh_token) return false;
  const r = await fetch(`${MG_CONFIG.supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: MG_CONFIG.supabaseAnonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: mgSesion.refresh_token }),
  }).catch(() => null);
  if (!r?.ok) return false;
  const d = await r.json();
  mgSesion = { access_token: d.access_token, refresh_token: d.refresh_token };
  mgGuardar(mgSesion);
  return true;
}

// Llama una función de la base. Lanza un Error con un mensaje en español listo para mostrar.
async function mgRpc(funcion, args, reintento = true) {
  const r = await fetch(`${MG_CONFIG.supabaseUrl}/rest/v1/rpc/${funcion}`, {
    method: "POST",
    headers: {
      apikey: MG_CONFIG.supabaseAnonKey,
      Authorization: `Bearer ${mgSesion?.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args ?? {}),
  });
  if (r.status === 401 && reintento && (await mgRenovar())) return mgRpc(funcion, args, false);
  const datos = await r.json().catch(() => null);
  if (!r.ok) {
    let codigo = Object.keys(MG_ERRORES).find((c) => (datos?.message ?? "").includes(c));
    if (!codigo && r.status === 404) codigo = "FUNCION_FALTA";
    const e = new Error(codigo ? MG_ERRORES[codigo] : "No se pudo. Revisa la conexión e inténtalo otra vez.");
    e.codigo = codigo ?? (r.status === 401 ? "SESION" : "RED");
    throw e;
  }
  return datos;
}

// ---------- Utilidades de pantalla ----------
function mgCrear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined && texto !== null) el.textContent = texto;
  return el;
}

function mgFecha(fecha, conDia = true) {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "UTC", weekday: conDia ? "short" : undefined, day: "numeric", month: "short",
  }).format(new Date(`${fecha}T12:00:00Z`));
}

function mgHora(minutos) {
  const h = Math.floor(minutos / 60), m = minutos % 60;
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}${m ? ":" + String(m).padStart(2, "0") : ""} ${h < 12 ? "am" : "pm"}`;
}

function mgHoy() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: MG_ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function mgMinutos(seg) {
  if (seg === null || seg === undefined) return "";
  const m = Math.floor(seg / 60), s = seg % 60;
  return `${m}:${String(s).padStart(2, "0")} min`;
}

const MG_NIVELES = {
  rookie: "Rookie", rookie_plus: "Rookie+", gladiator: "Gladiator", gladiator_plus: "Gladiator+", avenger: "Avenger",
};
const MG_PROGRAMAS = {
  adultos: "Inglés adultos", fase_cca: "Fase CCA", individualizado: "Programa individualizado", aviacion: "Aviation English",
};
