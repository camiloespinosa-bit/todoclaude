// Bloque 5 · Connect City — the connectors Jero and Luciana saw in class:
// but, so, because, however, although. (The full "I Am Ready" block stays in beta for another course.)
import { runGame } from '../engine.js';

const pick = (arr, n) => arr.slice().sort(() => Math.random() - 0.5).slice(0, n);

// ---------- World 1 · because & so ----------
const BECAUSE_SO = [
  { s: 'I was hungry, ___ I ate a sandwich.', a: ['so', 'because', 'but'], obj: 'chef' },
  { s: 'I ate a sandwich ___ I was hungry.', a: ['because', 'so', 'but'], obj: 'chef' },
  { s: 'It was raining, ___ we stayed at home.', a: ['so', 'because', 'but'], obj: 'rain' },
  { s: 'We stayed at home ___ it was raining.', a: ['because', 'so', 'but'], obj: 'rain' },
  { s: 'I was tired, ___ I went to bed early.', a: ['so', 'because', 'but'], obj: 'bed' },
  { s: 'I went to bed early ___ I was tired.', a: ['because', 'so', 'but'], obj: 'bed' },
  { s: 'I love music, ___ I play the guitar every day.', a: ['so', 'because', 'but'], obj: 'guitar' },
  { s: 'I play the guitar every day ___ I love music.', a: ['because', 'so', 'but'], obj: 'guitar' },
  { s: 'My dog was dirty, ___ I gave him a bath.', a: ['so', 'because', 'but'], obj: 'dog' },
  { s: 'I like books ___ they have great stories.', a: ['because', 'so', 'but'], obj: 'book' },
];
// the second half: a reason (because) or a result (so)?
const REASON_RESULT = [
  { s: 'I am happy... ___ it is my birthday!', ans: 'because', z: 0 },
  { s: 'I am thirsty... ___ I need water.', ans: 'so', z: 1 },
  { s: 'We are late... ___ the bus did not come.', ans: 'because', z: 0 },
  { s: 'It is cold... ___ I am wearing a jacket.', ans: 'so', z: 1 },
  { s: 'She is smiling... ___ she won the game.', ans: 'because', z: 0 },
  { s: 'The movie was boring... ___ I fell asleep.', ans: 'so', z: 1 },
  { s: 'I can\'t play outside... ___ it is raining.', ans: 'because', z: 0 },
  { s: 'I practiced a lot... ___ I played very well.', ans: 'so', z: 1 },
];
// ask "Why...?" and listen: the answers use because and so
const WHY_PARK = [
  { name: 'Sam', she: false, facts: "Hi! I'm Sam. I'm very tired today...",
    qs: [['Why are you tired?', "I'm tired because I played soccer all morning."], ['What are you going to do now?', "I'm tired, so I'm going to sleep!"], ['Why do you like soccer?', 'I like soccer because I play with my friends.']] },
  { name: 'Zoe', she: true, facts: "Hi! I'm Zoe. I'm so happy today!",
    qs: [['Why are you happy?', "I'm happy because it's my birthday!"], ['What did you do this morning?', 'I wanted a cake, so I made one with my mom.'], ['Why do you like birthdays?', 'I like birthdays because my family is together.']] },
  { name: 'Max', she: false, facts: "Hi! I'm Max. I have a new puppy!",
    qs: [['Why do you have a puppy?', 'I have a puppy because I helped my dad a lot.'], ['Why is your puppy dirty?', 'He played in the park, so he is very dirty!'], ['Why do you like dogs?', 'I like dogs because they are fun.']] },
  { name: 'Lily', she: true, facts: "Hi! I'm Lily. I'm wearing my raincoat.",
    qs: [['Why are you wearing a raincoat?', "I'm wearing a raincoat because it's raining."], ['Why are your shoes wet?', 'I walked in the rain, so my shoes are wet.'], ['Why do you like rainy days?', 'I like rainy days because I can read at home.']] },
  { name: 'Leo', she: false, facts: "Hi! I'm Leo. I'm eating a big sandwich!",
    qs: [['Why are you eating?', "I'm eating because I'm very hungry."], ['Why is it so big?', 'I was very hungry, so I made a big sandwich!'], ['Why do you like sandwiches?', 'I like sandwiches because they are easy to make.']] },
];

// ---------- World 2 · but & however ----------
const CONTRAST = [
  { s: 'I like pizza, ___ I don\'t like broccoli.', a: ['but', 'so', 'because'] },
  { s: 'I can swim, ___ I can\'t skate.', a: ['but', 'so', 'because'], obj: 'skates' },
  { s: 'My house is small, ___ it is very nice.', a: ['but', 'so', 'because'], obj: 'house' },
  { s: 'I studied a lot. ___, the test was difficult.', a: ['However', 'So', 'Because'], obj: 'book' },
  { s: 'I wanted to play outside. ___, it started to rain.', a: ['However', 'So', 'Because'], obj: 'rain' },
  { s: 'The cake looked bad. ___, it was delicious!', a: ['However', 'So', 'Because'] },
  { s: 'My brother is tall, ___ I am short.', a: ['but', 'so', 'because'] },
  { s: 'The game was hard. ___, we won!', a: ['However', 'So', 'Because'], obj: 'trophy' },
  { s: 'I have a dog, ___ I don\'t have a cat.', a: ['but', 'so', 'because'], obj: 'dog' },
  { s: 'It was sunny. ___, it was very cold.', a: ['However', 'So', 'Because'], obj: 'ice' },
];
// say it out loud on every step
const CAN_BUT_CANT = [
  { label: 'swim → skate', say: 'I can swim, <u>but</u> I can\'t skate.' },
  { label: 'dance → sing', say: 'I can dance, <u>but</u> I can\'t sing.' },
  { label: 'pizza → broccoli', say: 'I like pizza, <u>but</u> I don\'t like broccoli.' },
  { label: 'dog → cat', say: 'I have a dog, <u>but</u> I don\'t have a cat.' },
  { label: 'run → fly', say: 'I can run, <u>but</u> I can\'t fly!' },
  { label: 'math → art', say: 'Math is easy, <u>but</u> art is difficult.' },
];
const LIKE_BUT = [
  { a: 'Dogs', b: 'Cats', ia: 'dog', ib: 'cat' },
  { a: 'Soccer', b: 'Basketball', ia: 'ball' },
  { a: 'Pizza', b: 'Ice cream', ib: 'ice' },
  { a: 'Books', b: 'Video games', ia: 'book', ib: 'tv' },
  { a: 'Bikes', b: 'Skates', ia: 'bike', ib: 'skates' },
  { a: 'Summer', b: 'Winter', ib: 'ice' },
];

// ---------- World 3 · all five ----------
const CONNECT_STORIES = [
  { title: 'The rainy picnic', lines: ['We wanted to have a picnic.', 'However, it started to rain.', 'So we had the picnic in the living room.', 'Although it rained, we had a great day!'] },
  { title: 'The big game', lines: ['I wanted to win the soccer game.', 'So I practiced every day.', 'The game was hard, but we played well.', 'We won because we worked together!'] },
  { title: 'The lost dog', lines: ['My dog ran out of the house.', 'I was sad because I couldn\'t find him.', 'However, my neighbor found him in the park.', 'Although he was dirty, I gave him a big hug!'] },
  { title: 'The cake', lines: ['I wanted to make a cake for my mom.', 'But I didn\'t have any eggs.', 'So I went to the store.', 'Although it was hard, the cake was delicious!'] },
];
const MIX = [
  { s: '___ I was tired, I finished my homework.', a: ['Although', 'So', 'Because'], obj: 'book' },
  { s: '___ it was cold, we went to the beach.', a: ['Although', 'Because', 'So'], obj: 'ice' },
  { s: '___ the movie was long, I liked it.', a: ['Although', 'So', 'But'], obj: 'tv' },
  { s: 'I was sick, ___ I went to the doctor.', a: ['so', 'although', 'however'], obj: 'doctor' },
  { s: 'I like English ___ the games are fun.', a: ['because', 'although', 'so'] },
  { s: 'I like cats, ___ my mom doesn\'t like them.', a: ['but', 'because', 'so'], obj: 'cat' },
  { s: 'I was scared. ___, I went on the roller coaster.', a: ['However', 'Because', 'So'] },
  { s: '___ it was raining, we played soccer.', a: ['Although', 'Because', 'So'], obj: 'ball' },
  { s: 'The test was easy ___ I studied a lot.', a: ['because', 'although', 'but'], obj: 'book' },
  { s: 'I forgot my lunch, ___ my friend shared hers.', a: ['so', 'although', 'because'], obj: 'chef' },
];

const WORLDS = [
  {
    key: 'bridge', theme: 'present', landmark: 'hello', short: 'Because & so', name: 'BECAUSE & SO BRIDGE', tense: 'because = the reason · so = the result',
    color: '#00897B', light: '#80CBC4', ground: '#9CCC9C', ground2: '#86BE86', path: '#F1F8E9', rock: '#00695C', rock2: '#004D40',
    skyTop: '#4FB3BF', skyBottom: '#E8F6F3', fog: '#D7EEEA', hemi: ['#FFFFFF', '#6E9A7A', 2.0], sun: ['#FFFFFF', 2.3],
    music: [293.7, 349.2, 392.0, 440.0, 523.3, 587.3],
    frames: [],
    quests: [
      { type: 'stones', name: 'Connector Stones', short: 'because / so', title: 'Connector Stones', bank: BECAUSE_SO, count: 6, showcase: true },
      { type: 'zones', name: 'Reason or result?', short: 'Reason / result', labels: ['BECAUSE', 'SO'], subs: ['the reason', 'the result'], bank: REASON_RESULT, count: 6 },
      { type: 'interview', name: 'Why? Park', short: 'Why?', asks: 2, listen: 6, people: () => pick(WHY_PARK, 3) },
      { type: 'portal', name: 'Go into the portal' },
    ],
  },
  {
    key: 'hill', theme: 'past', landmark: 'clock', short: 'But & however', name: 'BUT & HOWEVER HILL', tense: 'but · however = something different',
    color: '#F57C00', light: '#FFCC80', ground: '#E9C46A', ground2: '#DDB45A', path: '#FFF3E0', rock: '#8D5A2B', rock2: '#5D3A1A',
    skyTop: '#F7A072', skyBottom: '#FFF1D6', fog: '#FBE3CC', hemi: ['#FFF3E0', '#9E8A6A', 1.9], sun: ['#FFE0B2', 2.4],
    music: [261.6, 293.7, 329.6, 392.0, 440.0, 523.3],
    frames: [],
    quests: [
      { type: 'stones', name: 'Contrast Stones', short: 'but / however', title: 'Contrast Stones', bank: CONTRAST, count: 6, showcase: true },
      { type: 'ladder', name: 'I Can, But I Can\'t', short: 'Can / can\'t', sign: 'I CAN, BUT I CAN\'T', steps: CAN_BUT_CANT },
      { type: 'opinion', name: 'I Like It, But...', short: 'Like, but', pairs: LIKE_BUT, count: 3, frame: 'I like <u>{x}</u>, <b>but</b> I don\'t like ...' },
      { type: 'portal', name: 'Go into the portal' },
    ],
  },
  {
    key: 'stage', theme: 'arena', landmark: 'trophy', short: 'Connect', name: 'CONNECT STAGE', tense: 'but · so · because · however · although',
    color: '#FDD835', light: '#FFF59D', ground: '#C9B6E4', ground2: '#B8A2D9', path: '#FFFDE7', rock: '#6A1B9A', rock2: '#4A148C',
    skyTop: '#3F51B5', skyBottom: '#FCE4EC', fog: '#E8DDF2', hemi: ['#FFFFFF', '#8E7AA8', 2.0], sun: ['#FFF8E1', 2.3],
    music: [261.6, 329.6, 392.0, 523.3, 659.3, 784.0],
    frames: [
      'I like ... <b>because</b> ...',
      'I was tired, <b>so</b> I ...',
      'I can ..., <b>but</b> I can\'t ...',
      'I studied a lot. <b>However</b>, ...',
      '<b>Although</b> it was difficult, I ...',
    ],
    quests: [
      { type: 'order', name: 'Connect the Story', short: 'Story', sign: 'CONNECT THE STORY', bank: CONNECT_STORIES, count: 2 },
      { type: 'stones', name: 'Mix Stones', short: 'All five', title: 'Mix Stones', bank: MIX, count: 6, showcase: true },
      { type: 'talk', name: 'The Connect Show', seconds: 120 },
      { type: 'portal', name: 'Go to the graduation stage', final: true },
    ],
  },
];

runGame({
  id: 'b5c',
  title: 'Connect City · Bloque 5',
  brand: 'CCA · Bloque 5 · Connect City',
  h1: '<span class="n">Connect</span> <span class="p">City</span>',
  ask: 'Who is playing today?',
  briefLine: 'but · so · because · however · although. Visit 3 places!',
  finaleTitle: 'You can connect your ideas, {name}! 🎓',
  finaleStage: 'THE GRADUATION STAGE',
  csvPrefix: 'Bloque5_ConnectCity',
  titleWorld: 2,
  graduation: { bonus: 30, line: 'can connect ideas in English with<br>but, so, because, however and although! 🌟' },
  worlds: WORLDS,
});
