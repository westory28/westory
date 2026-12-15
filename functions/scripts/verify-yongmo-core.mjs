import test from 'node:test';
import assert from 'node:assert/strict';
import {
  YONGMO_MIN_PLAYERS, YONGMO_MAX_PLAYERS, YONGMO_ROLES, YONGMO_ROLE_SETS, YONGMO_UNIQUE_ROLES,
  createYongmoGame, pickYongmoCard, yongmoBotDraw, yongmoDrawReady, finishYongmoDraw,
  yongmoNightAction, yongmoAct, yongmoNightReady, resolveYongmoNight,
  yongmoSpeak, yongmoBotSpeak, yongmoTalkReady, endYongmoTalk,
  yongmoVote, yongmoVoteReady, resolveYongmoVote,
  yongmoPlead, yongmoBotPlea, yongmoPleaReady, endYongmoPlea, yongmoJudge, yongmoJudgeReady, resolveYongmoJudge,
  yongmoPublicView, yongmoPrivateView, yongmoRoleList, yongmoTeam, playYongmoToEnd,
  yongmoTableRules, yongmoGuardsSelf, YONGMO_GUARD_SELF_UNTIL,
  yongmoPleaLine, YONGMO_PLEA_LINES, YONGMO_PLEA_TEXT,
  YONGMO_SIZES, YONGMO_VERSION, YONGMO_RULES, yongmoMoleJoined, yongmoLooksBandit,
  yongmoChats, yongmoChatOpen, yongmoChatLeft, yongmoChatLine, YONGMO_CHAT_DAY, YONGMO_CHAT_TEXT, YONGMO_CHAT_KEEP,
} from '../yongmoCore.mjs';

const random = (seed) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};
const seats = (size, humans = 0) => Array.from({ length: size }, (_, index) => ({ name: `p${index}`, bot: index >= humans }));
// A game whose roles are fixed by seat: every seat draws its own strip.
const fixed = (roles, humans = roles.length, v = YONGMO_VERSION) => {
  const G = createYongmoGame({ seats: seats(roles.length, humans), rng: () => 0.999999, roles });
  G.deck = [...roles];
  if (v < 2) {
    G.v = v;
    delete G.chat;
  }
  roles.forEach((_, seat) => pickYongmoCard(G, seat, seat));
  return finishYongmoDraw(G, random(1));
};
// A game begun before 2026-12-15, as a room may still be playing one: every
// role acts from the first night and any single leader of the vote is accused.
const legacy = (roles, humans) => fixed(roles, humans, 1);
// Every living seat lets the day pass, saying nothing and naming nobody, so the next night falls.
const passDay = (G, seed) => {
  if (G.phase === 'night') resolveYongmoNight(G, random(seed));
  endYongmoTalk(G, random(seed));
  G.alive.forEach((alive, seat) => { if (alive) yongmoVote(G, seat, -1); });
  resolveYongmoVote(G, random(seed));
  assert.equal(G.phase, 'night');
  return G;
};
const NINE = ['bandit', 'mole', 'traitor', 'constable', 'physician', 'shaman', 'commoner', 'commoner', 'commoner'];
const code = (work) => { try { work(); } catch (error) { return error.code; } return ''; };
// The accused keeps silent and every other living seat gives the same verdict.
const sentence = (G, jail, seed = 1) => {
  endYongmoPlea(G, random(seed));
  G.alive.forEach((alive, seat) => { if (alive && seat !== G.accused) yongmoJudge(G, seat, jail); });
  return resolveYongmoJudge(G, random(seed));
};

test('tables seat five, nine or twelve, each with a complete role set and one of each investigator', () => {
  assert.deepEqual(YONGMO_SIZES, [5, 9, 12]);
  assert.deepEqual([YONGMO_MIN_PLAYERS, YONGMO_MAX_PLAYERS], [5, 12]);
  assert.deepEqual(Object.keys(YONGMO_ROLE_SETS).map(Number), YONGMO_SIZES);
  for (const size of YONGMO_SIZES) {
    const set = YONGMO_ROLE_SETS[size], list = yongmoRoleList(size);
    assert.equal(list.length, size);
    assert.deepEqual(Object.keys(set).sort(), [...YONGMO_ROLES].sort());
    assert.equal(set.constable, 1);
    assert.equal(set.physician, 1);
    assert.ok(set.shaman <= 1 && set.mole <= 1 && set.traitor <= 1 && set.commoner >= 1);
    // The bandits never start at or above half of the others.
    assert.ok(set.bandit >= 1 && set.bandit * 2 < size - set.bandit);
  }
  // The traitor sits at the two larger tables only.
  assert.deepEqual(YONGMO_SIZES.map((size) => YONGMO_ROLE_SETS[size].traitor), [0, 1, 1]);
  for (const size of [4, 6, 7, 8, 10, 11, 13]) assert.equal(code(() => yongmoRoleList(size)), 'size', `${size} players`);
});

test('the strip a seat draws decides its role, and a taken strip cannot be drawn', () => {
  const G = createYongmoGame({ seats: seats(9, 2), rng: random(3) });
  const deck = [...G.deck];
  assert.deepEqual([...deck].sort(), yongmoRoleList(9).sort());
  pickYongmoCard(G, 0, 4);
  assert.equal(code(() => pickYongmoCard(G, 1, 4)), 'taken');
  assert.equal(code(() => pickYongmoCard(G, 0, 2)), 'picked');
  assert.equal(yongmoDrawReady(G), false);
  assert.deepEqual(yongmoPublicView(G).roles, []);
  pickYongmoCard(G, 1, 0);
  assert.equal(yongmoDrawReady(G), true);
  const rng = random(4);
  while (yongmoBotDraw(G, rng) !== -1);
  finishYongmoDraw(G, rng);
  assert.deepEqual(G.deck, deck);
  assert.equal(G.roles[0], deck[4]);
  assert.equal(G.roles[1], deck[0]);
  assert.deepEqual([...G.slots].sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(G.phase, 'night');
  assert.equal(G.day, 1);
});

test('a game begun before: the bandits strike and the physician tends from the first night; the constable works, and the mole of a lone bandit', () => {
  const G = legacy(['bandit', 'mole', 'constable', 'physician', 'commoner']);
  assert.deepEqual(yongmoNightAction(G, 0), { kind: 'raid', targets: [1, 2, 3, 4] });
  assert.deepEqual(yongmoNightAction(G, 3), { kind: 'guard', targets: [0, 1, 2, 3, 4] });
  assert.equal(yongmoNightAction(G, 4), null);
  assert.deepEqual(yongmoNightAction(G, 2), { kind: 'probe', targets: [0, 1, 3, 4] });
  // With a single bandit the mole starts looking at once.
  assert.deepEqual(yongmoNightAction(G, 1), { kind: 'spy', targets: [0, 2, 3, 4] });
  // A game begun before first-night raids (no `lines`) keeps the quiet first night it was told of.
  const older = structuredClone(G);
  delete older.lines;
  assert.deepEqual([yongmoNightAction(older, 0), yongmoNightAction(older, 3)], [null, null]);
  assert.equal(yongmoNightAction(older, 2).kind, 'probe');
  assert.equal(yongmoNightReady(G), false);
  assert.equal(code(() => yongmoAct(G, 2, 2)), 'target');
  assert.equal(code(() => yongmoAct(G, 4, 0)), 'no-action');
  assert.equal(code(() => yongmoAct(G, 0, 0)), 'target');
  yongmoAct(G, 2, 0);
  yongmoAct(G, 1, 3);
  yongmoAct(G, 0, 4);
  assert.equal(yongmoNightReady(G), false);
  yongmoAct(G, 3, 4);
  assert.equal(yongmoNightReady(G), true);
  resolveYongmoNight(G, random(5));
  assert.equal(G.phase, 'talk');
  // The physician was there on the very first night.
  assert.deepEqual(G.history[0], { day: 1, victim: -1, saved: true, tally: null, accused: -1, verdict: null, voted: -1 });
  assert.deepEqual(G.facts[2], [{ kind: 'probe', day: 1, target: 0, bandit: true }]);
  assert.deepEqual(G.facts[1], [{ kind: 'spy', day: 1, target: 3, bandit: false }]);
  assert.deepEqual(G.facts[3], [{ kind: 'guard', day: 1, target: 4, saved: true }]);
  assert.deepEqual(G.alive, [true, true, true, true, true]);

  // Unguarded, the first night's victim falls.
  const raided = legacy(['bandit', 'mole', 'constable', 'physician', 'commoner']);
  yongmoAct(raided, 0, 2);
  yongmoAct(raided, 3, 3);
  resolveYongmoNight(raided, random(6));
  assert.deepEqual([raided.history[0].victim, raided.alive[2]], [2, false]);
  assert.deepEqual(raided.out, [{ seat: 2, day: 1, by: 'night' }]);

  // Two bandits hold out by themselves, so their mole waits for the second night.
  const big = legacy(['bandit', 'bandit', 'mole', 'constable', 'physician', 'shaman', 'commoner', 'commoner']);
  assert.equal(yongmoNightAction(big, 2), null);
  assert.equal(yongmoNightAction(big, 0).kind, 'raid');
});

test('a view never shows another seat its secrets', () => {
  const G = passDay(fixed(['bandit', 'bandit', 'constable', 'physician', 'shaman', 'commoner', 'commoner']), 6);
  yongmoAct(G, 2, 0);
  resolveYongmoNight(G, random(6));
  const pub = yongmoPublicView(G);
  assert.deepEqual(pub.roles, []);
  assert.equal(JSON.stringify(pub).includes('probe'), false);
  assert.equal('deck' in pub || 'facts' in pub || 'acts' in pub || 'votes' in pub || 'picks' in pub, false);
  assert.deepEqual(yongmoPrivateView(G, 0).mates, [{ seat: 1, role: 'bandit' }]);
  assert.deepEqual(yongmoPrivateView(G, 5).mates, []);
  assert.deepEqual(yongmoPrivateView(G, 5).facts, []);
  assert.equal(yongmoPrivateView(G, 2).facts.length, 1);
  assert.equal(yongmoPrivateView(G, 3).role, 'physician');
});

test('the physician saves the attacked, and may tend the same person night after night', () => {
  const G = fixed(['bandit', 'bandit', 'constable', 'physician', 'shaman', 'commoner', 'commoner']);
  resolveYongmoNight(G, random(7));
  endYongmoTalk(G, random(7));
  for (const seat of [0, 1, 2, 3, 4, 5, 6]) yongmoVote(G, seat, -1);
  assert.equal(yongmoVoteReady(G), true);
  resolveYongmoVote(G, random(7));
  assert.equal(G.phase, 'night');
  assert.equal(G.day, 2);
  assert.equal(G.history[0].voted, -1);
  assert.deepEqual(yongmoNightAction(G, 0).targets, [2, 3, 4, 5, 6]);
  yongmoAct(G, 0, 5);
  yongmoAct(G, 1, 6);
  assert.deepEqual(yongmoPrivateView(G, 1).mateActs, { 0: 5 });
  assert.deepEqual(yongmoPrivateView(G, 5).mateActs, {});
  yongmoAct(G, 3, 5);
  yongmoAct(G, 2, 1);
  resolveYongmoNight(G, random(8));
  // A split between two bandits goes to the lower seat; the physician was there.
  assert.deepEqual(G.history[1], { day: 2, victim: -1, victims: [], saved: true, tally: null, accused: -1, verdict: null, voted: -1 });
  assert.deepEqual(G.facts[3], [{ kind: 'guard', day: 2, target: 5, saved: true }]);
  endYongmoTalk(G, random(8));
  for (const seat of [0, 1, 2, 3, 4, 5, 6]) yongmoVote(G, seat, -1);
  resolveYongmoVote(G, random(8));
  assert.equal(yongmoNightAction(G, 3).targets.includes(5), true, 'the one tended last night may be tended again');
  yongmoAct(G, 0, 5);
  yongmoAct(G, 1, 5);
  yongmoAct(G, 3, 3);
  resolveYongmoNight(G, random(9));
  assert.deepEqual([G.history[2].victim, G.history[2].victims], [5, [5]]);
  assert.equal(G.alive[5], false);
  assert.deepEqual(G.out, [{ seat: 5, day: 3, by: 'night' }]);
  // The shaman may now read the fallen, and only the fallen.
  endYongmoTalk(G, random(9));
  for (const seat of [0, 1, 2, 3, 4, 6]) yongmoVote(G, seat, -1);
  resolveYongmoVote(G, random(9));
  assert.deepEqual(yongmoNightAction(G, 4), { kind: 'divine', targets: [5] });
  assert.equal(yongmoNightAction(G, 5), null);
});

test('a room may keep the physician from tending themself, always or after a night', () => {
  const roles = ['bandit', 'bandit', 'constable', 'physician', 'shaman', 'commoner', 'commoner'];
  // Seven people who do nothing, so every day passes and nobody falls.
  const nextNight = (G, seed) => {
    if (G.phase === 'night') resolveYongmoNight(G, random(seed));
    endYongmoTalk(G, random(seed));
    for (const seat of roles.keys()) yongmoVote(G, seat, -1);
    resolveYongmoVote(G, random(seed));
    assert.equal(G.phase, 'night');
    return G;
  };
  const firstNight = (rules) => {
    const G = createYongmoGame({ seats: seats(7, 7), rng: () => 0.999999, roles, ...(rules ? { rules } : {}) });
    G.deck = [...roles];
    roles.forEach((_, seat) => pickYongmoCard(G, seat, seat));
    return finishYongmoDraw(G, random(1));
  };
  const dealt = (rules) => nextNight(firstNight(rules), 2);
  const tendsSelf = (G) => yongmoNightAction(G, 3).targets.includes(3);
  // The physician first tends on the second night, which every limit includes.
  assert.equal(yongmoNightAction(firstNight({ guardSelf: true, guardSelfUntil: 0 }), 3), null);
  for (const until of YONGMO_GUARD_SELF_UNTIL) assert.equal(tendsSelf(dealt({ guardSelf: true, guardSelfUntil: until })), true);
  assert.equal(tendsSelf(dealt({ guardSelf: false, guardSelfUntil: 0 })), false);
  // A solo game keeps the default: always.
  const solo = dealt();
  assert.equal('rules' in solo, false);
  assert.deepEqual([solo.day, tendsSelf(solo), yongmoGuardsSelf(solo)], [2, true, true]);
  assert.equal('rules' in yongmoPublicView(solo), false);
  const never = dealt({ guardSelf: false, guardSelfUntil: 0 });
  assert.deepEqual(yongmoPublicView(never).rules, { guardSelf: false, guardSelfUntil: 0 }, 'the table can read its rules');
  assert.equal(tendsSelf(never), false);
  assert.equal(code(() => yongmoAct(never, 3, 3)), 'target');
  yongmoAct(never, 3, 2);
  // Until a night: allowed through it, refused after it.
  for (const until of [2, 3, 4]) {
    const G = dealt({ guardSelf: true, guardSelfUntil: until });
    for (let night = 2; night <= 5; night += 1) {
      assert.equal(G.day, night);
      assert.equal(tendsSelf(G), night <= until, `until night ${until}, on night ${night}`);
      nextNight(G, night);
    }
  }
  const always = dealt({ guardSelf: true, guardSelfUntil: 0 });
  for (let night = 2; night <= 5; night += 1, nextNight(always, night)) assert.equal(tendsSelf(always), true);
  // Anything else stored is read as the default.
  assert.deepEqual(yongmoTableRules({ guardSelf: 'no', guardSelfUntil: 9 }), { guardSelf: true, guardSelfUntil: 0 });
  assert.deepEqual(yongmoTableRules(undefined), { guardSelf: true, guardSelfUntil: 0 });
  assert.deepEqual(createYongmoGame({ seats: seats(5), rng: random(1), rules: { guardSelf: false, guardSelfUntil: 7 } }).rules, { guardSelf: false, guardSelfUntil: 0 });
});

test('statements are checked, once a day, and may be false', () => {
  const G = fixed(['bandit', 'mole', 'constable', 'physician', 'commoner']);
  resolveYongmoNight(G, random(10));
  assert.equal(code(() => yongmoSpeak(G, 0, { kind: 'suspect', target: 0 })), 'target');
  assert.equal(code(() => yongmoSpeak(G, 0, { kind: 'claim', role: 'bandit' })), 'role');
  // No shaman was dealt at this size, so nobody may claim to be one.
  assert.equal(code(() => yongmoSpeak(G, 0, { kind: 'claim', role: 'shaman' })), 'role');
  assert.equal(code(() => yongmoSpeak(G, 0, { kind: 'claim', role: 'constable', target: 4, verdict: 'commoner' })), 'verdict');
  yongmoSpeak(G, 0, { kind: 'claim', role: 'constable', target: 4, verdict: 'bandit' });
  assert.equal(code(() => yongmoSpeak(G, 0, { kind: 'pass' })), 'spoke');
  yongmoSpeak(G, 4, { kind: 'pass' });
  assert.deepEqual(G.speeches, [{ day: 1, seat: 0, kind: 'claim', target: 4, role: 'constable', verdict: 'bandit' }]);
  assert.equal(yongmoTalkReady(G), false);
  for (const seat of [1, 2, 3]) yongmoSpeak(G, seat, { kind: 'trust', target: 4 });
  assert.equal(yongmoTalkReady(G), true);
  assert.deepEqual(yongmoPublicView(G).spoke, [0, 1, 2, 3, 4]);
});

test('the most accused pleads and is judged, a tie accuses no one, and each side can win', () => {
  let G = fixed(['bandit', 'mole', 'constable', 'physician', 'commoner']);
  resolveYongmoNight(G, random(11));
  endYongmoTalk(G, random(11));
  assert.equal(code(() => yongmoVote(G, 0, 0)), 'target');
  yongmoVote(G, 0, 2); yongmoVote(G, 1, 2); yongmoVote(G, 2, 0); yongmoVote(G, 3, 0); yongmoVote(G, 4, -1);
  assert.equal(code(() => yongmoVote(G, 4, 0)), 'voted');
  resolveYongmoVote(G, random(11));
  assert.equal(G.history[0].accused, -1);
  assert.equal(G.history[0].voted, -1);
  assert.equal(G.history[0].verdict, null);
  // Only the counts are kept: two for seat 2, two for seat 0, one abstained.
  assert.deepEqual(G.history[0].tally, { votes: { 0: 2, 2: 2 }, abstain: 1 });
  assert.equal(JSON.stringify(yongmoPublicView(G)).includes('ballots'), false);
  assert.equal(G.phase, 'night');

  G = fixed(['bandit', 'mole', 'constable', 'physician', 'commoner']);
  resolveYongmoNight(G, random(12));
  endYongmoTalk(G, random(12));
  for (const seat of [1, 2, 3, 4]) yongmoVote(G, seat, 0);
  yongmoVote(G, 0, 4);
  resolveYongmoVote(G, random(12));
  assert.equal(G.phase, 'plea');
  assert.equal(G.accused, 0);
  assert.equal(G.alive[0], true);
  assert.equal(yongmoPublicView(G).accused, 0);
  sentence(G, true, 12);
  assert.deepEqual(G.history[0].tally, { votes: { 0: 4, 4: 1 }, abstain: 0 });
  assert.deepEqual(G.history[0].verdict, { jail: 4, free: 0 });
  assert.equal(G.history[0].voted, 0);
  assert.equal(G.winner, 'village');
  assert.equal(G.phase, 'end');
  assert.deepEqual(yongmoPublicView(G).roles, G.roles);

  // The mole is counted with the villagers: one bandit against a mole and a
  // commoner is not yet a win, one bandit against a single other is.
  G = fixed(['bandit', 'mole', 'constable', 'physician', 'commoner']);
  resolveYongmoNight(G, random(13));
  endYongmoTalk(G, random(13));
  for (const seat of [0, 1, 2, 4]) yongmoVote(G, seat, 3);
  yongmoVote(G, 3, 0);
  resolveYongmoVote(G, random(13));
  sentence(G, true, 13);
  assert.equal(G.phase, 'night');
  assert.deepEqual(G.out, [{ seat: 3, day: 1, by: 'vote' }]);
  yongmoAct(G, 0, 2);
  yongmoAct(G, 1, 4);
  resolveYongmoNight(G, random(13));
  assert.equal(G.winner, '');
  assert.deepEqual(G.facts[1], [{ kind: 'spy', day: 2, target: 4, bandit: false }]);
  endYongmoTalk(G, random(13));
  for (const seat of [0, 1]) yongmoVote(G, seat, 4);
  yongmoVote(G, 4, 0);
  resolveYongmoVote(G, random(13));
  sentence(G, true, 13);
  assert.deepEqual(G.alive, [true, true, false, false, false]);
  assert.equal(G.winner, 'bandits');
});

test('only the accused pleads, once, and the others alone decide jail or release', () => {
  const start = () => {
    const G = fixed(['bandit', 'bandit', 'constable', 'physician', 'shaman', 'commoner', 'commoner']);
    resolveYongmoNight(G, random(21));
    endYongmoTalk(G, random(21));
    for (const seat of [0, 1, 2, 3, 4, 6]) yongmoVote(G, seat, 5);
    yongmoVote(G, 5, 0);
    return resolveYongmoVote(G, random(21));
  };
  let G = start();
  assert.equal(G.phase, 'plea');
  assert.equal(code(() => yongmoJudge(G, 0, true)), 'phase');
  assert.equal(code(() => yongmoPlead(G, 0, { kind: 'pass' })), 'seat');
  assert.equal(code(() => yongmoPlead(G, 5, { kind: 'claim', role: 'bandit' })), 'role');
  assert.equal(yongmoPleaReady(G), false);
  assert.equal(yongmoBotPlea(G, random(21)), -1);
  yongmoPlead(G, 5, { kind: 'claim', role: 'commoner' });
  assert.equal(code(() => yongmoPlead(G, 5, { kind: 'pass' })), 'spoke');
  assert.deepEqual(G.speeches.at(-1), { day: 1, seat: 5, kind: 'claim', target: -1, role: 'commoner', verdict: '', plea: true });
  assert.equal(yongmoPleaReady(G), true);
  assert.equal(yongmoPublicView(G).pleaded, true);
  endYongmoPlea(G, random(21));
  assert.equal(G.phase, 'judge');
  assert.equal(code(() => yongmoPlead(G, 5, { kind: 'pass' })), 'phase');
  assert.equal(code(() => yongmoJudge(G, 5, false)), 'seat');
  assert.equal(code(() => yongmoJudge(G, 0, 1)), 'verdict');
  yongmoJudge(G, 0, true);
  assert.equal(code(() => yongmoJudge(G, 0, false)), 'voted');
  assert.equal(yongmoPrivateView(G, 0).judge, 1);
  assert.equal(yongmoPrivateView(G, 1).judge, -1);
  // Nobody is shown how the others are leaning before the verdict.
  assert.equal('judges' in yongmoPublicView(G), false);
  assert.equal(yongmoJudgeReady(G), false);
  // Three for jail, three for release: an even split lets the accused go.
  yongmoJudge(G, 1, true); yongmoJudge(G, 2, true);
  yongmoJudge(G, 3, false); yongmoJudge(G, 4, false); yongmoJudge(G, 6, false);
  assert.equal(yongmoPrivateView(G, 6).judge, 0);
  assert.equal(yongmoJudgeReady(G), true);
  resolveYongmoJudge(G, random(21));
  assert.equal(G.alive[5], true);
  assert.deepEqual(G.out, []);
  assert.equal(G.history[0].accused, 5);
  assert.equal(G.history[0].voted, -1);
  assert.deepEqual(G.history[0].verdict, { jail: 3, free: 3 });
  assert.equal(JSON.stringify(G.history).includes('judges'), false);
  assert.equal(G.phase, 'night');
  assert.equal(G.accused, -1);

  // One more for jail than for release is enough.
  G = start();
  endYongmoPlea(G, random(22));
  for (const seat of [0, 1, 2, 3]) yongmoJudge(G, seat, true);
  for (const seat of [4, 6]) yongmoJudge(G, seat, false);
  resolveYongmoJudge(G, random(22));
  assert.equal(G.alive[5], false);
  assert.deepEqual(G.out, [{ seat: 5, day: 1, by: 'vote' }]);
  assert.equal(G.history[0].voted, 5);

  // Judges who never answer count for neither side.
  G = start();
  endYongmoPlea(G, random(23));
  yongmoJudge(G, 0, true);
  resolveYongmoJudge(G, random(23));
  assert.equal(G.alive[5], false);
});

test('an accused bot pleads by itself and a bot never judges itself', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const rng = random(seed * 977);
    const G = createYongmoGame({ seats: seats(9), rng });
    while (yongmoBotDraw(G, rng) !== -1);
    finishYongmoDraw(G, rng);
    for (let step = 0; step < 60 && G.phase !== 'end' && G.phase !== 'plea'; step += 1) {
      if (G.phase === 'night') resolveYongmoNight(G, rng);
      else if (G.phase === 'talk') endYongmoTalk(G, rng);
      else resolveYongmoVote(G, rng);
    }
    if (G.phase !== 'plea') continue;
    const accused = G.accused, before = G.speeches.length;
    assert.equal(yongmoPleaReady(G), false);
    assert.equal(yongmoBotPlea(G, rng), accused);
    assert.equal(yongmoBotPlea(G, rng), -1);
    assert.ok(G.speeches.length - before <= 1);
    if (G.speeches.length > before) assert.equal(G.speeches.at(-1).plea, true);
    // A bot's plea stays on show until the table moves on.
    assert.equal(yongmoPleaReady(G), false);
    endYongmoPlea(G, rng);
    assert.equal(yongmoJudgeReady(G), true);
    // Every living seat but the accused gives a verdict.
    const judges = G.alive.filter((up, seat) => up && seat !== accused).length;
    resolveYongmoJudge(G, rng);
    const { jail, free } = G.history.at(-1).verdict;
    assert.equal(jail + free, judges);
  }
});

test('a mole who finds a bandit is known to the bandits from then on', () => {
  const G = fixed(['bandit', 'mole', 'constable', 'physician', 'commoner', 'commoner']);
  resolveYongmoNight(G, random(14));
  endYongmoTalk(G, random(14));
  for (const seat of [0, 1, 2, 3, 4, 5]) yongmoVote(G, seat, -1);
  resolveYongmoVote(G, random(14));
  assert.deepEqual(yongmoPrivateView(G, 0).mates, []);
  yongmoAct(G, 1, 0);
  yongmoAct(G, 0, 5);
  yongmoAct(G, 3, 3);
  yongmoAct(G, 2, 1);
  resolveYongmoNight(G, random(14));
  assert.equal(G.contact, 2);
  assert.deepEqual(yongmoPrivateView(G, 0).mates, [{ seat: 1, role: 'mole' }]);
  assert.deepEqual(yongmoPrivateView(G, 1).mates, [{ seat: 0, role: 'bandit' }]);
  // The constable still finds the mole to be no bandit.
  assert.deepEqual(G.facts[2].at(-1), { kind: 'probe', day: 2, target: 1, bandit: false });
  assert.equal(yongmoPrivateView(G, 4).contact, 0);
});

test('at twelve the mole starts joined: it does not look, the bandit knows it and never raids it', () => {
  assert.deepEqual(YONGMO_SIZES.map((size) => yongmoMoleJoined(size)), [false, false, true]);
  // A game begun before joined it from nine.
  assert.deepEqual([yongmoMoleJoined(9, 1), yongmoMoleJoined(8, 1)], [true, false]);
  const twelve = [...NINE, 'commoner', 'commoner', 'commoner'];
  const G = fixed(twelve);
  assert.deepEqual([G.day, G.contact], [1, 1]);
  assert.equal(yongmoNightAction(G, 1), null, 'the mole has nothing to look for');
  assert.deepEqual(yongmoNightAction(G, 0).targets, Array.from({ length: 10 }, (_, index) => index + 2));
  assert.deepEqual(yongmoPrivateView(G, 0).mates, [{ seat: 1, role: 'mole' }]);
  assert.deepEqual(yongmoPrivateView(G, 1).mates, [{ seat: 0, role: 'bandit' }]);
  // The village is told nothing, the traitor neither.
  assert.deepEqual([yongmoPrivateView(G, 3).contact, yongmoPrivateView(G, 3).mates], [0, []]);
  assert.deepEqual([yongmoPrivateView(G, 2).contact, yongmoPrivateView(G, 2).mates], [0, []]);
  // The constable still finds the mole to be no bandit.
  passDay(G, 12);
  yongmoAct(G, 3, 1);
  resolveYongmoNight(G, random(12));
  assert.deepEqual(G.facts[3].at(-1), { kind: 'probe', day: 2, target: 1, bandit: false });
  // At nine the mole looks for the bandit, from the second night.
  const nine = fixed(NINE);
  assert.equal(nine.contact, 0);
  assert.equal(yongmoNightAction(nine, 1), null);
  passDay(nine, 9);
  assert.equal(yongmoNightAction(nine, 1).kind, 'spy');
  // A nine begun before had its mole joined from the start.
  assert.equal(legacy(NINE).contact, 1);
});

test('a mole that finds a bandit joins the side that very night, and is never raided by it', () => {
  // The bandit had chosen the mole before it was found (a game begun before, whose mole looked on the first night).
  const G = legacy(['bandit', 'mole', 'constable', 'physician', 'commoner', 'commoner']);
  yongmoAct(G, 0, 1);
  yongmoAct(G, 1, 0);
  assert.equal(G.contact, 1, 'the look is answered as it is made');
  assert.deepEqual(G.facts[1], [{ kind: 'spy', day: 1, target: 0, bandit: true }]);
  assert.equal(G.acts[0], undefined, 'the raid on the new partner is taken back');
  assert.deepEqual(yongmoPrivateView(G, 0).mates, [{ seat: 1, role: 'mole' }]);
  assert.deepEqual(yongmoPrivateView(G, 0).act, -1);
  assert.deepEqual(yongmoNightAction(G, 0).targets, [2, 3, 4, 5], 'the side never raids its own');
  assert.equal(code(() => yongmoAct(G, 0, 1)), 'target');
  assert.equal(yongmoNightAction(G, 1), null, 'found, the mole looks no more');
  assert.equal(yongmoNightReady(G), false, 'the bandit owes a choice again');
  yongmoAct(G, 0, 4);
  yongmoAct(G, 2, 5);
  yongmoAct(G, 3, 3);
  resolveYongmoNight(G, random(31));
  assert.equal(G.facts[1].length, 1, 'and the look is answered once');
  assert.deepEqual([G.alive[1], G.alive[4], G.history[0].victim], [true, false, 4]);
  // The constable still finds the mole to be no bandit, and others never learn of the contact.
  assert.equal(yongmoPrivateView(G, 2).contact, 0);

  // A miss is told at once too, and is the night's one look.
  const H = legacy(['bandit', 'mole', 'constable', 'physician', 'commoner', 'commoner']);
  yongmoAct(H, 1, 2);
  assert.deepEqual([H.contact, H.facts[1]], [0, [{ kind: 'spy', day: 1, target: 2, bandit: false }]]);
  assert.equal(yongmoNightAction(H, 1), null);
  assert.equal(code(() => yongmoAct(H, 1, 0)), 'no-action');
  assert.equal(yongmoNightReady(H), false);
  resolveYongmoNight(H, random(32));
  assert.equal(H.facts[1].length, 1);
  endYongmoTalk(H, random(32));
  for (const seat of [0, 1, 2, 3, 4, 5]) yongmoVote(H, seat, -1);
  resolveYongmoVote(H, random(32));
  assert.deepEqual(yongmoNightAction(H, 1), { kind: 'spy', targets: [0, 3, 4, 5] }, 'the next night brings a new look');

  // A look chosen before looks were answered at once is answered first at dawn,
  // and the bandit whose raid it took back still strikes someone else.
  const older = legacy(['bandit', 'mole', 'constable', 'physician', 'commoner', 'commoner']);
  older.acts = { 0: 1, 1: 0 };
  resolveYongmoNight(older, random(33));
  assert.deepEqual([older.contact, older.alive[1]], [1, true]);
  assert.ok([2, 3, 4, 5].includes(older.history[0].victim), 'the night is not lost');
  assert.deepEqual(older.facts[1], [{ kind: 'spy', day: 1, target: 0, bandit: true }]);

  // A bandit who chose again after the mole joined keeps that choice at dawn.
  const again = legacy(['bandit', 'mole', 'constable', 'physician', 'commoner', 'commoner']);
  yongmoAct(again, 0, 1);
  yongmoAct(again, 1, 0);
  yongmoAct(again, 0, 5);
  resolveYongmoNight(again, random(34));
  assert.equal(again.history[0].victim, 5);

  // A bot mole looks as the night falls, so a human bandit knows it before choosing.
  let found = 0;
  for (let seed = 40; seed < 80; seed += 1) {
    const B = createYongmoGame({ seats: seats(6, 5), rng: () => 0.999999, roles: ['bandit', 'constable', 'physician', 'commoner', 'commoner', 'mole'] });
    B.deck = ['bandit', 'constable', 'physician', 'commoner', 'commoner', 'mole'];
    B.v = 1;
    B.deck.forEach((_, seat) => pickYongmoCard(B, seat, seat));
    finishYongmoDraw(B, random(seed));
    assert.equal(B.facts[5].length, 1, 'the bot mole has looked at nightfall');
    if (!B.facts[5][0].bandit) continue;
    found += 1;
    assert.equal(B.contact, 1);
    assert.deepEqual(yongmoPrivateView(B, 0).mates, [{ seat: 5, role: 'mole' }]);
    assert.equal(yongmoNightAction(B, 0).targets.includes(5), false);
  }
  assert.ok(found > 0, 'some bot mole finds the bandit');
  // In a game begun now the bot mole first looks as the second night falls.
  const C = createYongmoGame({ seats: seats(6, 5), rng: () => 0.999999, roles: ['bandit', 'constable', 'physician', 'commoner', 'commoner', 'mole'] });
  C.deck = ['bandit', 'constable', 'physician', 'commoner', 'commoner', 'mole'];
  C.deck.forEach((_, seat) => pickYongmoCard(C, seat, seat));
  finishYongmoDraw(C, random(40));
  assert.equal(C.facts[5].length, 0);
  passDay(C, 40);
  assert.equal(C.facts[5].length, 1, 'the bot mole has looked at the second nightfall');
});

test('a bandit may change the night choice three times; others keep theirs', () => {
  const G = fixed(['bandit', 'bandit', 'mole', 'constable', 'physician', 'commoner', 'commoner', 'commoner', 'commoner']);
  yongmoAct(G, 0, 5);
  yongmoAct(G, 1, 6);
  assert.equal(yongmoPrivateView(G, 0).changes, 3);
  assert.deepEqual(yongmoPrivateView(G, 0).mateActs, { 1: 6 });
  yongmoAct(G, 0, 6);
  assert.deepEqual([G.acts[0], yongmoPrivateView(G, 0).changes], [6, 2]);
  assert.deepEqual(yongmoPrivateView(G, 1).mateActs, { 0: 6 }, 'the partner sees the change');
  yongmoAct(G, 0, 6);
  assert.equal(yongmoPrivateView(G, 0).changes, 2, 'the same choice again is no change');
  yongmoAct(G, 0, 7);
  yongmoAct(G, 0, 8);
  assert.equal(yongmoPrivateView(G, 0).changes, 0);
  assert.equal(code(() => yongmoAct(G, 0, 5)), 'changes');
  assert.equal(G.acts[0], 8);
  assert.equal(yongmoPrivateView(G, 3).changes, 0, 'nobody else counts changes');
  resolveYongmoNight(G, random(35));
  assert.equal(G.history[0].victim, 8, 'a split goes to the senior bandit, as changed');
  endYongmoTalk(G, random(35));
  for (let seat = 0; seat < G.size; seat += 1) if (G.alive[seat]) yongmoVote(G, seat, -1);
  resolveYongmoVote(G, random(35));
  assert.equal(yongmoPrivateView(G, 0).changes, 3, 'each night starts afresh');
});

test('the side wins once a mole that has found it makes it no fewer than the rest', () => {
  // Three left: the bandit, the mole and a commoner. The bandit lets the night pass.
  const left = (contact) => {
    const G = fixed(['bandit', 'mole', 'constable', 'physician', 'commoner', 'commoner']);
    for (const seat of [2, 3, 5]) G.alive[seat] = false;
    G.contact = contact;
    return resolveYongmoNight(G, random(36));
  };
  const joined = left(1);
  assert.deepEqual([joined.phase, joined.winner], ['end', 'bandits']);
  const looking = left(0);
  assert.deepEqual([looking.phase, looking.winner], ['talk', ''], 'a mole still looking does not count');
});

test('a bot bandit follows a human partner instead of outvoting them', () => {
  for (let seed = 15; seed < 25; seed += 1) {
    const G = fixed(['bandit', 'bandit', 'constable', 'physician', 'shaman', 'commoner', 'commoner'], 1);
    yongmoAct(G, 0, 6);
    resolveYongmoNight(G, random(seed));
    const day = G.history[0];
    assert.ok(day.victim === 6 || day.saved);
  }
});

test('votes and verdicts are shown as counts, and older records lose their names', () => {
  const G = fixed(['bandit', 'mole', 'constable', 'physician', 'commoner']);
  resolveYongmoNight(G, random(31));
  endYongmoTalk(G, random(31));
  // Seat 4 lets the time run out: counted with those who abstained.
  yongmoVote(G, 0, 2); yongmoVote(G, 1, 2); yongmoVote(G, 2, 0); yongmoVote(G, 3, 2);
  resolveYongmoVote(G, random(31));
  assert.deepEqual(yongmoPublicView(G).history[0].tally, { votes: { 2: 3, 0: 1 }, abstain: 1 });
  sentence(G, false, 31);
  assert.deepEqual(yongmoPublicView(G).history[0].verdict, { jail: 0, free: 4 });
  // A game begun before kept each choice: the table is shown only the counts.
  G.history.push({ day: 2, victim: -1, saved: false, ballots: { 0: 3, 1: 3, 2: -1, 3: 0 }, accused: 3,
    judges: { 0: true, 1: false, 2: true }, voted: 3 });
  const old = yongmoPublicView(G).history[1];
  assert.deepEqual(old, { day: 2, victim: -1, victims: [], saved: false, tally: { votes: { 0: 1, 3: 2 }, abstain: 1 }, accused: 3,
    verdict: { jail: 2, free: 1 }, voted: 3 });
  assert.equal(/ballots|judges/.test(JSON.stringify(yongmoPublicView(G))), false);
});

test('only the accused writes in their own words, a few short lines, before the plea is made', () => {
  const G = fixed(['bandit', 'bandit', 'constable', 'physician', 'shaman', 'commoner', 'commoner']);
  assert.equal(code(() => yongmoPleaLine(G, 5, '나는 아니오')), 'phase');
  resolveYongmoNight(G, random(41));
  endYongmoTalk(G, random(41));
  for (const seat of [0, 1, 2, 3, 4, 6]) yongmoVote(G, seat, 5);
  yongmoVote(G, 5, 0);
  resolveYongmoVote(G, random(41));
  assert.equal(code(() => yongmoPleaLine(G, 0, '나도 한마디')), 'seat');
  assert.equal(code(() => yongmoPleaLine(G, 5, '')), 'text');
  assert.equal(code(() => yongmoPleaLine(G, 5, '가'.repeat(YONGMO_PLEA_TEXT + 1))), 'text');
  for (let line = 0; line < YONGMO_PLEA_LINES; line += 1) yongmoPleaLine(G, 5, `${line}번째 말이오`);
  assert.equal(code(() => yongmoPleaLine(G, 5, '하나 더')), 'lines');
  assert.deepEqual(yongmoPublicView(G).lines[0], { day: 1, seat: 5, text: '0번째 말이오' });
  // Writing is not pleading: the plea stays open until made or timed out.
  assert.equal(yongmoPleaReady(G), false);
  yongmoPlead(G, 5, { kind: 'claim', role: 'commoner' });
  assert.equal(code(() => yongmoPleaLine(G, 5, '늦은 말')), 'spoke');
  // A game begun before the lines existed shows none and still takes them.
  const old = fixed(['bandit', 'bandit', 'constable', 'physician', 'shaman', 'commoner', 'commoner']);
  delete old.lines;
  assert.deepEqual(yongmoPublicView(old).lines, []);
});

test('bot statements are always valid and whole games finish', () => {
  for (const size of YONGMO_SIZES) {
    const rng = random(size * 31);
    for (let game = 0; game < 150; game += 1) {
      const G = createYongmoGame({ seats: seats(size), rng });
      while (yongmoBotDraw(G, rng) !== -1);
      finishYongmoDraw(G, rng);
      for (let step = 0; step < 100 && G.phase !== 'end'; step += 1) {
        if (G.phase === 'night') resolveYongmoNight(G, rng);
        else if (G.phase === 'talk') {
          // One at a time, as the solo screen plays them.
          while (yongmoBotSpeak(G, rng) !== -1);
          endYongmoTalk(G, rng);
        } else if (G.phase === 'vote') resolveYongmoVote(G, rng);
        else if (G.phase === 'plea') {
          yongmoBotPlea(G, rng);
          endYongmoPlea(G, rng);
        } else resolveYongmoJudge(G, rng);
      }
      assert.equal(G.phase, 'end');
      assert.ok(['village', 'bandits', 'traitor'].includes(G.winner));
      const alive = G.alive.map((value, seat) => (value ? G.roles[seat] : '')).filter(Boolean);
      const bandits = alive.filter((role) => role === 'bandit').length;
      const traitor = alive.includes('traitor');
      // A mole that has found the bandits stands with their side.
      const side = bandits + (G.contact ? alive.filter((role) => role === 'mole').length : 0);
      if (G.winner === 'traitor') assert.ok(traitor && alive.length <= 2);
      else assert.ok(!traitor && (G.winner === 'village' ? bandits === 0 : side >= alive.length - side));
      // The stored game stays a Firestore document: no nested arrays, no undefined.
      assert.deepEqual(JSON.parse(JSON.stringify(G)), G);
      for (const speech of G.speeches) {
        assert.ok(['suspect', 'trust', 'claim'].includes(speech.kind));
        if (speech.kind === 'claim') assert.ok(!['bandit', 'mole', 'traitor'].includes(speech.role));
      }
    }
  }
});

test('a human who never answers does not stall a game', () => {
  const rng = random(77);
  const G = createYongmoGame({ seats: seats(9, 3), rng });
  playYongmoToEnd(G, rng);
  assert.equal(G.phase, 'end');
});

test('on the first night only the bandit acts; from the second every role does', () => {
  const G = fixed(NINE);
  assert.deepEqual([G.v, G.day, G.phase], [YONGMO_VERSION, 1, 'night']);
  assert.equal(yongmoNightAction(G, 0).kind, 'raid');
  for (const seat of [1, 2, 3, 4, 5, 6]) assert.equal(yongmoNightAction(G, seat), null, `${NINE[seat]} rests on the first night`);
  assert.equal(code(() => yongmoAct(G, 3, 0)), 'no-action');
  assert.equal(code(() => yongmoAct(G, 4, 4)), 'no-action');
  // The night waits for the bandit alone.
  assert.equal(yongmoNightReady(G), false);
  yongmoAct(G, 0, 6);
  assert.equal(yongmoNightReady(G), true);
  resolveYongmoNight(G, random(2));
  assert.deepEqual([G.history[0].victims, G.facts[3], G.facts[4]], [[6], [], []]);
  passDay(G, 2);
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((seat) => yongmoNightAction(G, seat)?.kind),
    ['spy', 'ambush', 'probe', 'guard', 'divine'],
  );
  // Bots keep the rule too: a whole table of bots has only the bandit's raid on the first night.
  const bots = createYongmoGame({ seats: seats(9), rng: random(5) });
  while (yongmoBotDraw(bots, random(5)) !== -1);
  finishYongmoDraw(bots, random(5));
  resolveYongmoNight(bots, random(5));
  assert.ok(Object.values(bots.facts).every((facts) => facts.length === 0));
  assert.equal(bots.history[0].victims.length, 1);
});

test('when as many or more abstain than name the leader, nobody is accused', () => {
  const vote = (G, votes, seed) => {
    resolveYongmoNight(G, random(seed));
    endYongmoTalk(G, random(seed));
    votes.forEach((target, seat) => yongmoVote(G, seat, target));
    resolveYongmoVote(G, random(seed));
    return G;
  };
  const five = ['bandit', 'constable', 'physician', 'shaman', 'commoner'];
  // Two name seat 0, three abstain: the day ends without a judgment.
  const quiet = vote(fixed(five), [-1, 0, 0, -1, -1], 1);
  assert.deepEqual([quiet.phase, quiet.history[0].accused, quiet.history[0].tally], ['night', -1, { votes: { 0: 2 }, abstain: 3 }]);
  // As many abstain as name the leader: still nobody.
  const even = vote(fixed(five), [-1, 0, 0, 1, -1], 2);
  assert.deepEqual([even.phase, even.history[0].tally], ['night', { votes: { 0: 2, 1: 1 }, abstain: 2 }]);
  // Three name seat 0, two abstain: seat 0 is accused.
  const heard = vote(fixed(five), [-1, 0, 0, 0, -1], 3);
  assert.deepEqual([heard.phase, heard.accused], ['plea', 0]);
  // A game begun before accused any single leader.
  const old = vote(legacy(five), [-1, 0, 0, -1, -1], 4);
  assert.deepEqual([old.phase, old.accused], ['plea', 0]);
});

test('the traitor strikes on even nights, at anyone, and the physician turns either blow away', () => {
  const G = fixed(NINE);
  assert.equal(yongmoTeam('traitor'), 'traitor');
  assert.deepEqual(yongmoPrivateView(G, 2).mates, [], 'the traitor knows nobody');
  yongmoAct(G, 0, 8);
  resolveYongmoNight(G, random(7));
  passDay(G, 7);
  // The second night: the traitor may strike anyone but itself, the bandit too.
  assert.deepEqual(yongmoNightAction(G, 2), { kind: 'ambush', targets: [0, 1, 3, 4, 5, 6, 7] });
  yongmoAct(G, 0, 6);
  yongmoAct(G, 2, 7);
  yongmoAct(G, 3, 2);
  yongmoAct(G, 4, 3);
  yongmoAct(G, 1, 3);
  yongmoAct(G, 5, 8);
  resolveYongmoNight(G, random(7));
  // Two fall in one night, told in seat order.
  const night = G.history.at(-1);
  assert.deepEqual([night.victim, night.victims, night.saved], [6, [6, 7], false]);
  assert.deepEqual(G.out.slice(-2), [{ seat: 6, day: 2, by: 'night' }, { seat: 7, day: 2, by: 'night' }]);
  assert.deepEqual(yongmoPublicView(G).history.at(-1).victims, [6, 7]);
  // The constable takes the traitor for a bandit.
  assert.deepEqual(G.facts[3].at(-1), { kind: 'probe', day: 2, target: 2, bandit: true });
  passDay(G, 8);
  // The third night it rests.
  assert.equal(yongmoNightAction(G, 2), null);
  passDay(G, 9);
  // The fourth: the physician watches the one it strikes.
  yongmoAct(G, 0, 5);
  yongmoAct(G, 2, 3);
  yongmoAct(G, 4, 3);
  resolveYongmoNight(G, random(9));
  assert.deepEqual([G.history.at(-1).victims, G.history.at(-1).saved, G.alive[3]], [[5], true, true]);
  // A view of an old record names its one victim as a list too.
  const old = legacy(['bandit', 'constable', 'physician', 'commoner', 'commoner']);
  old.history.push({ day: 1, victim: 3, saved: false, tally: null, accused: -1, verdict: null, voted: -1 });
  assert.deepEqual(yongmoPublicView(old).history[0].victims, [3]);
});

test('the traitor wins when it is left alone or with one other; while it lives nobody else has won', () => {
  const run = (roles, nights) => {
    const G = fixed(roles);
    nights.forEach((acts, index) => {
      if (index) passDay(G, index);
      Object.entries(acts).forEach(([seat, target]) => yongmoAct(G, Number(seat), target));
      resolveYongmoNight(G, random(index));
    });
    return G;
  };
  const five = ['bandit', 'traitor', 'commoner', 'commoner', 'commoner'];
  // Three are left after the second night: the game goes on.
  const on = run(five, [{ 0: 2 }, { 0: 3 }]);
  assert.deepEqual([on.phase, on.winner], ['talk', '']);
  // The traitor takes the bandit while the bandit takes a commoner: it is left with one other, and has won.
  const two = run(five, [{ 0: 2 }, { 0: 4, 1: 0 }]);
  assert.deepEqual([two.phase, two.winner, two.alive.filter(Boolean).length], ['end', 'traitor', 2]);
  // Everyone else gone: the traitor stands alone.
  const alone = run(five, [{ 0: 2 }, { 0: 3, 1: 0 }]);
  alone.alive[4] = false;
  assert.equal(alone.winner, 'traitor');
  // The bandit takes the traitor: the bandit side wins as before.
  const caught = run(five, [{ 0: 2 }, { 0: 1, 1: 3 }]);
  assert.deepEqual([caught.phase, caught.winner], ['end', 'bandits']);
  // The bandit is executed by day: while the traitor lives the village has not won.
  const G = fixed(five);
  resolveYongmoNight(G, random(1));
  endYongmoTalk(G, random(1));
  [-1, 0, 0, 0, 0].forEach((target, seat) => yongmoVote(G, seat, target));
  resolveYongmoVote(G, random(1));
  yongmoPlead(G, 0, { kind: 'pass' });
  endYongmoPlea(G, random(1));
  [1, 2, 3, 4].forEach((seat) => yongmoJudge(G, seat, true));
  resolveYongmoJudge(G, random(1));
  assert.deepEqual([G.alive[0], G.phase, G.winner], [false, 'night', '']);
  // The traitor strikes on the second night; the next day a commoner is executed, and two are left.
  yongmoAct(G, 1, 2);
  resolveYongmoNight(G, random(2));
  endYongmoTalk(G, random(2));
  [-1, 3, -1, -1, 3].forEach((target, seat) => { if (G.alive[seat]) yongmoVote(G, seat, target); });
  resolveYongmoVote(G, random(2));
  assert.deepEqual([G.phase, G.accused], ['plea', 3]);
  yongmoPlead(G, 3, { kind: 'pass' });
  endYongmoPlea(G, random(2));
  [1, 4].forEach((seat) => yongmoJudge(G, seat, true));
  resolveYongmoJudge(G, random(2));
  assert.deepEqual([G.phase, G.winner], ['end', 'traitor']);
  // Had the village executed the traitor instead, it would have won.
  const H = fixed(five);
  resolveYongmoNight(H, random(1));
  endYongmoTalk(H, random(1));
  [1, 0, 1, 1, 1].forEach((target, seat) => yongmoVote(H, seat, target));
  resolveYongmoVote(H, random(1));
  yongmoPlead(H, 1, { kind: 'pass' });
  endYongmoPlea(H, random(1));
  [0, 2, 3, 4].forEach((seat) => yongmoJudge(H, seat, true));
  resolveYongmoJudge(H, random(1));
  assert.deepEqual([H.phase, H.winner], ['night', '']);
});

test('from nine players the living talk freely by day, a few short lines each, and the record keeps them in place', () => {
  const G = fixed(NINE);
  assert.equal(yongmoChats(G), true);
  // Not at night.
  assert.equal(yongmoChatOpen(G), false);
  assert.equal(code(() => yongmoChatLine(G, 3, '안녕')), 'phase');
  yongmoAct(G, 0, 8);
  resolveYongmoNight(G, random(1));
  assert.equal(yongmoChatOpen(G), true);
  yongmoChatLine(G, 3, '어젯밤 누가 수상했소?');
  yongmoSpeak(G, 4, { kind: 'suspect', target: 0 });
  yongmoChatLine(G, 5, '나도 그리 보오');
  assert.deepEqual(G.chat, [
    { day: 1, seat: 3, phase: 'talk', at: 0, text: '어젯밤 누가 수상했소?' },
    { day: 1, seat: 5, phase: 'talk', at: 1, text: '나도 그리 보오' },
  ]);
  assert.deepEqual(yongmoPublicView(G).chat, G.chat, 'everyone reads the table talk');
  // The fallen do not write; neither too long a line nor an empty one is taken.
  assert.equal(code(() => yongmoChatLine(G, 8, '억울하오')), 'seat');
  assert.equal(code(() => yongmoChatLine(G, 3, '가'.repeat(YONGMO_CHAT_TEXT + 1))), 'text');
  assert.equal(code(() => yongmoChatLine(G, 3, '')), 'text');
  yongmoChatLine(G, 6, '가'.repeat(YONGMO_CHAT_TEXT));
  // A day's lines run out, and come back the next day.
  for (let line = 1; line < YONGMO_CHAT_DAY; line += 1) yongmoChatLine(G, 3, `${line}`);
  assert.equal(yongmoChatLeft(G, 3), 0);
  assert.equal(code(() => yongmoChatLine(G, 3, '한 마디만')), 'lines');
  endYongmoTalk(G, random(1));
  assert.equal(yongmoChatOpen(G), true, 'talk goes on through the vote');
  G.alive.forEach((alive, seat) => { if (alive) yongmoVote(G, seat, -1); });
  resolveYongmoVote(G, random(1));
  assert.equal(code(() => yongmoChatLine(G, 4, '밤이오')), 'phase');
  resolveYongmoNight(G, random(2));
  assert.deepEqual([G.day, yongmoChatLeft(G, 3)], [2, YONGMO_CHAT_DAY]);
  // The kept record has a cap.
  for (let line = 0; line < YONGMO_CHAT_KEEP; line += 1) {
    G.chatSaid = {};
    yongmoChatLine(G, 4, `${line}`);
  }
  assert.equal(G.chat.length, YONGMO_CHAT_KEEP);
  assert.equal(G.chat.at(-1).text, `${YONGMO_CHAT_KEEP - 1}`);
  // Five players, and games begun before, keep to statements.
  const five = fixed(['bandit', 'constable', 'physician', 'shaman', 'commoner']);
  resolveYongmoNight(five, random(1));
  assert.deepEqual([yongmoChats(five), code(() => yongmoChatLine(five, 1, '안녕'))], [false, 'phase']);
  const old = legacy(NINE);
  resolveYongmoNight(old, random(1));
  assert.equal(yongmoChats(old), false);
  assert.equal('chat' in yongmoPublicView(old) ? yongmoPublicView(old).chat.length : 0, 0);
});

// The role sets are a balance decision. Bots of equal skill on every side must
// keep each size inside the fair band, so a later rule or bot change that tilts
// a size is caught here rather than in a classroom. 3,000 games a size, as the
// figures in docs/reviews/yongmo-pagi-20261206.md are measured: with 700 the
// noise (about ±1.8 points) alone could cross the band. Where a traitor is
// dealt, it alone should win a fair share, never the most.
test('with equal bots the village wins 40-60%, the bandits at most 60% and the traitor 10-25% at every size', () => {
  for (const size of YONGMO_SIZES) {
    const rng = random(size * 104729 + 7), games = 3000;
    const wins = { village: 0, bandits: 0, traitor: 0 };
    for (let game = 0; game < games; game += 1) {
      const G = playYongmoToEnd(createYongmoGame({ seats: seats(size), rng }), rng, 400);
      wins[G.winner] += 1;
    }
    const [village, bandits, traitor] = ['village', 'bandits', 'traitor'].map((side) => wins[side] / games);
    const shown = `${size} players: village ${(village * 100).toFixed(1)}%, bandits ${(bandits * 100).toFixed(1)}%, traitor ${(traitor * 100).toFixed(1)}%`;
    assert.equal(wins.village + wins.bandits + wins.traitor, games, shown);
    assert.ok(village >= 0.4 && village <= 0.6 && bandits <= 0.6, shown);
    if (YONGMO_ROLE_SETS[size].traitor) assert.ok(traitor >= 0.1 && traitor <= 0.25, shown);
    else assert.equal(traitor, 0, shown);
  }
});

test('roles map to three sides, and the constable takes the traitor for a bandit', () => {
  assert.deepEqual(YONGMO_ROLES.map(yongmoTeam), ['bandits', 'bandits', 'traitor', 'village', 'village', 'village', 'village']);
  assert.deepEqual(YONGMO_ROLES.map(yongmoLooksBandit), [true, false, true, false, false, false, false]);
  assert.deepEqual(YONGMO_UNIQUE_ROLES, ['constable', 'physician', 'shaman']);
});
