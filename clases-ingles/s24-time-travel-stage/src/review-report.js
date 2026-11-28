// Teacher panel: turns the tracked sentences (saga_review_items) into what to do next class.
import { MASTERED_BOX } from './review.js';

const EARLY = 3 * 3600e3;
const ms = (t) => (typeof t === 'number' ? t : Date.parse(t) || 0);

// rows: [{ player, item, game, topic, quest, box, seen, wrong, last_at, due_at, sentence }]
// kid: 'all' or a player number. Returns { topics, next, kids }.
export function summarize(rows, kid = 'all', now = Date.now(), { minSeen = 3, lateDays = 7 } = {}) {
  const mine = rows.filter((r) => kid === 'all' || +r.player === +kid);
  const byTopic = new Map();
  for (const r of mine) {
    const k = `${r.game}|${r.topic}`;
    if (!byTopic.has(k)) byTopic.set(k, { game: r.game, topic: r.topic, quest: r.quest, items: 0, seen: 0, wrong: 0, due: 0, mastered: 0, last: 0, rows: [] });
    const t = byTopic.get(k);
    t.items++;
    t.seen += r.seen | 0;
    t.wrong += r.wrong | 0;
    if (ms(r.due_at) - EARLY <= now) t.due++;
    if ((r.box | 0) >= MASTERED_BOX) t.mastered++;
    t.last = Math.max(t.last, ms(r.last_at));
    t.rows.push(r);
  }
  const topics = [...byTopic.values()].map((t) => ({ ...t, acc: t.seen ? (t.seen - t.wrong) / t.seen : null }));
  topics.sort((a, b) => (a.acc ?? 2) - (b.acc ?? 2) || b.wrong - a.wrong || a.topic.localeCompare(b.topic));

  // for next class: the weakest topics with enough answers, and the sentences missed most
  const next = topics
    .filter((t) => t.seen >= minSeen && t.wrong > 0)
    .slice(0, 3)
    .map((t) => {
      const per = new Map();
      for (const r of t.rows) {
        if (!(r.wrong > 0) || !r.sentence) continue;
        const p = per.get(r.sentence) || { sentence: r.sentence, wrong: 0, players: new Set() };
        p.wrong += r.wrong;
        p.players.add(+r.player);
        per.set(r.sentence, p);
      }
      const sentences = [...per.values()].sort((a, b) => b.wrong - a.wrong).slice(0, 3).map((p) => ({ ...p, players: [...p.players].sort() }));
      return { game: t.game, topic: t.topic, acc: t.acc, wrong: t.wrong, seen: t.seen, sentences };
    });

  // each kid: when they last answered, and how much is waiting
  const kidsMap = new Map();
  for (const r of rows) {
    const p = +r.player;
    const k = kidsMap.get(p) || { player: p, last: 0, items: 0, due: 0 };
    k.items++;
    k.last = Math.max(k.last, ms(r.last_at));
    if (ms(r.due_at) - EARLY <= now) k.due++;
    kidsMap.set(p, k);
  }
  const kids = [...kidsMap.values()].sort((a, b) => a.player - b.player).map((k) => ({ ...k, late: now - k.last > lateDays * 864e5 }));
  return { topics: topics.map(({ rows: _r, ...t }) => t), next, kids };
}
