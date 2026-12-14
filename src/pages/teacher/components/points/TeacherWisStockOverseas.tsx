import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { InlineLoading } from "../../../../components/common/LoadingState";
import InfoHelp from "../../../../components/common/InfoHelp";
import { useAppToast } from "../../../../components/common/AppToastProvider";
import { useAuth } from "../../../../contexts/AuthContext";
import WisStockMarketOverview from "./WisStockMarketOverview";
import WisStockOverseasChart from "./WisStockOverseasChart";
import TeacherWisStockExchange from "./TeacherWisStockExchange";
import {
  quoteDirection,
  quoteNumber,
  signedQuote,
  wisStockQuote,
} from "./wisStockQuote";
import overseasCatalog from "../../../../../functions/wisStockOverseasCatalog.json";
import {
  catalogExitAtMs,
  catalogSessionAtMs,
} from "../../../../../functions/wisStockCatalogTimeline.mjs";
import { WIS_STOCK_FX_DEFAULT_FEE_BPS } from "../../../../../functions/wisStockFx.mjs";
import {
  activateWisStockOverseasCatalogPlan,
  getWisStockOverseasManagement,
  isWisStockRevisionConflict,
  refreshWisStockFxRateNow,
  setWisStockOverseasMarketHalted,
  wisStockErrorMessage,
  type WisStock,
  type WisStockOverseasManagement,
} from "../../../../lib/wisStocksClient";
import "./TeacherWisStocks.css";
import "./WisStockEmergencyControl.css";

type CatalogEntry = (typeof overseasCatalog)[number];
const catalog = overseasCatalog as CatalogEntry[];
const byId = new Map(catalog.map((entry) => [entry.id, entry]));
const eras = ["신항로 개척", "절대 왕정과 중상주의", "산업 혁명", "제국주의"];
const when = new Intl.DateTimeFormat("ko-KR", {
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Seoul",
});
// The narrow price column of the list keeps a listing time on one line.
const compact = (atMs: number) => {
  const kst = new Date(atMs + 9 * 3_600_000);
  return `${kst.getUTCMonth() + 1}.${kst.getUTCDate()} ${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")}`;
};
const exitLabel = { delist: "상장 폐지", merge: "합병", survive: "존속" };
const INDEX_NAME = "전체 해외 주식";
/** The next Monday (KST) on or after today, as YYYY-MM-DD. */
const nextMonday = () => {
  const now = new Date(Date.now() + 9 * 3_600_000);
  const day = now.getUTCDay();
  now.setUTCDate(now.getUTCDate() + ((8 - day) % 7 || 7));
  return now.toISOString().slice(0, 10);
};
type Row = {
  entry: CatalogEntry;
  stock: WisStock | null;
  listingAtMs: number | null;
};

export default function TeacherWisStockOverseas({
  year,
  semester,
  canManage,
  headerActions,
  view = "stocks",
  domesticOpen = false,
  domesticReady = false,
  onOpenExchange,
  exchangeFeeBps = WIS_STOCK_FX_DEFAULT_FEE_BPS,
}: {
  year: string;
  semester: string;
  canManage: boolean;
  /** The page title row's action slot, shared with the domestic market. */
  headerActions?: HTMLElement | null;
  /** 종목 관리 · 해외, 주식 차트 관리 · 해외, or the 환전소. */
  view?: "stocks" | "chart" | "exchange";
  /** The domestic market is open to students and trading (exchange needs both). */
  domesticOpen?: boolean;
  domesticReady?: boolean;
  onOpenExchange?: () => void;
  /** The domestic market's exchange fee, for the 환전소 calculation. */
  exchangeFeeBps?: number;
}) {
  const { showToast } = useAppToast();
  const { currentUser, authGeneration } = useAuth();
  const ownerKey = `${currentUser?.uid}:${authGeneration}:${year}:${semester}`;
  const owner = useRef(ownerKey);
  owner.current = ownerKey;
  const [market, setMarket] = useState<WisStockOverseasManagement | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [startsOn, setStartsOn] = useState(nextMonday);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [era, setEra] = useState<string | null>(null);
  const flight = useRef(false);
  const load = useCallback(async () => {
    const key = owner.current;
    setLoading(true);
    setError("");
    try {
      const result = await getWisStockOverseasManagement({ year, semester });
      if (owner.current !== key) return null;
      setMarket(result);
      setConflict(false);
      return result;
    } catch (failure) {
      if (owner.current === key) setError(wisStockErrorMessage(failure));
      return null;
    } finally {
      if (owner.current === key) setLoading(false);
    }
  }, [year, semester]);
  useEffect(() => {
    setMarket(null);
    void load();
  }, [ownerKey, load]);
  const run = async (
    name: string,
    action: (revision: number) => Promise<WisStockOverseasManagement>,
    success: string,
  ) => {
    if (!market || !canManage || flight.current) return;
    const key = owner.current;
    flight.current = true;
    setBusy(name);
    setError("");
    try {
      const result = await action(market.revision);
      if (owner.current !== key) return;
      // Plan and open/close responses carry no exchange rate; keep the one
      // already shown instead of reporting it as missing.
      const responseFx = (result as Partial<WisStockOverseasManagement>).fx;
      setMarket((current) =>
        responseFx === undefined
          ? { ...result, fx: current?.fx ?? null }
          : result,
      );
      showToast({ tone: "success", title: success });
    } catch (failure) {
      if (owner.current !== key) return;
      setConflict(isWisStockRevisionConflict(failure));
      setError(wisStockErrorMessage(failure));
    } finally {
      flight.current = false;
      if (owner.current === key) setBusy("");
    }
  };
  const refreshFx = async () => {
    if (!canManage || busy) return;
    const key = owner.current;
    setBusy("fx");
    setError("");
    try {
      const result = await refreshWisStockFxRateNow({ year, semester });
      if (owner.current !== key) return;
      setMarket((current) =>
        current ? { ...current, fx: result.fx } : current,
      );
      showToast({ tone: "success", title: "오늘의 환율을 받았습니다." });
    } catch (failure) {
      if (owner.current === key) setError(wisStockErrorMessage(failure));
    } finally {
      if (owner.current === key) setBusy("");
    }
  };
  const plan = market?.catalogSchedule?.plan ?? null;
  const open = !!market?.studentOpen && !market.rules.halted;
  const stocks = market?.stocks ?? [];
  // Every catalog stock, ordered like the student list: trading stocks,
  // then those whose trading ended, then the ones still to list.
  const rows = useMemo<Row[]>(() => {
    const byStock = new Map(stocks.map((stock) => [stock.id, stock]));
    const order = (row: Row) =>
      row.stock?.settings.tradingStatus === "GRADUATED" ? 1 : row.stock ? 0 : 2;
    return catalog
      .map((entry) => ({
        entry,
        stock: byStock.get(entry.id) ?? null,
        listingAtMs: plan
          ? catalogSessionAtMs(entry.listingSession, plan.startsAtMs)
          : null,
      }))
      .sort(
        (a, b) =>
          order(a) - order(b) ||
          a.entry.listingSession - b.entry.listingSession,
      );
  }, [plan, stocks]);
  const visibleRows =
    era === null
      ? rows
      : rows.filter((row) => eras[row.entry.week - 1] === era);
  const selectedRow =
    visibleRows.find((row) => row.entry.id === selectedId) ?? null;
  const upcomingExits = useMemo(() => {
    if (!plan) return [];
    const now = Date.now();
    return catalog
      .filter((entry) => entry.exitKind !== "survive" && entry.exitSession)
      .map((entry) => ({ entry, atMs: catalogExitAtMs(entry, plan)! }))
      .filter(
        ({ entry, atMs }) =>
          atMs > now &&
          stocks.find((stock) => stock.id === entry.id)?.settings
            .tradingStatus !== "GRADUATED",
      )
      .sort((a, b) => a.atMs - b.atMs)
      .slice(0, 5);
  }, [plan, stocks]);
  const eraCounts = useMemo(
    () =>
      eras.map((era, index) => ({
        era,
        total: catalog.filter((entry) => entry.week === index + 1).length,
        listed: stocks.filter((stock) => byId.get(stock.id)?.week === index + 1)
          .length,
      })),
    [stocks],
  );
  const index = market?.marketIndex;
  const indexChange = index?.history.length
    ? index.value - index.previousClose
    : null;
  const indexPercent =
    indexChange !== null && index?.previousClose
      ? (indexChange / index.previousClose) * 100
      : null;
  // Teacher-only scenario: the rise, fall and exit sessions and reasons.
  const story = (entry: CatalogEntry, withFact: boolean) => (
    <dl className="wis-stocks__overseas-story">
      {withFact && (
        <div>
          <dt>역사 배경</dt>
          <dd>{entry.fact}</dd>
        </div>
      )}
      <div>
        <dt>
          상승
          {plan &&
            ` · ${when.format(catalogSessionAtMs(entry.riseSession, plan.startsAtMs))}`}
        </dt>
        <dd>{entry.riseReason}</dd>
      </div>
      <div>
        <dt>
          하락
          {plan &&
            ` · ${when.format(catalogSessionAtMs(entry.fallSession, plan.startsAtMs))}`}
        </dt>
        <dd>{entry.fallReason}</dd>
      </div>
      <div>
        <dt>
          {exitLabel[entry.exitKind as keyof typeof exitLabel] || "결말"}
          {plan &&
            entry.exitSession !== null &&
            ` · ${when.format(catalogExitAtMs(entry, plan)!)}`}
        </dt>
        <dd>{entry.exitReason}</dd>
      </div>
    </dl>
  );
  // Students exchange only while both markets trade and today's rate exists
  // (the server checks the same three conditions).
  const exchangeOpen =
    market && domesticReady
      ? open && domesticOpen && !!market.fx?.current
      : null;
  const exchangeControls = (
    <>
      <span className="wis-stocks__closed" role="status">
        {exchangeOpen === null
          ? "확인 중"
          : exchangeOpen
            ? "환전 가능"
            : "환전 중지"}
      </span>
      <InfoHelp
        label="환전소 운영 기준"
        sections={[
          {
            items: [
              "매일 오전 7시 5분 한국수출입은행 원/달러 기준환율을 받아 그날 하루 고정",
              "1,000어스 = 그날 원/달러 환율 숫자만큼의 위스, 받는 금액은 소수점 아래 버림",
              "국내·해외 시장이 모두 열려 있고 오늘 환율을 받은 동안만 학생 환전 가능",
              "매수 예약금과 이벤트 지원금 원금은 환전 불가",
            ],
          },
        ]}
      />
    </>
  );
  const controls =
    view === "exchange" ? (
      exchangeControls
    ) : (
      <>
        <span className="wis-stocks__closed" role="status">
          {!market
            ? "확인 중"
            : !market.studentOpen
              ? "미개장"
              : open
                ? "거래 중"
                : "거래 중지"}
        </span>
        <InfoHelp
          label="해외 시장 운영 기준"
          sections={[
            {
              items: [
                "가격 단위는 어스이며 10분 시세 주기를 사용(국내는 5분)",
                "거래 시간은 시차를 두어 평일 오후 4시~11시(한국 시간)",
                "일정 적용 시 국내 시장의 거래 요일·수수료·한도를 복사하고 최소 잔액만 0으로 설정",
                "학생은 위스를 매일 고정 환율로 어스로 환전해 매수",
                "종목별 상승·하락 회차에 맞춰 시세 추세가 바뀌고 상장 폐지·합병 회차에 마지막 가격으로 정산",
                "해외 시장을 닫으면 해외 주문과 환전만 멈추고 국내 시장은 그대로",
              ],
            },
          ]}
        />
        {market && plan && (
          <div className="wis-stock-emergency" aria-label="해외 시장 거래 제어">
            <button
              type="button"
              className={`wis-stock-emergency__button${open ? "" : " wis-stock-emergency__button--open"}`}
              disabled={!canManage || !!busy || conflict}
              onClick={() =>
                void run(
                  "halt",
                  (revision) =>
                    setWisStockOverseasMarketHalted(
                      { year, semester },
                      revision,
                      open,
                    ),
                  open ? "해외 시장을 닫았습니다." : "해외 시장을 열었습니다.",
                )
              }
            >
              {busy === "halt"
                ? "처리 중…"
                : open
                  ? "해외 시장 닫기"
                  : "해외 시장 열기"}
            </button>
          </div>
        )}
      </>
    );
  return (
    <section
      className="wis-stocks__overseas"
      aria-label={
        view === "exchange"
          ? "환전소"
          : view === "chart"
            ? "해외 주식 차트 관리"
            : "해외 종목 관리"
      }
    >
      <h2 className="sr-only">
        {view === "exchange"
          ? "환전소"
          : view === "chart"
            ? "해외 주식 차트"
            : "해외 종목 관리"}
      </h2>
      {headerActions
        ? createPortal(controls, headerActions)
        : headerActions === undefined && (
            <div className="wis-stocks__toolbar">
              <div className="wis-stocks__title">{controls}</div>
            </div>
          )}
      {error && (
        <div className="wis-stocks__error" role="alert">
          <p>{error}</p>
          <button type="button" disabled={loading} onClick={() => void load()}>
            {conflict ? "최신 자료 확인" : "다시 불러오기"}
          </button>
        </div>
      )}
      {loading && !market && <InlineLoading />}
      {market && view === "stocks" && (!market.fx || !market.fx.current) && (
        <div className="wis-stocks__summary wis-stocks__fx" role="status">
          <strong>{market.fx ? "오늘 환율 미수신" : "환율 미수신"}</strong>
          {onOpenExchange && (
            <button type="button" onClick={onOpenExchange}>
              환전소에서 확인
            </button>
          )}
        </div>
      )}
      {market && view === "exchange" && (
        <TeacherWisStockExchange
          fx={market.fx}
          loading={loading}
          canManage={canManage}
          refreshing={busy === "fx"}
          onRefresh={() => void refreshFx()}
          feeBps={exchangeFeeBps}
        />
      )}
      {market && view === "chart" && (
        <WisStockOverseasChart rows={rows} eras={eras} plan={plan} />
      )}
      {market && view === "stocks" && !plan && canManage && (
        <form
          className="wis-stocks__summary wis-stocks__schedule"
          aria-label="4주 해외 상장 일정"
          onSubmit={(event) => {
            event.preventDefault();
            const startsAtMs = Date.parse(`${startsOn}T16:00:00+09:00`);
            if (
              !Number.isFinite(startsAtMs) ||
              new Date(startsAtMs).getUTCDay() !== 1
            ) {
              setError("상장 시작일은 월요일로 선택해 주세요.");
              return;
            }
            void run(
              "plan",
              (revision) =>
                activateWisStockOverseasCatalogPlan(
                  { year, semester },
                  revision,
                  startsAtMs,
                ),
              "해외 상장 일정을 적용했습니다.",
            );
          }}
        >
          <strong>4주 해외 상장 일정</strong>
          <InfoHelp
            label="4주 해외 상장 일정"
            sections={[
              {
                items: [
                  "시작일 오후 4시부터 평일 오후 4시~10시 매시 50개 종목을 시대 순서로 상장",
                  "1주 신항로 개척 → 2주 절대 왕정 → 3주 산업 혁명 → 4주 제국주의",
                  "상장 폐지·합병 일정도 함께 적용되며 이미 지난 일정이 있으면 적용 불가",
                  "적용 후에는 '해외 시장 열기'를 눌러야 학생에게 공개",
                  "적용한 시작일은 바꿀 수 없음",
                ],
              },
            ]}
          />
          <label>
            시작일{" "}
            <input
              aria-label="해외 상장 시작일"
              type="date"
              value={startsOn}
              min={`${year}-01-01`}
              max={`${year}-12-31`}
              required
              disabled={!!busy}
              onChange={(event) => setStartsOn(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="wis-stocks__primary"
            disabled={!!busy || conflict}
          >
            {busy === "plan" ? "적용 중…" : "해외 상장 일정 적용"}
          </button>
        </form>
      )}
      {market && view === "stocks" && plan && (
        <div className="wis-stocks__overseas-plan">
          <p className="wis-stocks__summary">
            <span>시작 {when.format(plan.startsAtMs)}</span>
            {market.catalogSchedule?.nextListingAtMs ? (
              <span>
                다음 상장 {when.format(market.catalogSchedule.nextListingAtMs)}
              </span>
            ) : null}
          </p>
          {upcomingExits.length > 0 && (
            <div className="wis-stocks__overseas-exits">
              <h3>다가오는 거래 종료</h3>
              <ul>
                {upcomingExits.map(({ entry, atMs }) => (
                  <li key={entry.id}>
                    <strong>{entry.name}</strong>
                    <span>
                      {exitLabel[entry.exitKind as keyof typeof exitLabel]} ·{" "}
                      {when.format(atMs)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {market && view === "stocks" && (
        <div className="wis-stocks__filters" aria-label="해외 종목 필터">
          <div
            className="wis-stocks__period-filters"
            role="group"
            aria-label="시대 필터"
          >
            <span>시대</span>
            <button
              type="button"
              aria-pressed={era === null}
              onClick={() => setEra(null)}
            >
              전체
            </button>
            {eraCounts.map((item, position) => (
              <button
                type="button"
                key={item.era}
                aria-pressed={era === item.era}
                onClick={() => setEra(item.era)}
              >
                {position + 1}주 {item.era} {item.listed}/{item.total}
              </button>
            ))}
          </div>
          <span className="wis-stocks__filter-count" aria-live="polite">
            전체 {rows.length}개 중 {visibleRows.length}개
          </span>
        </div>
      )}
      {market && view === "stocks" && (
        <div className="wis-stocks__workspace">
          <div className="wis-stocks__watchlist">
            <div className="wis-stocks__list-heading">
              <span>종목</span>
              <span>현재가</span>
              <span>등락</span>
            </div>
            <div
              className="wis-stocks__list"
              role="group"
              aria-label="해외 종목 시세 목록"
              tabIndex={0}
            >
              <button
                type="button"
                className={`wis-stocks__market-row wis-stocks__quote-row${selectedRow === null ? " is-selected" : ""}`}
                aria-pressed={selectedRow === null}
                onClick={() => setSelectedId(null)}
              >
                <span className="wis-stocks__row-name">
                  <strong>{INDEX_NAME}</strong>
                  <span>어스 지수</span>
                </span>
                <span className="wis-stocks__row-price">
                  <strong>
                    {index?.history.length ? quoteNumber(index.value, 2) : "—"}
                  </strong>
                  <span>pt</span>
                </span>
                <span
                  className={`wis-stocks__row-change ${quoteDirection(indexChange)}`}
                >
                  <strong>
                    {indexChange === null ? "—" : signedQuote(indexChange, 2)}
                  </strong>
                  <span>
                    {indexPercent === null
                      ? "—"
                      : `${signedQuote(indexPercent, 2)}%`}
                  </span>
                </span>
              </button>
              {visibleRows.map((row) => {
                const ended = row.stock?.settings.tradingStatus === "GRADUATED";
                const quote =
                  row.stock && !ended
                    ? wisStockQuote(row.stock, market.updatedAtMs)
                    : null;
                return (
                  <button
                    type="button"
                    key={row.entry.id}
                    className={`wis-stocks__row wis-stocks__quote-row${selectedRow?.entry.id === row.entry.id ? " is-selected" : ""}`}
                    aria-pressed={selectedRow?.entry.id === row.entry.id}
                    onClick={() => setSelectedId(row.entry.id)}
                  >
                    <span className="wis-stocks__row-name">
                      <strong>{row.entry.name}</strong>
                      <span>
                        {ended
                          ? exitLabel[
                              row.entry.exitKind as keyof typeof exitLabel
                            ] || "거래 종료"
                          : eras[row.entry.week - 1]}
                      </span>
                    </span>
                    <span className="wis-stocks__row-price">
                      {row.stock ? (
                        <>
                          <strong>{quoteNumber(row.stock.price)}</strong>
                          <span>어스</span>
                        </>
                      ) : (
                        <>
                          <strong>상장 예정</strong>
                          <span>
                            {row.listingAtMs === null
                              ? "일정 적용 전"
                              : compact(row.listingAtMs)}
                          </span>
                        </>
                      )}
                    </span>
                    <span
                      className={`wis-stocks__row-change ${quote ? quoteDirection(quote.change) : "is-flat"}`}
                    >
                      <strong>
                        {quote && quote.change !== null
                          ? signedQuote(quote.change)
                          : "—"}
                      </strong>
                      <span>
                        {ended
                          ? "마지막 가격"
                          : quote && quote.percent !== null
                            ? `${signedQuote(quote.percent, 2)}%`
                            : "—"}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <aside className="wis-stocks__detail" aria-label="선택 종목 그래프">
            {selectedRow?.stock ? (
              <>
                <WisStockMarketOverview
                  stock={selectedRow.stock}
                  asOfMs={market.updatedAtMs}
                  unit="어스"
                  indexName={INDEX_NAME}
                  venue="OVERSEAS"
                />
                {story(selectedRow.entry, false)}
              </>
            ) : selectedRow ? (
              <section
                className="wis-stocks__market-index"
                aria-label={`${selectedRow.entry.name} 상장 예정`}
              >
                <div className="wis-stocks__index-quote">
                  <div className="wis-stocks__index-title">
                    <h3>{selectedRow.entry.name}</h3>
                  </div>
                  <strong>상장 예정</strong>
                  <span>{eras[selectedRow.entry.week - 1]}</span>
                  {selectedRow.listingAtMs !== null && (
                    <time
                      dateTime={new Date(selectedRow.listingAtMs).toISOString()}
                    >
                      {when.format(selectedRow.listingAtMs)} 상장
                    </time>
                  )}
                </div>
                <p className="wis-stocks__detail-description">
                  {selectedRow.entry.tagline}
                </p>
                {story(selectedRow.entry, true)}
              </section>
            ) : (
              <WisStockMarketOverview
                index={index}
                asOfMs={market.updatedAtMs}
                unit="어스"
                indexName={INDEX_NAME}
                venue="OVERSEAS"
              />
            )}
          </aside>
        </div>
      )}
    </section>
  );
}
