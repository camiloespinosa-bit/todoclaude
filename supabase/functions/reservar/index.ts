// Función del servidor (Supabase Edge Function).
// - Sin "accion": recibe la reserva desde la página, la guarda con las reglas de la base de
//   datos y la sincroniza con Google Calendar.
// - Con "accion" (agenda, cancelar, mover, sincronizar, cerrados, cerrar, abrir, aviso): las usa el panel del docente.
// - Con accion "familia_reservar", "familia_cancelar" o "familia_mover": una familia registrada
//   reserva, cancela o reprograma desde su app (/familias/).
// - Con accion "recordatorios": la llama cada 15 minutos la tarea programada de Supabase
//   (pg_cron) para enviar los recordatorios de WhatsApp.
// - Con accion "limpiar_calendario": la llama una vez al día la tarea programada de Supabase
//   para borrar de Google Calendar los eventos de clases de hace más de 24 meses.
// Las acciones del panel exigen la sesión iniciada de un usuario que esté en la tabla
// `docentes`; las de las tareas programadas, su clave.
//
// Secretos que hay que configurar en Supabase (Edge Functions > Secrets):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN
//   GOOGLE_CALENDAR_ID (opcional, por defecto "primary": el calendario principal)
// Para WhatsApp (opcional: sin estos secretos no se envía nada):
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM (número de envío, +57...),
//   TWILIO_PLANTILLA_CONFIRMACION, TWILIO_PLANTILLA_DIA_ANTES, TWILIO_PLANTILLA_HORA_ANTES
//   (los ContentSid "HX..." de las plantillas aprobadas) y RECORDATORIOS_CLAVE (la misma
//   clave guardada en Vault para la tarea programada).
// Para la limpieza del calendario: TAREAS_CLAVE (la clave "clave_tareas" de Vault).
// SUPABASE_URL y la llave secreta los pone Supabase automáticamente.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
// Proyectos nuevos: SUPABASE_SECRET_KEYS (JSON con la llave "default").
// Proyectos con llaves antiguas: SUPABASE_SERVICE_ROLE_KEY.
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
const CALENDARIO = Deno.env.get("GOOGLE_CALENDAR_ID") ?? "primary";
const ZONA = "America/Bogota";
const SEDE = "Rionegro, Antioquia";
// Clases que se pueden reservar de una vez (5 días por semana durante 4 semanas).
const MAX_CLASES = 20;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Asistente = { nombre: string; correo: string; personas: number; programa: string | null };
type Sesion = {
  id: string;
  fecha: string;
  inicio: number;
  clase: "grupo" | "prueba";
  modalidad: "presencial" | "virtual";
  enlace_meet: string | null;
  asistentes: Asistente[];
};

function responder(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function rpc(funcion: string, parametros: Record<string, unknown>) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${funcion}`, {
    method: "POST",
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(parametros),
  });
  const datos = await r.json().catch(() => null);
  if (!r.ok) throw new Error(datos?.message ?? `Error ${r.status} en ${funcion}`);
  return datos;
}

async function tokenDeGoogle(): Promise<string> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: Deno.env.get("GOOGLE_CLIENT_ID")!,
      client_secret: Deno.env.get("GOOGLE_CLIENT_SECRET")!,
      refresh_token: Deno.env.get("GOOGLE_REFRESH_TOKEN")!,
      grant_type: "refresh_token",
    }),
  });
  const datos = await r.json();
  if (!r.ok) throw new Error(`Google no entregó el token: ${datos.error ?? r.status}`);
  return datos.access_token;
}

function fechaHora(fecha: string, minutos: number) {
  const h = String(Math.floor(minutos / 60)).padStart(2, "0");
  const m = String(minutos % 60).padStart(2, "0");
  return { dateTime: `${fecha}T${h}:${m}:00`, timeZone: ZONA };
}

// Arma el evento a partir de la base de datos (que es la fuente de verdad): así, aunque
// dos personas reserven al mismo tiempo, la lista de invitados queda completa.
function armarEvento(s: Sesion) {
  const minutos = s.clase === "grupo" ? 60 : 30;
  // Título corto, igual para todos los invitados. El cupo del grupo se ve en el panel, no en
  // el calendario de los estudiantes.
  const titulo = s.clase === "grupo"
    ? `Clase ${s.modalidad} · Gimnasio del Cerebro`
    : "Clase de prueba · Gimnasio del Cerebro";
  const descripcion = [
    "El cerebro se entrena como un músculo.",
    s.clase === "grupo" ? "Tu clase en El Gimnasio del Cerebro." : "Tu clase de prueba gratuita en El Gimnasio del Cerebro (30 minutos).",
    s.modalidad === "presencial" ? `Sede: ${SEDE}.` : "Clase virtual: entra con el enlace de Google Meet de este evento.",
    "",
    "¿Necesitas cambiarla? Escríbenos por WhatsApp: https://wa.me/573014916120",
    "https://gimnasiodelcerebro.co",
  ].join("\n");
  return {
    summary: titulo,
    description: descripcion,
    location: s.modalidad === "presencial" ? SEDE : undefined,
    start: fechaHora(s.fecha, s.inicio),
    end: fechaHora(s.fecha, s.inicio + minutos),
    attendees: s.asistentes.map((a) => ({ email: a.correo, displayName: a.nombre })),
    // Los estudiantes de un grupo no ven los correos de los demás.
    guestsCanSeeOtherGuests: false,
    guestsCanInviteOthers: false,
  };
}

async function sincronizarSesion(id: string, token: string): Promise<string | null> {
  const sesion: Sesion = await rpc("detalle_sesion", { p_sesion: id });
  // El id del evento es el de la sesión sin guiones (solo 0-9 y a-f, válido para Google).
  const idEvento = sesion.id.replaceAll("-", "");
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDARIO)}/events`;
  const cabeceras = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  // Sin asistentes (todos cancelaron): se borra el evento y Google avisa a los invitados.
  if (sesion.asistentes.length === 0) {
    const borrar = await fetch(`${base}/${idEvento}?sendUpdates=all`, { method: "DELETE", headers: cabeceras });
    // 404 o 410: el evento no existía o ya estaba borrado.
    if (!borrar.ok && borrar.status !== 404 && borrar.status !== 410) {
      const error = await borrar.json().catch(() => null);
      throw new Error(`Google no borró el evento: ${error?.error?.message ?? borrar.status}`);
    }
    await rpc("quitar_evento", { p_sesion: sesion.id });
    return null;
  }

  const evento = armarEvento(sesion);

  const crear = await fetch(`${base}?conferenceDataVersion=1&sendUpdates=all`, {
    method: "POST",
    headers: cabeceras,
    body: JSON.stringify({
      id: idEvento,
      ...evento,
      ...(sesion.modalidad === "virtual"
        ? { conferenceData: { createRequest: { requestId: sesion.id, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
        : {}),
    }),
  });

  let resultado;
  if (crear.status === 409) {
    // El evento ya existe: alguien más ya reservó en este grupo, o es una clase que antes se
    // quedó sin estudiantes y se borró (Google guarda el id del evento borrado como "cancelado").
    // Se actualizan los invitados y se vuelve a poner "confirmado": sin eso, el evento seguía
    // borrado, no aparecía en el calendario y al estudiante no le llegaba el correo.
    const actualizar = await fetch(`${base}/${idEvento}?sendUpdates=all`, {
      method: "PATCH",
      headers: cabeceras,
      body: JSON.stringify({ ...evento, status: "confirmed" }),
    });
    resultado = await actualizar.json();
    if (!actualizar.ok) throw new Error(`Google no actualizó el evento: ${resultado.error?.message ?? actualizar.status}`);
  } else {
    resultado = await crear.json();
    if (!crear.ok) throw new Error(`Google no creó el evento: ${resultado.error?.message ?? crear.status}`);
  }

  const meet: string | null = resultado.hangoutLink ?? sesion.enlace_meet ?? null;
  await rpc("guardar_evento", { p_sesion: sesion.id, p_evento: idEvento, p_meet: meet });
  return meet;
}

// ---------- WhatsApp (Twilio) ----------
type TipoWhatsApp = "confirmacion" | "dia_antes" | "hora_antes";

const PLANTILLAS: Record<TipoWhatsApp, string | undefined> = {
  confirmacion: Deno.env.get("TWILIO_PLANTILLA_CONFIRMACION"),
  dia_antes: Deno.env.get("TWILIO_PLANTILLA_DIA_ANTES"),
  hora_antes: Deno.env.get("TWILIO_PLANTILLA_HORA_ANTES"),
};

function whatsappListo(tipo: TipoWhatsApp) {
  return Boolean(Deno.env.get("TWILIO_ACCOUNT_SID") && Deno.env.get("TWILIO_AUTH_TOKEN") && Deno.env.get("TWILIO_WHATSAPP_FROM") && PLANTILLAS[tipo]);
}

// Números de Colombia de 10 dígitos reciben el +57.
function enE164(telefono: string) {
  const digitos = String(telefono).replace(/\D/g, "");
  return `+${digitos.length === 10 ? `57${digitos}` : digitos}`;
}

async function enviarWhatsApp(tipo: TipoWhatsApp, telefono: string, variables: string[]) {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID")!;
  const cuerpo = new URLSearchParams({
    From: `whatsapp:${enE164(Deno.env.get("TWILIO_WHATSAPP_FROM")!)}`,
    To: `whatsapp:${enE164(telefono)}`,
    ContentSid: PLANTILLAS[tipo]!,
    ContentVariables: JSON.stringify(Object.fromEntries(variables.map((v, i) => [String(i + 1), v]))),
  });
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${sid}:${Deno.env.get("TWILIO_AUTH_TOKEN")}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: cuerpo,
  });
  if (!r.ok) {
    const error = await r.json().catch(() => null);
    throw new Error(`Twilio no envió el WhatsApp (${tipo}): ${error?.code ?? r.status} ${error?.message ?? ""}`);
  }
}

function textoHora(minutos: number) {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  const sufijo = h < 12 ? "a.m." : h === 12 && m === 0 ? "m." : "p.m.";
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${sufijo}`;
}

function fechaLarga(fecha: string) {
  // Sin la coma que agrega Intl ("miércoles, 4 de noviembre"), que suena rara dentro de una frase.
  return new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" })
    .format(new Date(`${fecha}T12:00:00Z`)).replace(",", "");
}

const NOMBRE_CLASE: Record<string, string> = { prueba: "clase de prueba gratis", clase: "clase de 1 hora", bloque: "bloque de 2 horas" };

function lugar(modalidad: string, meet: string | null) {
  if (modalidad === "presencial") return "en nuestra sede de Rionegro";
  return meet ? `por Google Meet: ${meet}` : "por Google Meet (el enlace está en la invitación de tu calendario)";
}

async function confirmarPorWhatsApp(datos: Record<string, unknown>, sesiones: string[], meet: string | null) {
  if (!datos.acepta_whatsapp || !whatsappListo("confirmacion")) return;
  try {
    await enviarWhatsApp("confirmacion", String(datos.telefono), [
      String(datos.nombre).trim(),
      NOMBRE_CLASE[String(datos.tipo)],
      fechaLarga(String(datos.fecha)),
      textoHora(Number(datos.inicio)),
      lugar(String(datos.modalidad), meet),
    ]);
    const ids = await rpc("reservas_recientes", { p_sesiones: sesiones, p_correo: datos.correo });
    if (ids?.length) await rpc("marcar_whatsapp", { p_ids: ids, p_tipo: "confirmacion" });
  } catch (e) {
    // El WhatsApp es un extra: si falla, la reserva y el calendario ya quedaron bien.
    console.error(e);
  }
}

type Pendiente = { ids: string[]; tipo: string; nombre: string; telefono: string; fecha: string; inicio: number; modalidad: string; enlace_meet: string | null };

async function recordatorios(req: Request) {
  const clave = Deno.env.get("RECORDATORIOS_CLAVE");
  if (!clave || clave.length < 20 || req.headers.get("x-clave-recordatorios") !== clave) {
    return responder({ error: "NO_AUTORIZADO" }, 401);
  }
  const pendientes: Record<"dia_antes" | "hora_antes", Pendiente[]> = await rpc("whatsapp_pendientes", {});
  const resultado = { dia_antes: 0, hora_antes: 0, errores: 0 };
  for (const tipo of ["dia_antes", "hora_antes"] as const) {
    if (!whatsappListo(tipo)) continue;
    for (const p of pendientes[tipo]) {
      const variables = tipo === "dia_antes"
        ? [p.nombre, NOMBRE_CLASE[p.tipo], textoHora(p.inicio), lugar(p.modalidad, p.enlace_meet)]
        : [p.nombre, textoHora(p.inicio), lugar(p.modalidad, p.enlace_meet)];
      try {
        await enviarWhatsApp(tipo, p.telefono, variables);
        await rpc("marcar_whatsapp", { p_ids: p.ids, p_tipo: tipo });
        resultado[tipo]++;
      } catch (e) {
        // No se marca: se reintenta en la siguiente ejecución mientras siga a tiempo.
        console.error(e);
        resultado.errores++;
      }
    }
  }
  return responder(resultado);
}

// Borra de Google Calendar los eventos de clases de hace más de 24 meses, sin avisar a los
// invitados (la clase ya pasó hace mucho). Después la tarea de la base de datos borra la sesión.
async function limpiarCalendario(req: Request) {
  const clave = Deno.env.get("TAREAS_CLAVE");
  if (!clave || clave.length < 20 || req.headers.get("x-clave-tareas") !== clave) {
    return responder({ error: "NO_AUTORIZADO" }, 401);
  }
  const ids: string[] = await rpc("eventos_vencidos", {});
  if (!ids.length) return responder({ borrados: 0, errores: 0 });
  const token = await tokenDeGoogle();
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDARIO)}/events`;
  const resultado = { borrados: 0, errores: 0 };
  for (const id of ids) {
    const r = await fetch(`${base}/${id.replaceAll("-", "")}?sendUpdates=none`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    // 404 o 410: ya no estaba en el calendario (por ejemplo, borrado a mano).
    if (!r.ok && r.status !== 404 && r.status !== 410) {
      const error = await r.json().catch(() => null);
      console.error(`Google no borró el evento viejo ${id}: ${error?.error?.message ?? r.status}`);
      resultado.errores++;
      continue;
    }
    await rpc("quitar_evento", { p_sesion: id });
    resultado.borrados++;
  }
  return responder(resultado);
}

function codigoDeError(e: unknown) {
  // Las reglas de la base de datos devuelven códigos como SIN_CUPO u OTRA_MODALIDAD.
  const mensaje = (e as Error).message;
  if (/^[A-Z_]+$/.test(mensaje)) return mensaje;
  console.error(e);
  return "ERROR";
}

// Id del usuario que inició sesión en Supabase Auth (o null).
async function usuarioDe(req: Request): Promise<string | null> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const usuario = await r.json();
  return usuario?.id ?? null;
}

// Confirma que quien llama inició sesión en Supabase Auth y es docente.
async function esDocente(req: Request): Promise<boolean> {
  const id = await usuarioDe(req);
  return id ? (await rpc("es_docente", { p_user: id })) === true : false;
}

async function sincronizarVarias(sesiones: string[]) {
  const token = await tokenDeGoogle();
  let meet: string | null = null;
  let fallo: unknown = null;
  // Se sincronizan TODAS las sesiones (antes, en clases virtuales, "??=" se saltaba las demás
  // apenas la primera daba enlace de Meet: al mover una clase, el evento viejo quedaba con el
  // estudiante). Si una falla, las otras igual se intentan. Se devuelve el enlace de la primera.
  for (const id of sesiones) {
    try {
      const enlace = await sincronizarSesion(id, token);
      meet ??= enlace;
    } catch (e) {
      console.error(e);
      fallo ??= e;
    }
  }
  if (fallo) throw fallo;
  return meet;
}

async function reservar(datos: Record<string, unknown>, req: Request) {
  // Administración y docentes (con su sesión de Google) pueden reservar sin las 24 horas de
  // anticipación, por ejemplo para dentro de 10 minutos (migración 034). El público no.
  const equipo = await esDocente(req);
  // Campo trampa: las personas no lo ven; si viene lleno, es un robot.
  if (datos.sitio_web) return responder({ ok: true, calendario: false });
  // Prueba de la autorización de datos (Ley 1581): la página envía la versión de la
  // política que la persona aceptó. Sin ella no se guarda la reserva.
  if (typeof datos.politica_version !== "string" || !datos.politica_version) {
    return responder({ error: "AUTORIZACION_REQUERIDA" }, 409);
  }

  // Una o varias clases (varios días y repetir semanas). Cada una se reserva por separado
  // con las mismas reglas: las que no se puedan quedan en "resultados" con su motivo.
  const items: { fecha: unknown; inicio: unknown }[] = Array.isArray(datos.items)
    ? datos.items
    : [{ fecha: datos.fecha, inicio: datos.inicio }];
  if (!items.length || items.length > MAX_CLASES || (datos.tipo === "prueba" && items.length > 1)) {
    return responder({ error: "DEMASIADAS_CLASES" }, 409);
  }
  const serie = items.length > 1 ? crypto.randomUUID() : null;

  const sesiones: string[] = [];
  const resultados: { fecha: unknown; inicio: unknown; ok: boolean; error?: string }[] = [];
  for (const item of items) {
    try {
      const r = await rpc(equipo ? "reservar_equipo" : "reservar", {
        p_tipo: datos.tipo,
        p_modalidad: datos.modalidad,
        p_fecha: item.fecha,
        p_inicio: item.inicio,
        p_nombre: datos.nombre,
        p_telefono: String(datos.telefono ?? "").replace(/[\s-]/g, ""),
        p_correo: datos.correo,
        p_programa: datos.programa,
        p_personas: datos.personas ?? 1,
        p_acepta_whatsapp: Boolean(datos.acepta_whatsapp),
        p_politica: datos.politica_version.slice(0, 20),
        p_serie: serie,
      });
      sesiones.push(...r.sesiones);
      resultados.push({ fecha: item.fecha, inicio: item.inicio, ok: true });
    } catch (e) {
      resultados.push({ fecha: item.fecha, inicio: item.inicio, ok: false, error: codigoDeError(e) });
    }
  }
  const primera = resultados.find((r) => r.ok);
  if (!primera) {
    const codigo = resultados[0].error ?? "ERROR";
    return responder({ error: codigo, resultados }, codigo === "ERROR" ? 500 : 409);
  }

  // Las reservas ya quedaron guardadas. Si Google falla, no se pierden: se informa y el
  // docente las puede reenviar al calendario desde su panel.
  let meet: string | null = null;
  let calendario = true;
  try {
    meet = await sincronizarVarias(sesiones);
  } catch (e) {
    console.error(e);
    calendario = false;
  }
  await confirmarPorWhatsApp({ ...datos, fecha: primera.fecha, inicio: primera.inicio }, sesiones, meet);
  return responder({ ok: true, calendario, meet, resultados });
}

// Una familia registrada reserva las clases de su hijo desde su app (/familias/). Sin formulario:
// fam_reservar (migración 031) toma los datos del registro, revisa que la ficha sea suya y marca
// la ficha en la reserva. Las reglas de cupo, fase, modalidad y 24 horas son las de siempre.
async function familiaReservar(req: Request, datos: Record<string, unknown>) {
  const usuario = await usuarioDe(req);
  if (!usuario) return responder({ error: "NO_AUTORIZADO" }, 401);
  const items: { fecha: unknown; inicio: unknown }[] = Array.isArray(datos.items) ? datos.items : [];
  if (!items.length || items.length > MAX_CLASES) return responder({ error: "DEMASIADAS_CLASES" }, 409);
  const serie = items.length > 1 ? crypto.randomUUID() : null;

  const sesiones: string[] = [];
  const resultados: { fecha: unknown; inicio: unknown; ok: boolean; error?: string }[] = [];
  let contacto: Record<string, unknown> | null = null;
  for (const item of items) {
    try {
      const r = await rpc("fam_reservar", {
        p_user: usuario,
        p_estudiante: datos.estudiante,
        p_tipo: datos.tipo,
        p_modalidad: datos.modalidad,
        p_fecha: item.fecha,
        p_inicio: item.inicio,
        p_serie: serie,
      });
      sesiones.push(...r.sesiones);
      contacto ??= r;
      resultados.push({ fecha: item.fecha, inicio: item.inicio, ok: true });
    } catch (e) {
      const codigo = codigoDeError(e);
      // Si la ficha no es suya, no se sigue intentando con las demás fechas.
      if (codigo === "NO_AUTORIZADO") return responder({ error: codigo }, 401);
      resultados.push({ fecha: item.fecha, inicio: item.inicio, ok: false, error: codigo });
    }
  }
  const primera = resultados.find((r) => r.ok);
  if (!primera || !contacto) {
    const codigo = resultados[0]?.error ?? "ERROR";
    return responder({ error: codigo, resultados }, codigo === "ERROR" ? 500 : 409);
  }

  let meet: string | null = null;
  let calendario = true;
  try {
    meet = await sincronizarVarias(sesiones);
  } catch (e) {
    console.error(e);
    calendario = false;
  }
  await confirmarPorWhatsApp({
    ...contacto, tipo: datos.tipo, modalidad: datos.modalidad, fecha: primera.fecha, inicio: primera.inicio,
  }, sesiones, meet);
  return responder({ ok: true, calendario, meet, resultados });
}

// La familia cancela o reprograma una clase de su hijo desde su app (migración 032). Solo sus
// fichas y hasta el límite de tiempo antes de la clase (fam_limite_cambio); la base de datos lo revisa.
async function familiaCambiar(req: Request, datos: Record<string, unknown>) {
  const usuario = await usuarioDe(req);
  if (!usuario) return responder({ error: "NO_AUTORIZADO" }, 401);
  let sesiones: string[] = [];
  try {
    const r = datos.accion === "familia_cancelar"
      ? await rpc("fam_cancelar", { p_user: usuario, p_reserva: datos.reserva })
      : await rpc("fam_mover", { p_user: usuario, p_reserva: datos.reserva, p_fecha: datos.fecha, p_inicio: datos.inicio });
    sesiones = r.sesiones ?? [];
  } catch (e) {
    const codigo = codigoDeError(e);
    return responder({ error: codigo }, codigo === "NO_AUTORIZADO" ? 401 : codigo === "ERROR" ? 500 : 409);
  }
  try {
    await sincronizarVarias(sesiones);
    return responder({ ok: true, calendario: true });
  } catch (e) {
    console.error(e);
    return responder({ ok: true, calendario: false });
  }
}

function sumarDias(fecha: string, dias: number) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function diasEntre(desde: string, hasta: string) {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86400000);
}

// Mueve la reserva de un estudiante a otra fecha y hora. Con "siguientes", también mueve
// las siguientes clases de su serie que son el mismo día de la semana y a la misma hora,
// los mismos días hacia adelante o atrás (por ejemplo, de martes 3 p.m. a jueves 4 p.m.).
// Cada una se mueve por separado: si una no se puede, las demás sí se mueven.
async function mover(datos: Record<string, unknown>) {
  type Clase = { id: string; fecha: string; inicio: number };
  const fecha = String(datos.fecha);
  const inicio = Number(datos.inicio);
  let clases: Clase[] = [{ id: String(datos.reserva), fecha, inicio }];
  if (datos.siguientes) {
    const serie: Clase[] = await rpc("serie_siguientes", { p_reserva: datos.reserva });
    const esta = serie.find((c) => c.id === datos.reserva);
    if (esta) {
      const dias = diasEntre(esta.fecha, fecha);
      clases = serie.map((c) => ({ id: c.id, fecha: sumarDias(c.fecha, dias), inicio }));
    }
  }

  const sesiones = new Set<string>();
  const resultados: { desde?: { fecha: string; inicio: number }; fecha: string; inicio: number; ok: boolean; error?: string }[] = [];
  for (const c of clases) {
    try {
      const r = await rpc("mover_reserva_equipo", { p_reserva: c.id, p_fecha: c.fecha, p_inicio: c.inicio });
      for (const id of r.sesiones ?? []) sesiones.add(id);
      resultados.push({ desde: r.desde, fecha: c.fecha, inicio: c.inicio, ok: true });
    } catch (e) {
      resultados.push({ fecha: c.fecha, inicio: c.inicio, ok: false, error: codigoDeError(e) });
    }
  }
  if (!resultados.some((r) => r.ok)) return responder({ error: resultados[0].error ?? "ERROR", resultados }, 409);

  try {
    await sincronizarVarias([...sesiones]);
    return responder({ ok: true, calendario: true, resultados });
  } catch (e) {
    console.error(e);
    return responder({ ok: true, calendario: false, resultados });
  }
}

async function panel(req: Request, datos: Record<string, unknown>) {
  if (!(await esDocente(req))) return responder({ error: "NO_AUTORIZADO" }, 401);

  try {
    if (datos.accion === "agenda") {
      const [sesiones, cerrados, bloqueos] = await Promise.all([
        rpc("panel_agenda", { p_desde: datos.desde, p_hasta: datos.hasta }),
        rpc("dias_cerrados_entre", { p_desde: datos.desde, p_hasta: datos.hasta }),
        rpc("bloqueos_entre", { p_desde: datos.desde, p_hasta: datos.hasta }),
      ]);
      return responder({ sesiones, cerrados, bloqueos });
    }
    if (datos.accion === "cerrados") {
      const [cerrados, bloqueos] = await Promise.all([
        rpc("dias_cerrados_entre", { p_desde: datos.desde, p_hasta: datos.hasta }),
        rpc("bloqueos_entre", { p_desde: datos.desde, p_hasta: datos.hasta }),
      ]);
      return responder({ cerrados, bloqueos });
    }
    if (datos.accion === "cerrar") {
      // Con hora de inicio y fin se bloquean solo esas horas de un día; sin ellas, días completos.
      const r = datos.inicio != null && datos.fin != null
        ? await rpc("cerrar_horas", {
          p_fecha: datos.desde,
          p_inicio: datos.inicio,
          p_fin: datos.fin,
          p_motivo: datos.motivo,
          p_cancelar: Boolean(datos.cancelar),
        })
        : await rpc("cerrar_dias", {
          p_desde: datos.desde,
          p_hasta: datos.hasta,
          p_motivo: datos.motivo,
          p_cancelar: Boolean(datos.cancelar),
        });
      // Sin cerrar: hay reservas y el docente aún no confirmó cancelarlas.
      if (!r.cerrado || !r.sesiones?.length) return responder({ ...r, calendario: true });
      try {
        await sincronizarVarias(r.sesiones);
        return responder({ ...r, calendario: true });
      } catch (e) {
        console.error(e);
        return responder({ ...r, calendario: false });
      }
    }
    if (datos.accion === "abrir") {
      if (datos.bloqueo) await rpc("abrir_horas", { p_bloqueo: datos.bloqueo });
      else await rpc("abrir_dia", { p_fecha: datos.fecha });
      return responder({ ok: true });
    }
    if (datos.accion === "cancelar") {
      const { sesiones } = await rpc("cancelar_reserva", { p_reserva: datos.reserva });
      try {
        await sincronizarVarias(sesiones ?? []);
        return responder({ ok: true, calendario: true });
      } catch (e) {
        console.error(e);
        return responder({ ok: true, calendario: false });
      }
    }
    if (datos.accion === "mover") return mover(datos);
    if (datos.accion === "sincronizar") {
      try {
        const meet = await sincronizarVarias([String(datos.sesion)]);
        return responder({ ok: true, calendario: true, meet });
      } catch (e) {
        // Lo que dijo Google se muestra en el panel, junto al botón, para saber qué arreglar.
        console.error(e);
        return responder({ error: "GOOGLE", detalle: String((e as Error).message ?? e).slice(0, 300) }, 502);
      }
    }
    if (datos.accion === "aviso") {
      await rpc("marcar_aviso", { p_reserva: datos.reserva, p_tipo: datos.tipo });
      return responder({ ok: true });
    }
  } catch (e) {
    const codigo = codigoDeError(e);
    return responder({ error: codigo }, codigo === "ERROR" ? 500 : 409);
  }
  return responder({ error: "ACCION_INVALIDA" }, 400);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ error: "METODO_INVALIDO" }, 405);

  let datos;
  try {
    datos = await req.json();
  } catch {
    return responder({ error: "DATOS_INVALIDOS" }, 400);
  }

  if (datos.accion === "recordatorios") return recordatorios(req);
  if (datos.accion === "limpiar_calendario") return limpiarCalendario(req);
  if (datos.accion === "familia_reservar") return familiaReservar(req, datos);
  if (datos.accion === "familia_cancelar" || datos.accion === "familia_mover") return familiaCambiar(req, datos);
  return datos.accion ? panel(req, datos) : reservar(datos, req);
});
