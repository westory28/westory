// 용모파기(容貌疤記): rules and rule-based bots. The browser plays solo games
// with this module and the room function plays online games with the same code,
// so a bot or a ruling never differs between the two. No model is called.
//
// The whole game is one JSON object `G` that only the solo browser or the server
// may hold. Players are shown `yongmoPublicView(G)` and their own
// `yongmoPrivateView(G, seat)`; the bots decide from those two views alone.

export const YONGMO_GAME_ID = 'yongmo-pagi';
// A table seats five, nine or twelve (user's instruction, 2026-12-15: only
// these three, so each can be balanced on its own).
export const YONGMO_SIZES = [5, 9, 12];
export const YONGMO_MIN_PLAYERS = 5;
export const YONGMO_MAX_PLAYERS = 12;
// The traitor (배신자) is on nobody's side: it wins by being the last one
// standing (user's instruction, 2026-12-15).
export const YONGMO_ROLES = ['bandit', 'mole', 'traitor', 'constable', 'physician', 'shaman', 'commoner'];
export const YONGMO_UNIQUE_ROLES = ['constable', 'physician', 'shaman'];
// Games made from this version on follow the rules of 2026-12-15: only the
// bandits act on the first night, a vote whose abstentions match or pass the
// most named accuses nobody, a removal by day is an execution, the traitor may
// be dealt, and tables of nine and more talk freely by day. A game begun before
// (`v` 1, still being played in a room) keeps the rules it began with.
export const YONGMO_VERSION = 2;
const current = (G) => (G.v || 1) >= 2;

// Chosen from bot-only simulations of the whole game, plea and judgment
// included, and scripts/verify-yongmo-core.mjs fails if a size leaves the fair
// band. With the rules of 2026-12-15 (only the bandits on the first night, a
// vote outweighed by abstentions accusing nobody) the 3,000-game shares are:
// five, village 45-46% against one bandit (a shaman in place of the second
// commoner: 42% without); nine, village 43%, bandits 37%, traitor 19%;
// twelve, 46%, 37%, 17%. Two bandits beside the traitor took 61-67% for the
// bandits at either size, and a mole joined from the start at nine 54%, so at
// nine the mole looks for the bandit and only at twelve does it start joined
// (YONGMO_RULES.moleJoinedFrom).
export const YONGMO_ROLE_SETS = {
  5: { bandit: 1, mole: 0, traitor: 0, constable: 1, physician: 1, shaman: 1, commoner: 1 },
  9: { bandit: 1, mole: 1, traitor: 1, constable: 1, physician: 1, shaman: 1, commoner: 3 },
  12: { bandit: 1, mole: 1, traitor: 1, constable: 1, physician: 1, shaman: 1, commoner: 6 },
};

export const YONGMO_RULES = {
  // The physician may tend the same person on consecutive nights only if true
  // (user's instruction, 2026-12-07: they may).
  guardRepeat: true,
  // The physician may tend themself.
  guardSelf: true,
  // The bandits win once their side is no fewer than everyone else. A mole that
  // has found them is of the side; one still looking is counted among
  // "everyone else" unless this is true.
  moleCounts: false,
  // How many times a bandit may change the night's choice after making it, so
  // partners can settle on one person without endless writes.
  raidChanges: 3,
  // The mole starts looking for the bandits on the first night only if true.
  moleFirstNight: false,
  // ...or when there is a single bandit, who cannot hold out alone for long.
  moleFirstNightAlone: true,
  // From this many players the mole starts the game joined: it and the bandits
  // know one another from the first night, and it does not look. Games begun
  // before 2026-12-15 joined it from nine (`yongmoMoleJoined`).
  moleJoinedFrom: 12,
  // The bandits strike from the first night, and the physician tends from it.
  // When false the first night only lets the bandits learn one another.
  firstNightRaid: true,
  // The traitor strikes on every this-many-th night only (the second, the
  // fourth...): striking every night beside the bandits, it won a third of
  // the games (2026-12-15 simulations). Once a game was tried as well: the
  // traitor then won 6-11%, and with the bandits gone and its blow spent no
  // one fell by night, so a table that would not vote never ended.
  traitorEvery: 2,
};

// What a teacher may set for the semester's rooms, kept in each game as
// `G.rules` (solo games and games begun before keep the defaults above).
// `guardSelfUntil` is the last night on which the physician may tend themself;
// 0 is to the end. The physician acts from the first night.
export const YONGMO_GUARD_SELF_UNTIL = [2, 3, 4, 0];
export function yongmoTableRules(value) {
  const guardSelf = typeof value?.guardSelf === 'boolean' ? value.guardSelf : YONGMO_RULES.guardSelf;
  const guardSelfUntil = YONGMO_GUARD_SELF_UNTIL.includes(value?.guardSelfUntil) ? value.guardSelfUntil : 0;
  return { guardSelf, guardSelfUntil };
}
/** Whether a table of this size (a game of version `v`) has its mole joined with the bandits from the start. */
export const yongmoMoleJoined = (size, v = YONGMO_VERSION) => size >= (v >= 2 ? YONGMO_RULES.moleJoinedFrom : 9);
/** Whether the physician may tend themself tonight. */
export function yongmoGuardsSelf(G) {
  if (!G.rules) return YONGMO_RULES.guardSelf;
  const { guardSelf, guardSelfUntil } = yongmoTableRules(G.rules);
  return guardSelf && (!guardSelfUntil || G.day <= guardSelfUntil);
}

// Names for bot seats: plain given names of the period, no historical figures.
export const YONGMO_BOT_NAMES = ['돌쇠', '막동', '개똥', '삼월', '언년', '끝순', '칠복', '만득', '덕배',
  '판돌', '분이', '옥분', '간난', '업동', '바우', '차돌', '순돌', '오월'];

// How long each phase of a room may take, in milliseconds, by the pace a
// teacher chose. Each includes the few seconds the phase's notice is on screen.
// The plea leaves the accused time to write a few lines; their plea, or most of
// the table asking to move on, still ends it early.
export const YONGMO_PACES = {
  fast: { draw: 20_000, night: 30_000, talk: 45_000, vote: 30_000, plea: 30_000, judge: 20_000 },
  normal: { draw: 25_000, night: 40_000, talk: 60_000, vote: 35_000, plea: 40_000, judge: 25_000 },
  slow: { draw: 30_000, night: 50_000, talk: 90_000, vote: 45_000, plea: 50_000, judge: 30_000 },
};
export const YONGMO_DEFAULT_PACE = 'normal';
// A person in a room who goes this long owing a choice, with no sign of being
// at the screen, has a bot play their seat.
export const YONGMO_AWAY_MS = 60_000;

// How the bots weigh things. Exported so the simulation can vary them.
export const YONGMO_BOT = {
  // Chance that a constable with only a "not a bandit" finding speaks up on day one.
  earlyClaim: 0.6,
  // Chance from day two on.
  lateClaim: 0.8,
  // A villager sends the accused to jail when their suspicion is at least this.
  judgeBar: 0.3,
  // How much an unchallenged claim to a single-holder role in the plea eases that suspicion.
  pleaTrust: 1.2,
  // Chance that an accused bandit pleads as a role nobody has claimed yet.
  pleaBluff: 0.35,
};

const fail = (code) => {
  const error = new Error(code);
  error.code = code;
  throw error;
};
const range = (size) => Array.from({ length: size }, (_, index) => index);
const shuffle = (list, rng) => {
  const result = [...list];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = Math.floor(rng() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
};
const gauss = (rng) => Math.sqrt(-2 * Math.log(1 - rng() * 0.999999)) * Math.cos(2 * Math.PI * rng());
const best = (items, value) => {
  let chosen = -1, top = -Infinity;
  for (const item of items) {
    const score = value(item);
    if (score > top) { top = score; chosen = item; }
  }
  return chosen;
};
const weighted = (items, weight, rng) => {
  const weights = items.map((item) => Math.max(0, weight(item)));
  let roll = rng() * weights.reduce((sum, value) => sum + value, 0);
  for (let index = 0; index < items.length; index += 1) {
    roll -= weights[index];
    if (roll < 0) return items[index];
  }
  return items[items.length - 1];
};

/** What the constable's probe finds: the traitor, too, is taken for a bandit. */
export const yongmoLooksBandit = (role) => role === 'bandit' || role === 'traitor';
export const yongmoTeam = (role) => (role === 'bandit' || role === 'mole' ? 'bandits' : role === 'traitor' ? 'traitor' : 'village');
export const yongmoRoleList = (size) => {
  const set = YONGMO_ROLE_SETS[size];
  if (!set) fail('size');
  return YONGMO_ROLES.flatMap((role) => new Array(set[role] || 0).fill(role));
};

/** A new game waiting for every seat to draw a tujeon strip. */
export function createYongmoGame({ seats, rng, roles, rules }) {
  const size = seats.length;
  if (size < YONGMO_MIN_PLAYERS || size > YONGMO_MAX_PLAYERS) fail('size');
  const deck = shuffle(roles ? [...roles] : yongmoRoleList(size), rng);
  if (deck.length !== size) fail('size');
  return {
    v: YONGMO_VERSION,
    size,
    ...(rules ? { rules: yongmoTableRules(rules) } : {}),
    seats: seats.map((seat) => ({ name: String(seat.name || ''), bot: seat.bot === true })),
    deck,
    picks: new Array(size).fill(-1),
    slots: new Array(size).fill(-1),
    roles: [],
    alive: new Array(size).fill(true),
    out: [],
    phase: 'draw',
    day: 0,
    acts: {},
    facts: {},
    contact: 0,
    lastGuard: -1,
    speeches: [],
    spoke: {},
    order: [],
    votes: {},
    accused: -1,
    pleaded: false,
    judges: {},
    lines: [],
    // Tables of nine and more talk in their own words by day (rooms only).
    chat: [],
    history: [],
    winner: '',
  };
}

const seatOk = (G, seat) => Number.isInteger(seat) && seat >= 0 && seat < G.size;
const living = (G) => range(G.size).filter((seat) => G.alive[seat]);

// ---------------------------------------------------------------- draw

/** The strip decides the role: slot `n` holds `deck[n]`, fixed before anyone draws. */
export function pickYongmoCard(G, seat, slot) {
  if (G.phase !== 'draw') fail('phase');
  if (!seatOk(G, seat)) fail('seat');
  if (G.picks[seat] !== -1) fail('picked');
  if (!seatOk(G, slot) || G.slots[slot] !== -1) fail('taken');
  G.picks[seat] = slot;
  G.slots[slot] = seat;
  return G;
}

/**
 * Before `slot` is drawn: should its strip hold `role`, it changes places
 * with a free strip of another role, where one is left. The strips are face
 * down, so nobody can tell. A person is so dealt, where the strips allow,
 * another role than in their last game (user's instruction, 2026-12-18).
 * Returns whether the strips moved.
 */
export function yongmoDealAnother(G, slot, role, rng) {
  if (G.phase !== 'draw' || !role || G.slots[slot] !== -1 || G.deck[slot] !== role) return false;
  const other = range(G.size).filter((index) => index !== slot && G.slots[index] === -1 && G.deck[index] !== role);
  if (!other.length) return false;
  const swap = other[Math.floor(rng() * other.length)];
  [G.deck[slot], G.deck[swap]] = [G.deck[swap], G.deck[slot]];
  return true;
}

/** One bot draws a free strip. Returns the seat, or -1 when no bot is left. */
export function yongmoBotDraw(G, rng) {
  if (G.phase !== 'draw') fail('phase');
  const seat = range(G.size).find((index) => G.seats[index].bot && G.picks[index] === -1);
  if (seat === undefined) return -1;
  const free = range(G.size).filter((slot) => G.slots[slot] === -1);
  pickYongmoCard(G, seat, free[Math.floor(rng() * free.length)]);
  return seat;
}

export const yongmoDrawReady = (G) => G.phase === 'draw' && G.seats.every((seat, index) => seat.bot || G.picks[index] !== -1);

/** Seats that did not draw in time get a random remaining strip; night one begins. */
export function finishYongmoDraw(G, rng) {
  if (G.phase !== 'draw') fail('phase');
  const free = shuffle(range(G.size).filter((slot) => G.slots[slot] === -1), rng);
  for (const seat of range(G.size)) if (G.picks[seat] === -1) pickYongmoCard(G, seat, free.pop());
  G.roles = G.picks.map((slot) => G.deck[slot]);
  G.facts = Object.fromEntries(range(G.size).map((seat) => [seat, []]));
  if (yongmoMoleJoined(G.size, G.v) && G.roles.includes('mole')) G.contact = 1;
  return startNight(G, rng);
}

function startNight(G, rng) {
  G.phase = 'night';
  G.day += 1;
  G.acts = {};
  G.votes = {};
  G.accused = -1;
  G.pleaded = false;
  G.judges = {};
  G.changes = {};
  G.dropped = [];
  // A bot mole looks as the night falls, so a side it joins knows it before choosing.
  if (rng) for (const seat of living(G)) if (G.roles[seat] === 'mole' && G.seats[seat].bot) botLooks(G, seat, rng);
  return G;
}

// ---------------------------------------------------------------- night

const factTargets = (G, seat, kind) => (G.facts[seat] || []).filter((fact) => fact.kind === kind).map((fact) => fact.target);

const moleEarly = (G) => YONGMO_RULES.moleFirstNight
  || (YONGMO_RULES.moleFirstNightAlone && G.deck.filter((role) => role === 'bandit').length === 1);
// The bandits' side: the bandits, and a mole once it has found them.
const ofTheSide = (G, seat) => G.roles[seat] === 'bandit' || (G.roles[seat] === 'mole' && !!G.contact);
const lookedTonight = (G, seat) => (G.facts[seat] || []).some((fact) => fact.kind === 'spy' && fact.day === G.day);

// A mole's look is answered at once. Finding a bandit, it joins the side that
// very night: the side knows it before the raid, and whoever had chosen to
// raid it chooses again.
function moleLooks(G, seat, target) {
  const bandit = G.roles[target] === 'bandit';
  G.facts[seat].push({ kind: 'spy', day: G.day, target, bandit });
  if (!bandit) return;
  G.contact = G.day;
  for (const other of range(G.size)) {
    if (G.roles[other] !== 'bandit' || G.acts[other] !== seat) continue;
    delete G.acts[other];
    G.dropped = [...(G.dropped || []), other];
  }
}
function botLooks(G, seat, rng) {
  if (G.acts[seat] !== undefined) return;
  const target = botNight(G, seat, rng);
  if (target < 0) return;
  G.acts[seat] = target;
  moleLooks(G, seat, target);
}

/** What this seat may do tonight, or null (commoners, the fallen, nothing left to do). */
export function yongmoNightAction(G, seat) {
  if (G.phase !== 'night' || !seatOk(G, seat) || !G.alive[seat]) return null;
  const alive = living(G), role = G.roles[seat];
  // A game begun before first-night raids (it has no `lines`, which came with
  // them) keeps its quiet first night, as its players were told.
  const quiet = G.day === 1 && !(YONGMO_RULES.firstNightRaid && Array.isArray(G.lines));
  let kind = '', targets = [];
  if (quiet && (role === 'bandit' || role === 'physician')) return null;
  if (G.day === 1 && role === 'mole' && !moleEarly(G)) return null;
  // On the first night only the bandits act (user's instruction, 2026-12-15).
  if (G.day === 1 && current(G) && role !== 'bandit') return null;
  if (role === 'bandit') {
    kind = 'raid';
    targets = alive.filter((other) => !ofTheSide(G, other));
  } else if (role === 'mole' && !G.contact && !lookedTonight(G, seat)) {
    const seen = factTargets(G, seat, 'spy');
    kind = 'spy';
    targets = alive.filter((other) => other !== seat && !seen.includes(other));
  } else if (role === 'constable') {
    const seen = factTargets(G, seat, 'probe');
    kind = 'probe';
    targets = alive.filter((other) => other !== seat && !seen.includes(other));
  } else if (role === 'physician') {
    kind = 'guard';
    const self = yongmoGuardsSelf(G);
    targets = alive.filter((other) => (self || other !== seat)
      && (YONGMO_RULES.guardRepeat || other !== G.lastGuard));
  } else if (role === 'shaman') {
    const seen = factTargets(G, seat, 'divine');
    kind = 'divine';
    targets = G.out.map((entry) => entry.seat).filter((other) => !seen.includes(other));
  } else if (role === 'traitor') {
    if (YONGMO_RULES.traitorEvery > 1 && G.day % YONGMO_RULES.traitorEvery !== 0) return null;
    // The traitor strikes alone, at anyone: the village and the bandits alike.
    kind = 'ambush';
    targets = alive.filter((other) => other !== seat);
  }
  return kind && targets.length ? { kind, targets } : null;
}

export function yongmoAct(G, seat, target) {
  if (G.phase !== 'night') fail('phase');
  const action = yongmoNightAction(G, seat);
  if (!action) fail('no-action');
  if (!action.targets.includes(target)) fail('target');
  const before = G.acts[seat];
  if (before === target) return G;
  // Bandits may change their mind a few times, to settle on one person together.
  if (before !== undefined && action.kind === 'raid') {
    G.changes = G.changes || {};
    if ((G.changes[seat] || 0) >= YONGMO_RULES.raidChanges) fail('changes');
    G.changes[seat] = (G.changes[seat] || 0) + 1;
  }
  G.acts[seat] = target;
  if (action.kind === 'spy') moleLooks(G, seat, target);
  return G;
}

/** Every living human with something to do tonight has chosen. */
export const yongmoNightReady = (G) => G.phase === 'night'
  && range(G.size).every((seat) => G.seats[seat].bot || G.acts[seat] !== undefined || !yongmoNightAction(G, seat));

// The bandits strike where most of them point; a split goes to the senior
// (lowest-seated) bandit who chose.
function raidTarget(G) {
  const picks = living(G).filter((seat) => G.roles[seat] === 'bandit' && G.acts[seat] !== undefined);
  if (!picks.length) return -1;
  const count = {};
  for (const seat of picks) count[G.acts[seat]] = (count[G.acts[seat]] || 0) + 1;
  const top = Math.max(...Object.values(count));
  return G.acts[picks.find((seat) => count[G.acts[seat]] === top)];
}

function settle(G) {
  const alive = living(G);
  const bandits = alive.filter((seat) => G.roles[seat] === 'bandit').length;
  // A mole that has found the bandits votes and stands with them, so the side
  // that is no fewer than the rest has won however the next day goes.
  const moles = alive.filter((seat) => G.roles[seat] === 'mole' && (YONGMO_RULES.moleCounts || !!G.contact)).length;
  // While the traitor lives neither side has won: it can still strike by
  // night. Left with one other, it has: that one cannot outvote it by day
  // and does not see the next night through.
  if (alive.some((seat) => G.roles[seat] === 'traitor')) {
    if (alive.length <= 2) G.winner = 'traitor';
  } else if (bandits === 0) G.winner = 'village';
  else if (bandits + moles >= alive.length - bandits - moles) G.winner = 'bandits';
  if (G.winner) G.phase = 'end';
  return !!G.winner;
}

export function resolveYongmoNight(G, rng) {
  if (G.phase !== 'night') fail('phase');
  // The mole is answered first: a look chosen before looks were answered at
  // once, or one a bot now makes for a seat left to it.
  for (const seat of living(G)) {
    if (G.roles[seat] !== 'mole' || G.contact || lookedTonight(G, seat)) continue;
    if (G.acts[seat] !== undefined) moleLooks(G, seat, G.acts[seat]);
    else if (G.seats[seat].bot) botLooks(G, seat, rng);
  }
  // A bandit whose raid the mole's joining took back and who did not choose
  // again strikes where a bot of the side would, so the night is not lost.
  for (const seat of G.dropped || []) {
    if (!G.alive[seat] || G.acts[seat] !== undefined) continue;
    const target = botNight(G, seat, rng);
    if (target >= 0) G.acts[seat] = target;
  }
  for (const seat of living(G)) {
    if (!G.seats[seat].bot || G.acts[seat] !== undefined) continue;
    const target = botNight(G, seat, rng);
    if (target >= 0) G.acts[seat] = target;
  }
  const actor = (role) => living(G).find((seat) => G.roles[seat] === role && G.acts[seat] !== undefined);
  const raid = raidTarget(G);
  const physician = actor('physician'), constable = actor('constable'), shaman = actor('shaman'), traitor = actor('traitor');
  const ambush = traitor === undefined ? -1 : G.acts[traitor];
  const guard = physician === undefined ? -1 : G.acts[physician];
  // The physician's watch turns away whoever comes for the one watched.
  const struck = [...new Set([raid, ambush].filter((seat) => seat >= 0))];
  const saved = struck.includes(guard);
  // The fallen are told in seat order, so nobody learns whose hand was whose.
  const victims = struck.filter((seat) => seat !== guard).sort((a, b) => a - b);
  const victim = victims.length ? victims[0] : -1;
  if (physician !== undefined) {
    G.lastGuard = guard;
    G.facts[physician].push({ kind: 'guard', day: G.day, target: guard, saved });
  } else G.lastGuard = -1;
  if (constable !== undefined) {
    const target = G.acts[constable];
    G.facts[constable].push({ kind: 'probe', day: G.day, target, bandit: yongmoLooksBandit(G.roles[target]) });
  }
  if (shaman !== undefined) {
    const target = G.acts[shaman];
    G.facts[shaman].push({ kind: 'divine', day: G.day, target, role: G.roles[target] });
  }
  for (const seat of victims) {
    G.alive[seat] = false;
    G.out.push({ seat, day: G.day, by: 'night' });
  }
  // `victim` is the first of `victims`, as games before the traitor kept it.
  G.history.push({ day: G.day, victim, ...(current(G) ? { victims } : {}), saved, tally: null, accused: -1, verdict: null, voted: -1 });
  G.acts = {};
  if (settle(G)) return G;
  G.phase = 'talk';
  G.spoke = {};
  G.order = shuffle(living(G).filter((seat) => G.seats[seat].bot), rng);
  return G;
}

// ---------------------------------------------------------------- talk

function normalizeSpeech(G, seat, speech) {
  const kind = speech?.kind;
  if (kind === 'pass') return null;
  const entry = { day: G.day, seat, kind, target: -1, role: '', verdict: '' };
  if (kind === 'suspect' || kind === 'trust') {
    if (!seatOk(G, speech.target) || speech.target === seat || !G.alive[speech.target]) fail('target');
    entry.target = speech.target;
    return entry;
  }
  if (kind !== 'claim') fail('speech');
  const role = speech.role;
  if (!['constable', 'physician', 'shaman', 'commoner'].includes(role) || !G.deck.includes(role)) fail('role');
  entry.role = role;
  const reported = speech.target !== undefined && speech.target !== -1;
  if (!reported) return entry;
  if (!seatOk(G, speech.target) || speech.target === seat) fail('target');
  if (role === 'constable') {
    if (!['bandit', 'clear'].includes(speech.verdict)) fail('verdict');
  } else if (role === 'shaman') {
    if (G.alive[speech.target] || !G.deck.includes(speech.verdict)) fail('verdict');
  } else fail('speech');
  entry.target = speech.target;
  entry.verdict = speech.verdict;
  return entry;
}

/** One statement a day. `{kind:'pass'}` keeps silent. Anyone may lie. */
export function yongmoSpeak(G, seat, speech) {
  if (G.phase !== 'talk') fail('phase');
  if (!seatOk(G, seat) || !G.alive[seat]) fail('seat');
  if (G.spoke[seat]) fail('spoke');
  const entry = normalizeSpeech(G, seat, speech);
  G.spoke[seat] = 1;
  if (entry) G.speeches.push(entry);
  return G;
}

/** The next bot in today's order speaks. Returns its seat, or -1 when all have. */
export function yongmoBotSpeak(G, rng) {
  if (G.phase !== 'talk') fail('phase');
  const seat = G.order.find((index) => G.alive[index] && !G.spoke[index]);
  if (seat === undefined) return -1;
  yongmoSpeak(G, seat, botSpeech(G, seat, rng) || { kind: 'pass' });
  return seat;
}

export const yongmoTalkReady = (G) => G.phase === 'talk'
  && living(G).every((seat) => G.seats[seat].bot || !!G.spoke[seat]);

/** Remaining bots speak, bots answer what was said about them, and voting opens. */
export function endYongmoTalk(G, rng) {
  if (G.phase !== 'talk') fail('phase');
  while (yongmoBotSpeak(G, rng) !== -1);
  for (const seat of G.order) {
    if (!G.alive[seat] || G.spoke[seat] === 2) continue;
    const reply = botReply(G, seat, rng);
    if (!reply) continue;
    const entry = normalizeSpeech(G, seat, reply);
    if (entry) G.speeches.push(entry);
    G.spoke[seat] = 2;
  }
  G.phase = 'vote';
  G.votes = {};
  return G;
}

// ---------------------------------------------------------------- vote

/** `target` -1 abstains. */
export function yongmoVote(G, seat, target) {
  if (G.phase !== 'vote') fail('phase');
  if (!seatOk(G, seat) || !G.alive[seat]) fail('seat');
  if (G.votes[seat] !== undefined) fail('voted');
  if (target !== -1 && (!seatOk(G, target) || target === seat || !G.alive[target])) fail('target');
  G.votes[seat] = target;
  return G;
}

export const yongmoVoteReady = (G) => G.phase === 'vote'
  && living(G).every((seat) => G.seats[seat].bot || G.votes[seat] !== undefined);

// A vote and a verdict are kept as counts only: who chose what is never recorded.
const tallyOf = (targets, voters) => {
  const votes = {};
  for (const target of targets) if (target >= 0) votes[target] = (votes[target] || 0) + 1;
  const named = Object.values(votes).reduce((sum, value) => sum + value, 0);
  return { votes, abstain: Math.max(0, voters - named) };
};
const verdictOf = (said) => ({ jail: said.filter(Boolean).length, free: said.filter((value) => !value).length });

/** The most accused must answer for themself; a tie accuses no one. */
export function resolveYongmoVote(G, rng) {
  if (G.phase !== 'vote') fail('phase');
  for (const seat of living(G)) {
    if (G.seats[seat].bot && G.votes[seat] === undefined) G.votes[seat] = botVote(G, seat, rng);
  }
  // Whoever let the time run out without choosing is counted as abstaining.
  const tally = tallyOf(Object.values(G.votes), living(G).length);
  const count = tally.votes;
  const top = Math.max(0, ...Object.values(count));
  const leaders = Object.keys(count).map(Number).filter((seat) => count[seat] === top);
  // Abstaining is a choice of its own: when as many or more abstain than name
  // the leader, nobody is accused (user's instruction, 2026-12-15).
  const heard = !current(G) || top > tally.abstain;
  const accused = top > 0 && leaders.length === 1 && heard ? leaders[0] : -1;
  const record = G.history[G.history.length - 1];
  record.tally = tally;
  record.accused = accused;
  G.votes = {};
  if (accused < 0) return startNight(G, rng);
  G.accused = accused;
  G.pleaded = false;
  G.judges = {};
  G.phase = 'plea';
  return G;
}

// ---------------------------------------------------------------- plea and judgment

/** The accused's last word: one statement of the same kinds as in the day's talk. */
export function yongmoPlead(G, seat, speech) {
  if (G.phase !== 'plea') fail('phase');
  if (seat !== G.accused) fail('seat');
  if (G.pleaded) fail('spoke');
  const entry = normalizeSpeech(G, seat, speech);
  G.pleaded = true;
  if (entry) G.speeches.push({ ...entry, plea: true });
  return G;
}

// In a room the accused may also speak in their own words before the plea is
// made: at most this many lines a plea, each already cleaned by the server.
// Everyone at the table reads them; the bots never do.
export const YONGMO_PLEA_LINES = 4;
export const YONGMO_PLEA_TEXT = 40;
export function yongmoPleaLine(G, seat, text) {
  if (G.phase !== 'plea') fail('phase');
  if (seat !== G.accused) fail('seat');
  if (G.pleaded) fail('spoke');
  if (typeof text !== 'string' || !text || Array.from(text).length > YONGMO_PLEA_TEXT) fail('text');
  const lines = G.lines || (G.lines = []);
  if (lines.filter((line) => line.day === G.day && line.seat === seat).length >= YONGMO_PLEA_LINES) fail('lines');
  lines.push({ day: G.day, seat, text });
  return G;
}

// At a table of nine or more the living also talk in their own words by day
// (user's instruction, 2026-12-15): through the day's talk, the vote and the
// judgment, but not over the accused's plea. Rooms only, each line already
// cleaned by the server; everyone at the table reads them, the bots never do.
// `at` is how many of the day's statements had been made, so a line keeps its
// place among them in the record.
export const YONGMO_CHAT_FROM = 9;
export const YONGMO_CHAT_TEXT = 40;
export const YONGMO_CHAT_DAY = 15;
export const YONGMO_CHAT_KEEP = 150;
const CHAT_PHASES = ['talk', 'vote', 'judge'];
/** Whether this game's table talks freely by day at all. */
export const yongmoChats = (G) => current(G) && G.size >= YONGMO_CHAT_FROM;
/** Whether the living may write now. */
export const yongmoChatOpen = (G) => yongmoChats(G) && CHAT_PHASES.includes(G.phase);
/** Lines this seat may still write today. */
export function yongmoChatLeft(G, seat) {
  const said = G.chatSaid?.[seat]?.day === G.day ? G.chatSaid[seat].count : 0;
  return Math.max(0, YONGMO_CHAT_DAY - said);
}
export function yongmoChatLine(G, seat, text) {
  if (!yongmoChatOpen(G)) fail('phase');
  if (!seatOk(G, seat) || !G.alive[seat]) fail('seat');
  if (typeof text !== 'string' || !text || Array.from(text).length > YONGMO_CHAT_TEXT) fail('text');
  if (!yongmoChatLeft(G, seat)) fail('lines');
  const at = G.speeches.filter((speech) => speech.day === G.day && !speech.plea).length;
  // Counted apart from the kept lines, which a busy day pushes out.
  G.chatSaid = { ...(G.chatSaid || {}), [seat]: { day: G.day, count: YONGMO_CHAT_DAY - yongmoChatLeft(G, seat) + 1 } };
  G.chat = [...(G.chat || []), { day: G.day, seat, phase: G.phase, at, text }].slice(-YONGMO_CHAT_KEEP);
  return G;
}

/** An accused bot speaks. Returns its seat, or -1 when there is nothing to do. */
export function yongmoBotPlea(G, rng) {
  if (G.phase !== 'plea') fail('phase');
  if (G.pleaded || !G.seats[G.accused].bot) return -1;
  yongmoPlead(G, G.accused, botPlea(G, G.accused, rng) || { kind: 'pass' });
  return G.accused;
}

/** A human's plea opens the judgment at once; a bot's is left on show until moved on. */
export const yongmoPleaReady = (G) => G.phase === 'plea' && G.pleaded && !G.seats[G.accused].bot;

/** A silent accused has nothing more to say; the others now decide. */
export function endYongmoPlea(G, rng) {
  if (G.phase !== 'plea') fail('phase');
  yongmoBotPlea(G, rng);
  G.pleaded = true;
  G.judges = {};
  G.phase = 'judge';
  return G;
}

/** `jail` true sends the accused to jail, false lets them go. The accused has no say. */
export function yongmoJudge(G, seat, jail) {
  if (G.phase !== 'judge') fail('phase');
  if (!seatOk(G, seat) || !G.alive[seat] || seat === G.accused) fail('seat');
  if (G.judges[seat] !== undefined) fail('voted');
  if (typeof jail !== 'boolean') fail('verdict');
  G.judges[seat] = jail;
  return G;
}

export const yongmoJudgeReady = (G) => G.phase === 'judge'
  && living(G).every((seat) => seat === G.accused || G.seats[seat].bot || G.judges[seat] !== undefined);

/** Jailed only when more say jail than release; an even split releases. */
export function resolveYongmoJudge(G, rng) {
  if (G.phase !== 'judge') fail('phase');
  const accused = G.accused;
  for (const seat of living(G)) {
    if (seat !== accused && G.seats[seat].bot && G.judges[seat] === undefined) G.judges[seat] = botJudge(G, seat, rng);
  }
  const verdict = verdictOf(Object.values(G.judges));
  const jailed = verdict.jail > verdict.free;
  const record = G.history[G.history.length - 1];
  record.verdict = verdict;
  record.voted = jailed ? accused : -1;
  if (jailed) {
    G.alive[accused] = false;
    G.out.push({ seat: accused, day: G.day, by: 'vote' });
  }
  if (settle(G)) {
    G.accused = -1;
    G.judges = {};
    return G;
  }
  return startNight(G, rng);
}

// ---------------------------------------------------------------- views

// A day as the table may read it. Games begun before votes were kept as counts
// carry each voter's choice (`ballots`, `judges`); only the counts are shown.
const publicDay = (day) => ({
  day: day.day, victim: day.victim, victims: day.victims || (day.victim >= 0 ? [day.victim] : []), saved: day.saved,
  tally: day.tally || (day.ballots ? tallyOf(Object.values(day.ballots), Object.keys(day.ballots).length) : null),
  accused: day.accused,
  verdict: day.verdict || (day.judges ? verdictOf(Object.values(day.judges)) : null),
  voted: day.voted,
});

/** Everything every player may know. Roles appear only when the game is over. */
export function yongmoPublicView(G) {
  const counts = {};
  for (const role of G.deck) counts[role] = (counts[role] || 0) + 1;
  return {
    v: G.v,
    size: G.size,
    seats: G.seats,
    alive: G.alive,
    phase: G.phase,
    day: G.day,
    slots: G.slots,
    counts,
    out: G.out,
    speeches: G.speeches,
    spoke: Object.keys(G.spoke).map(Number).filter((seat) => G.spoke[seat]),
    accused: G.accused,
    pleaded: G.pleaded,
    lines: G.lines || [],
    chat: G.chat || [],
    history: G.history.map(publicDay),
    winner: G.winner,
    roles: G.phase === 'end' ? G.roles : [],
    // The table's own rules, so everyone can read what this game allows.
    ...(G.rules ? { rules: G.rules } : {}),
  };
}

/** What one seat alone knows: its role, its night findings and its own choices. */
export function yongmoPrivateView(G, seat) {
  const role = G.roles[seat] || '';
  const mates = role === 'bandit'
    ? range(G.size).filter((other) => other !== seat && (G.roles[other] === 'bandit' || (G.roles[other] === 'mole' && G.contact)))
    : role === 'mole' && G.contact ? range(G.size).filter((other) => G.roles[other] === 'bandit') : [];
  const mateActs = {};
  if (role === 'bandit' && G.phase === 'night') {
    for (const mate of mates) if (G.roles[mate] === 'bandit' && G.acts[mate] !== undefined) mateActs[mate] = G.acts[mate];
  }
  return {
    seat,
    role,
    pick: G.picks[seat],
    mates: mates.map((other) => ({ seat: other, role: G.roles[other] })),
    contact: yongmoTeam(role) === 'bandits' ? G.contact : 0,
    facts: G.facts[seat] || [],
    action: yongmoNightAction(G, seat),
    act: G.phase === 'night' && G.acts[seat] !== undefined ? G.acts[seat] : -1,
    mateActs,
    // How many more times a bandit may change tonight's choice.
    changes: role === 'bandit' && G.phase === 'night'
      ? Math.max(0, YONGMO_RULES.raidChanges - ((G.changes || {})[seat] || 0)) : 0,
    vote: G.phase === 'vote' && G.votes[seat] !== undefined ? G.votes[seat] : -2,
    judge: G.phase === 'judge' && G.judges[seat] !== undefined ? (G.judges[seat] ? 1 : 0) : -1,
    spoke: !!G.spoke[seat],
  };
}

// ---------------------------------------------------------------- bots
//
// A bot reads the public record and its own private view, scores how much each
// living seat looks like a bandit, and acts for its side. Nothing here reads G
// beyond those two views.

const latestClaims = (pub) => {
  const claim = {};
  for (const speech of pub.speeches) if (speech.kind === 'claim') claim[speech.seat] = speech.role;
  return claim;
};

/**
 * Suspicion of every seat as `me` sees it. Without `me` this is what an
 * uninformed villager would conclude: the mood of the village.
 */
export function yongmoRead(pub, me) {
  const size = pub.size, score = new Array(size).fill(0), sure = new Array(size).fill('');
  const liar = new Array(size).fill(false), deadRole = {};
  const victims = pub.history.flatMap((day) => day.victims);
  // The bandits never strike their own, but a traitor may: with one dealt, a
  // seat that fell by night is only likely to have been innocent.
  const lone = !!pub.counts.traitor;
  const claim = latestClaims(pub);
  const claimants = (role) => Object.keys(claim).map(Number).filter((seat) => claim[seat] === role);

  if (!lone) for (const seat of victims) sure[seat] = 'clear';
  if (me) {
    for (const fact of me.facts) {
      if (fact.kind === 'probe' || fact.kind === 'spy') sure[fact.target] = fact.bandit ? 'bandit' : 'clear';
      if (fact.kind === 'guard' && fact.saved) sure[fact.target] = 'clear';
      if (fact.kind === 'divine') deadRole[fact.target] = { role: fact.role, weight: 1 };
    }
    for (const mate of me.mates) sure[mate.seat] = 'mate';
  }

  // Who is certainly lying about a role, from this seat's own knowledge.
  for (const seat of Object.keys(claim).map(Number)) {
    if (me && seat !== me.seat && claim[seat] === me.role && YONGMO_UNIQUE_ROLES.includes(me.role)) liar[seat] = true;
    if (deadRole[seat] && deadRole[seat].role !== claim[seat]) liar[seat] = true;
  }
  for (const speech of pub.speeches) {
    if (speech.kind !== 'claim' || speech.target < 0) continue;
    if (speech.role === 'constable') {
      const bandit = speech.verdict === 'bandit';
      if (me && speech.target === me.seat && bandit !== yongmoLooksBandit(me.role)) liar[speech.seat] = true;
      if (sure[speech.target] === 'bandit' && !bandit) liar[speech.seat] = true;
      if ((sure[speech.target] === 'clear' && speech.target !== speech.seat) && bandit) liar[speech.seat] = true;
    } else if (speech.role === 'shaman' && deadRole[speech.target] && deadRole[speech.target].role !== speech.verdict) {
      liar[speech.seat] = true;
    }
  }

  // A constable claim first made only after another claimed constable named
  // that seat a bandit is the weaker of the two.
  const reactive = new Array(size).fill(false), named = new Array(size).fill(false), claimed = new Array(size).fill(false);
  for (const speech of pub.speeches) {
    if (speech.kind !== 'claim' || speech.role !== 'constable') continue;
    if (!claimed[speech.seat] && named[speech.seat]) reactive[speech.seat] = true;
    claimed[speech.seat] = true;
    if (speech.verdict === 'bandit' && speech.target >= 0) named[speech.target] = true;
  }
  // How far a claimed role-holder's word is taken.
  const trust = (seat, role) => {
    if (liar[seat]) return -1;
    if (me && seat === me.seat) return 1;
    if (deadRole[seat]) return deadRole[seat].role === role ? deadRole[seat].weight : -1;
    const rivals = claimants(role);
    const contested = rivals.length > 1;
    if (sure[seat] === 'clear') return contested ? 0.7 : 0.95;
    if (!contested) return 0.8;
    if (role !== 'constable') return 0.4;
    if (reactive[seat]) return 0.15;
    return rivals.every((other) => other === seat || reactive[other]) ? 0.65 : 0.4;
  };

  // A shaman's word about the fallen, shared with the village.
  for (const speech of pub.speeches) {
    if (speech.kind !== 'claim' || speech.role !== 'shaman' || speech.target < 0) continue;
    const weight = trust(speech.seat, 'shaman');
    if (weight > 0 && !deadRole[speech.target]) deadRole[speech.target] = { role: speech.verdict, weight };
  }
  // A fallen seat whose claimed role is now known to be false lied all along.
  const exposed = new Array(size).fill(0);
  for (const seat of Object.keys(deadRole).map(Number)) {
    const known = deadRole[seat];
    if (known.role === 'bandit' || (claim[seat] && claim[seat] !== known.role)) exposed[seat] = known.weight;
  }

  for (const role of YONGMO_UNIQUE_ROLES) {
    const rivals = claimants(role).filter((seat) => pub.alive[seat] || !deadRole[seat]);
    if (rivals.length > 1) for (const seat of rivals) if (!liar[seat] && !(me && seat === me.seat)) score[seat] += 3 * (1 - trust(seat, role));
  }

  // believed[x]: how firmly a constable's word marks x a bandit (+) or not (-).
  const believed = new Array(size).fill(0), voiced = new Array(size).fill(0);
  for (const speech of pub.speeches) {
    const { seat, target } = speech;
    if (target < 0) continue;
    if (speech.kind === 'claim' && speech.role === 'constable') {
      const weight = exposed[seat] ? -exposed[seat] : trust(seat, 'constable');
      if (weight > 0) {
        score[target] += speech.verdict === 'bandit' ? 5 * weight : -3 * weight;
        believed[target] += speech.verdict === 'bandit' ? weight : -weight;
      } else score[target] += speech.verdict === 'bandit' ? 1.5 * weight : -1.2 * weight;
    } else if (speech.kind === 'suspect' || speech.kind === 'trust') {
      // Talk without a finding counts for little, and less each time it is repeated.
      const weight = exposed[seat] ? -0.8 * exposed[seat] : liar[seat] ? -0.4 : sure[seat] === 'clear' ? 0.6 : 0.32;
      const fade = weight > 0 ? 0.75 ** voiced[target] : 1;
      if (weight > 0) voiced[target] += 1;
      score[target] += (speech.kind === 'suspect' ? weight : -0.7 * weight) * fade;
    }
  }
  // Speaking or voting against someone a constable cleared, or for someone a
  // constable caught, says something about the speaker.
  for (const speech of pub.speeches) {
    if (speech.target < 0 || (speech.kind !== 'suspect' && speech.kind !== 'trust')) continue;
    const lean = believed[speech.target] * (speech.kind === 'suspect' ? -1 : 1);
    if (lean > 0) score[speech.seat] += 0.9 * lean;
  }

  // Votes and verdicts are counted without names, so they say nothing of the
  // voters: a bot reads only what was said aloud. Who spoke up for someone now
  // known to be a bandit, or against someone now known to be innocent, says
  // something about the speaker; so does having called a bandit out early.
  for (const speech of pub.speeches) {
    const who = speech.target;
    if (who < 0 || who === speech.seat || (speech.kind !== 'suspect' && speech.kind !== 'trust')) continue;
    const known = deadRole[who];
    const guilt = sure[who] === 'bandit' ? 1 : known ? (known.role === 'bandit' ? known.weight : -known.weight)
      : victims.includes(who) ? (lone ? -0.6 : -1) : 0;
    if (guilt > 0) score[speech.seat] += speech.kind === 'trust' ? 1.2 * guilt : -0.6 * guilt;
    else if (guilt < 0 && speech.kind === 'suspect') score[speech.seat] += 0.35 * -guilt;
  }
  for (const seat of range(size)) {
    if (liar[seat]) score[seat] += 6;
    if (sure[seat] === 'bandit') score[seat] += 100;
    if (sure[seat] === 'clear' && !liar[seat]) score[seat] -= 100;
    if (sure[seat] === 'mate') score[seat] -= 100;
  }
  return { score, sure, liar, claim, claimants, deadRole };
}

const views = (G, seat) => ({ pub: yongmoPublicView(G), me: yongmoPrivateView(G, seat) });
const othersAlive = (pub, me) => range(pub.size).filter((seat) => pub.alive[seat] && seat !== me.seat);
const evil = (me) => me.role === 'bandit' || (me.role === 'mole' && me.contact > 0);
const isMate = (me, seat) => me.mates.some((mate) => mate.seat === seat);
const reported = (pub, me) => pub.speeches
  .filter((speech) => speech.seat === me.seat && speech.kind === 'claim' && speech.target >= 0)
  .map((speech) => speech.target);
// Living seats a claimed constable has named as bandits.
const accusedBy = (pub, role) => pub.speeches
  .filter((speech) => speech.kind === 'claim' && speech.role === role && speech.verdict === 'bandit' && pub.alive[speech.seat]);

function botNight(G, seat, rng) {
  const action = yongmoNightAction(G, seat);
  if (!action) return -1;
  const { pub, me } = views(G, seat);
  const read = yongmoRead(pub, me), mood = yongmoRead(pub, null);
  const { targets } = action;
  if (action.kind === 'raid') {
    // A bot follows a human partner's choice rather than outvoting them.
    const human = me.mates.find((mate) => !pub.seats[mate.seat].bot && G.acts[mate.seat] !== undefined && mate.role === 'bandit');
    if (human && targets.includes(G.acts[human.seat])) return G.acts[human.seat];
    return best(targets, (other) => {
      if (isMate(me, other)) return -50;
      const claimed = read.claim[other];
      let threat = rng() * 1.5;
      if (claimed === 'constable') threat += 6;
      if (claimed === 'physician') threat += 3.5;
      if (claimed === 'shaman') threat += 3;
      if (mood.score[other] <= -2) threat += 2;
      for (const speech of pub.speeches) {
        if (speech.seat === other && speech.kind === 'suspect' && (isMate(me, speech.target) || speech.target === me.seat)) threat += 1;
      }
      return threat;
    });
  }
  if (action.kind === 'probe') {
    return best(targets, (other) => (mood.score[other] <= -2 ? -3 : read.score[other]) + gauss(rng) * 0.8);
  }
  if (action.kind === 'ambush') {
    // The traitor first takes those who could find it or keep others alive,
    // then whoever the village would hang on to; one the village already
    // means to be rid of can be left to the vote.
    return best(targets, (other) => {
      const claimed = read.claim[other];
      let threat = rng() * 2;
      if (claimed === 'constable') threat += 4;
      if (claimed === 'physician') threat += 3;
      if (claimed === 'shaman') threat += 2;
      if (mood.score[other] <= -2) threat += 1.5;
      if (mood.score[other] >= 2) threat -= 1.5;
      return threat;
    });
  }
  if (action.kind === 'spy') {
    return best(targets, (other) => mood.score[other] + gauss(rng));
  }
  if (action.kind === 'guard') {
    const constables = read.claimants('constable').filter((other) => pub.alive[other] && !read.liar[other]);
    return weighted(targets, (other) => {
      if (other === me.seat) return read.claim[me.seat] ? 2.4 : 1.4;
      if (read.liar[other] || read.score[other] > 2.5) return 0.1;
      if (constables.includes(other)) return constables.length === 1 ? 6 : 2.5;
      if (read.claim[other] === 'shaman') return 1.8;
      if (mood.score[other] <= -2) return 1.6;
      return Math.max(0.3, 1 - 0.2 * read.score[other]);
    }, rng);
  }
  // divine: those taken by vote first (their side is unknown), then victims who claimed a role
  return best(targets, (other) => {
    const entry = pub.out.find((item) => item.seat === other);
    return (entry.by === 'vote' ? 4 : read.claim[other] ? 2 : 0) + entry.day * 0.1 + rng() * 0.05;
  });
}

// What an ordinary villager would say today.
function plainSpeech(pub, me, read, rng) {
  const others = othersAlive(pub, me);
  const top = best(others, (seat) => read.score[seat] + gauss(rng) * 0.3);
  if (top >= 0 && read.score[top] >= 0.9) return rng() < 0.88 ? { kind: 'suspect', target: top } : null;
  const cleared = others.filter((seat) => read.score[seat] <= -1.5);
  if (cleared.length && rng() < 0.25) return { kind: 'trust', target: cleared[Math.floor(rng() * cleared.length)] };
  if (top >= 0 && rng() < 0.45) return { kind: 'suspect', target: top };
  return null;
}

function botSpeech(G, seat, rng) {
  const { pub, me } = views(G, seat);
  const read = yongmoRead(pub, me), mood = yongmoRead(pub, null);
  const others = othersAlive(pub, me);
  const said = reported(pub, me);
  const accusers = accusedBy(pub, 'constable').filter((speech) => speech.target === me.seat);

  if (evil(me)) {
    const foes = others.filter((other) => !isMate(me, other));
    if (!foes.length) return null;
    const constables = read.claimants('constable').filter((other) => pub.alive[other]);
    const cornered = accusedBy(pub, 'constable')
      .filter((speech) => (speech.target === me.seat || isMate(me, speech.target)) && pub.alive[speech.target]
        && speech.seat !== me.seat && !isMate(me, speech.seat));
    const sideClaimed = constables.some((other) => other === me.seat || isMate(me, other));
    if (cornered.length && !sideClaimed && pub.counts.constable && rng() < (me.role === 'bandit' ? 0.55 : 0.3)) {
      return { kind: 'claim', role: 'constable', target: cornered[0].seat, verdict: 'bandit' };
    }
    if (me.role === 'bandit' && !constables.length && pub.counts.constable && pub.day >= 2 && rng() < 0.1) {
      const framed = best(foes, (other) => mood.score[other] + gauss(rng) * 0.5);
      return { kind: 'claim', role: 'constable', target: framed, verdict: 'bandit' };
    }
    if (cornered.length && rng() < 0.6) return { kind: 'suspect', target: cornered[0].seat };
    if (rng() < 0.15) return null;
    return { kind: 'suspect', target: best(foes, (other) => mood.score[other] + gauss(rng) * 0.6) };
  }

  if (me.role === 'traitor') {
    // It passes for a villager: answers a charge, else points where the village already looks.
    if (accusers.length && !read.claim[me.seat] && rng() < 0.6) return { kind: 'claim', role: 'commoner' };
    if (accusers.length && rng() < 0.6) return { kind: 'suspect', target: accusers[0].seat };
    return plainSpeech(pub, me, mood, rng);
  }

  if (me.role === 'constable') {
    const probes = me.facts.filter((fact) => fact.kind === 'probe');
    const caught = probes.find((fact) => fact.bandit && pub.alive[fact.target] && !said.includes(fact.target));
    if (caught) return { kind: 'claim', role: 'constable', target: caught.target, verdict: 'bandit' };
    const rival = read.claimants('constable').some((other) => other !== me.seat);
    const fresh = [...probes].reverse().find((fact) => !said.includes(fact.target) && pub.alive[fact.target]);
    const pressed = accusers.length > 0 || mood.score[me.seat] >= 1.5 || rival || read.claim[me.seat] === 'constable';
    if (pressed || (fresh && rng() < (pub.day >= 2 ? YONGMO_BOT.lateClaim : YONGMO_BOT.earlyClaim))) {
      return fresh
        ? { kind: 'claim', role: 'constable', target: fresh.target, verdict: fresh.bandit ? 'bandit' : 'clear' }
        : read.claim[me.seat] === 'constable' ? plainSpeech(pub, me, read, rng) : { kind: 'claim', role: 'constable' };
    }
    return plainSpeech(pub, me, read, rng);
  }

  // Someone else alive says they hold this seat's single-holder role.
  const usurped = YONGMO_UNIQUE_ROLES.includes(me.role) && read.claim[me.seat] !== me.role
    && read.claimants(me.role).some((other) => other !== me.seat && pub.alive[other]);

  if (me.role === 'shaman') {
    const told = [...me.facts].reverse().filter((fact) => fact.kind === 'divine' && !said.includes(fact.target));
    const telling = told.find((fact) => fact.role === 'bandit' || (read.claim[fact.target] && read.claim[fact.target] !== fact.role)
      || YONGMO_UNIQUE_ROLES.includes(fact.role));
    const fact = telling && rng() < 0.9 ? telling : told.length && rng() < 0.25 ? told[0] : null;
    if (fact) return { kind: 'claim', role: 'shaman', target: fact.target, verdict: fact.role };
    if (usurped || accusers.length || mood.score[me.seat] >= 2) return read.claim[me.seat] === 'shaman' ? plainSpeech(pub, me, read, rng) : { kind: 'claim', role: 'shaman' };
    return plainSpeech(pub, me, read, rng);
  }

  if (me.role === 'physician') {
    if ((usurped || accusers.length || mood.score[me.seat] >= 2) && read.claim[me.seat] !== 'physician') return { kind: 'claim', role: 'physician' };
    const saved = me.facts.find((fact) => fact.kind === 'guard' && fact.saved && fact.target !== me.seat && pub.alive[fact.target]);
    const vouched = pub.speeches.some((speech) => speech.seat === me.seat && speech.kind === 'trust' && saved && speech.target === saved.target);
    if (saved && !vouched && rng() < 0.6) return { kind: 'trust', target: saved.target };
    return plainSpeech(pub, me, read, rng);
  }

  // commoner, or a mole who has not yet found the bandits
  if (me.role === 'mole') {
    const harmless = others.filter((other) => read.sure[other] === 'clear');
    if (harmless.length && rng() < 0.6) return { kind: 'suspect', target: best(harmless, (other) => mood.score[other] + gauss(rng) * 0.5) };
    return plainSpeech(pub, me, mood, rng);
  }
  if (accusers.length && !read.claim[me.seat] && rng() < 0.5) return { kind: 'claim', role: 'commoner' };
  return plainSpeech(pub, me, read, rng);
}

// A bot that already spoke may still answer a rival claim or an accusation.
function botReply(G, seat, rng) {
  const { pub, me } = views(G, seat);
  const read = yongmoRead(pub, me);
  const today = pub.speeches.filter((speech) => speech.day === pub.day);
  const mine = today.filter((speech) => speech.seat === me.seat);
  if (YONGMO_UNIQUE_ROLES.includes(me.role)) {
    const rival = today.find((speech) => speech.kind === 'claim' && speech.role === me.role && speech.seat !== me.seat);
    if (rival && read.claim[me.seat] !== me.role) {
      if (me.role === 'constable') {
        const said = reported(pub, me);
        const fact = [...me.facts].reverse().find((item) => item.kind === 'probe' && !said.includes(item.target));
        if (fact) return { kind: 'claim', role: 'constable', target: fact.target, verdict: fact.bandit ? 'bandit' : 'clear' };
      }
      return { kind: 'claim', role: me.role };
    }
  }
  const accuser = today.find((speech) => speech.kind === 'claim' && speech.role === 'constable'
    && speech.verdict === 'bandit' && speech.target === me.seat && pub.alive[speech.seat]);
  if (!accuser || mine.some((speech) => speech.target === accuser.seat)) return null;
  if (me.role === 'bandit') {
    const sideClaimed = read.claimants('constable').some((other) => other === me.seat || isMate(me, other));
    if (!sideClaimed && rng() < 0.5) return { kind: 'claim', role: 'constable', target: accuser.seat, verdict: 'bandit' };
  }
  return { kind: 'suspect', target: accuser.seat };
}

function botVote(G, seat, rng) {
  const { pub, me } = views(G, seat);
  const read = yongmoRead(pub, me), mood = yongmoRead(pub, null);
  const others = othersAlive(pub, me);
  if (evil(me)) {
    const foes = others.filter((other) => !isMate(me, other));
    const doomed = others.find((other) => isMate(me, other) && mood.score[other] >= 4);
    // Sometimes a bandit joins the vote against an exposed partner to look clean.
    if (doomed !== undefined && foes.length && rng() < 0.3) return doomed;
    if (!foes.length) return -1;
    return best(foes, (other) => mood.score[other] + (read.claim[other] === 'constable' ? 1 : 0) + gauss(rng) * 0.5);
  }
  if (me.role === 'mole') {
    const harmless = others.filter((other) => read.sure[other] === 'clear');
    const pool = harmless.length ? harmless : others;
    return best(pool, (other) => mood.score[other] + gauss(rng) * 0.5);
  }
  // Every one gone brings the traitor nearer its end: it names someone each day.
  if (me.role === 'traitor') return best(others, (other) => mood.score[other] + gauss(rng) * 0.6);
  const top = best(others, (other) => read.score[other] + gauss(rng) * 0.45);
  return top >= 0 && read.score[top] >= 0.15 ? top : -1;
}

// The accused's last word: a real role comes out, a bandit bluffs or points back.
function botPlea(G, seat, rng) {
  const { pub, me } = views(G, seat);
  const read = yongmoRead(pub, me), mood = yongmoRead(pub, null);
  const others = othersAlive(pub, me), said = reported(pub, me);
  // The votes are secret: those who called this seat suspicious today stand for its accusers.
  const pointed = others.filter((other) => pub.speeches.some((speech) => speech.day === pub.day
    && speech.seat === other && speech.kind === 'suspect' && speech.target === me.seat));
  const accusers = pointed.length ? pointed : others;
  if (evil(me)) {
    const foes = accusers.filter((other) => !isMate(me, other));
    const sideClaimed = read.claimants('constable').some((other) => other === me.seat || isMate(me, other));
    if (me.role === 'bandit' && !sideClaimed && !read.claim[me.seat] && pub.counts.constable && foes.length && rng() < 0.3) {
      return { kind: 'claim', role: 'constable', target: best(foes, (other) => mood.score[other] + gauss(rng) * 0.5), verdict: 'bandit' };
    }
    // A role with one holder that nobody has claimed is the safest thing to hide behind.
    const open = ['physician', 'shaman'].filter((role) => pub.counts[role] && !read.claimants(role).length);
    if (!read.claim[me.seat] && open.length && rng() < YONGMO_BOT.pleaBluff) return { kind: 'claim', role: open[Math.floor(rng() * open.length)] };
    if (!read.claim[me.seat] && rng() < 0.6) return { kind: 'claim', role: 'commoner' };
    return foes.length ? { kind: 'suspect', target: best(foes, (other) => mood.score[other] + gauss(rng) * 0.5) } : null;
  }
  if (me.role === 'traitor') {
    const open = ['physician', 'shaman'].filter((role) => pub.counts[role] && !read.claimants(role).length);
    if (!read.claim[me.seat] && open.length && rng() < YONGMO_BOT.pleaBluff) return { kind: 'claim', role: open[Math.floor(rng() * open.length)] };
    if (!read.claim[me.seat]) return { kind: 'claim', role: 'commoner' };
    return accusers.length ? { kind: 'suspect', target: best(accusers, (other) => mood.score[other] + gauss(rng) * 0.5) } : null;
  }
  if (me.role === 'constable') {
    const probes = [...me.facts].reverse().filter((fact) => fact.kind === 'probe' && !said.includes(fact.target));
    const fact = probes.find((item) => item.bandit && pub.alive[item.target]) || probes[0];
    return fact
      ? { kind: 'claim', role: 'constable', target: fact.target, verdict: fact.bandit ? 'bandit' : 'clear' }
      : { kind: 'claim', role: 'constable' };
  }
  if (me.role === 'shaman') {
    const fact = [...me.facts].reverse().find((item) => item.kind === 'divine' && !said.includes(item.target));
    return fact ? { kind: 'claim', role: 'shaman', target: fact.target, verdict: fact.role } : { kind: 'claim', role: 'shaman' };
  }
  if (me.role === 'physician') return { kind: 'claim', role: 'physician' };
  if (!read.claim[me.seat]) return { kind: 'claim', role: 'commoner' };
  const top = best(others, (other) => read.score[other] + gauss(rng) * 0.3);
  return top >= 0 ? { kind: 'suspect', target: top } : null;
}

// Jail (true) or release (false), after hearing the plea.
function botJudge(G, seat, rng) {
  const { pub, me } = views(G, seat);
  const accused = pub.accused;
  const read = yongmoRead(pub, me), mood = yongmoRead(pub, null);
  if (evil(me)) {
    // A partner is saved unless they are past saving; then one may join in to look clean.
    if (isMate(me, accused)) return mood.score[accused] >= 4 && rng() < 0.3;
    return rng() < 0.92;
  }
  if (me.role === 'mole') return read.sure[accused] === 'clear' || mood.score[accused] + gauss(rng) * 0.5 >= 0;
  if (me.role === 'traitor') return rng() < 0.85;
  // A plea that names a single-holder role nobody else has claimed is hard to wave away.
  const plea = pub.speeches.find((speech) => speech.plea && speech.day === pub.day && speech.seat === accused);
  const role = plea && plea.kind === 'claim' && YONGMO_UNIQUE_ROLES.includes(plea.role) ? plea.role : '';
  const eased = role && !read.liar[accused] && read.claimants(role).length === 1 ? YONGMO_BOT.pleaTrust : 0;
  return read.score[accused] - eased + gauss(rng) * 0.4 >= YONGMO_BOT.judgeBar;
}

// ---------------------------------------------------------------- driving a whole game

/** Plays the rest of a game with every unanswered seat acting as a bot does. */
export function playYongmoToEnd(G, rng, limit = 200) {
  for (let step = 0; step < limit && G.phase !== 'end'; step += 1) {
    if (G.phase === 'draw') finishYongmoDraw(G, rng);
    else if (G.phase === 'night') resolveYongmoNight(G, rng);
    else if (G.phase === 'talk') endYongmoTalk(G, rng);
    else if (G.phase === 'vote') resolveYongmoVote(G, rng);
    else if (G.phase === 'plea') endYongmoPlea(G, rng);
    else resolveYongmoJudge(G, rng);
  }
  return G;
}
