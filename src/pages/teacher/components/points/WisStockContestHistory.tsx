import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { InlineLoading } from "../../../../components/common/LoadingState";
import RefreshButton from "../../../../components/common/RefreshButton";
import WisStockLoadMore from "../../../../components/common/WisStockLoadMore";
import AvatarPlaceholder from "../../../../features/avatar/AvatarPlaceholder";
import {
  listWisStockContests,
  wisStockContestErrorMessage,
  type WisStockContest,
  type WisStockContestClass,
  type WisStockContestCursor,
  type WisStockContestRow,
} from "../../../../lib/wisStockContestClient";
import WisStockContestCeremony from "./WisStockContestCeremony";
import {
  contestClassLabel,
  contestPeriod,
  contestWeightLabel,
} from "./WisStockContestPanel";
import {
  createWisStockContestSound,
  type WisStockContestSound,
} from "./wisStockContestSound";
// The replayed ceremony uses the display's dark frame and its own styles.
import "./WisStockExchangeDisplay.css";
import "./WisStockContest.css";
import "./WisStockContestHistory.css";

const ALL = "all";
const money = (value: number) => value.toLocaleString("ko-KR");
const signedMoney = (value: number) => `${value > 0 ? "+" : ""}${money(value)}`;
const percent = (bps: number) =>
  `${bps > 0 ? "+" : ""}${(bps / 100).toLocaleString("ko-KR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
const points = (score: number) =>
  `${(score / 100).toLocaleString("ko-KR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}점`;
const tone = (value: number) =>
  value > 0 ? "is-up" : value < 0 ? "is-down" : "is-flat";
const placeLabel = (row: WisStockContestRow, rows: WisStockContestRow[]) =>
  `${rows.filter((item) => item.rank === row.rank).length > 1 ? "공동 " : ""}${row.rank}위`;
const classFilter = (key: string) => {
  if (key === ALL) return {};
  const [grade, classNumber] = key.split(":");
  return { grade, classNumber };
};

function RankAvatar({ row }: { row: WisStockContestRow }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="wis-contest-history__avatar">
      {row.avatarUrl && !failed ? (
        <img
          src={row.avatarUrl}
          alt=""
          width={30}
          height={40}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <AvatarPlaceholder />
      )}
    </span>
  );
}

/** The display's ceremony, over the whole screen, for one finished contest. */
function CeremonyReplay({
  contest,
  sound,
  onClose,
}: {
  contest: WisStockContest;
  sound: WisStockContestSound;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Read while rendering, before the ceremony moves focus to its close button.
  const [opener] = useState(() => document.activeElement);
  // The ceremony mounts once the dialog is open, so its own focus stays put.
  const [shown, setShown] = useState(false);
  const ceremony = useMemo(
    () => ({ phase: "ready" as const, contest }),
    [contest],
  );
  useLayoutEffect(() => {
    const modal = dialog.current!;
    const overflow = document.body.style.overflow;
    modal.showModal();
    document.body.style.overflow = "hidden";
    setShown(true);
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [opener]);
  return createPortal(
    <dialog
      ref={dialog}
      className="wis-exchange-dialog"
      aria-label={`${contestClassLabel(contest)} 위스피 대회 시상식`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="wis-exchange">
        {shown && (
          <WisStockContestCeremony
            ceremony={ceremony}
            sound={sound}
            soundOn
            onRetry={() => {}}
            onClose={onClose}
          />
        )}
      </div>
    </dialog>,
    document.body,
  );
}

function ContestRanking({
  contest,
  onReplay,
}: {
  contest: WisStockContest;
  onReplay: () => void;
}) {
  const result = contest.result!;
  const { rows } = result;
  // Students without a contest trade follow the ranking (kept since 2026-12-14).
  const idle = result.idle ?? [];
  return (
    <>
      <div className="wis-contest-history__detail-head">
        <span>거래 {money(result.tradeCount)}회</span>
        {rows.length > 0 && (
          <button
            type="button"
            className="wis-contest-history__replay"
            onClick={onReplay}
          >
            시상식 다시 보기
          </button>
        )}
      </div>
      {rows.length + idle.length === 0 ? (
        <p className="wis-contest-history__none">
          대회 시간 동안 체결된 거래가 없습니다.
        </p>
      ) : (
        <div
          className="wis-contest-history__table"
          role="region"
          tabIndex={0}
          aria-label={`${contestClassLabel(contest)} 대회 순위`}
        >
          <table>
            <thead>
              <tr>
                <th scope="col">순위</th>
                <th scope="col">번호</th>
                <th scope="col">이름</th>
                <th scope="col">순이익</th>
                <th scope="col">수익률</th>
                <th scope="col">점수</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  className={
                    row.rank <= 3 ? `is-top is-rank-${row.rank}` : undefined
                  }
                >
                  <td>
                    <span className="wis-contest-history__rank">
                      {placeLabel(row, rows)}
                    </span>
                  </td>
                  <td>{row.studentNumber || "—"}</td>
                  <td>
                    <span className="wis-contest-history__name">
                      {row.rank <= 3 && <RankAvatar row={row} />}
                      <strong>{row.displayName}</strong>
                    </span>
                  </td>
                  <td className={tone(row.netProfit)}>
                    {signedMoney(row.netProfit)}
                    <small> 위스</small>
                  </td>
                  <td className={tone(row.returnBps)}>
                    {percent(row.returnBps)}
                  </td>
                  <td>{points(row.score)}</td>
                </tr>
              ))}
              {idle.map((student) => (
                <tr key={student.key} className="is-idle">
                  <td>—</td>
                  <td>{student.studentNumber || "—"}</td>
                  <td>
                    <span className="wis-contest-history__name">
                      <strong>{student.displayName}</strong>
                    </span>
                  </td>
                  <td colSpan={3}>거래 없음</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** 교사 위스피 `대회` 탭: 끝난 학급 대회 기록. Reads one page when opened. */
export default function WisStockContestHistory({
  year,
  semester,
}: {
  year: string;
  semester: string;
}) {
  const scope = useMemo(() => ({ year, semester }), [year, semester]);
  const baseId = useId();
  const [classes, setClasses] = useState<WisStockContestClass[]>([]);
  const [classKey, setClassKey] = useState(ALL);
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState("");
  const [contests, setContests] = useState<WisStockContest[]>([]);
  const [nextCursor, setNextCursor] = useState<WisStockContestCursor | null>(
    null,
  );
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState("");
  const [openIds, setOpenIds] = useState<ReadonlySet<string>>(new Set());
  const [replay, setReplay] = useState<WisStockContest | null>(null);
  // Answers to an earlier filter or a closed tab are dropped.
  const request = useRef(0);
  const sound = useMemo(() => createWisStockContestSound(), []);
  useEffect(() => () => sound.close(), [sound]);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );

  const load = useCallback(
    async (key: string) => {
      const sequence = ++request.current;
      setStatus("loading");
      setError("");
      setMoreError("");
      setMoreLoading(false);
      try {
        const page = await listWisStockContests(scope, classFilter(key));
        if (sequence !== request.current) return;
        if (page.classes) setClasses(page.classes);
        setContests(page.contests);
        setNextCursor(page.nextCursor);
        setStatus("ready");
      } catch (failure) {
        if (sequence !== request.current) return;
        setError(wisStockContestErrorMessage(failure));
        setStatus("error");
      }
    },
    [scope],
  );
  useEffect(() => {
    void load(classKey);
  }, [load, classKey]);

  const loadMore = async () => {
    if (!nextCursor || moreLoading) return;
    const sequence = request.current;
    setMoreLoading(true);
    setMoreError("");
    try {
      const page = await listWisStockContests(scope, {
        ...classFilter(classKey),
        cursor: nextCursor,
      });
      if (sequence !== request.current) return;
      setContests((list) => [
        ...list,
        ...page.contests.filter(
          (item) => !list.some((known) => known.id === item.id),
        ),
      ]);
      setNextCursor(page.nextCursor);
    } catch (failure) {
      if (sequence === request.current)
        setMoreError(wisStockContestErrorMessage(failure));
    } finally {
      if (sequence === request.current) setMoreLoading(false);
    }
  };

  const toggle = (id: string) =>
    setOpenIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <section className="wis-contest-history" aria-labelledby={`${baseId}-h`}>
      <h2 id={`${baseId}-h`} className="sr-only">
        대회
      </h2>
      <div className="wis-contest-history__toolbar">
        <label>
          학급
          <select
            value={classKey}
            onChange={(event) => {
              setOpenIds(new Set());
              setClassKey(event.target.value);
            }}
          >
            <option value={ALL}>전체</option>
            {classes.map((item) => (
              <option
                key={`${item.grade}:${item.classNumber}`}
                value={`${item.grade}:${item.classNumber}`}
              >
                {contestClassLabel(item)}
              </option>
            ))}
          </select>
        </label>
        <RefreshButton
          label="대회 기록 새로고침"
          loading={status === "loading"}
          onClick={() => load(classKey)}
        />
      </div>
      {status === "error" && (
        <div
          className="wis-stocks__error wis-contest-history__error"
          role="alert"
        >
          <p>{error}</p>
          <button type="button" onClick={() => void load(classKey)}>
            다시 조회
          </button>
        </div>
      )}
      {status === "loading" && <InlineLoading />}
      {status === "ready" &&
        (contests.length === 0 ? (
          <p className="ws-surface wis-contest-history__empty">
            끝난 대회가 없습니다.
          </p>
        ) : (
          <div className="ws-surface wis-contest-history__surface">
            <ol className="wis-contest-history__list">
              {contests.map((contest) => {
                const open = openIds.has(contest.id);
                const panelId = `${baseId}-${contest.id}`;
                const early =
                  contest.endedAtMs !== undefined &&
                  contest.endedAtMs < contest.endsAtMs;
                return (
                  <li key={contest.id}>
                    <button
                      type="button"
                      className="wis-contest-history__summary"
                      aria-expanded={open}
                      aria-controls={open ? panelId : undefined}
                      onClick={() => toggle(contest.id)}
                    >
                      <strong className="wis-contest-history__class">
                        {contestClassLabel(contest)}
                      </strong>
                      <time
                        className="wis-contest-history__period"
                        dateTime={new Date(contest.startedAtMs).toISOString()}
                      >
                        {contestPeriod(contest)}
                      </time>
                      <span className="wis-contest-history__meta">
                        <span>
                          {contest.durationMinutes}분
                          {early ? " · 조기 종료" : ""}
                        </span>
                        <span>{contestWeightLabel(contest)}</span>
                        <span>
                          참가 {contest.result?.participantCount ?? 0}명 /{" "}
                          {contest.result?.classSize ?? 0}명
                        </span>
                      </span>
                      <svg
                        className="wis-contest-history__chevron"
                        width="20"
                        height="20"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m6 9 6 6 6-6" />
                      </svg>
                    </button>
                    {open && (
                      <div id={panelId} className="wis-contest-history__detail">
                        <ContestRanking
                          contest={contest}
                          onReplay={() => {
                            sound.prime();
                            setReplay(contest);
                          }}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            {moreError && (
              <div
                className="wis-stocks__error wis-contest-history__error"
                role="alert"
              >
                <p>{moreError}</p>
                <button type="button" onClick={() => void loadMore()}>
                  다시 조회
                </button>
              </div>
            )}
            {nextCursor && !moreError && (
              <WisStockLoadMore
                onClick={() => void loadMore()}
                loading={moreLoading}
              />
            )}
          </div>
        ))}
      {replay && (
        <CeremonyReplay
          key={replay.id}
          contest={replay}
          sound={sound}
          onClose={() => setReplay(null)}
        />
      )}
    </section>
  );
}
