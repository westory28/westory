import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type {
  YongmoRole,
  YongmoTableRules,
} from "../../../../../functions/yongmoCore.mjs";
import { acquirePageScrollLock } from "../../../../lib/pageScrollLock";
import { YONGMO_ROLE_TEXT, yongmoDayName } from "../../../../lib/yongmoText";
import { YongmoEmblem, yongmoArt } from "./YongmoArt";
import "./yongmo-guide.css";

/**
 * 길잡이: how 용모파기 is played, one picture to a page, in two parts: the
 * course of a game, turned page by page, and the seven roles on one list, each
 * opened from its card to its side, aim and work by night and by day.
 * The pictures are original works in public/assets/weplay/yongmo (VISUALS.md
 * there) and load only once the guide is opened.
 *
 * It always opens on the course of the game: opening on one's own role would
 * show it to whoever sits beside.
 *
 * The dialog is modal, so it sits in the top layer: it shows above the game
 * frame in native fullscreen as well, and stays a child of the button here.
 */

type Side = "village" | "bandits" | "traitor";
type Part = "play" | "roles";
/** What the physician may do for themself at this table: a room's rules, a solo game, or unknown (the lobby). */
export type YongmoSelfGuard = YongmoTableRules | "solo";
interface Item {
  label: string;
  text: string;
  side?: Side;
  /** A role's work by night or by day. */
  time?: "night" | "day";
}
interface Page {
  title: string;
  /** A scene in guide-*.webp, a role's portrait, or one of the two composed pictures. */
  art:
    | { scene: string; alt: string }
    | { role: YongmoRole }
    | "roles"
    | "verdict";
  lines?: string[];
  items?: Item[];
  /** "sides" lists the two sides with their faces; "says" the day's
   * statements; "duties" a role's aim and work. */
  itemKind?: "sides" | "says" | "duties";
}

const PARTS: { id: Part; label: string }[] = [
  { id: "play", label: "게임 방식" },
  { id: "roles", label: "역할 설명" },
];
const SIDE_ROLES: Record<Side, YongmoRole[]> = {
  village: ["constable", "physician", "shaman", "commoner"],
  bandits: ["bandit", "mole"],
  traitor: ["traitor"],
};
/** Roles shown in red: the bandits' side and the traitor. */
const BAD_ROLES: YongmoRole[] = ["bandit", "mole", "traitor"];
const ROLE_ORDER: YongmoRole[] = [
  "bandit",
  "mole",
  "traitor",
  "constable",
  "physician",
  "shaman",
  "commoner",
];
const ROLE_DOES: Record<YongmoRole, string> = {
  bandit: "밤에 한 사람을 습격하오.",
  mole: "염탐으로 도적을 찾으면 한패가 되오.",
  traitor: "짝수 밤마다 한 사람을 암살하오.",
  constable: "밤에 한 사람이 도적인지 기찰하오.",
  physician: "밤에 한 사람을 습격·암살에서 지키오.",
  shaman: "저승에 간 사람의 역할을 점치오.",
  commoner: "말과 표로 도적을 찾소.",
};

const PLAY_PAGES: Page[] = [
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
        text: "도적을 모두 처형하면 이기오. 배신자가 있는 판에서는 배신자까지 사라져야 하오.",
      },
      {
        side: "bandits",
        label: "도적 편",
        text: "도적과 한패가 된 끄나풀이 남은 사람의 절반이 되면 이기오. 배신자가 살아 있으면 아직 아니오.",
      },
      {
        side: "traitor",
        label: "배신자",
        text: "아홉 명·열두 명 판에만 있소. 혼자 남거나 단둘이 남을 때까지 살아남으면 홀로 이기오.",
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
    title: "밤",
    art: {
      scene: "guide-night",
      alt: "달밤에 담을 넘는 도적, 문을 지키는 의관, 등불을 든 포졸",
    },
    lines: [
      "역할이 있는 사람은 밤에 한 사람을 고르오. 고른 사람의 그림에 도장이 찍히오. 습격당한 이는 저승으로 가오.",
      "첫날 밤에는 도적만 움직이고, 다른 역할은 둘째 밤부터 움직이오. 할 일이 없으면 ‘밤을 보낸다’를 누르오.",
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
    lines: [
      "날이 밝으면 저마다 한 번 말하오. 말일 뿐 표는 아니오.",
      "아래 칸의 ‘밤 › 공론 › 지목 › 변론 › 판결’에서 금빛이 지금 차례요.",
      "아홉 명·열두 명 방에서는 낮 동안 기록 칸 아래에 직접 써서 모두와 이야기할 수 있소. 하루에 열다섯 줄까지요.",
      "방에서 쓴 글은 서버에 기록되고 선생님이 볼 수 있소. 친구에게 욕설이나 폭언을 하면 생활지도 대상이오.",
    ],
    itemKind: "says",
    items: [
      { label: "수상하다", text: "도적 같은 이를 짚소." },
      { label: "믿는다", text: "죄 없어 보이는 이를 감싸오." },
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
      "가장 많이 지목된 한 사람이 최후의 변론에 서오. 지목한 사람의 그림에 도장이 찍히오.",
      "표가 같게 갈리거나, 기권이 가장 많이 지목된 사람의 표 이상이면 아무도 서지 않고 밤이 되오.",
      "누가 누구를 지목했는지는 알리지 않고 표 수만 알리오.",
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
      "여럿이 할 때는 지목된 이가 기록 칸에 하고 싶은 말을 네 줄까지 직접 쓸 수 있소. 다 쓰면 한마디를 고르거나 ‘마친다’를 누르오.",
    ],
  },
  {
    title: "처형과 석방",
    art: "verdict",
    lines: [
      "나머지 사람이 처형과 석방 가운데 하나에 표를 던지오.",
      "처형이 석방보다 많아야 처형하오. 같으면 풀어 주오. 이때도 표 수만 알리오.",
      "처형된 이는 저승으로 가 판에서 빠지오. 그리고 다시 밤이 오오.",
    ],
  },
  {
    title: "여럿이 할 때",
    art: {
      scene: "guide-scarecrow",
      alt: "빈자리에 앉은 허수아비와 자리로 뛰어 돌아오는 아이",
    },
    lines: [
      "낮에 살아 있는 사람 절반 넘게 ‘넘어가자’를 누르면 바로 다음으로 넘어가오. 누른 수는 기록 칸에 ‘넘어가기 (2/8)’처럼 나오오. 최후의 변론은 넘길 수 없소.",
      "밤에는 밤일을 마친 사람 수가 ‘밤을 보내기 (3/8)’처럼 나오오. 밤은 다 같이 정해진 시간만큼 이어지오.",
      "습격·암살당하거나 처형된 사람은 저승으로 가오. 기록 칸 아래에 바로 써서 저승 사람끼리 이야기하오. 산 사람은 보지 못하오.",
      "방에서 쓴 글(낮 채팅·변론·귓속말·저승 이야기)은 판이 끝난 뒤에도 서버에 남아 선생님이 볼 수 있소.",
      "고를 차례에 1분쯤 아무것도 누르지 않으면 허수아비가 대신 두오.",
      "‘돌아온다’를 누르면 내 자리로 돌아오오.",
      "세 번째에는 허수아비가 끝까지 두고, 30분 동안 여럿이 하기를 할 수 없소. 혼자 하기는 괜찮소.",
    ],
  },
];

const VILLAGE_WINS =
  "도적을 모두 처형하면 이기오. 배신자가 있는 판에서는 배신자까지 사라져야 하오. 살아 있는 도적과 한패가 된 끄나풀이 나머지 사람 수만큼 되면 지오.";

/** Whether the physician may tend themself, as this table allows it. */
const selfGuardText = (rules?: YongmoSelfGuard) =>
  rules === "solo"
    ? "자기 자신도 지킬 수 있소."
    : !rules
      ? "여럿이 할 때는 선생님이 정한 대로 따르오. 혼자 하기에서는 자기 자신도 지킬 수 있소."
      : !rules.guardSelf
        ? "이 판에서는 자기 자신을 지킬 수 없소."
        : rules.guardSelfUntil
          ? `이 판에서는 ${yongmoDayName(rules.guardSelfUntil)} 밤까지만 자기 자신을 지킬 수 있소.`
          : "이 판에서는 자기 자신도 지킬 수 있소.";

/** Each role's side, how it wins, and what it does by night and by day. */
const rolePages = (rules?: YongmoSelfGuard): Page[] => [
  {
    title: "일곱 역할",
    art: "roles",
    lines: [
      "도적은 어느 판이든 하나요. 다른 사람의 역할은 아무도 모르오.",
      "다섯 명 판에는 끄나풀과 배신자가 없소. 아홉 명 판의 끄나풀은 염탐으로 도적을 찾고, 열두 명 판의 끄나풀은 처음부터 도적과 한패요.",
    ],
  },
  ...(
    [
      [
        "bandit",
        "살아 있는 도적과 한패가 된 끄나풀이 나머지 사람 수만큼 되면 이기오. 배신자가 살아 있으면 아직 아니오. 도적이 모두 처형되면 지오.",
        "첫째 밤부터 한 사람을 골라 습격하오. 첫날 밤에는 도적만 움직이오. 고른 뒤에도 ‘바꾼다’로 그 밤 세 번까지 다시 고를 수 있소. 여럿이 할 때는 한패가 된 끄나풀과 귓속말을 나누오.",
        "마을 사람인 척 공론에 끼오. 포졸·의관·무당·평민이라고 거짓으로 밝혀도 되오. 마을 사람이 처형되도록 지목과 판결을 이끄오.",
        [
          [
            "알아 둘 것",
            "끄나풀은 도적을 찾아낸 그 밤에 바로 한패로 보이고, 그때부터 습격할 수 없소. 열두 명 판에서는 처음부터 한패로 보이오. 배신자는 누구인지 모르니 습격할 수 있소.",
          ],
        ],
      ],
      [
        "mole",
        "도적 편이오. 도적이 이기면 함께 이기오. 한패가 된 뒤에는 도적 편 수에 함께 세오. 도적이 모두 처형되면 끄나풀이 남아도 지오.",
        "둘째 밤부터 한 사람을 염탐해 도적인지 알아보오. 고르자마자 결과를 알고, 도적을 찾으면 그 밤에 바로 한패가 되어 더는 염탐하지 않소. 열두 명 판에서는 처음부터 도적을 알고 한패이니 염탐하지 않소. 여럿이 할 때는 귓속말에 끼오.",
        "도적을 찾기 전부터 마을을 헷갈리게 하오. 거짓으로 역할을 밝히거나 마을 사람을 지목해 도적을 돕소.",
        [
          [
            "알아 둘 것",
            "포졸이 기찰해도 끄나풀은 도적으로 나오지 않소. 한패가 되기 전에는 도적도 끄나풀을 모르니 습격당할 수 있소. 도적을 찾은 그 밤부터는(열두 명 판에서는 처음부터) 습격당하지 않소.",
          ],
        ],
      ],
      [
        "traitor",
        "누구의 편도 아니오. 혼자 남거나 단둘이 남을 때까지 살아남으면 홀로 이기오. 그 전에 처형되거나 습격당하면 지오.",
        "둘째·넷째처럼 짝수 밤마다 한 사람을 골라 암살하오. 도적도 노릴 수 있소. 첫날 밤과 홀수 밤에는 쉬오.",
        "마을 사람인 척 공론에 끼오. 역할을 거짓으로 밝혀도 되오. 도적과 마을이 서로 줄어들도록 지목과 판결을 이끄오.",
        [
          [
            "알아 둘 것",
            "포졸이 기찰하면 배신자도 도적으로 나오오. 의관이 지킨 사람은 암살에서도 살아나오. 아홉 명·열두 명 판에 하나씩 있소.",
          ],
        ],
      ],
      [
        "constable",
        VILLAGE_WINS,
        "둘째 밤부터 한 사람을 기찰해 도적인지 알아내오. 한 번 기찰한 사람은 다시 고를 수 없소.",
        "‘신분 밝히기’로 포졸임을 밝히고 기찰한 결과를 알릴 수 있소. 밝히면 도적에게 노려지기 쉽소.",
        [
          [
            "알아 둘 것",
            "끄나풀은 기찰해도 도적이 아니라고 나오고, 배신자는 도적으로 나오오. 도적 편도 포졸이라고 속일 수 있소.",
          ],
        ],
      ],
      [
        "physician",
        VILLAGE_WINS,
        "둘째 밤부터 한 사람을 골라 지키오. 그 사람이 습격이나 암살을 당하면 살려 내오. 같은 사람을 여러 밤 잇달아 지켜도 되오.",
        "지킨 사람이 습격을 받고 살아났다면 그 사람은 대개 도적이 아니오. 다만 배신자는 도적도 노리오. 의관이라고 밝히면 도적의 표적이 되기 쉽소.",
        [["자기 지키기", selfGuardText(rules)]],
      ],
      [
        "shaman",
        VILLAGE_WINS,
        "둘째 밤부터 저승에 간 사람 하나를 골라 역할을 점치오. 아직 저승에 간 사람이 없으면 쉬오.",
        "‘신분 밝히기’로 점괘를 알려 처형된 이가 도적이었는지 마을에 알리오.",
        [
          [
            "알아 둘 것",
            "도적 편도 무당이라고 속일 수 있소. 점괘가 엇갈리면 누구 말이 참인지 따져 보오.",
          ],
        ],
      ],
      [
        "commoner",
        VILLAGE_WINS,
        "할 일이 없소. 여럿이 할 때는 나만 보는 짐작을 한 줄 쓰오.",
        "누구 말이 앞뒤가 맞는지 살펴 공론·지목·판결로 도적을 가려내오.",
        [["알아 둘 것", "평민이 가장 많소. 평민의 표가 판을 가르오."]],
      ],
    ] as [YongmoRole, string, string, string, [string, string][]][]
  ).map(
    ([role, wins, night, day, notes]): Page => ({
      title: YONGMO_ROLE_TEXT[role].name,
      art: { role },
      itemKind: "duties",
      items: [
        { label: "이기는 길", text: wins },
        { label: "밤", text: night, time: "night" },
        { label: "낮", text: day, time: "day" },
        ...notes.map(([label, text]) => ({ label, text })),
      ],
    }),
  ),
];

/** The pictures a page shows, so the next page can be fetched ahead. */
const picturesOf = (page: Page | undefined): string[] =>
  !page
    ? []
    : page.art === "roles"
      ? ROLE_ORDER.map((role) => `role-${role}`)
      : page.art === "verdict"
        ? ["guide-execute", "guide-free"]
        : "role" in page.art
          ? [`role-${page.art.role}`]
          : [page.art.scene];

/** The role a page is about, if it is one role's page. */
const roleOf = (page: Page): YongmoRole | null =>
  typeof page.art === "object" && "role" in page.art ? page.art.role : null;

/** The page read aloud as one piece when it changes; `count` when the pages
 * are turned one by one. */
const spoken = (page: Page, index: number, count?: number) =>
  [
    count
      ? `${count}쪽 가운데 ${index + 1}쪽, ${page.title}.`
      : `${page.title}.`,
    ...(typeof page.art === "object" && "role" in page.art
      ? [`${YONGMO_ROLE_TEXT[page.art.role].side}.`]
      : []),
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

function PageArt({
  page,
  shown,
  onPick,
}: {
  page: Page;
  shown: boolean;
  /** A role's card was pressed: show that role's page. */
  onPick?: (role: YongmoRole) => void;
}) {
  if (page.art === "roles")
    return (
      <ul className="yongmo-guide-art is-roles">
        {ROLE_ORDER.map((role) => {
          const text = YONGMO_ROLE_TEXT[role];
          const bad = BAD_ROLES.includes(role);
          return (
            <li key={role} className={bad ? "is-bad" : ""}>
              {/* The whole card is the button; only the page on show has
                  them, so focus never lands on a hidden page. */}
              {shown && onPick && (
                <button
                  type="button"
                  className="yongmo-guide-pick"
                  data-role={role}
                  aria-label={`${text.name} 설명 보기`}
                  onClick={() => onPick(role)}
                />
              )}
              {/* The name on the picture's top left, the side on its bottom right. */}
              <span className="yongmo-guide-face">
                <Picture
                  shown={shown}
                  name={`role-${role}`}
                  width={640}
                  height={960}
                />
                <b className="yongmo-guide-name">{text.name}</b>
                <span className="yongmo-guide-side">{text.side}</span>
              </span>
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
            [
              "guide-execute",
              "처형",
              "사또가 판결문에 붉은 인장을 찍고, 포졸이 죄인을 관아 문 밖으로 데리고 나가는 뒷모습",
              "",
            ],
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
  if ("role" in page.art) {
    const { role } = page.art;
    return (
      <figure
        className={`yongmo-guide-art is-portrait${BAD_ROLES.includes(role) ? " is-bad" : ""}`}
      >
        <Picture
          shown={shown}
          name={`role-${role}`}
          alt={`${YONGMO_ROLE_TEXT[role].name}의 모습`}
          width={640}
          height={960}
        />
        <figcaption className="yongmo-guide-name">
          {YONGMO_ROLE_TEXT[role].name}
        </figcaption>
        <span className="yongmo-guide-side">{YONGMO_ROLE_TEXT[role].side}</span>
      </figure>
    );
  }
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
              className={
                item.side
                  ? `is-${item.side}`
                  : item.time
                    ? `is-${item.time}`
                    : undefined
              }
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

function GuideDialog({
  selfGuard,
  onClose,
}: {
  selfGuard?: YongmoSelfGuard;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const forward = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  // Where focus goes once the page asked for is on show.
  const focusTo = useRef<"back" | YongmoRole | null>(null);
  const [part, setPart] = useState<Part>("play");
  const [index, setIndex] = useState(0);
  const roles = useMemo(() => rolePages(selfGuard), [selfGuard]);
  // 게임 방식 is turned page by page; 역할 설명 is a list of six roles, each
  // opened from its card and left by 목록.
  const paged = part === "play";
  const pages = paged ? PLAY_PAGES : roles;
  const page = pages[index] ?? pages[0];
  const role = roleOf(page);
  const last = pages.length - 1;
  const go = (to: number) => setIndex(Math.max(0, Math.min(last, to)));
  // Pressing 역할 설명 on a role's page also goes back to the list.
  const choose = (next: Part) => {
    if (next === part && paged) return;
    setPart(next);
    setIndex(0);
  };
  const close = () => {
    if (dialog.current?.open) dialog.current.close();
    onClose();
  };
  const pick = (picked: YongmoRole) => {
    const at = pages.findIndex((item) => roleOf(item) === picked);
    if (at < 0) return;
    // The pressed card leaves with the list; focus waits on 목록.
    focusTo.current = "back";
    setIndex(at);
  };
  const toList = () => {
    // Back on the list, focus is on the card of the role just read.
    focusTo.current = role;
    setIndex(0);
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
    for (const name of picturesOf(pages[index + 1])) {
      const image = new Image();
      image.decoding = "async";
      image.src = yongmoArt(name);
    }
  }, [pages, index]);

  useEffect(() => {
    const want = focusTo.current;
    focusTo.current = null;
    if (!want) return;
    (want === "back"
      ? back.current
      : dialog.current?.querySelector<HTMLElement>(
          `.yongmo-guide-pick[data-role="${want}"]`,
        )
    )?.focus();
  }, [part, index]);

  // A page longer than a very short screen scrolls under the buttons; it is
  // then a stop on the Tab round, so the keys can scroll it too.
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const node = dialog.current?.querySelector<HTMLElement>(
      ".yongmo-guide-page.is-on",
    );
    if (!node || typeof ResizeObserver === "undefined") return;
    const measure = () => setScrolls(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [part, index]);

  const keys = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (paged && (event.key === "ArrowRight" || event.key === "ArrowLeft")) {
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
    if (!paged || event.pointerType === "mouse" || !event.isPrimary) return;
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
      data-part={part}
      data-page={index + 1}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={keys}
    >
      <div className="yongmo-guide-head">
        {/* A role's name is on its picture; here is the way back to the list. */}
        {role && (
          <button
            ref={back}
            type="button"
            className="yongmo-guide-back"
            onClick={toList}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M15 5l-7 7 7 7" />
            </svg>
            목록
          </button>
        )}
        <h2 className={role ? "is-quiet" : undefined}>{page.title}</h2>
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
      <div
        className="yongmo-buttons is-choice yongmo-guide-parts"
        role="group"
        aria-label="길잡이 갈래"
      >
        {PARTS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={part === item.id}
            onClick={() => choose(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {/* Every page of a part is laid in the same place, so the guide keeps
          the height of the part's longest page and the buttons stay put as
          the pages turn. */}
      <div
        key={part}
        className="yongmo-guide-pages"
        onPointerDown={swipeStart}
        onPointerUp={swipeEnd}
        onPointerCancel={() => (swipe.current = null)}
      >
        {pages.map((item, at) => (
          <div
            key={item.title}
            className={`yongmo-guide-page${at === index ? " is-on" : ""}`}
            aria-hidden={at === index ? undefined : true}
            {...(at === index && scrolls
              ? { tabIndex: 0, role: "region", "aria-label": item.title }
              : {})}
          >
            <PageArt page={item} shown={at === index} onPick={pick} />
            <PageText page={item} />
          </div>
        ))}
      </div>
      <p className="yongmo-guide-spoken" aria-live="polite">
        {spoken(page, index, paged ? pages.length : undefined)}
      </p>
      {paged && (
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
            aria-label={`${pages.length}쪽 가운데 ${index + 1}쪽`}
          >
            {pages.map((item, at) => (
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
      )}
    </dialog>
  );
}

/**
 * 길잡이: how 용모파기 is played, in pictures. The button sits just left of
 * the sound button in the lobby and at the table. `selfGuard` tells the
 * physician's page what this table allows; the lobby gives none.
 */
export function YongmoGuideButton({
  selfGuard,
}: {
  selfGuard?: YongmoSelfGuard;
}) {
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
          selfGuard={selfGuard}
          onClose={() => {
            setOpen(false);
            button.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </>
  );
}
