'use strict';

// 위스피 대회 집계. 대회 시간 안에 접수된 국내 주식 주문의 체결만으로 학생별
// 순이익과 수익률을 만들고, 학급 안에서 두 값을 0~100점으로 바꿔 비율대로
// 더한 점수로 순위를 매긴다.
//
// - 주문 가격은 접수 때 정해지고 체결은 5~60초 뒤에 된다. 그래서 체결 시각이
//   아니라 접수 시각이 대회 시간 안인 주문을 센다. 졸업 자동 정산처럼 접수
//   기록이 없는 체결은 체결 시각으로 판단한다.
// - 대회 중에 산 주식은 산 값(매수 수수료 포함)이 원가다.
// - 대회 전부터 가진 주식을 대회 중에 팔면 대회 시작 시각 가격을 원가로 본다.
//   대회 전에 오른 몫은 대회 성적에 넣지 않는다.
// - 대회가 끝날 때 남아 있는 대회 중 매수분은 종료 시각 시세로 판다고 보고
//   매도 수수료를 뺀 값으로 평가한다. 판 학생과 들고 있는 학생이 같은 조건이다.
// - 수익률의 분모는 대회 중 한꺼번에 가장 많이 들어가 있던 원가(최대 투입
//   원금)다. 같은 돈으로 여러 번 사고판 학생이 불리해지지 않는다.

const safeInt = (value, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(value) && value >= min && value <= max;

/** One fill from `wis_stock_history` (`kind == 'ORDER_FILLED'`), or null when malformed. */
function contestFill(entry) {
  if (!entry || entry.kind !== 'ORDER_FILLED' || typeof entry.stockId !== 'string' || !/^stock_[a-f0-9]{24}$/.test(entry.stockId)
    || !['BUY', 'SELL'].includes(entry.side) || !safeInt(entry.quantity, 1) || !safeInt(entry.unitPrice, 1)
    || !safeInt(entry.stockCashDelta) || !safeInt(entry.sequence, 0) || !safeInt(entry.atMs, 0)) return null;
  // BUY spends price plus fee; SELL receives price minus fee.
  if (entry.side === 'BUY' ? entry.stockCashDelta > 0 : entry.stockCashDelta < 0) return null;
  return {
    stockId: entry.stockId, side: entry.side, quantity: entry.quantity, unitPrice: entry.unitPrice,
    cash: Math.abs(entry.stockCashDelta), sequence: entry.sequence, atMs: entry.atMs,
    orderId: typeof entry.orderId === 'string' ? entry.orderId : '',
    automatic: typeof entry.automaticSettlement === 'string' && entry.automaticSettlement !== '',
  };
}

/**
 * The contest fills among one account's history entries: fills of orders accepted
 * in [fromMs, toMs], plus automatic settlements that happened in that window.
 */
function contestWindowFills(entries, fromMs, toMs) {
  const inside = atMs => safeInt(atMs, 0) && atMs >= fromMs && atMs <= toMs;
  const accepted = new Set(entries.filter(entry => entry?.kind === 'ORDER_ACCEPTED' && typeof entry.orderId === 'string'
    && entry.orderId !== '' && inside(entry.atMs)).map(entry => entry.orderId));
  return entries.map(contestFill).filter(fill => fill && (fill.automatic ? inside(fill.atMs) : accepted.has(fill.orderId)));
}

/** Fee the market charges on a sale: rounded up, like the order quote. */
const sellFee = (gross, bps) => (bps > 0 ? Math.ceil((gross * bps) / 10000) : 0);

/**
 * @param fills contestFill() results of one student inside the contest window
 * @param startPrices stockId -> price at the contest start
 * @param endPrices stockId -> price at the contest end
 * @param sellFeeBps market sale fee, used to value shares still held at the end
 */
function contestPerformance(fills, startPrices, endPrices, sellFeeBps = 0) {
  const ordered = [...fills].sort((a, b) => a.sequence - b.sequence || a.atMs - b.atMs);
  const positions = new Map();
  let openCost = 0, peak = 0, realized = 0, tradeCount = 0, volume = 0;
  for (const fill of ordered) {
    const position = positions.get(fill.stockId) || { quantity: 0, cost: 0, lastPrice: fill.unitPrice };
    position.lastPrice = fill.unitPrice;
    if (!fill.automatic) tradeCount++;
    volume += fill.quantity * fill.unitPrice;
    if (fill.side === 'BUY') {
      position.quantity += fill.quantity;
      position.cost += fill.cash;
      openCost += fill.cash;
      peak = Math.max(peak, openCost);
    } else {
      const before = openCost;
      const fromContest = Math.min(fill.quantity, position.quantity);
      const fromEarlier = fill.quantity - fromContest;
      const contestCash = fromEarlier === 0 ? fill.cash : Math.floor(fill.cash * fromContest / fill.quantity);
      if (fromContest > 0) {
        const removed = fromContest === position.quantity ? position.cost : Math.floor(position.cost * fromContest / position.quantity);
        realized += contestCash - removed;
        position.quantity -= fromContest;
        position.cost -= removed;
        openCost -= removed;
      }
      if (fromEarlier > 0) {
        const startPrice = safeInt(startPrices[fill.stockId], 1) ? startPrices[fill.stockId] : fill.unitPrice;
        const earlierCost = startPrice * fromEarlier;
        realized += fill.cash - contestCash - earlierCost;
        peak = Math.max(peak, before + earlierCost);
      }
    }
    positions.set(fill.stockId, position);
  }
  let unrealized = 0;
  const heldStockIds = [];
  for (const [stockId, position] of positions) {
    if (position.quantity <= 0) continue;
    heldStockIds.push(stockId);
    const price = safeInt(endPrices[stockId], 1) ? endPrices[stockId] : position.lastPrice;
    const gross = position.quantity * price;
    unrealized += gross - sellFee(gross, sellFeeBps) - position.cost;
  }
  const netProfit = realized + unrealized;
  return {
    netProfit, realized, unrealized, capital: peak, tradeCount, volume, heldStockIds,
    // Basis points: 1234 means +12.34%.
    returnBps: peak > 0 ? Math.round(netProfit * 10000 / peak) : 0,
  };
}

const normalized = (value, min, max) => (max === min ? 100 : ((value - min) / (max - min)) * 100);
const numberOrder = value => {
  const number = Number.parseInt(String(value || ''), 10);
  return Number.isSafeInteger(number) ? number : Number.MAX_SAFE_INTEGER;
};

/**
 * Ranks participants. `profitWeight` is the 순이익 share in percent; 수익률 gets
 * the rest. Scores are stored in hundredths (7850 = 78.50점).
 */
function rankWisStockContest(rows, profitWeight) {
  if (!rows.length) return [];
  const profits = rows.map(row => row.netProfit), returns = rows.map(row => row.returnBps);
  const [minProfit, maxProfit, minReturn, maxReturn] = [Math.min(...profits), Math.max(...profits), Math.min(...returns), Math.max(...returns)];
  const scored = rows.map(row => {
    const profitScore = normalized(row.netProfit, minProfit, maxProfit);
    const returnScore = normalized(row.returnBps, minReturn, maxReturn);
    return { ...row, profitScore: Math.round(profitScore * 100), returnScore: Math.round(returnScore * 100),
      score: Math.round(profitScore * profitWeight + returnScore * (100 - profitWeight)) };
  });
  scored.sort((a, b) => b.score - a.score || b.netProfit - a.netProfit || b.returnBps - a.returnBps
    || numberOrder(a.studentNumber) - numberOrder(b.studentNumber) || String(a.displayName).localeCompare(String(b.displayName), 'ko'));
  let rank = 0;
  return scored.map((row, index) => {
    const previous = scored[index - 1];
    if (!previous || previous.score !== row.score || previous.netProfit !== row.netProfit || previous.returnBps !== row.returnBps) rank = index + 1;
    return { ...row, rank };
  });
}

/**
 * The last quote at or before `atMs`. Undefined when the kept quotes (about 120)
 * no longer reach back that far: a wrong price must not be stored silently.
 */
function priceAt(stock, atMs) {
  const history = Array.isArray(stock?.history) ? stock.history.filter(point => safeInt(point?.atMs, 0) && safeInt(point?.price, 1)) : [];
  const older = history.filter(point => point.atMs <= atMs);
  const latest = older.length ? older.reduce((last, point) => (point.atMs >= last.atMs ? point : last)) : null;
  // The current quote is newer than every kept point once the price has moved.
  if (safeInt(stock?.updatedAtMs, 0) && stock.updatedAtMs <= atMs && safeInt(stock.price, 1)
    && (!latest || stock.updatedAtMs >= latest.atMs)) return stock.price;
  return latest ? latest.price : undefined;
}

module.exports = { contestFill, contestWindowFills, contestPerformance, rankWisStockContest, priceAt, sellFee };
