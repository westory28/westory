'use strict';

const { FieldValue } = require('firebase-admin/firestore');
const { DOMESTIC, OVERSEAS } = require('./wisStockVenues');
const { priceInterval, indexInterval } = require('./wisStockWeeklyExport');
const { scopeFor } = require('./wisStockReportAccess');

// Daily OHLC candles survive the 120-point intraday history. One document per
// series lets a chart read only the stock (or index) on screen. A day is
// archived only when every half of it is known: the half-day report archives
// (domestic) or a market history that still reaches back before that half.
// Days with no observed price stay empty; prices are never carried forward.
const HOUR = 3_600_000, HALF = 12 * HOUR, DAY = 24 * HOUR, KST = 9 * HOUR;
const MAX_DAYS_PER_RUN = 62;
const KNOWN = new Set(['COMPLETE', 'BEFORE_LISTING']);
const SERIES_ID = /^(index|stock_[a-f0-9]{24})$/;
const VENUES = Object.freeze([
  Object.freeze({ venue: DOMESTIC, key: 'domestic', halfArchives: true }),
  Object.freeze({ venue: OVERSEAS, key: 'overseas', halfArchives: false }),
]);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const safeInt = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
const dayKeyOf = ms => new Date(ms + KST).toISOString().slice(0, 10);
const dayStartOf = ms => Math.floor((ms + KST) / DAY) * DAY - KST;
const dayStartFromKey = key => Date.parse(`${key}T00:00:00+09:00`);
const validDayKey = key => typeof key === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(key) && dayKeyOf(dayStartFromKey(key)) === key;
const rootOf = scope => `years/${scope.year}/semesters/${scope.semester}`;
const halfArchiveId = start => dayKeyOf(start) + (dayStartOf(start) === start ? '_AM' : '_PM');
const candleDocId = (venueKey, seriesId) => `${venueKey}_${seriesId}`;

// Only well-formed observations enter a candle. Stock prices are whole Wis;
// the index keeps its fractional points.
function cleanHistory(raw, field, fractional) {
  const points = new Map();
  for (const point of Array.isArray(raw) ? raw : []) {
    const value = point?.[field];
    if (record(point) && safeInt(point.atMs) && (fractional ? Number.isFinite(value) : safeInt(value)) && value > 0) points.set(point.atMs, value);
  }
  return [...points].sort((a, b) => a[0] - b[0]).map(([atMs, value]) => ({ atMs, [field]: value }));
}

// Lenient projection of a market document: a malformed instrument is skipped
// instead of blocking every other series' archive.
function marketSeries(market) {
  const series = [];
  for (const stock of Array.isArray(market?.stocks) ? market.stocks : []) {
    if (!record(stock) || typeof stock.id !== 'string' || !/^stock_[a-f0-9]{24}$/.test(stock.id) || !record(stock.settings)) continue;
    const history = cleanHistory(stock.history, 'price', false);
    if (!history.length) continue;
    const listedAtMs = safeInt(stock.listedAtMs) ? stock.listedAtMs : undefined;
    const source = { history, listedAtMs, settings: { initialPrice: stock.settings.initialPrice } };
    series.push({ seriesId: stock.id, interval: (start, end) => priceInterval(source, start, end),
      archived: archive => archive?.prices?.[stock.id], firstAtMs: history[0].atMs });
  }
  const index = market?.marketIndex;
  const history = cleanHistory(index?.history, 'value', true);
  if (record(index) && history.length && safeInt(index.baseAtMs)) {
    const source = { marketIndex: { history, baseAtMs: index.baseAtMs, baseValue: index.baseValue } };
    series.push({ seriesId: 'index', interval: (start, end) => indexInterval(source, start, end),
      archived: archive => archive?.marketIndex, firstAtMs: history[0].atMs });
  }
  return series;
}

// A stored half-day interval is trusted only in the exact shape the report
// archive writes; anything else makes that day unknown for the series.
function validHalf(half, start, end) {
  if (!record(half) || typeof half.coverage !== 'string' || !safeInt(half.observations)) return null;
  if (half.observations === 0) return half;
  return [half.open, half.high, half.low, half.close].every(value => Number.isFinite(value) && value > 0)
    && half.low <= Math.min(half.open, half.close) && half.high >= Math.max(half.open, half.close)
    && safeInt(half.firstAtMs, start, end - 1) && safeInt(half.lastAtMs, half.firstAtMs, end - 1) ? half : null;
}

function dayCandle(dayKey, halves) {
  if (halves.some(half => !half || !KNOWN.has(half.coverage))) return null;
  const prints = halves.filter(half => half.observations > 0);
  if (!prints.length) return null;
  return {
    dayKey, startAtMs: dayStartFromKey(dayKey),
    firstAtMs: prints[0].firstAtMs, lastAtMs: prints.at(-1).lastAtMs,
    open: prints[0].open, high: Math.max(...prints.map(half => half.high)),
    low: Math.min(...prints.map(half => half.low)), close: prints.at(-1).close,
    observations: prints.reduce((sum, half) => sum + half.observations, 0),
  };
}

/** Pure: new daily candles per series for the given complete days. */
function buildDailyCandles(market, dayKeys, archives = new Map()) {
  const result = new Map();
  for (const item of marketSeries(market)) {
    const candles = [];
    for (const dayKey of dayKeys) {
      const dayStart = dayStartFromKey(dayKey);
      const halves = [dayStart, dayStart + HALF].map(start => {
        const end = start + HALF;
        const stored = archives.get(halfArchiveId(start));
        const archivedHalf = stored ? item.archived(stored) : undefined;
        return archivedHalf !== undefined ? validHalf(archivedHalf, start, end) : item.interval(start, end);
      });
      const candle = dayCandle(dayKey, halves);
      if (candle) candles.push(candle);
    }
    if (candles.length) result.set(item.seriesId, candles);
  }
  return result;
}

function dayRange(fromKey, throughKey, limit = MAX_DAYS_PER_RUN) {
  const days = [];
  for (let at = dayStartFromKey(fromKey); days.length < limit && at <= dayStartFromKey(throughKey); at += DAY) {
    // Noon keeps the step on the KST calendar regardless of host time zone.
    days.push(dayKeyOf(at + HALF));
  }
  return days;
}

function createWisStockDailyCandles({ db, now = Date.now }) {
  async function archiveVenue(scope, { venue, key, halfArchives }, atMs) {
    const root = rootOf(scope);
    const stateRef = db.doc(`${root}/wis_stock_candle_state/${key}`);
    const marketRef = db.doc(`${root}/wis_stock_markets/${venue.marketDoc}`);
    return db.runTransaction(async tx => {
      const [stateSnap, marketSnap] = await tx.getAll(stateRef, marketRef);
      if (!marketSnap.exists) return { venue: venue.id, days: 0, series: 0 };
      const market = marketSnap.data();
      if (market?.semesterId !== scope.semesterId) return { venue: venue.id, days: 0, series: 0 };
      const state = stateSnap.exists ? stateSnap.data() : null;
      const yesterday = dayKeyOf(dayStartOf(atMs) - 1);
      let fromKey;
      if (state?.schemaVersion === 1 && state.semesterId === scope.semesterId && validDayKey(state.throughDayKey)) {
        fromKey = dayKeyOf(dayStartFromKey(state.throughDayKey) + DAY + HALF);
      } else {
        // First run only: the oldest half-day archive bounds the backfill.
        const starts = marketSeries(market).map(item => item.firstAtMs);
        if (halfArchives) {
          const first = await tx.get(db.collection(`${root}/wis_stock_report_intervals`).orderBy('startsAtMs').limit(1));
          const startsAtMs = first.docs[0]?.get('startsAtMs');
          if (safeInt(startsAtMs)) starts.push(startsAtMs);
        }
        if (!starts.length) return { venue: venue.id, days: 0, series: 0 };
        fromKey = dayKeyOf(Math.min(...starts));
      }
      if (fromKey > yesterday) return { venue: venue.id, days: 0, series: 0 };
      const dayKeys = dayRange(fromKey, yesterday);
      const archives = new Map();
      if (halfArchives) {
        const ids = dayKeys.flatMap(dayKey => [`${dayKey}_AM`, `${dayKey}_PM`]);
        const snapshots = await tx.getAll(...ids.map(id => db.doc(`${root}/wis_stock_report_intervals/${id}`)));
        snapshots.forEach((snapshot, i) => {
          const value = snapshot.exists ? snapshot.data() : null;
          if (value?.schemaVersion === 1 && value.semesterId === scope.semesterId) archives.set(ids[i], value);
        });
      }
      const candles = buildDailyCandles(market, dayKeys, archives);
      for (const [seriesId, rows] of candles) {
        if (!SERIES_ID.test(seriesId)) continue;
        tx.set(db.doc(`${root}/wis_stock_candles/${candleDocId(key, seriesId)}`), {
          schemaVersion: 1, semesterId: scope.semesterId, venue: venue.id, seriesId,
          interval: 'day', updatedAtMs: atMs, candles: FieldValue.arrayUnion(...rows),
        }, { merge: true });
      }
      tx.set(stateRef, { schemaVersion: 1, semesterId: scope.semesterId, venue: venue.id,
        throughDayKey: dayKeys.at(-1), updatedAtMs: atMs });
      return { venue: venue.id, days: dayKeys.length, series: candles.size };
    });
  }

  async function archiveWisStockDailyCandles() {
    // The wall clock, not the event's scheduleTime: a manual "run now" carries
    // the next scheduled time, which would close today's unfinished day.
    const atMs = now();
    const config = (await db.doc('site_settings/config').get()).data();
    if (!config) return { changed: false };
    const scope = scopeFor({ year: String(config.year), semester: String(config.semester) });
    const [pointer, manifest] = await db.getAll(db.doc('site_settings/semester_active'), db.doc(`semester_manifests/${scope.semesterId}`));
    // Same active-semester gate as the half-day price archive.
    if ((config.activeSemesterId !== undefined && config.activeSemesterId !== scope.semesterId)
      || pointer.data()?.semesterId !== scope.semesterId || manifest.data()?.semesterId !== scope.semesterId
      || manifest.data()?.status !== 'ACTIVE' || manifest.data()?.readOnly === true
      || !Number.isSafeInteger(pointer.data()?.revision) || pointer.data().revision !== manifest.data()?.revision) return { changed: false };
    const results = [], failures = [];
    // Each venue commits on its own; a failure is retried without blocking the other.
    for (const item of VENUES) {
      try { results.push(await archiveVenue(scope, item, atMs)); }
      catch (error) { failures.push(error); }
    }
    if (failures.length) throw failures[0];
    return { changed: results.some(result => result.days > 0), results };
  }

  return { archiveWisStockDailyCandles };
}

module.exports = { createWisStockDailyCandles, buildDailyCandles, dayRange, halfArchiveId, candleDocId, marketSeries,
  WIS_STOCK_CANDLE_VENUES: VENUES };
