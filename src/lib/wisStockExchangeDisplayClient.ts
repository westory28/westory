import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { db } from "./firebase";
import {
  withWisStockViewer,
  wisStockViewError,
} from "./wisStockInvestmentBoardClient";
import { normalizeWisStockInvestmentBoardScope } from "../../functions/wisStockInvestmentBoard.mjs";
import {
  parseStudentWisStockMarket,
  parseStudentWisStockStatus,
} from "./studentWisStockPublic";
import type {
  StudentWisStockMarket,
  StudentWisStockStatus,
} from "./studentWisStockTypes";

export type ExchangeQuote = {
  id: string;
  name: string;
  price: number;
  previousClose: number | null;
  listedAtMs?: number;
  listingPrice?: number;
  previousPrice?: number;
  priceAtMs?: number;
  /** When trading ended: a scheduled delisting or merger, or a manual close. */
  exitedAtMs?: number;
  exitKind?: "delist" | "merge" | "close";
};
export type ExchangeMarket = {
  updatedAtMs: number;
  halted: boolean;
  index: { value: number; previousClose: number } | null;
  stocks: ExchangeQuote[];
};
export type ExchangeTrade = {
  id: string;
  atMs: number;
  displayName: string;
  stockName: string;
  side: "BUY" | "SELL";
  quantity: number;
  unitPrice: number;
};
export type ExchangeState =
  | { status: "loading" | "paused" | "offline" }
  | {
      status: "ready";
      market: ExchangeMarket | null;
      trades: ExchangeTrade[];
    }
  | { status: "error"; message: string };
/** Starts one board subscription; returns its stop function. */
export type ExchangeWatch = (
  next: (state: ExchangeState) => void,
) => () => void;

const price = (value: number) => Number.isFinite(value) && value > 0;
const positiveInt = (value: number) => Number.isSafeInteger(value) && value > 0;
const date = (at: number) =>
  Number.isSafeInteger(at) && at >= 0 && at <= 8.64e15;
const name = (value: string) =>
  typeof value === "string" && Boolean(value.trim());
function parseMarket(
  raw: ExchangeMarket & { schemaVersion: number; semesterId: string },
  semesterId: string,
) {
  if (
    raw.schemaVersion !== 1 ||
    raw.semesterId !== semesterId ||
    !date(raw.updatedAtMs) ||
    typeof raw.halted !== "boolean" ||
    (raw.index !== null &&
      (!price(raw.index?.value) || !price(raw.index?.previousClose))) ||
    !Array.isArray(raw.stocks) ||
    raw.stocks.length > 100 ||
    raw.stocks.some(
      (stock) =>
        !name(stock?.id) ||
        !name(stock.name) ||
        !positiveInt(stock.price) ||
        (stock.listedAtMs !== undefined && !date(stock.listedAtMs)) ||
        (stock.listingPrice !== undefined &&
          !positiveInt(stock.listingPrice)) ||
        (stock.previousPrice !== undefined &&
          !positiveInt(stock.previousPrice)) ||
        (stock.priceAtMs !== undefined && !date(stock.priceAtMs)) ||
        (stock.exitedAtMs !== undefined &&
          (!date(stock.exitedAtMs) ||
            !["delist", "merge", "close"].includes(stock.exitKind ?? ""))) ||
        (stock.previousClose !== null && !positiveInt(stock.previousClose)),
    )
  )
    throw new Error("invalid market");
  return raw;
}

/** The newest fills of one class (or all) from a server-written display feed.
 * `set(undefined)` while the snapshot is unconfirmed; a malformed fill fails. */
function watchDisplayTrades(
  feedPath: string,
  selected: string,
  semesterId: string,
  { current, fail }: { current: () => boolean; fail: (error: unknown) => void },
  set: (trades: ExchangeTrade[] | undefined) => void,
) {
  const feed = query(
    collection(db, feedPath),
    ...(selected ? [where("classKey", "==", selected)] : []),
    orderBy("atMs", "desc"),
    limit(20),
  );
  return onSnapshot(
    feed,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (!current()) return;
      try {
        set(
          snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites
            ? undefined
            : snapshot.docs.map((item) => {
                const data = item.data();
                if (
                  data.semesterId !== semesterId ||
                  (selected && data.classKey !== selected) ||
                  !date(data.atMs) ||
                  !name(data.displayName) ||
                  !name(data.stockName) ||
                  !["BUY", "SELL"].includes(data.side) ||
                  !positiveInt(data.quantity) ||
                  !positiveInt(data.unitPrice)
                )
                  throw new Error("invalid trade");
                return {
                  id: item.id,
                  atMs: data.atMs,
                  displayName: data.displayName,
                  stockName: data.stockName,
                  side: data.side,
                  quantity: data.quantity,
                  unitPrice: data.unitPrice,
                };
              }),
        );
      } catch (error) {
        fail(error);
      }
    },
    fail,
  );
}

/** "grade:classNumber" or "all" as the board scope and its feed class key. */
function boardScope(year: string, semester: string, classKey: string) {
  const [grade, classNumber] = classKey === "all" ? [] : classKey.split(":");
  const scope = normalizeWisStockInvestmentBoardScope({
    year,
    semester,
    grade,
    classNumber,
  });
  return {
    scope,
    selected: scope.grade ? scope.grade + "_" + scope.classNumber : "",
  };
}

export function watchWisStockExchange(
  year: string,
  semester: string,
  classKey: string,
  next: (state: ExchangeState) => void,
) {
  const { scope, selected } = boardScope(year, semester, classKey);
  const path = "years/" + scope.year + "/semesters/" + scope.semester;
  const pause = () =>
    next({
      status:
        navigator.onLine === false
          ? "offline"
          : document.hidden
            ? "paused"
            : "loading",
    });
  pause();
  return withWisStockViewer(
    ({ current, fail }) => {
      let market: ExchangeMarket | null | undefined;
      let trades: ExchangeTrade[] | undefined;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const emit = () => {
        if (market !== undefined && trades !== undefined) {
          clearTimeout(timeout);
          timeout = undefined;
          next({ status: "ready", market, trades });
        } else {
          next({ status: "loading" });
          timeout ??= setTimeout(() => fail(new Error("timeout")), 15_000);
        }
      };
      emit();
      const options = { includeMetadataChanges: true };
      const stopMarket = onSnapshot(
        doc(db, path + "/wis_stock_display/market"),
        options,
        (snapshot) => {
          if (!current()) return;
          try {
            if (
              snapshot.metadata.fromCache ||
              snapshot.metadata.hasPendingWrites
            )
              market = undefined;
            else
              market = snapshot.exists()
                ? parseMarket(
                    snapshot.data() as Parameters<typeof parseMarket>[0],
                    scope.semesterId,
                  )
                : null;
            emit();
          } catch (error) {
            fail(error);
          }
        },
        fail,
      );
      const stopTrades = watchDisplayTrades(
        path + "/wis_stock_display_trades",
        selected,
        scope.semesterId,
        { current, fail },
        (value) => {
          trades = value;
          emit();
        },
      );
      return () => {
        clearTimeout(timeout);
        stopMarket();
        stopTrades();
      };
    },
    pause,
    (error) =>
      next({ status: "error", message: wisStockViewError(error).message }),
  );
}

const KST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;
const kstDay = (atMs: number) => Math.floor((atMs + KST_OFFSET_MS) / DAY_MS);

/** The board's daily change base: the last price before today's KST start, or
 * the first observation (as the teacher quote does). */
function previousClose(
  stock: StudentWisStockMarket["stocks"][number],
  asOfMs: number,
) {
  const points = [...stock.history].sort((a, b) => a.atMs - b.atMs);
  const atMs = Math.max(asOfMs, stock.updatedAtMs, points.at(-1)?.atMs ?? 0);
  const dayStart = kstDay(atMs) * DAY_MS - KST_OFFSET_MS;
  return (
    (points.filter((point) => point.atMs < dayStart).at(-1) ?? points[0])
      ?.price ?? null
  );
}

/** The overseas public document as display quotes. A stock whose trading ended
 * stays only on its exit day, like the domestic display document. */
function overseasExchangeMarket(
  market: StudentWisStockMarket,
  status: StudentWisStockStatus,
): ExchangeMarket {
  const today = kstDay(market.updatedAtMs);
  return {
    updatedAtMs: market.updatedAtMs,
    halted: status.halted || !status.studentOpen || market.rules.halted,
    // The public document carries no index; the board adds it separately.
    index: null,
    stocks: market.stocks
      .filter((stock) => !stock.exit || kstDay(stock.exit.atMs) === today)
      .map((stock): ExchangeQuote => {
        const latest = stock.history.at(-1);
        const previous = stock.history.at(-2);
        return {
          id: stock.id,
          name: stock.settings.name,
          price: stock.price,
          previousClose: previousClose(stock, market.updatedAtMs),
          ...(previous &&
          latest?.price === stock.price &&
          previous.atMs < latest.atMs
            ? { previousPrice: previous.price, priceAtMs: latest.atMs }
            : {}),
          ...(stock.listedAtMs !== undefined
            ? { listedAtMs: stock.listedAtMs }
            : {}),
          ...(stock.exit
            ? { exitedAtMs: stock.exit.atMs, exitKind: stock.exit.kind }
            : {}),
        };
      }),
  };
}

/** Live overseas quotes for the teacher display: the same two public documents
 * students read. The market document is readable only while the overseas
 * market is open to students; until then the board keeps its loaded snapshot.
 * Fills come from the overseas display feed, like the domestic board's. */
export function watchWisStockOverseasExchange(
  year: string,
  semester: string,
  classKey: string,
  next: (state: ExchangeState) => void,
) {
  const { scope: feedScope, selected } = boardScope(year, semester, classKey);
  const scope = { year, semester };
  const path = `years/${year}/semesters/${semester}/wis_stock_public/`;
  const pause = () =>
    next({
      status:
        navigator.onLine === false
          ? "offline"
          : document.hidden
            ? "paused"
            : "loading",
    });
  pause();
  return withWisStockViewer(
    ({ current, fail }) => {
      let status: StudentWisStockStatus | undefined;
      let raw: StudentWisStockMarket | null | undefined;
      let trades: ExchangeTrade[] | undefined;
      let stopMarket: (() => void) | undefined;
      let timeout: ReturnType<typeof setTimeout> | undefined;
      const options = { includeMetadataChanges: true };
      const emit = () => {
        if (status !== undefined && raw !== undefined && trades !== undefined) {
          clearTimeout(timeout);
          timeout = undefined;
          next({
            status: "ready",
            market: raw ? overseasExchangeMarket(raw, status) : null,
            trades,
          });
        } else {
          next({ status: "loading" });
          timeout ??= setTimeout(() => fail(new Error("timeout")), 15_000);
        }
      };
      const stopStatus = onSnapshot(
        doc(db, path + "overseas_current"),
        options,
        (snapshot) => {
          if (!current()) return;
          try {
            if (
              snapshot.metadata.fromCache ||
              snapshot.metadata.hasPendingWrites
            ) {
              status = undefined;
              emit();
              return;
            }
            status = parseStudentWisStockStatus(
              snapshot.exists() ? snapshot.data() : null,
              scope,
            );
            if (!status.studentOpen) {
              stopMarket?.();
              stopMarket = undefined;
              raw = null;
            } else if (!stopMarket) {
              raw = undefined;
              stopMarket = onSnapshot(
                doc(db, path + "overseas_market"),
                options,
                (market) => {
                  if (!current()) return;
                  try {
                    raw =
                      market.metadata.fromCache ||
                      market.metadata.hasPendingWrites
                        ? undefined
                        : market.exists()
                          ? parseStudentWisStockMarket(market.data(), scope)
                          : null;
                    emit();
                  } catch (error) {
                    fail(error);
                  }
                },
                fail,
              );
            }
            emit();
          } catch (error) {
            fail(error);
          }
        },
        fail,
      );
      const stopTrades = watchDisplayTrades(
        `years/${feedScope.year}/semesters/${feedScope.semester}/wis_stock_overseas_display_trades`,
        selected,
        feedScope.semesterId,
        { current, fail },
        (value) => {
          trades = value;
          emit();
        },
      );
      return () => {
        clearTimeout(timeout);
        stopStatus();
        stopMarket?.();
        stopTrades();
      };
    },
    pause,
    (error) =>
      next({ status: "error", message: wisStockViewError(error).message }),
  );
}
