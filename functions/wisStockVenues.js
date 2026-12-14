'use strict';

const { domesticSchedule, overseasSchedule, OVERSEAS_OPEN_MINUTE_KST, OVERSEAS_CLOSE_MINUTE_KST } = require('./wisStockCatalogSchedule');

// Each venue is a separate set of canonical documents. The domestic values are
// the original literals, so its paths, triggers and receipts are unchanged.
// The overseas venue quotes in 유스: its student accounts hold only 유스, are
// funded by the daily exchange, and never touch the general Wis wallet.
const DOMESTIC = Object.freeze({
  id: 'DOMESTIC', unit: '위스', label: '국내',
  marketDoc: 'current', publicMarketDoc: 'market', publicStatusDoc: 'current',
  receipts: 'wis_stock_receipts', graduations: 'wis_stock_graduations',
  graduationReceipts: 'wis_stock_graduation_receipts',
  accounts: 'wis_stock_accounts', orders: 'wis_stock_orders', supplies: 'wis_stock_supplies', history: 'wis_stock_history',
  taskFunction: 'settleWisStockOrderTask', schedule: domesticSchedule,
  historyTrend: false, specialSessions: true, forecast: true,
  board: true, displayTrades: true, displayDoc: 'market', transfers: true, bonus: true, enrollmentSync: true,
  publishUpcoming: false,
  // Teacher instruction (2026-12-14): domestic prices move every five minutes.
  // The model keeps its ten-minute calibration; each tick applies half a step.
  priceIntervalMs: 5 * 60_000,
  // The Wis<->유스 exchange fee lives on this market and its public status.
  exchangeFee: true,
});
const OVERSEAS = Object.freeze({
  id: 'OVERSEAS', unit: '어스', label: '해외',
  marketDoc: 'overseas', publicMarketDoc: 'overseas_market', publicStatusDoc: 'overseas_current',
  receipts: 'wis_stock_overseas_receipts', graduations: 'wis_stock_overseas_graduations',
  graduationReceipts: 'wis_stock_overseas_graduation_receipts',
  accounts: 'wis_stock_overseas_accounts', orders: 'wis_stock_overseas_orders', supplies: 'wis_stock_overseas_supplies',
  history: 'wis_stock_overseas_history',
  taskFunction: 'settleWisStockOverseasOrderTask', schedule: overseasSchedule,
  historyTrend: true, specialSessions: false, forecast: false,
  board: false, displayTrades: true, displayDoc: null, transfers: false, bonus: false, enrollmentSync: false,
  // The teacher display lists overseas fills apart from the domestic feed.
  displayTradesCollection: 'wis_stock_overseas_display_trades',
  // Listing times stay server-side so students cannot time exchanges to them
  // (teacher instruction, 2026-12-10). The public document lists no upcoming.
  publishUpcoming: false,
  priceIntervalMs: 10 * 60_000,
  exchangeFee: false,
  // A 유스 account starts small, so the domestic 500-Wis cash floor would block
  // every first purchase. Trading hours keep a time difference (KST 16:00-23:00).
  // All other limits copy the domestic market at launch.
  ruleOverrides: Object.freeze({ minimumCashReserve: 0,
    openMinuteKst: OVERSEAS_OPEN_MINUTE_KST, closeMinuteKst: OVERSEAS_CLOSE_MINUTE_KST }),
});
const WIS_STOCK_VENUES = Object.freeze({ DOMESTIC, OVERSEAS });

module.exports = { DOMESTIC, OVERSEAS, WIS_STOCK_VENUES };
