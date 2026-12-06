export type WisStockCandleInterval = "hour" | "day" | "week";
export interface WisStockCandle {
  startAtMs: number;
  endAtMs: number;
  firstAtMs: number;
  lastAtMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  observations: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KST = 9 * HOUR;
const MAX_DATE = 8_640_000_000_000_000;
export const WIS_STOCK_CANDLE_INTERVALS = [
  { key: "hour", label: "시간봉", duration: HOUR },
  { key: "day", label: "일봉", duration: DAY },
  { key: "week", label: "주봉", duration: 7 * DAY },
] as const;

/** Aggregate only sanitized observations; never carry prices into empty periods. */
export function buildWisStockCandles(
  points: readonly { atMs: number; price: number }[],
  interval: WisStockCandleInterval,
): WisStockCandle[] {
  const duration = WIS_STOCK_CANDLE_INTERVALS.find(
    (item) => item.key === interval,
  )!.duration;
  // Korean weeks start on Monday. Unix epoch's local calendar date is Thursday.
  const weekOffset = interval === "week" ? 3 * DAY : 0;
  const candles = new Map<number, WisStockCandle>();
  for (const point of points) {
    const startAtMs =
      Math.floor((point.atMs + KST + weekOffset) / duration) * duration -
      KST -
      weekOffset;
    const current = candles.get(startAtMs);
    if (!current) {
      candles.set(startAtMs, {
        startAtMs,
        endAtMs: Math.min(MAX_DATE, startAtMs + duration),
        firstAtMs: point.atMs,
        lastAtMs: point.atMs,
        open: point.price,
        high: point.price,
        low: point.price,
        close: point.price,
        observations: 1,
      });
      continue;
    }
    current.high = Math.max(current.high, point.price);
    current.low = Math.min(current.low, point.price);
    current.observations += 1;
    if (point.atMs < current.firstAtMs) {
      current.firstAtMs = point.atMs;
      current.open = point.price;
    }
    if (point.atMs >= current.lastAtMs) {
      current.lastAtMs = point.atMs;
      current.close = point.price;
    }
  }
  return [...candles.values()].sort((a, b) => a.startAtMs - b.startAtMs);
}

const WEEK = 7 * DAY;
// Same Monday-start KST week as buildWisStockCandles.
const weekStart = (atMs: number) =>
  Math.floor((atMs + KST + 3 * DAY) / WEEK) * WEEK - KST - 3 * DAY;

/**
 * Archived complete days come first; live candles fill only the days after
 * the last archived one, so a day is never counted from both sources.
 */
export function mergeWisStockDailyCandles(
  archived: readonly WisStockCandle[],
  live: readonly WisStockCandle[],
): WisStockCandle[] {
  const lastArchived = archived.at(-1)?.startAtMs ?? -Infinity;
  return [
    ...archived,
    ...live.filter((candle) => candle.startAtMs > lastArchived),
  ];
}

/** Monday-start weekly candles from daily candles; empty weeks stay empty. */
export function weeklyWisStockCandles(
  daily: readonly WisStockCandle[],
): WisStockCandle[] {
  const weeks = new Map<number, WisStockCandle>();
  for (const day of [...daily].sort((a, b) => a.startAtMs - b.startAtMs)) {
    const startAtMs = weekStart(day.startAtMs);
    const current = weeks.get(startAtMs);
    if (!current) {
      weeks.set(startAtMs, {
        ...day,
        startAtMs,
        endAtMs: Math.min(MAX_DATE, startAtMs + WEEK),
      });
      continue;
    }
    current.high = Math.max(current.high, day.high);
    current.low = Math.min(current.low, day.low);
    current.observations += day.observations;
    if (day.firstAtMs < current.firstAtMs) {
      current.firstAtMs = day.firstAtMs;
      current.open = day.open;
    }
    if (day.lastAtMs >= current.lastAtMs) {
      current.lastAtMs = day.lastAtMs;
      current.close = day.close;
    }
  }
  return [...weeks.values()].sort((a, b) => a.startAtMs - b.startAtMs);
}

/** Validated daily candles of a server-written archive document. */
export function parseWisStockCandleArchive(
  raw: unknown,
  expected: { semesterId: string; venue: string; seriesId: string },
): WisStockCandle[] {
  const value = raw as {
    schemaVersion?: unknown;
    semesterId?: unknown;
    venue?: unknown;
    seriesId?: unknown;
    candles?: unknown;
  } | null;
  if (
    !value ||
    value.schemaVersion !== 1 ||
    value.semesterId !== expected.semesterId ||
    value.venue !== expected.venue ||
    value.seriesId !== expected.seriesId ||
    !Array.isArray(value.candles)
  )
    return [];
  const days = new Map<number, WisStockCandle>();
  for (const item of value.candles as Record<string, unknown>[]) {
    const { startAtMs, firstAtMs, lastAtMs, open, high, low, close } =
      item || {};
    const prices = [open, high, low, close];
    if (
      !Number.isSafeInteger(startAtMs) ||
      !Number.isSafeInteger(firstAtMs) ||
      !Number.isSafeInteger(lastAtMs) ||
      !Number.isSafeInteger(item.observations) ||
      (item.observations as number) < 1 ||
      !prices.every(
        (price) =>
          typeof price === "number" && Number.isFinite(price) && price > 0,
      )
    )
      continue;
    const start = startAtMs as number;
    const candle: WisStockCandle = {
      startAtMs: start,
      endAtMs: Math.min(MAX_DATE, start + DAY),
      firstAtMs: firstAtMs as number,
      lastAtMs: lastAtMs as number,
      open: open as number,
      high: high as number,
      low: low as number,
      close: close as number,
      observations: item.observations as number,
    };
    if (
      candle.firstAtMs < start ||
      candle.lastAtMs < candle.firstAtMs ||
      candle.lastAtMs >= candle.endAtMs ||
      candle.low > Math.min(candle.open, candle.close) ||
      candle.high < Math.max(candle.open, candle.close)
    )
      continue;
    days.set(start, candle);
  }
  return [...days.values()].sort((a, b) => a.startAtMs - b.startAtMs);
}
