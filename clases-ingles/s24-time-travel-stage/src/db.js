// Class results database (Supabase, same project as /reservas).
// The page only calls three database functions (see supabase/saga.sql); the tables
// themselves are closed to the public key. Every call fails quietly: the game never
// waits for the database and works the same without it.
import { SAGA_SUPABASE } from './net.js';

const params = new URLSearchParams(location.search);
// tests can point the page at a fake server with ?db=http://...
const BASE = (params.get('db') || SAGA_SUPABASE.url).replace(/\/$/, '');
const KEY = SAGA_SUPABASE.key;

async function rpc(fn, args, timeout = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(`${BASE}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: KEY, 'content-type': 'application/json' },
      body: JSON.stringify(args),
      signal: ctl.signal,
    });
    if (!res.ok) return { ok: false, status: res.status };
    const text = await res.text();
    return { ok: true, data: text ? JSON.parse(text) : null };
  } catch (e) {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(t);
  }
}

// saves are queued so they reach the database in order
let chain = Promise.resolve();
export const DB = {
  save({ run, room, game, player, state = null, status = 'playing', rows = null }) {
    chain = chain.then(() => rpc('saga_save', { p_run: run, p_room: room, p_game: game, p_player: player, p_state: state, p_status: status, p_rows: rows }));
    return chain;
  },
  async resume(room, game, player) {
    const r = await rpc('saga_resume', { p_room: room, p_game: game, p_player: player }, 5000);
    return r.ok ? r.data : null;
  },
  // crystals, things bought and look of one kid: op = get | earn | buy | look
  wallet(player, { op, amount = 0, item = null, price = 0, look = null }) {
    return rpc('saga_wallet', { p_player: player, p_op: op, p_amount: amount, p_item: item, p_price: price, p_look: look }, 8000);
  },
  // review engine (supabase/repaso.sql): first answers of each sentence, and the device copy
  reviewPut(player, rows) {
    return rpc('saga_review_put', { p_player: player, p_rows: rows }, 10000);
  },
  reviewGet(player) {
    return rpc('saga_review_get', { p_player: player }, 8000);
  },
  // teacher only: every tracked sentence of every kid (the panel groups them by topic)
  reviewItems(token) {
    return rpc('saga_review_items', { p_token: token }, 15000);
  },
  // teacher only: token derived from the teacher key (see teacherToken in pass.js)
  history(token, days = 365) {
    return rpc('saga_history', { p_token: token, p_days: days }, 15000);
  },
  // stage voices (supabase/voces.sql): the game adds a recording; only the teacher lists and plays them
  voicePut(v) {
    return rpc('saga_voice_put', { p_room: v.room, p_game: v.game, p_player: v.player, p_run: v.run, p_wi: v.wi, p_world: v.world, p_secs: v.secs, p_mime: v.mime, p_data: v.data, p_test: !!v.test }, 60000);
  },
  voices(token) {
    return rpc('saga_voices', { p_token: token }, 15000);
  },
  voiceGet(token, id) {
    return rpc('saga_voice_get', { p_token: token, p_id: id }, 30000);
  },
  voiceSet(token, id, { keep = null, del = false } = {}) {
    return rpc('saga_voice_set', { p_token: token, p_id: id, p_keep: keep, p_delete: del }, 10000);
  },
  // written messages (supabase/mensajes.sql): the game adds them; only the teacher reads and notes them
  msgPut(m) {
    return rpc('saga_msg_put', { p_room: m.room, p_game: m.game, p_player: m.player, p_wi: m.wi, p_world: m.world, p_body: m.body, p_test: !!m.test }, 10000);
  },
  msgs(token, days = 365) {
    return rpc('saga_msgs', { p_token: token, p_days: days }, 15000);
  },
  msgSet(token, id, { note = null, del = false } = {}) {
    return rpc('saga_msg_set', { p_token: token, p_id: id, p_note: note, p_delete: del }, 10000);
  },
  // teacher test notes (test mode in the games, list in the panel)
  noteAdd(token, { game, build, place, note, device }) {
    return rpc('saga_note_add', { p_token: token, p_game: game, p_build: build, p_place: place, p_note: note, p_device: device }, 10000);
  },
  notes(token, all = false) {
    return rpc('saga_notes', { p_token: token, p_all: all }, 10000);
  },
  noteDone(token, id, done = true) {
    return rpc('saga_note_done', { p_token: token, p_id: id, p_done: done }, 10000);
  },
};
