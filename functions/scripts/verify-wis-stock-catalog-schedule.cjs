const assert = require('node:assert/strict');
const { test } = require('node:test');
const catalog = require('../wisStockCatalog.json');
const { normalizeCatalogPlan, catalogScheduleState, applyDueCatalogListings, drawListingPrice } = require('../wisStockCatalogSchedule');
const { normalizeWisStockMarketRules } = require('../wisStockMarketRules');
const { normalizeSettings, reservedMarketBytes, MAX_MARKET_BYTES } = require('../wisStocks');

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const start = Date.parse('2026-11-16T09:00:00+09:00');
const plan = () => ({ version: 1, startsAtMs: start });
const market = overrides => ({ schemaVersion: 1, semesterId: '2026-2', revision: 1,
  studentOpen: true, rules: normalizeWisStockMarketRules(), stocks: [], updatedAtMs: start - HOUR,
  catalogPlan: plan(), ...overrides });
const dueAt = entry => {
  const day = Math.floor((entry.listingSession - 1) / 7);
  return start + (Math.floor(day / 5) * 7 + day % 5) * DAY + ((entry.listingSession - 1) % 7) * HOUR;
};

test('the canonical catalog keeps 100 distinct valid IDs and six weekday listing weeks', () => {
  assert.equal(catalog.length, 100);
  assert.equal(new Set(catalog.map(entry => entry.id)).size, 100);
  assert.equal(new Set(catalog.map(entry => entry.name)).size, 100);
  for (const entry of catalog) {
    assert.match(entry.id, /^stock_[a-f0-9]{24}$/);
    assert(Number.isInteger(entry.listingSession) && entry.listingSession >= 1 && entry.listingSession <= 210);
    const date = new Date(dueAt(entry) + 9 * HOUR);
    assert(date.getUTCDay() >= 1 && date.getUTCDay() <= 5);
    assert(date.getUTCHours() >= 9 && date.getUTCHours() <= 15);
    if (entry.week) assert.equal(Math.floor((entry.listingSession - 1) / 35) + 1, entry.week);
  }
});

test('only explicit valid Monday 09:00 KST plans activate listings', () => {
  assert.equal(normalizeCatalogPlan(undefined), null);
  assert.equal(normalizeCatalogPlan(null), null);
  assert.deepEqual(normalizeCatalogPlan(plan()), plan());
  assert.notEqual(normalizeCatalogPlan(plan()), plan());
  for (const input of [{}, [], false, { ...plan(), version: 2 }, { ...plan(), extra: true },
    { ...plan(), startsAtMs: String(start) }, { ...plan(), startsAtMs: start + 1 },
    { ...plan(), startsAtMs: start + HOUR }, { ...plan(), startsAtMs: start + DAY },
    { ...plan(), startsAtMs: -1 }, { ...plan(), startsAtMs: NaN },
    { ...plan(), startsAtMs: Number.MAX_SAFE_INTEGER }]) {
    assert.throws(() => normalizeCatalogPlan(input), error => error.reason === 'WIS_STOCK_CATALOG_PLAN_INVALID');
  }
  for (const catalogPlan of [null, undefined]) {
    const current = market({ catalogPlan });
    const result = applyDueCatalogListings(current, start + 42 * DAY);
    assert.equal(result.market, current);
    assert.deepEqual(result.addedIds, []);
    assert.equal(catalogScheduleState(current, start).nextListingAtMs, null);
  }
});

test('the first opening adds only due stocks with one actual observation and no future prices', () => {
  const current = market();
  const original = structuredClone(current);
  assert.equal(applyDueCatalogListings(current, start - 1).market, current);
  assert.equal(catalogScheduleState(current, start - 1).nextListingAtMs, start);
  const result = applyDueCatalogListings(current, start);
  const expected = catalog.filter(entry => entry.listingSession === 1);
  assert.equal(expected.length, 11);
  assert.deepEqual(result.addedIds, expected.map(entry => entry.id));
  assert.deepEqual(current, original, 'The original market must not be mutated');
  assert.equal(result.market.revision, current.revision, 'Revision belongs to the calling transaction');
  assert.equal(result.market.updatedAtMs, current.updatedAtMs);
  for (const stock of result.market.stocks) {
    assert.deepEqual(normalizeSettings(stock.settings), stock.settings);
    assert.equal(stock.settings.automatic, true);
    assert.equal(stock.settings.tradingStatus, 'ACTIVE');
    assert.deepEqual(stock.history, [{ atMs: start, price: stock.settings.initialPrice }]);
    assert.deepEqual(stock.priceModel, { version: 1, anchorAtMs: start, anchorPrice: stock.settings.initialPrice });
    assert.equal(stock.nextTickAtMs, start + HOUR / 6);
    assert.equal(stock.listedAtMs, start);
    assert.equal(stock.updatedAtMs, start);
    assert.equal(stock.dayKey, '2026-11-16');
    assert.equal(stock.haltedUntilMs, 0);
  }
  const state = catalogScheduleState(result.market, start);
  assert.deepEqual(state, { plan: plan(), totalCount: 100, listedCount: 11,
    pendingCount: 89, dueCount: 0, nextListingAtMs: start + HOUR });
  assert.equal(applyDueCatalogListings(result.market, start + HOUR / 2).market, result.market);
  const next = applyDueCatalogListings(result.market, start + HOUR);
  assert.deepEqual(next.addedIds, catalog.filter(entry => entry.listingSession === 2).map(entry => entry.id));
});

test('retries, renamed matching IDs and manually registered matching names cannot duplicate or overwrite stocks', () => {
  const initial = applyDueCatalogListings(market(), start).market;
  const sameId = { ...initial.stocks[0], settings: { ...initial.stocks[0].settings, name: '교사가 바꾼 이름', automatic: false } };
  const sameName = { ...initial.stocks[1], id: 'stock_ffffffffffffffffffffffff',
    price: 321, history: [{ atMs: start - 1000, price: 321 }],
    settings: { ...initial.stocks[1].settings, issuedShares: 200_000 } };
  const custom = { ...initial.stocks[2], id: 'stock_eeeeeeeeeeeeeeeeeeeeeeee',
    settings: { ...initial.stocks[2].settings, name: '교사의 독립 종목' } };
  const current = market({ stocks: [sameId, sameName, custom] });
  const result = applyDueCatalogListings(current, start);
  assert.equal(result.addedIds.length, 9);
  assert.equal(result.market.stocks[0], sameId);
  assert.equal(result.market.stocks[1], sameName);
  assert.equal(result.market.stocks[2], custom);
  assert.equal(result.market.stocks.filter(stock => stock.settings.name === sameName.settings.name).length, 1);
  assert.equal(catalogScheduleState(result.market, start).listedCount, 11);
  for (let retry = 0; retry < 8; retry++) {
    const repeat = applyDueCatalogListings(result.market, start);
    assert.equal(repeat.market, result.market);
    assert.deepEqual(repeat.addedIds, []);
  }
});
test('planned stocks receive a repeatable semester-specific draw when they first list', () => {
  const original = market({ priceSeed: 'c'.repeat(64) });
  const all = applyDueCatalogListings(original, start + 42 * DAY).market.stocks;
  const opened = applyDueCatalogListings(original, start).market;
  const catchUp = applyDueCatalogListings(opened, start + 42 * DAY).market.stocks;
  const prices = stocks => Object.fromEntries(stocks.map(stock => [stock.id, stock.price]));
  assert.deepEqual(prices(all), prices(catchUp));
  assert(new Set(all.map(stock => stock.price)).size > 40);
  for (const stock of all) {
    assert(Number.isInteger(stock.price) && stock.price >= 100 && stock.price <= 500);
    assert.equal(stock.settings.initialPrice, stock.price); assert.equal(stock.dayOpenPrice, stock.price);
    assert.equal(stock.priceModel.anchorPrice, stock.price); assert.equal(stock.history[0].price, stock.price);
  }
  const other = applyDueCatalogListings({ ...original, semesterId: '2027-1' }, start + 42 * DAY).market.stocks;
  assert.notDeepEqual(prices(all), prices(other));
  const values = new Set(Array.from({ length: 5000 }, (_, id) => drawListingPrice(original.priceSeed, original.semesterId, String(id))));
  assert(values.has(100) && values.has(500));
});

test('closed, unpublished and halted markets defer listings and catch up at the actual reopened time', () => {
  for (const current of [market({ studentOpen: false }), market({ rules: normalizeWisStockMarketRules({ halted: true }) })]) {
    assert.equal(applyDueCatalogListings(current, start).market, current);
    assert.equal(catalogScheduleState(current, start).nextListingAtMs, null);
  }
  const close = start + 7 * HOUR;
  assert.equal(applyDueCatalogListings(market(), close).addedIds.length, 0);
  assert.equal(catalogScheduleState(market(), close).nextListingAtMs, start + DAY);
  const saturday = start + 5 * DAY;
  assert.equal(applyDueCatalogListings(market(), saturday).addedIds.length, 0);
  assert.equal(catalogScheduleState(market(), saturday).nextListingAtMs, start + 7 * DAY);
  const reopen = start + 7 * DAY + HOUR + 12_345;
  const result = applyDueCatalogListings(market(), reopen);
  assert.deepEqual(result.addedIds, catalog.filter(entry => dueAt(entry) <= reopen).map(entry => entry.id));
  for (const stock of result.market.stocks) {
    assert.deepEqual(stock.history, [{ atMs: reopen, price: stock.settings.initialPrice }]);
    assert.equal(stock.listedAtMs, reopen);
    assert.equal(stock.priceModel.anchorAtMs, reopen);
    assert.equal(stock.nextTickAtMs, start + 7 * DAY + HOUR + HOUR / 6);
  }
});

test('listing uses current trading days and minute boundaries, independently of automatic price updates', () => {
  const rules = normalizeWisStockMarketRules({ tradingDays: [2, 4], openMinuteKst: 615,
    closeMinuteKst: 645, automaticPrices: false });
  const current = market({ rules });
  const open = start + DAY + 75 * 60_000;
  assert.equal(applyDueCatalogListings(current, start).market, current);
  assert.equal(catalogScheduleState(current, start).nextListingAtMs, open);
  assert.equal(applyDueCatalogListings(current, open - 1).addedIds.length, 0);
  const active = applyDueCatalogListings(current, open);
  assert(active.addedIds.length > 0);
  assert.equal(applyDueCatalogListings(current, open + 30 * 60_000).addedIds.length, 0);
  assert.equal(catalogScheduleState(current, open + 30 * 60_000).nextListingAtMs, open + 2 * DAY);
});

test('all 100 listings fit the existing history reservation and retain past plan exits as active stocks', () => {
  const atMs = start + 42 * DAY;
  const result = applyDueCatalogListings(market(), atMs);
  assert.equal(result.addedIds.length, 100);
  assert.equal(catalogScheduleState(result.market, atMs).nextListingAtMs, null);
  assert.equal(catalogScheduleState(result.market, atMs).pendingCount, 0);
  const scope = { year: '2026', semester: '2' };
  const bytes = reservedMarketBytes(result.market, scope);
  const legacy = { ...result.market, stocks: result.market.stocks.map(({ listedAtMs, ...stock }) => stock) };
  assert.equal(bytes - reservedMarketBytes(legacy, scope), 100 * (Buffer.byteLength('listedAtMs') + 1 + 8));
  assert(bytes < MAX_MARKET_BYTES);
  for (const stock of result.market.stocks) {
    assert.equal(stock.settings.tradingStatus, 'ACTIVE', 'Exits and mergers are planning-only in this patch');
    assert.equal(stock.history.length, 1);
    assert.equal(stock.history[0].atMs, atMs);
  }
});

test('catalog exit metadata validates immutable canonical dates and never shortens the planned lifetime', () => {
  const { catalogExitAtMs } = require('../wisStockCatalogTimeline');
  const entry = catalog.find(item => item.name === '비파메탈');
  const original = catalogExitAtMs(entry, plan());
  const value = { ...plan(), exitsEnabledAtMs: start + 7 * DAY, exitOverrides: { [entry.id]: original + 4 * DAY } };
  assert.deepEqual(normalizeCatalogPlan(value), value);
  for (const patch of [
    { exitsEnabledAtMs: 0 }, { exitsEnabledAtMs: null }, { exitOverrides: null },
    { exitOverrides: { invalid: original + DAY } },
    { exitOverrides: { [entry.id]: original - HOUR } },
    { exitOverrides: { [entry.id]: original + 1 } },
    { exitOverrides: { [catalog.find(item => item.exitKind === 'survive').id]: original + DAY } },
  ]) assert.throws(() => normalizeCatalogPlan({ ...value, ...patch }));
});

test('due exits use the shared override boundary, preserve histories and keep custom same-name stocks active', () => {
  const { applyDueCatalogExits } = require('../wisStockCatalogSchedule');
  const { catalogExitAtMs } = require('../wisStockCatalogTimeline');
  const entry = catalog.find(item => item.name === '비파메탈');
  const original = catalogExitAtMs(entry, plan()), deferred = original + 4 * DAY;
  const listed = applyDueCatalogListings(market(), start + 7 * DAY).market;
  const source = listed.stocks.find(stock => stock.id === entry.id);
  const custom = { ...source, id: 'stock_ffffffffffffffffffffffff' };
  const current = { ...listed, stocks: [source, custom], catalogPlan: { ...plan(), exitsEnabledAtMs: start + 7 * DAY,
    exitOverrides: { [entry.id]: deferred } } };
  assert.equal(applyDueCatalogExits(current, deferred - 1).market, current);
  const result = applyDueCatalogExits(current, deferred);
  assert.equal(result.exited.length, 1);
  assert.equal(result.market.stocks[0].settings.tradingStatus, 'GRADUATED');
  assert.deepEqual(result.market.stocks[0].history, source.history);
  assert.equal(result.market.stocks[1], custom);
  assert.equal(applyDueCatalogExits(result.market, deferred).market, result.market);
  for (const blocked of [{ ...current, studentOpen: false }, { ...current, rules: { ...current.rules, halted: true } }])
    assert.equal(applyDueCatalogExits(blocked, deferred).market, blocked);
});
