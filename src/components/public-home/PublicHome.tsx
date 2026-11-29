import { acquirePageScrollLock } from "../../lib/pageScrollLock";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import BrandLogo from "../common/BrandLogo";
import { PUBLIC_HOME_AVATARS } from "./publicHomeAvatars";
import {
  AssessmentArt,
  AvatarArt,
  DictionaryIcon,
  DrumIcon,
  HeroStage,
  LessonIcon,
  MapIcon,
  Minimi,
  ThinkArt,
  WeplayArt,
  WisArt,
  WispiArt,
} from "./PublicHomeArt";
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

type Spotlight = {
  id: string;
  title: string;
  text: string;
  tags: string[];
  /** Recently released part of the feature, shown as a NEW badge. */
  fresh?: string;
  tone: "red" | "amber" | "blue" | "green" | "sky";
  /** Columns out of 12 on wide screens. Wide cards span both tablet columns. */
  span: 5 | 7;
  wide?: boolean;
  art: ReactNode;
  action?: ReactNode;
};

const TOOLS = [
  {
    id: "lesson",
    title: "수업 자료 · 역사교실",
    text: "빈칸을 채우며 수업 자료를 읽고, 역사교실 과제에 도전해요.",
    icon: <LessonIcon />,
  },
  {
    id: "atlas",
    title: "역사 지도",
    text: "한국사·세계사 지도와 지구본에서 시대별 장소를 찾아봐요.",
    icon: <MapIcon />,
  },
  {
    id: "dictionary",
    title: "역사 사전",
    text: "ㄱㄴㄷ으로 용어를 찾고, 내 말로 뜻을 적어 단어장에 모아요.",
    icon: <DictionaryIcon />,
  },
  {
    id: "gongsin",
    title: "공부의 神문고",
    text: "궁금한 점을 남기면 선생님이 1:1로 답해요.",
    icon: <DrumIcon />,
  },
];

function GoogleMark() {
  return (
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
  );
}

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
  const [scrolled, setScrolled] = useState(false);
  const [lookIndex, setLookIndex] = useState(2);
  const root = useRef<HTMLDivElement>(null);
  const lastPageFocus = useRef<HTMLElement | null>(null);
  const dismissDialog = useRef(onDialogDismiss);
  dismissDialog.current = onDialogDismiss;
  const studentLabel = busy
    ? "처리 중..."
    : signedIn
      ? "계속하기"
      : "학생 로그인";
  const look = PUBLIC_HOME_AVATARS[lookIndex % PUBLIC_HOME_AVATARS.length];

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

  // One observer set, no scroll listeners: reveal once, pause loops off screen.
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
      { rootMargin: "64px 0px" },
    );
    page
      .querySelectorAll("[data-ph-live]")
      .forEach((node) => live.observe(node));
    const hero = page.querySelector(".ph-hero");
    const away = new IntersectionObserver(
      ([entry]) => setScrolled(!entry.isIntersecting),
      { rootMargin: "-120px 0px 0px 0px" },
    );
    if (hero) away.observe(hero);
    return () => {
      reveal.disconnect();
      live.disconnect();
      away.disconnect();
      delete page.dataset.reveal;
    };
  }, []);

  const studentButton = (
    <button
      type="button"
      className="ph-btn ph-btn--primary"
      onClick={onStudentLogin}
      disabled={disabled}
    >
      <GoogleMark />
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

  const spotlights: Spotlight[] = [
    {
      id: "wispi",
      title: "위스피(WsPI)",
      text: "역사 속 종목에 위스로 투자하고, 해외 주식은 유스로 환전해 사고팔아요.",
      tags: ["국내 주식", "해외 주식", "주식 계좌", "환전", "투자 랭킹"],
      fresh: "해외 주식",
      tone: "red",
      span: 7,
      wide: true,
      art: <WispiArt />,
    },
    {
      id: "weplay",
      title: "위플레이",
      text: "타자로 해전을 치르고, 윷을 던지고, 국악 장단을 두드려요.",
      tags: ["주간 랭킹", "내 아바타 말"],
      fresh: "윷놀이 아바타 말",
      tone: "amber",
      span: 5,
      art: <WeplayArt />,
    },
    {
      id: "avatar",
      title: "아바타",
      text: "위스로 옷과 장식을 사서 나만의 미니미를 꾸며요.",
      tags: ["교복", "한복", "조선 머리", "날개", "착용 효과"],
      fresh: "날개 · 조선 머리",
      tone: "sky",
      span: 5,
      art: <AvatarArt look={look} />,
      action: (
        <>
          <button
            type="button"
            className="ph-chip-button"
            onClick={() => setLookIndex((index) => index + 1)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path
                d="M15.5 7.5A6 6 0 0 0 4.6 6M4.5 12.5A6 6 0 0 0 15.4 14M15.8 3.5v4h-4M4.2 16.5v-4h4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            다른 모습 보기
          </button>
          <p className="ph-sr" aria-live="polite">
            {look.label}
          </p>
        </>
      ),
    },
    {
      id: "assessment",
      title: "평가 분석",
      text: "문제를 풀고 오답 노트로 다시 익혀요. 선생님은 문항별 정답률과 성취수준별 선택 선지로 수업을 살펴요.",
      tags: ["단원별 평가", "모의고사", "오답 노트", "성적 리포트"],
      tone: "green",
      span: 7,
      wide: true,
      art: <AssessmentArt />,
    },
    {
      id: "think",
      title: "생각모아",
      text: "질문에 떠오른 한 단어를 남기면 같은 생각끼리 모여 커져요.",
      tags: ["한 단어", "전체 화면 단어 보드"],
      tone: "blue",
      span: 7,
      wide: true,
      art: <ThinkArt />,
    },
    {
      id: "wis",
      title: "위스 · 명예의 전당",
      text: "활동으로 모은 위스로 상점을 이용하고 명예의 전당에 올라요.",
      tags: ["위스 상점", "골품제·작위 등급", "명예의 전당"],
      tone: "amber",
      span: 5,
      wide: true,
      art: <WisArt />,
    },
  ];

  return (
    <div
      ref={root}
      className="public-home"
      data-motion={motionEnabled ? "on" : "off"}
      data-scrolled={scrolled ? "true" : "false"}
      onFocusCapture={(event) => {
        lastPageFocus.current = event.target as HTMLElement;
      }}
    >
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
                수업 자료와 생각모아, 평가 분석부터 위스피·위플레이·아바타까지
                한곳에서 만나요.
              </p>
              <div className="ph-login" id="ph-login">
                {controls}
              </div>
            </div>
            <HeroStage />
          </div>
        </section>

        <section
          className="ph-section ph-features"
          aria-labelledby="ph-features-title"
        >
          <div className="ph-section-head" data-ph-reveal>
            <h2 id="ph-features-title">한눈에 보는 위스토리</h2>
          </div>
          <ul className="ph-grid">
            {spotlights.map((card) => (
              <li
                key={card.id}
                className={`ph-card ph-card--${card.tone}${card.wide ? " ph-card--wide" : ""}`}
                data-span={card.span}
                data-ph-reveal
                data-ph-live
              >
                <article
                  className="ph-card-in"
                  aria-labelledby={`ph-card-${card.id}`}
                >
                  <div className="ph-card-art">{card.art}</div>
                  <div className="ph-card-body">
                    <div className="ph-card-title">
                      <h3 id={`ph-card-${card.id}`}>{card.title}</h3>
                      {card.fresh && (
                        <span className="ph-new">
                          <b>NEW</b> {card.fresh}
                        </span>
                      )}
                    </div>
                    <p>{card.text}</p>
                    <ul className="ph-tags" aria-label={`${card.title} 메뉴`}>
                      {card.tags.map((tag) => (
                        <li key={tag}>{tag}</li>
                      ))}
                    </ul>
                    {card.action}
                  </div>
                </article>
              </li>
            ))}
            {TOOLS.map((tool) => (
              <li key={tool.id} className="ph-tool" data-ph-reveal>
                <span className="ph-tool-icon">{tool.icon}</span>
                <div>
                  <h3>{tool.title}</h3>
                  <p>{tool.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section
          className="ph-section ph-finale"
          aria-labelledby="ph-finale-title"
          data-ph-live
        >
          <div className="ph-finale-inner" data-ph-reveal>
            <div className="ph-finale-crew" aria-hidden="true">
              {PUBLIC_HOME_AVATARS.map((item, index) => (
                <span
                  key={item.id}
                  className="ph-bob"
                  style={{ "--i": index } as CSSProperties}
                >
                  <Minimi look={item} />
                </span>
              ))}
            </div>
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
            aria-pressed={motionEnabled}
            onClick={() => setMotionEnabled((enabled) => !enabled)}
          >
            <span aria-hidden="true" />
            {motionEnabled ? "움직임 끄기" : "움직임 켜기"}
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
