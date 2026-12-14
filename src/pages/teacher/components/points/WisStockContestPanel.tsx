import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { InfoHelpIcon } from "../../../../components/common/InfoHelp";
import type {
  WisStockContest,
  WisStockContestClass,
} from "../../../../lib/wisStockContestClient";
import type { useWisStockContest } from "./useWisStockContest";

type Contest = ReturnType<typeof useWisStockContest>;

const DURATIONS = [10, 20, 30, 40] as const;
const WEIGHTS = [70, 50, 30] as const;
const dateTime = new Intl.DateTimeFormat("ko-KR", {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Seoul",
});

export const contestClassLabel = (item: WisStockContestClass) =>
  `${item.grade}학년 ${item.classNumber}반`;
export const contestWeightLabel = (contest: {
  profitWeight: number;
  returnWeight: number;
}) =>
  `순이익 ${contest.profitWeight / 10} : 수익률 ${contest.returnWeight / 10}`;
export const contestClock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
};
export const contestPeriod = (contest: WisStockContest) =>
  `${dateTime.format(contest.startedAtMs)}~${dateTime
    .format(contest.endedAtMs ?? contest.endsAtMs)
    .replace(/^.*\s(?=\d{2}:\d{2}$)/, "")}`;

/** Click-only scoring help that stays inside the fullscreen display. */
function ContestHelp() {
  const id = useId();
  const root = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open]);
  return (
    <span
      ref={root}
      className="wis-exchange__quote-help wis-contest-help"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label="대회 순위 계산 방법"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <InfoHelpIcon />
      </button>
      {open && (
        <span id={id} role="tooltip" className="wis-contest-help__content">
          <span>대회 시간 안에 체결된 국내 주식 거래만 셉니다.</span>
          <span>
            순이익: 대회 중 산 주식은 산 값(수수료 포함), 대회 전부터 가진
            주식은 시작 시각 가격이 원가입니다. 남은 주식은 종료 시각 시세로
            평가합니다.
          </span>
          <span>수익률: 순이익 ÷ 대회 중 가장 많이 들어가 있던 원가</span>
          <span>
            점수: 학급 안에서 두 값을 각각 0~100점으로 바꿔 정한 비율대로
            더합니다.
          </span>
        </span>
      )}
    </span>
  );
}

/** Two clicks within a few seconds; fullscreen has no native confirm dialog. */
function ConfirmButton({
  label,
  confirmLabel,
  disabled,
  onConfirm,
  className,
}: {
  label: string;
  confirmLabel: string;
  disabled?: boolean;
  onConfirm: () => void;
  className?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [armed]);
  return (
    <button
      type="button"
      className={`${className ?? ""}${armed ? " is-armed" : ""}`}
      disabled={disabled}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
    >
      {armed ? confirmLabel : label}
    </button>
  );
}

/** The running contest under the board's title bar: class, countdown and 발표. */
export function WisStockContestStrip({
  contest,
  remainingMs,
  onFinish,
  settling,
}: {
  contest: WisStockContest;
  remainingMs: number;
  onFinish: () => void;
  settling: boolean;
}) {
  const over = remainingMs <= 0;
  return (
    <section
      className={
        "wis-contest-strip" +
        (over ? " is-over" : remainingMs <= 60_000 ? " is-closing" : "")
      }
      aria-label="진행 중인 위스피 대회"
    >
      <strong className="wis-contest-strip__title">
        <span aria-hidden="true">🏆</span> 위스피 대회
      </strong>
      <span className="wis-contest-strip__class">
        {contestClassLabel(contest)}
      </span>
      <span className="wis-contest-strip__weight">
        {contestWeightLabel(contest)}
      </span>
      <span className="wis-contest-strip__timer" role="timer">
        <small>{over ? "시간 종료" : "남은 시간"}</small>
        <b>{contestClock(remainingMs)}</b>
      </span>
      <ConfirmButton
        className="wis-contest-strip__finish"
        label={over ? "결과 발표" : "지금 종료"}
        confirmLabel="한 번 더 누르면 발표"
        disabled={settling}
        onConfirm={onFinish}
      />
    </section>
  );
}

/** Opens a contest for a class, ends or cancels one, and replays past results. */
export default function WisStockContestPanel({
  contest,
  preferredClassKey,
  marketNotice,
  onPrimeSound,
  onClose,
}: {
  contest: Contest;
  preferredClassKey: string;
  /** Why trading may be impossible right now; empty while the market trades. */
  marketNotice: string;
  onPrimeSound: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const card = useRef<HTMLDivElement>(null);
  const [classKey, setClassKey] = useState(preferredClassKey);
  const [duration, setDuration] = useState<number>(30);
  const [profitWeight, setProfitWeight] = useState<number>(50);
  const { classes, running, finished, status } = contest;
  useEffect(() => {
    if (
      classes.length &&
      !classes.some((item) => `${item.grade}:${item.classNumber}` === classKey)
    )
      setClassKey(`${classes[0].grade}:${classes[0].classNumber}`);
  }, [classes, classKey]);
  useLayoutEffect(() => {
    card.current?.focus();
  }, []);
  const [grade, classNumber] = classKey.split(":");
  const busyClass = running.find(
    (item) => item.grade === grade && item.classNumber === classNumber,
  );
  return (
    <div
      className="wis-contest-panel"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={card}
        className="wis-contest-panel__card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="wis-contest-panel__head">
          <h3 id={titleId}>위스피 대회</h3>
          <ContestHelp />
          <button
            type="button"
            className="wis-contest-panel__close"
            aria-label="대회 창 닫기"
            onClick={onClose}
          >
            <span aria-hidden="true">×</span>
          </button>
        </header>
        {status === "loading" && (
          <p className="wis-contest-panel__muted" role="status">
            대회 정보를 불러오는 중입니다.
          </p>
        )}
        {status === "error" && (
          <p className="wis-contest-panel__error" role="alert">
            {contest.loadError}
            <button type="button" onClick={() => void contest.reload()}>
              다시 불러오기
            </button>
          </p>
        )}
        {contest.actionError && (
          <p className="wis-contest-panel__error" role="alert">
            {contest.actionError}
          </p>
        )}
        {running.map((item) => (
          <section
            key={item.id}
            className="wis-contest-panel__running"
            aria-label={`${contestClassLabel(item)} 진행 중인 대회`}
          >
            <div>
              <strong>{contestClassLabel(item)} 진행 중</strong>
              <span>
                {contestWeightLabel(item)} · {item.durationMinutes}분 ·{" "}
                {dateTime.format(item.endsAtMs)} 종료
              </span>
            </div>
            <div className="wis-contest-panel__actions">
              <ConfirmButton
                label="지금 종료하고 발표"
                confirmLabel="한 번 더 누르면 발표"
                disabled={contest.busy}
                onConfirm={() => {
                  onPrimeSound();
                  onClose();
                  void contest.finish(item);
                }}
              />
              <ConfirmButton
                className="is-quiet"
                label="대회 취소"
                confirmLabel="한 번 더 누르면 취소"
                disabled={contest.busy}
                onConfirm={() => void contest.cancel(item)}
              />
            </div>
          </section>
        ))}
        {status === "ready" && (
          <form
            className="wis-contest-panel__form"
            onSubmit={(event) => {
              event.preventDefault();
              if (busyClass || contest.busy) return;
              onPrimeSound();
              void contest
                .start({
                  grade,
                  classNumber,
                  durationMinutes: duration,
                  profitWeight,
                })
                .then((ok) => {
                  if (ok) onClose();
                });
            }}
          >
            <label className="wis-contest-panel__field">
              <span>학급</span>
              <select
                value={classKey}
                onChange={(event) => {
                  contest.clearActionError();
                  setClassKey(event.target.value);
                }}
              >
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
            <div
              className="wis-contest-panel__field"
              role="group"
              aria-label="대회 시간"
            >
              <span>시간</span>
              <div className="wis-contest-panel__chips">
                {DURATIONS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={duration === value}
                    onClick={() => setDuration(value)}
                  >
                    {value}분
                  </button>
                ))}
              </div>
            </div>
            <div
              className="wis-contest-panel__field"
              role="group"
              aria-label="순위 비율"
            >
              <span>순이익 : 수익률</span>
              <div className="wis-contest-panel__chips">
                {WEIGHTS.map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={profitWeight === value}
                    aria-label={contestWeightLabel({
                      profitWeight: value,
                      returnWeight: 100 - value,
                    })}
                    onClick={() => setProfitWeight(value)}
                  >
                    {value / 10} : {(100 - value) / 10}
                  </button>
                ))}
              </div>
            </div>
            {marketNotice && (
              <p className="wis-contest-panel__notice">{marketNotice}</p>
            )}
            <button
              type="submit"
              className="wis-contest-panel__start"
              disabled={!classes.length || Boolean(busyClass) || contest.busy}
            >
              {busyClass ? "이 학급은 대회 진행 중" : "대회 시작"}
            </button>
          </form>
        )}
        {finished.length > 0 && (
          <section
            className="wis-contest-panel__history"
            aria-label="지난 대회"
          >
            <h4>지난 대회</h4>
            <ul>
              {finished.map((item) => (
                <li key={item.id}>
                  <span>
                    <strong>{contestClassLabel(item)}</strong>{" "}
                    {contestPeriod(item)} · 참가{" "}
                    {item.result?.participantCount ?? 0}명
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onPrimeSound();
                      onClose();
                      contest.showResult(item);
                    }}
                  >
                    결과 보기
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
