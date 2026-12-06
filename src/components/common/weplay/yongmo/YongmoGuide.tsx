import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { YongmoRole } from "../../../../../functions/yongmoCore.mjs";
import { acquirePageScrollLock } from "../../../../lib/pageScrollLock";
import { YONGMO_ROLE_TEXT } from "../../../../lib/yongmoText";
import { YongmoEmblem, yongmoArt } from "./YongmoArt";
import "./yongmo-guide.css";

/**
 * 길잡이: how 용모파기 is played, one picture to a page. The pictures are
 * original works in public/assets/weplay/yongmo (VISUALS.md there) and load
 * only once the guide is opened.
 *
 * The dialog is modal, so it sits in the top layer: it shows above the game
 * frame in native fullscreen as well, and stays a child of the button here.
 */

type Side = "village" | "bandits";
interface Item {
  label: string;
  text: string;
  side?: Side;
}
interface Page {
  title: string;
  /** A scene in guide-*.webp, or one of the two composed pictures. */
  art: { scene: string; alt: string } | "roles" | "verdict";
  lines?: string[];
  items?: Item[];
  /** "sides" lists the two sides with their faces; "says" the day's statements. */
  itemKind?: "sides" | "says";
}

const SIDE_ROLES: Record<Side, YongmoRole[]> = {
  village: ["constable", "physician", "shaman", "commoner"],
  bandits: ["bandit", "mole"],
};
const ROLE_ORDER: YongmoRole[] = [
  "bandit",
  "mole",
  "constable",
  "physician",
  "shaman",
  "commoner",
];
const ROLE_DOES: Record<YongmoRole, string> = {
  bandit: "밤에 한 사람을 습격하오.",
  mole: "염탐으로 도적을 찾으면 한패가 되오.",
  constable: "밤에 한 사람이 도적인지 기찰하오.",
  physician: "밤에 한 사람을 습격에서 지키오.",
  shaman: "떠난 사람의 역할을 점치오.",
  commoner: "말과 표로 도적을 찾소.",
};

const PAGES: Page[] = [
  {
    title: "판의 목표",
    art: {
      scene: "guide-sides",
      alt: "마을 사람들과 복면 도적이 마당에서 마주 선 모습",
    },
    itemKind: "sides",
    items: [
      {
        side: "village",
        label: "마을 편",
        text: "도적을 모두 옥에 가두면 이기오.",
      },
      {
        side: "bandits",
        label: "도적 편",
        text: "도적이 남은 사람의 절반이 되면 이기오.",
      },
    ],
  },
  {
    title: "투전 뽑기",
    art: { scene: "guide-draw", alt: "등잔 아래에서 투전을 한 장씩 뽑는 손들" },
    lines: [
      "저마다 투전 한 장을 뽑소. 그 패가 내 역할이오.",
      "내 역할은 나만 아오. 남에게 들키지 마오!",
    ],
  },
  {
    title: "여섯 역할",
    art: "roles",
    lines: ["도적끼리는 서로를 아오. 다른 사람의 역할은 아무도 모르오."],
  },
  {
    title: "밤",
    art: {
      scene: "guide-night",
      alt: "달밤에 담을 넘는 도적, 문을 지키는 의관, 등불을 든 포졸",
    },
    lines: [
      "역할이 있는 사람은 밤에 한 사람을 고르오. 습격당한 이는 판에서 빠지오.",
      "할 일이 없으면 ‘밤을 보낸다’를 누르오. 첫째 밤에는 습격이 없소.",
      "여럿이 할 때 밤은 정해진 시간을 다 채우오. 빨리 골라도 일찍 밝지 않소.",
      "여럿이 할 때는 밤마다 먼저 한 줄을 쓰오. 도적 편은 한패와 귓속말을 하고, 나머지는 나만 보는 짐작을 적소.",
    ],
  },
  {
    title: "낮 공론",
    art: {
      scene: "guide-talk",
      alt: "마을 마당에서 서로를 의심하며 말다툼하는 사람들",
    },
    lines: ["날이 밝으면 저마다 한 번 말하오."],
    itemKind: "says",
    items: [
      { label: "도적 지목", text: "도적 같은 이를 짚소." },
      { label: "무죄 지지", text: "죄 없어 보이는 이를 감싸오." },
      { label: "신분 밝히기", text: "내 역할을 밝히오. 거짓일 수도 있소!" },
      { label: "넘긴다", text: "말없이 넘어가오." },
    ],
  },
  {
    title: "지목",
    art: {
      scene: "guide-accuse",
      alt: "마을 사람들이 한 사람을 가리키는 모습",
    },
    lines: [
      "공론이 끝나면 도적 같은 이를 지목하오. 기권해도 되오.",
      "가장 많이 지목된 한 사람이 최후의 변론에 서오.",
      "표가 같게 갈리면 아무도 서지 않고 밤이 되오.",
    ],
  },
  {
    title: "최후의 변론",
    art: {
      scene: "guide-plea",
      alt: "멍석 위에 무릎 꿇고 마지막 말을 하는 사람과 듣는 마을 사람들",
    },
    lines: [
      "지목된 이는 마지막으로 한마디 하오.",
      "역할을 밝혀도, 남을 짚어도, 입을 다물어도 되오.",
    ],
  },
  {
    title: "하옥과 석방",
    art: "verdict",
    lines: [
      "나머지 사람이 하옥과 석방 가운데 하나에 표를 던지오.",
      "하옥이 석방보다 많아야 옥에 가두오. 같으면 풀어 주오.",
      "옥에 간 이는 판에서 빠지오. 그리고 다시 밤이 오오.",
    ],
  },
  {
    title: "여럿이 할 때",
    art: {
      scene: "guide-scarecrow",
      alt: "빈자리에 앉은 허수아비와 자리로 뛰어 돌아오는 아이",
    },
    lines: [
      "낮에 살아 있는 사람 절반 넘게 ‘넘어가자’를 누르면 바로 다음으로 넘어가오.",
      "고를 차례에 1분쯤 아무것도 누르지 않으면 봇이 대신 두오.",
      "‘돌아온다’를 누르면 내 자리로 돌아오오.",
      "세 번째에는 봇이 끝까지 두고, 30분 동안 여럿이 하기를 할 수 없소. 혼자 하기는 괜찮소.",
    ],
  },
];

/** The pictures a page shows, so the next page can be fetched ahead. */
const picturesOf = (page: Page | undefined): string[] =>
  !page
    ? []
    : page.art === "roles"
      ? ROLE_ORDER.map((role) => `role-${role}`)
      : page.art === "verdict"
        ? ["guide-jail", "guide-free"]
        : [page.art.scene];

/** The page read aloud as one piece when it changes. */
const spoken = (page: Page, index: number) =>
  [
    `${PAGES.length}쪽 가운데 ${index + 1}쪽, ${page.title}.`,
    ...(page.art === "roles"
      ? ROLE_ORDER.map(
          (role) =>
            `${YONGMO_ROLE_TEXT[role].name}, ${YONGMO_ROLE_TEXT[role].side}: ${ROLE_DOES[role]}`,
        )
      : []),
    ...(page.lines ?? []),
    ...(page.items ?? []).map((item) => `${item.label}: ${item.text}`),
  ].join(" ");

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** A page's picture. Pages not on show keep their place but fetch nothing. */
function Picture({
  shown,
  name,
  alt = "",
  width = 960,
  height = 720,
}: {
  shown: boolean;
  name: string;
  alt?: string;
  width?: number;
  height?: number;
}) {
  if (!shown) return null;
  return (
    <img
      src={yongmoArt(name)}
      alt={alt}
      width={width}
      height={height}
      decoding="async"
      draggable={false}
    />
  );
}

function PageArt({ page, shown }: { page: Page; shown: boolean }) {
  if (page.art === "roles")
    return (
      <ul className="yongmo-guide-art is-roles">
        {ROLE_ORDER.map((role) => {
          const text = YONGMO_ROLE_TEXT[role];
          const bad = SIDE_ROLES.bandits.includes(role);
          return (
            <li key={role} className={bad ? "is-bad" : ""}>
              <span className="yongmo-guide-face">
                <Picture
                  shown={shown}
                  name={`role-${role}`}
                  width={640}
                  height={960}
                />
                <b>{text.name}</b>
              </span>
              <span className="yongmo-guide-side">{text.side}</span>
              <p>{ROLE_DOES[role]}</p>
            </li>
          );
        })}
      </ul>
    );
  if (page.art === "verdict")
    return (
      <div className="yongmo-guide-art is-pair">
        {(
          [
            ["guide-jail", "하옥", "포졸이 묶인 사람을 옥에 들이는 모습", ""],
            ["guide-free", "석방", "풀려나 기뻐하며 걸어가는 사람", "is-free"],
          ] as const
        ).map(([scene, stamp, alt, tone]) => (
          <figure key={scene}>
            <Picture shown={shown} name={scene} alt={alt} />
            <figcaption className={`yongmo-guide-stamp ${tone}`}>
              {stamp}
            </figcaption>
          </figure>
        ))}
      </div>
    );
  return (
    <figure className="yongmo-guide-art">
      <Picture shown={shown} name={page.art.scene} alt={page.art.alt} />
    </figure>
  );
}

function PageText({ page }: { page: Page }) {
  return (
    <div className="yongmo-guide-text">
      {page.lines && (
        <ul className="yongmo-guide-lines">
          {page.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {page.items && (
        <ul className={`yongmo-guide-items is-${page.itemKind}`}>
          {page.items.map((item) => (
            <li
              key={item.label}
              className={item.side ? `is-${item.side}` : undefined}
            >
              {item.side && (
                <span className="yongmo-guide-faces">
                  {SIDE_ROLES[item.side].map((role) => (
                    <YongmoEmblem key={role} role={role} />
                  ))}
                </span>
              )}
              <b>{item.label}</b>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GuideDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const forward = useRef<HTMLButtonElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const [index, setIndex] = useState(0);
  const page = PAGES[index];
  const last = PAGES.length - 1;
  const go = (to: number) => setIndex(Math.max(0, Math.min(last, to)));
  const close = () => {
    if (dialog.current?.open) dialog.current.close();
    onClose();
  };

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!node.open) node.showModal();
    forward.current?.focus({ preventScroll: true });
    const release = acquirePageScrollLock();
    return () => {
      release();
      if (node.open) node.close();
    };
  }, []);

  // The next page's pictures are on their way while this one is read.
  useEffect(() => {
    for (const name of picturesOf(PAGES[index + 1])) {
      const image = new Image();
      image.decoding = "async";
      image.src = yongmoArt(name);
    }
  }, [index]);

  const keys = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      go(index + (event.key === "ArrowRight" ? 1 : -1));
      return;
    }
    if (event.key !== "Tab") return;
    // Focus goes round inside the guide and never reaches the game behind it.
    event.preventDefault();
    const controls = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE),
    ).filter((node) => node.getClientRects().length > 0);
    if (!controls.length) return;
    const at = controls.indexOf(document.activeElement as HTMLElement);
    const step = event.shiftKey ? -1 : 1;
    const next =
      at < 0
        ? event.shiftKey
          ? controls.length - 1
          : 0
        : (at + step + controls.length) % controls.length;
    controls[next].focus();
  };

  const swipeStart = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || !event.isPrimary) return;
    swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  const swipeEnd = (event: PointerEvent<HTMLDivElement>) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start || start.id !== event.pointerId) return;
    const dx = event.clientX - start.x,
      dy = event.clientY - start.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5)
      go(index + (dx < 0 ? 1 : -1));
  };

  return (
    <dialog
      ref={dialog}
      className="yongmo-guide"
      aria-label="용모파기 길잡이"
      data-page={index + 1}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={keys}
    >
      <div className="yongmo-guide-head">
        <h2>{page.title}</h2>
        <button
          type="button"
          className="yongmo-guide-close"
          aria-label="닫기"
          title="닫기"
          onClick={close}
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      {/* Every page is laid in the same place, so the guide keeps the height
          of its longest page and the buttons stay put as the pages turn. */}
      <div
        className="yongmo-guide-pages"
        onPointerDown={swipeStart}
        onPointerUp={swipeEnd}
        onPointerCancel={() => (swipe.current = null)}
      >
        {PAGES.map((item, at) => (
          <div
            key={item.title}
            className={`yongmo-guide-page${at === index ? " is-on" : ""}`}
            aria-hidden={at === index ? undefined : true}
          >
            <PageArt page={item} shown={at === index} />
            <PageText page={item} />
          </div>
        ))}
      </div>
      <p className="yongmo-guide-spoken" aria-live="polite">
        {spoken(page, index)}
      </p>
      <div className="yongmo-buttons yongmo-guide-nav">
        <button
          type="button"
          aria-disabled={index === 0}
          onClick={() => go(index - 1)}
        >
          이전
        </button>
        <span
          className="yongmo-guide-dots"
          role="img"
          aria-label={`${PAGES.length}쪽 가운데 ${index + 1}쪽`}
        >
          {PAGES.map((item, at) => (
            <i key={item.title} className={at === index ? "is-on" : ""} />
          ))}
        </span>
        <button
          ref={forward}
          type="button"
          className="is-main"
          onClick={() => (index === last ? close() : go(index + 1))}
        >
          {index === last ? "닫기" : "다음"}
        </button>
      </div>
    </dialog>
  );
}

/**
 * 길잡이: how 용모파기 is played, in pictures. The button sits just left of
 * the sound button in the lobby and at the table.
 */
export function YongmoGuideButton() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="yongmo-tool is-guide"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        길잡이
      </button>
      {open && (
        <GuideDialog
          onClose={() => {
            setOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}
