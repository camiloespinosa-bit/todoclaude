// Función del servidor (Supabase Edge Function) del panel del docente: el puente con Google Drive.
// Ver profe/README.md.
//
// Acciones (todas por POST):
// - Foto del registro (formulario con "estudiante", "numero" y "foto"): la guarda en el bucket privado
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

// ---------- Acciones ----------

function fechaHoraBogota(d = new Date()) {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })
    .formatToParts(d);
  const v = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return `${v("year")}-${v("month")}-${v("day")} ${v("hour")}h${v("minute")}`;
}

async function carpetas(estudiante: string): Promise<{ carpeta_buzon: string; carpeta_clases: string } | null> {
  const filas = await rest(`pd_drive?estudiante_id=eq.${estudiante}&select=carpeta_buzon,carpeta_clases`);
  return filas?.[0] ?? null;
}

async function foto(req: Request, form: FormData | null) {
  const estudiante = String(form?.get("estudiante") ?? "");
  const numeroTexto = String(form?.get("numero") ?? "");
  const archivo = form?.get("foto");
  if (!(await puede(req, estudiante))) return responder({ error: "NO_AUTORIZADO" }, 403);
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
  const nombre = `${numero ? `Clase ${numero} · ` : ""}Registro · ${fechaHoraBogota()}.${extension}`;
  await guardarEnStorage(ruta, cuerpo, archivo.type);

  const usuario = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SERVICE_KEY, Authorization: req.headers.get("Authorization") ?? "" },
  }).then((r) => r.json()).catch(() => null);

  let driveId: string | null = null;
  let error: string | null = null;
  try {
    driveId = await subirADrive(await tokenDeGoogle(), destino.carpeta_buzon, nombre, cuerpo, archivo.type);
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
      n.drive_id = await subirADrive(token, destino.carpeta_buzon, `${n.nombre_drive}.${extensionDeAudio(n.tipo)}`, a, n.tipo);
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
      n.texto_drive_id = await subirADrive(token, destino.carpeta_buzon, nombre, texto, "text/plain");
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
  if (!(await puede(req, estudiante))) return responder({ error: "NO_AUTORIZADO" }, 403);
  const tipo = archivo instanceof File ? archivo.type.split(";")[0] : "";
  if (!(archivo instanceof File) || archivo.size === 0 || archivo.size > MAX_NOTA || !/^(audio|video)\/[a-z0-9.+-]+$/.test(tipo)) {
    return responder({ error: "NOTA_INVALIDA" }, 400);
  }
  const numero = /^\d{1,3}$/.test(numeroTexto) && Number(numeroTexto) >= 1 ? Number(numeroTexto) : null;
  if (!(await carpetas(estudiante))) return responder({ error: "SIN_CARPETAS" }, 400);

  // Algunos teléfonos marcan la voz como video/mp4 o video/webm: es audio igual.
  const tipoAudio = tipo.replace(/^video\//, "audio/");
  const cuerpo = new Uint8Array(await archivo.arrayBuffer());
  const id = crypto.randomUUID();
  const ruta = `notas/${estudiante}/${id}.${extensionDeAudio(tipoAudio)}`;
  const nombre = `${numero ? `Clase ${numero} · ` : ""}Nota de voz · ${fechaHoraBogota()}`;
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
  if (!fila || !(await puede(req, fila.estudiante_id))) return responder({ error: "NO_AUTORIZADO" }, 403);
  return responder({ url: await enlaceTemporal(fila.ruta) });
}

// Copia al panel los PDF de las dos últimas clases de un niño. Devuelve cuántos copió.
async function sincronizarEstudiante(token: string, estudiante: string, carpetaClases: string): Promise<number> {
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
  }
  // Lo que se borró del Drive (o ya no está entre las 200 más nuevas) sale de la app.
  const vigentes = pdfs.map((a) => `"${a.id}"`).join(",");
  await rest(`casa_actividades?estudiante_id=eq.${estudiante}` + (vigentes ? `&drive_id=not.in.(${vigentes})` : ""), {
    method: "DELETE", headers: { Prefer: "return=minimal" },
  });
  return copiados;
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
      const id = await subirADrive(token, destino.carpeta_buzon, f.nombre_drive, await leerDeStorage(f.ruta), tipo);
      await rest(`pd_fotos?id=eq.${f.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ drive_id: id, drive_error: null }) });
    } catch (e) {
      await rest(`pd_fotos?id=eq.${f.id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ drive_error: String((e as Error).message).slice(0, 300) }) });
    }
  }
}

async function sincronizar(req: Request, cuerpo: Record<string, unknown>) {
  const estudiante = String(cuerpo.estudiante ?? "");
  if (!(await puede(req, estudiante))) return responder({ error: "NO_AUTORIZADO" }, 403);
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
  const todos = await rest("pd_drive?select=estudiante_id,carpeta_clases") as { estudiante_id: string; carpeta_clases: string }[];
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
  return responder({ ok: true, copiados, errores });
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
    return responder({ error: "ACCION" }, 400);
  } catch (e) {
    console.error(e);
    // El motivo (sin claves: viene de Google, Drive o la base) ayuda a saber qué falta configurar.
    return responder({ error: "SERVIDOR", detalle: String((e as Error)?.message ?? e).slice(0, 200) }, 500);
  }
});
