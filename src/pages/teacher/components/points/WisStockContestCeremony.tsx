import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import AvatarPlaceholder from "../../../../features/avatar/AvatarPlaceholder";
// The same royal podium art as the hall of fame, imported directly so the display
// does not load the hall-of-fame Firebase reader.
import podiumArt from "../../../../assets/wis-hall-of-fame-royal-podium.webp";
import type { WisStockContestRow } from "../../../../lib/wisStockContestClient";
import {
  contestClassLabel,
  contestPeriod,
  contestWeightLabel,
} from "./WisStockContestPanel";
import type { WisStockContestCeremony as Ceremony } from "./useWisStockContest";
import type { WisStockContestSound } from "./wisStockContestSound";

const DRUM_MS = 3600;
const QUIET_DRUM_MS = 1600;
const SLOTS = [
  { key: "second", index: 1 },
  { key: "first", index: 0 },
  { key: "third", index: 2 },
] as const;
const ROLL = ["두", "구", "두", "구", "두", "구"];
const CONFETTI = Array.from({ length: 28 }, (_, i) => i);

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

function placeLabel(row: WisStockContestRow, rows: WisStockContestRow[]) {
  const tied = rows.filter((item) => item.rank === row.rank).length > 1;
  return `${tied ? "공동 " : ""}${row.rank}위`;
}

function ContestAvatar({ row }: { row: WisStockContestRow }) {
  const [failed, setFailed] = useState(false);
  return row.avatarUrl && !failed ? (
    <img
      src={row.avatarUrl}
      alt={`${row.displayName} 학생의 아바타`}
      decoding="async"
      onError={() => setFailed(true)}
    />
  ) : (
    <AvatarPlaceholder />
  );
}

/** 두구두구 → 시상대(1~3위) → 4위부터 모든 학생의 두 열 목록(거래 없는 학생은
 * 끝에). Covers the whole display. */
export default function WisStockContestCeremony({
  ceremony,
  sound,
  soundOn,
  onRetry,
  onClose,
}: {
  ceremony: Ceremony;
  sound: WisStockContestSound;
  soundOn: boolean;
  onRetry: () => void;
  onClose: () => void;
}) {
  const root = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [revealed, setRevealed] = useState(false);
  const startedAt = useRef(performance.now());
  const stopRoll = useRef<(() => void) | null>(null);
  const quiet = useRef(
    window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  // Read when the reveal fires; toggling it must not restart the wait.
  const soundOnNow = useRef(soundOn);
  soundOnNow.current = soundOn;
  const { contest } = ceremony;
  const result = ceremony.phase === "ready" ? contest.result : undefined;

  // Everything behind the ceremony leaves the focus order while it is shown.
  useLayoutEffect(() => {
    const self = root.current!;
    const others = Array.from(self.parentElement?.children ?? []).filter(
      (element): element is HTMLElement =>
        element !== self && element instanceof HTMLElement && !element.inert,
    );
    for (const element of others) element.inert = true;
    closeButton.current?.focus();
    return () => {
      for (const element of others) element.inert = false;
    };
  }, []);

  useEffect(() => {
    if (revealed || ceremony.phase === "error" || !soundOn) {
      stopRoll.current?.();
      stopRoll.current = null;
      return;
    }
    if (!stopRoll.current) stopRoll.current = sound.drumroll();
  }, [revealed, ceremony.phase, soundOn, sound]);
  useEffect(
    () => () => {
      stopRoll.current?.();
      stopRoll.current = null;
    },
    [],
  );

  useEffect(() => {
    if (ceremony.phase !== "ready" || revealed) return;
    const wait = Math.max(
      0,
      (quiet.current ? QUIET_DRUM_MS : DRUM_MS) -
        (performance.now() - startedAt.current),
    );
    const timer = window.setTimeout(() => {
      stopRoll.current?.();
      stopRoll.current = null;
      setRevealed(true);
      if (soundOnNow.current) sound.fanfare();
    }, wait);
    return () => window.clearTimeout(timer);
  }, [ceremony.phase, revealed, sound]);

  const rows = result?.rows ?? [];
  const podium = rows.slice(0, 3);
  // Teacher instruction (2026-12-14): every student's record stays listed.
  const rest = rows.slice(3);
  const idle = result?.idle ?? [];
  const title = `${contestClassLabel(contest)} 위스피 대회`;
  return (
    <section
      ref={root}
      className={
        "wis-contest-ceremony" + (revealed ? " is-revealed" : " is-rolling")
      }
      aria-label={`${title} 결과`}
    >
      <button
        ref={closeButton}
        type="button"
        className="wis-contest-ceremony__close"
        onClick={onClose}
        aria-label="대회 결과 닫기"
      >
        <span aria-hidden="true">×</span>{" "}
        <span className="wis-contest-ceremony__close-text">닫기</span>
      </button>
      {!revealed && (
        <div className="wis-contest-ceremony__drum">
          <i
            className="wis-contest-ceremony__beam is-left"
            aria-hidden="true"
          />
          <i
            className="wis-contest-ceremony__beam is-right"
            aria-hidden="true"
          />
          <p className="wis-contest-ceremony__eyebrow">{title}</p>
          {ceremony.phase === "error" ? (
            <div className="wis-contest-ceremony__error" role="alert">
              <p>{ceremony.message}</p>
              <button type="button" onClick={onRetry}>
                다시 집계
              </button>
            </div>
          ) : (
            <>
              <strong className="wis-contest-ceremony__roll" aria-hidden="true">
                {ROLL.map((syllable, index) => (
                  <span
                    key={index}
                    style={{ animationDelay: `${index * 90}ms` }}
                  >
                    {syllable}
                  </span>
                ))}
                <span className="wis-contest-ceremony__dots">…</span>
              </strong>
              <p className="wis-contest-ceremony__status" role="status">
                결과를 집계하고 있습니다
              </p>
            </>
          )}
        </div>
      )}
      {revealed && result && (
        <div className="wis-contest-ceremony__stage">
          <header className="wis-contest-ceremony__head">
            <h2>{title}</h2>
            <p>
              <span>{contestPeriod(contest)}</span>
              <span>
                참가 {result.participantCount}명 / {result.classSize}명
              </span>
              <span>거래 {money(result.tradeCount)}회</span>
              <span>{contestWeightLabel(contest)}</span>
            </p>
          </header>
          {rows.length === 0 ? (
            <p className="wis-contest-ceremony__empty">
              대회 시간 동안 체결된 거래가 없습니다.
            </p>
          ) : (
            <>
              <div className="wis-contest-ceremony__hall">
                <div className="wis-contest-ceremony__scene">
                  <img
                    className="wis-contest-ceremony__art"
                    src={podiumArt}
                    width={1586}
                    height={992}
                    alt=""
                  />
                  <i
                    className="wis-contest-ceremony__spot"
                    aria-hidden="true"
                  />
                  <ol className="wis-contest-ceremony__podium">
                    {SLOTS.map(({ key, index }) => {
                      const row = podium[index];
                      if (!row) return null;
                      return (
                        <li
                          key={key}
                          className={`wis-contest-ceremony__slot is-${key}`}
                          aria-label={`${placeLabel(row, rows)} ${row.displayName}`}
                        >
                          <div className="wis-contest-ceremony__figure">
                            <span className="wis-contest-ceremony__place">
                              {placeLabel(row, rows)}
                            </span>
                            <ContestAvatar row={row} />
                          </div>
                          <div className="wis-contest-ceremony__plate">
                            <strong>{row.displayName}</strong>
                            <b>{points(row.score)}</b>
                            <span>
                              <em className={tone(row.netProfit)}>
                                {signedMoney(row.netProfit)}
                                <small>위스</small>
                              </em>
                              <em className={tone(row.returnBps)}>
                                {percent(row.returnBps)}
                              </em>
                            </span>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  <div
                    className="wis-contest-ceremony__confetti"
                    aria-hidden="true"
                  >
                    {CONFETTI.map((i) => (
                      <i key={i} style={{ "--i": i } as CSSProperties} />
                    ))}
                  </div>
                </div>
              </div>
              {rest.length + idle.length > 0 && (
                <ol
                  className={
                    "wis-contest-ceremony__rest" +
                    (rest.length + idle.length > 8 ? " is-dense" : "")
                  }
                  style={
                    {
                      "--rows": Math.ceil((rest.length + idle.length) / 2),
                    } as CSSProperties
                  }
                  // A long class scrolls inside the list; the keyboard can too.
                  tabIndex={0}
                  aria-label="4위 이하와 거래 없는 학생"
                >
                  {rest.map((row, index) => (
                    <li key={row.key} style={{ "--n": index } as CSSProperties}>
                      <span className="wis-contest-ceremony__rank">
                        {placeLabel(row, rows)}
                      </span>
                      <strong>{row.displayName}</strong>
                      <b>{points(row.score)}</b>
                      <em className={tone(row.netProfit)}>
                        {signedMoney(row.netProfit)}
                        <small>위스</small>
                      </em>
                      <em className={tone(row.returnBps)}>
                        {percent(row.returnBps)}
                      </em>
                      <small className="wis-contest-ceremony__trades">
                        거래 {row.tradeCount}회
                      </small>
                    </li>
                  ))}
                  {idle.map((student, index) => (
                    <li
                      key={student.key}
                      className="is-idle"
                      style={{ "--n": rest.length + index } as CSSProperties}
                    >
                      <span className="wis-contest-ceremony__rank">—</span>
                      <strong>{student.displayName}</strong>
                      <small className="wis-contest-ceremony__trades">
                        거래 없음
                      </small>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
