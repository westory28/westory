import { acquirePageScrollLock } from "../../lib/pageScrollLock";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import BrandLogo from "../common/BrandLogo";
import {
  CHARACTERS,
  HERO_SLIDE,
  STORY_ACTS,
  type CharacterId,
  type StoryAct,
  type StoryStep,
} from "./publicHomeStory";
import "./public-home.css";

interface Props {
  controls: ReactNode;
  onStudentLogin: () => void;
  onTeacherLogin: () => void;
  onPolicy: (policy: "terms" | "privacy") => void;
  disabled: boolean;
  teacherDisabled?: boolean;
  busy: boolean;
  signedIn: boolean;
  activeDialog?: "policy" | "profile" | "consent" | null;
  onDialogDismiss?: () => void;
  schoolDomain: string;
}

// Copy reused from the fact-checked Instagram series (01편).
const HERO_BUBBLE = "출석 체크를 누르면 오늘 출석이 기록되고 *위스*가 쌓여요.";
const LEAD = "*학생과 교사*가 함께 쓰는 중학교 역사 수업 웹앱이에요.";

/* ---------- Text helpers: the series copy marks [blue] and *strong* words ---------- */

type Piece = { text: string; em: boolean };

/** Splits a marked line into words; each word keeps its emphasised parts. */
const markedWords = (line: string, open: string, close: string) => {
  const words: Piece[][] = [];
  let word: Piece[] = [];
  let em = false;
  let buf = "";
  const flush = () => {
    if (buf) word.push({ text: buf, em });
    buf = "";
  };
  for (const ch of line) {
    if (!em && ch === open) {
      flush();
      em = true;
    } else if (em && ch === close) {
      flush();
      em = false;
    } else if (/\s/.test(ch)) {
      flush();
      if (word.length) words.push(word);
      word = [];
    } else buf += ch;
  }
  flush();
  if (word.length) words.push(word);
  return words;
};

function Marked({ text }: { text: string }) {
  return (
    <>
      {markedWords(text.replace(/\n/g, " "), "*", "*").map((word, index) => (
        <span key={index}>
          {index > 0 && " "}
          {word.map((piece, i) =>
            piece.em ? (
              <strong key={i}>{piece.text}</strong>
            ) : (
              <span key={i}>{piece.text}</span>
            ),
          )}
        </span>
      ))}
    </>
  );
}

function StepTitle({ text, id }: { text: string; id: string }) {
  let order = 0;
  return (
    <h3 className="ph-step-title" id={id}>
      {text.split("\n").map((line, lineIndex) => (
        <span className="ph-line" key={lineIndex}>
          {markedWords(line, "[", "]").map((word, index) => (
            <span key={index}>
              {index > 0 && " "}
              <span
                className="ph-w"
                style={{ "--i": order++ } as CSSProperties}
              >
                {word.map((piece, i) =>
                  piece.em ? (
                    <em key={i}>{piece.text}</em>
                  ) : (
                    <span key={i}>{piece.text}</span>
                  ),
                )}
              </span>
            </span>
          ))}
        </span>
      ))}
    </h3>
  );
}

function Character({
  id,
  className = "",
  eager = false,
}: {
  id: CharacterId;
  className?: string;
  eager?: boolean;
}) {
  const art = CHARACTERS[id];
  return (
    <img
      className={`ph-char ${className}`.trim()}
      src={art.src}
      width={art.width}
      height={art.height}
      alt=""
      aria-hidden="true"
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      draggable={false}
    />
  );
}

/* ---------- Device: one frame that morphs between a phone and a browser ---------- */

const CHROME = {
  phone: { x: 20, y: 20 },
  wide: { x: 2, y: 34 },
};

type FrameSize = { w: number; h: number };

/** Largest frame for the step's screen inside the measured box. */
function useFrameSize(
  box: RefObject<HTMLElement | null>,
  step: StoryStep,
  limits: { phone: number; wide: number },
) {
  const [size, setSize] = useState<FrameSize | null>(null);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () => {
      const chrome = CHROME[step.layout];
      const aspect = step.width / step.height;
      const maxW = Math.min(node.clientWidth, limits[step.layout]) - chrome.x;
      const maxH = node.clientHeight - chrome.y;
      const screenW = Math.max(80, Math.min(maxW, maxH * aspect));
      const next = {
        w: Math.round(screenW + chrome.x),
        h: Math.round(screenW / aspect + chrome.y),
      };
      setSize((prev) =>
        prev && prev.w === next.w && prev.h === next.h ? prev : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [box, step, limits.phone, limits.wide]);
  return size;
}

/** Pointer tilt + glare on fine pointers only; no listeners when motion is off. */
function useTilt(
  target: RefObject<HTMLElement | null>,
  enabled: boolean,
  strength: number,
) {
  useEffect(() => {
    const node = target.current;
    if (!node || !enabled) return;
    if (!window.matchMedia?.("(pointer: fine)").matches) return;
    let frame = 0;
    let point: [number, number] | null = null;
    const apply = () => {
      frame = 0;
      if (!point) {
        for (const name of ["--rx", "--ry", "--gx", "--gy"])
          node.style.removeProperty(name);
        return;
      }
      const rect = node.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (point[0] - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (point[1] - rect.top) / rect.height));
      node.style.setProperty("--rx", `${((0.5 - y) * strength).toFixed(2)}deg`);
      node.style.setProperty("--ry", `${((x - 0.5) * strength).toFixed(2)}deg`);
      node.style.setProperty("--gx", `${Math.round(x * 100)}%`);
      node.style.setProperty("--gy", `${Math.round(y * 100)}%`);
    };
    const move = (event: PointerEvent) => {
      point = [event.clientX, event.clientY];
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const leave = () => {
      point = null;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const area = node.parentElement ?? node;
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", leave);
      point = null;
      apply();
    };
  }, [target, enabled, strength]);
}

function Screen({
  step,
  play,
  eager,
  onBlocked,
}: {
  step: StoryStep;
  play: boolean;
  eager?: boolean;
  onBlocked?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  // The clip is requested only once it should play; the poster covers the rest.
  const [armed, setArmed] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const blocked = useRef(onBlocked);
  blocked.current = onBlocked;
  useEffect(() => {
    if (!play || armed) return;
    const timer = window.setTimeout(() => setArmed(true), 300);
    return () => window.clearTimeout(timer);
  }, [play, armed]);
  useEffect(() => {
    const node = video.current;
    return () => {
      if (!node) return;
      node.removeAttribute("src");
      node.load();
    };
  }, []);
  useEffect(() => {
    const node = video.current;
    if (!node || !armed) return;
    node.muted = true;
    // Only a real autoplay refusal turns playback off; an interrupted play()
    // (pause, unmount, step change) rejects with AbortError and is ignored.
    if (play)
      node.play()?.catch((error: unknown) => {
        if ((error as { name?: string })?.name === "NotAllowedError")
          blocked.current?.();
      });
    else node.pause();
  }, [play, armed]);
  return (
    <div className="ph-screen" data-ready={ready ? "true" : "false"}>
      <img
        className="ph-screen-poster"
        src={step.poster}
        width={step.width}
        height={step.height}
        alt=""
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
      />
      {!failed && (
        <video
          ref={video}
          className="ph-screen-video"
          src={armed ? step.clip : undefined}
          muted
          playsInline
          loop
          preload="none"
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
          onPlaying={() => setReady(true)}
          onError={() => {
            if (armed) setFailed(true);
          }}
        />
      )}
    </div>
  );
}

function DeviceFrame({
  step,
  size,
  children,
}: {
  step: StoryStep;
  size: FrameSize | null;
  children: ReactNode;
}) {
  return (
    <div
      className="ph-device"
      data-layout={step.layout}
      style={size ? { width: size.w, height: size.h } : undefined}
    >
      <span className="ph-device-bar" aria-hidden="true">
        <i />
        <i />
        <i />
        <b>westory.kr</b>
      </span>
      <div className="ph-device-screen">{children}</div>
      <span className="ph-device-glare" aria-hidden="true" />
    </div>
  );
}

function PlayToggle({
  playing,
  onToggle,
}: {
  playing: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="ph-play"
      onClick={onToggle}
      aria-label={playing ? "화면 영상 멈추기" : "화면 영상 재생"}
    >
      {playing ? (
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path
            d="M7 4.5v11M13 4.5v11"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="M6.5 4.2v11.6L16 10Z" fill="currentColor" />
        </svg>
      )}
    </button>
  );
}

/* ---------- One act: text steps scroll, the pinned screen follows ---------- */

function StoryActSection({
  act,
  index,
  total,
  canPlay,
  playing,
  motionEnabled,
  onTogglePlay,
  onBlocked,
}: {
  act: StoryAct;
  index: number;
  total: number;
  canPlay: boolean;
  playing: boolean;
  motionEnabled: boolean;
  onTogglePlay: () => void;
  onBlocked: () => void;
}) {
  const [active, setActive] = useState(0);
  const [mediaVisible, setMediaVisible] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const media = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const tilt = useRef<HTMLDivElement>(null);
  const step = act.steps[active];
  const size = useFrameSize(box, step, { phone: 300, wide: 680 });
  useTilt(tilt, motionEnabled, 6);

  useEffect(() => {
    const steps = list.current;
    const pinned = media.current;
    if (!steps || !pinned || typeof IntersectionObserver === "undefined")
      return;
    const wide = window.matchMedia("(min-width: 960px)");
    const items = Array.from(
      steps.querySelectorAll<HTMLElement>("[data-step]"),
    );
    // Reading line: the middle of the window beside the text, or a third of
    // the way into the space left under the pinned screen on phones.
    const readingLine = () => {
      const height = window.innerHeight;
      if (wide.matches) return height / 2;
      const pinnedBottom =
        getComputedStyle(pinned).position === "sticky"
          ? pinned.getBoundingClientRect().height
          : 0;
      const below = Math.max(0, height - pinnedBottom);
      return Math.min(height - 24, pinnedBottom + below * 0.3);
    };
    const sync = () => {
      const line = readingLine();
      let next = 0;
      items.forEach((node, i) => {
        if (node.getBoundingClientRect().top <= line) next = i;
      });
      setActive(next);
    };
    let observer: IntersectionObserver | null = null;
    // Crossing a thin band at the reading line triggers a re-measure; the
    // geometry, not the entry list, decides which step is active.
    const watch = () => {
      observer?.disconnect();
      const line = Math.round(readingLine());
      const bottom = Math.max(0, window.innerHeight - line - 2);
      observer = new IntersectionObserver(sync, {
        rootMargin: `-${line}px 0px -${bottom}px 0px`,
      });
      items.forEach((node) => observer!.observe(node));
      sync();
    };
    watch();
    let frame = 0;
    const rewatch = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        watch();
      });
    };
    window.addEventListener("resize", rewatch);
    const seen = new IntersectionObserver(
      ([entry]) => {
        setMediaVisible(entry.isIntersecting);
        if (entry.isIntersecting) sync();
      },
      { threshold: 0.35 },
    );
    seen.observe(pinned);
    return () => {
      observer?.disconnect();
      seen.disconnect();
      window.removeEventListener("resize", rewatch);
      window.cancelAnimationFrame(frame);
    };
  }, []);

  const number = String(index + 1).padStart(2, "0");
  return (
    <section
      className="ph-act"
      data-side={index % 2 ? "left" : "right"}
      aria-labelledby={`ph-act-${act.id}`}
      data-ph-live
    >
      <div className="ph-act-head" data-ph-reveal>
        <p className="ph-act-no" aria-hidden="true">
          <b>{number}</b>
          <span aria-hidden="true" />
          {String(total).padStart(2, "0")}
        </p>
        <h2 id={`ph-act-${act.id}`}>{act.title}</h2>
        <p className="ph-act-lead">{act.lead}</p>
      </div>
      <div className="ph-scrolly">
        <div className="ph-scrolly-media" ref={media}>
          <div className="ph-media-inner">
            <div className="ph-act-steps" aria-hidden="true">
              {act.steps.map((item, i) => (
                <span
                  key={item.id}
                  data-state={
                    i < active ? "done" : i === active ? "active" : "next"
                  }
                />
              ))}
            </div>
            <div className="ph-media-box" ref={box}>
              <div className="ph-media-glow" aria-hidden="true" />
              <div className="ph-tilt" ref={tilt}>
                <DeviceFrame step={step} size={size}>
                  <Screen
                    key={step.id}
                    step={step}
                    play={canPlay && mediaVisible}
                    onBlocked={onBlocked}
                  />
                </DeviceFrame>
              </div>
              {step.wis && (
                <span className="ph-coin-pop" key={step.id} aria-hidden="true">
                  <b>Ws</b>+ 위스
                </span>
              )}
              <PlayToggle playing={playing} onToggle={onTogglePlay} />
            </div>
          </div>
        </div>
        <ol className="ph-story-steps" ref={list}>
          {act.steps.map((item, i) => (
            <li
              key={item.id}
              className="ph-story-step"
              data-step={i}
              data-active={i === active ? "true" : "false"}
            >
              <div className="ph-step-card">
                <p className="ph-step-kicker">
                  <span aria-hidden="true" />
                  {item.kicker}
                </p>
                <StepTitle text={item.title} id={`ph-step-${item.id}`} />
                <div className="ph-say">
                  <Character id={item.char} className="ph-say-char" />
                  <p className="ph-bubble">
                    <Marked text={item.bubble} />
                  </p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ---------- Page ---------- */

/** Presentation only: no application, auth, database or game imports. */
export default function PublicHome({
  controls,
  onStudentLogin,
  onTeacherLogin,
  onPolicy,
  disabled,
  teacherDisabled,
  busy,
  signedIn,
  activeDialog = null,
  onDialogDismiss,
  schoolDomain,
}: Props) {
  // Starts on every visit by the earlier user decision; the footer switch stops it.
  const [motionEnabled, setMotionEnabled] = useState(true);
  // Recordings autoplay muted unless the browser asks to save data.
  const [saveData] = useState(
    () =>
      (navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData === true,
  );
  const [playing, setPlaying] = useState(!saveData);
  const [scrolled, setScrolled] = useState(false);
  const [heroVisible, setHeroVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(
    () => document.visibilityState !== "hidden",
  );
  const root = useRef<HTMLDivElement>(null);
  const story = useRef<HTMLDivElement>(null);
  const heroTilt = useRef<HTMLDivElement>(null);
  const lastPageFocus = useRef<HTMLElement | null>(null);
  const dismissDialog = useRef(onDialogDismiss);
  dismissDialog.current = onDialogDismiss;
  const studentLabel = busy
    ? "처리 중..."
    : signedIn
      ? "계속하기"
      : "학생 로그인";
  const canPlay = playing && pageVisible && !activeDialog;
  const togglePlay = () => setPlaying((value) => !value);
  const blockPlay = () => setPlaying(false);

  useTilt(heroTilt, motionEnabled, 10);

  // Login dialogs (policy, profile, consent) own focus and page scroll while open.
  useEffect(() => {
    const page = root.current;
    if (!page || !activeDialog) return;
    const previous = page.contains(document.activeElement)
      ? (document.activeElement as HTMLElement)
      : lastPageFocus.current;
    const releaseScrollLock = acquirePageScrollLock();
    page.setAttribute("inert", "");
    const dialog = page.parentElement?.querySelector<HTMLElement>(
      '[data-login-dialog="' + activeDialog + '"]',
    );
    const focusables = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]",
        ) || [],
      ).filter(
        (node) => node.tabIndex >= 0 && node.getClientRects().length > 0,
      );
    const frame = window.requestAnimationFrame(() => focusables()[0]?.focus());
    const trap = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        event.preventDefault();
        dismissDialog.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0],
        last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", trap);
    return () => {
      window.cancelAnimationFrame(frame);
      page.removeAttribute("inert");
      releaseScrollLock();
      document.removeEventListener("keydown", trap);
      window.requestAnimationFrame(() => {
        if (previous?.isConnected) previous.focus({ preventScroll: true });
      });
    };
  }, [activeDialog]);

  // One observer set, no scroll listeners: reveal once, loop only what is on screen.
  useLayoutEffect(() => {
    const page = root.current;
    if (!page || typeof IntersectionObserver === "undefined") return;
    page.dataset.reveal = "ready";
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-in");
          reveal.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.1 },
    );
    page
      .querySelectorAll("[data-ph-reveal]")
      .forEach((node) => reveal.observe(node));
    const live = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          (entry.target as HTMLElement).dataset.live = entry.isIntersecting
            ? "true"
            : "false";
      },
      { threshold: 0 },
    );
    page
      .querySelectorAll("[data-ph-live]")
      .forEach((node) => live.observe(node));
    const heroScreen = page.querySelector(".ph-hero-visual");
    const heroSeen = new IntersectionObserver(
      ([entry]) => setHeroVisible(entry.isIntersecting),
      { threshold: 0.4 },
    );
    if (heroScreen) heroSeen.observe(heroScreen);
    const hero = page.querySelector(".ph-hero");
    const away = new IntersectionObserver(
      ([entry]) => setScrolled(!entry.isIntersecting),
      { rootMargin: "-120px 0px 0px 0px" },
    );
    if (hero) away.observe(hero);
    return () => {
      reveal.disconnect();
      live.disconnect();
      heroSeen.disconnect();
      away.disconnect();
      delete page.dataset.reveal;
    };
  }, []);

  useEffect(() => {
    const update = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  const studentButton = (
    <button
      type="button"
      className="ph-btn ph-btn--primary"
      onClick={onStudentLogin}
      disabled={disabled}
    >
      <svg
        className="ph-google"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <path
          fill="currentColor"
          d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.87h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.35ZM12 22c2.7 0 4.96-.9 6.61-2.42l-3.24-2.51c-.9.6-2.05.96-3.37.96-2.6 0-4.8-1.76-5.59-4.13H3.07v2.6A10 10 0 0 0 12 22ZM6.41 13.9a6 6 0 0 1 0-3.8V7.5H3.07a10 10 0 0 0 0 9l3.34-2.6ZM12 5.97c1.47 0 2.79.5 3.83 1.51l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.93 5.5l3.34 2.6A6.01 6.01 0 0 1 12 5.97Z"
        />
      </svg>
      <span>{studentLabel}</span>
    </button>
  );
  const teacherButton = (
    <button
      type="button"
      className="ph-btn ph-btn--secondary"
      onClick={onTeacherLogin}
      disabled={teacherDisabled ?? disabled}
    >
      관리자 로그인
    </button>
  );

  return (
    <div
      ref={root}
      className="public-home"
      data-motion={motionEnabled ? "on" : "off"}
      data-hero={heroVisible ? "live" : "off"}
      data-scrolled={scrolled ? "true" : "false"}
      onFocusCapture={(event) => {
        lastPageFocus.current = event.target as HTMLElement;
      }}
    >
      <span className="ph-progress" aria-hidden="true" />
      <div className="ph-aurora" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>

      <header className="ph-header">
        <BrandLogo className="ph-logo" />
        <div className="ph-header-actions">
          <button
            type="button"
            className="ph-btn ph-btn--primary ph-btn--small"
            onClick={onStudentLogin}
            disabled={disabled}
          >
            {studentLabel}
          </button>
          <button
            type="button"
            className="ph-btn ph-btn--secondary ph-btn--small ph-header-teacher"
            onClick={onTeacherLogin}
            disabled={teacherDisabled ?? disabled}
          >
            관리자 로그인
          </button>
        </div>
      </header>

      <main>
        <section className="ph-hero" aria-labelledby="ph-title" data-ph-live>
          <div className="ph-hero-inner">
            <div className="ph-hero-copy">
              <p className="ph-kicker">
                <span aria-hidden="true" />
                위스토리 Westory
              </p>
              <h1 id="ph-title" tabIndex={-1}>
                우리가 쓰는 <em>이야기</em>
              </h1>
              <p className="ph-lead">
                <Marked text={LEAD} />
              </p>
              <div className="ph-login" id="ph-login">
                {controls}
              </div>
            </div>

            <div className="ph-hero-visual">
              <div className="ph-hero-glow" aria-hidden="true" />
              <div className="ph-tilt ph-hero-tilt" ref={heroTilt}>
                <DeviceFrame step={HERO_SLIDE} size={null}>
                  <Screen
                    step={HERO_SLIDE}
                    play={canPlay && heroVisible}
                    eager
                    onBlocked={blockPlay}
                  />
                </DeviceFrame>
              </div>
              <PlayToggle playing={playing} onToggle={togglePlay} />
              <div className="ph-hero-say" aria-hidden="true">
                <p className="ph-bubble ph-bubble--hero">
                  <Marked text={HERO_BUBBLE} />
                </p>
                <Character id="trio-plane" className="ph-hero-char" eager />
              </div>
            </div>
          </div>
          <button
            type="button"
            className="ph-scroll-cue"
            onClick={() =>
              story.current?.scrollIntoView({
                behavior: motionEnabled ? "smooth" : "auto",
                block: "start",
              })
            }
          >
            아래로 둘러보기
            <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path
                d="m5 8 5 5 5-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </section>

        <div className="ph-acts" ref={story}>
          {STORY_ACTS.map((act, index) => (
            <StoryActSection
              key={act.id}
              act={act}
              index={index}
              total={STORY_ACTS.length}
              canPlay={canPlay}
              playing={playing}
              motionEnabled={motionEnabled}
              onTogglePlay={togglePlay}
              onBlocked={blockPlay}
            />
          ))}
        </div>

        <section
          className="ph-section ph-finale"
          aria-labelledby="ph-finale-title"
          data-ph-live
        >
          <div className="ph-finale-inner" data-ph-reveal>
            <Character id="trio-jump" className="ph-finale-char" />
            <h2 id="ph-finale-title">
              <span>이제 우리의 이야기로,</span>
              <strong>
                <span className="ph-we">위</span>
                <span className="ph-story">스토리</span>
              </strong>
            </h2>
            <div className="ph-finale-actions">
              {studentButton}
              {teacherButton}
            </div>
            <p className="ph-school">
              학교 Google 계정<span>(@{schoolDomain})</span>으로 이용할 수
              있습니다.
            </p>
          </div>
        </section>
      </main>

      <button
        type="button"
        className="ph-top"
        aria-label="맨 위로 가기"
        title="맨 위로 가기"
        tabIndex={scrolled ? 0 : -1}
        onClick={() => {
          root.current
            ?.querySelector<HTMLElement>("#ph-title")
            ?.focus({ preventScroll: true });
          window.scrollTo({
            top: 0,
            behavior: motionEnabled ? "smooth" : "auto",
          });
        }}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 20 20"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="m4 13 6-6 6 6"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <footer className="ph-footer">
        <BrandLogo className="ph-logo ph-logo--footer" />
        <div className="ph-footer-actions">
          <button
            type="button"
            className="ph-motion"
            role="switch"
            aria-checked={motionEnabled}
            onClick={() => {
              const next = !motionEnabled;
              setMotionEnabled(next);
              setPlaying(next && !saveData);
            }}
          >
            <span aria-hidden="true" />
            움직임
          </button>
          <button type="button" onClick={() => onPolicy("terms")}>
            이용 약관
          </button>
          <button type="button" onClick={() => onPolicy("privacy")}>
            개인정보 처리 방침
          </button>
        </div>
      </footer>
    </div>
  );
}
