'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { FieldValue } = require('firebase-admin/firestore');
const { buildDailyCandles, dayRange, halfArchiveId, createWisStockDailyCandles } = require('../wisStockDailyCandles');
const { priceInterval } = require('../wisStockWeeklyExport');

const at = value => Date.parse(`${value}+09:00`);
const HALF = 12 * 3_600_000;
const stockId = 'stock_' + 'a'.repeat(24);
const otherId = 'stock_' + 'b'.repeat(24);
const stock = (id, history, extra = {}) => ({ id, settings: { initialPrice: 100, name: id }, history, ...extra });
const point = (time, price) => ({ atMs: at(time), price });
const ohlc = candle => [candle.dayKey, candle.open, candle.high, candle.low, candle.close, candle.observations];

test('day keys walk the KST calendar and respect the limit', () => {
  assert.deepEqual(dayRange('2026-11-29', '2026-12-02'), ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  assert.deepEqual(dayRange('2026-12-03', '2026-12-02'), []);
  assert.equal(dayRange('2026-01-01', '2026-12-31', 62).length, 62);
  assert.equal(halfArchiveId(at('2026-12-03T00:00:00')), '2026-12-03_AM');
  assert.equal(halfArchiveId(at('2026-12-03T12:00:00')), '2026-12-03_PM');
});

test('history that reaches before a day yields its observed OHLC; partial and empty days stay empty', () => {
  const market = { stocks: [stock(stockId, [
    point('2026-12-01T15:50:00', 90), // first kept point: 12-01 is only partially known
    point('2026-12-02T09:00:00', 100), point('2026-12-02T10:00:00', 130), point('2026-12-02T15:00:00', 80),
    point('2026-12-02T15:50:00', 110),
    point('2026-12-04T09:10:00', 120),
  ])] };
  const days = buildDailyCandles(market, ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']).get(stockId);
  assert.deepEqual(days.map(ohlc), [
    ['2026-12-02', 100, 130, 80, 110, 4],
    ['2026-12-04', 120, 120, 120, 120, 1],
  ], 'No candle for the truncated first day or the day without prints');
  assert.equal(days[0].startAtMs, at('2026-12-02T00:00:00'));
  assert.equal(days[0].firstAtMs, at('2026-12-02T09:00:00'));
  assert.equal(days[0].lastAtMs, at('2026-12-02T15:50:00'));
});

test('half-day archives restore days older than the intraday history', () => {
  const current = stock(stockId, [point('2026-12-04T09:00:00', 300)]); // history no longer reaches 11-25
  const old = [point('2026-11-24T15:00:00', 200), point('2026-11-25T09:00:00', 210), point('2026-11-25T11:00:00', 250),
    point('2026-11-25T13:00:00', 190), point('2026-11-25T15:50:00', 220)];
  const archived = start => ({ schemaVersion: 1, prices: { [stockId]: priceInterval({ history: old, settings: { initialPrice: 1 } }, start, start + HALF) } });
  const dayStart = at('2026-11-25T00:00:00');
  const archives = new Map([[halfArchiveId(dayStart), archived(dayStart)], [halfArchiveId(dayStart + HALF), archived(dayStart + HALF)]]);
  const days = buildDailyCandles({ stocks: [current] }, ['2026-11-24', '2026-11-25'], archives).get(stockId);
  assert.deepEqual(days.map(ohlc), [['2026-11-25', 210, 250, 190, 220, 4]], 'A day missing one archived half is not guessed');

  const onlyMorning = new Map([[halfArchiveId(dayStart), archived(dayStart)]]);
  assert.equal(buildDailyCandles({ stocks: [current] }, ['2026-11-25'], onlyMorning).size, 0, 'Afternoon unknown: no candle');

  const broken = new Map([[halfArchiveId(dayStart), { prices: { [stockId]: { coverage: 'COMPLETE', observations: 2, open: 1, high: 0, low: 1, close: 1 } } }],
    [halfArchiveId(dayStart + HALF), archived(dayStart + HALF)]]);
  assert.equal(buildDailyCandles({ stocks: [current] }, ['2026-11-25'], broken).size, 0, 'Malformed archived half is unknown');

  const partial = new Map([[halfArchiveId(dayStart), { prices: { [stockId]: { ...archived(dayStart).prices[stockId], coverage: 'PARTIAL' } } }],
    [halfArchiveId(dayStart + HALF), archived(dayStart + HALF)]]);
  assert.equal(buildDailyCandles({ stocks: [current] }, ['2026-11-25'], partial).size, 0, 'Partially covered half is unknown');
});

test('a listing day starts at the listing print, and the index keeps fractional points', () => {
  const listed = stock(otherId, [point('2026-12-02T13:00:00', 100), point('2026-12-02T14:00:00', 105)],
    { listedAtMs: at('2026-12-02T13:00:00') });
  const market = { stocks: [listed], marketIndex: { baseValue: 1000, baseAtMs: at('2026-12-01T09:00:00'), history: [
    { atMs: at('2026-12-01T09:00:00'), value: 1000 }, { atMs: at('2026-12-02T09:10:00'), value: 1001.25 },
    { atMs: at('2026-12-02T15:50:00'), value: 998.5 },
  ] } };
  const candles = buildDailyCandles(market, ['2026-12-01', '2026-12-02']);
  assert.deepEqual(candles.get(otherId).map(ohlc), [['2026-12-02', 100, 105, 100, 105, 2]]);
  assert.deepEqual(candles.get('index').map(ohlc), [['2026-12-01', 1000, 1000, 1000, 1000, 1], ['2026-12-02', 1001.25, 1001.25, 998.5, 998.5, 2]]);
});

test('malformed instruments and points are skipped without blocking others', () => {
  const market = { stocks: [{ id: 'bad' }, stock(stockId, [point('2026-12-01T09:00:00', 100), { atMs: -1, price: 5 }, { atMs: at('2026-12-02T09:00:00'), price: 1.5 }, point('2026-12-02T10:00:00', 101)])] };
  assert.deepEqual(buildDailyCandles(market, ['2026-12-02']).get(stockId).map(ohlc), [['2026-12-02', 101, 101, 101, 101, 1]]);
});

// Minimal in-memory Firestore for the scheduled handler.
function fakeDb(initial) {
  const docs = new Map(Object.entries(initial));
  const reads = [];
  const snap = path => ({ exists: docs.has(path), data: () => structuredClone(docs.get(path)), get: field => docs.get(path)?.[field] });
  const ref = path => ({ path, async get() { reads.push(path); return snap(path); } });
  const setDoc = (path, value, options) => {
    const next = options?.merge ? { ...(docs.get(path) || {}) } : {};
    for (const [key, item] of Object.entries(value)) {
      if (item instanceof FieldValue) {
        assert.ok(Array.isArray(item.elements), 'arrayUnion sentinel exposes its elements');
        const existing = next[key] || [];
        next[key] = [...existing, ...item.elements.filter(element => !existing.some(row => JSON.stringify(row) === JSON.stringify(element)))];
      } else next[key] = item;
    }
    docs.set(path, structuredClone(next));
  };
  return {
    docs, reads,
    doc: ref,
    async getAll(...refs) { refs.forEach(r => reads.push(r.path)); return refs.map(r => snap(r.path)); },
    collection: path => ({ orderBy: field => ({ limit: count => ({ async get() {
      const rows = [...docs.entries()].filter(([key]) => key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/'))
        .sort((a, b) => a[1][field] - b[1][field]).slice(0, count);
      rows.forEach(([key]) => reads.push(key));
      return { docs: rows.map(([key]) => snap(key)) };
    } }) }) }),
    async runTransaction(callback) {
      const writes = [];
      const tx = {
        async getAll(...refs) { refs.forEach(r => reads.push(r.path)); return refs.map(r => snap(r.path)); },
        async get(target) { return target.get(); },
        set(r, value, options) { writes.push([r.path, value, options]); },
      };
      const result = await callback(tx);
      for (const [path, value, options] of writes) setDoc(path, value, options);
      return result;
    },
  };
}

test('scheduled archive backfills once, advances its state and never duplicates candles', async () => {
  const root = 'years/2026/semesters/2';
  const docs = {
    'site_settings/config': { year: '2026', semester: '2' },
    'site_settings/semester_active': { semesterId: '2026-2', revision: 3 },
    'semester_manifests/2026-2': { semesterId: '2026-2', status: 'ACTIVE', revision: 3 },
    [`${root}/wis_stock_markets/current`]: { semesterId: '2026-2', stocks: [stock(stockId, [
      point('2026-12-01T09:00:00', 100), point('2026-12-02T09:00:00', 110), point('2026-12-02T10:00:00', 120),
      point('2026-12-03T09:00:00', 130),
    ])] },
    [`${root}/wis_stock_markets/overseas`]: { semesterId: '2026-2', stocks: [stock(otherId, [
      point('2026-12-01T16:00:00', 50), point('2026-12-02T16:10:00', 55),
    ])] },
  };
  // Also a half-day archive pair for 2026-11-30, older than the kept history.
  const old = [point('2026-11-29T15:00:00', 90), point('2026-11-30T09:00:00', 95), point('2026-11-30T14:00:00', 97)];
  for (const start of [at('2026-11-30T00:00:00'), at('2026-11-30T12:00:00')])
    docs[`${root}/wis_stock_report_intervals/${halfArchiveId(start)}`] = { schemaVersion: 1, semesterId: '2026-2', startsAtMs: start,
      endsAtMs: start + HALF, prices: { [stockId]: priceInterval({ history: old, settings: { initialPrice: 1 } }, start, start + HALF) } };
  const db = fakeDb(docs);
  let clock = at('2026-12-03T00:13:00');
  const { archiveWisStockDailyCandles } = createWisStockDailyCandles({ db, now: () => clock });

  // A manual "run now" carries the next scheduled time (12-04 00:13 KST); the
  // wall clock still decides that 12-03 is unfinished.
  const first = await archiveWisStockDailyCandles({ scheduleTime: '2026-12-03T15:13:00.000Z' });
  assert.equal(first.changed, true);
  const domestic = db.docs.get(`${root}/wis_stock_candles/domestic_${stockId}`);
  assert.equal(domestic.schemaVersion, 1);
  assert.equal(domestic.semesterId, '2026-2');
  assert.equal(domestic.venue, 'DOMESTIC');
  assert.equal(domestic.seriesId, stockId);
  assert.deepEqual(domestic.candles.map(ohlc), [
    ['2026-11-30', 95, 97, 95, 97, 2], ['2026-12-01', 100, 100, 100, 100, 1], ['2026-12-02', 110, 120, 110, 120, 2],
  ], 'Archived and history days together, today (12-03) left to the live chart');
  assert.deepEqual(db.docs.get(`${root}/wis_stock_candles/overseas_${otherId}`).candles.map(ohlc), [['2026-12-02', 55, 55, 55, 55, 1]],
    'The listing-less first overseas day is only partially known');
  assert.equal(db.docs.get(`${root}/wis_stock_candle_state/domestic`).throughDayKey, '2026-12-02');
  assert.equal(db.docs.get(`${root}/wis_stock_candle_state/overseas`).throughDayKey, '2026-12-02');

  // A retry on the same night reads only the state and market, then stops.
  db.reads.length = 0;
  const again = await archiveWisStockDailyCandles({});
  assert.equal(again.changed, false);
  assert.ok(!db.reads.some(path => path.includes('wis_stock_report_intervals/2026-11')), 'No backfill re-read after the state exists');
  assert.equal(db.docs.get(`${root}/wis_stock_candles/domestic_${stockId}`).candles.length, 3);

  // The next night appends exactly one more day.
  clock = at('2026-12-04T00:13:00');
  await archiveWisStockDailyCandles({});
  assert.deepEqual(db.docs.get(`${root}/wis_stock_candles/domestic_${stockId}`).candles.map(candle => candle.dayKey),
    ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']);
  assert.equal(db.docs.get(`${root}/wis_stock_candle_state/domestic`).throughDayKey, '2026-12-03');
});

test('inactive or read-only semesters are not archived', async () => {
  const db = fakeDb({
    'site_settings/config': { year: '2026', semester: '2' },
    'site_settings/semester_active': { semesterId: '2026-2', revision: 3 },
    'semester_manifests/2026-2': { semesterId: '2026-2', status: 'ACTIVE', revision: 3, readOnly: true },
  });
  const { archiveWisStockDailyCandles } = createWisStockDailyCandles({ db, now: () => at('2026-12-03T00:13:00') });
  assert.deepEqual(await archiveWisStockDailyCandles({}), { changed: false });
});
