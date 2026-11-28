// Review engine (spaced repetition) for the auto-graded items: stones and zones.
// Every sentence a kid answers is tracked by itself, and only the FIRST answer of each try counts
// (retrieval practice: did the kid remember it, not did the kid find it by trying everything).
//
// Leitner boxes: a right first answer moves the sentence up one box, a wrong one sends it back to
// box 0. A right answer only moves it up when the sentence was already due, so answering the same
// sentence twice on the same day does not count twice. Box -> days until it comes back:
//   box 0: next game · 1: 1 day · 2: 3 days · 3: 7 days · 4: 16 days · 5: 35 days
// These intervals are a starting point (the best gap depends on how long the kid must remember;
// Cepeda et al., 2008). Adjust them with real data from the kids.
//
// Storage: this device keeps a copy and a queue (works without internet); the class database
// (Supabase, supabase/repaso.sql) is the shared copy the teacher panel reads.
import { DB } from './db.js';

export const BOX_DAYS = [0, 1, 3, 7, 16, 35];
export const MASTERED_BOX = 3; // right at first try on 3 occasions, spread over at least 4 days
export const WARMUP_MAX = 5;
const DAY = 864e5;
const EARLY = 3 * 3600e3; // a sentence due later today already counts as due

const lsGet = (k) => {
  try {
    return localStorage.getItem(k);
  } catch (e) {
    return null;
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch (e) {
    /* private mode */
  }
};

// stable id for a sentence: game + a short hash of its text (same text = same sentence)
export function itemId(game, text) {
  const t = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return `${game}:${(h >>> 0).toString(36)}`;
}

export const isDue = (st, now) => !!st && st.due - EARLY <= now;

// the new state of a sentence after one first answer
export function nextState(prev, correct, now) {
  let b;
  if (!correct) b = 0;
  else if (!prev) b = 1;
  else if (isDue(prev, now)) b = Math.min(prev.b + 1, BOX_DAYS.length - 1);
  else b = prev.b;
  return {
    b,
    n: ((prev && prev.n) || 0) + 1,
    w: ((prev && prev.w) || 0) + (correct ? 0 : 1),
    last: now,
    due: !correct || !prev || isDue(prev, now) ? now + BOX_DAYS[b] * DAY : prev.due,
  };
}

// the sentences of a bank in the order to ask them: due ones first (lowest box first), then the
// ones never seen, then the rest. Inside each group the order is random.
export function prioritize(bank, idOf, states, now, rnd = Math.random) {
  const mix = (a) => a.map((x) => [rnd(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  const due = [], fresh = [], rest = [];
  for (const it of bank) {
    const st = states[idOf(it)];
    if (!st) fresh.push(it);
    else if (isDue(st, now)) due.push(it);
    else rest.push(it);
  }
  const dueSorted = mix(due).sort((p, q) => states[idOf(p)].b - states[idOf(q)].b);
  return [...dueSorted, ...mix(fresh), ...mix(rest)];
}

// the sentences for the warm-up: due now, from any game, lowest box and longest overdue first
export function pickDue(states, now, max = WARMUP_MAX) {
  return Object.entries(states)
    .filter(([, st]) => st.it && isDue(st, now))
    .sort((p, q) => p[1].b - q[1].b || p[1].due - q[1].due)
    .slice(0, max)
    .map(([id, st]) => ({ id, ...st }));
}

// what the warm-up needs to ask the sentence again (same look as in its own challenge)
export function payloadOf(kind, it, labels) {
  const p = { k: kind, s: it.s };
  if (kind === 'z') {
    p.labels = (it.labels || labels || []).slice(0, 2);
    p.z = it.z;
    if (it.ans) p.ans = it.ans;
  } else p.a = it.a.slice(0, 3);
  for (const f of ['obj', 'cmp', 'scene']) if (it[f]) p[f] = it[f];
  return p;
}

// a warm-up sentence in the format the stones challenge uses
export function asStone(entry) {
  const p = entry.it;
  const base = { s: p.s, _rid: entry.id, _g: entry.g, _t: entry.t, _q: entry.q || entry.t, _kind: p.k };
  for (const f of ['obj', 'cmp', 'scene']) if (p[f]) base[f] = p[f];
  if (p.k === 'z') {
    const right = p.labels[p.z], other = p.labels[1 - p.z];
    // a zones sentence without a blank: show which answer goes with it
    return { ...base, a: [right, other], ans: p.ans };
  }
  return { ...base, a: p.a.slice() };
}

// one kid's review store
export function makeReview(player, online) {
  const key = `ccaReview:${player}`;
  let saved = null;
  try {
    saved = JSON.parse(lsGet(key) || 'null');
  } catch (e) {
    saved = null;
  }
  const r = {
    player,
    items: (saved && saved.items) || {},
    queue: (saved && saved.queue) || [],
  };
  const keep = () => lsSet(key, JSON.stringify({ items: r.items, queue: r.queue }));
  let running = null;

  async function syncNow() {
    if (!online()) return;
    while (r.queue.length) {
      const batch = r.queue.slice(0, 40);
      const res = await DB.reviewPut(player, batch);
      if (!res.ok && (res.status === 0 || res.status >= 500 || res.status === 404)) return; // try again later
      r.queue.splice(0, batch.length); // sent (or refused for good: never block the queue)
      keep();
    }
    const got = await DB.reviewGet(player);
    if (!got.ok || !Array.isArray(got.data)) return;
    for (const s of got.data) {
      if (!s || !s.id) continue;
      const mine = r.items[s.id];
      // the newest copy wins (another device may have played since)
      if (!mine || (s.last || 0) >= (mine.last || 0)) {
        r.items[s.id] = { g: s.g, t: s.t, q: s.q || (mine && mine.q), b: s.b | 0, n: s.n | 0, w: s.w | 0, last: s.last || 0, due: s.due || 0, it: s.it || (mine && mine.it) };
      }
    }
    keep();
  }
  r.sync = () => {
    if (!running) running = syncNow().finally(() => (running = null));
    return running;
  };

  // one first answer: correct or not. meta = { id, g (game), t (topic), q (challenge name), it (payload) }
  r.mark = (meta, correct, now = Date.now()) => {
    const prev = r.items[meta.id];
    const st = nextState(prev, correct, now);
    r.items[meta.id] = { g: meta.g, t: meta.t, q: meta.q, it: meta.it || (prev && prev.it), ...st };
    r.queue.push({ id: meta.id, g: meta.g, t: meta.t, q: meta.q, ok: !!correct, b: st.b, due: st.due, at: now, it: meta.it || null });
    if (r.queue.length > 400) r.queue.splice(0, r.queue.length - 400);
    keep();
    r.sync();
    return st;
  };
  r.due = (now = Date.now(), max = WARMUP_MAX) => pickDue(r.items, now, max);
  return r;
}
