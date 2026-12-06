import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Verifies the server copy (functions/jumakCore), which generate-jumak-core.mjs
// keeps identical to the browser rules.
const require = createRequire(import.meta.url);
const core = require('../functions/jumakCore/jumakCore.js');
const { JUMAK_DISHES, JUMAK_INGREDIENTS } = require('../functions/jumakCore/jumakRecipes.js');
const { JUMAK_ROUND_MS, createJumakState, applyJumakEvent, finishJumak, replayJumakRound, jumakOrders,
  jumakCurrentStep, jumakCurrentDish, jumakBurnAt, validJumakRound, jumakCategory, validJumakCategory } = core;

// A player who taps every `tap` ms, stops the fire at `cookAt` of the cooking time.
function play(round, { tap = 600, cookAt = 1, reaction = 400, mixTap = 160, wrongEvery = 0 } = {}) {
  const state = createJumakState(round), events = [];
  let t = 0, taps = 0;
  const push = event => { events.push(event); applyJumakEvent(state, event); };
  while (true) {
    if (t < state.orderStartMs) t = state.orderStartMs;
    const step = jumakCurrentStep(state);
    if (wrongEvery && step?.kind === 'add' && ++taps % wrongEvery === 0) {
      t += tap; if (t >= JUMAK_ROUND_MS) break;
      push({ t, k: 'add', id: JUMAK_INGREDIENTS.find(item => item.id !== step.ingredient).id });
      t = Math.max(t, state.lockUntilMs);
    }
    if (!step) { t += tap; if (t >= JUMAK_ROUND_MS) break; push({ t, k: 'serve' }); continue; }
    if (step.kind === 'vessel') { t += tap; if (t >= JUMAK_ROUND_MS) break; push({ t, k: 'vessel', id: step.vessel }); continue; }
    if (step.kind === 'add') { t += tap; if (t >= JUMAK_ROUND_MS) break; push({ t, k: 'add', id: step.ingredient }); continue; }
    if (step.kind === 'mix') {
      for (let i = 0; i < step.taps; i++) { t += mixTap; if (t >= JUMAK_ROUND_MS) break; push({ t, k: 'mix' }); }
      if (t >= JUMAK_ROUND_MS) break; continue;
    }
    t += reaction; if (t >= JUMAK_ROUND_MS) break;
    push({ t, k: 'fire' });
    t += Math.round(step.durationMs * cookAt); if (t >= JUMAK_ROUND_MS) break;
    push({ t, k: 'fire' });
  }
  return { summary: finishJumak(state), events };
}

// Rounds and categories.
assert.equal(validJumakRound({ mode: 'mixed', seed: 1 }), true);
assert.equal(validJumakRound({ mode: 'mixed', seed: 1, dishId: 'bibimbap' }), false);
assert.equal(validJumakRound({ mode: 'single', seed: 1, dishId: 'bibimbap' }), true);
assert.equal(validJumakRound({ mode: 'single', seed: 1, dishId: 'pizza' }), false);
assert.equal(validJumakRound({ mode: 'single', seed: -1, dishId: 'bibimbap' }), false);
assert.equal(validJumakRound({ mode: 'single', seed: 2 ** 32, dishId: 'bibimbap' }), false);
assert.equal(jumakCategory({ mode: 'mixed' }), 'mixed');
assert.equal(jumakCategory({ mode: 'single', dishId: 'samgyetang' }), 'samgyetang');
assert.equal(validJumakCategory('mixed') && validJumakCategory('samgyetang') && !validJumakCategory('x'), true);

// Mixed orders deal every dish once per bag; the seed fixes the sequence.
const orders = jumakOrders({ mode: 'mixed', seed: 12345 });
for (let bag = 0; bag < 5; bag++) {
  const ids = orders.slice(bag * JUMAK_DISHES.length, (bag + 1) * JUMAK_DISHES.length).map(order => order.dishId).sort();
  assert.deepEqual(ids, JUMAK_DISHES.map(dish => dish.id).sort());
}
for (let i = 1; i < orders.length; i++) {
  assert.notEqual(orders[i].dishId, orders[i - 1].dishId, 'no dish twice in a row across bags');
  assert.notEqual(orders[i].guest, orders[i - 1].guest, 'a new guest each time');
}
assert.deepEqual(jumakOrders({ mode: 'mixed', seed: 12345 }), orders);
assert.notDeepEqual(jumakOrders({ mode: 'mixed', seed: 12346 }).map(o => o.dishId), orders.map(o => o.dishId));
assert.ok(jumakOrders({ mode: 'single', dishId: 'tteokguk', seed: 9 }).every(order => order.dishId === 'tteokguk'));

// Balance: a skilled player (0.6s per tap) serves an easy dish in about 5 seconds and a
// hard one in about 8; a careful player (1.1s per tap) in about 10 seconds.
const table = [];
for (const dish of JUMAK_DISHES) {
  const round = { mode: 'single', dishId: dish.id, seed: 7 };
  const fast = play(round), careful = play(round, { tap: 1100, reaction: 700, mixTap: 260 });
  const firstFast = fast.summary.served[0].ms, firstCareful = careful.summary.served[0].ms;
  assert.ok(firstFast >= 4000 && firstFast <= 9500, `${dish.id} skilled time ${firstFast}`);
  assert.ok(firstCareful >= 7500 && firstCareful <= 16000, `${dish.id} careful time ${firstCareful}`);
  assert.equal(fast.summary.accuracy, 1000);
  assert.equal(fast.summary.served.every(item => item.perfect), true);
  assert.ok(fast.summary.score > careful.summary.score, `${dish.id}: faster earns more`);
  table.push({ dish: dish.name, stars: dish.stars, fastMs: firstFast, carefulMs: firstCareful,
    fastDishes: fast.summary.dishes, fastScore: fast.summary.score, carefulDishes: careful.summary.dishes, carefulScore: careful.summary.score });
  // The trusted replay reproduces the browser result exactly.
  assert.deepEqual(replayJumakRound(round, fast.events), fast.summary);
  // Mistakes lower accuracy and the score.
  const sloppy = play(round, { wrongEvery: 3 });
  assert.ok(sloppy.summary.accuracy < 1000 && sloppy.summary.wrong > 0);
  assert.ok(sloppy.summary.score < fast.summary.score, `${dish.id}: mistakes cost points`);
}
console.table(table);
const mixed = play({ mode: 'mixed', seed: 99 });
assert.ok(mixed.summary.dishes >= 7, `mixed skilled dishes ${mixed.summary.dishes}`);
assert.deepEqual(replayJumakRound({ mode: 'mixed', seed: 99 }, mixed.events), mixed.summary);
console.log('mixed skilled:', mixed.summary.dishes, 'dishes', mixed.summary.score, 'points');

// Cooking grades: early, late and forgotten fires lower the dish's points.
const cookRound = { mode: 'single', dishId: 'tteokguk', seed: 3 };
const early = play(cookRound, { cookAt: 0.5 }).summary, late = play(cookRound, { cookAt: 1.4 }).summary;
const perfect = play(cookRound).summary;
assert.ok(early.accuracy < 1000 && late.accuracy < 1000 && perfect.accuracy === 1000);
assert.ok(early.served[0].points < perfect.served[0].points && !early.served[0].perfect);
{
  const state = createJumakState(cookRound);
  for (const event of [{ t: 500, k: 'vessel', id: 'porcelain-bowl' }, { t: 1000, k: 'add', id: 'broth' },
    { t: 1500, k: 'add', id: 'garaetteok' }, { t: 2000, k: 'fire' }]) applyJumakEvent(state, event);
  assert.equal(jumakBurnAt(state), 2000 + 3520);
  // A double tap right after lighting the fire is ignored.
  assert.deepEqual(applyJumakEvent(state, { t: 2100, k: 'fire' }).map(item => item.type), ['ignored']);
  // Food left on the fire burns at 160%, whenever the next tap arrives.
  const feedback = applyJumakEvent(state, { t: 9000, k: 'add', id: 'egg' });
  assert.deepEqual(feedback.map(item => item.type), ['cook-done', 'step']);
  assert.equal(feedback[0].grade, 'burnt');
  assert.equal(feedback[0].t, 5520);
  assert.equal(state.cookGrades[0], 'burnt');
}
// Wrong taps lock input briefly; taps during the lock are ignored, not counted.
{
  const state = createJumakState({ mode: 'single', dishId: 'bibimbap', seed: 1 });
  assert.equal(applyJumakEvent(state, { t: 100, k: 'add', id: 'rice' })[0].type, 'wrong');
  assert.equal(applyJumakEvent(state, { t: 200, k: 'vessel', id: 'brass-bowl' })[0].type, 'ignored');
  assert.equal(applyJumakEvent(state, { t: 400, k: 'vessel', id: 'brass-bowl' })[0].type, 'step');
  assert.equal(applyJumakEvent(state, { t: 500, k: 'serve' })[0].type, 'wrong');
  assert.equal(applyJumakEvent(state, { t: 900, k: 'mix' })[0].type, 'ignored', 'stirring early is harmless');
  assert.equal(applyJumakEvent(state, { t: 1000, k: 'fire' })[0].type, 'wrong');
  assert.equal(state.wrong, 3);
  assert.equal(jumakCurrentDish(state).id, 'bibimbap');
}
// Tapping every ingredient as fast as possible is never better than cooking properly.
{
  const round = { mode: 'single', dishId: 'samgyetang', seed: 5 };
  const state = createJumakState(round), events = [];
  let t = 0;
  while (t < JUMAK_ROUND_MS - 400) {
    const step = jumakCurrentStep(state);
    const event = !step ? { t, k: 'serve' } : step.kind === 'vessel' ? { t, k: 'vessel', id: step.vessel }
      : step.kind === 'cook' ? { t, k: 'fire' } : { t, k: 'add', id: JUMAK_INGREDIENTS[(t / 50) % JUMAK_INGREDIENTS.length].id };
    events.push(event); applyJumakEvent(state, event); t += 50;
  }
  const spam = finishJumak(state);
  assert.ok(spam.score < play(round).summary.score, `spam ${spam.score}`);
}
// Malformed or impossible records are refused.
const valid = { mode: 'single', dishId: 'bibimbap', seed: 1 };
assert.equal(replayJumakRound(valid, [{ t: 60000, k: 'serve' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'mix' }, { t: 5, k: 'mix' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'add', id: 'pizza' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'mix', id: 'rice' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10.5, k: 'mix' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'mix', score: 999 }]), null);
assert.equal(replayJumakRound(valid, Array.from({ length: 1501 }, () => ({ t: 1, k: 'mix' }))), null);
assert.equal(replayJumakRound({ ...valid, dishId: 'x' }, []), null);
assert.deepEqual(replayJumakRound(valid, []), { score: 0, dishes: 0, accuracy: 0, wrong: 0, perfectDishes: 0, maxCombo: 0, averageMs: 0, served: [] });
console.log('PASS: 빵주모의 주막 rules, balance, replay and record validation.');
