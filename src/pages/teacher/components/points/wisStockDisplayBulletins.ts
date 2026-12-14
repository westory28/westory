import {
  WIS_STOCK_PRICE_INTERVAL_MS,
  wisStockPriceSlot,
} from "../../../../../functions/wisStockMarketRules.mjs";
import type {
  ExchangeMarket,
  ExchangeQuote,
} from "../../../../lib/wisStockExchangeDisplayClient";

export type BulletinQuote = ExchangeQuote & { comparedToReceived?: boolean };
export type BulletinMarket = Omit<ExchangeMarket, "stocks"> & {
  stocks: BulletinQuote[];
};
type Item = { id: string; name: string; atMs: number };
export type StockBulletinItem = Item &
  (
    | { kind: "listing"; price: number; hasListingPrice: boolean }
    | { kind: "exit"; exit: "delist" | "merge" | "close"; price: number }
    | { kind: "previous" | "received"; percent: number }
  );
export type StockBulletin = {
  id: number;
  before: StockBulletinItem[];
  stocks: StockBulletinItem[];
  /** When the shown items stop being news (speech ends by then too). */
  expiresAtMs: number;
};
/** Each market's quote interval (functions/wisStockVenues.js priceIntervalMs):
 * domestic prices move every five minutes since 2026-12-14, overseas every ten. */
export const WIS_STOCK_DISPLAY_TICK_MS = {
  DOMESTIC: 5 * 60_000,
  OVERSEAS: 10 * 60_000,
} as const;
const KST_OFFSET_MS = 9 * 3_600_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// A display computer whose clock runs a little slow must not miss an event.
const CLOCK_SKEW_MS = 120_000;
// Teacher instruction (2026-12-14): a listing is announced only at the top of
// each hour of its day, not with every quote. Catalog listings happen on the
// hour, so the first five minutes of an hour carry that hour's notices.
const LISTING_WINDOW_MS = 5 * 60_000;
// The hourly wake-up waits a moment for the hour's own quote, which brings that
// hour's new listings first.
const WAKE_DELAY_MS = 10_000;
// A price move flashes briefly; a delisting or merger stays readable.
const BULLETIN_MS = 3_000;
const EXIT_BULLETIN_MS = 10_000;
// Teacher instruction (2026-12-14): a bulletin's chime and speech play to the
// end. The next bulletin (and the popup's close) waits for them, then a pause.
const AUDIO_GAP_MS = 1_000;
// An engine that never reports the end of its speech cannot hold the board.
const AUDIO_HOLD_LIMIT_MS = 15_000;
const kstDayEnd = (atMs: number) =>
  (Math.floor((atMs + KST_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - KST_OFFSET_MS;
// KST is a whole number of hours ahead, so UTC hours are KST hours too.
const hourStart = (atMs: number) => Math.floor(atMs / HOUR_MS) * HOUR_MS;
/** Whether `now` is in an hour's listing notice window (its first minutes). */
export function isListingAnnouncementTime(now: number) {
  return now - hourStart(now) < LISTING_WINDOW_MS;
}
/** When an item shown at `now` stops being news: a price move at the next quote
 * of its market, a trading end with its day, a listing with the hour's notice
 * window (and never after its day). */
export function stockBulletinExpiresAt(
  item: Pick<StockBulletinItem, "kind" | "atMs">,
  now = item.atMs,
  tickMs: number = WIS_STOCK_PRICE_INTERVAL_MS,
) {
  if (item.kind === "exit") return kstDayEnd(item.atMs);
  if (item.kind === "listing")
    return Math.min(
      kstDayEnd(item.atMs),
      hourStart(Math.max(now, item.atMs)) + LISTING_WINDOW_MS,
    );
  return (Math.floor(item.atMs / tickMs) + 1) * tickMs;
}
export function isWisStockBreakingMove(price: number, previousPrice: number) {
  return (
    previousPrice > 0 && Math.abs(price - previousPrice) * 10 >= previousPrice
  );
}

function eligibleItems(
  market: BulletinMarket,
  now: number,
  tickMs: number,
  inSession: (atMs: number) => boolean,
): StockBulletinItem[] {
  const exits: StockBulletinItem[] = [];
  const listings: StockBulletinItem[] = [];
  const movements: Extract<StockBulletinItem, { percent: number }>[] = [];
  const current = (
    kind: StockBulletinItem["kind"],
    time: number | undefined,
  ): time is number =>
    time !== undefined &&
    Number.isFinite(time) &&
    time > 0 &&
    time <= now + CLOCK_SKEW_MS &&
    (kind !== "listing" ||
      (isListingAnnouncementTime(now) && inSession(now))) &&
    now < stockBulletinExpiresAt({ kind, atMs: time }, now, tickMs);
  for (const stock of market.stocks) {
    const { id, name, price, listedAtMs, priceAtMs, previousPrice } = stock;
    if (stock.exitKind && current("exit", stock.exitedAtMs)) {
      exits.push({
        kind: "exit",
        id,
        name,
        atMs: stock.exitedAtMs,
        exit: stock.exitKind,
        price,
      });
      // A closed stock has no further listing or price news.
      continue;
    }
    if (current("listing", listedAtMs)) {
      listings.push({
        kind: "listing",
        id,
        name,
        atMs: listedAtMs,
        price: stock.listingPrice ?? price,
        hasListingPrice: stock.listingPrice !== undefined,
      });
    }
    // A document refresh or yesterday's close does not establish when a price
    // moved. Only an observed tick can create a time-limited breaking headline.
    if (
      current("previous", priceAtMs) &&
      previousPrice &&
      isWisStockBreakingMove(price, previousPrice)
    ) {
      movements.push({
        kind: stock.comparedToReceived ? "received" : "previous",
        id,
        name,
        atMs: priceAtMs,
        percent: ((price - previousPrice) / previousPrice) * 100,
      });
    }
  }
  exits.sort((a, b) => b.atMs - a.atMs);
  listings.sort((a, b) => b.atMs - a.atMs);
  movements.sort((a, b) => Math.abs(b.percent) - Math.abs(a.percent));
  return [...exits, ...listings, ...movements];
}

// Each confirmed event is announced once: a price move within its market's
// quote interval, and a listing once in each hour's first minutes of its day. A
// delisting or merger is announced again in every later ten-minute interval of
// its day, so a board that was not being watched still shows it. `shown` may
// outlive one rotation (the display keeps one per market), so a board that
// restarts its subscription does not repeat what it already announced.
// Hourly listing notices fall within the market's trading hours (`inSession`).
// When `sounds()` says a new bulletin will play its chime or speech, the board
// keeps it until `release(bulletin)` reports the sound finished, then pauses.
export function createStockBulletinRotation(
  publish: (value: StockBulletin | null) => void,
  {
    tickMs = WIS_STOCK_PRICE_INTERVAL_MS,
    shown = new Set<string>(),
    inSession = () => true,
    sounds = () => false,
  }: {
    tickMs?: number;
    shown?: Set<string>;
    inSession?: (atMs: number) => boolean;
    sounds?: () => boolean;
  } = {},
) {
  let market: BulletinMarket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  let page: StockBulletinItem[] = [];
  // kind:id:atMs, plus the ten-minute slot for a trading end and the hour for
  // a listing.
  const key = (item: StockBulletinItem, now: number) =>
    `${item.kind}:${item.id}:${item.atMs}` +
    (item.kind === "exit"
      ? `:${wisStockPriceSlot(now)}`
      : item.kind === "listing"
        ? `:h${Math.floor(now / HOUR_MS)}`
        : "");
  const expiresAt = (item: StockBulletinItem, now: number) =>
    stockBulletinExpiresAt(item, now, tickMs);
  const eligible = (value: BulletinMarket, now: number) =>
    eligibleItems(value, now, tickMs, inSession);
  // Set while nothing is shown and the board only waits for the next hour.
  let waiting = false;
  // The notice on screen. A listing or trading end pushed off before its time
  // (by a new event or a reconnect) is shown again later in its hour or slot.
  let showing: {
    key: string;
    until: number;
    again: boolean;
    exit: boolean;
  } | null = null;
  const reshowCut = (now: number) => {
    if (showing?.again && now < showing.until) shown.delete(showing.key);
    showing = null;
  };
  // The bulletin whose sound is still playing (or pausing after it), and the
  // priorities of a change that waits for it.
  let held: { value: StockBulletin; released: boolean } | null = null;
  let holdTimer: ReturnType<typeof setTimeout> | undefined;
  let due: Set<string> | null = null;
  const dropHold = () => {
    clearTimeout(holdTimer);
    holdTimer = undefined;
    held = null;
    due = null;
  };
  // A change that waited for the sound follows it; a trading end still stays
  // readable for its full ten seconds first.
  const endHold = () => {
    const next = due;
    dropHold();
    if (!next) return;
    const wait = showing?.exit ? showing.until - Date.now() : 0;
    if (wait > 0) {
      clearTimeout(timer);
      timer = setTimeout(() => show(next), wait);
    } else show(next);
  };

  function show(priority = new Set<string>()) {
    clearTimeout(timer);
    timer = undefined;
    waiting = false;
    if (!market || market.halted || document.hidden) {
      dropHold();
      page = [];
      publish(null);
      return;
    }
    if (held) {
      due = new Set([...(due ?? []), ...priority]);
      return;
    }
    const now = Date.now();
    const items = eligible(market, now);
    const activeKeys = new Set(items.map((item) => key(item, now)));
    for (const eventKey of shown.keys())
      if (!activeKeys.has(eventKey)) shown.delete(eventKey);
    const available = items
      .filter((item) => !shown.has(key(item, now)))
      .sort(
        (a, b) =>
          Number(priority.has(`${b.kind}:${b.id}`)) -
          Number(priority.has(`${a.kind}:${a.id}`)),
      );
    const lead = available[0];
    if (lead) {
      const before = page.filter((item) => now < expiresAt(item, now));
      page = [lead];
      const leadKey = key(lead, now);
      shown.add(leadKey);
      const expiresAtMs = Math.min(...page.map((item) => expiresAt(item, now)));
      const value = { id: ++sequence, before, stocks: page, expiresAtMs };
      if (sounds()) {
        held = { value, released: false };
        holdTimer = setTimeout(endHold, AUDIO_HOLD_LIMIT_MS);
      }
      publish(value);
      const deadline = Math.min(
        now + (lead.kind === "exit" ? EXIT_BULLETIN_MS : BULLETIN_MS),
        expiresAtMs,
      );
      showing = {
        key: leadKey,
        until: deadline,
        again: lead.kind === "listing" || lead.kind === "exit",
        exit: lead.kind === "exit",
      };
      timer = setTimeout(() => show(priority), Math.max(0, deadline - now));
      return;
    }
    page = [];
    showing = null;
    publish(null);
    // Today's listings come back at the next hour even if no quote arrives then.
    const nextHour = hourStart(now) + HOUR_MS;
    if (
      inSession(nextHour) &&
      market.stocks.some(
        (stock) =>
          !stock.exitedAtMs &&
          stock.listedAtMs !== undefined &&
          stock.listedAtMs <= now + CLOCK_SKEW_MS &&
          nextHour < kstDayEnd(stock.listedAtMs),
      )
    ) {
      waiting = true;
      timer = setTimeout(() => show(), nextHour + WAKE_DELAY_MS - now);
    }
  }
  function clear() {
    clearTimeout(timer);
    timer = undefined;
    waiting = false;
    dropHold();
    page = [];
    // A reconnect announces the current quote's price moves again, not this
    // hour's listings or the trading ends already shown earlier in the day.
    const now = Date.now();
    reshowCut(now);
    for (const eventKey of shown) {
      const [kind, , atMs] = eventKey.split(":");
      if (
        kind === "listing" ||
        (kind === "exit" &&
          now >=
            (wisStockPriceSlot(Number(atMs)) + 1) * WIS_STOCK_PRICE_INTERVAL_MS)
      )
        continue;
      shown.delete(eventKey);
    }
    market = null;
    publish(null);
  }
  return {
    clear,
    /** The shown bulletin's chime and speech have finished. */
    release(value: StockBulletin) {
      if (!held || held.value !== value || held.released) return;
      held.released = true;
      clearTimeout(holdTimer);
      holdTimer = setTimeout(endHold, AUDIO_GAP_MS);
    },
    dismiss() {
      if (!market || page.length === 0) return;
      dropHold();
      const now = Date.now();
      for (const item of eligible(market, now)) shown.add(key(item, now));
      page = [];
      showing = null;
      show();
    },
    update(next: BulletinMarket, priority: Set<string>) {
      market = next;
      if (next.halted) {
        clear();
        return;
      }
      const now = Date.now();
      const hasNewPriority = eligible(next, now).some(
        (item) =>
          priority.has(`${item.kind}:${item.id}`) && !shown.has(key(item, now)),
      );
      // A held bulletin is not cut: the new event waits for its sound.
      if (hasNewPriority && !held) reshowCut(now);
      if (hasNewPriority || timer === undefined || waiting) show(priority);
    },
  };
}
