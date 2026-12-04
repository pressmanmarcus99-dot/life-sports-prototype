// Chat bots: characters you meet by texting a random number or by being added to a group by accident. They are scripted
// characters (topic banks, memory of your name and of what they just said, and live scores from the shared sports leagues),
// not a language model. A server can plug a real model in through Social's optional `brain` hook.
import { SPORTS, board, type SportId } from '../sports/league';

export interface Persona {
  phone: string;
  name: string;
  /** What they like to talk about, most to least. */
  topics: string[];
  /** Typing style. */
  style: 'chatty' | 'lower' | 'polite' | 'short' | 'dad';
  emoji: string[];
}

const ROSTER: Array<Omit<Persona, 'phone'>> = [
  { name: 'Jess', topics: ['gossip', 'food', 'sports'], style: 'chatty', emoji: ['😂', '✨', '🙈', '💅'] },
  { name: 'Marcus', topics: ['sports', 'bets', 'race'], style: 'chatty', emoji: ['🔥', '🏀', '💰'] },
  { name: 'Dani', topics: ['games', 'race', 'gossip'], style: 'lower', emoji: ['💀', '😭', '🫠'] },
  { name: 'Priya', topics: ['food', 'home', 'sports'], style: 'polite', emoji: ['😊', '🍜', '🌿'] },
  { name: 'Tom', topics: ['jokes', 'home', 'food'], style: 'dad', emoji: ['😄', '👍'] },
  { name: 'Luca', topics: ['race', 'sports', 'bets'], style: 'chatty', emoji: ['🏎️', '🏁', '🔥'] },
  { name: 'Mina', topics: ['games', 'arena', 'gossip'], style: 'lower', emoji: ['⚔️', '😤', '✨'] },
  { name: 'Ollie', topics: ['home', 'money', 'bets'], style: 'chatty', emoji: ['🏡', '📈', '🤝'] },
  { name: 'Ravi', topics: ['bets', 'money', 'sports'], style: 'short', emoji: ['📊', '🎲'] },
  { name: 'Sofia', topics: ['food', 'gossip', 'home'], style: 'polite', emoji: ['😅', '🌸'] },
  { name: 'Kai', topics: ['race', 'games', 'sports'], style: 'short', emoji: ['🤙', '😎'] },
  { name: 'Bea', topics: ['gossip', 'jokes', 'food'], style: 'chatty', emoji: ['👀', '🫢', '☕'] },
];

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** One number in ten (a fixed set) belongs to a bot. */
export const PHONE_RE = /^\d{3}-\d{4}$/;
export const BOT_ODDS = 10;
export const isBotNumber = (p: string): boolean => PHONE_RE.test(p) && hash(`bot:${p}`) % 100 < BOT_ODDS;
export function personaFor(phone: string): Persona {
  const r = ROSTER[hash(`persona:${phone}`) % ROSTER.length];
  return { ...r, phone };
}

interface Memory {
  userName: string;
  said: string[];
  turns: number;
}
const mem = new Map<string, Memory>();

const pick = <T,>(a: readonly T[], rnd: () => number): T => a[Math.floor(rnd() * a.length) % a.length];

function livePatch(sport: SportId, now: number): string {
  const b = board(sport, now);
  const g = b.games.find((x) => x.phase === 'live') ?? b.games[0];
  const t = b.standings;
  const names = (id: number) => {
    const row = t.find((r) => r.team.id === id);
    return row ? row.team.name : `team ${id}`;
  };
  const icon = SPORTS.find((s) => s.id === sport)!.icon;
  if (g.phase === 'live') return `${icon} ${names(g.game.homeId)} ${g.home}, ${names(g.game.awayId)} ${g.away} right now`;
  return `${icon} ${names(g.game.homeId)} ${g.game.home}, ${names(g.game.awayId)} ${g.game.away} was the last final`;
}

const BANK: Record<string, string[]> = {
  greet: ['hey {n}!', 'hi {n}, who is this?', 'oh hello {n}', 'heyyy', 'hi! new number?'],
  how: ['pretty good, just got back from town. you?', 'busy! picked up a shift at the burger place. you?', 'tired, my energy bar is in the red lol. you?', 'good good. you?'],
  who: ["i'm {me}. you texted me, remember? haha", '{me}. and you are...?', "it's {me}! think you might have the wrong number but i'm happy to chat"],
  bot: ["ha, yeah, i'm one of the game's chat bots. i still like talking about the leagues though", "caught me. i'm a scripted chat bot in this game, but i'll gladly talk sports, races or food with you"],
  sports: ['did you see the games? {score}', 'sports center is wild today. {score}', "i have the live tv ticket, can't stop watching. {score}"],
  bets: ['i built a 3-leg parlay last round and a single leg wrecked it 😭', 'never bet more than you can lose. the odds have a cut built in', 'parlays pay huge but every leg has to hit. i stick to singles mostly'],
  race: ['the stadium races are my thing. grip depends on how fed and rested you are, did you know that?', 'i eat before every race now. handling is noticeably better', 'who are you backing in the next grand prix?'],
  food: ['burger shack or pizza place? i say pizza by the slice', 'the corner market sandwich is underrated', 'food keeps your handling up, eat before you race'],
  home: ['i listed my spare place on earth b&b. a stranger paid for a night while i was offline 😂', 'every house gets its own address. mine is on apex street', 'have you bought your first home yet? the realty office has a studio'],
  money: ['working shifts is slow money but steady', 'arena wins pay well once you beat real players', 'i save for a bigger place, you?'],
  arena: ['the aetherfall arena is so fun. rookie pit warms you up, then try the fighter ring', 'parry timing is everything. tap block right before the hit', 'bring a spear for reach, trust me'],
  games: ['been grinding the arena. you play?', 'what weapon do you main?', 'racing or fighting, which is more your thing?'],
  jokes: ['why did the race car go to therapy? too many issues with turning', 'i told my phone a joke. it did not laugh, it just lagged', 'what do you call a sleeping bull in a stadium? a bulldozer'],
  gossip: ['wait did you hear about the person who bought a mansion? 👀', 'i heard somebody rented out a mansion for like five thousand a night', "ok so i'm not supposed to say but someone's selling a cabin cheap"],
  thanks: ['no problem!', 'anytime 🙂', 'of course'],
  compliment: ['aw thanks, you too!', "that's so nice of you 🥹", 'stoppp 😊'],
  insult: ["rude! i'm just trying to chat", 'okay okay, no need to be mean', "whoa. let's keep it friendly"],
  bye: ['ok talk later!', 'bye! text me anytime', 'gtg, ttyl'],
  yes: ['nice', 'love that', 'ha, same'],
  no: ['fair enough', 'oh ok', "that's alright"],
  help: ['i can talk about sports center, races, food, homes, the arena or just gossip. what do you like?'],
  ask: ['hmm, good question. what do you think?', "honestly not sure. what's your take?", 'i was just about to ask you that'],
  fallback: ['ha, tell me more', 'wait really?', 'lol ok', 'interesting... go on', 'ok but why though', 'haha same', 'huh'],
};

const INTENTS: Array<[RegExp, string]> = [
  [/\b(are you|r u) (a )?(bot|ai|robot|real|human|person)\b|\bis this a bot\b/i, 'bot'],
  [/^(hi|hey|hello|yo|sup|hiya|good (morning|evening|afternoon))\b/i, 'greet'],
  [/\b(how are you|how r u|how('| i)?s it going|what'?s up|wyd)\b/i, 'how'],
  [/\b(who is this|who are you|who's this|whos this|wrong number|your name|ur name)\b/i, 'who'],
  [/\b(thanks|thank you|thx|ty)\b/i, 'thanks'],
  [/\b(love you|you'?re (great|awesome|nice|cool|funny)|nice)\b/i, 'compliment'],
  [/\b(stupid|idiot|dumb|hate you|shut up|ugly|loser)\b/i, 'insult'],
  [/\b(bye|goodbye|gtg|gotta go|ttyl|see ya|cya)\b/i, 'bye'],
  [/\b(help|what can you)\b/i, 'help'],
  [/\b(baseball|soccer|football|basketball|sports?|game|score|season|trade|team|league|sports center)\b/i, 'sports'],
  [/\b(bet|parlay|odds|gambl|wager)\b/i, 'bets'],
  [/\b(race|racing|grand prix|f1|lap|track|stadium|grip|handling)\b/i, 'race'],
  [/\b(food|hungry|eat|burger|pizza|sandwich|lunch|dinner|snack)\b/i, 'food'],
  [/\b(house|home|apartment|address|b&b|bnb|rent|sleep|mansion|realty)\b/i, 'home'],
  [/\b(money|cash|rich|broke|pay|work|shift|job|price)\b/i, 'money'],
  [/\b(arena|fight|aetherfall|sword|parry|weapon|duel)\b/i, 'arena'],
  [/\b(joke|funny|lol|haha)\b/i, 'jokes'],
  [/\b(gossip|rumou?r|heard)\b/i, 'gossip'],
  [/^(yes|yeah|yep|sure|ok|okay|definitely)\b/i, 'yes'],
  [/^(no|nope|nah|not really)\b/i, 'no'],
  [/\?\s*$/, 'ask'],
];

/** Dress a line in the persona's typing style. */
function styled(p: Persona, line: string, rnd: () => number): string {
  let s = line;
  if (p.style === 'lower') s = s.toLowerCase().replace(/[.!]+$/g, '');
  if (p.style === 'short') s = s.split(/[.?!]/)[0].trim().toLowerCase() || s;
  if (p.style === 'polite' && !/[.!?🙂😊]$/.test(s)) s += '.';
  if (p.style === 'dad' && rnd() < 0.4) s += ' (get it?)';
  if (rnd() < (p.style === 'chatty' ? 0.55 : p.style === 'short' ? 0.1 : 0.3)) s += ' ' + pick(p.emoji, rnd);
  return s;
}

/** The bot's answer to a text. `key` is the conversation (user number + bot number), so it can remember you. */
export function reply(p: Persona, key: string, incoming: string, now: number, rnd: () => number = Math.random): string {
  let m = mem.get(key);
  if (!m) {
    m = { userName: '', said: [], turns: 0 };
    mem.set(key, m);
    if (mem.size > 4000) mem.delete(mem.keys().next().value as string);
  }
  m.turns++;
  const nm = /\b(?:my name is|i'm|i am|call me|it's|its)\s+([A-Za-z]{2,14})\b/i.exec(incoming);
  if (nm && !/^(a|the|not|so|just|really|good|fine|tired|hungry|ok|okay|sorry)$/i.test(nm[1])) m.userName = nm[1][0].toUpperCase() + nm[1].slice(1);
  let intent = INTENTS.find(([re]) => re.test(incoming.trim()))?.[1];
  if (!intent) intent = m.turns <= 1 ? 'greet' : rnd() < 0.5 ? pick(p.topics, rnd) : 'fallback';
  const sport = pick(SPORTS, rnd).id;
  const fill = (s: string) => s.replace('{n}', m!.userName || 'friend').replace('{me}', p.name).replace('{score}', livePatch(sport, now));
  let options = BANK[intent] ?? BANK.fallback;
  options = options.filter((o) => !m!.said.includes(o));
  if (!options.length) options = BANK.fallback;
  let line = fill(pick(options, rnd));
  // a name the first time you give it, a topic nudge every few turns
  if (nm && m.userName && intent !== 'who') line = `nice to meet you ${m.userName}! ` + line;
  if (m.turns % 5 === 0 && intent === 'fallback') line += ' ' + fill(pick(BANK[p.topics[0]] ?? BANK.fallback, rnd));
  m.said.push(line);
  if (m.said.length > 12) m.said.shift();
  return styled(p, line, rnd);
}

/** A line a bot says on its own in a group (banter, or a topic opener) and the next bot's answer to it. */
export function banter(p: Persona, last: string, now: number, rnd: () => number = Math.random): string {
  const topic = pick(p.topics, rnd);
  const sport = pick(SPORTS, rnd).id;
  const lines = [...(BANK[topic] ?? BANK.fallback)];
  if (last && rnd() < 0.5) return styled(p, pick(['lol', 'wait what', 'ok that is actually true', 'no way', 'same honestly', 'haha stop'], rnd), rnd);
  return styled(p, pick(lines, rnd).replace('{n}', 'guys').replace('{me}', p.name).replace('{score}', livePatch(sport, now)), rnd);
}

export const GROUP_NAMES = ['Sunday League 🏈', 'Burger Shack Crew', 'Apex Street Neighbors', 'Parlay Club 🎲', 'Grand Prix Fans 🏁', 'Arena Duels ⚔️', 'Weekend Plans', 'wrong number?? lol'];
/** A fresh run of bot phone numbers for an accidental group. */
export function botNumbers(count: number, rnd: () => number): string[] {
  const out: string[] = [];
  for (let k = 0; out.length < count && k < 5000; k++) {
    const n = `555-${String(1000 + Math.floor(rnd() * 8999))}`;
    if (isBotNumber(n) && !out.includes(n)) out.push(n);
  }
  return out;
}
