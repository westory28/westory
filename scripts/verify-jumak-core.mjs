import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Verifies the server copy (functions/jumakCore), which generate-jumak-core.mjs
// keeps identical to the browser rules.
const require = createRequire(import.meta.url);
const core = require('../functions/jumakCore/jumakCore.js');
const { JUMAK_DISHES, JUMAK_INGREDIENTS } = require('../functions/jumakCore/jumakRecipes.js');
const { JUMAK_ROUND_MS, JUMAK_MAX_EVENTS, JUMAK_SERVE_GAP_MS, JUMAK_REJECT_GAP_MS, createJumakState, applyJumakEvent, finishJumak, replayJumakRound, jumakOrders,
  jumakCurrentStep, jumakCurrentDish, validJumakRound, jumakCategory, validJumakCategory } = core;

// The move that completes a step (everything but cooking, which needs the fire).
function moveFor(step, t) {
  if (step.kind === 'vessel') return { t, k: 'vessel', id: step.vessel };
  if (step.kind === 'pot') return { t, k: 'pot', id: step.cookware };
  return { t, k: step.kind, id: step.ingredient };
}

// A player who carries one thing every `drag` ms and takes the food off the fire
// at `cookAt` of its cooking time.
function play(round, { drag = 900, cookAt = 1, reaction = 500, stroke = 250, wrongEvery = 0 } = {}) {
  const state = createJumakState(round), events = [];
  let t = 0, carried = 0;
  const push = event => { events.push(event); applyJumakEvent(state, event); };
  while (true) {
    if (t < state.orderStartMs) t = state.orderStartMs;
    const step = jumakCurrentStep(state);
    if (wrongEvery && (step?.kind === 'add' || step?.kind === 'top') && ++carried % wrongEvery === 0) {
      t += drag; if (t >= JUMAK_ROUND_MS) break;
      push({ t, k: step.kind, id: JUMAK_INGREDIENTS.find(item => item.id !== step.ingredient).id });
      t = Math.max(t, state.lockUntilMs);
    }
    if (!step) { t += drag; if (t >= JUMAK_ROUND_MS) break; push({ t, k: 'serve' }); continue; }
    if (step.kind === 'mix') {
      for (let i = 0; i < step.strokes; i++) { t += stroke; if (t >= JUMAK_ROUND_MS) break; push({ t, k: 'mix' }); }
      if (t >= JUMAK_ROUND_MS) break; continue;
    }
    if (step.kind !== 'cook') { t += drag; if (t >= JUMAK_ROUND_MS) break; push(moveFor(step, t)); continue; }
    if (state.cookStartMs === null) { t += reaction; if (t >= JUMAK_ROUND_MS) break; push({ t, k: 'fire' }); }
    t = Math.max(t, state.cookStartMs + Math.round(step.durationMs * cookAt)); if (t >= JUMAK_ROUND_MS) break;
    push({ t, k: step.action === 'pan-fry' ? 'flip' : 'plate' });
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

// Balance: a skilled player (0.9s per carry) serves an easy dish in about 7 seconds and a
// hard one in about 11; a careful player (1.5s per carry) in about 12 to 16 seconds.
const table = [];
for (const dish of JUMAK_DISHES) {
  const round = { mode: 'single', dishId: dish.id, seed: 7 };
  const fast = play(round), careful = play(round, { drag: 1500, reaction: 900, stroke: 400 });
  const firstFast = fast.summary.served[0].ms, firstCareful = careful.summary.served[0].ms;
  assert.ok(firstFast >= 6000 && firstFast <= 12000, `${dish.id} skilled time ${firstFast}`);
  assert.ok(firstCareful >= 9000 && firstCareful <= 18000, `${dish.id} careful time ${firstCareful}`);
  assert.ok(firstFast < dish.parMs, `${dish.id}: a skilled player earns a speed bonus`);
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
assert.ok(mixed.summary.dishes >= 5, `mixed skilled dishes ${mixed.summary.dishes}`);
assert.deepEqual(replayJumakRound({ mode: 'mixed', seed: 99 }, mixed.events), mixed.summary);
console.log('mixed skilled:', mixed.summary.dishes, 'dishes', mixed.summary.score, 'points');

// Cooking grades: early, late and forgotten fires lower the dish's points.
const cookRound = { mode: 'single', dishId: 'tteokguk', seed: 3 };
const early = play(cookRound, { cookAt: 0.5 }).summary, late = play(cookRound, { cookAt: 1.4 }).summary;
const perfect = play(cookRound).summary;
assert.ok(early.accuracy < 1000 && late.accuracy < 1000 && perfect.accuracy === 1000);
assert.ok(early.served[0].points < perfect.served[0].points && !early.served[0].perfect);
// Undercooked food is sent back ("별로"): 3/10 of its points and no speed bonus.
// Overcooked food is only worth less.
assert.equal(early.served[0].rejected, true);
assert.equal(early.served[0].bonus, 0);
assert.ok(early.served[0].points * 3 < perfect.served[0].points, 'a dish sent back earns little');
assert.equal(late.served[0].rejected, false);
assert.ok(late.served[0].bonus > 0);
assert.equal(perfect.served.some(item => item.rejected), false);
assert.ok(early.score < late.score && late.score < perfect.score);
// 해물파전 needs the fire and the 뒤집개 twice: one plate pays the most.
const pajeon = JUMAK_DISHES.find(dish => dish.id === 'haemul-pajeon');
assert.ok(JUMAK_DISHES.every(dish => dish === pajeon || dish.base < pajeon.base), 'pajeon pays the most per dish');
assert.equal(pajeon.stars, 3);
{
  const firstPlate = id => { const { served } = play({ mode: 'single', dishId: id, seed: 7 }).summary; return served[0].points + served[0].bonus; };
  const best = firstPlate('haemul-pajeon');
  for (const dish of JUMAK_DISHES) if (dish !== pajeon) assert.ok(firstPlate(dish.id) < best, `${dish.id} pays less than pajeon`);
}
{
  const state = createJumakState(cookRound);
  for (const event of [{ t: 500, k: 'vessel', id: 'porcelain-bowl' }, { t: 1000, k: 'add', id: 'broth' },
    { t: 1500, k: 'add', id: 'garaetteok' }]) applyJumakEvent(state, event);
  assert.equal(applyJumakEvent(state, { t: 1700, k: 'plate' })[0].type, 'wrong', 'nothing to ladle before the fire');
  assert.deepEqual(applyJumakEvent(state, { t: 2000, k: 'fire' }).map(item => item.type), ['cook-start']);
  // More wood on a lit fire is harmless.
  assert.deepEqual(applyJumakEvent(state, { t: 2100, k: 'fire' }).map(item => item.type), ['ignored']);
  assert.equal(applyJumakEvent(state, { t: 2300, k: 'flip' })[0].type, 'wrong', 'soup is not flipped');
  // Food left on the fire past 160% of its time is burnt when it is taken off.
  const feedback = applyJumakEvent(state, { t: 9000, k: 'plate' });
  assert.deepEqual(feedback.map(item => item.type), ['cook-done']);
  assert.equal(feedback[0].grade, 'burnt');
  assert.equal(feedback[0].by, 'plate');
  assert.equal(state.cookGrades[0], 'burnt');
  assert.equal(jumakCurrentStep(state).kind, 'top');
  // Burnt food is sent back, and the guest throws the dish away before leaving.
  applyJumakEvent(state, { t: 9500, k: 'top', id: 'egg' });
  applyJumakEvent(state, { t: 10000, k: 'top', id: 'green-onion' });
  const served = applyJumakEvent(state, { t: 10500, k: 'serve' });
  assert.equal(served[0].type, 'served');
  assert.equal(served[0].rejected, true);
  assert.equal(served[0].bonus, 0);
  assert.equal(state.orderStartMs, 10500 + JUMAK_REJECT_GAP_MS);
  assert.ok(JUMAK_REJECT_GAP_MS > JUMAK_SERVE_GAP_MS);
  assert.deepEqual(state.cookGrades, [], 'the next dish starts unburnt');
}
// A pancake is flipped (the other side starts at once), then taken off.
{
  const state = createJumakState({ mode: 'single', dishId: 'haemul-pajeon', seed: 2 });
  let t = 0;
  // The 번철 is on the small hole from the start: no step puts it there.
  for (const event of [{ k: 'vessel', id: 'plate' }, { k: 'add', id: 'sesame-oil' },
    { k: 'add', id: 'batter' }, { k: 'add', id: 'seafood' }, { k: 'add', id: 'green-onion' }]) {
    t += 500; assert.equal(applyJumakEvent(state, { t, ...event })[0].type, 'step', event.id);
  }
  t += 500;
  assert.equal(applyJumakEvent(state, { t, k: 'plate' })[0].type, 'wrong', 'cannot take it off before cooking');
  t += 500;
  assert.equal(applyJumakEvent(state, { t, k: 'fire' })[0].type, 'cook-start');
  assert.equal(applyJumakEvent(state, { t: t + 100, k: 'plate' })[0].type, 'wrong', 'one side is not done');
  t += 2000;
  const flipped = applyJumakEvent(state, { t, k: 'flip' });
  assert.deepEqual(flipped.map(item => [item.type, item.grade, item.by]), [['cook-done', 'perfect', 'flip'], ['cook-start', undefined, undefined]]);
  assert.equal(state.cookStartMs, t);
  assert.equal(applyJumakEvent(state, { t: t + 300, k: 'fire' })[0].type, 'ignored');
  t += 1800;
  assert.deepEqual(applyJumakEvent(state, { t, k: 'plate' }).map(item => [item.type, item.grade]), [['cook-done', 'perfect']]);
  assert.equal(jumakCurrentStep(state), undefined);
  assert.equal(applyJumakEvent(state, { t: t + 500, k: 'serve' })[0].type, 'served');
  assert.equal(state.perfectDishes, 0, 'the early tries were mistakes');
}
// Fire on an empty stove, or before every ingredient is in, is a mistake.
{
  const state = createJumakState({ mode: 'single', dishId: 'samgyetang', seed: 4 });
  assert.equal(applyJumakEvent(state, { t: 100, k: 'fire' })[0].type, 'wrong');
  assert.equal(applyJumakEvent(state, { t: 500, k: 'pot', id: 'beoncheol' })[0].type, 'wrong', 'wrong pot');
  assert.equal(applyJumakEvent(state, { t: 900, k: 'pot', id: 'ttukbaegi' })[0].type, 'step');
  assert.equal(applyJumakEvent(state, { t: 1000, k: 'top', id: 'chicken' })[0].type, 'wrong', 'chicken goes in the pot');
  assert.equal(applyJumakEvent(state, { t: 1400, k: 'add', id: 'chicken' })[0].type, 'step');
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
  assert.equal(applyJumakEvent(state, { t: 1400, k: 'add', id: 'rice' })[0].type, 'wrong', 'rice goes in the bowl');
  assert.equal(applyJumakEvent(state, { t: 1800, k: 'top', id: 'rice' })[0].type, 'step');
  assert.equal(applyJumakEvent(state, { t: 1900, k: 'flip' })[0].type, 'wrong');
  assert.equal(state.wrong, 5);
  assert.equal(jumakCurrentDish(state).id, 'bibimbap');
}
// Tapping every ingredient as fast as possible is never better than cooking properly.
{
  const round = { mode: 'single', dishId: 'samgyetang', seed: 5 };
  const state = createJumakState(round), events = [];
  let t = 0;
  while (t < JUMAK_ROUND_MS - 400) {
    const step = jumakCurrentStep(state);
    const event = !step ? { t, k: 'serve' } : step.kind === 'vessel' || step.kind === 'pot' ? moveFor(step, t)
      : step.kind === 'cook' ? { t, k: state.cookStartMs === null ? 'fire' : step.action === 'pan-fry' ? 'flip' : 'plate' }
      : step.kind === 'mix' ? { t, k: 'mix' } : { t, k: step.kind, id: JUMAK_INGREDIENTS[(t / 50) % JUMAK_INGREDIENTS.length].id };
    events.push(event); applyJumakEvent(state, event); t += 50;
  }
  const spam = finishJumak(state);
  assert.ok(spam.score < play(round).summary.score, `spam ${spam.score}`);
}
// Malformed or impossible records are refused.
const valid = { mode: 'single', dishId: 'bibimbap', seed: 1 };
assert.equal(replayJumakRound(valid, [{ t: JUMAK_ROUND_MS, k: 'serve' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'mix' }, { t: 5, k: 'mix' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'add', id: 'pizza' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'top', id: 'pizza' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'pot', id: 'gamasot' }]), null, 'the cauldron never moves');
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'flip', id: 'beoncheol' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'stir' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'mix', id: 'rice' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10.5, k: 'mix' }]), null);
assert.equal(replayJumakRound(valid, [{ t: 10, k: 'mix', score: 999 }]), null);
assert.equal(replayJumakRound(valid, Array.from({ length: JUMAK_MAX_EVENTS + 1 }, () => ({ t: 1, k: 'mix' }))), null);
assert.equal(replayJumakRound({ ...valid, dishId: 'x' }, []), null);
assert.deepEqual(replayJumakRound(valid, []), { score: 0, dishes: 0, accuracy: 0, wrong: 0, perfectDishes: 0, maxCombo: 0, averageMs: 0, served: [] });
console.log('PASS: 빵주모의 주막 rules, balance, replay and record validation.');
