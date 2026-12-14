import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  watchWisStockExchange,
  watchWisStockOverseasExchange,
  type ExchangeMarket,
  type ExchangeWatch,
} from "../../../../lib/wisStockExchangeDisplayClient";
import type {
  WisStockManagement,
  WisStockOverseasManagement,
} from "../../../../lib/wisStocksClient";
import type { WisStockMarketVenue } from "../../../../components/common/WisStockMarketSwitch";
import { quoteNumber, signedQuote, wisStockQuote } from "./wisStockQuote";
import { Movement, direction } from "./WisStockMovement";
import WisStockQuotePages, { type QuoteUnit } from "./WisStockQuotePages";
import WisStockTradeFeed, { exchangeDateTime } from "./WisStockTradeFeed";
import WisStockFxBadge from "./WisStockFxBadge";
import { useWisStockOverseasBoard } from "./useWisStockOverseasBoard";
import WisStockFlapFaces from "./WisStockFlapFaces";
import type { StockBulletinItem } from "./wisStockDisplayBulletins";
import { useWisStockDisplayRows } from "./useWisStockDisplayRows";
import { useWisStockExchangeDisplay } from "./useWisStockExchangeDisplay";
import {
  exitLabel,
  useWisStockBulletinAudio,
} from "./useWisStockBulletinAudio";
import { useWisStockContest } from "./useWisStockContest";
import WisStockContestPanel, {
  WisStockContestStrip,
} from "./WisStockContestPanel";
import WisStockContestCeremony from "./WisStockContestCeremony";
import { createWisStockContestSound } from "./wisStockContestSound";
import { isWisStockTradingSession } from "../../../../../functions/wisStockMarketRules.mjs";
import { WIS_STOCK_FX_DEFAULT_FEE_BPS } from "../../../../../functions/wisStockFx.mjs";
import "./WisStockExchangeDisplay.css";
import "./WisStockContest.css";

function bulletinHeading(stocks: StockBulletinItem[]) {
  const lead = stocks[0];
  if (lead.kind === "listing") return "신규 상장";
  if (lead.kind === "exit") return exitLabel(lead.exit);
  const up = stocks.some((item) => "percent" in item && item.percent > 0);
  const down = stocks.some((item) => "percent" in item && item.percent < 0);
  return up && down ? "급등·급락 속보" : up ? "급등 속보" : "급락 속보";
}
const VENUES = {
  DOMESTIC: {
    label: "국내 주식",
    unit: "위스",
    index: "위스피 종합지수",
  },
  OVERSEAS: {
    label: "해외 주식",
    unit: "어스",
    index: "어스 지수",
  },
} as const satisfies Record<
  WisStockMarketVenue,
  { label: string; unit: QuoteUnit; index: string }
>;
// Minutes after KST midnight as HH:MM (rules store trading hours this way).
const kstClock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
/** The overseas board before its first snapshot arrives. */
const WAITING: ExchangeMarket = {
  updatedAtMs: 0,
  halted: true,
  index: null,
  stocks: [],
};

function surgeList(stocks: StockBulletinItem[], unit: QuoteUnit) {
  return (
    <ul aria-label={bulletinHeading(stocks)}>
      {stocks.map((stock) => (
        <li
          key={stock.id}
          className={
            stock.kind === "listing"
              ? "is-listing"
              : stock.kind === "exit"
                ? "is-exit"
                : "is-" + direction(stock.percent)
          }
        >
          <b>{stock.name}</b>
          {stock.kind === "listing" ? (
            <strong>
              <small>{stock.hasListingPrice ? "상장가" : "현재가"} </small>
              {quoteNumber(stock.price)}
              <small> {unit}</small>
            </strong>
          ) : stock.kind === "exit" ? (
            <strong>
              <small>마지막 가격 </small>
              {quoteNumber(stock.price)}
              <small> {unit}</small>
            </strong>
          ) : (
            <strong>
              <span aria-hidden="true">{stock.percent > 0 ? "▲ " : "▼ "}</span>
              <span className="sr-only">
                {stock.percent > 0 ? "상승 " : "하락 "}
              </span>
              {signedQuote(stock.percent, 2)}%
            </strong>
          )}
          <time dateTime={new Date(stock.atMs).toISOString()}>
            {exchangeDateTime.format(stock.atMs)}{" "}
            {stock.kind === "listing"
              ? stock.hasListingPrice
                ? "상장"
                : "상장 확인"
              : stock.kind === "exit"
                ? exitLabel(stock.exit)
                : "시세"}
          </time>
        </li>
      ))}
    </ul>
  );
}

function initialQuotes(market: WisStockManagement): ExchangeMarket {
  const updatedAtMs = Math.max(
    market.updatedAtMs,
    ...market.stocks.map((stock) => stock.updatedAtMs),
  );
  return {
    updatedAtMs,
    halted: !market.studentOpen || market.rules.halted,
    index: market.marketIndex?.history.length ? market.marketIndex : null,
    // A stock whose trading has ended is no longer quoted on the board; its
    // delisting or merger is announced from the live display document.
    stocks: market.stocks
      .filter((stock) => stock.settings.tradingStatus !== "GRADUATED")
      .map((stock) => {
        const { change } = wisStockQuote(stock, updatedAtMs);
        const latest = stock.history.at(-1);
        const previous = stock.history.at(-2);
        const first = stock.history[0];
        return {
          id: stock.id,
          name: stock.settings.name,
          price: stock.price,
          previousClose: change === null ? null : stock.price - change,
          ...(previous &&
          latest?.price === stock.price &&
          previous.atMs < latest.atMs
            ? { previousPrice: previous.price, priceAtMs: latest.atMs }
            : {}),
          ...(first &&
          stock.history.length < market.historyLimit &&
          first.price === stock.settings.initialPrice
            ? { listedAtMs: first.atMs, listingPrice: first.price }
            : {}),
        };
      }),
  };
}

export default function WisStockExchangeDisplay({
  year,
  semester,
  classKey,
  initialMarket,
  initialVenue = "DOMESTIC",
  loadOverseas,
  onClose,
}: {
  year: string;
  semester: string;
  classKey: string;
  initialMarket: WisStockManagement;
  initialVenue?: WisStockMarketVenue;
  /** The overseas management snapshot; rejects with a message to show. */
  loadOverseas: () => Promise<WisStockOverseasManagement>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const displayClose = useRef<HTMLButtonElement>(null);
  const bulletinFocused = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const [retry, setRetry] = useState(0);
  const [mobilePanel, setMobilePanel] = useState<"quotes" | "trades">("quotes");
  const [narrow, setNarrow] = useState(
    () => window.matchMedia("(max-width: 639px)").matches,
  );
  useLayoutEffect(() => {
    const query = window.matchMedia("(max-width: 639px)");
    const update = () => setNarrow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const [venue, setVenue] = useState(initialVenue);
  // 위스피 대회: the running contest's class drives the trade feed.
  const contest = useWisStockContest(year, semester, classKey);
  const [contestPanel, setContestPanel] = useState(false);
  const contestSound = useMemo(() => createWisStockContestSound(), []);
  useEffect(() => () => contestSound.close(), [contestSound]);
  const feedClassKey = contest.focus
    ? `${contest.focus.grade}:${contest.focus.classNumber}`
    : classKey;
  const domestic = venue === "DOMESTIC";
  const unit = VENUES[venue].unit;
  const { board: overseas, refresh: refreshOverseas } =
    useWisStockOverseasBoard(loadOverseas, !domestic, retry);
  // The management snapshot seeds the board once. The page reloads it on every
  // quote; restarting the live subscription then would replay the bulletins.
  const [domesticSeed] = useState(initialMarket);
  const domesticInitial = useMemo(
    () => initialQuotes(domesticSeed),
    [domesticSeed],
  );
  const overseasFirst = overseas.status === "ready" ? overseas.first : null;
  const overseasInitial = useMemo(
    () => (overseasFirst ? initialQuotes(overseasFirst) : WAITING),
    [overseasFirst],
  );
  const overseasLatest = overseas.status === "ready" ? overseas.latest : null;
  const overseasError = overseas.status === "error" ? overseas.message : null;
  const domesticWatch = useCallback<ExchangeWatch>(
    (next) => watchWisStockExchange(year, semester, feedClassKey, next),
    [year, semester, feedClassKey],
  );
  // Subscribe once the snapshot that seeds the board has arrived.
  const overseasWatch = useMemo<ExchangeWatch>(
    () =>
      overseasFirst
        ? (next) =>
            watchWisStockOverseasExchange(year, semester, feedClassKey, next)
        : (next) => {
            next(
              overseasError === null
                ? { status: "loading" }
                : { status: "error", message: overseasError },
            );
            return () => {};
          },
    [overseasFirst, overseasError, year, semester, feedClassKey],
  );
  const initial = domestic ? domesticInitial : overseasInitial;
  const rules = domestic ? initialMarket.rules : overseasLatest?.rules;
  const inSession = (atMs: number) => {
    try {
      return !!rules && isWisStockTradingSession(rules, atMs);
    } catch {
      return false;
    }
  };
  const {
    state,
    flips,
    bulletin,
    tradeSession,
    dismissBulletin: dismissRotation,
    bulletinSounds,
    releaseBulletin,
  } = useWisStockExchangeDisplay(
    domestic ? domesticWatch : overseasWatch,
    retry,
    initial,
    venue,
    inSession,
  );
  const audio = useWisStockBulletinAudio(
    bulletin,
    state.status === "ready" &&
      !(state.market ?? initial).halted &&
      !contest.ceremony,
    releaseBulletin,
  );
  // The next bulletin waits for this one's chime and speech to finish.
  bulletinSounds.current = audio.willPlay;
  const dismissBulletin = () => {
    audio.stop();
    dismissRotation();
  };
  useLayoutEffect(() => {
    if (!bulletin && bulletinFocused.current) {
      bulletinFocused.current = false;
      displayClose.current?.focus();
    }
  }, [bulletin]);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    const frame = panel.current!;
    const overflow = document.body.style.overflow;
    const opener = document.activeElement;
    modal.showModal();
    document.body.style.overflow = "hidden";
    let entered = false;
    const changed = () => {
      if (document.fullscreenElement === frame) entered = true;
      else if (entered) close.current();
    };
    document.addEventListener("fullscreenchange", changed);
    // Keep the viewport dialog on devices that do not permit native fullscreen.
    void frame.requestFullscreen?.().catch(() => {});
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      if (document.fullscreenElement === frame)
        void document.exitFullscreen().catch(() => {});
      modal.close();
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  const rows = useWisStockDisplayRows(panel, venue);
  const market = state.status === "ready" ? (state.market ?? initial) : null;
  const overseasIndex = overseasLatest?.marketIndex;
  const index = domestic
    ? market?.index
    : overseasIndex?.history.length
      ? overseasIndex
      : null;
  const trades = state.status === "ready" ? state.trades : null;
  // The public overseas documents carry no index: reload it for newer quotes.
  const liveAtMs =
    !domestic && state.status === "ready" ? state.market?.updatedAtMs : 0;
  useEffect(() => {
    if (liveAtMs) refreshOverseas(liveAtMs);
  }, [liveAtMs, refreshOverseas]);
  const chooseVenue = (next: WisStockMarketVenue) => {
    if (next === venue) return;
    audio.stop();
    setVenue(next);
  };
  // Delisted and merged stocks leave the quote board and the breadth count;
  // the bulletin still announces the trading end on its day.
  const quotedStocks = useMemo(
    () => market?.stocks.filter((stock) => stock.exitedAtMs === undefined),
    [market],
  );
  const breadth = { up: 0, flat: 0, down: 0 };
  for (const stock of quotedStocks ?? []) {
    if (stock.previousClose !== null)
      breadth[direction(stock.price - stock.previousClose)]++;
  }
  // Contests count domestic trades only; warn when they cannot happen now.
  const domesticRules = initialMarket.rules;
  const kstMinute = Math.floor(
    ((Date.now() + 9 * 3_600_000) % 86_400_000) / 60_000,
  );
  const domesticHalted =
    domestic && market
      ? market.halted
      : !initialMarket.studentOpen || domesticRules.halted;
  const contestMarketNotice = domesticHalted
    ? "지금 국내 주식 거래가 멈춰 있습니다. 시장을 연 뒤 대회를 시작해 주세요."
    : kstMinute < domesticRules.openMinuteKst ||
        kstMinute >= domesticRules.closeMinuteKst
      ? `지금은 국내 주식 거래 시간이 아닙니다(${kstClock(domesticRules.openMinuteKst)}~${kstClock(domesticRules.closeMinuteKst)}).`
      : "";
  const status =
    state.status === "ready"
      ? "실시간 연결"
      : state.status === "error"
        ? "연결 오류"
        : state.status === "offline"
          ? "오프라인"
          : state.status === "paused"
            ? "연결 일시 중지"
            : "연결 중";
  return createPortal(
    <dialog
      ref={dialog}
      className="wis-exchange-dialog"
      aria-labelledby="wis-exchange-title"
      onCancel={(event) => {
        event.preventDefault();
        if (contest.ceremony) contest.closeCeremony();
        else if (contestPanel) setContestPanel(false);
        else if (bulletin) dismissBulletin();
        else onClose();
      }}
    >
      <div
        ref={panel}
        className="wis-exchange"
        onClickCapture={(event) => {
          if (
            bulletin &&
            event.target instanceof Element &&
            !event.target.closest(
              ".wis-exchange__surge, .wis-exchange__actions",
            )
          )
            dismissBulletin();
        }}
      >
        <div className="wis-exchange__bar">
          <h2 id="wis-exchange-title">위스피 전광판</h2>
          <div
            className="wis-exchange__venues"
            role="group"
            aria-label="전광판 시장"
          >
            {(["DOMESTIC", "OVERSEAS"] as const).map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={venue === key}
                onClick={() => chooseVenue(key)}
              >
                {VENUES[key].label}
              </button>
            ))}
          </div>
          <span
            className={
              "wis-exchange__connection" +
              (state.status === "ready" ? " is-ready" : "")
            }
            role="status"
          >
            {status}
          </span>
          <div className="wis-exchange__actions">
            <button
              type="button"
              className="wis-contest-open"
              aria-label="위스피 대회"
              aria-haspopup="dialog"
              aria-expanded={contestPanel}
              onClick={() => {
                contestSound.prime();
                contest.clearActionError();
                setContestPanel((open) => !open);
              }}
            >
              <span aria-hidden="true">🏆</span>
              <span className="wis-contest-open__text">위스피 대회</span>
            </button>
            <button
              type="button"
              aria-label="속보 알림음"
              aria-pressed={audio.sound}
              disabled={!audio.soundAvailable}
              title={
                audio.soundAvailable
                  ? undefined
                  : "이 브라우저는 알림음을 지원하지 않습니다."
              }
              onClick={() => void audio.toggleSound()}
            >
              알림음 {audio.sound ? "켬" : "끔"}
            </button>
            <button
              type="button"
              aria-label="속보 음성"
              aria-pressed={audio.speech}
              disabled={!audio.speechAvailable}
              title={
                audio.speechAvailable
                  ? undefined
                  : "이 브라우저는 음성 안내를 지원하지 않습니다."
              }
              onClick={audio.toggleSpeech}
            >
              음성 {audio.speech ? "켬" : "끔"}
            </button>
            <button
              ref={displayClose}
              type="button"
              className="wis-exchange__close"
              onClick={onClose}
              autoFocus
              aria-label="전광판 닫기"
            >
              <span aria-hidden="true">×</span>{" "}
              <span className="wis-exchange__close-text">닫기</span>
            </button>
          </div>
        </div>
        {audio.message && (
          <div className="wis-exchange__error" role="status">
            {audio.message}
          </div>
        )}
        {contest.focus && contest.remainingMs !== null && (
          <WisStockContestStrip
            contest={contest.focus}
            remainingMs={contest.remainingMs}
            settling={contest.ceremony?.contest.id === contest.focus.id}
            onFinish={() => {
              contestSound.prime();
              if (contest.focus) void contest.finish(contest.focus);
            }}
          />
        )}
        {state.status === "error" && (
          <div className="wis-exchange__error" role="alert">
            {state.message}
            <button
              type="button"
              onClick={() => setRetry((value) => value + 1)}
            >
              다시 연결
            </button>
          </div>
        )}
        <div className="wis-exchange__columns" data-panel={mobilePanel}>
          <div
            className="wis-exchange__mobile-switch"
            role="group"
            aria-label="표시할 목록"
          >
            <button
              type="button"
              aria-pressed={mobilePanel === "quotes"}
              onClick={() => setMobilePanel("quotes")}
            >
              시세
            </button>
            <button
              type="button"
              aria-pressed={mobilePanel === "trades"}
              onClick={() => setMobilePanel("trades")}
            >
              체결
            </button>
          </div>
          <WisStockQuotePages
            key={venue}
            unit={unit}
            stocks={quotedStocks}
            flips={flips}
            rows={rows.quotes}
            active={
              state.status === "ready" && (!narrow || mobilePanel === "quotes")
            }
          />
          <section
            className="wis-exchange__index"
            aria-label={VENUES[venue].index}
          >
            {!domestic && (
              <WisStockFxBadge
                fx={overseasLatest?.fx ?? null}
                loading={!overseasLatest}
                feeBps={
                  initialMarket.exchangeFeeBps ?? WIS_STOCK_FX_DEFAULT_FEE_BPS
                }
              />
            )}
            <div className="wis-exchange__index-main">
              <h3>
                {domestic ? (
                  <>
                    <span lang="en">WsPI</span>
                    <small>위스피 종합지수</small>
                  </>
                ) : (
                  <>
                    <span>어스 지수</span>
                    <small>전체 해외 주식</small>
                  </>
                )}
              </h3>
              <strong className="wis-exchange__index-value">
                {index ? quoteNumber(index.value, 2) : "—"}
                <small>pt</small>
              </strong>
              {index && (
                <div className="wis-exchange__index-change">
                  <span>전일 대비</span>
                  <Movement
                    price={index.value}
                    previous={index.previousClose}
                    digits={2}
                  />
                </div>
              )}
              {market && (
                <div className="wis-exchange__index-time">
                  <span>
                    {market.halted ? "거래 정지" : "거래 중"}
                    {rules &&
                      ` · ${kstClock(rules.openMinuteKst)}~${kstClock(rules.closeMinuteKst)}`}
                  </span>
                  {market.updatedAtMs > 0 && (
                    <time dateTime={new Date(market.updatedAtMs).toISOString()}>
                      {exchangeDateTime.format(market.updatedAtMs)}{" "}
                      {state.status === "ready" && !state.market
                        ? "조회 시세"
                        : "시세"}
                    </time>
                  )}
                </div>
              )}
              {market && !index && (
                <p className="wis-exchange__empty">
                  아직 지수 기록이 없습니다.
                </p>
              )}
            </div>
            {market && (
              <div
                className="wis-exchange__breadth"
                aria-label="종목별 등락 분포"
              >
                <div className="wis-exchange__breadth-bar" aria-hidden="true">
                  {(["up", "flat", "down"] as const).map(
                    (key) =>
                      breadth[key] > 0 && (
                        <i
                          key={key}
                          className={"is-" + key}
                          style={{ flex: breadth[key] }}
                        />
                      ),
                  )}
                </div>
                <dl>
                  {(["up", "flat", "down"] as const).map((key, i) => (
                    <div key={key}>
                      <dt>{["상승", "보합", "하락"][i]}</dt>
                      <dd className={"is-" + key}>{breadth[key]}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </section>
          {/* Sibling of the quote pages (keyed by venue): a shared key would
              leave the previous venue's quote board mounted underneath. */}
          <WisStockTradeFeed
            key={`trades-${venue}`}
            trades={trades}
            rows={rows.trades}
            classKey={feedClassKey}
            session={tradeSession}
            unit={unit}
          />
        </div>
        <div
          className="wis-exchange__bulletin"
          role="status"
          aria-live="polite"
        >
          {bulletin && (
            <div className="wis-exchange__surge">
              <button
                type="button"
                className="wis-exchange__surge-close"
                aria-label="속보 닫기"
                onClick={dismissBulletin}
                onFocus={() => {
                  bulletinFocused.current = true;
                }}
                onBlur={() => {
                  bulletinFocused.current = false;
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
              <div className="wis-exchange__surge-heading">
                <strong>{bulletinHeading(bulletin.stocks)}</strong>
                <span>
                  {
                    {
                      listing: "오늘",
                      exit: "오늘 거래 종료",
                      previous: "직전 시세 대비",
                      received: "직전 수신 시세 대비",
                    }[bulletin.stocks[0].kind]
                  }
                </span>
              </div>
              <div className="wis-exchange__surge-page">
                {surgeList(bulletin.stocks, unit)}
                {bulletin.before.length > 0 && (
                  <WisStockFlapFaces
                    key={bulletin.id}
                    before={surgeList(bulletin.before, unit)}
                    after={surgeList(bulletin.stocks, unit)}
                  />
                )}
              </div>
            </div>
          )}
        </div>
        {contestPanel && (
          <WisStockContestPanel
            contest={contest}
            preferredClassKey={
              classKey === "all"
                ? contest.focus
                  ? feedClassKey
                  : ""
                : classKey
            }
            marketNotice={contestMarketNotice}
            onPrimeSound={contestSound.prime}
            onClose={() => setContestPanel(false)}
          />
        )}
        {contest.ceremony && (
          <WisStockContestCeremony
            key={contest.ceremony.contest.id}
            ceremony={contest.ceremony}
            sound={contestSound}
            soundOn={audio.sound && audio.soundAvailable}
            onRetry={contest.retryCeremony}
            onClose={contest.closeCeremony}
          />
        )}
      </div>
    </dialog>,
    document.body,
  );
}
