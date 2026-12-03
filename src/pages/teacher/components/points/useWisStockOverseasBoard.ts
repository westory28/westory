import { useCallback, useEffect, useRef, useState } from "react";
import type { WisStockOverseasManagement } from "../../../../lib/wisStocksClient";

export type OverseasBoard =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      /** The first snapshot: the board's starting quotes. It stays fixed so
       * the live subscription is not restarted by later reloads. */
      first: WisStockOverseasManagement;
      /** The newest snapshot: index, daily rate, rules and listing schedule. */
      latest: WisStockOverseasManagement;
    };

const knownAtMs = (market: WisStockOverseasManagement) =>
  Math.max(
    market.updatedAtMs,
    market.marketIndex?.updatedAtMs ?? 0,
    ...market.stocks.map((stock) => stock.updatedAtMs),
  );

/** The overseas management snapshot (index, daily rate, rules and listing
 * schedule, which the public documents do not carry), loaded when the board
 * first shows the overseas market. `refresh` reloads it once for each newer
 * live quote. `load` rejects with a message to show. */
export function useWisStockOverseasBoard(
  load: () => Promise<WisStockOverseasManagement>,
  active: boolean,
  retry: number,
) {
  const loader = useRef(load);
  loader.current = load;
  const [board, setBoard] = useState<OverseasBoard>({ status: "loading" });
  const ready = board.status === "ready";
  useEffect(() => {
    if (!active || ready) return;
    let current = true;
    setBoard({ status: "loading" });
    loader.current().then(
      (market) => {
        if (current)
          setBoard({ status: "ready", first: market, latest: market });
      },
      (error) => {
        if (current)
          setBoard({ status: "error", message: (error as Error).message });
      },
    );
    return () => {
      current = false;
    };
  }, [active, ready, retry]);
  const latest = useRef(board);
  latest.current = board;
  const requested = useRef(0);
  const refresh = useCallback((liveAtMs: number) => {
    const shown = latest.current;
    if (
      shown.status !== "ready" ||
      liveAtMs <= requested.current ||
      liveAtMs <= knownAtMs(shown.latest)
    )
      return;
    requested.current = liveAtMs;
    loader.current().then(
      (market) =>
        setBoard((value) =>
          value.status === "ready" &&
          knownAtMs(market) >= knownAtMs(value.latest)
            ? { ...value, latest: market }
            : value,
        ),
      // Keep the shown index; the next live quote asks again.
      () => {},
    );
  }, []);
  return { board, refresh };
}
