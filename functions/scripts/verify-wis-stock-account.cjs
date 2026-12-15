const assert = require('node:assert/strict');
const { test } = require('node:test');
const { getWisStockFundingLimits: limits, planWisStockTransfer: transfer } = require('../wisStockAccount');
const at = Date.parse('2026-11-16T01:00:00Z'), DAY = 86400000;
const snapshot = () => ({ mainCash: 10000, stockCash: 0, reservedCash: 0, outstandingPrincipal: 0, lastDepositAtMs: 0 });
const MIDNIGHT = Date.parse('2026-11-16T15:00:00Z'); // 2026-11-17 00:00 KST
const request = (state, amount, direction = 'DEPOSIT', nowMs = at, transferId = 'transfer_0001') => ({
  transferId, accountId: 'example_account', semesterId: '2026-2', direction, amount, nowMs, snapshot: state,
});
const apply = (state, result) => {
  state.mainCash += result.effects.mainCashDelta; state.stockCash += result.effects.stockCashDelta;
  state.outstandingPrincipal += result.effects.outstandingPrincipalDelta;
  for (const key of ['lastDepositAtMs', 'depositDayKey', 'dailyDepositAmount']) if (result.effects[key] !== null) state[key] = result.effects[key];
};
const reason = expected => error => error.reason === expected;
test('deposit limit uses only current general Wis, floors odd values and ignores stock assets', () => {
  const state = { ...snapshot(), mainCash: 1001, stockCash: 900000, outstandingPrincipal: 500000, holdingCostBasis: 700000 };
  assert.equal(limits(state, at).maximumDeposit, 500);
  assert.throws(() => transfer(request(state, 501)), reason('WIS_STOCK_DEPOSIT_LIMIT'));
  const result = transfer(request(state, 500)); apply(state, result);
  assert.equal(state.mainCash, 501); assert.equal(state.stockCash, 900500);
  assert.equal(result.effects.earnedDelta, 0); assert.equal(result.effects.rankEarnedDelta, 0);
  assert.equal(result.effects.mainCashDelta + result.effects.stockCashDelta, 0);
  assert.equal(state.outstandingPrincipal, 500500); assert.equal(result.executable, false);
});
test('a KST day allows any number of deposits until they reach half of the general Wis', () => {
  const state = { ...snapshot(), mainCash: 1001 };
  for (let i = 0; i < 100; i += 1) apply(state, transfer(request(state, 1, 'DEPOSIT', at + i, `transfer_1${i}`)));
  assert.deepEqual([state.mainCash, state.stockCash, state.dailyDepositAmount], [901, 100, 100]);
  assert.deepEqual({ ...limits(state, at + 100) }, { maximumDeposit: 400, maximumWithdrawal: 100, depositedToday: 100,
    dailyDepositLimit: 500, nextDepositAtMs: 0, hardCapBps: 5000 });
  assert.throws(() => transfer(request(state, 401, 'DEPOSIT', at + 100)), reason('WIS_STOCK_DEPOSIT_LIMIT'));
  apply(state, transfer(request(state, 400, 'DEPOSIT', at + 100, 'transfer_0002')));
  assert.deepEqual([limits(state, MIDNIGHT - 1).maximumDeposit, limits(state, MIDNIGHT - 1).nextDepositAtMs], [0, MIDNIGHT]);
  assert.throws(() => transfer(request(state, 1, 'DEPOSIT', MIDNIGHT - 1, 'transfer_0003')), reason('WIS_STOCK_DEPOSIT_LIMIT'));
  state.mainCash += 234; // General Wis earned the same day raises that day's limit by half.
  assert.equal(limits(state, MIDNIGHT - 1).maximumDeposit, 117); assert.equal(limits(state, MIDNIGHT - 1).nextDepositAtMs, 0);
  // The next KST day starts from zero and from the general Wis left by then.
  assert.equal(limits(state, MIDNIGHT).maximumDeposit, 367); assert.equal(limits(state, MIDNIGHT).depositedToday, 0);
  apply(state, transfer(request(state, 367, 'DEPOSIT', MIDNIGHT, 'transfer_0003')));
  assert.deepEqual([state.depositDayKey, state.dailyDepositAmount, limits(state, MIDNIGHT + 1).maximumDeposit], ['2026-11-17', 367, 0]);
});
test('withdrawing and depositing again never moves more than half of the day\'s general Wis', () => {
  const state = snapshot();
  for (let i = 0; i < 50; i += 1) {
    const amount = limits(state, at + i).maximumDeposit; if (!amount) break;
    apply(state, transfer(request(state, amount, 'DEPOSIT', at + i, `transfer_2${i}`)));
    assert.ok(state.stockCash <= 5000); assert.equal(state.mainCash + state.stockCash, 10000);
    apply(state, transfer(request(state, state.stockCash, 'WITHDRAW', at + i, `withdraw_2${i}`)));
  }
  assert.equal(state.mainCash, 10000);
});
test('receipt replay does not move funds or use the daily limit and conflicts are rejected', () => {
  const state = snapshot(), input = request(state, 5000), first = transfer(input); apply(state, first);
  const replay = transfer({ ...input, nowMs: at + DAY, snapshot: null, existingReceipt: first.receipt });
  assert.equal(replay.changed, false); assert.deepEqual(replay.receipt, first.receipt);
  for (const [key, value] of Object.entries(replay.effects)) assert.equal(value, key.endsWith('Delta') ? 0 : null);
  assert.equal(state.lastDepositAtMs, at);
  assert.throws(() => transfer({ ...input, amount: 4999, existingReceipt: first.receipt }), reason('WIS_STOCK_TRANSFER_CONFLICT'));
  assert.throws(() => transfer({ ...input, existingReceipt: { ...first.receipt, withdrawnProfit: 1 } }), reason('WIS_STOCK_TRANSFER_CONFLICT'));
});
test('withdrawal returns principal first and recognizes only withdrawn profit with no rank credit', () => {
  const state = snapshot(); apply(state, transfer(request(state, 5000))); state.stockCash = 6000;
  const first = transfer(request(state, 3000, 'WITHDRAW', at + 1, 'withdraw_001')); apply(state, first);
  assert.equal(first.effects.earnedDelta, 0); assert.equal(state.outstandingPrincipal, 2000);
  const last = transfer(request(state, 3000, 'WITHDRAW', at + 2, 'withdraw_002')); apply(state, last);
  assert.equal(last.receipt.principalReturned, 2000); assert.equal(last.receipt.withdrawnProfit, 1000);
  assert.equal(last.effects.mainCashDelta, 3000); assert.equal(last.effects.earnedDelta, 1000);
  assert.equal(last.effects.rankEarnedDelta, 0); assert.equal(state.outstandingPrincipal, 0);
  assert.equal(state.mainCash, 11000); assert.equal(state.stockCash, 0); assert.equal(state.lastDepositAtMs, at);
  const replay = transfer({ ...request(state, 3000, 'WITHDRAW', at + 100, 'withdraw_002'), existingReceipt: last.receipt });
  assert.equal(replay.effects.earnedDelta, 0); assert.equal(replay.effects.mainCashDelta, 0);
});
test('unreturned loss principal survives an empty stock account and prevents recovery being counted twice', () => {
  const state = snapshot(); apply(state, transfer(request(state, 5000))); state.stockCash = 4000;
  const loss = transfer(request(state, 4000, 'WITHDRAW', at + 1, 'withdraw_001')); apply(state, loss);
  assert.equal(state.stockCash, 0); assert.equal(state.outstandingPrincipal, 1000); assert.equal(loss.effects.earnedDelta, 0);
  state.mainCash = 10000; apply(state, transfer(request(state, 5000, 'DEPOSIT', at + DAY, 'transfer_0002')));
  state.stockCash = 6000;
  const recovery = transfer(request(state, 6000, 'WITHDRAW', at + DAY + 1, 'withdraw_002')); apply(state, recovery);
  assert.equal(recovery.effects.earnedDelta, 0); assert.equal(state.outstandingPrincipal, 0);
  // A previously earned profit subsequently redeposited is principal again.
  apply(state, transfer(request(state, 5000, 'DEPOSIT', at + 2 * DAY, 'transfer_0003')));
  const again = transfer(request(state, 5000, 'WITHDRAW', at + 2 * DAY + 1, 'withdraw_003'));
  assert.equal(again.effects.earnedDelta, 0);
});
test('reserved cash is not withdrawable, and withdrawals never reset the daily deposit total', () => {
  const state = { ...snapshot(), mainCash: 500, stockCash: 500, reservedCash: 200, outstandingPrincipal: 500, lastDepositAtMs: at,
    depositDayKey: '2026-11-16', dailyDepositAmount: 500 };
  assert.equal(limits(state, at + 1).maximumWithdrawal, 300);
  assert.throws(() => transfer(request(state, 301, 'WITHDRAW', at + 1)), reason('WIS_STOCK_WITHDRAWAL_LIMIT'));
  apply(state, transfer(request(state, 300, 'WITHDRAW', at + 1)));
  assert.equal(state.stockCash, 200); assert.equal(state.lastDepositAtMs, at);
  assert.equal(state.dailyDepositAmount, 500); assert.equal(limits(state, at + 2).maximumDeposit, 150);
  assert.throws(() => transfer(request(state, 151, 'DEPOSIT', at + 2)), reason('WIS_STOCK_DEPOSIT_LIMIT'));
});
test('invalid clocks, amounts, scope, backing and safe-integer overflows fail before any posting', () => {
  const state = snapshot(), before = structuredClone(state);
  for (const patch of [{ amount: 0 }, { amount: -1 }, { amount: 1.5 }, { nowMs: 0 }, { nowMs: -1 }, { semesterId: 'legacy' }, { accountId: 'bad' }])
    assert.throws(() => transfer({ ...request(state, 1), ...patch }), reason('WIS_STOCK_TRANSFER_INVALID'));
  assert.throws(() => limits({ ...state, reservedCash: 1 }, at), reason('WIS_STOCK_ACCOUNT_INVALID'));
  assert.throws(() => limits({ ...state, lastDepositAtMs: at + 1 }, at), reason('WIS_STOCK_ACCOUNT_INVALID'));
  for (const patch of [{ depositDayKey: '2026-11-17' }, { depositDayKey: 'today' }, { depositDayKey: '2026-11-16', dailyDepositAmount: -1 }])
    assert.throws(() => limits({ ...state, ...patch }, at), reason('WIS_STOCK_ACCOUNT_INVALID'));
  for (const key of ['stockCash', 'outstandingPrincipal']) assert.throws(() => transfer(request({ ...state, [key]: Number.MAX_SAFE_INTEGER }, 1)), reason('WIS_STOCK_UNSAFE_TOTAL'));
  assert.throws(() => transfer(request({ ...state, mainCash: Number.MAX_SAFE_INTEGER, stockCash: 1 }, 1, 'WITHDRAW')), reason('WIS_STOCK_UNSAFE_TOTAL'));
  assert.deepEqual(state, before);
});
