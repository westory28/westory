import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "./firebase";
import { useAuth } from "../contexts/AuthContext";
import { getYearSemester } from "./semesterScope";
import {
  parseWisStockCandleArchive,
  type WisStockCandle,
} from "./wisStockCandles";

export type WisStockCandleVenue = "DOMESTIC" | "OVERSEAS";
/** One archived series: a stock ID or "index" in a venue. */
export interface WisStockCandleArchiveRef {
  venue: WisStockCandleVenue;
  seriesId: string;
}

// The server appends at most one day per series each night, so a short-lived
// cache per account/semester/series is enough. A failed read is retried only
// after a minute; the chart keeps showing the live candles meanwhile.
const TTL_MS = 10 * 60_000;
const FAILURE_TTL_MS = 60_000;
const MAX_ENTRIES = 64;
const SERIES = /^(index|stock_[a-f0-9]{24})$/;
const cache = new Map<
  string,
  { expiresAtMs: number; value: Promise<WisStockCandle[] | null> }
>();

function readArchive(
  key: string,
  scope: { year: string; semester: string },
  ref: WisStockCandleArchiveRef,
): Promise<WisStockCandle[] | null> {
  const hit = cache.get(key);
  if (hit && hit.expiresAtMs > Date.now()) return hit.value;
  const prefix = ref.venue === "OVERSEAS" ? "overseas" : "domestic";
  const value = getDoc(
    doc(
      db,
      `years/${scope.year}/semesters/${scope.semester}/wis_stock_candles/${prefix}_${ref.seriesId}`,
    ),
  )
    .then((snapshot) =>
      parseWisStockCandleArchive(snapshot.exists() ? snapshot.data() : null, {
        semesterId: `${scope.year}-${scope.semester}`,
        venue: ref.venue,
        seriesId: ref.seriesId,
      }),
    )
    .catch(() => {
      const entry = cache.get(key);
      if (entry?.value === value)
        entry.expiresAtMs = Date.now() + FAILURE_TTL_MS;
      return null;
    });
  if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
  cache.set(key, { expiresAtMs: Date.now() + TTL_MS, value });
  return value;
}

/** Archived daily candles of one series, or null while unknown/unavailable. */
export function useWisStockCandleArchive(
  ref: WisStockCandleArchiveRef | undefined,
): WisStockCandle[] | null {
  const { currentUser, config } = useAuth();
  const scope = getYearSemester(config);
  const uid = currentUser?.uid || "";
  const key =
    ref && uid && SERIES.test(ref.seriesId)
      ? `${uid}|${scope.year}-${scope.semester}|${ref.venue}|${ref.seriesId}`
      : "";
  const [state, setState] = useState<{
    key: string;
    candles: WisStockCandle[] | null;
  } | null>(null);
  useEffect(() => {
    if (!key || !ref) return;
    let alive = true;
    void readArchive(key, scope, ref).then((candles) => {
      if (alive) setState({ key, candles });
    });
    return () => {
      alive = false;
    };
    // The key covers the account, semester, venue and series.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state.candles : null;
}
