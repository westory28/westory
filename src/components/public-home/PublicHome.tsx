import { acquirePageScrollLock } from "../../lib/pageScrollLock";
import {
  useCallback,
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
  TOUR_CHAPTERS,
  type CharacterId,
  type TourSlide,
} from "./publicHomeTour";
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

const GROUPS: { id: string; label: string }[] = [
  { id: "play", label: "즐기기" },
  { id: "learn", label: "배우기" },
  { id: "check", label: "확인하기" },
];
const HERO_CHIPS: [string, string][] = [
  ["wispi", "위스피"],
  ["weplay", "위플레이"],
  ["wis", "아바타"],
  ["think", "생각모아"],
  ["analysis", "평가 분석"],
];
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

function SlideTitle({ text, id }: { text: string; id: string }) {
  let order = 0;
  return (
    <h3 className="ph-slide-title" id={id}>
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

type FrameSize = { w: number; h: number; box: number | null };

/**
 * Largest frame for the slide's screen inside the box. The ruler carries the
 * CSS maximum height; on single-column layouts a browser frame shrinks the box
 * to fit instead of leaving empty space above and below.
 */
function useFrameSize(
  box: RefObject<HTMLElement | null>,
  ruler: RefObject<HTMLElement | null>,
  slide: TourSlide,
  limits: { phone: number; wide: number },
) {
  const [size, setSize] = useState<FrameSize | null>(null);
  useLayoutEffect(() => {
    const node = box.current;
    if (!node) return;
    const measure = () => {
      const chrome = CHROME[slide.layout];
      const aspect = slide.width / slide.height;
      const maxW = Math.min(node.clientWidth, limits[slide.layout]) - chrome.x;
      const maxH =
        (ruler.current?.clientHeight || node.clientHeight) - chrome.y;
      const screenW = Math.max(80, Math.min(maxW, maxH * aspect));
      const next: FrameSize = {
        w: Math.round(screenW + chrome.x),
        h: Math.round(screenW / aspect + chrome.y),
        box: null,
      };
      if (slide.layout === "wide" && window.innerWidth < 960)
        next.box = next.h + 28;
      setSize((prev) =>
        prev && prev.w === next.w && prev.h === next.h && prev.box === next.box
          ? prev
          : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [box, ruler, slide, limits.phone, limits.wide]);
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
  slide,
  play,
  loop,
  eager,
  onEnded,
  onProgress,
  onBlocked,
}: {
  slide: TourSlide;
  play: boolean;
  loop?: boolean;
  eager?: boolean;
  onEnded?: () => void;
  onProgress?: (value: number) => void;
  onBlocked?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  // The clip is requested only once it should play; the poster covers the rest.
  const [armed, setArmed] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const blocked = useRef(onBlocked);
  blocked.current = onBlocked;
  const ended = useRef(onEnded);
  ended.current = onEnded;
  useEffect(() => {
    if (play) setArmed(true);
  }, [play]);
  useEffect(() => {
    const node = video.current;
    if (!node || !armed) return;
    node.muted = true;
    // Only a real autoplay refusal turns playback off; an interrupted play()
    // (pause, unmount, slide change) rejects with AbortError and is ignored.
    if (play)
      node.play()?.catch((error: unknown) => {
        if ((error as { name?: string })?.name === "NotAllowedError")
          blocked.current?.();
      });
    else node.pause();
  }, [play, armed]);
  // A clip that cannot load keeps its poster and lets the tour move on.
  useEffect(() => {
    if (!failed || !play) return;
    const timer = window.setTimeout(() => ended.current?.(), 4000);
    return () => window.clearTimeout(timer);
  }, [failed, play]);
  return (
    <div className="ph-screen" data-ready={ready ? "true" : "false"}>
      <img
        className="ph-screen-poster"
        src={slide.poster}
        width={slide.width}
        height={slide.height}
        alt=""
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        draggable={false}
      />
      {!failed && (
        <video
          ref={video}
          className="ph-screen-video"
          src={armed ? slide.clip : undefined}
          muted
          playsInline
          loop={loop}
          preload="none"
          disablePictureInPicture
          aria-hidden="true"
          tabIndex={-1}
          onPlaying={() => setReady(true)}
          onEnded={onEnded}
          onTimeUpdate={(event) => {
            const node = event.currentTarget;
            if (node.duration) onProgress?.(node.currentTime / node.duration);
          }}
          onError={() => {
            if (armed) setFailed(true);
          }}
        />
      )}
    </div>
  );
}

function DeviceFrame({
  slide,
  size,
  children,
}: {
  slide: TourSlide;
  size: { w: number; h: number } | null;
  children: ReactNode;
}) {
  return (
    <div
      className="ph-device"
      data-layout={slide.layout}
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

const ARROW = {
  prev: "m12 4-6 6 6 6",
  next: "m8 4 6 6-6 6",
};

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
  const [tourVisible, setTourVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(
    () => document.visibilityState !== "hidden",
  );
  const [chapterId, setChapterId] = useState(TOUR_CHAPTERS[0].id);
  const [slideIndex, setSlideIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [autoTour, setAutoTour] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const tour = useRef<HTMLElement>(null);
  const heroTilt = useRef<HTMLDivElement>(null);
  const stageTilt = useRef<HTMLDivElement>(null);
  const stageBox = useRef<HTMLDivElement>(null);
  const stageRuler = useRef<HTMLSpanElement>(null);
  const progressBar = useRef<HTMLDivElement>(null);
  const lastPageFocus = useRef<HTMLElement | null>(null);
  const dismissDialog = useRef(onDialogDismiss);
  dismissDialog.current = onDialogDismiss;
  const studentLabel = busy
    ? "처리 중..."
    : signedIn
      ? "계속하기"
      : "학생 로그인";

  const chapterIndex = Math.max(
    0,
    TOUR_CHAPTERS.findIndex((item) => item.id === chapterId),
  );
  const chapter = TOUR_CHAPTERS[chapterIndex];
  const slide = chapter.slides[Math.min(slideIndex, chapter.slides.length - 1)];
  const canPlay = playing && pageVisible && !activeDialog;
  const frameSize = useFrameSize(stageBox, stageRuler, slide, {
    phone: 300,
    wide: 680,
  });

  useTilt(heroTilt, motionEnabled, 10);
  useTilt(stageTilt, motionEnabled, 6);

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

  // One observer set, no scroll listeners: reveal once, play only what is on screen.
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
    // Sections gate CSS loops; the screens themselves gate video playback.
    const live = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          (entry.target as HTMLElement).dataset.live = entry.isIntersecting
            ? "true"
            : "false";
      },
      { threshold: 0.2 },
    );
    page
      .querySelectorAll("[data-ph-live]")
      .forEach((node) => live.observe(node));
    const screens = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const which = (entry.target as HTMLElement).dataset.phPlay;
          if (which === "hero") setHeroVisible(entry.isIntersecting);
          if (which === "tour") setTourVisible(entry.isIntersecting);
        }
      },
      { threshold: 0.4 },
    );
    page
      .querySelectorAll("[data-ph-play]")
      .forEach((node) => screens.observe(node));
    const hero = page.querySelector(".ph-hero");
    const away = new IntersectionObserver(
      ([entry]) => setScrolled(!entry.isIntersecting),
      { rootMargin: "-120px 0px 0px 0px" },
    );
    if (hero) away.observe(hero);
    return () => {
      reveal.disconnect();
      live.disconnect();
      screens.disconnect();
      away.disconnect();
      delete page.dataset.reveal;
    };
  }, []);

  useEffect(() => {
    const update = () => setPageVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  const setProgress = useCallback((value: number) => {
    progressBar.current?.style.setProperty("--p", value.toFixed(3));
  }, []);
  useLayoutEffect(() => setProgress(0), [chapterId, slideIndex, setProgress]);

  const showSlide = (index: number, dir: 1 | -1, manual = true) => {
    if (manual) setAutoTour(false);
    setDirection(dir);
    setSlideIndex(index);
  };
  const showChapter = (id: string, manual = true) => {
    if (manual) setAutoTour(false);
    setDirection(1);
    setChapterId(id);
    setSlideIndex(0);
  };
  const nextSlide = () =>
    showSlide(slideIndex + 1 < chapter.slides.length ? slideIndex + 1 : 0, 1);
  const prevSlide = () =>
    showSlide(slideIndex > 0 ? slideIndex - 1 : chapter.slides.length - 1, -1);
  // Ended clips advance; an untouched tour visits every feature once, then
  // keeps looping the last one instead of downloading the whole set again.
  const onClipEnded = () => {
    const nextChapter = chapterIndex + 1;
    if (slideIndex + 1 < chapter.slides.length)
      showSlide(slideIndex + 1, 1, false);
    else if (autoTour && nextChapter < TOUR_CHAPTERS.length)
      showChapter(TOUR_CHAPTERS[nextChapter].id, false);
    else {
      setAutoTour(false);
      showSlide(0, 1, false);
    }
  };
  const stopAutoTour = () => setAutoTour(false);
  const pointerFrame = useRef(0);
  const jumpToChapter = (id: string) => {
    showChapter(id);
    tour.current?.scrollIntoView({
      behavior: motionEnabled ? "smooth" : "auto",
      block: "start",
    });
    tour.current
      ?.querySelector<HTMLElement>(`[data-chapter="${id}"]`)
      ?.focus({ preventScroll: true });
  };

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

            <div className="ph-hero-visual" data-ph-play="hero">
              <div className="ph-hero-glow" aria-hidden="true" />
              <div className="ph-tilt ph-hero-tilt" ref={heroTilt}>
                <DeviceFrame slide={HERO_SLIDE} size={null}>
                  <Screen
                    slide={HERO_SLIDE}
                    play={canPlay && heroVisible}
                    loop
                    eager
                    onBlocked={() => setPlaying(false)}
                  />
                </DeviceFrame>
              </div>
              <ul className="ph-orbit" aria-label="기능 바로 보기">
                {HERO_CHIPS.map(([id, label], index) => (
                  <li
                    key={id}
                    className={`ph-orbit-item ph-orbit-${index + 1}`}
                    style={{ "--i": index } as CSSProperties}
                  >
                    <button type="button" onClick={() => jumpToChapter(id)}>
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="ph-hero-say" aria-hidden="true">
                <p className="ph-bubble ph-bubble--hero">
                  <Marked text={HERO_BUBBLE} />
                </p>
                <Character id="trio-plane" className="ph-hero-char" eager />
              </div>
            </div>
          </div>
        </section>

        <section
          ref={tour}
          className="ph-section ph-tour"
          aria-labelledby="ph-tour-title"
          data-ph-live
        >
          <div className="ph-tour-head" data-ph-reveal>
            <h2 id="ph-tour-title">기능 둘러보기</h2>
            <div className="ph-picker" onFocusCapture={stopAutoTour}>
              {GROUPS.map((group) => (
                <div
                  key={group.id}
                  className="ph-picker-group"
                  role="group"
                  aria-label={group.label}
                >
                  <span className="ph-picker-label" aria-hidden="true">
                    {group.label}
                  </span>
                  {TOUR_CHAPTERS.filter((item) => item.group === group.id).map(
                    (item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="ph-chip"
                        data-chapter={item.id}
                        aria-pressed={item.id === chapter.id}
                        aria-controls="ph-stage"
                        onClick={() => showChapter(item.id)}
                      >
                        {item.label}
                      </button>
                    ),
                  )}
                </div>
              ))}
            </div>
          </div>

          <div
            id="ph-stage"
            className="ph-stage"
            role="region"
            aria-label={`${chapter.label} 소개 ${slideIndex + 1}/${chapter.slides.length}`}
            data-ph-reveal
            onFocusCapture={stopAutoTour}
            onPointerMove={(event) => {
              if (!motionEnabled || pointerFrame.current) return;
              const stage = event.currentTarget;
              const x = event.clientX;
              const y = event.clientY;
              pointerFrame.current = window.requestAnimationFrame(() => {
                pointerFrame.current = 0;
                const rect = stage.getBoundingClientRect();
                stage.style.setProperty(
                  "--mx",
                  `${Math.round(x - rect.left)}px`,
                );
                stage.style.setProperty(
                  "--my",
                  `${Math.round(y - rect.top)}px`,
                );
              });
            }}
          >
            <div className="ph-stage-top">
              <div className="ph-steps" ref={progressBar}>
                {chapter.slides.map((item, index) => (
                  <button
                    key={index}
                    type="button"
                    className="ph-step"
                    data-state={
                      index < slideIndex
                        ? "done"
                        : index === slideIndex
                          ? "active"
                          : "next"
                    }
                    aria-label={`${index + 1}번째 장면`}
                    aria-current={index === slideIndex ? "step" : undefined}
                    onClick={() =>
                      showSlide(index, index >= slideIndex ? 1 : -1)
                    }
                  >
                    <span />
                  </button>
                ))}
              </div>
              <span className="ph-count" aria-hidden="true">
                {slideIndex + 1} / {chapter.slides.length}
              </span>
            </div>

            <div className="ph-stage-body">
              <div
                className="ph-stage-copy"
                key={`copy-${slide.id}`}
                data-dir={direction}
              >
                <p className="ph-slide-kicker">
                  <span aria-hidden="true" />
                  {slide.kicker}
                </p>
                <SlideTitle text={slide.title} id="ph-slide-title" />
                <div className="ph-say">
                  <Character id={slide.char} className="ph-say-char" />
                  <p className="ph-bubble">
                    <Marked text={slide.bubble} />
                  </p>
                </div>
              </div>

              <div
                className="ph-stage-device"
                data-ph-play="tour"
                ref={stageBox}
                style={frameSize?.box ? { height: frameSize.box } : undefined}
              >
                <span
                  className="ph-device-ruler"
                  ref={stageRuler}
                  aria-hidden="true"
                />
                <div className="ph-stage-glow" aria-hidden="true" />
                <div className="ph-tilt" ref={stageTilt}>
                  <DeviceFrame slide={slide} size={frameSize}>
                    <Screen
                      key={slide.id}
                      slide={slide}
                      play={canPlay && tourVisible}
                      onEnded={onClipEnded}
                      onProgress={setProgress}
                      onBlocked={() => setPlaying(false)}
                    />
                  </DeviceFrame>
                </div>
              </div>
            </div>

            <div className="ph-stage-controls">
              <button
                type="button"
                className="ph-round"
                onClick={prevSlide}
                aria-label="이전 장면"
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                  <path
                    d={ARROW.prev}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                className="ph-round ph-round--play"
                onClick={() => setPlaying((value) => !value)}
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
              <button
                type="button"
                className="ph-round"
                onClick={nextSlide}
                aria-label="다음 장면"
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                  <path
                    d={ARROW.next}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>
        </section>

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
