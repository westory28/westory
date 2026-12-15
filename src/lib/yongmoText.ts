import type {
  YongmoActionKind,
  YongmoRole,
  YongmoSpeech,
} from "../../functions/yongmoCore.mjs";

/** Words only. No network or account code, so the game can be mounted alone. */
export const YONGMO_TITLE = "용모파기";
export const YONGMO_HANJA = "容貌疤記";

export const YONGMO_ROLE_TEXT: Record<
  YongmoRole,
  { name: string; hanja: string; side: string; does: string }
> = {
  bandit: {
    name: "도적",
    hanja: "盜賊",
    side: "도적 편",
    does: "밤마다 한 사람을 습격합니다.",
  },
  mole: {
    name: "끄나풀",
    hanja: "內應",
    side: "도적 편",
    does: "둘째 밤부터 한 사람씩 염탐해 도적을 찾으면 한패가 됩니다.",
  },
  traitor: {
    name: "배신자",
    hanja: "背信者",
    side: "홀로",
    does: "누구의 편도 아닙니다. 둘째·넷째처럼 짝수 밤마다 한 사람을 암살하고, 끝까지 살아남으면 홀로 이깁니다.",
  },
  constable: {
    name: "포졸",
    hanja: "捕卒",
    side: "마을 편",
    does: "둘째 밤부터 한 사람씩 기찰해 도적인지 알아냅니다. 배신자도 도적으로 보입니다.",
  },
  physician: {
    name: "의관",
    hanja: "醫官",
    side: "마을 편",
    does: "둘째 밤부터 한 사람을 지켜 습격과 암살에서 살립니다.",
  },
  shaman: {
    name: "무당",
    hanja: "巫堂",
    side: "마을 편",
    does: "둘째 밤부터 저승으로 간 사람 하나의 정체를 점칩니다.",
  },
  commoner: {
    name: "평민",
    hanja: "平民",
    side: "마을 편",
    does: "낮의 공론과 지목, 판결로 도적을 가려냅니다.",
  },
};

/** The mole's work at a table where it starts joined (twelve players). */
export const YONGMO_MOLE_JOINED_DOES =
  "처음부터 도적과 한패입니다. 염탐하지 않고 도적을 도와 마을을 속입니다.";
/** A role's work; `joined` when the table's mole starts joined. */
export const yongmoRoleDoes = (role: YongmoRole, joined: boolean) =>
  role === "mole" && joined
    ? YONGMO_MOLE_JOINED_DOES
    : YONGMO_ROLE_TEXT[role].does;

export const YONGMO_ACTION_TEXT: Record<
  YongmoActionKind,
  { verb: string; ask: string; done: string }
> = {
  raid: {
    verb: "습격",
    ask: "누구를 습격할까요?",
    done: "습격하기로 했습니다",
  },
  spy: { verb: "염탐", ask: "누구를 염탐할까요?", done: "염탐하기로 했습니다" },
  probe: {
    verb: "기찰",
    ask: "누구를 기찰할까요?",
    done: "기찰하기로 했습니다",
  },
  guard: { verb: "지킴", ask: "누구를 지킬까요?", done: "지키기로 했습니다" },
  divine: {
    verb: "점괘",
    ask: "누구의 정체를 점칠까요?",
    done: "점치기로 했습니다",
  },
  ambush: {
    verb: "암살",
    ask: "누구를 암살할까요?",
    done: "암살하기로 했습니다",
  },
};

const DAY_NAMES = [
  "첫째",
  "둘째",
  "셋째",
  "넷째",
  "다섯째",
  "여섯째",
  "일곱째",
  "여덟째",
  "아홉째",
  "열째",
];
export const yongmoDayName = (day: number) =>
  DAY_NAMES[day - 1] ?? `${day}번째`;

/** Picks the particle that fits the last syllable: josa("돌쇠", "이", "가"). */
export const josa = (word: string, closed: string, open: string) => {
  const last = [...word.replace(/[^가-힣a-zA-Z0-9]+$/u, "")].pop() ?? "";
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3)
    return `${word}${(code - 0xac00) % 28 ? closed : open}`;
  // Digits and Latin letters read aloud: 0,1,3,6,7,8 and l,m,n,r end closed.
  return `${word}${/[013678lmnrLMNR]/.test(last) ? closed : open}`;
};

export function yongmoSpeechText(
  speech: YongmoSpeech,
  name: (seat: number) => string,
) {
  const target = speech.target >= 0 ? name(speech.target) : "";
  if (speech.kind === "suspect") return `${target}, 아무래도 수상하오.`;
  if (speech.kind === "trust")
    return `${josa(target, "은", "는")} 믿을 만하오.`;
  const role = speech.role || "commoner";
  if (role === "commoner") return "나는 죄 없는 평민이오.";
  const claim = `나는 ${YONGMO_ROLE_TEXT[role].name}이오.`;
  if (!target) return claim;
  if (role === "constable")
    return speech.verdict === "bandit"
      ? `${claim} 기찰해 보니 ${josa(target, "이", "가")} 도적이오!`
      : `${claim} 기찰해 보니 ${josa(target, "은", "는")} 도적이 아니오.`;
  const found = YONGMO_ROLE_TEXT[speech.verdict as YongmoRole]?.name ?? "평민";
  return `${claim} 점괘를 보니 ${josa(target, "은", "는")} ${josa(found, "이었소", "였소")}.`;
}

/** How a game is won and judged, for the help beside the title and the menu. */
export const YONGMO_RULE_TEXT = [
  "마을 편: 도적을 모두 처형하면 이깁니다. 배신자가 있는 판에서는 배신자까지 사라져야 합니다.",
  "도적 편: 도적과 한패가 된 끄나풀이 남은 사람의 절반이 되면 이깁니다. 배신자가 살아 있으면 아직 아닙니다.",
  "배신자: 혼자 남거나 단둘이 남을 때까지 살아남으면 홀로 이깁니다.",
  "첫날 밤에는 도적만 움직입니다. 다른 역할은 둘째 밤부터 움직입니다.",
  "지목을 가장 많이 받은 사람은 최후의 변론을 하고, 나머지가 처형·석방을 정합니다.",
  "처형 표가 석방 표보다 많아야 처형됩니다. 지목이 같은 수로 갈리거나, 기권 표가 가장 많이 지목된 사람의 표 이상이면 아무도 세우지 않습니다.",
  "지목과 판결은 표 수만 알리고, 누가 누구에게 던졌는지는 알리지 않습니다.",
  "습격·암살·처형으로 쓰러진 사람은 저승으로 가서 저승 사람끼리만 이야기합니다.",
  "9명·12명 방에서는 낮 동안 모두가 채팅할 수 있습니다.",
];
