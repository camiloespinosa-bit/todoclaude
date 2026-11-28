// Bloque 5 · I Am Ready — A2 consolidation (S25–S35)
// S25 Connect Everything (but, so, because, because of, as a result, however, although),
// S26 Ask Like a Pro (indirect questions), S27 Express Emotions (I feel ... because / I was ... when),
// S28 review, S29 My Opinions Matter (I think / In my opinion / I believe ... because),
// S30 Telling a Great Story (beginning, problem, ending), S31 The Big Interview,
// S32-S34 rehearsal and the Grand Finale (4-5 min), S35 graduation.
import { runGame } from '../engine.js';

const pick = (arr, n) => arr.slice().sort(() => Math.random() - 0.5).slice(0, n);

// ---------- S25 · Connector Stones ----------
const CONNECTORS = [
  { s: 'It was raining, ___ we stayed at home.', a: ['so', 'because', 'although'], obj: 'rain' },
  { s: 'I like pizza, ___ I don\'t like broccoli.', a: ['but', 'so', 'because'] },
  { s: 'I went to bed early ___ I was very tired.', a: ['because', 'so', 'however'], obj: 'bed' },
  { s: '___ I was tired, I finished my homework.', a: ['Although', 'So', 'Because of'], obj: 'book' },
  { s: 'I wanted to play outside. ___, it started to rain.', a: ['However', 'Because', 'So'], obj: 'rain' },
  { s: 'We stayed inside ___ the rain.', a: ['because of', 'because', 'although'], obj: 'rain' },
  { s: 'I practiced every day. ___, I won the game!', a: ['As a result', 'However', 'Although'], obj: 'trophy' },
  { s: 'I can swim, ___ I can\'t skate.', a: ['but', 'so', 'because of'], obj: 'skates' },
  { s: 'I was hungry, ___ I ate a sandwich.', a: ['so', 'but', 'although'], obj: 'chef' },
  { s: 'The game was cancelled ___ the storm.', a: ['because of', 'so', 'however'], obj: 'ball' },
  { s: 'I studied a lot. ___, the test was difficult.', a: ['However', 'So', 'Because'], obj: 'book' },
  { s: '___ it was cold, we went to the beach.', a: ['Although', 'Because', 'As a result'], obj: 'ice' },
];

// ---------- S25 + S28 · Connect the Story (4 steps, the connectors tell the order) ----------
const CONNECT_STORIES = [
  { title: 'The rainy picnic', lines: ['We wanted to have a picnic.', 'However, it started to rain.', 'So we had the picnic in the living room.', 'Although it rained, we had a great day!'] },
  { title: 'The big game', lines: ['I wanted to win the soccer game.', 'So I practiced every day.', 'As a result, I scored two goals.', 'My team won because we worked together.'] },
  { title: 'The lost dog', lines: ['My dog ran out of the house.', 'I was worried because I couldn\'t find him.', 'However, my neighbor found him in the park.', 'As a result, I was very happy!'] },
  { title: 'The cake', lines: ['I wanted to make a cake for my mom.', 'But I didn\'t have any eggs.', 'So I went to the store.', 'Although it was hard, the cake was delicious!'] },
];

// ---------- S27 · Feelings Park (ask about feelings, listen, say it) ----------
const FEELINGS = [
  { name: 'Sam', she: false, facts: "Hi! I'm Sam. I have a big test today...",
    qs: [['How do you feel today?', 'I feel nervous because I have a math test.'], ['When were you happy?', 'I was happy when I got a puppy!'], ['Why are you nervous?', "I'm nervous because the test is difficult."]] },
  { name: 'Zoe', she: true, facts: "Hi! I'm Zoe. Tomorrow I'm going to the beach!",
    qs: [['How do you feel today?', "I feel excited because I'm going to the beach tomorrow!"], ['When were you scared?', 'I was scared when I saw a big spider.'], ['Why are you excited?', "I'm excited because I love the sea."]] },
  { name: 'Max', she: false, facts: "Hi! I'm Max. My best friend moved to another city.",
    qs: [['How do you feel today?', 'I feel sad because my best friend moved away.'], ['When were you proud?', 'I was proud when I finished a big puzzle.'], ['What makes you happy?', 'Video calls with my friend make me happy!']] },
  { name: 'Lily', she: true, facts: "Hi! I'm Lily. I won a dance contest yesterday!",
    qs: [['How do you feel today?', 'I feel proud because I won a dance contest!'], ['When were you nervous?', 'I was nervous when I danced on the stage.'], ['How did you feel at the end?', 'I felt amazing, although I was very tired.']] },
  { name: 'Tom', she: false, facts: "Hi! I'm Tom. My little brother broke my robot...",
    qs: [['How do you feel today?', 'I feel angry because my brother broke my robot.'], ['When were you surprised?', 'I was surprised when my dad gave me a bike.'], ['What do you do when you are angry?', 'I take a deep breath, so I feel calm again.']] },
];

// ---------- S26 · Ask Like a Pro: polite questions (word order!) ----------
const ASK_PRO = [
  { s: 'Could you tell me where ___?', a: ['the library is', 'is the library', 'the library'], obj: 'book' },
  { s: 'Do you know what time ___?', a: ['the movie starts', 'does the movie start', 'starts the movie'], obj: 'tv' },
  { s: 'Could you tell me how much ___?', a: ['this bike costs', 'does this bike cost', 'costs this bike'], obj: 'bike' },
  { s: 'Do you know where ___?', a: ['the bathroom is', 'is the bathroom', 'the bathroom are'], obj: 'house' },
  { s: 'Could you tell me what ___?', a: ['your name is', 'is your name', 'your name'] },
  { s: 'Do you know when ___?', a: ['the bus arrives', 'does the bus arrive', 'arrives the bus'], obj: 'car' },
  { s: 'Could you tell me where ___ the phone?', a: ['you bought', 'did you buy', 'you buyed'], obj: 'phone' },
  { s: '___ tell me where the park is?', a: ['Could you', 'You could', 'Where could'], obj: 'flower' },
];

// ---------- S26 · Ask Like a Pro: the helpers in the plaza (ask politely, listen) ----------
const HELPERS = [
  { name: 'Ms. Rose', she: true, facts: "Hello! I'm Ms. Rose, the librarian. How can I help you?",
    qs: [['Could you tell me where the science books are?', 'Of course! They are next to the window.'], ['Do you know what time the library closes?', 'Yes, it closes at six o\'clock.'], ['Could you tell me how many books I can borrow?', 'You can borrow three books.']] },
  { name: 'Mr. Lopez', she: false, facts: "Good morning! I'm Mr. Lopez, the tour guide.",
    qs: [['Could you tell me where the museum is?', "Sure! It's behind the big park."], ['Do you know when the tour starts?', 'The tour starts at ten o\'clock.'], ['Could you tell me how much the ticket costs?', 'It costs five dollars.']] },
  { name: 'Chef Ana', she: true, facts: "Hi! I'm Chef Ana. Welcome to my restaurant!",
    qs: [['Could you tell me what the special is today?', 'Today the special is chicken with rice.'], ['Do you know if the soup is hot?', "Yes, it's very hot. Be careful!"], ['Could you tell me what dessert you have?', 'We have chocolate cake and ice cream.']] },
];

// ---------- S29 · My Opinions Matter ----------
const OPINION_PAIRS = [
  { a: 'Playing outside', b: 'Playing video games', ia: 'ball', ib: 'tv' },
  { a: 'Living in the city', b: 'Living in the country', ia: 'car', ib: 'flower' },
  { a: 'Reading books', b: 'Watching movies', ia: 'book', ib: 'tv' },
  { a: 'Having a dog', b: 'Having a cat', ia: 'dog', ib: 'cat' },
  { a: 'Summer vacation', b: 'Winter vacation', ia: 'ice' },
  { a: 'Learning music', b: 'Learning sports', ia: 'guitar', ib: 'ball' },
  { a: 'Traveling by plane', b: 'Traveling by car', ia: 'plane', ib: 'car' },
];

// ---------- S31 · The Big Interview: short answer or pro answer? ----------
const BIG_INTERVIEW = [
  { s: 'What is your favorite subject? → "Math."', z: 0 },
  { s: 'What is your favorite subject? → "Math, because I love solving problems."', z: 1 },
  { s: 'Do you like sports? → "Yes."', z: 0 },
  { s: 'Do you like sports? → "Yes, I love soccer, but I don\'t like tennis."', z: 1 },
  { s: 'What did you do last weekend? → "Nothing."', z: 0 },
  { s: 'What did you do last weekend? → "I went to the park, and then I played with my dog."', z: 1 },
  { s: 'What are you going to do next year? → "I don\'t know."', z: 0 },
  { s: 'What are you going to do next year? → "I\'m going to learn more English because I want to travel."', z: 1 },
  { s: 'How do you feel today? → "Fine."', z: 0 },
  { s: 'How do you feel today? → "I feel happy because it\'s Friday!"', z: 1 },
  { s: 'Can you cook? → "No."', z: 0 },
  { s: 'Can you cook? → "I can\'t cook, but I can make great sandwiches!"', z: 1 },
];

// ---------- S30 · A Great Story (beginning, problem, solution, ending) ----------
const GREAT_STORIES = [
  { title: 'The school trip', lines: ['Last year, my class went to the zoo.', 'Suddenly, I couldn\'t find my group!', 'However, a kind guard helped me find them.', 'In the end, it was the best trip ever!'] },
  { title: 'The birthday surprise', lines: ['It was my mom\'s birthday.', 'But we forgot to buy a present!', 'So we made a big card and a cake together.', 'She was so happy that she cried.'] },
  { title: 'The storm', lines: ['One night, there was a big storm.', 'The lights went out and I was scared.', 'My dad found a flashlight, so we told stories.', 'Although it was dark, it was a fun night!'] },
  { title: 'The new student', lines: ['A new student came to my school.', 'He was sad because he didn\'t have friends.', 'So I asked him to play soccer with me.', 'As a result, now he is my best friend!'] },
];

// ---------- S32-S34 · My Year in English (pick 3: First, Then, Finally) ----------
const MY_YEAR = [
  { id: 'mic', label: 'I introduced myself', say: 'I learned to introduce myself and talk about my family.' },
  { id: 'house', label: 'I described my world', say: 'I learned to describe my house and my neighborhood.' },
  { id: 'book', label: 'I told stories', say: 'I learned to tell stories in the past.' },
  { id: 'rocket', label: 'I talked about my future', say: 'I learned to talk about my plans for the future.' },
  { id: 'trophy', label: 'I won the games', say: 'I won a lot of games in English!' },
  { id: 'guitar', label: 'I gave my opinion', say: 'I learned to give my opinion with because.' },
  { id: 'phone', label: 'I asked like a pro', say: 'I learned to ask polite questions like a pro.' },
  { id: 'dog', label: 'I made friends', say: 'I made friends and played with them in English.' },
];

const WORLDS = [
  {
    key: 'connect', theme: 'present', landmark: 'sun', short: 'Connect', name: 'CONNECT CITY', tense: 'but · so · because · however · although',
    color: '#00897B', light: '#80CBC4', ground: '#9CCC9C', ground2: '#86BE86', path: '#F1F8E9', rock: '#00695C', rock2: '#004D40',
    skyTop: '#4FB3BF', skyBottom: '#E8F6F3', fog: '#D7EEEA', hemi: ['#FFFFFF', '#6E9A7A', 2.0], sun: ['#FFFFFF', 2.3],
    music: [293.7, 349.2, 392.0, 440.0, 523.3, 587.3],
    frames: [],
    quests: [
      { type: 'stones', name: 'Connector Stones', short: 'Connectors', title: 'Connector Stones', bank: CONNECTORS, count: 6, showcase: true },
      { type: 'order', name: 'Connect the Story', short: 'Connect story', sign: 'CONNECT THE STORY', bank: CONNECT_STORIES, count: 2 },
      { type: 'interview', name: 'Feelings Park', short: 'Feelings', asks: 2, listen: 6, people: () => pick(FEELINGS, 3) },
      { type: 'portal', name: 'Go into the portal' },
    ],
  },
  {
    key: 'plaza', theme: 'town', landmark: 'hello', short: 'Pro Talk', name: 'PRO TALK PLAZA', tense: 'Could you tell me...? In my opinion...',
    color: '#5E35B1', light: '#B39DDB', ground: '#B5C99A', ground2: '#A0B886', path: '#F3E5F5', rock: '#4527A0', rock2: '#311B92',
    skyTop: '#7E8CE0', skyBottom: '#F1EEFB', fog: '#E4E0F5', hemi: ['#FFFFFF', '#7A7A9A', 2.0], sun: ['#FFFFFF', 2.3],
    music: [329.6, 392.0, 440.0, 493.9, 587.3, 659.3],
    frames: [
      'My name is ... I am ... years old. I live in ...',
      'I like ... <b>because</b> ...',
      'I can ..., <b>but</b> I can\'t ...',
      '<b>In my opinion</b>, ... <b>because</b> ...',
      'Next year, I am going to ... <b>so</b> ...',
    ],
    quests: [
      { type: 'stones', name: 'Ask Like a Pro', short: 'Polite questions', title: 'Ask Like a Pro', bank: ASK_PRO, count: 5, showcase: true },
      { type: 'interview', name: 'The Help Desk', short: 'Help desk', asks: 2, listen: 6, people: () => HELPERS.slice() },
      { type: 'opinion', name: 'Opinion Arena', short: 'Opinions', pairs: OPINION_PAIRS, count: 3, frame: 'In my opinion, <u>{x}</u> is better because ...' },
      { type: 'zones', name: 'The Big Interview', short: 'Big interview', labels: ['SHORT', 'PRO ANSWER'], subs: ['"Yes."', '"Yes, because..."'], bank: BIG_INTERVIEW, count: 6, plain: true },
      { type: 'talk', name: 'Interview on the stage' },
      { type: 'portal', name: 'Go into the portal' },
    ],
  },
  {
    key: 'finale', theme: 'arena', landmark: 'trophy', short: 'Finale', name: 'GRAND FINALE STAGE', tense: 'I am ready!',
    color: '#FDD835', light: '#FFF59D', ground: '#C9B6E4', ground2: '#B8A2D9', path: '#FFFDE7', rock: '#6A1B9A', rock2: '#4A148C',
    skyTop: '#3F51B5', skyBottom: '#FCE4EC', fog: '#E8DDF2', hemi: ['#FFFFFF', '#8E7AA8', 2.0], sun: ['#FFF8E1', 2.3],
    music: [261.6, 329.6, 392.0, 523.3, 659.3, 784.0],
    frames: [
      '<b>I am</b> ... I live in ... In my house <b>there is</b> ...',
      'My best day <b>was</b> ... <b>First</b>, I ... <b>Then</b> ...',
      '<b>Right now</b>, I <b>am</b> learning ... I <b>can</b> ...',
      'Next year, I <b>am going to</b> ... <b>because</b> ...',
      'English was difficult, <b>but</b> ... <b>However</b>, now I ... <b>I am ready!</b>',
    ],
    quests: [
      { type: 'order', name: 'A Great Story', short: 'Great story', sign: 'A GREAT STORY', bank: GREAT_STORIES, count: 2 },
      { type: 'collect', name: 'My Year in English', short: 'My year', items: MY_YEAR, seq: true, hint: 'What did you learn this year? Pick 3!', sayLab: 'My year in English' },
      { type: 'talk', name: 'The Grand Finale Show', seconds: 240 },
      { type: 'portal', name: 'Go to the graduation stage', final: true },
    ],
  },
];

runGame({
  id: 'b5',
  title: 'I Am Ready · Bloque 5',
  brand: 'CCA · Bloque 5 · I Am Ready',
  h1: '<span class="n">I Am</span> <span class="p">Ready</span>',
  ask: 'Who is playing today?',
  briefLine: 'The last block of the year! Visit 3 places.',
  finaleTitle: 'You are ready, {name}! 🎓',
  finaleStage: 'THE GRADUATION STAGE',
  csvPrefix: 'Bloque5_IAmReady',
  titleWorld: 2,
  graduation: { bonus: 30, line: 'finished the English year at CCA<br>and is ready for A2! 🌟' },
  worlds: WORLDS,
});
