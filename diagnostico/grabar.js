// Graba la voz desde el micrófono y la entrega como WAV PCM 16 kHz mono, el formato que pide Azure.
// Se usa Web Audio (no MediaRecorder) porque cada navegador graba en otro formato.
const Grabadora = (() => {
  let ctx, fuente, nodo, flujo, trozos = [], tasa = 48000;

  async function empezar() {
    flujo = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    tasa = ctx.sampleRate;
    fuente = ctx.createMediaStreamSource(flujo);
    nodo = ctx.createScriptProcessor(4096, 1, 1);
    trozos = [];
    nodo.onaudioprocess = (e) => trozos.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    fuente.connect(nodo);
    nodo.connect(ctx.destination);
  }

  function parar() {
    nodo?.disconnect(); fuente?.disconnect();
    flujo?.getTracks().forEach((t) => t.stop());
    ctx?.close();
    const largo = trozos.reduce((n, t) => n + t.length, 0);
    const todo = new Float32Array(largo);
    let o = 0; for (const t of trozos) { todo.set(t, o); o += t.length; }
    return { wav: aWav(bajar(todo, tasa, 16000), 16000), segundos: largo / tasa };
  }

  // Baja la frecuencia promediando muestras (suficiente para voz).
  function bajar(datos, de, a) {
    if (de === a) return datos;
    const r = de / a, n = Math.floor(datos.length / r), sal = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const ini = Math.floor(i * r), fin = Math.min(Math.floor((i + 1) * r), datos.length);
      let s = 0; for (let j = ini; j < fin; j++) s += datos[j];
      sal[i] = s / Math.max(1, fin - ini);
    }
    return sal;
  }

  function aWav(m, tasa) {
    const b = new ArrayBuffer(44 + m.length * 2), v = new DataView(b);
    const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    txt(0, "RIFF"); v.setUint32(4, 36 + m.length * 2, true); txt(8, "WAVE"); txt(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, tasa, true); v.setUint32(28, tasa * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    txt(36, "data"); v.setUint32(40, m.length * 2, true);
    for (let i = 0; i < m.length; i++) { const s = Math.max(-1, Math.min(1, m[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Blob([b], { type: "audio/wav" });
  }

  return { empezar, parar };
})();
