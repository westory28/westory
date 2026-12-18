import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { getStudentRouteAccess } from "../../lib/studentMenuAccess";
import {
  STUDENT_WISPI_URL,
  STUDENT_WISPI_VIEWS,
  studentWispiViewSearch,
  type StudentWispiView,
} from "../../lib/studentWisStockTypes";
import {
  useStudentWisStockStatus,
  useWisStockFxRate,
} from "../../hooks/useStudentWisStocks";
import { getYearSemester } from "../../lib/semesterScope";
import {
  DOMESTIC_STOCK_VENUE,
  OVERSEAS_STOCK_VENUE,
} from "../../lib/studentWisStockVenue";
import StudentWisStockRanking from "./components/wispi/StudentWisStockRanking";
import StudentWisStockReadStatus from "./components/wispi/StudentWisStockReadStatus";
import StudentWisStockMarketView from "./components/wispi/StudentWisStockMarketView";
import StudentWisStockAccountPanel from "./components/wispi/StudentWisStockAccountPanel";
import StudentWisStockAccountSwitch from "./components/wispi/StudentWisStockAccountSwitch";
import StudentWisStockOverseasAccountPanel from "./components/wispi/StudentWisStockOverseasAccountPanel";
import StudentWisStockExchangePanel from "./components/wispi/StudentWisStockExchangePanel";
import { WisStockVenueContext } from "./components/wispi/wisStockVenueContext";
import StudentWisStockPinGate from "./components/wispi/StudentWisStockPinGate";
import { WIS_STOCK_FX_DEFAULT_FEE_BPS } from "../../../functions/wisStockFx.mjs";
import WisStockMarketSwitch, {
  type WisStockMarketVenue,
} from "../../components/common/WisStockMarketSwitch";
import "./components/wispi/studentWisStocks.css";

const money = (value: number) => value.toLocaleString("ko-KR");
type View = StudentWispiView;
const isView = (value: string | null): value is View =>
  STUDENT_WISPI_VIEWS.some((view) => view.id === value);

export default function StudentWisStocks() {
  const { currentUser, authGeneration, config, menuConfig } = useAuth();
  const scope = getYearSemester(config);
  const [params, setParams] = useSearchParams();
  // A tab hidden in the sitemap is also hidden here, so it never sends the
  // student to the hidden-menu redirect.
  const views = STUDENT_WISPI_VIEWS.filter(
    (view) =>
      getStudentRouteAccess(
        {
          pathname: STUDENT_WISPI_URL,
          search: studentWispiViewSearch(view.id),
        },
        config,
        menuConfig,
      ).allowed,
  );
  const requested = params.get("tab");
  // The former 해외 주식 submenu address opens 주식 시장 on 해외 주식.
  const legacyOverseas = requested === "overseas";
  const tab: View = isView(requested)
    ? requested
    : views.some((view) => view.id === "market")
      ? "market"
      : (views[0]?.id ?? "market");
  // 국내/해외 is screen state shared by 주식 시장 and 주식 계좌, so the
  // sidebar addresses stay one `?tab=` each.
  const [venue, setVenue] = useState<WisStockMarketVenue>(() =>
    legacyOverseas || params.get("account") === "yus" ? "OVERSEAS" : "DOMESTIC",
  );
  useEffect(() => {
    if (legacyOverseas) {
      setVenue("OVERSEAS");
      setParams(new URLSearchParams(), { replace: true });
    }
  }, [legacyOverseas, setParams]);
  const go = (next: View, nextVenue?: WisStockMarketVenue) => {
    if (nextVenue) setVenue(nextVenue);
    if (next === tab) return;
    const search = new URLSearchParams();
    if (next !== "market") search.set("tab", next);
    setParams(search);
  };
  const status = useStudentWisStockStatus();
  const overseasStatus = useStudentWisStockStatus(true, OVERSEAS_STOCK_VENUE);
  const opened = status.data?.studentOpen === true;
  const overseasOpened = overseasStatus.data?.studentOpen === true;
  const fx = useWisStockFxRate(opened && overseasOpened);
  const ownerKey = `${currentUser?.uid}:${scope.year}:${scope.semester}`;
  // A reconnect (returning to the browser tab, network change) briefly reloads
  // the public status. Views opened before stay mounted but hidden meanwhile,
  // so an open ticket, search, filter or draft amount survives.
  const keptOwner = useRef("");
  if (opened) keptOwner.current = ownerKey;
  else if (status.status !== "loading") keptOwner.current = "";
  const showStage =
    opened || (status.status === "loading" && keptOwner.current === ownerKey);
  const keptOverseasOwner = useRef("");
  if (overseasOpened) keptOverseasOwner.current = ownerKey;
  else if (overseasStatus.status !== "loading") keptOverseasOwner.current = "";
  const showOverseas =
    overseasOpened ||
    (overseasStatus.status === "loading" &&
      keptOverseasOwner.current === ownerKey);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [tab]);
  const tradingEnabled =
    opened && status.status === "ready" && !status.data.halted;
  const overseasTradingEnabled =
    overseasOpened &&
    overseasStatus.status === "ready" &&
    !overseasStatus.data.halted;
  // The 어스 side of the account exists once the overseas market has opened.
  const venueTab = tab === "market" || (tab === "account" && overseasOpened);
  const activeOverseas = venueTab && venue === "OVERSEAS";
  const stopped = activeOverseas
    ? overseasOpened && overseasStatus.data?.halted === true
    : tab !== "exchange" && opened && status.data?.halted === true;
  const rate = fx.status === "ready" && fx.data ? fx.data : null;
  return (
    <main className="ws-page student-wispi">
      <header className="ws-page-header student-wispi-header">
        <h1>위스피(WsPI)</h1>
        {rate &&
          opened &&
          tab !== "exchange" &&
          (views.some((view) => view.id === "exchange") ? (
            <button
              type="button"
              className="student-wispi-fx-chip"
              onClick={() => go("exchange")}
              aria-label={`오늘 환율 1,000어스 = ${money(rate.rate)}위스, 환전소로 이동`}
            >
              오늘 환율
              <strong>1,000어스 = {money(rate.rate)}위스</strong>
            </button>
          ) : (
            <p className="student-wispi-fx-chip">
              오늘 환율
              <strong>1,000어스 = {money(rate.rate)}위스</strong>
            </p>
          ))}
      </header>
      <StudentWisStockReadStatus
        loading={status.status === "loading"}
        error={status.error}
        label="위스피"
        retry={status.retry}
      />
      {status.status === "ready" && !opened && (
        <p>아직 위스피가 열리지 않았습니다.</p>
      )}
      {showStage && (
        <StudentWisStockPinGate>
          <nav
            className="ws-page-tabs"
            aria-label="위스피 메뉴"
            hidden={!opened}
          >
            {views.map((view) => (
              <button
                type="button"
                key={view.id}
                aria-pressed={tab === view.id}
                aria-current={tab === view.id ? "page" : undefined}
                onClick={() => go(view.id)}
              >
                {view.label}
              </button>
            ))}
          </nav>
          {tab === "market" && (
            <div hidden={!opened}>
              <WisStockMarketSwitch
                value={venue}
                onChange={setVenue}
                label="주식 시장 선택"
              />
            </div>
          )}
          {/* Outside the stage, so a halted market never blocks the other account. */}
          {tab === "account" && (
            <div hidden={!opened}>
              <StudentWisStockAccountSwitch
                key={ownerKey}
                value={activeOverseas ? "OVERSEAS" : "DOMESTIC"}
                onChange={setVenue}
                overseasOpened={overseasOpened}
                rate={rate?.rate ?? null}
              />
            </div>
          )}
          <div className="student-wispi-stage" hidden={!opened}>
            <div
              className={
                stopped
                  ? "student-wispi-content is-stopped"
                  : "student-wispi-content"
              }
              aria-hidden={stopped || undefined}
              ref={(node) => {
                if (node) node.inert = stopped;
              }}
            >
              {tab === "market" && venue === "DOMESTIC" && (
                <WisStockVenueContext.Provider value={DOMESTIC_STOCK_VENUE}>
                  <StudentWisStockMarketView
                    key={`${ownerKey}:DOMESTIC`}
                    scope={scope}
                    ownerKey={ownerKey}
                    tradingEnabled={tradingEnabled}
                    tradingEpoch={status.data?.tradingEpoch}
                    onOpenAccount={() => go("account", "DOMESTIC")}
                    onOpenExchange={() => go("exchange")}
                  />
                </WisStockVenueContext.Provider>
              )}
              {tab === "market" && venue === "OVERSEAS" && (
                <>
                  {overseasStatus.status !== "ready" && (
                    <StudentWisStockReadStatus
                      loading={overseasStatus.status === "loading"}
                      error={overseasStatus.error}
                      label="해외 주식"
                      retry={overseasStatus.retry}
                    />
                  )}
                  {showOverseas ? (
                    <div hidden={!overseasOpened}>
                      <WisStockVenueContext.Provider
                        value={OVERSEAS_STOCK_VENUE}
                      >
                        <StudentWisStockMarketView
                          key={`${ownerKey}:OVERSEAS`}
                          scope={scope}
                          ownerKey={ownerKey}
                          tradingEnabled={overseasTradingEnabled}
                          tradingEpoch={overseasStatus.data?.tradingEpoch}
                          onOpenAccount={() => go("account", "OVERSEAS")}
                          onOpenExchange={() => go("exchange")}
                        />
                      </WisStockVenueContext.Provider>
                    </div>
                  ) : (
                    overseasStatus.status === "ready" && (
                      <p className="student-wispi-muted">
                        아직 해외 주식 시장이 열리지 않았습니다.
                      </p>
                    )
                  )}
                </>
              )}
              {tab === "account" && (
                <div className="student-wispi-account-panel">
                  {activeOverseas ? (
                    <StudentWisStockOverseasAccountPanel
                      key={ownerKey}
                      scope={scope}
                      ownerKey={ownerKey}
                      tradingEnabled={overseasTradingEnabled}
                      tradingEpoch={overseasStatus.data?.tradingEpoch}
                      onOpenExchange={() => go("exchange")}
                    />
                  ) : (
                    <StudentWisStockAccountPanel
                      key={ownerKey}
                      active
                      tradingEnabled={tradingEnabled}
                      tradingEpoch={status.data?.tradingEpoch}
                    />
                  )}
                </div>
              )}
              {tab === "exchange" && (
                <StudentWisStockExchangePanel
                  key={ownerKey}
                  scope={scope}
                  ownerKey={ownerKey}
                  overseasOpened={overseasOpened}
                  exchangeOpen={tradingEnabled && overseasTradingEnabled}
                  feeBps={
                    status.data?.exchangeFeeBps ?? WIS_STOCK_FX_DEFAULT_FEE_BPS
                  }
                />
              )}
              {tab === "ranking" && tradingEnabled && (
                <StudentWisStockRanking
                  key={`${ownerKey}:${authGeneration}:${status.data?.tradingEpoch}`}
                  {...scope}
                />
              )}
            </div>
            {stopped && (
              <div className="student-wispi-stopped" role="alert">
                <strong>
                  {activeOverseas
                    ? "해외 주식 거래가 중지되었습니다."
                    : "위스피의 거래가 중지되었습니다."}
                </strong>
              </div>
            )}
          </div>
        </StudentWisStockPinGate>
      )}
    </main>
  );
}
