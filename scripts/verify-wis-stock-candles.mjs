import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const file = fileURLToPath(new URL('../src/lib/wisStockCandles.ts', import.meta.url));
const bundle = await build({ entryPoints: [file], bundle: true, write: false, format: 'esm' });
const { buildWisStockCandles: candles, mergeWisStockDailyCandles: merge, weeklyWisStockCandles: weekly, parseWisStockCandleArchive: parse } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const at = value => Date.parse(value + '+09:00');
const point = (time, price) => ({ atMs: at(time), price });
const values = candle => [candle.open, candle.high, candle.low, candle.close, candle.observations];

const observed = [point('2026-11-16T09:00:00', 100), point('2026-11-16T09:10:00', 140), point('2026-11-16T09:20:00', 80), point('2026-11-16T09:30:00', 120), point('2026-11-16T11:00:00', 90)];
const hourly = candles(observed, 'hour');
assert.equal(hourly.length, 2, 'No synthetic candle at 10:00');
assert.deepEqual(values(hourly[0]), [100, 140, 80, 120, 4]);
assert.deepEqual(values(hourly[1]), [90, 90, 90, 90, 1]);
assert.equal(hourly[1].startAtMs - hourly[0].startAtMs, 7_200_000);
assert.equal(hourly[0].firstAtMs, observed[0].atMs);
assert.equal(hourly[0].lastAtMs, observed[3].atMs);
assert.deepEqual(candles([...observed].reverse(), 'day').map(values), [[100, 140, 80, 90, 5]], 'Open/close follow timestamps, not input order');

const midnight = candles([point('2026-11-15T23:59:59.999', 100), point('2026-11-16T00:00:00', 200)], 'day');
assert.deepEqual(midnight.map(c => c.startAtMs), [at('2026-11-15T00:00:00'), at('2026-11-16T00:00:00')]);
assert.equal(midnight[0].endAtMs, midnight[1].startAtMs);
const monday = candles([point('2026-11-15T23:59:59.999', 100), point('2026-11-16T00:00:00', 200), point('2026-11-22T23:59:59.999', 300)], 'week');
assert.deepEqual(monday.map(c => c.startAtMs), [at('2026-11-09T00:00:00'), at('2026-11-16T00:00:00')]);
assert.deepEqual(values(monday[1]), [200, 300, 200, 300, 2]);

assert.deepEqual(candles([], 'day'), []);
assert.deepEqual(values(candles([point('2026-11-16T09:00:00', 12.345), point('2026-11-16T10:00:00', 12.345)], 'day')[0]), [12.345, 12.345, 12.345, 12.345, 2]);
const fractional = candles([point('2026-11-16T09:00:00', 1000.125), point('2026-11-16T10:00:00', 999.999), point('2026-11-16T11:00:00', 1001.456)], 'day')[0];
assert.deepEqual(values(fractional), [1000.125, 1001.456, 999.999, 1001.456, 3]);
const rolling = [point('2026-11-15T09:00:00', 900), point('2026-11-15T13:00:00', 110), point('2026-11-16T12:00:00', 120)];
const cutoff = rolling.at(-1).atMs - 86_400_000;
assert.deepEqual(candles(rolling.filter(p => p.atMs >= cutoff), 'day').map(values), [[110, 110, 110, 110, 1], [120, 120, 120, 120, 1]], 'Partial first bucket includes only the selected rolling window');
for (const interval of ['hour', 'day', 'week']) {
  const extremes = candles([{ atMs: 0, price: 1 }, { atMs: 8_640_000_000_000_000, price: Number.MAX_SAFE_INTEGER }], interval);
  assert(extremes.every(c => Object.values(c).every(Number.isFinite)));
  assert.equal(extremes.at(-1).endAtMs, 8_640_000_000_000_000);
}

// Server-archived days merge with live days without double counting.
const archivedDoc = { schemaVersion: 1, semesterId: '2026-2', venue: 'DOMESTIC', seriesId: 'stock_' + 'a'.repeat(24), candles: [
  { dayKey: '2026-11-27', startAtMs: at('2026-11-27T00:00:00'), firstAtMs: at('2026-11-27T09:00:00'), lastAtMs: at('2026-11-27T15:50:00'), open: 100, high: 120, low: 95, close: 110, observations: 30 },
  { dayKey: '2026-11-30', startAtMs: at('2026-11-30T00:00:00'), firstAtMs: at('2026-11-30T09:00:00'), lastAtMs: at('2026-11-30T15:50:00'), open: 111, high: 130, low: 105, close: 125, observations: 40 },
  { dayKey: '2026-12-01', startAtMs: at('2026-12-01T00:00:00'), firstAtMs: at('2026-12-01T09:00:00'), lastAtMs: at('2026-12-01T15:50:00'), open: 124, high: 126, low: 100, close: 101, observations: 41 },
  { dayKey: 'bad', startAtMs: at('2026-12-02T00:00:00'), firstAtMs: at('2026-12-01T09:00:00'), lastAtMs: at('2026-12-02T15:50:00'), open: 1, high: 1, low: 1, close: 1, observations: 1 },
  { dayKey: 'bad-ohlc', startAtMs: at('2026-12-03T00:00:00'), firstAtMs: at('2026-12-03T09:00:00'), lastAtMs: at('2026-12-03T15:50:00'), open: 5, high: 4, low: 1, close: 2, observations: 1 },
] };
const expected = { semesterId: '2026-2', venue: 'DOMESTIC', seriesId: archivedDoc.seriesId };
const stored = parse(archivedDoc, expected);
assert.deepEqual(stored.map(values), [[100, 120, 95, 110, 30], [111, 130, 105, 125, 40], [124, 126, 100, 101, 41]], 'Malformed archived days are dropped');
assert.equal(stored[0].endAtMs - stored[0].startAtMs, 86_400_000);
for (const wrong of [{ ...archivedDoc, schemaVersion: 2 }, { ...archivedDoc, semesterId: '2026-1' }, { ...archivedDoc, venue: 'OVERSEAS' }, { ...archivedDoc, seriesId: 'index' }, null, { ...archivedDoc, candles: 'x' }])
  assert.deepEqual(parse(wrong, expected), []);
// Live history reaches back into 12-01 (already archived) and covers 12-02.
const live = candles([point('2026-12-01T14:00:00', 999), point('2026-12-02T09:00:00', 102), point('2026-12-02T15:00:00', 108)], 'day');
const merged = merge(stored, live);
assert.deepEqual(merged.map(c => c.startAtMs), [at('2026-11-27T00:00:00'), at('2026-11-30T00:00:00'), at('2026-12-01T00:00:00'), at('2026-12-02T00:00:00')]);
assert.deepEqual(values(merged[2]), [124, 126, 100, 101, 41], 'Archived day wins over the partial live bucket');
assert.deepEqual(values(merged[3]), [102, 108, 102, 108, 2]);
assert.deepEqual(merge([], live).map(values), live.map(values), 'Without an archive the live candles stay as before');
const weeks = weekly(merged);
assert.deepEqual(weeks.map(c => c.startAtMs), [at('2026-11-23T00:00:00'), at('2026-11-30T00:00:00')]);
assert.deepEqual(values(weeks[0]), [100, 120, 95, 110, 30]);
assert.deepEqual(values(weeks[1]), [111, 130, 100, 108, 83], 'Week: first open, last close, extreme high/low, summed observations');
assert.equal(weeks[1].endAtMs - weeks[1].startAtMs, 7 * 86_400_000);
assert.deepEqual(weekly([...merged].reverse()).map(values), weeks.map(values), 'Weekly aggregation ignores input order');
assert.deepEqual(values(merged[0]), [100, 120, 95, 110, 30], 'Weekly aggregation does not mutate the daily candles');
console.log('PASS: observed OHLC, KST hour/day/Monday-week boundaries, empty gaps, single/flat/decimal data, partial windows and extreme dates; archived daily candles validated, merged without double counting and grouped into Monday weeks.');
