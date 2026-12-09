/* Aviation English · conexión con Supabase (ver aviacion/aviacion.sql).
   - El estudiante entra con un código que crea el profe (enlace ?c=CODIGO). El código queda en el navegador.
   - Cada cambio se guarda en el navegador y, si hay código, también en Supabase (para seguir desde otro equipo).
   - Cada sección revisada se envía con el detalle de aciertos y errores; si no hay internet, queda en cola.
   - Nunca se envía el nombre que el estudiante escribe en "Pilot". Todo falla en silencio: el examen funciona igual sin base de datos. */
(function () {
  "use strict";
  var SUPA = { url: "https://xpqjejiezbxaxsdodkyb.supabase.co", key: "sb_publishable_lZIw2yjnXLgt9llOBG-5fA_9MMDJktd" };
  var params = new URLSearchParams(location.search);
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var BASE = (LOCAL && params.get("db") ? params.get("db") : SUPA.url).replace(/\/$/, ""); // ?db= solo para pruebas locales
  var CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;
  var LS = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  };

  async function rpc(fn, args, timeout) {
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, timeout || 8000);
    try {
      var res = await fetch(BASE + "/rest/v1/rpc/" + fn, { method: "POST", headers: { apikey: SUPA.key, "content-type": "application/json" }, body: JSON.stringify(args), signal: ctl.signal });
      if (!res.ok) return { ok: false, status: res.status };
      var text = await res.text();
      return { ok: true, data: text ? JSON.parse(text) : null };
    } catch (e) { return { ok: false, status: 0 }; } finally { clearTimeout(t); }
  }

  var cleanCode = function (c) { return String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); };
  // ?c=CODIGO en el enlace gana y se recuerda
  (function () {
    var c = cleanCode(params.get("c"));
    if (CODE_RE.test(c)) LS.set("avi-code", c);
    if (params.has("c") && history.replaceState) { params.delete("c"); var q = params.toString(); history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + location.hash); }
  })();
  function code() { var c = LS.get("avi-code"); return CODE_RE.test(c || "") ? c : null; }

  /* ---------- sync indicator ---------- */
  var chip = null, chipState = "";
  function setChip(state, text) {
    chipState = state;
    if (!chip) return;
    chip.className = "avi-chip " + state;
    chip.innerHTML = text;
  }
  function mountChip(host, hubHref) {
    if (!host) return;
    chip = document.createElement("span");
    chip.setAttribute("role", "status");
    host.appendChild(chip);
    var c = code();
    if (!c) setChip("none", 'Sin código: tu profe no verá tus resultados · <a href="' + hubHref + '">Ingresar código</a>');
    else setChip("wait", "Código " + c + " · conectando…");
  }
  function savedChip() { var c = code(); if (c) setChip("ok", "Código " + c + " · guardado ✓"); }
  function offChip() { var c = code(); if (c) setChip("off", "Código " + c + " · sin conexión, se guarda cuando vuelva"); }

  /* ---------- answers -> detail rows ---------- */
  var compact = function (s) { return String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9]/g, ""); };
  var numish = function (s) { return compact(s).replace(/^(flightlevel|fl|rwy|runway)/, "").replace(/^0+(?=\d)/, ""); };
  var norm = function (s) { return String(s || "").toLowerCase().replace(/[’'".,!?\-–]/g, " ").replace(/\s+/g, " ").trim(); };
  var plain = function (s) { var d = document.createElement("div"); d.innerHTML = String(s == null ? "" : s); return (d.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160); };
  function fieldOK(f, v) { var fn = f.num ? numish : compact; return compact(v) !== "" && f.accept.some(function (a) { return fn(a) === fn(v); }); }
  var SPOT = { fin: "tail fin", exit: "emergency exit" };
  var ANG = [360, 45, 90, 135, 180, 225, 270, 315];
  function row(q, got, want, ok) { return { q: plain(q), got: plain(got == null || got === "" ? "–" : got), want: plain(want), ok: !!ok }; }
  function parts(it, v) {
    var out = [], q = it.q ? plain(it.q) : "";
    switch (it.t) {
      case "mc": out.push(row(q, v == null ? null : it.opts[v], it.opts[it.a], v === it.a)); break;
      case "compass": out.push(row(q || "Wind direction", v == null ? null : ANG[v] + "°", ANG[it.a] + "°", v === it.a)); break;
      case "match": it.left.forEach(function (l, k) { var x = v && v[k]; out.push(row(l, x == null ? null : it.right[x], it.right[it.a[k]], x === it.a[k])); }); break;
      case "fields": case "listen": it.fields.forEach(function (f, k) { var x = v && v[k]; out.push(row((it.t === "listen" ? (it.script || "Message") : q) + " · " + f.label, x, f.show || f.accept[0], fieldOK(f, x))); }); break;
      case "order": var s = (v || []).map(function (k) { return it.words[k]; }).join(" "); out.push(row("Make the question: " + it.words.join(" / "), s, it.accept[0] + "?", it.accept.indexOf(norm(s)) >= 0)); break;
      case "cloze": it.blanks.forEach(function (b, k) { var x = v && v[k]; out.push(row("Pre-flight gap " + (k + 1) + " (" + b[0] + ")", x, b[1], compact(x) === b[1])); }); break;
      case "dialog": var n = 0; it.turns.forEach(function (t, i) { if (t.s === undefined) return; var x = v && v[n]; var prev = i ? (it.turns[i - 1].p || "(after the previous reply)") : ""; out.push(row(it.title + ": “" + prev + "”", x == null ? null : it.opts[x], it.opts[t.s], x === t.s)); n++; }); break;
      case "sort": it.words.forEach(function (w, k) { var x = v && v[k]; out.push(row((q ? q + " · " : "") + w, x == null ? null : it.cats[x], it.cats[it.a[k]], x === it.a[k])); }); break;
      case "spot": it.prompts.forEach(function (p, k) { var x = v && v[k]; out.push(row("Walkaround: tap the " + (SPOT[p] || p), x ? (SPOT[x] || x) : null, SPOT[p] || p, x === p)); }); break;
    }
    return out;
  }
  function detail(section, answers) {
    var all = [];
    section.items.forEach(function (it, i) { all = all.concat(parts(it, answers ? answers[i] : undefined)); });
    return all;
  }

  /* ---------- outbox for section checks ---------- */
  function outbox() { try { return JSON.parse(LS.get("avi-outbox") || "[]"); } catch (e) { return []; } }
  var flushing = false;
  async function flush() {
    if (flushing) return; flushing = true;
    try {
      var box = outbox();
      while (box.length) {
        var r = await rpc("avi_check", box[0]);
        if (!r.ok && r.status === 0) { offChip(); break; }   // sin internet: se intenta luego
        box.shift(); LS.set("avi-outbox", JSON.stringify(box));  // ok, o rechazada por la base (no se reintenta)
        if (r.ok) savedChip();
      }
    } finally { flushing = false; }
  }

  /* ---------- state push / pull ---------- */
  var timers = {};
  function strip(st) { var o = JSON.parse(JSON.stringify(st)); delete o.name; delete o.live; return o; }
  // "live": lo que el profe ve en vivo. cur = la última sección que cambió; secs = detalle por ítem de cada sección con respuestas
  var snaps = {}, curSec = {};
  function live(unit, st, sections) {
    var out = { cur: null, secs: {} }, prev = snaps[unit] || {}, now = {};
    (sections || []).forEach(function (s) {
      var a = st.ans && st.ans[s.id], j = JSON.stringify(a || null); now[s.id] = j;
      if (snaps[unit] && prev[s.id] !== j) curSec[unit] = s.id;
      if (a) { var d = detail(s, a); if (d.some(function (x) { return x.got !== "–"; })) out.secs[s.id] = d; }
    });
    snaps[unit] = now; out.cur = curSec[unit] || null;
    return out;
  }
  function push(unit, st, sections) {
    var c = code(); if (!c) return;
    var lv = sections ? live(unit, st, sections) : null;
    clearTimeout(timers[unit]);
    timers[unit] = setTimeout(async function () {
      var body = strip(st); if (lv) body.live = lv;
      var r = await rpc("avi_put_state", { p_code: c, p_unit: unit, p_state: body });
      if (r.ok) savedChip(); else offChip();
    }, 800);
  }
  function check(unit, section, answers, score) {
    var c = code(); if (!c) return;
    var box = outbox();
    box.push({ p_id: c + "-" + unit + section.id + "-" + Date.now().toString(36), p_code: c, p_unit: unit, p_section: section.id,
      p_got: score.got, p_total: score.tot, p_detail: detail(section, answers) });
    LS.set("avi-outbox", JSON.stringify(box.slice(-60)));
    flush();
  }
  // al abrir la unidad: si la nube tiene un avance más nuevo, se usa ese
  async function boot(unit, getLocal, applyRemote, sections) {
    var c = code(); if (!c) return;
    if (sections) live(unit, getLocal(), sections); // línea base para saber qué sección cambia
    var ok = await rpc("avi_join", { p_code: c });
    if (!ok.ok) { offChip(); return; }
    if (ok.data !== true) { setChip("bad", "El código " + c + " no está activo. Pídele a tu profe un enlace nuevo."); return; }
    var r = await rpc("avi_get_state", { p_code: c, p_unit: unit });
    var local = getLocal();
    if (r.ok && r.data && (r.data.t || 0) > (local.t || 0)) {
      delete r.data.live; r.data.name = local.name; applyRemote(r.data); if (sections) live(unit, getLocal(), sections);
    } else if ((local.t || 0) > ((r.data && r.data.t) || 0)) {
      push(unit, local, sections);
    }
    savedChip(); flush();
  }

  window.AVI = { rpc: rpc, code: code, cleanCode: cleanCode, CODE_RE: CODE_RE, setCode: function (c) { LS.set("avi-code", c); },
    mountChip: mountChip, push: push, check: check, boot: boot, detail: detail, flush: flush, LS: LS };
})();
