// Función del servidor (Supabase Edge Function) del panel del docente: el puente con Google Drive.
// Ver profe/README.md.
//
// Acciones (todas por POST):
// - Foto del registro (formulario con "estudiante", "numero", "foto" y, si son varias hojas, "hoja" y "total"): la guarda en el bucket privado
//   `clases` y la sube al instante a la carpeta del niño en el buzón de Drive. Si Drive falla, la foto
//   queda guardada y se reintenta en la siguiente sincronización.
// - Nota de voz (formulario con "estudiante", "numero", "duracion" y "nota"): igual que la foto, llega
//   al buzón; además se transcribe (OPENAI_API_KEY) y el texto queda en el buzón como .txt al lado del
//   audio, para que la tarea programada lo lea. Migración 035. Si algo falla, se reintenta.
// - {"accion": "abrir", "tipo": "clase" | "foto", "id": ...}: devuelve un enlace temporal (10 minutos)
//   para ver el PDF de la clase o la foto.
// - {"accion": "sincronizar", "estudiante": ...}: busca en la carpeta Clases del niño los PDF nuevos de
//   las dos últimas clases y los copia al panel. Lo usa el botón "Buscar clase nueva".
// - {"accion": "abrir", "tipo": "casa", "id": ...}: lo mismo para una actividad de "Para casa"; la
//   familia del niño también puede (casa_puede_abrir, migración 033).
// - Al sincronizar también se copian los PDF de la subcarpeta "Para casa" de la carpeta Clases
//   (las últimas 200) a la pestaña Para casa de la app de la familia.
// - También se leen los archivos "Para casa · Clase N · Objetivos.txt" (qué objetivos se trabajaron,
//   cómo quedaron y qué refuerza cada actividad; migración 036). Lo que corrige el profe en /profe/
//   se escribe de vuelta en ese archivo para que la tarea lo vea.
// - {"accion": "carpetas_info", "ids": [...]}: nombre real de cada carpeta y de la que la contiene
//   (solo administración), para revisar en /admin/ que cada enlace sea el correcto.
// - {"accion": "borrar_estudiante", "estudiante": ..., "codigo": ...} y {"accion": "borrar_cuenta",
//   "user": ..., "correo": ...}: borrar definitivamente desde /admin/ (solo administración, migración 042).
//   La base revisa todo (que ya esté inactivo, el código o correo, nunca la cuenta propia) y borra los
//   datos; aquí se borran además los archivos del bucket y el acceso con Google. Drive no se toca.
// - {"accion": "sincronizar_todo"}: lo mismo para todos los niños y reintenta las fotos que no
//   llegaron a Drive. La llama la tarea programada de Supabase (supabase/setup/panel_docente.sql) con
//   la clave de tareas.
//
// Las acciones del panel exigen la sesión de una cuenta que pueda trabajar con ese niño
// (pd_puede: administración, o el docente que lo tiene asignado). La de la tarea, su clave.
//
// Secretos (Edge Functions > Secrets):
//   GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN: el cliente de Google
//   con el que se sacó la autorización de Drive de la cuenta dueña del buzón. Si faltan el ID o el secreto,
//   se usan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET (los de la función `reservar`).
//   TAREAS_CLAVE (la misma de la función `reservar`)
//   OPENAI_API_KEY: para transcribir las notas de voz. Sin ella, las notas llegan igual al buzón y se
//   transcriben cuando se agregue (las sincronizaciones las reintentan durante 7 días).
// SUPABASE_URL y la llave secreta los pone Supabase automáticamente.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY: string = (() => {
  const nuevas = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (nuevas) {
    try {
      const llave = JSON.parse(nuevas).default;
      if (llave) return llave;
    } catch { /* se usa la antigua */ }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
})();
const BUCKET = "clases";
const ZONA = "America/Bogota";
const MAX_FOTO = 15 * 1024 * 1024;     // 15 MB
const MAX_PDF = 40 * 1024 * 1024;      // 40 MB
const MAX_NOTA = 20 * 1024 * 1024;     // 20 MB (5 minutos de voz pesan unos 3 MB)
const MODELO_VOZ = "gpt-4o-mini-transcribe";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function responder(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });
}

// ---------- Base de datos y Storage (con la llave secreta) ----------

async function rest(ruta: string, opciones: RequestInit = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    ...opciones,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(opciones.headers ?? {}) },
  });
  const datos = await r.json().catch(() => null);
  if (!r.ok) throw new Error(datos?.message ?? `Error ${r.status} en ${ruta}`);
  return datos;
}

async function guardarEnStorage(ruta: string, cuerpo: Uint8Array, tipo: string) {
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${ruta}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": tipo, "x-upsert": "true" },
    body: cuerpo,
  });
  if (!r.ok) throw new Error(`Storage no guardó el archivo (${r.status})`);
}

async function leerDeStorage(ruta: string): Promise<Uint8Array> {
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${ruta}`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!r.ok) throw new Error(`Storage no entregó el archivo (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

async function enlaceTemporal(ruta: string): Promise<string> {
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/sign/${BUCKET}/${ruta}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: 600 }),
  });
  const datos = await r.json().catch(() => null);
  const firmado = datos?.signedURL ?? datos?.signedUrl;
  if (!r.ok || !firmado) throw new Error("No se pudo crear el enlace");
  return firmado.startsWith("http") ? firmado : `${SUPABASE_URL}/storage/v1${firmado}`;
}

// ¿La cuenta que llama puede trabajar con este niño? Se pregunta a la base con la sesión de esa
// cuenta, así la regla vive en un solo lugar (pd_puede, migración 027).
async function puede(req: Request, estudiante: string): Promise<boolean> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || !/^[0-9a-f-]{36}$/i.test(estudiante)) return false;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/pd_puede`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_estudiante: estudiante }),
  });
  return r.ok && (await r.json().catch(() => false)) === true;
}

// ¿Puede abrir la clase preparada y subir el reporte? El profe fijo, administración o el profe de
// reemplazo de una clase de hoy o mañana (pd_puede_clase, migración 045).
async function puedeClase(req: Request, estudiante: string): Promise<boolean> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token || !/^[0-9a-f-]{36}$/i.test(estudiante)) return false;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/pd_puede_clase`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_estudiante: estudiante }),
  });
  return r.ok && (await r.json().catch(() => false)) === true;
}

// ¿Puede abrir esta actividad de Para casa? (casa_puede_abrir, migración 033).
async function puedeCasa(req: Request, actividad: string): Promise<boolean> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/casa_puede_abrir`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_actividad: actividad }),
  });
  return r.ok && (await r.json().catch(() => false)) === true;
}

// ¿La cuenta que llama es de administración? (cuenta_rol, migración 023).
async function esAdmin(req: Request): Promise<boolean> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/cuenta_rol`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: "{}",
  });
  return r.ok && (await r.json().catch(() => null)) === "admin";
}

// ---------- Google Drive ----------

async function tokenDeGoogle(): Promise<string> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: Deno.env.get("GOOGLE_DRIVE_CLIENT_ID") || Deno.env.get("GOOGLE_CLIENT_ID") || "",
      client_secret: Deno.env.get("GOOGLE_DRIVE_CLIENT_SECRET") || Deno.env.get("GOOGLE_CLIENT_SECRET") || "",
      refresh_token: Deno.env.get("GOOGLE_DRIVE_REFRESH_TOKEN") ?? "",
      grant_type: "refresh_token",
    }),
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google no entregó el permiso de Drive: ${datos.error ?? r.status}`);
  return datos.access_token;
}

async function subirADrive(token: string, carpeta: string, nombre: string, cuerpo: Uint8Array, tipo: string): Promise<string> {
  const limite = "limite" + crypto.randomUUID().replaceAll("-", "");
  const meta = JSON.stringify({ name: nombre, parents: [carpeta] });
  const enc = new TextEncoder();
  const partes = [
    enc.encode(`--${limite}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${limite}\r\nContent-Type: ${tipo}\r\n\r\n`),
    cuerpo,
    enc.encode(`\r\n--${limite}--`),
  ];
  const todo = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
  let i = 0;
  for (const p of partes) { todo.set(p, i); i += p.length; }
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": `multipart/related; boundary=${limite}` },
    body: todo,
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok || !datos.id) throw new Error(`Drive no recibió el archivo: ${datos?.error?.message ?? r.status}`);
  return datos.id;
}

type ArchivoDrive = { id: string; name: string; modifiedTime: string; size?: string };

async function listarPdfs(token: string, carpeta: string, cuantos = 60): Promise<ArchivoDrive[]> {
  const q = `'${carpeta}' in parents and mimeType = 'application/pdf' and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime%20desc&pageSize=${cuantos}` +
    `&fields=${encodeURIComponent("files(id,name,modifiedTime,size)")}&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Drive no listó la carpeta: ${datos?.error?.message ?? r.status}`);
  return datos.files ?? [];
}

// La subcarpeta "Para casa" dentro de la carpeta Clases del niño (la crea la tarea programada).
async function carpetaParaCasa(token: string, carpetaClases: string): Promise<string | null> {
  const q = `'${carpetaClases}' in parents and mimeType = 'application/vnd.google-apps.folder' and name = 'Para casa' and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&pageSize=5` +
    `&fields=${encodeURIComponent("files(id)")}&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Drive no buscó la carpeta Para casa: ${datos?.error?.message ?? r.status}`);
  return datos.files?.[0]?.id ?? null;
}

type ArchivoTexto = { id: string; name: string; modifiedTime: string; mimeType: string };

// Los archivos de objetivos de la subcarpeta Para casa (texto o Documento de Google).
async function listarObjetivos(token: string, carpeta: string): Promise<ArchivoTexto[]> {
  const q = `'${carpeta}' in parents and name contains 'Objetivos' and mimeType != 'application/pdf' and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&orderBy=modifiedTime%20desc&pageSize=300` +
    `&fields=${encodeURIComponent("files(id,name,modifiedTime,mimeType)")}&supportsAllDrives=true&includeItemsFromAllDrives=true`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Drive no listó los objetivos: ${datos?.error?.message ?? r.status}`);
  return datos.files ?? [];
}

async function bajarTexto(token: string, a: ArchivoTexto): Promise<string> {
  const url = a.mimeType === "application/vnd.google-apps.document"
    ? `https://www.googleapis.com/drive/v3/files/${a.id}/export?mimeType=text%2Fplain`
    : `https://www.googleapis.com/drive/v3/files/${a.id}?alt=media&supportsAllDrives=true`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Drive no entregó los objetivos (${r.status})`);
  return (await r.text()).slice(0, 50000);
}

// Reemplaza el contenido de un archivo de texto; devuelve su nueva fecha de modificación.
async function reescribirTexto(token: string, id: string, texto: string): Promise<string> {
  const r = await fetch(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media&supportsAllDrives=true&fields=modifiedTime`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "text/plain; charset=UTF-8" },
    body: texto,
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Drive no guardó la corrección: ${datos?.error?.message ?? r.status}`);
  return datos.modifiedTime;
}

async function bajarDeDrive(token: string, id: string): Promise<Uint8Array> {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) throw new Error(`Drive no entregó el archivo (${r.status})`);
  return new Uint8Array(await r.arrayBuffer());
}

// "Clase 8 · Guía (BORRADOR).pdf", "Ciclo2_Sesion4_..._Materiales.pdf", "... · Sesión 5 · ..." → 8, 4, 5.
export function numeroDeClase(nombre: string): number | null {
  const m = nombre.match(/(?:clase|sesi[oó]n)[\s_·.-]*(\d{1,3})(?!\d)/i);
  return m ? Number(m[1]) : null;
}

// Algunos programas van por ciclos ("Ciclo2_Sesion3_..."): la sesión se cuenta dentro del ciclo.
// Un archivo sin "Ciclo" cuenta como ciclo 1.
export function cicloDe(nombre: string): number {
  const m = nombre.match(/ciclo[\s_·.-]*(\d{1,2})(?!\d)/i);
  return m ? Number(m[1]) : 1;
}

// "Para casa · Clase 8 · Hoja para imprimir · Sílabas.pdf" → tipo hoja, título "Hoja para imprimir · Sílabas".
export function tipoDeCasa(nombre: string): "hoja" | "familia" | "juego" | "guia" {
  const n = nombre.toLowerCase();
  if (/hoja|imprimir|ficha de trabajo/.test(n)) return "hoja";
  if (/familia|en casa juntos|padres/.test(n)) return "familia";
  if (/juego/.test(n)) return "juego";
  return "guia";
}

export function tituloDeCasa(nombre: string): string {
  const t = nombre.replace(/\.pdf$/i, "")
    .replace(/^\s*para casa\s*[·_.-]*\s*/i, "")
    .replace(/^(?:clase|sesi[oó]n)[\s_·.-]*\d{1,3}\s*[·_.-]*\s*/i, "")
    // El tipo ya se muestra aparte: "Hoja para imprimir · Sílabas" → "Sílabas".
    .replace(/^(?:hoja(?: para imprimir)?|actividad en familia|en familia|juego(?: en casa)?)\s*[·:_-]\s*/i, "")
    .trim();
  return (t || "Actividad para casa").slice(0, 200);
}

// ---------- Objetivos de cada clase (migración 036) ----------
//
// La tarea deja "Para casa · Clase 7 · Objetivos.txt" en la subcarpeta Para casa, con líneas así:
//   logrado | Leer sílabas con m
//   proceso | Escribir su nombre sin modelo
//   aun_no | Reconocer la letra p
//   actividad | Sílabas con p | Reconocer la letra p     (qué objetivo refuerza esa actividad)
// Se aceptan también "lo logró", "en proceso", "aún no". Las líneas con # son comentarios.

export type Estado = "logrado" | "proceso" | "aun_no";
export type Objetivos = { estados: { objetivo: string; estado: Estado }[]; actividades: { titulo: string; objetivo: string }[] };

export function sinTildes(t: string): string {
  return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function estadoDe(t: string): Estado | null {
  const n = sinTildes(t).replace(/[_-]/g, " ");
  if (/^(logrado|lo logro|logro|si)$/.test(n)) return "logrado";
  if (/^(proceso|en proceso)$/.test(n)) return "proceso";
  if (/^(aun no|todavia no|no)$/.test(n)) return "aun_no";
  return null;
}

export function leerObjetivos(texto: string): Objetivos {
  const estados: Objetivos["estados"] = [];
  const actividades: Objetivos["actividades"] = [];
  for (const linea of texto.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (!linea.trim() || linea.trim().startsWith("#")) continue;
    const partes = linea.split("|").map((x) => x.trim());
    if (partes.length < 2 || !partes[1]) continue;
    if (sinTildes(partes[0]) === "actividad") {
      if (partes.length >= 3 && partes[2]) actividades.push({ titulo: partes[1].slice(0, 200), objetivo: partes[2].slice(0, 300) });
      continue;
    }
    const estado = estadoDe(partes[0]);
    const objetivo = partes[1].slice(0, 300);
    if (estado && !estados.some((e) => sinTildes(e.objetivo) === sinTildes(objetivo))) estados.push({ objetivo, estado });
  }
  return { estados, actividades };
}

// Reescribe el archivo con los estados que corrigió el profe (lo demás queda igual).
export function corregirTexto(texto: string, estados: Map<string, Estado>, fecha: string): string {
  const lineas = texto.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => !/^#\s*corregido por el profe/i.test(l.trim()));
  const nuevas = lineas.map((linea) => {
    const partes = linea.split("|").map((x) => x.trim());
    if (partes.length < 2 || !estadoDe(partes[0])) return linea;
    const e = estados.get(sinTildes(partes[1]));
    return e ? [e, ...partes.slice(1)].join(" | ") : linea;
  });
  return [`# Corregido por el profe en /profe/ el ${fecha}. Estos estados ganan.`, ...nuevas].join("\n");
}

// El título de la actividad tal como lo deja tituloDeCasa, comparado sin tildes; vale si uno contiene al otro.
export function mismaActividad(a: string, b: string): boolean {
  const x = sinTildes(tituloDeCasa(a + ".pdf")), y = sinTildes(tituloDeCasa(b + ".pdf"));
  return x === y || (x.length >= 6 && y.includes(x)) || (y.length >= 6 && x.includes(y));
}

// ---------- Acciones ----------

function fechaHoraBogota(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(d);
  const v = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return `${v("year")}-${v("month")}-${v("day")} ${v("hour")}h${v("minute")}`;
}

type Carpetas = { carpeta_buzon: string; carpeta_clases: string; carpeta_linea_base: string | null };

async function carpetas(estudiante: string): Promise<Carpetas | null> {
  const filas = await rest(`pd_drive?estudiante_id=eq.${estudiante}&select=carpeta_buzon,carpeta_clases,carpeta_linea_base`);
  return filas?.[0] ?? null;
}

// Lo de la línea base va directo a la carpeta Línea base del niño (decisión de Camilo, 21 dic 2026),
// nunca al buzón. Lo demás, al buzón.
function carpetaPara(destino: Carpetas, nombre: string): string {
  if (!nombre.startsWith("Línea base")) return destino.carpeta_buzon;
  if (!destino.carpeta_linea_base) throw new Error("Falta la carpeta Línea base de este niño (la pone administración)");
  return destino.carpeta_linea_base;
}

// ---------- Línea base (migración 037) ----------

type LineaBase = { estudiante_id: string; sesiones: number; estado: string; aviso_terminada: string | null; aviso_aprobada: string | null };

async function lineaBase(estudiante: string): Promise<LineaBase | null> {
  const filas = await rest(`pd_linea_base?estudiante_id=eq.${estudiante}&select=estudiante_id,sesiones,estado,aviso_terminada,aviso_aprobada`);
  return filas?.[0] ?? null;
}

// Comienzo del nombre en Drive. Durante la línea base no hay clases: "Línea base · Sesión 3 · …",
// así la tarea lo guarda en la carpeta Línea base y no arma ninguna clase.
async function prefijo(estudiante: string, numero: number | null): Promise<string> {
  const lb = await lineaBase(estudiante);
  if (lb && lb.estado !== "aprobada") return `Línea base · ${numero ? `Sesión ${numero} · ` : ""}`;
  return numero ? `Clase ${numero} · ` : "";
}

// Deja en el buzón el aviso que le dice a la tarea qué hacer: al terminar, preparar los borradores del
// informe y del plan; al aprobar, preparar la Clase 1. Si falla, se reintenta en la sincronización.
async function avisarLineaBase(token: string, lb: LineaBase) {
  const guardar = (cambios: Record<string, unknown>) =>
    rest(`pd_linea_base?estudiante_id=eq.${lb.estudiante_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(cambios) });
  try {
    const destino = await carpetas(lb.estudiante_id);
    if (!destino) throw new Error("Faltan las carpetas de Drive");
    const carpeta = carpetaPara(destino, "Línea base");
    const fecha = fechaHoraBogota();
    if (lb.estado === "terminada" && !lb.aviso_terminada) {
      const texto = `Línea base terminada (${fecha}).\n` +
        `El profe avisó desde su panel que ya dio la última sesión de la línea base (${lb.sesiones} sesiones previstas).\n` +
        `Para la tarea: prepara los BORRADORES del informe de línea base para la familia y del plan del niño. ` +
        `No prepares ninguna clase hasta que llegue el aviso "Plan aprobado por administración".\n`;
      lb.aviso_terminada = await subirADrive(token, carpeta, `Línea base · Terminada por el profe · ${fecha}.txt`, new TextEncoder().encode(texto), "text/plain");
      await guardar({ aviso_terminada: lb.aviso_terminada, aviso_error: null });
    }
    if (lb.estado === "aprobada" && !lb.aviso_aprobada) {
      const texto = `Plan aprobado por administración (${fecha}).\n` +
        `La línea base quedó cerrada. Para la tarea: prepara la Clase 1 siguiendo el plan del niño tal como está ahora en Drive ` +
        `(con los cambios que haya hecho Camilo), y desde ahí sigue el ciclo de siempre.\n`;
      lb.aviso_aprobada = await subirADrive(token, carpeta, `Línea base · Plan aprobado por administración · ${fecha}.txt`, new TextEncoder().encode(texto), "text/plain");
      await guardar({ aviso_aprobada: lb.aviso_aprobada, aviso_error: null });
    }
  } catch (e) {
    console.error(e);
    await guardar({ aviso_error: String((e as Error).message).slice(0, 300) });
  }
}

async function avisoLineaBase(req: Request, cuerpo: Record<string, unknown>) {
  const estudiante = String(cuerpo.estudiante ?? "");
  if (!(await puede(req, estudiante))) return responder({ error: "NO_AUTORIZADO" }, 403);
  const lb = await lineaBase(estudiante);
  if (!lb) return responder({ ok: true, aviso: false });
  await avisarLineaBase(await tokenDeGoogle(), lb);
  const fila = await lineaBase(estudiante);
  const listo = fila?.estado === "aprobada" ? Boolean(fila?.aviso_aprobada) : fila?.estado === "terminada" ? Boolean(fila?.aviso_terminada) : true;
  return responder({ ok: true, aviso: listo });
}

async function reintentarAvisos(token: string) {
  const pendientes = await rest(`pd_linea_base?or=(and(estado.eq.terminada,aviso_terminada.is.null),and(estado.eq.aprobada,aviso_aprobada.is.null))` +
    `&select=estudiante_id,sesiones,estado,aviso_terminada,aviso_aprobada&limit=20`) as LineaBase[];
  for (const lb of pendientes) await avisarLineaBase(token, lb);
}

async function foto(req: Request, form: FormData | null) {
  const estudiante = String(form?.get("estudiante") ?? "");
  const numeroTexto = String(form?.get("numero") ?? "");
  const archivo = form?.get("foto");
  if (!(await puedeClase(req, estudiante))) return responder({ error: "NO_AUTORIZADO" }, 403);
  if (!(archivo instanceof File) || archivo.size === 0 || archivo.size > MAX_FOTO || !/^image\/(jpeg|png|webp|heic|heif)$/.test(archivo.type)) {
    return responder({ error: "FOTO_INVALIDA" }, 400);
  }
  const numero = /^\d{1,3}$/.test(numeroTexto) && Number(numeroTexto) >= 1 ? Number(numeroTexto) : null;
  const destino = await carpetas(estudiante);
  if (!destino) return responder({ error: "SIN_CARPETAS" }, 400);

  const cuerpo = new Uint8Array(await archivo.arrayBuffer());
  const extension = archivo.type === "image/png" ? "png" : archivo.type === "image/webp" ? "webp" : archivo.type.startsWith("image/hei") ? "heic" : "jpg";
  const id = crypto.randomUUID();
  const ruta = `fotos/${estudiante}/${id}.${extension}`;
  // Nombre en Drive: con el número de la clase, para que la tarea lo reconozca.
  // Varias hojas del mismo reporte: "hoja 2 de 3", para que la tarea sepa que van juntas.
  const hoja = Number(form?.get("hoja") ?? 0);
  const total = Number(form?.get("total") ?? 0);
  const deHojas = Number.isInteger(hoja) && Number.isInteger(total) && total > 1 && total <= 30 && hoja >= 1 && hoja <= total
    ? ` · hoja ${hoja} de ${total}` : "";
  const nombre = `${await prefijo(estudiante, numero)}Registro · ${fechaHoraBogota()}${deHojas}.${extension}`;
  if (nombre.startsWith("Línea base") && !destino.carpeta_linea_base) return responder({ error: "SIN_CARPETA_LINEA_BASE" }, 400);
  await guardarEnStorage(ruta, cuerpo, archivo.type);

  const usuario = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SERVICE_KEY, Authorization: req.headers.get("Authorization") ?? "" },
  }).then((r) => r.json()).catch(() => null);

  let driveId: string | null = null;
  let error: string | null = null;
  try {
    driveId = await subirADrive(await tokenDeGoogle(), carpetaPara(destino, nombre), nombre, cuerpo, archivo.type);
  } catch (e) {
    error = String((e as Error).message).slice(0, 300);
    console.error(e);
  }
  await rest("pd_fotos", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ id, estudiante_id: estudiante, numero, ruta, nombre_drive: nombre, drive_id: driveId, drive_error: error, subida_por: usuario?.id ?? null }),
  });
  return responder({ ok: true, en_drive: driveId !== null });
}

// ---------- Notas de voz (migración 035) ----------

type Nota = { id: string; estudiante_id: string; numero: number | null; ruta: string | null; tipo: string;
  nombre_drive: string; drive_id: string | null; transcripcion: string | null; texto_drive_id: string | null; intentos: number };

function extensionDeAudio(tipo: string) {
  return tipo.includes("mp4") || tipo.includes("m4a") || tipo.includes("aac") ? "m4a"
    : tipo.includes("ogg") ? "ogg" : tipo.includes("mpeg") || tipo.includes("mp3") ? "mp3" : tipo.includes("wav") ? "wav" : "webm";
}

async function transcribir(cuerpo: Uint8Array, tipo: string): Promise<string> {
  const clave = Deno.env.get("OPENAI_API_KEY");
  if (!clave) throw new Error("Falta la clave de transcripción (OPENAI_API_KEY)");
  const form = new FormData();
  form.append("file", new Blob([cuerpo as BlobPart], { type: tipo }), `nota.${extensionDeAudio(tipo)}`);
  form.append("model", MODELO_VOZ);
  form.append("language", "es");
  form.append("prompt", "Nota de voz de un docente sobre la clase de un niño en un programa individualizado del Gimnasio del Cerebro.");
  const r = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: `Bearer ${clave}` }, body: form,
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok || typeof datos.text !== "string") throw new Error(`La transcripción falló: ${datos?.error?.message ?? r.status}`);
  return datos.text.trim();
}

// Hace lo que le falte a una nota: audio al buzón, transcripción, texto al buzón y, al final, borrar el
// audio del bucket. Guarda el avance paso a paso, así un fallo no repite lo que ya salió bien.
async function completarNota(token: string, n: Nota, audio?: Uint8Array) {
  const guardar = (cambios: Record<string, unknown>) =>
    rest(`pd_notas?id=eq.${n.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(cambios) });
  try {
    const destino = await carpetas(n.estudiante_id);
    if (!destino) throw new Error("SIN_CARPETAS");
    const leerAudio = async () => audio ?? (audio = n.ruta ? await leerDeStorage(n.ruta) : undefined);
    if (!n.drive_id) {
      const a = await leerAudio();
      if (!a) throw new Error("El audio ya no está guardado");
      n.drive_id = await subirADrive(token, carpetaPara(destino, n.nombre_drive), `${n.nombre_drive}.${extensionDeAudio(n.tipo)}`, a, n.tipo);
      await guardar({ drive_id: n.drive_id });
    }
    if (n.transcripcion === null) {
      const a = await leerAudio();
      if (!a) throw new Error("El audio ya no está guardado");
      n.transcripcion = await transcribir(a, n.tipo);
      await guardar({ transcripcion: n.transcripcion });
    }
    if (!n.texto_drive_id) {
      const encabezado = `${n.nombre_drive.replace(" · Nota de voz · ", " · Nota de voz del profe · ")}\n` +
        `(Transcripción automática: puede tener errores de palabras.)\n\n`;
      const texto = new TextEncoder().encode(encabezado + (n.transcripcion || "(La nota no tiene voz que se pueda transcribir.)") + "\n");
      const nombre = `${n.nombre_drive.replace(" · Nota de voz · ", " · Nota de voz (texto) · ")}.txt`;
      n.texto_drive_id = await subirADrive(token, carpetaPara(destino, n.nombre_drive), nombre, texto, "text/plain");
      await guardar({ texto_drive_id: n.texto_drive_id });
    }
    if (n.ruta) {
      await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${n.ruta}`, {
        method: "DELETE", headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
      });
      await guardar({ ruta: null, error: null });
    } else {
      await guardar({ error: null });
    }
  } catch (e) {
    console.error(e);
    await guardar({ error: String((e as Error).message).slice(0, 300), intentos: n.intentos + 1 });
  }
}

async function notaDeVoz(req: Request, form: FormData | null) {
  const estudiante = String(form?.get("estudiante") ?? "");
  const numeroTexto = String(form?.get("numero") ?? "");
  const duracion = Math.round(Number(form?.get("duracion") ?? 0));
  const archivo = form?.get("nota");
  if (!(await puedeClase(req, estudiante))) return responder({ error: "NO_AUTORIZADO" }, 403);
  const tipo = archivo instanceof File ? archivo.type.split(";")[0] : "";
  if (!(archivo instanceof File) || archivo.size === 0 || archivo.size > MAX_NOTA || !/^(audio|video)\/[a-z0-9.+-]+$/.test(tipo)) {
    return responder({ error: "NOTA_INVALIDA" }, 400);
  }
  const numero = /^\d{1,3}$/.test(numeroTexto) && Number(numeroTexto) >= 1 ? Number(numeroTexto) : null;
  const destinoNota = await carpetas(estudiante);
  if (!destinoNota) return responder({ error: "SIN_CARPETAS" }, 400);

  // Algunos teléfonos marcan la voz como video/mp4 o video/webm: es audio igual.
  const tipoAudio = tipo.replace(/^video\//, "audio/");
  const cuerpo = new Uint8Array(await archivo.arrayBuffer());
  const id = crypto.randomUUID();
  const ruta = `notas/${estudiante}/${id}.${extensionDeAudio(tipoAudio)}`;
  const nombre = `${await prefijo(estudiante, numero)}Nota de voz · ${fechaHoraBogota()}`;
  if (nombre.startsWith("Línea base") && !destinoNota.carpeta_linea_base) return responder({ error: "SIN_CARPETA_LINEA_BASE" }, 400);
  await guardarEnStorage(ruta, cuerpo, tipoAudio);
  const usuario = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SERVICE_KEY, Authorization: req.headers.get("Authorization") ?? "" },
  }).then((r) => r.json()).catch(() => null);
  await rest("pd_notas", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ id, estudiante_id: estudiante, numero, duracion_seg: duracion >= 0 && duracion <= 900 ? duracion : null,
      ruta, tipo: tipoAudio, nombre_drive: nombre, subida_por: usuario?.id ?? null }),
  });
  const nota: Nota = { id, estudiante_id: estudiante, numero, ruta, tipo: tipoAudio, nombre_drive: nombre,
    drive_id: null, transcripcion: null, texto_drive_id: null, intentos: 0 };
  let token: string | null = null;
  try { token = await tokenDeGoogle(); } catch (e) { console.error(e); }
  if (token) await completarNota(token, nota, cuerpo);
  else await rest(`pd_notas?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ error: "Google no entregó el permiso de Drive", intentos: 1 }) });
  return responder({ ok: true, en_drive: nota.drive_id !== null, transcrita: nota.transcripcion !== null, transcripcion: nota.transcripcion });
}

async function reintentarNotas(token: string) {
  const desde = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();
  const pendientes = await rest(`pd_notas?or=(drive_id.is.null,transcripcion.is.null,texto_drive_id.is.null)` +
    `&subida_en=gte.${desde}&intentos=lt.40&select=id,estudiante_id,numero,ruta,tipo,nombre_drive,drive_id,transcripcion,texto_drive_id,intentos&limit=10`) as Nota[];
  for (const n of pendientes) await completarNota(token, n);
}

async function abrir(req: Request, cuerpo: Record<string, unknown>) {
  const id = String(cuerpo.id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return responder({ error: "DATOS_INVALIDOS" }, 400);
  if (cuerpo.tipo === "casa") {
    if (!(await puedeCasa(req, id))) return responder({ error: "NO_AUTORIZADO" }, 403);
    const fila = (await rest(`casa_actividades?id=eq.${id}&select=ruta`))?.[0];
    if (!fila) return responder({ error: "NO_AUTORIZADO" }, 403);
    return responder({ url: await enlaceTemporal(fila.ruta) });
  }
  const tipo = cuerpo.tipo === "foto" ? "pd_fotos" : "pd_clases";
  const fila = (await rest(`${tipo}?id=eq.${id}&select=estudiante_id,ruta`))?.[0];
  if (!fila || !(await puedeClase(req, fila.estudiante_id))) return responder({ error: "NO_AUTORIZADO" }, 403);
  return responder({ url: await enlaceTemporal(fila.ruta) });
}

// Nombres y fechas de creación de TODOS los PDF de la carpeta (hasta 2000), para contar las clases.
async function listarNombresPdfs(token: string, carpeta: string): Promise<{ name: string; createdTime: string }[]> {
  const q = `'${carpeta}' in parents and mimeType = 'application/pdf' and trashed = false`;
  const todos: { name: string; createdTime: string }[] = [];
  let pagina = "";
  for (let i = 0; i < 2; i++) {
    const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&pageSize=1000` +
      `&fields=${encodeURIComponent("nextPageToken,files(name,createdTime)")}&supportsAllDrives=true&includeItemsFromAllDrives=true` +
      (pagina ? `&pageToken=${encodeURIComponent(pagina)}` : "");
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Drive no listó la carpeta: ${datos?.error?.message ?? r.status}`);
    todos.push(...(datos.files ?? []));
    pagina = datos.nextPageToken ?? "";
    if (!pagina) break;
  }
  return todos;
}

export type Progreso = { ciclo: number; clase: number; total: number; por_ciclo: Record<string, number>; clase_desde: string | null };

// Cuenta las clases de una carpeta: una clase = un número dentro de un ciclo, tenga uno o varios PDF.
// "Ciclo2_Sesion4_Guía" y "Ciclo2_Sesion4_Materiales" son la misma clase 4 del ciclo 2.
export function contarClases(archivos: { name: string; createdTime?: string }[]): Progreso | null {
  const clases = new Map<string, { ciclo: number; numero: number; desde: string | null }>();
  for (const a of archivos) {
    const numero = numeroDeClase(a.name);
    if (numero === null) continue;
    const ciclo = cicloDe(a.name);
    const k = `${ciclo}:${numero}`;
    const previo = clases.get(k);
    const desde = a.createdTime ?? null;
    if (!previo) clases.set(k, { ciclo, numero, desde });
    else if (desde && (!previo.desde || desde < previo.desde)) previo.desde = desde;
  }
  if (clases.size === 0) return null;
  const lista = [...clases.values()];
  const ciclo = Math.max(...lista.map((c) => c.ciclo));
  const actual = lista.filter((c) => c.ciclo === ciclo).sort((a, b) => b.numero - a.numero)[0];
  const por_ciclo: Record<string, number> = {};
  for (const c of lista) por_ciclo[String(c.ciclo)] = (por_ciclo[String(c.ciclo)] ?? 0) + 1;
  return { ciclo, clase: actual.numero, total: lista.length, por_ciclo, clase_desde: actual.desde };
}

// Guarda en pd_progreso (migración 045) el ciclo, la clase actual y el total real de clases.
async function guardarProgreso(token: string, estudiante: string, carpetaClases: string) {
  const p = contarClases(await listarNombresPdfs(token, carpetaClases));
  if (!p) {
    await rest(`pd_progreso?estudiante_id=eq.${estudiante}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
    return;
  }
  await rest("pd_progreso?on_conflict=estudiante_id", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ estudiante_id: estudiante, ...p, actualizado_en: new Date().toISOString() }),
  });
}

// Copia al panel los PDF de las dos últimas clases de un niño. Devuelve cuántos copió.
async function sincronizarEstudiante(token: string, estudiante: string, carpetaClases: string): Promise<number> {
  // El conteo no debe tumbar la copia de las clases (p. ej. si aún no se corrió la 045).
  try { await guardarProgreso(token, estudiante, carpetaClases); }
  catch (e) { console.error("progreso", estudiante, (e as Error).message); }
  const todos = (await listarPdfs(token, carpetaClases)).map((a) => ({ ...a, numero: numeroDeClase(a.name), ciclo: cicloDe(a.name) }));
  // Solo el ciclo más reciente: así "Ciclo2_Sesion3" va después de "Sesion7" del ciclo 1.
  const cicloActual = Math.max(1, ...todos.map((a) => a.ciclo));
  const pdfs = todos.filter((a) => a.ciclo === cicloActual);
  const numeros = pdfs.map((a) => a.numero).filter((n): n is number => n !== null);
  if (numeros.length === 0) return 0;
  const ultima = Math.max(...numeros);
  const recientes = pdfs.filter((a) => a.numero !== null && a.numero >= ultima - 1);
  const ya = await rest(`pd_clases?estudiante_id=eq.${estudiante}&select=drive_id,drive_modificado`) as { drive_id: string; drive_modificado: string }[];
  let copiados = 0;
  for (const a of recientes) {
    const previo = ya.find((x) => x.drive_id === a.id);
    if (previo && new Date(previo.drive_modificado).getTime() >= new Date(a.modifiedTime).getTime()) continue;
    if (Number(a.size ?? 0) > MAX_PDF) continue;
    const ruta = `clases/${estudiante}/${a.id}.pdf`;
    await guardarEnStorage(ruta, await bajarDeDrive(token, a.id), "application/pdf");
    await rest("pd_clases?on_conflict=drive_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        estudiante_id: estudiante, numero: a.numero, titulo: a.name.replace(/\.pdf$/i, "").slice(0, 200),
        drive_id: a.id, drive_modificado: a.modifiedTime, ruta, copiado_en: new Date().toISOString(),
      }),
    });
    copiados++;
  }
  // Lo que ya no está en el ciclo actual (o se borró del Drive) sale del panel.
  const vigentes = pdfs.map((a) => `"${a.id}"`).join(",");
  await rest(`pd_clases?estudiante_id=eq.${estudiante}&drive_id=not.in.(${vigentes})`, {
    method: "DELETE", headers: { Prefer: "return=minimal" },
  });
  return copiados;
}

// Copia a la pestaña Para casa los PDF de la subcarpeta "Para casa" (los 200 más nuevos).
async function sincronizarCasa(token: string, estudiante: string, carpetaClases: string): Promise<number> {
  const carpeta = await carpetaParaCasa(token, carpetaClases);
  if (!carpeta) return 0;
  const pdfs = (await listarPdfs(token, carpeta, 200));
  const ya = await rest(`casa_actividades?estudiante_id=eq.${estudiante}&select=drive_id,drive_modificado`) as { drive_id: string; drive_modificado: string }[];
  let copiados = 0;
  const clasesNuevas = new Set<number>();
  for (const a of pdfs) {
    const previo = ya.find((x) => x.drive_id === a.id);
    if (previo && new Date(previo.drive_modificado).getTime() >= new Date(a.modifiedTime).getTime()) continue;
    if (Number(a.size ?? 0) > MAX_PDF) continue;
    const ruta = `casa/${estudiante}/${a.id}.pdf`;
    await guardarEnStorage(ruta, await bajarDeDrive(token, a.id), "application/pdf");
    // Sin "publicada": al crearla la pone la base (casa_ajustes); al actualizarla se conserva.
    await rest("casa_actividades?on_conflict=drive_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        estudiante_id: estudiante, numero: numeroDeClase(a.name), tipo: tipoDeCasa(a.name), titulo: tituloDeCasa(a.name),
        drive_id: a.id, drive_modificado: a.modifiedTime, ruta, copiado_en: previo ? undefined : new Date().toISOString(),
      }),
    });
    copiados++;
    const n = numeroDeClase(a.name);
    if (n !== null) clasesNuevas.add(n);
  }
  // Lo que se borró del Drive (o ya no está entre las 200 más nuevas) sale de la app.
  const vigentes = pdfs.map((a) => `"${a.id}"`).join(",");
  await rest(`casa_actividades?estudiante_id=eq.${estudiante}` + (vigentes ? `&drive_id=not.in.(${vigentes})` : ""), {
    method: "DELETE", headers: { Prefer: "return=minimal" },
  });
  await sincronizarObjetivos(token, estudiante, carpeta, clasesNuevas);
  return copiados;
}

type FilaObjetivo = { id: string; numero: number; objetivo: string; estado: Estado; fuente: string; actualizado_en: string };

// Lee los archivos de objetivos nuevos o cambiados (migración 036). Lo que corrigió el profe no se
// pisa, y se escribe de vuelta en el archivo para que la tarea lo vea en la próxima clase.
async function sincronizarObjetivos(token: string, estudiante: string, carpeta: string, clasesNuevas: Set<number>) {
  const archivos = (await listarObjetivos(token, carpeta))
    .map((a) => ({ ...a, numero: numeroDeClase(a.name) }))
    .filter((a) => a.numero !== null) as (ArchivoTexto & { numero: number })[];
  const leidos = await rest(`casa_objetivos_archivos?estudiante_id=eq.${estudiante}&select=drive_id,drive_modificado`) as { drive_id: string; drive_modificado: string }[];
  const filas = await rest(`casa_objetivos?estudiante_id=eq.${estudiante}&select=id,numero,objetivo,estado,fuente,actualizado_en`) as FilaObjetivo[];
  const actividades = await rest(`casa_actividades?estudiante_id=eq.${estudiante}&select=id,numero,titulo,objetivo`) as { id: string; numero: number | null; titulo: string; objetivo: string | null }[];

  for (const a of archivos) {
    const previo = leidos.find((x) => x.drive_id === a.id);
    const cambio = !previo || new Date(previo.drive_modificado).getTime() < new Date(a.modifiedTime).getTime();
    const deClase = filas.filter((f) => f.numero === a.numero);
    const corregidas = deClase.filter((f) => f.fuente === "profe" &&
      (!previo || new Date(f.actualizado_en).getTime() > new Date(previo.drive_modificado).getTime()));
    if (!cambio && !corregidas.length && !clasesNuevas.has(a.numero)) continue;

    let texto = await bajarTexto(token, a);
    const leido = leerObjetivos(texto);
    let modificado = a.modifiedTime;

    if (cambio) {
      // Estados del agente: se guardan, salvo los que ya corrigió el profe.
      const nuevos = leido.estados.filter((e) => !deClase.some((f) => f.fuente === "profe" && sinTildes(f.objetivo) === sinTildes(e.objetivo)));
      if (nuevos.length) {
        await rest("casa_objetivos?on_conflict=estudiante_id,numero,objetivo", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify(nuevos.map((e) => {
            const igual = deClase.find((f) => sinTildes(f.objetivo) === sinTildes(e.objetivo));
            return { estudiante_id: estudiante, numero: a.numero, objetivo: igual?.objetivo ?? e.objetivo, estado: e.estado, fuente: "agente", actualizado_en: new Date().toISOString() };
          })),
        });
      }
      // Objetivos que ya no están en el archivo salen (si el archivo no se pudo leer, no se borra nada).
      const fuera = !leido.estados.length ? [] : deClase.filter((f) => !leido.estados.some((e) => sinTildes(e.objetivo) === sinTildes(f.objetivo)));
      if (fuera.length) {
        await rest(`casa_objetivos?id=in.(${fuera.map((f) => f.id).join(",")})`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
      }
    }

    // Qué objetivo refuerza cada actividad de esa clase.
    for (const act of actividades.filter((x) => x.numero === a.numero)) {
      const ref = leido.actividades.find((r) => mismaActividad(r.titulo, act.titulo));
      const objetivo = ref ? (leido.estados.find((e) => sinTildes(e.objetivo) === sinTildes(ref.objetivo))?.objetivo ?? ref.objetivo) : null;
      if ((act.objetivo ?? null) !== objetivo) {
        await rest(`casa_actividades?id=eq.${act.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ objetivo }) });
      }
    }

    // Correcciones del profe: de vuelta al archivo (solo si es texto; un Documento de Google no se toca).
    if (corregidas.length && a.mimeType.startsWith("text/")) {
      const estados = new Map(corregidas.map((f) => [sinTildes(f.objetivo), f.estado] as [string, Estado]));
      texto = corregirTexto(texto, estados, fechaHoraBogota());
      modificado = await reescribirTexto(token, a.id, texto);
    }

    await rest("casa_objetivos_archivos?on_conflict=drive_id", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ drive_id: a.id, estudiante_id: estudiante, numero: a.numero, drive_modificado: modificado }),
    });
  }

  // Archivos borrados del Drive: sus objetivos salen de la app.
  const vigentes = new Set(archivos.map((a) => a.id));
  const borrados = leidos.filter((x) => !vigentes.has(x.drive_id));
  for (const b of borrados) {
    const fila = (await rest(`casa_objetivos_archivos?drive_id=eq.${encodeURIComponent(b.drive_id)}&select=numero`))?.[0];
    await rest(`casa_objetivos_archivos?drive_id=eq.${encodeURIComponent(b.drive_id)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
    if (fila && !archivos.some((a) => a.numero === fila.numero)) {
      await rest(`casa_objetivos?estudiante_id=eq.${estudiante}&numero=eq.${fila.numero}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
    }
  }
}

async function reintentarFotos(token: string) {
  const desde = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
  const pendientes = await rest(`pd_fotos?drive_id=is.null&subida_en=gte.${desde}&select=id,estudiante_id,ruta,nombre_drive&limit=20`) as
    { id: string; estudiante_id: string; ruta: string; nombre_drive: string }[];
  for (const f of pendientes) {
    try {
      const destino = await carpetas(f.estudiante_id);
      if (!destino) continue;
      const tipo = f.ruta.endsWith(".png") ? "image/png" : f.ruta.endsWith(".webp") ? "image/webp" : f.ruta.endsWith(".heic") ? "image/heic" : "image/jpeg";
      const id = await subirADrive(token, carpetaPara(destino, f.nombre_drive), f.nombre_drive, await leerDeStorage(f.ruta), tipo);
      await rest(`pd_fotos?id=eq.${f.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ drive_id: id, drive_error: null }) });
    } catch (e) {
      await rest(`pd_fotos?id=eq.${f.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ drive_error: String((e as Error).message).slice(0, 300) }) });
    }
  }
}

async function sincronizar(req: Request, cuerpo: Record<string, unknown>) {
  const estudiante = String(cuerpo.estudiante ?? "");
  if (!(await puedeClase(req, estudiante))) return responder({ error: "NO_AUTORIZADO" }, 403);
  const destino = await carpetas(estudiante);
  if (!destino) return responder({ error: "SIN_CARPETAS" }, 400);
  const token = await tokenDeGoogle();
  const copiados = await sincronizarEstudiante(token, estudiante, destino.carpeta_clases);
  const casa = await sincronizarCasa(token, estudiante, destino.carpeta_clases);
  return responder({ ok: true, copiados, casa });
}

async function sincronizarTodo(req: Request) {
  const clave = Deno.env.get("TAREAS_CLAVE");
  if (!clave || clave.length < 20 || req.headers.get("x-clave-tareas") !== clave) return responder({ error: "NO_AUTORIZADO" }, 403);
  const token = await tokenDeGoogle();
  const todos = await rest("pd_drive?select=estudiante_id,carpeta_clases,estudiantes!inner(activo)&estudiantes.activo=is.true") as { estudiante_id: string; carpeta_clases: string }[];
  let copiados = 0;
  const errores: string[] = [];
  for (const x of todos) {
    try { copiados += await sincronizarEstudiante(token, x.estudiante_id, x.carpeta_clases); }
    catch (e) { errores.push(String((e as Error).message).slice(0, 120)); }
    try { copiados += await sincronizarCasa(token, x.estudiante_id, x.carpeta_clases); }
    catch (e) { errores.push(String((e as Error).message).slice(0, 120)); }
  }
  await reintentarFotos(token);
  await reintentarNotas(token);
  await reintentarAvisos(token);
  return responder({ ok: true, copiados, errores });
}

// {"accion": "carpetas_info", "ids": [...]}: nombre real de cada carpeta de Drive y de la carpeta que
// la contiene, para que administración vea en /admin/ que pegó el enlace correcto. Solo administración.
async function infoCarpetas(req: Request, cuerpo: Record<string, unknown>) {
  if (!(await esAdmin(req))) return responder({ error: "NO_AUTORIZADO" }, 403);
  const ids = [...new Set((Array.isArray(cuerpo.ids) ? cuerpo.ids : []).map(String))]
    .filter((x) => /^[A-Za-z0-9_-]{10,80}$/.test(x)).slice(0, 80);
  const token = await tokenDeGoogle();
  const cache = new Map<string, { name?: string; parents?: string[]; mimeType?: string; trashed?: boolean } | null>();
  const leer = async (id: string) => {
    if (!cache.has(id)) {
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?fields=${encodeURIComponent("name,parents,mimeType,trashed")}&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${token}` } });
      cache.set(id, r.ok ? await r.json().catch(() => null) : null);
    }
    return cache.get(id);
  };
  const carpetas: Record<string, unknown> = {};
  for (const id of ids) {
    const f = await leer(id);
    if (!f) { carpetas[id] = { error: "NO_ENCONTRADA" }; continue; }
    const padre = f.parents?.[0] ? await leer(f.parents[0]) : null;
    carpetas[id] = {
      nombre: f.name ?? "",
      dentro: padre?.name ?? null,
      es_carpeta: f.mimeType === "application/vnd.google-apps.folder",
      papelera: Boolean(f.trashed),
    };
  }
  return responder({ ok: true, carpetas });
}

// ---------- Borrar definitivamente (migración 042) ----------

// Llama una función de la base con la sesión de quien llama (así es_admin y auth.uid() son los suyos).
async function rpcComo(req: Request, funcion: string, args: unknown) {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${funcion}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const datos = await r.json().catch(() => null);
  if (!r.ok) {
    const codigo = String(datos?.message ?? "").match(/[A-Z_]{6,}/)?.[0] ?? "ERROR";
    throw Object.assign(new Error(codigo), { codigo });
  }
  return datos;
}

async function borrarDeStorage(rutas: string[]): Promise<boolean> {
  let ok = true;
  for (let i = 0; i < rutas.length; i += 100) {
    const r = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}`, {
      method: "DELETE",
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: rutas.slice(i, i + 100) }),
    });
    if (!r.ok) { ok = false; console.error("Storage no borró", r.status, await r.text().catch(() => "")); }
  }
  return ok;
}

async function borrarEstudiante(req: Request, cuerpo: Record<string, unknown>) {
  if (!(await esAdmin(req))) return responder({ error: "NO_AUTORIZADO" }, 403);
  const id = String(cuerpo.estudiante ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return responder({ error: "ESTUDIANTE_NO_EXISTE" }, 400);
  let r;
  try {
    r = await rpcComo(req, "adm_estudiante_borrar", { p_estudiante: id, p_codigo: String(cuerpo.codigo ?? "") });
  } catch (e) {
    return responder({ error: (e as { codigo?: string }).codigo ?? "ERROR" }, 409);
  }
  const rutas: string[] = r?.rutas ?? [];
  const archivos = rutas.length ? await borrarDeStorage(rutas) : true;
  return responder({ ok: true, archivos, sesiones: r?.sesiones ?? [] });
}

async function borrarCuenta(req: Request, cuerpo: Record<string, unknown>) {
  if (!(await esAdmin(req))) return responder({ error: "NO_AUTORIZADO" }, 403);
  const id = String(cuerpo.user ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return responder({ error: "CUENTA_NO_EXISTE" }, 400);
  try {
    await rpcComo(req, "adm_cuenta_borrar", { p_user: id, p_correo: String(cuerpo.correo ?? "") });
  } catch (e) {
    return responder({ error: (e as { codigo?: string }).codigo ?? "ERROR" }, 409);
  }
  // Sin su fila en `cuentas` ya no entra a nada; aquí se borra también su acceso con Google.
  const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${id}`, {
    method: "DELETE",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!r.ok && r.status !== 404) console.error("Auth no borró el usuario", r.status, await r.text().catch(() => ""));
  return responder({ ok: true, acceso: r.ok || r.status === 404 });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ error: "METODO" }, 405);
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const form = await req.formData().catch(() => null);
      return form?.has("nota") ? await notaDeVoz(req, form) : await foto(req, form);
    }
    const cuerpo = await req.json().catch(() => ({}));
    if (cuerpo.accion === "abrir") return await abrir(req, cuerpo);
    if (cuerpo.accion === "sincronizar") return await sincronizar(req, cuerpo);
    if (cuerpo.accion === "sincronizar_todo") return await sincronizarTodo(req);
    if (cuerpo.accion === "linea_base") return await avisoLineaBase(req, cuerpo);
    if (cuerpo.accion === "carpetas_info") return await infoCarpetas(req, cuerpo);
    if (cuerpo.accion === "borrar_estudiante") return await borrarEstudiante(req, cuerpo);
    if (cuerpo.accion === "borrar_cuenta") return await borrarCuenta(req, cuerpo);
    return responder({ error: "ACCION" }, 400);
  } catch (e) {
    console.error(e);
    // El motivo (sin claves: viene de Google, Drive o la base) ayuda a saber qué falta configurar.
    return responder({ error: "SERVIDOR", detalle: String((e as Error)?.message ?? e).slice(0, 200) }, 500);
  }
});
