// What a written message shows about the kid's English: simple pattern checks, not a grammar
// checker. It counts structures the course teaches (connectors, past, -ing, going to, can, should,
// there is/are, comparatives, questions). It does not say if a sentence is right: the teacher does.

const NOT_PAST = new Set(['red', 'bed', 'need', 'feed', 'speed', 'seed', 'shed', 'weed', 'ted', 'fred', 'ned', 'bred', 'sled', 'shred', 'hundred', 'indeed', 'proceed']);
const IRREGULAR = /\b(was|were|went|had|did|saw|ate|made|got|came|took|ran|drank|gave|found|thought|told|said|bought|wrote|swam|won|lost|felt|left|met|sat|sang|slept|woke|knew|flew|drove|rode|broke|forgot|began)\b/i;

export const STRUCTURES = [
  { id: 'because', label: 'because', re: /\bbecause\b/i },
  { id: 'but', label: 'but', re: /\bbut\b/i },
  { id: 'so', label: 'so (resultado)', re: /,\s*so\b|\bso\s+(i|we|he|she|they|it|my|the)\b/i },
  { id: 'however', label: 'however', re: /\bhowever\b/i },
  { id: 'although', label: 'although', re: /\balthough\b/i },
  { id: 'past', label: 'pasado', test: (t) => IRREGULAR.test(t) || (t.match(/\b[a-z]{2,}ed\b/gi) || []).some((w) => !NOT_PAST.has(w.toLowerCase())) },
  { id: 'ing', label: 'presente progresivo (am/is/are + -ing)', re: /\b(am|is|are|'m|'s|'re)\s+\w+ing\b/i },
  { id: 'future', label: 'futuro (going to / will)', re: /\bgoing to\b|\bwill\b|'ll\b/i },
  { id: 'can', label: "can / can't", re: /\bcan('t|not)?\b/i },
  { id: 'should', label: 'should', re: /\bshould(n't)?\b/i },
  { id: 'there', label: 'there is / there are', re: /\bthere (is|are|was|were)\b/i },
  { id: 'compare', label: 'comparativos (-er than / more than)', re: /\b\w+er than\b|\bmore \w+ than\b/i },
  { id: 'like', label: 'I like / I love', re: /\bi (like|love)\b/i },
  { id: 'question', label: 'preguntas', re: /\?\s*$/ },
];

export const words = (t) => (String(t).match(/[a-zA-Z']+/g) || []).length;

export function structuresOf(text) {
  const t = String(text || '');
  return STRUCTURES.filter((s) => (s.test ? s.test(t) : s.re.test(t))).map((s) => s.id);
}

// summary of many messages: how many, words per message, and how often each structure appears
export function summary(msgs) {
  const n = msgs.length;
  const total = msgs.reduce((a, m) => a + words(m.body), 0);
  const count = {};
  for (const m of msgs) for (const id of structuresOf(m.body)) count[id] = (count[id] || 0) + 1;
  const used = STRUCTURES.filter((s) => count[s.id]).map((s) => ({ ...s, n: count[s.id] }));
  return { n, avgWords: n ? Math.round((total / n) * 10) / 10 : 0, used };
}
