// Función del servidor (Supabase Edge Function) del diagnóstico de oído: califica la lectura con IA.
// Ver diagnostico/README.md y la migración 046.
//
// Dos maneras, según los secretos que haya:
// - Con AZURE_SPEECH_KEY: evaluación de pronunciación de Azure (puntaje por palabra y por sonido).
// - Si no (lo normal hoy, 23 dic: Azure no le abrió la cuenta a Camilo): se transcribe con OpenAI
//   (OPENAI_API_KEY, la misma de las notas de voz de `clases`) SIN darle la frase esperada, y se
//   compara palabra por palabra con la frase. Mide si una máquina entiende lo que dijo, no los sonidos.
//   Ojo: el transcriptor puede "corregir" una palabra mal dicha si la adivina por contexto, así que el
//   resultado puede salir algo mejor de lo real. Se valida en el piloto contra el oído del docente.
//
// POST con el audio de UNA frase en el cuerpo (WAV PCM 16 kHz mono, máximo 30 segundos) y en el enlace
// ?intento=<uuid>&item=<id>. Exige la sesión (Authorization: Bearer ...) de la persona dueña del intento.
// Guarda la grabación en el bucket privado `diagnostico` (para comparar la IA con el oído del docente
// en el piloto) y lo que dijo la IA en diag_respuestas. Devuelve solo {ok: true}: el resultado se ve
// al terminar.
//
// Secretos (Edge Functions > Secrets):
//   OPENAI_API_KEY: ya existe (notas de voz de `clases`). Se usa si no hay clave de Azure.
//   AZURE_SPEECH_KEY (opcional): la clave del servicio de voz de Azure (KEY 1).
//   AZURE_SPEECH_REGION: la región del servicio, por ejemplo eastus.
//   AZURE_SPEECH_ENDPOINT (opcional): si Azure muestra un "Endpoint" propio del recurso
//     (https://<nombre>.cognitiveservices.azure.com), se usa ese en vez del de la región.
// SUPABASE_URL y la llave secreta los pone Supabase automáticamente.
// Verify JWT: apagado (la función revisa la sesión ella misma), igual que `clases` y `reservar`.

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
const AZURE_KEY = Deno.env.get("AZURE_SPEECH_KEY") ?? "";
const AZURE_REGION = Deno.env.get("AZURE_SPEECH_REGION") ?? "eastus";
const AZURE_ENDPOINT = (Deno.env.get("AZURE_SPEECH_ENDPOINT") ?? "").replace(/\/+$/, "");
const OPENAI_KEY = Deno.env.get("OPENAI_API_KEY") ?? "";
const MODELO_VOZ = "gpt-4o-mini-transcribe";
const MAX_AUDIO = 1024 * 1024; // 1 MB = unos 30 s de WAV a 16 kHz

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function responder(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function rest(ruta: string, opciones: RequestInit = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
    ...opciones,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(opciones.headers ?? {}) },
  });
  const datos = await r.json().catch(() => null);
  if (!r.ok) throw new Error(datos?.message ?? `Error ${r.status} en ${ruta}`);
  return datos;
}

// Quién llama, según su sesión.
async function usuario(req: Request): Promise<string | null> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  return (await r.json().catch(() => null))?.id ?? null;
}

function base64(texto: string) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(texto)));
}

// Llama a Azure. Devuelve las palabras con su puntaje y tipo de error, y el puntaje de la frase.
async function evaluar(audio: Uint8Array<ArrayBuffer>, referencia: string) {
  const base = AZURE_ENDPOINT
    ? `${AZURE_ENDPOINT}/stt/speech/recognition/conversation/cognitiveservices/v1`
    : `https://${AZURE_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1`;
  const parametros = {
    ReferenceText: referencia,
    GradingSystem: "HundredMark",
    Granularity: "Phoneme",
    Dimension: "Comprehensive",
    EnableMiscue: "True",
  };
  const r = await fetch(`${base}?language=en-US&format=detailed`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": AZURE_KEY,
      "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
      "Pronunciation-Assessment": base64(JSON.stringify(parametros)),
      Accept: "application/json",
    },
    body: audio,
  });
  const datos = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`Azure ${r.status}: ${JSON.stringify(datos)?.slice(0, 300)}`);
  if (datos?.RecognitionStatus !== "Success" || !datos?.NBest?.length) {
    // No se oyó nada: todas las palabras quedan como no leídas.
    return { palabras: referencia.split(/\s+/).map((w) => ({ w: w.replace(/[^\w']/g, "").toLowerCase(), acc: 0, err: "Omission" })), puntaje: 0 };
  }
  const mejor = datos.NBest[0];
  const pa = mejor.PronunciationAssessment ?? mejor;
  const palabras = (mejor.Words ?? []).map((p: Record<string, any>) => {
    const e = p.PronunciationAssessment ?? p;
    return { w: String(p.Word ?? "").toLowerCase(), acc: Number(e.AccuracyScore ?? 0), err: String(e.ErrorType ?? "None") };
  });
  return { palabras, puntaje: Number(pa.AccuracyScore ?? 0) };
}

// Palabras en minúsculas, sin signos (deja el apóstrofo), igual que diag_palabras en la base.
function palabrasDe(t: string): string[] {
  return t.toLowerCase().replace(/’/g, "'").replace(/[^a-z0-9' ]+/g, " ").trim().split(/\s+/).filter(Boolean);
}

// Si la frase dice "it's" y el transcriptor escribió "it is", se juntan para que cuente igual.
const CONTRACCIONES: Record<string, string> = { is: "'s", has: "'s", am: "'m", would: "'d", had: "'d", are: "'re", will: "'ll", not: "n't" };
function unirContracciones(dicho: string[], ref: string[]): string[] {
  const enFrase = new Set(ref);
  const sal: string[] = [];
  for (let i = 0; i < dicho.length; i++) {
    const sig = dicho[i + 1];
    const unida = sig && CONTRACCIONES[sig] ? (sig === "not" ? dicho[i] + "n't" : dicho[i] + CONTRACCIONES[sig]) : "";
    if (unida && enFrase.has(unida)) { sal.push(unida); i++; } else sal.push(dicho[i]);
  }
  return sal;
}

// Transcribe con OpenAI sin pista de la frase y alinea (subsecuencia común más larga) con la frase:
// cada palabra de la frase que aparece en orden cuenta como entendida; las demás, como mal dichas.
async function transcribirYComparar(audio: Uint8Array<ArrayBuffer>, referencia: string) {
  const form = new FormData();
  form.append("file", new Blob([audio], { type: "audio/wav" }), "lectura.wav");
  form.append("model", MODELO_VOZ);
  form.append("language", "en");
  form.append("response_format", "json");
  const r = await fetch("https://api.openai.com/v1/audio/transcriptions", {
    method: "POST", headers: { Authorization: `Bearer ${OPENAI_KEY}` }, body: form,
  });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok || typeof datos.text !== "string") throw new Error(`La transcripción falló: ${datos?.error?.message ?? r.status}`);
  const ref = palabrasDe(referencia), dicho = unirContracciones(palabrasDe(datos.text), ref);
  const L = Array.from({ length: ref.length + 1 }, () => new Array(dicho.length + 1).fill(0));
  for (let i = ref.length - 1; i >= 0; i--) {
    for (let j = dicho.length - 1; j >= 0; j--) {
      L[i][j] = ref[i] === dicho[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    }
  }
  const ok = new Array(ref.length).fill(false);
  for (let i = 0, j = 0; i < ref.length && j < dicho.length;) {
    if (ref[i] === dicho[j]) { ok[i] = true; i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  const palabras = ref.map((w, k) => ({ w, acc: ok[k] ? 100 : 0, err: ok[k] ? "None" : "Mispronunciation" }));
  const puntaje = ref.length ? Math.round((ok.filter(Boolean).length / ref.length) * 100) : 0;
  return { palabras, puntaje, transcripcion: datos.text as string };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return responder({ error: "Solo POST" }, 405);
  if (!AZURE_KEY && !OPENAI_KEY) return responder({ error: "Falta OPENAI_API_KEY (o AZURE_SPEECH_KEY) en los secretos" }, 500);

  try {
    const uid = await usuario(req);
    if (!uid) return responder({ error: "SESION" }, 401);

    const url = new URL(req.url);
    const intento = url.searchParams.get("intento") ?? "";
    const item = Number(url.searchParams.get("item"));
    if (!/^[0-9a-f-]{36}$/i.test(intento) || !Number.isInteger(item)) return responder({ error: "DATOS_INVALIDOS" }, 400);

    const [fila] = await rest(`diag_intentos?id=eq.${intento}&select=user_id,terminado_en`);
    if (!fila || fila.user_id !== uid || fila.terminado_en) return responder({ error: "NO_AUTORIZADO" }, 403);
    const [it] = await rest(`diag_items?id=eq.${item}&parte=eq.lectura&select=texto`);
    if (!it) return responder({ error: "DATOS_INVALIDOS" }, 400);

    const audio = new Uint8Array(await req.arrayBuffer());
    if (audio.length < 1000 || audio.length > MAX_AUDIO) return responder({ error: "AUDIO_INVALIDO" }, 400);
    // Cabecera WAV: "RIFF....WAVE"
    if (String.fromCharCode(...audio.slice(0, 4)) !== "RIFF" || String.fromCharCode(...audio.slice(8, 12)) !== "WAVE") {
      return responder({ error: "AUDIO_INVALIDO" }, 400);
    }

    // La grabación se guarda aunque Azure falle, para no perderla.
    await fetch(`${SUPABASE_URL}/storage/v1/object/diagnostico/${uid}/${intento}/${item}.wav`, {
      method: "POST",
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "audio/wav", "x-upsert": "true" },
      body: audio,
    }).catch(() => null);

    const { palabras, puntaje } = AZURE_KEY ? await evaluar(audio, it.texto) : await transcribirYComparar(audio, it.texto);
    await rest("rpc/diag_guardar_lectura", {
      method: "POST",
      body: JSON.stringify({ p_intento: intento, p_item: item, p_palabras: palabras, p_puntaje: puntaje }),
    });
    return responder({ ok: true });
  } catch (e) {
    console.error(e);
    return responder({ error: "No se pudo calificar la lectura. Inténtalo otra vez." }, 500);
  }
});
