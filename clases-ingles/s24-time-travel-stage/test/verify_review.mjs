// Checks the review engine (spaced repetition, src/review.js).
//  Part A (Node): the boxes, the order of a challenge, the warm-up list and the sync with the database.
//  Part B (headless browser, Connect City, offline): first answers are recorded, the warm-up appears
//  with ?repaso=1 and only then, a two-answer sentence leaves the third stone empty, a failed sentence
//  comes first in its challenge, and "Continue" lands on the right challenge after a warm-up.
// Usage: node build.mjs b5c && node test/verify_review.mjs [outDir]
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const OUT = process.argv[2] || join(here, 'shots_review');
mkdirSync(OUT, { recursive: true });
const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const DAY = 864e5;

// ================= Part A · the logic =================
globalThis.location = { search: '', protocol: 'file:', href: 'file:///x' };
globalThis.localStorage = (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })();
const RV = await import('../src/review.js');
const { DB } = await import('../src/db.js');
{
  const t0 = Date.UTC(2026, 10, 28, 15);
  let st = RV.nextState(null, false, t0);
  check('New sentence, wrong first answer: box 0, back next game', st.b === 0 && st.due === t0 && st.n === 1 && st.w === 1);
  st = RV.nextState(null, true, t0);
  check('New sentence, right first answer: box 1, back in 1 day', st.b === 1 && st.due === t0 + DAY);
  const again = RV.nextState(st, true, t0 + 3600e3);
  check('Right again the same day: no box up (not due yet)', again.b === 1 && again.due === st.due && again.n === 2);
  let s2 = RV.nextState(st, true, t0 + DAY);
  check('Right when due: box 2, back in 3 days', s2.b === 2 && s2.due === t0 + DAY + 3 * DAY);
  s2 = RV.nextState(s2, true, t0 + 4 * DAY);
  check('Box 3 = mastered after right answers over 4 days', s2.b === RV.MASTERED_BOX);
  const fail = RV.nextState(s2, false, t0 + 12 * DAY);
  check('Wrong answer from box 3: back to box 0', fail.b === 0 && fail.w === 1 && fail.due === t0 + 12 * DAY);
  let top = { b: 5, n: 9, w: 0, last: 0, due: 0 };
  top = RV.nextState(top, true, t0);
  check('Top box stays at 5 (35 days)', top.b === 5 && top.due === t0 + 35 * DAY);

  const id = RV.itemId('b5c', 'I was hungry, ___ I ate a sandwich.');
  check('Same text = same id (spaces and capitals do not matter)', id === RV.itemId('b5c', '  i was hungry,   ___ I ate a sandwich. ') && id !== RV.itemId('b4', 'I was hungry, ___ I ate a sandwich.'));

  const bank = ['a', 'b', 'c', 'd', 'e'].map((s) => ({ s }));
  const ids = (it) => it.s;
  const states = { a: { b: 2, due: t0 + 5 * DAY }, b: { b: 3, due: t0 - DAY }, c: { b: 0, due: t0 - 1 }, e: { b: 1, due: t0 + 1000 } };
  const ord = RV.prioritize(bank, ids, states, t0).map((x) => x.s);
  // e is due in 1 second (later today counts as due): c (box 0), e (box 1), b (box 3), then new d, then a
  check('Challenge order: due first (lowest box first), then new, then the rest', ord.join('') === 'cebda', ord.join(''));

  const pool = {
    x1: { b: 0, due: t0 - DAY, it: { k: 's', s: 'x1', a: ['1', '2', '3'] } },
    x2: { b: 2, due: t0 - 2 * DAY, it: { k: 's', s: 'x2', a: ['1', '2', '3'] } },
    x3: { b: 0, due: t0 + 9 * DAY, it: { k: 's', s: 'x3', a: ['1', '2', '3'] } },
    x4: { b: 0, due: t0 - 5, it: null },
    x5: { b: 1, due: t0 - 3 * DAY, it: { k: 'z', s: 'x5', labels: ['A', 'B'], z: 1 } },
  };
  const warm = RV.pickDue(pool, t0, 5).map((x) => x.id);
  check('Warm-up: only due sentences that can be asked again, lowest box first', warm.join(',') === 'x1,x5,x2', warm.join(','));
  const z = RV.asStone({ id: 'x5', g: 'b1', t: 'T', it: pool.x5.it });
  check('Two-zone sentence becomes two stones with the right answer first', z.a.join() === 'B,A' && z._rid === 'x5');

  // sync: the queue goes to the database in order, then the newer copy from another device wins
  const sent = [];
  let serverRows = [];
  DB.reviewPut = async (p, rows) => { sent.push(...rows); return { ok: true }; };
  DB.reviewGet = async () => ({ ok: true, data: serverRows });
  const R = RV.makeReview(7, () => true);
  R.mark({ id: 'b5c:1', g: 'b5c', t: 'because / so', q: 'Connector Stones', it: { k: 's', s: 's1', a: ['so', 'but', 'because'] } }, false, t0);
  await R.sync();
  check('Sync: the first answer reaches the database', sent.length === 1 && sent[0].ok === false && sent[0].b === 0 && R.queue.length === 0);
  serverRows = [{ id: 'b5c:1', g: 'b5c', t: 'because / so', b: 2, n: 4, w: 1, last: t0 + DAY, due: t0 + 4 * DAY, it: null }];
  await R.sync();
  check('Sync: a newer copy from another device wins, the sentence text is kept', R.items['b5c:1'].b === 2 && R.items['b5c:1'].it && R.items['b5c:1'].it.s === 's1');
  DB.reviewPut = async () => ({ ok: false, status: 0 });
  R.mark({ id: 'b5c:2', g: 'b5c', t: 't' }, true, t0 + 2 * DAY);
  await R.sync();
  check('Without internet the answer waits in the queue', R.queue.length === 1);
  const R2 = RV.makeReview(7, () => false);
  check('The device copy survives a reload', R2.queue.length === 1 && R2.items['b5c:2'] && R2.items['b5c:1'].b === 2);
}

// ---- the teacher panel summary ----
{
  const { summarize } = await import('../src/review-report.js');
  const now = Date.UTC(2026, 11, 10);
  const iso = (d) => new Date(now - d * DAY).toISOString();
  const rows = [
    { player: 0, item: 'b5c:1', game: 'b5c', topic: 'because / so', quest: 'Connector Stones', box: 0, seen: 3, wrong: 2, last_at: iso(1), due_at: iso(1), sentence: 'I was hungry, ___ I ate.' },
    { player: 1, item: 'b5c:1', game: 'b5c', topic: 'because / so', quest: 'Connector Stones', box: 1, seen: 2, wrong: 1, last_at: iso(9), due_at: iso(8), sentence: 'I was hungry, ___ I ate.' },
    { player: 0, item: 'b5c:2', game: 'b5c', topic: 'because / so', quest: 'Connector Stones', box: 3, seen: 3, wrong: 0, last_at: iso(1), due_at: iso(-6), sentence: 'We stayed home ___ it rained.' },
    { player: 0, item: 'b5c:3', game: 'b5c', topic: 'but / however', quest: 'Contrast Stones', box: 4, seen: 4, wrong: 0, last_at: iso(2), due_at: iso(-14), sentence: 'I can swim, ___ I can\'t skate.' },
    { player: 0, item: 'b5c:4', game: 'b5c', topic: 'Reason / result', quest: 'Reason or result?', box: 0, seen: 1, wrong: 1, last_at: iso(1), due_at: iso(1), sentence: 'I am happy... ___ it is my birthday!' },
  ];
  const all = summarize(rows, 'all', now);
  const bs = all.topics.find((t) => t.topic === 'because / so');
  check('Panel: accuracy at first try per topic (5/8 for because / so)', bs.seen === 8 && bs.wrong === 3 && Math.abs(bs.acc - 5 / 8) < 1e-9);
  check('Panel: due today and mastered counts', bs.due === 2 && bs.mastered === 1 && bs.items === 3, JSON.stringify(bs));
  check('Panel: weakest topic first, perfect topic last', all.topics[0].topic === 'Reason / result' && all.topics[all.topics.length - 1].topic === 'but / however');
  check('Panel: next class skips topics with too few answers (1 answer)', all.next.length === 1 && all.next[0].topic === 'because / so');
  check('Panel: the sentence missed most, with both kids', all.next[0].sentences[0].sentence === 'I was hungry, ___ I ate.' && all.next[0].sentences[0].wrong === 3 && all.next[0].sentences[0].players.join() === '0,1');
  check('Panel: a kid who has not practiced in 7+ days is flagged', all.kids.find((k) => k.player === 1).late && !all.kids.find((k) => k.player === 0).late);
  const one = summarize(rows, '1', now);
  check('Panel: filter by kid', one.topics.length === 1 && one.topics[0].seen === 2);
}

// ================= Part B · in the game =================
let playwright;
try { playwright = require('playwright'); } catch { playwright = require('/opt/node-tools/node_modules/playwright'); }
const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const URL0 = pathToFileURL(join(here, '..', 'Bloque5_ConnectCity.html')).href;

async function open(ctx, query) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  page.setDefaultTimeout(120000);
  await page.goto(URL0 + query);
  await page.waitForFunction(() => window.__TTS && window.__TTS.S);
  await wait(1200);
  return { page, errors };
}
const S = (page) => page.evaluate(() => ({ mode: window.__TTS.S.mode, wi: window.__TTS.S.wi, q: window.__TTS.S.q }));
const Q = (page) => page.evaluate(() => window.__TTS.quest());
const questNames = (page) => page.evaluate(() => {
  const t = document.querySelectorAll('#h-quests .qall .q');
  return [...t].map((x) => x.textContent.replace(/^\s*[✓\d]+/, '').replace(/\d+\/\d+$/, '').trim());
});
const store = (page, p = 0) => page.evaluate((p) => JSON.parse(localStorage.getItem(`ccaReview:${p}`) || 'null'), p);
const tp = (page, a) => page.evaluate((a) => window.__TTS.teleport(a.x, a.z, a.y || 0), a);
async function waitReady(page) {
  for (let i = 0; i < 60; i++) { const q = await Q(page); if (q && q.started && q.ready) return q; await wait(250); }
  return Q(page);
}
async function begin(page, how = 'go') {
  await page.keyboard.press('1');
  await wait(700);
  await page.evaluate((how) => document.getElementById(how === 'cont' ? 'b-cont' : how === 'again' ? 'b-again' : 'b-go').click(), how);
  await wait(3800);
}
// the sentence on screen and where the right/wrong stones are
const current = (page) => page.evaluate(() => {
  const S = window.__TTS.S, W = window.__TTS.world();
  const it = S.Q.list[S.Q.idx];
  const right = W.pads.find((p) => p.answer === it.a[0]);
  const wrong = W.pads.find((p) => p.answer && p.answer !== it.a[0]);
  return { s: it.s, rid: it._rid || null, answers: W.pads.map((p) => p.answer), right: { x: right.x, z: right.z, y: 0.3 }, wrong: wrong && { x: wrong.x, z: wrong.z, y: 0.3 } };
});

const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
// 1 · without ?repaso nothing changes: no warm-up even with a sentence due, nothing recorded
{
  const { page, errors } = await open(ctx, '');
  await page.evaluate((d) => localStorage.setItem('ccaReview:0', JSON.stringify({ items: { 'b1:zz': { g: 'b1', t: 'T', b: 0, n: 1, w: 1, last: 0, due: 0, it: { k: 's', s: 'Old ___ one.', a: ['x', 'y', 'z'] } } }, queue: [] })), 0);
  await begin(page);
  const names = await questNames(page);
  check('Kids\' build without ?repaso: no warm-up', names[0] === 'Connector Stones', names.join(' | '));
  await waitReady(page);
  const c = await current(page);
  await tp(page, c.right);
  await wait(1500);
  const st = await store(page);
  check('Kids\' build without ?repaso: nothing recorded', Object.keys(st.items).length === 1);
  check('No console errors (without repaso)', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.evaluate(() => localStorage.clear());
  await page.close();
}

let failedSentence = '';
// 2 · with ?repaso=1: first answers are recorded (wrong then right counts as wrong)
{
  const { page, errors } = await open(ctx, '?repaso=1');
  await begin(page);
  let names = await questNames(page);
  check('First game, nothing due: no warm-up', names[0] === 'Connector Stones', names.join(' | '));
  await waitReady(page);
  let c = await current(page);
  failedSentence = c.s;
  await tp(page, c.wrong);
  await wait(1300);
  await waitReady(page);
  await tp(page, c.right);
  await wait(2600);
  await waitReady(page);
  const c2 = await current(page);
  await tp(page, c2.right);
  await wait(1500);
  const st = await store(page);
  const vals = Object.values(st.items);
  const bad = vals.find((v) => v.it && v.it.s === failedSentence);
  const good = vals.find((v) => v.it && v.it.s === c2.s);
  check('Wrong then right = wrong first answer: box 0, due now', bad && bad.b === 0 && bad.w === 1 && bad.n === 1, JSON.stringify(bad));
  check('Right at first try: box 1, back tomorrow', good && good.b === 1 && good.w === 0 && good.due - good.last === DAY);
  check('Topic and challenge saved for the panel', bad && bad.t === 'because / so' && bad.q === 'Connector Stones' && bad.g === 'b5c');
  check('Answers wait in the queue (offline)', st.queue.length === 2 && st.queue[0].ok === false);
  check('No console errors (recording)', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

// 3 · next game: the warm-up with the failed sentence + one from another block (a two-zone one)
{
  const { page, errors } = await open(ctx, '?repaso=1');
  await page.evaluate(() => {
    const k = 'ccaReview:0';
    const st = JSON.parse(localStorage.getItem(k));
    st.items['b4:zone1'] = { g: 'b4', t: 'Every day / Right now', q: 'Every day or right now?', b: 1, n: 2, w: 1, last: 0, due: Date.now() - 864e5,
      it: { k: 'z', s: 'She is playing soccer now.', labels: ['EVERY DAY', 'RIGHT NOW'], z: 1 } };
    localStorage.setItem(k, JSON.stringify(st));
  });
  await begin(page, 'again');
  const names = await questNames(page);
  check('Next game: the warm-up comes first in the first world', names[0] === 'Warm-up Review' && names[1] === 'Connector Stones', names.join(' | '));
  let q = await waitReady(page);
  check('Warm-up asks the 2 sentences due', q && q.max === 2, JSON.stringify(q));
  await wait(500);
  await page.screenshot({ path: join(OUT, '01_warmup.png') });
  const seen = [];
  for (let i = 0; i < 2; i++) {
    q = await waitReady(page);
    const c = await current(page);
    seen.push(c);
    if (c.answers.filter(Boolean).length === 2) await page.screenshot({ path: join(OUT, '02_warmup_two_stones.png') });
    await tp(page, c.right);
    await wait(2600);
  }
  const two = seen.find((c) => c.rid === 'b4:zone1');
  check('A two-zone sentence shows two stones, the third one empty', two && two.answers.filter(Boolean).length === 2 && two.answers[2] === '', two && JSON.stringify(two.answers));
  check('The failed sentence is in the warm-up', seen.some((c) => c.s === failedSentence));
  const st = await store(page);
  check('Warm-up answers move the sentences up', st.items['b4:zone1'].b === 2 && Object.values(st.items).find((v) => v.it && v.it.s === failedSentence).b === 1);
  q = await waitReady(page);
  const s = await S(page);
  check('After the warm-up comes Connector Stones', s.q === 1 && q.type === 'stones');
  const label = await page.evaluate(() => document.getElementById('h-quests').textContent);
  // results row for the teacher (CSV / history)
  const res = await page.evaluate(() => window.__TTS.S.results[0]);
  check('The warm-up has its own results row', res[0] && res[0].name === 'Warm-up Review' && res[0].score === 2 && res[0].max === 2, JSON.stringify(res[0]));
  // 4 · Continue: reload in the middle of Connector Stones, come back to the same challenge
  await page.reload();
  await page.waitForFunction(() => window.__TTS && window.__TTS.S);
  await wait(1200);
  await page.keyboard.press('1');
  await wait(900);
  const info = await page.evaluate(() => document.getElementById('b-rinfo').textContent);
  check('Continue says the right challenge', /Connector Stones/.test(info), info);
  await page.evaluate(() => document.getElementById('b-cont').click());
  await wait(3800);
  const s2 = await S(page);
  const names2 = await questNames(page);
  check('Continue lands on Connector Stones, warm-up kept as done', s2.q === 1 && names2[0] === 'Warm-up Review' && names2[1] === 'Connector Stones', `${s2.q} ${names2.join(' | ')}`);
  check('No console errors (warm-up)', errors.length === 0, errors.slice(0, 3).join(' | '));
  void label;
  await page.close();
}

// 5 · a sentence due in its own challenge comes first there
{
  const { page, errors } = await open(ctx, '?repaso=1');
  const target = 'It was raining, ___ we stayed at home.';
  await page.evaluate((target) => {
    localStorage.clear();
    // same id the game uses (src/review.js itemId)
    const t = target.trim().toLowerCase().replace(/\s+/g, ' ');
    let h = 5381;
    for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
    const id = `b5c:${(h >>> 0).toString(36)}`;
    localStorage.setItem('ccaReview:0', JSON.stringify({ items: { [id]: { g: 'b5c', t: 'because / so', b: 3, n: 3, w: 0, last: 0, due: Date.now() + 9 * 864e5 } }, queue: [] }));
    localStorage.setItem('ccaReview:0', JSON.stringify({ items: { [id]: { g: 'b5c', t: 'because / so', b: 0, n: 2, w: 2, last: 0, due: Date.now() - 1000 } }, queue: [] }));
  }, target);
  await begin(page);
  const names = await questNames(page);
  check('Sentence without its text stored is not in the warm-up', names[0] === 'Connector Stones', names[0]);
  await waitReady(page);
  const c = await current(page);
  check('A failed sentence comes first in its own challenge', c.s === target, c.s);
  check('No console errors (order)', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

// 6 · phone, upright: the warm-up card fits
{
  const phone = await browser.newContext({ ...playwright.devices['iPhone 13'] });
  const { page } = await open(phone, '?repaso=1');
  await page.evaluate(() => localStorage.setItem('ccaReview:0', JSON.stringify({ items: { 'b4:zone1': { g: 'b4', t: 'Every day / Right now', q: 'Every day or right now?', b: 0, n: 1, w: 1, last: 0, due: 0, it: { k: 'z', s: 'She is playing soccer now.', labels: ['EVERY DAY', 'RIGHT NOW'], z: 1 } } }, queue: [] })));
  await page.keyboard.press('1');
  await wait(700);
  await page.evaluate(() => document.getElementById('b-go').click());
  await wait(4200);
  await waitReady(page);
  await wait(600);
  await page.screenshot({ path: join(OUT, '03_phone_warmup.png') });
  const fit = await page.evaluate(() => { const r = document.getElementById('h-task').getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left >= -1; });
  check('Phone: the warm-up card fits the screen', fit);
  await phone.close();
}

// 7 · the teacher panel section, with sample answers (the login needs the real key, so the test
// opens the panel part directly)
{
  const PANEL = pathToFileURL(join(here, '..', 'Panel_Profe.html')).href;
  const now = Date.now();
  const iso = (d) => new Date(now - d * DAY).toISOString();
  const rows = [
    { player: 0, item: 'b5c:1', game: 'b5c', topic: 'because / so', quest: 'Connector Stones', box: 0, seen: 3, wrong: 2, last_at: iso(1), due_at: iso(1), sentence: 'I was hungry, ___ I ate a sandwich.' },
    { player: 1, item: 'b5c:1', game: 'b5c', topic: 'because / so', quest: 'Connector Stones', box: 1, seen: 2, wrong: 1, last_at: iso(9), due_at: iso(8), sentence: 'I was hungry, ___ I ate a sandwich.' },
    { player: 0, item: 'b5c:2', game: 'b5c', topic: 'because / so', quest: 'Connector Stones', box: 3, seen: 3, wrong: 0, last_at: iso(1), due_at: iso(-6), sentence: 'We stayed at home ___ it was raining.' },
    { player: 0, item: 'b5c:3', game: 'b5c', topic: 'but / however', quest: 'Contrast Stones', box: 4, seen: 4, wrong: 0, last_at: iso(2), due_at: iso(-14), sentence: "I can swim, ___ I can't skate." },
    { player: 0, item: 'b5c:5', game: 'b5c', topic: 'Reason / result', quest: 'Reason or result?', box: 0, seen: 4, wrong: 3, last_at: iso(1), due_at: iso(1), sentence: 'I am happy... ___ it is my birthday!' },
    { player: 1, item: 'b4:9', game: 'b4', topic: 'Every day / Right now', quest: 'Every day or right now?', box: 2, seen: 5, wrong: 1, last_at: iso(9), due_at: iso(2), sentence: 'She is playing soccer now.' },
  ];
  for (const [name, opts] of [['04_panel.png', { viewport: { width: 1280, height: 900 } }], ['05_panel_phone.png', { ...playwright.devices['iPhone 13'] }]]) {
    const c = await browser.newContext(opts);
    const page = await c.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(PANEL);
    await wait(800);
    await page.evaluate((rows) => {
      document.getElementById('login').hidden = true;
      document.getElementById('panel').hidden = false;
      window.__ADMIN.review(rows);
      document.getElementById('rv-table').closest('section').scrollIntoView();
    }, rows);
    await wait(400);
    const sec = await page.$('#rv-table >> xpath=ancestor::section');
    await sec.screenshot({ path: join(OUT, name) });
    const txt = await page.evaluate(() => document.getElementById('rv-next').textContent);
    const over = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    check(`Panel (${name.includes('phone') ? 'phone' : 'computer'}): next class lists the weakest topic and sentence`, /Reason \/ result/.test(txt) && /birthday/.test(txt), txt.slice(0, 120));
    check(`Panel (${name.includes('phone') ? 'phone' : 'computer'}): no sideways scroll of the page, no errors`, !over && errors.length === 0, errors.join(' | '));
    await c.close();
  }
}

await browser.close();
const bad = results.filter((r) => !r.ok);
console.log(`\n${results.length - bad.length}/${results.length} checks passed`);
process.exit(bad.length ? 1 : 0);
