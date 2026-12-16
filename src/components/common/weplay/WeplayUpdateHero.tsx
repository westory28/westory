import { Link } from "react-router-dom";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { WeplayCatalogGameId } from "../../../lib/weplay";
import { latestWeplayUpdates } from "./weplayUpdates";
import type { WeplayNewsEntries } from "./weplayNews";
import { rhythmAsset } from "./rhythm/RhythmArt";
import { jumakArt } from "./jumak/JumakArt";
import { yongmoArt } from "./yongmo/YongmoArt";
import { prepareWeplayIntroAudio } from "./weplayIntroAudio";
import "./weplay-update-hero.css";

const AUTOPLAY_MS = 6000;
const BASE = import.meta.env.BASE_URL;
// Same address as the list's cover picture, so the banner reuses it.
const NAVAL_COVER = `${BASE}assets/weplay/naval/catalog-yi-sunsin.webp?v=sujagi-2`;
// The yut banner has its own scene: four of the shop's sets leave the horse's
// hand one after another each time the slide comes up (weplay-update-hero.css).
const YUT_BANNER = `${BASE}assets/weplay/yut/banner-`;
const YUT_BANNER_STICKS = [
  { set: "frost", width: 440, height: 423 },
  { set: "candy", width: 434, height: 440 },
  { set: "ember", width: 426, height: 440 },
  { set: "dragon", width: 440, height: 431 },
] as const;

const PANEL: Record<WeplayCatalogGameId, string> = {
  "history-rain": "#0f2740",
  "joseon-yut": "#2b2342",
  "gungdeok-rock": "#164c35",
  "bbang-jumak": "#4a2b18",
  "yongmo-pagi": "#0c171c",
};

export type WeplayHeroGame = {
  id: WeplayCatalogGameId;
  name: string;
  available: boolean;
};

const formatDate = (date: string) => {
  const [, month, day] = date.split("-").map(Number);
  return `${month}월 ${day}일`;
};

function YutHeroArt() {
  return (
    <div className="weplay-hero-yut">
      <div className="weplay-hero-yut-stage">
        <img
          className="weplay-hero-yut-scene"
          src={`${YUT_BANNER}throw.webp`}
          alt=""
          width={1600}
          height={905}
          draggable={false}
        />
        {YUT_BANNER_STICKS.map(({ set, width, height }) => (
          <span key={set} className="weplay-hero-yut-stick" data-set={set}>
            <img
              src={`${YUT_BANNER}stick-${set}.webp`}
              alt=""
              width={width}
              height={height}
              draggable={false}
            />
          </span>
        ))}
      </div>
    </div>
  );
}

function HeroArt({ gameId }: { gameId: WeplayCatalogGameId }) {
  if (gameId === "joseon-yut") return <YutHeroArt />;
  if (gameId === "gungdeok-rock")
    return (
      <div
        className="weplay-hero-rhythm"
        style={
          {
            "--hero-rhythm-bg": `url("${rhythmAsset("bg-stage")}")`,
          } as CSSProperties
        }
      >
        <img
          className="weplay-hero-rhythm-note weplay-hero-rhythm-note--one"
          src={rhythmAsset("note-center")}
          alt=""
          width={128}
          height={128}
          draggable={false}
        />
        <img
          className="weplay-hero-rhythm-note weplay-hero-rhythm-note--two"
          src={rhythmAsset("note-rim")}
          alt=""
          width={128}
          height={128}
          draggable={false}
        />
        <img
          className="weplay-hero-rhythm-mascot"
          src={rhythmAsset("mascot")}
          alt=""
          width={512}
          height={512}
          draggable={false}
        />
      </div>
    );
  const [src, width, height] =
    gameId === "bbang-jumak"
      ? [jumakArt("cover"), 960, 720]
      : gameId === "yongmo-pagi"
        ? [yongmoArt("cover"), 1600, 905]
        : [NAVAL_COVER, 960, 720];
  return (
    <img src={src} alt="" width={width} height={height} draggable={false} />
  );
}

export default function WeplayUpdateHero({
  portal,
  games,
  edits,
  onEdit,
  paused = false,
}: {
  portal: "student" | "teacher";
  games: readonly WeplayHeroGame[];
  /** Wording the administrator edited (weplayNews.ts). */
  edits?: WeplayNewsEntries;
  /** Given only to the administrator on the teacher list. */
  onEdit?: (gameId: WeplayCatalogGameId) => void;
  /** Holds the current slide, e.g. while its wording is being edited. */
  paused?: boolean;
}) {
  const baseId = useId();
  const slides = latestWeplayUpdates(
    games.map((game) => game.id),
    edits,
  ).flatMap((update) => {
    const game = games.find((item) => item.id === update.gameId);
    return game ? [{ update, game }] : [];
  });
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [cycle, setCycle] = useState(0);
  const [userPaused, setUserPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== "undefined" && document.hidden,
  );
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  // When the last swipe ended; the click a touch sends right after it is ignored.
  const swipedAt = useRef(0);
  const rootRef = useRef<HTMLElement>(null);
  const active = count ? index % count : 0;
  const running =
    count > 1 &&
    !userPaused &&
    !paused &&
    !hovered &&
    !keyboardFocus &&
    !pageHidden;

  useEffect(() => {
    const onVisibility = () => setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(
      () => setIndex((value) => (value + 1) % count),
      AUTOPLAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [running, active, count, cycle]);
  useEffect(() => {
    // A focused link can disappear with its slide without a blur event.
    if (keyboardFocus && !rootRef.current?.contains(document.activeElement))
      setKeyboardFocus(false);
  }, [keyboardFocus, count, active]);

  if (!count) return null;

  const show = (next: number, focusTab = false) => {
    const target = (next + count) % count;
    setIndex(target);
    setCycle((value) => value + 1);
    if (focusTab) tabRefs.current[target]?.focus();
  };
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const moves: Record<string, number> = {
      ArrowRight: active + 1,
      ArrowLeft: active - 1,
      Home: 0,
      End: count - 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    show(moves[event.key], true);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    swipedAt.current = 0;
    if (event.pointerType === "mouse" || count < 2) return;
    swipe.current = { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    swipedAt.current = performance.now();
    show(dx < 0 ? active + 1 : active - 1);
  };
  const onFocus = (event: FocusEvent<HTMLElement>) => {
    try {
      if (event.target.matches(":focus-visible")) setKeyboardFocus(true);
    } catch {
      // Browsers without :focus-visible pause only on hover.
    }
  };
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null))
      setKeyboardFocus(false);
  };

  return (
    <section
      ref={rootRef}
      className="weplay-hero"
      aria-roledescription="carousel"
      aria-label="위플레이 새 소식"
      data-count={count}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setHovered(false);
      }}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <div
        className="weplay-hero-viewport"
        aria-live={running ? "off" : "polite"}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          swipe.current = null;
        }}
        onClickCapture={(event) => {
          if (!swipedAt.current || performance.now() - swipedAt.current > 600)
            return;
          swipedAt.current = 0;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <div
          className="weplay-hero-track"
          style={{ transform: `translateX(${-active * 100}%)` }}
        >
          {slides.map(({ update, game }, slideIndex) => {
            const current = slideIndex === active;
            return (
              <div
                key={update.gameId}
                id={`${baseId}-slide-${slideIndex}`}
                className="weplay-hero-slide"
                role={count > 1 ? "tabpanel" : "group"}
                aria-roledescription="slide"
                aria-label={`${slideIndex + 1} / ${count}`}
                data-game={update.gameId}
                data-active={current}
                style={
                  {
                    "--hero-panel": PANEL[update.gameId],
                  } as CSSProperties
                }
                {...(current ? {} : { inert: "" })}
              >
                <div className="weplay-hero-art" aria-hidden="true">
                  <HeroArt gameId={update.gameId} />
                </div>
                <div className="weplay-hero-copy">
                  <p className="weplay-hero-meta">
                    <span className="weplay-hero-badge">
                      {update.kind === "new" ? "새 게임" : "업데이트"}
                    </span>
                    <span className="weplay-hero-game">{game.name}</span>
                    <time dateTime={update.date}>
                      {formatDate(update.date)}
                    </time>
                  </p>
                  <h2 className="weplay-hero-headline">{update.headline}</h2>
                  <p className="weplay-hero-summary">{update.summary}</p>
                  {game.available && (
                    <Link
                      className="weplay-hero-cta"
                      aria-label={`${game.name} ${portal === "teacher" ? "게임 관리" : "게임하기"}`}
                      to={`/${portal}/weplay?game=${update.gameId}`}
                      onClick={(event) => {
                        if (
                          portal === "student" &&
                          !event.ctrlKey &&
                          !event.metaKey &&
                          !event.shiftKey &&
                          !event.altKey
                        )
                          prepareWeplayIntroAudio();
                      }}
                    >
                      {portal === "teacher" ? "게임 관리" : "게임하기"}
                      <svg
                        viewBox="0 0 16 16"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M3 8h10M9 4l4 4-4 4" />
                      </svg>
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {onEdit && (
        <button
          type="button"
          className="weplay-hero-edit"
          aria-label={`${slides[active].game.name} 소식 문구 수정`}
          onClick={() => onEdit(slides[active].update.gameId)}
        >
          <svg
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10.5 2.5l3 3L6 13H3v-3z" />
          </svg>
          문구 수정
        </button>
      )}
      {count > 1 && (
        <>
          <div
            className="weplay-hero-tabs"
            role="tablist"
            aria-label="소식 고르기"
            style={{ "--hero-count": count } as CSSProperties}
          >
            {slides.map(({ update, game }, slideIndex) => {
              const current = slideIndex === active;
              return (
                <button
                  key={update.gameId}
                  ref={(node) => {
                    tabRefs.current[slideIndex] = node;
                  }}
                  type="button"
                  role="tab"
                  className="weplay-hero-tab"
                  aria-selected={current}
                  aria-controls={`${baseId}-slide-${slideIndex}`}
                  tabIndex={current ? 0 : -1}
                  onClick={() => show(slideIndex)}
                  onKeyDown={onTabKeyDown}
                >
                  <span className="weplay-hero-tab-label">{game.name}</span>
                  <span
                    // Restart the bar whenever the timer restarts.
                    key={current ? `${active}-${cycle}-${running}` : "idle"}
                    className="weplay-hero-progress"
                    data-running={current && running}
                    style={
                      {
                        "--hero-autoplay": `${AUTOPLAY_MS}ms`,
                      } as CSSProperties
                    }
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="weplay-hero-pause"
            aria-label={userPaused ? "자동 넘김 다시 시작" : "자동 넘김 멈춤"}
            onClick={() => {
              setUserPaused((value) => !value);
              setCycle((value) => value + 1);
            }}
          >
            {userPaused ? (
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden="true"
              >
                <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden="true"
              >
                <path d="M5 3h2v10H5zM9 3h2v10H9z" fill="currentColor" />
              </svg>
            )}
          </button>
        </>
      )}
    </section>
  );
}
