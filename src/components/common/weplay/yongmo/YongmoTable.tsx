import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import "@fontsource/noto-serif-kr/400.css";
import "@fontsource/noto-serif-kr/700.css";
import type {
  YongmoActionKind,
  YongmoDay,
  YongmoFact,
  YongmoPhase,
  YongmoRole,
  YongmoSpeech,
  YongmoSpeechInput,
} from "../../../../../functions/yongmoCore.mjs";
import {
  yongmoMoleJoined,
  yongmoTeam,
} from "../../../../../functions/yongmoCore.mjs";
import {
  YONGMO_ACTION_TEXT,
  YONGMO_ROLE_TEXT,
  YONGMO_RULE_TEXT,
  josa,
  yongmoDayName,
  yongmoRoleDoes,
  yongmoSpeechText,
} from "../../../../lib/yongmoText";
import InfoHelp from "../../InfoHelp";
import {
  YongmoEmblem,
  YongmoFace,
  YongmoRoleArt,
  YongmoScene,
  YongmoTitle,
  yongmoFaceArt,
  yongmoFaces,
} from "./YongmoArt";
import { YongmoGuideButton } from "./YongmoGuide";
import {
  YongmoFullscreenButton,
  YongmoSoundButton,
  yongmoMenuIcon,
} from "./YongmoShell";
import { YONGMO_LINE_MAX, type YongmoSession } from "./yongmoSession";
import type { YongmoCue } from "./useYongmoMusic";
import { playYongmoStrike, unlockYongmoSound } from "./yongmoSound";
import "./yongmo.css";

const ROLE_ORDER: YongmoRole[] = [
  "bandit",
  "mole",
  "traitor",
  "constable",
  "physician",
  "shaman",
  "commoner",
];
const CLAIMABLE: YongmoRole[] = [
  "constable",
  "physician",
  "shaman",
  "commoner",
];
type Compose = "" | "claim";
/** What a tap on a seat can lead to. */
type Kind = "suspect" | "trust" | "vote" | "act" | "jail" | "free" | "report";
/** An action chosen in the dock that waits for a seat. */
type Armed = "" | "suspect" | "trust" | "vote" | "act";
// How long a notice stays up in a timed room before the table shows again.
const NOTICE_MS = { role: 9000, dawn: 7000, tally: 4500, verdict: 6500 };
/**
 * Where a result strip falls in the line of landings: the middle first, then
 * outward, the left one of each pair before the right. An odd line's middle
 * strip lands alone, so no place in the line is left empty.
 */
const strikeOrder = (index: number, count: number) => {
  const middle = (count - 1) / 2;
  const away = Math.abs(index - middle);
  return count % 2
    ? 2 * away - (index < middle ? 1 : 0)
    : 2 * Math.floor(away) + (index > middle ? 1 : 0);
};
/** Seconds from a strip's strike starting to its touching the ground (yongmo-strike). */
const STRIKE_LANDS = 0.19;

/** The night's work, asked and answered in the table's own voice. */
const NIGHT: Record<
  YongmoActionKind,
  { ask: string; sure: (who: string) => string; go: string; done: string }
> = {
  raid: {
    ask: "누구를 습격하겠소?",
    sure: (who) => `${josa(who, "을", "를")} 습격하겠소?`,
    go: "습격한다",
    done: "습격하기로 했소",
  },
  spy: {
    ask: "누구를 염탐하겠소?",
    sure: (who) => `${josa(who, "을", "를")} 염탐하겠소?`,
    go: "염탐한다",
    done: "염탐하기로 했소",
  },
  probe: {
    ask: "누구를 기찰하겠소?",
    sure: (who) => `${josa(who, "을", "를")} 기찰하겠소?`,
    go: "기찰한다",
    done: "기찰하기로 했소",
  },
  guard: {
    ask: "누구를 지키겠소?",
    sure: (who) => `${josa(who, "을", "를")} 지키겠소?`,
    go: "지킨다",
    done: "지키기로 했소",
  },
  divine: {
    ask: "누구의 정체를 점치겠소?",
    sure: (who) => `${who}의 정체를 점치겠소?`,
    go: "점친다",
    done: "점치기로 했소",
  },
  ambush: {
    ask: "누구를 암살하겠소?",
    sure: (who) => `${josa(who, "을", "를")} 암살하겠소?`,
    go: "암살한다",
    done: "암살하기로 했소",
  },
};
/**
 * Named the same in the dock and in the choice a seat's popup offers. A word
 * in the day's talk is only said aloud, so it is named apart from the vote.
 */
const KIND_LABEL: Record<Kind, string> = {
  suspect: "수상하다",
  trust: "믿는다",
  vote: "도적 지목",
  act: "",
  jail: "처형",
  free: "석방",
  report: "",
};
const KIND_GO: Record<Kind, string> = {
  suspect: "말한다",
  trust: "말한다",
  vote: "지목한다",
  act: "",
  jail: "처형한다",
  free: "석방한다",
  // A role told, with or without a seat, as the dock's 신분 밝히기 asks.
  report: "밝힌다",
};
/** A day's steps in order, shown in the dock with the one under way marked. */
const STEPS: { phase: YongmoPhase; label: string }[] = [
  { phase: "night", label: "밤" },
  { phase: "talk", label: "공론" },
  { phase: "vote", label: "지목" },
  { phase: "plea", label: "변론" },
  { phase: "judge", label: "판결" },
];
/** The winning side's colour on the result bars. */
const sideOf = (role: YongmoRole) => yongmoTeam(role);
/** Roles shown in the bandits' red: the side, and the traitor that strikes alone. */
const badRole = (role: YongmoRole | "") =>
  role === "bandit" || role === "mole" || role === "traitor";
/** Who fell in a night: every victim, the first alone in a record from before. */
const victimsOf = (day: YongmoDay) =>
  day.victims ?? (day.victim >= 0 ? [day.victim] : []);
/** "갑" / "갑과 을" / "갑, 을과 병", the last name left for its own particle. */
const nameList = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -2).map((item) => `${item}, `).join("")}${josa(names[names.length - 2], "과", "와")} ${names[names.length - 1]}`;
/** What the morning tells of the night. */
function dawnText(day: YongmoDay, name: (seat: number) => string) {
  const victims = victimsOf(day);
  if (!victims.length)
    return day.saved ? "간밤의 습격을 의관이 막아 냈소." : "조용한 밤이었소.";
  const fell = `간밤에 ${josa(nameList(victims.map(name)), "이", "가")} 습격당해 저승으로 갔소.`;
  return day.saved ? `${fell} 의관이 다른 한 사람을 지켜 냈소.` : fell;
}
/** Why a counted vote put nobody forward. */
function noAccused(day: YongmoDay, current: boolean) {
  const top = Math.max(0, ...Object.values(day.tally?.votes ?? {}));
  if (!top) return "아무도 지목하지 않았소.";
  return current && top <= (day.tally?.abstain ?? 0)
    ? "기권이 많아 아무도 변론에 세우지 않았소."
    : "지목이 한 사람에게 모이지 않았소.";
}

/** A short form of a statement, for a bubble over a small portrait. */
function shortSpeech(speech: YongmoSpeech, name: (seat: number) => string) {
  const target = speech.target >= 0 ? name(speech.target) : "";
  if (speech.kind === "suspect") return `${target} 수상하오`;
  if (speech.kind === "trust") return `${target} 믿소`;
  return `${YONGMO_ROLE_TEXT[speech.role || "commoner"].name}이오`;
}

/** A day's vote, most named first, for the notice and the record. */
function tallyRows(day: YongmoDay) {
  return Object.entries(day.tally?.votes ?? {})
    .map(([seat, count]) => ({ seat: Number(seat), count }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || a.seat - b.seat);
}

/**
 * The first line of every room's talk (user's instruction, 2026-12-15): what
 * is written is kept on the server, and abuse is a matter for the school.
 */
function YongmoRecordNotice() {
  return (
    <li className="yongmo-record-notice" role="note">
      <strong>알림</strong>
      <p>{YONGMO_TALK_NOTICE}</p>
    </li>
  );
}
const YONGMO_TALK_NOTICE =
  "이 방에서 쓰는 글은 모두 서버에 기록되며, 선생님이 확인할 수 있습니다. 친구에게 욕설이나 폭언을 하면 생활지도 대상이 됩니다. 서로 존중하며 대화해 주세요.";

/**
 * The same notice over the whole box the first time this seat may write in a
 * game: the field opens only once it is agreed to (user's instruction,
 * 2026-12-18). It covers the box alone; the seats and the dock stay usable.
 */
function YongmoAgree({ onAgree }: { onAgree: () => void }) {
  return (
    <div
      className="yongmo-agree"
      role="group"
      aria-labelledby="yongmo-agree-title"
    >
      <div className="yongmo-agree-body">
        <strong id="yongmo-agree-title">채팅 전에 꼭 읽어 주세요</strong>
        <p>{YONGMO_TALK_NOTICE}</p>
      </div>
      <button type="button" onClick={onAgree}>
        동의합니다
      </button>
    </div>
  );
}

/** Keeps Tab inside an open dialog. */
function keepFocus(event: ReactKeyboardEvent, root: HTMLElement | null) {
  if (event.key !== "Tab" || !root) return;
  const items = Array.from(
    root.querySelectorAll<HTMLElement>("button:not(:disabled)"),
  );
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  } else if (!root.contains(document.activeElement)) {
    event.preventDefault();
    first.focus();
  }
}

/**
 * Keeps a written list at its latest line when its box gets shorter (the field
 * under it grows with a long line), unless it was scrolled back to read.
 * `shown` changes when the list is put in again.
 */
function useKeepAtEnd(list: RefObject<HTMLOListElement>, shown: boolean) {
  useEffect(() => {
    const node = list.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    // Whether it stood at its end is read against the height it had before.
    let height = node.clientHeight;
    const keep = new ResizeObserver(() => {
      const left = node.scrollHeight - node.scrollTop - height;
      height = node.clientHeight;
      if (left < 4) node.scrollTop = node.scrollHeight;
    });
    keep.observe(node);
    return () => keep.disconnect();
  }, [list, shown]);
}

/**
 * Portraits as large as the yard allows. Every column count is tried and the
 * one that gives the biggest sheet wins, leaving room under each sheet for its
 * name and tags (measured, so a second line of tags is allowed for). Runs
 * again when the yard changes size or the seats change, never per frame.
 */
function useSeatFit(
  yard: RefObject<HTMLDivElement>,
  list: RefObject<HTMLUListElement>,
  active: boolean,
) {
  const fit = useCallback(() => {
    const box = yard.current;
    const seats = list.current;
    if (!box || !seats) return;
    const frame = getComputedStyle(box);
    const width =
      box.clientWidth -
      parseFloat(frame.paddingLeft) -
      parseFloat(frame.paddingRight);
    const height =
      box.clientHeight -
      parseFloat(frame.paddingTop) -
      parseFloat(frame.paddingBottom);
    const items = Array.from(seats.children) as HTMLElement[];
    const count = items.length;
    if (!count || width <= 0 || height <= 0) return;
    const style = getComputedStyle(seats);
    const most = parseFloat(style.getPropertyValue("--ym-card-max")) || 240;
    let tight = false;
    seats.removeAttribute("data-tight");
    for (let round = 0; round < 4; round += 1) {
      const gapX = parseFloat(style.columnGap) || 0;
      const gapY = parseFloat(style.rowGap) || 0;
      const card = parseFloat(seats.style.getPropertyValue("--card")) || 0;
      const label = card
        ? Math.max(...items.map((item) => item.offsetHeight)) - card
        : 52;
      let best = { cols: count, size: -Infinity, wide: false };
      for (let cols = 1; cols <= count; cols += 1) {
        const rows = Math.ceil(count / cols);
        // Fewer columns would give the same rows: keep the rows even.
        if (Math.ceil(count / rows) !== cols) continue;
        const across = (width - (cols - 1) * gapX) / cols;
        const size = Math.min(
          most,
          // Tight seats touch, so their sheets keep the space between them.
          tight ? across - 4 : across,
          (height - (rows - 1) * gapY) / rows - label,
        );
        // On a very short yard the rows never leave the screen sideways.
        const wide = across >= 44;
        if (
          (wide && !best.wide) ||
          (wide === best.wide && size > best.size + 0.5)
        )
          best = { cols, size, wide };
      }
      // Twelve seats on a narrow, short phone do not fit at the usual spacing:
      // the space between them and around their names goes first.
      if (card && best.size < 28 && !tight) {
        tight = true;
        seats.setAttribute("data-tight", "");
        continue;
      }
      // A seat stays a 44px target; on the tightest yard (two lines of tags as
      // well) only its portrait shrinks.
      const next = Math.max(tight ? 24 : 28, Math.floor(best.size));
      seats.style.setProperty("--cols", String(best.cols));
      seats.toggleAttribute("data-small", next < 96);
      if (Math.abs(next - card) < 1) break;
      seats.style.setProperty("--card", `${next}px`);
    }
  }, [yard, list]);
  useLayoutEffect(() => {
    const box = yard.current;
    if (!active || !box) return;
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [active, fit, yard]);
  // A tag added under a portrait may need a second line.
  useLayoutEffect(() => {
    if (active) fit();
  });
}

/**
 * The time left in a timed phase: a disc beside the day's name whose
 * remaining part is eaten away clockwise from twelve o'clock, black at night
 * and ochre by day. CSS runs it from where the hand stood when the phase came
 * into view; only the spoken count is updated, once a second.
 */
function YongmoClock({
  startMs,
  endMs,
  night,
}: {
  startMs: number;
  endMs: number;
  night: boolean;
}) {
  const left = useCallback(
    () => Math.max(0, Math.ceil((endMs - Date.now()) / 1000)),
    [endMs],
  );
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    setSeconds(left());
    const timer = setInterval(() => setSeconds(left()), 1000);
    return () => clearInterval(timer);
  }, [left]);
  const [hand] = useState(() => {
    const total = Math.max(1000, endMs - startMs);
    return {
      total,
      elapsed: Math.min(total, Math.max(0, Date.now() - startMs)),
    };
  });
  const late = seconds <= 5;
  // Without the phase's start the share left is unknown: the count is shown.
  if (!startMs)
    return (
      <b className={`yongmo-seconds${late ? " is-late" : ""}`} role="timer">
        {seconds}초
      </b>
    );
  return (
    <span
      className={`yongmo-clock${night ? " is-night" : ""}${late ? " is-late" : ""}`}
      role="timer"
      aria-label={`${seconds}초 남음`}
    >
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <circle className="yongmo-clock-face" cx="16" cy="16" r="15" />
        <circle
          className="yongmo-clock-left"
          cx="16"
          cy="16"
          r="7.5"
          style={
            {
              animationDuration: `${hand.total}ms`,
              animationDelay: `${-hand.elapsed}ms`,
              "--steps": Math.max(1, Math.round(hand.total / 1000)),
            } as CSSProperties
          }
        />
        <circle className="yongmo-clock-rim" cx="16" cy="16" r="15" />
      </svg>
    </span>
  );
}

/**
 * A choice and then the act that carries it out. The choice is a sunken tray
 * of flat parts, none lit until one is pressed; the act's raised buttons stay
 * grey and shut until then. With nothing to choose, the act stands alone.
 */
function YongmoFlow({
  choose,
  children,
}: {
  choose: ReactNode;
  children: ReactNode;
}) {
  if (!choose) return <>{children}</>;
  return (
    <div className="yongmo-flow">
      {choose}
      {children}
    </div>
  );
}

/**
 * The field a line is written in. A long line wraps onto the next row and the
 * field grows with it (to three rows, then scrolls), so nothing typed is cut
 * off. It stays one line: Enter sends, never a line break, and an Enter that
 * only finishes a Korean syllable sends nothing until the syllable is in.
 */
function YongmoLine({
  value,
  onChange,
  label,
  placeholder,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  disabled?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const node = field.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${node.scrollHeight + node.offsetHeight - node.clientHeight}px`;
  }, [value]);
  // Where Enter is not handed over as a key (a syllable being finished, some
  // phone keyboards), it arrives as a line break to put in: send instead.
  useEffect(() => {
    const node = field.current;
    if (!node) return;
    const send = (event: InputEvent) => {
      if (
        event.inputType !== "insertLineBreak" &&
        event.inputType !== "insertParagraph"
      )
        return;
      event.preventDefault();
      if (!event.isComposing) submitLine(node.form);
    };
    node.addEventListener("beforeinput", send);
    // Whether a syllable is still being put together, for `takeLine`.
    const start = () => (node.dataset.composing = "1");
    const end = () => delete node.dataset.composing;
    node.addEventListener("compositionstart", start);
    node.addEventListener("compositionend", end);
    return () => {
      node.removeEventListener("beforeinput", send);
      node.removeEventListener("compositionstart", start);
      node.removeEventListener("compositionend", end);
    };
  }, []);
  return (
    <textarea
      ref={field}
      rows={1}
      value={value}
      maxLength={YONGMO_LINE_MAX}
      enterKeyHint="send"
      autoComplete="off"
      aria-label={label}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => {
        // A line break a keyboard puts in after the line went out leaves
        // nothing behind.
        const typed = event.target.value;
        onChange(typed.trim() ? typed.replace(/[\r\n]+/g, " ") : "");
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        submitLine(event.currentTarget.form);
      }}
    />
  );
}

/**
 * The line in a form's field as it goes out, read from the field itself. A
 * syllable still being put together is finished first, so that none of it
 * comes back into the field once it is emptied, and the field keeps the focus
 * (user's report, 2026-12-18: a line sent stayed in the field and went twice).
 */
function takeLine(form: HTMLFormElement) {
  const field = form.querySelector("textarea");
  if (!field) return "";
  if (field.dataset.composing) {
    field.blur();
    field.focus();
  }
  return field.value.replace(/\s+/g, " ").trim();
}

// Safari before 16 has no requestSubmit: a submit event of its own reaches the
// same onSubmit there.
function submitLine(form: HTMLFormElement | null) {
  if (!form) return;
  if (typeof form.requestSubmit === "function") form.requestSubmit();
  else
    form.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
}

/**
 * The question a tap on a seat leads to, in a whole sentence. It stays inside
 * the game's frame (which may be the fullscreen element), takes the focus,
 * keeps Tab inside, and closes with Escape, a press outside it or 취소. Its
 * buttons open once its choice (if any) is made (`ready`).
 */
function YongmoAsk({
  face,
  title,
  choices,
  go,
  tone,
  ready,
  busy,
  onGo,
  onCancel,
}: {
  face: number;
  title: string;
  choices: ReactNode;
  go: string;
  tone: "is-main" | "is-free";
  ready: boolean;
  busy: boolean;
  onGo: () => void;
  onCancel: () => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const id = useId();
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    if (!card.current?.contains(document.activeElement)) card.current?.focus();
    // Escape pressed while the focus is somewhere else still closes it.
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      cancel.current();
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, []);
  return (
    <div
      className="yongmo-ask"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        ref={card}
        className="yongmo-ask-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            // Handled here, so a fullscreen frame does not close with it.
            event.preventDefault();
            onCancel();
            return;
          }
          keepFocus(event, card.current);
        }}
      >
        <span className="yongmo-sheet">
          <YongmoFace face={face} />
        </span>
        <h2 id={id}>{title}</h2>
        <YongmoFlow choose={choices}>
          <div className="yongmo-buttons">
            <button
              type="button"
              className={tone}
              autoFocus
              disabled={busy || !ready}
              onClick={onGo}
            >
              {go}
            </button>
            <button type="button" disabled={!ready} onClick={onCancel}>
              취소
            </button>
          </div>
        </YongmoFlow>
      </div>
    </div>
  );
}

export default function YongmoTable({
  session,
  solo,
  onCue,
}: {
  session: YongmoSession;
  solo: boolean;
  /** Told which scene's music fits what is on screen. */
  onCue?: (cue: YongmoCue) => void;
}) {
  const { pub, me } = session;
  // Joined into one string so the faces are redrawn only when a name changes.
  const names = pub.seats.map((seat) => seat.name).join("/");
  const faces = useMemo(
    () => yongmoFaces(session.seed, names.split("/")),
    [session.seed, names],
  );
  const name = (seat: number) => pub.seats[seat]?.name ?? "";
  // At twelve the mole starts joined: no look, no news of joining.
  const moleJoined = yongmoMoleJoined(pub.size, pub.v);
  // Games begun from 2026-12-15 on: a quiet first night, and abstaining counts.
  const current = (pub.v || 1) >= 2;
  const last = pub.history[pub.history.length - 1];
  // The latest day whose vote was counted, and the latest with a verdict.
  const counted = [...pub.history].reverse().find((day) => day.tally);
  const judged = [...pub.history].reverse().find((day) => day.verdict);
  // Notices already past when this view opened (a rejoined room) are not replayed.
  const [seen, setSeen] = useState(() => ({
    role: pub.phase !== "draw",
    dawn: pub.phase === "draw" ? 0 : (last?.day ?? 0),
    tally: pub.phase === "draw" ? 0 : (counted?.day ?? 0),
    verdict: pub.phase === "draw" ? 0 : (judged?.day ?? 0),
  }));
  // In the order they happened: the vote, its verdict, then the next morning.
  const notice =
    pub.phase === "draw"
      ? ""
      : !seen.role
        ? "role"
        : counted && counted.day > seen.tally
          ? "tally"
          : judged && judged.day > seen.verdict
            ? "verdict"
            : last && last.day > seen.dawn
              ? "dawn"
              : "";
  const dismiss = () =>
    setSeen((value) =>
      notice === "role"
        ? { ...value, role: true }
        : notice === "tally"
          ? { ...value, tally: counted!.day }
          : notice === "verdict"
            ? { ...value, verdict: judged!.day }
            : { ...value, dawn: last!.day },
    );
  const hold = session.hold;
  useEffect(() => hold(notice !== ""), [notice, hold]);
  // A timed room moves on by itself, so its notices do too.
  useEffect(() => {
    if (!notice || !session.deadlineMs) return;
    const timer = setTimeout(dismiss, NOTICE_MS[notice]);
    return () => clearTimeout(timer);
  }, [notice, session.deadlineMs, counted?.day, judged?.day, last?.day]);
  const [menu, setMenu] = useState(false);
  // Leaving a game in progress cannot be taken back (in a room the seat goes
  // to a bot), so it is asked once more. A finished game is left at once.
  const [parting, setParting] = useState(false);
  const askLeave = () => {
    if (pub.phase === "end") return session.leave();
    setMenu(false);
    setParting(true);
  };
  useEffect(() => {
    if (!menu && !parting) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenu(false);
      setParting(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [menu, parting]);

  const [armed, setArmed] = useState<Armed>("");
  const [compose, setCompose] = useState<Compose>("");
  // Nothing is chosen for the player: a choice stays empty until pressed, and
  // the act after it waits, grey, until then.
  const [ask, setAsk] = useState<{
    seat: number;
    kinds: Kind[];
    pick: Kind | "";
  } | null>(null);
  const [claimRole, setClaimRole] = useState<YongmoRole | "">("");
  const [claimVerdict, setClaimVerdict] = useState<YongmoRole | "clear" | "">(
    "",
  );
  const stage = `${pub.phase}/${pub.day}`;
  // The line being written at night (rooms only).
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  // Locked the moment a line goes out, before the button can grey: a second
  // press that comes first sends nothing (user's report, 2026-12-18).
  const sendingNow = useRef(false);
  /**
   * Sends the line in the submitted form's field. The field is emptied at
   * once; a line that did not go out comes back, unless something new has
   * been typed meanwhile (user's report, 2026-12-18: a sent line was left in
   * the field until the answer, and went out again).
   */
  const deliver = (
    event: FormEvent<HTMLFormElement>,
    go: (text: string) => Promise<boolean>,
    set: (update: (current: string) => string) => void,
  ) => {
    event.preventDefault();
    if (sendingNow.current) return;
    const text = takeLine(event.currentTarget);
    if (!text) return;
    sendingNow.current = true;
    setSending(true);
    set(() => "");
    void go(text)
      .catch(() => false)
      .then((done) => {
        sendingNow.current = false;
        setSending(false);
        if (!done) set((current) => (current.trim() ? current : text));
      });
  };
  // Once tonight's line is written, the day's record may be read again.
  const [reading, setReading] = useState(false);
  useEffect(() => {
    setArmed("");
    setCompose("");
    setAsk(null);
    setDraft("");
    setReading(false);
  }, [stage]);

  const alive = pub.alive[me.seat];
  const night = pub.phase === "night" || pub.phase === "draw";
  // In a room every living person writes at night before choosing: the
  // bandits' side whispers, the rest note a guess only they will see.
  const talk = pub.phase === "night" && session.night ? session.night : null;
  const writeFirst = !!talk && !talk.said;
  const writing = !!talk && !(reading && talk.said);
  const acting =
    pub.phase === "night" &&
    alive &&
    !!me.action &&
    me.act === -1 &&
    !session.rested;
  // A bandit may change tonight's choice a few times, to settle on one person
  // with the side (rooms only: a game alone dawns at the choice).
  const rechoosing =
    pub.phase === "night" &&
    alive &&
    me.action?.kind === "raid" &&
    me.act >= 0 &&
    (me.changes ?? 0) > 0 &&
    !session.rested;
  const voting = pub.phase === "vote" && alive && me.vote === -2;
  const answering = pub.phase === "plea" || pub.phase === "judge";
  // The accused's last word is put together the same way as a day's statement.
  const pleading =
    pub.phase === "plea" && me.seat === pub.accused && !pub.pleaded;
  const judging =
    pub.phase === "judge" &&
    alive &&
    me.seat !== pub.accused &&
    me.judge === -1;
  const speaking = (pub.phase === "talk" && alive && !me.spoke) || pleading;
  const plea = answering
    ? pub.speeches.find(
        (speech) =>
          speech.plea && speech.day === pub.day && speech.seat === pub.accused,
      )
    : undefined;
  // What the accused wrote in their own words today (rooms only).
  const pleaLines = answering
    ? (pub.lines ?? []).filter(
        (line) => line.day === pub.day && line.seat === pub.accused,
      )
    : [];
  const pleaWriting = pleading && !!session.plea;
  const claimable = CLAIMABLE.filter((role) => pub.counts[role]);
  const fallen = pub.out.map((entry) => entry.seat);
  const reporting =
    compose === "claim" &&
    (claimRole === "constable" || claimRole === "shaman");
  const living = pub.alive
    .map((up, seat) => (up && seat !== me.seat ? seat : -1))
    .filter((seat) => seat >= 0);
  // Who each choice may fall on now. Nothing while a notice or a bot covers
  // the table.
  const blocked = !!notice || !!session.away;
  const reach: Partial<Record<Kind, number[]>> = blocked
    ? {}
    : compose === "claim"
      ? reporting
        ? {
            report:
              claimRole === "shaman"
                ? fallen
                : pub.seats
                    .map((_, seat) => seat)
                    .filter((seat) => seat !== me.seat),
          }
        : {}
      : speaking
        ? { suspect: living, trust: living }
        : voting
          ? { vote: living }
          : acting && !writeFirst
            ? { act: me.action!.targets }
            : rechoosing && armed === "act"
              ? { act: me.action!.targets.filter((seat) => seat !== me.act) }
              : judging
                ? { jail: [pub.accused], free: [pub.accused] }
                : {};
  const offered = (seat: number) =>
    ((armed ? [armed] : Object.keys(reach)) as Kind[]).filter((kind) =>
      reach[kind]?.includes(seat),
    );
  // A popup whose choice no longer stands (the phase moved on) is not shown.
  const asking =
    ask &&
    (ask.pick ? [ask.pick] : ask.kinds).some((kind) =>
      reach[kind]?.includes(ask.seat),
    )
      ? ask
      : (null as typeof ask);
  useEffect(() => {
    if (ask && !asking) setAsk(null);
  }, [ask, asking]);
  // The seats a choice can fall on stand out; with none, none are dimmed.
  const marking =
    (armed !== "" || reporting) &&
    pub.seats.some((_, seat) => offered(seat).length > 0);

  // What only this seat knows about the others, shown on their sheets.
  const known = useMemo(() => {
    const tags: Record<number, { text: string; bad: boolean }> = {};
    for (const mate of me.mates)
      tags[mate.seat] = {
        text: mate.role === "mole" ? "끄나풀·한패" : "한패",
        bad: true,
      };
    for (const fact of me.facts) {
      if (fact.kind === "probe" || fact.kind === "spy")
        tags[fact.target] ??= {
          text: fact.bandit ? "도적" : "도적 아님",
          bad: fact.bandit,
        };
      else if (fact.kind === "divine")
        tags[fact.target] = {
          text: YONGMO_ROLE_TEXT[fact.role].name,
          bad: badRole(fact.role),
        };
      else if (fact.kind === "guard" && fact.saved)
        tags[fact.target] ??= { text: "지켜 냄", bad: false };
    }
    return tags;
  }, [me.facts, me.mates]);
  // What this seat has chosen, stamped on the chosen sheet so the choice
  // cannot be missed: tonight's work (and, for the bandits, each partner's
  // pick in ink), or today's accusation. Keyed by the choice, so a changed
  // one comes down again.
  const seals = (() => {
    const marks: Record<number, { text: string; mate: boolean; key: string }> =
      {};
    if (pub.phase === "night") {
      for (const [mate, target] of Object.entries(me.mateActs))
        marks[target] = { text: "한패", mate: true, key: `${mate}>${target}` };
      // A mole's look is answered at once, after which it has no action.
      const kind = me.action?.kind ?? (me.role === "mole" ? "spy" : null);
      if (me.act >= 0 && kind)
        marks[me.act] = {
          text: YONGMO_ACTION_TEXT[kind].verb,
          mate: false,
          key: `${kind}>${me.act}`,
        };
    } else if (pub.phase === "vote" && me.vote >= 0)
      marks[me.vote] = { text: "지목", mate: false, key: `vote>${me.vote}` };
    return marks;
  })();
  const claims = useMemo(() => {
    const result: Record<number, YongmoRole> = {};
    for (const speech of pub.speeches)
      if (speech.kind === "claim" && speech.role)
        result[speech.seat] = speech.role;
    return result;
  }, [pub.speeches]);
  const lastLine = pleaLines[pleaLines.length - 1]?.text ?? "";
  const said = useMemo(() => {
    const result: Record<number, { long: string; short: string }> = {};
    for (const speech of pub.speeches)
      if (speech.day === pub.day)
        result[speech.seat] = {
          long: yongmoSpeechText(speech, name),
          short: shortSpeech(speech, name),
        };
    // Until the plea is made, the accused's latest own words stand over them.
    if (lastLine && !plea)
      result[pub.accused] = {
        long: lastLine,
        short:
          Array.from(lastLine).length > 10
            ? `${Array.from(lastLine).slice(0, 9).join("")}…`
            : lastLine,
      };
    return result;
  }, [pub.speeches, pub.day, lastLine, plea, pub.accused]);

  // The fallen talk among themselves (rooms only) on a tab of their own beside
  // the record, opened the moment they fall (user's instruction, 2026-12-18:
  // the record and the fallen's talk on separate tabs).
  const ghost = session.ghost ?? null;
  const [ghostDraft, setGhostDraft] = useState("");
  const [ghostView, setGhostView] = useState(true);
  const fell = !!ghost;
  useEffect(() => {
    if (fell) setGhostView(true);
    // Out of the game's play (its end, the next draw) the talk starts afresh.
    else setGhostDraft("");
  }, [fell]);
  const amongGhosts = fell && ghostView;
  const ghostLines = useMemo(() => {
    const said = new Map<string, number>();
    return (ghost?.lines ?? []).map((line) => {
      const words = `${line.day}\u0001${line.seat}\u0001${line.text}`;
      const times = said.get(words) ?? 0;
      said.set(words, times + 1);
      return { ...line, key: `${words}\u0001${times}` };
    });
  }, [ghost?.lines]);
  // The server keeps the last 40 lines, so past that the count stays put: the
  // record follows the words instead.
  const ghostSaid = useMemo(
    () => ghostLines.map((line) => line.key).join("\u0002"),
    [ghostLines],
  );
  // Another's new word among the fallen, while the record is open, marks the tab.
  const lastGhost = ghostLines[ghostLines.length - 1];
  const [ghostSeen, setGhostSeen] = useState("");
  useEffect(() => {
    if (amongGhosts) setGhostSeen(lastGhost?.key ?? "");
  }, [amongGhosts, lastGhost?.key]);
  const ghostNew =
    fell &&
    !ghostView &&
    !!lastGhost &&
    lastGhost.key !== ghostSeen &&
    lastGhost.seat !== me.seat;

  // Before this seat first writes in a game, the notice that the talk is kept
  // covers the whole box, and the field opens only once it is agreed to
  // (user's instruction, 2026-12-18). Agreed once, it holds to the game's end.
  const [agreed, setAgreed] = useState(false);
  useEffect(() => {
    if (pub.phase === "draw") setAgreed(false);
  }, [pub.phase]);

  // A strip is shown as drawn the moment it is tapped; the server's word
  // follows (user's instruction, 2026-12-18: the draw lagged). It is put back
  // only if the server refused or never answered. A strip someone else drew
  // first is the server's to replace with a free one.
  // The ref holds a second tap before the screen redraws.
  const [drawing, setDrawing] = useState(-1);
  const drawnNow = useRef(-1);
  const drew = me.pick !== -1 || pub.slots.includes(me.seat);
  useEffect(() => {
    if (pub.phase === "draw" && !drew) return;
    drawnNow.current = -1;
    setDrawing(-1);
  }, [pub.phase, drew]);
  const draw = (slot: number) => {
    if (drawnNow.current !== -1 || drew) return;
    drawnNow.current = slot;
    setDrawing(slot);
    const asked = session.pick(slot);
    if (asked)
      void asked.then((ok) => {
        if (ok || drawnNow.current !== slot) return;
        drawnNow.current = -1;
        setDrawing(-1);
      });
  };
  const mayWrite =
    !!session.recorded && (!!session.chat || !!ghost || !!talk?.den);
  const agreeing = mayWrite && !agreed;
  // It covers a box with a field to write in: not the record's tab of the fallen.
  const coverRecord = agreeing && (amongGhosts || (!!session.chat && !fell));

  const log = useRef<HTMLOListElement>(null);
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [
    pub.speeches.length,
    pub.history.length,
    pub.lines?.length,
    counted?.day,
    judged?.day,
    writing,
    !!session.asked,
    ghostSaid,
    pub.chat?.length,
    amongGhosts,
    agreeing,
  ]);
  const talkLog = useRef<HTMLOListElement>(null);
  const talkLines = talk?.lines.length ?? -1;
  useEffect(() => {
    talkLog.current?.scrollTo({ top: talkLog.current.scrollHeight });
  }, [talkLines, writing]);
  // The board is gone during the draw, so each watch starts over after it.
  const board = pub.phase !== "draw";
  useKeepAtEnd(log, board && !(talk && writing));
  useKeepAtEnd(talkLog, board && !!talk && writing);
  // The field keeps the focus (and a phone its keyboard) while a line goes out.
  const sendLine = (event: FormEvent<HTMLFormElement>) => {
    if (!talk || (talk.den && agreeing)) return event.preventDefault();
    deliver(event, (text) => talk.send(text), setDraft);
  };
  // A line among the fallen; its field keeps what was typed across the steps.
  const sendGhost = (event: FormEvent<HTMLFormElement>) => {
    if (!ghost || agreeing) return event.preventDefault();
    deliver(event, (text) => ghost.send(text), setGhostDraft);
  };
  // A day's line to the whole table (rooms of nine and twelve); its field keeps
  // what was typed across the day's steps.
  const chat = session.chat ?? null;
  const [chatDraft, setChatDraft] = useState("");
  const sendChat = (event: FormEvent<HTMLFormElement>) => {
    if (!chat || !chat.left || agreeing) return event.preventDefault();
    deliver(event, (text) => chat.send(text), setChatDraft);
  };
  // The accused's own words go out the same way, to the whole table.
  const sendPlea = (event: FormEvent<HTMLFormElement>) => {
    const own = session.plea;
    if (!own || !own.left) return event.preventDefault();
    deliver(event, (text) => own.send(text), setDraft);
  };
  // How many of the living are done with the night, like the day's asks
  // (user's instruction, 2026-12-18).
  const sleptLine = session.slept && (
    <p className="yongmo-event yongmo-asked">
      {`밤을 보내기 (${session.slept.count}/${session.slept.of})`}
    </p>
  );
  const yard = useRef<HTMLDivElement>(null);
  const seatList = useRef<HTMLUListElement>(null);
  useSeatFit(yard, seatList, pub.phase !== "draw");
  const dock = useRef<HTMLElement>(null);

  // The music follows what is on screen, a notice before the phase behind it.
  const cue: YongmoCue =
    pub.phase === "draw"
      ? "draw"
      : notice === "verdict"
        ? judged!.voted >= 0
          ? "jail"
          : "free"
        : notice === "tally"
          ? counted!.accused >= 0
            ? "plea"
            : "vote"
          : notice === "role"
            ? "night"
            : notice === "dawn"
              ? "day"
              : pub.phase === "end"
                ? pub.winner === "village"
                  ? "free"
                  : "jail"
                : pub.phase === "night"
                  ? "night"
                  : pub.phase === "talk"
                    ? "day"
                    : pub.phase === "vote"
                      ? "vote"
                      : "plea";
  useEffect(() => onCue?.(cue), [cue, onCue]);
  // The end's strike sounds need a press first in some browsers (Safari counts
  // a touch only once it is lifted). The end's last notice always waits for
  // one, so the presses are listened for only then, and the sound device is
  // not woken by every tap and keystroke of the game.
  const ended = pub.phase === "end";
  useEffect(() => {
    if (!ended) return;
    const ready = () => unlockYongmoSound();
    const presses = ["pointerdown", "click", "keydown"] as const;
    for (const press of presses) document.addEventListener(press, ready, true);
    return () => {
      for (const press of presses)
        document.removeEventListener(press, ready, true);
    };
  }, [ended]);
  // The end's tall portraits are fetched while its last notice is read.
  useEffect(() => {
    if (!ended) return;
    for (const face of faces) {
      const image = new Image();
      image.decoding = "async";
      image.src = yongmoFaceArt(face, true);
    }
  }, [ended, faces]);

  const stageName =
    pub.phase === "night"
      ? "밤"
      : pub.phase === "talk"
        ? "공론"
        : pub.phase === "vote"
          ? "지목"
          : pub.phase === "plea"
            ? "변론"
            : "판결";
  const phaseLabel =
    pub.phase === "draw"
      ? "투전 뽑기"
      : pub.phase === "end"
        ? "판이 끝났소"
        : `${yongmoDayName(pub.day)} ${pub.phase === "night" ? "" : "날 "}${stageName}`;
  // The same, short enough for a narrow top row.
  const phaseShort =
    pub.phase === "draw"
      ? "투전"
      : pub.phase === "end"
        ? "끝"
        : `${pub.day}일 ${stageName}`;
  const say = (speech: YongmoSpeechInput) => {
    if (pleading) session.plead(speech);
    else session.speak(speech);
    setCompose("");
    setArmed("");
  };
  const rules = [
    {
      title: "이번 판",
      rows: ROLE_ORDER.filter((role) => pub.counts[role]).map((role) => ({
        label: `${YONGMO_ROLE_TEXT[role].name} ${pub.counts[role]}`,
        content: yongmoRoleDoes(role, moleJoined),
      })),
    },
    { title: "이기는 길", items: YONGMO_RULE_TEXT },
  ];
  // A vote's result as counts only, each bar the share of all who could vote.
  const voteList = (day: YongmoDay) => {
    const rows = tallyRows(day);
    const abstain = day.tally?.abstain ?? 0;
    const total = Math.max(
      1,
      rows.reduce((sum, row) => sum + row.count, 0) + abstain,
    );
    return (
      <ol className="yongmo-votes" aria-label="지목 결과">
        {rows.map((row, index) => (
          <li
            key={row.seat}
            className={row.seat === day.accused ? "is-top" : undefined}
            style={
              {
                "--share": row.count / total,
                "--i": index,
              } as CSSProperties
            }
          >
            <span className="yongmo-votes-name">{name(row.seat)}</span>
            <span className="yongmo-votes-bar" aria-hidden="true">
              <i />
            </span>
            <b>
              {row.count}
              <small>표</small>
            </b>
          </li>
        ))}
        {abstain > 0 && (
          <li
            className="is-none"
            style={
              {
                "--share": abstain / total,
                "--i": rows.length,
              } as CSSProperties
            }
          >
            <span className="yongmo-votes-name">기권</span>
            <span className="yongmo-votes-bar" aria-hidden="true">
              <i />
            </span>
            <b>
              {abstain}
              <small>표</small>
            </b>
          </li>
        )}
      </ol>
    );
  };
  // Jail against release, side by side, the larger side standing out.
  const verdictBar = (day: YongmoDay) => {
    const { jail, free } = day.verdict ?? { jail: 0, free: 0 };
    return (
      <div
        className={`yongmo-verdict${day.voted >= 0 ? " is-jail" : " is-free"}`}
        style={{ "--jail": jail, "--free": free } as CSSProperties}
        role="group"
        aria-label={`처형 ${jail}표, 석방 ${free}표`}
      >
        <b className="is-jail-count">
          {jail}
          <small>처형</small>
        </b>
        <span className="yongmo-verdict-bar" aria-hidden="true">
          <i className="is-jail-part" />
          <i className="is-free-part" />
        </span>
        <b className="is-free-count">
          {free}
          <small>석방</small>
        </b>
      </div>
    );
  };
  const factLine = (fact: YongmoFact) => {
    const who = name(fact.target);
    if (fact.kind === "divine")
      return `점괘: ${josa(who, "은", "는")} ${josa(YONGMO_ROLE_TEXT[fact.role].name, "이었소", "였소")}`;
    if (fact.kind === "guard")
      return fact.saved
        ? `지킴: ${josa(who, "을", "를")} 지켜 냈소`
        : `지킴: ${who} 곁은 조용했소`;
    return fact.kind === "probe"
      ? `기찰: ${josa(who, "은", "는")} ${fact.bandit ? "도적이오" : "도적이 아니오"}`
      : `염탐: ${josa(who, "은", "는")} ${fact.bandit ? "도적이오. 이제 한패요" : "도적이 아니오"}`;
  };
  const roleText = me.role
    ? {
        ...YONGMO_ROLE_TEXT[me.role],
        does: yongmoRoleDoes(me.role, moleJoined),
      }
    : null;

  // ------------------------------------------------ choosing and asking
  const opener = useRef<HTMLElement | null>(null);
  const arm = (kind: Armed) => {
    setCompose("");
    setArmed((current) => (current === kind ? "" : kind));
  };
  const pickClaimRole = (role: YongmoRole) => {
    setClaimRole(role);
    setClaimVerdict("");
  };
  const openClaim = () => {
    setClaimRole("");
    setClaimVerdict("");
    setArmed("");
    setCompose("claim");
  };
  const openAsk = (seat: number, kinds: Kind[], from: HTMLElement) => {
    if (!kinds.length) return;
    opener.current = from;
    if (kinds.includes("report")) setClaimVerdict("");
    // With two answers to give, neither is given until one is pressed.
    setAsk({ seat, kinds, pick: kinds.length > 1 ? "" : kinds[0] });
  };
  // Back to the seat or button that opened the question, or to the dock when
  // the answer changed what can be pressed. A notice that took the focus
  // keeps it.
  const closeAsk = (answered: boolean) => {
    const from = opener.current;
    opener.current = null;
    setAsk(null);
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body) return;
      if (from?.isConnected && from.matches("button:not(:disabled)"))
        from.focus();
      else if (answered) dock.current?.focus();
    });
  };
  // Before an answer is pressed, the question asks which (`kinds` offered).
  const sentence = (kind: Kind | "", seat: number, kinds: Kind[] = []) => {
    const who = name(seat);
    if (!kind)
      return `${josa(who, "을", "를")} 어떻게 ${kinds.includes("jail") ? "판결" : "말"}하겠소?`;
    if (kind === "trust") return `${josa(who, "을", "를")} 믿는다고 말하겠소?`;
    if (kind === "suspect")
      return `${josa(who, "이", "가")} 수상하다고 말하겠소?`;
    if (kind === "act" && me.action) return NIGHT[me.action.kind].sure(who);
    if (kind === "jail") return `${josa(who, "을", "를")} 처형하겠소?`;
    if (kind === "free") return `${josa(who, "을", "를")} 석방하겠소?`;
    if (kind === "report") {
      if (!claimVerdict) return `${who}의 정체를 무엇이라 밝히겠소?`;
      const what =
        claimRole === "constable"
          ? claimVerdict === "bandit"
            ? "도적이라고"
            : "도적이 아니라고"
          : josa(
              YONGMO_ROLE_TEXT[claimVerdict as YongmoRole]?.name ?? "평민",
              "이었다고",
              "였다고",
            );
      return `${josa(who, "이", "가")} ${what} 밝히겠소?`;
    }
    return `${josa(who, "을", "를")} 도적으로 지목하겠소?`;
  };
  const commit = (kind: Kind, seat: number) => {
    if (kind === "suspect" || kind === "trust") say({ kind, target: seat });
    else if (kind === "vote") session.vote(seat);
    else if (kind === "act") session.act(seat);
    else if (kind === "jail" || kind === "free") session.judge(kind === "jail");
    else if (claimRole && claimVerdict)
      say({
        kind: "claim",
        role: claimRole,
        target: seat,
        verdict: claimVerdict,
      });
    setArmed("");
    closeAsk(true);
  };
  const verdicts =
    claimRole === "constable"
      ? (["bandit", "clear"] as const)
      : ROLE_ORDER.filter((role) => pub.counts[role] && role !== "shaman");

  // ------------------------------------------------------------ the dock
  const nextButton = session.nextLabel ? (
    <button
      type="button"
      className="is-main"
      disabled={session.busy}
      onClick={session.next}
    >
      {session.nextLabel}
    </button>
  ) : null;
  let heading: ReactNode = null;
  let headingBad = false;
  let lines: ReactNode = null;
  let rows: ReactNode = null;
  if (pub.phase === "end") {
    heading =
      pub.winner === "village"
        ? "마을이 도적을 모두 잡았소"
        : pub.winner === "traitor"
          ? "배신자가 홀로 살아남았소"
          : "도적이 마을을 차지했소";
    headingBad = pub.winner !== "village";
    lines = (
      <p>
        {me.role && yongmoTeam(me.role) === pub.winner ? "이겼소!" : "졌소."}
        {!!session.prize && (
          <strong className="yongmo-prize">
            +{session.prize.toLocaleString()} 위스
          </strong>
        )}
        {!!session.capped && (
          <span className="yongmo-prize is-capped">
            오늘 위스 {session.capped}판 다 받음
          </span>
        )}
      </p>
    );
    rows = (
      <div className="yongmo-buttons">
        {session.again && (
          <button
            type="button"
            className="is-main"
            disabled={session.busy}
            onClick={session.again}
          >
            한 판 더
          </button>
        )}
        <button type="button" onClick={session.leave}>
          나가기
        </button>
      </div>
    );
  } else if (speaking && compose === "claim") {
    heading = "무엇이라 밝히겠소?";
    rows = (
      <YongmoFlow
        choose={
          <div
            className="yongmo-buttons is-choice"
            role="group"
            aria-label="밝힐 신분"
          >
            {claimable.map((role) => (
              <button
                key={role}
                type="button"
                aria-pressed={claimRole === role}
                onClick={() => pickClaimRole(role)}
              >
                {YONGMO_ROLE_TEXT[role].name}
              </button>
            ))}
          </div>
        }
      >
        <div className="yongmo-buttons">
          <button
            type="button"
            className="is-main"
            disabled={session.busy || !claimRole}
            onClick={() => claimRole && say({ kind: "claim", role: claimRole })}
          >
            {KIND_GO.report}
          </button>
          <button
            type="button"
            disabled={!claimRole}
            onClick={() => setCompose("")}
          >
            돌아간다
          </button>
        </div>
      </YongmoFlow>
    );
  } else if (speaking) {
    heading =
      armed === "suspect"
        ? "누가 수상하오?"
        : armed === "trust"
          ? "누구를 믿소?"
          : pleading
            ? "최후의 변론을 하시오"
            : "한마디 하시오";
    rows = (
      <div className="yongmo-buttons yongmo-acts">
        <button
          type="button"
          className="is-main"
          aria-pressed={armed === "suspect"}
          onClick={() => arm("suspect")}
        >
          {KIND_LABEL.suspect}
        </button>
        <button
          type="button"
          className="is-free"
          aria-pressed={armed === "trust"}
          onClick={() => arm("trust")}
        >
          {KIND_LABEL.trust}
        </button>
        <button type="button" onClick={openClaim}>
          신분 밝히기
        </button>
        <button
          type="button"
          disabled={session.busy}
          onClick={() => say({ kind: "pass" })}
        >
          {pleading ? "마친다" : "넘긴다"}
        </button>
      </div>
    );
  } else if (!alive) {
    heading = "남은 사람들을 지켜보는 중이오";
    if (nextButton || session.finish)
      rows = (
        <div className="yongmo-buttons">
          {nextButton}
          {session.finish && (
            <button type="button" onClick={session.finish}>
              결과 바로 보기
            </button>
          )}
        </div>
      );
  } else if (pub.phase === "night") {
    // The night's choice waits until something is written.
    const first = writeFirst
      ? talk!.den
        ? "한패에게 먼저 귓속말하시오"
        : "오늘 밤 짐작을 먼저 적으시오"
      : "";
    // A mole's look is answered at once; the side hears of it the same night.
    const looked = me.facts.find(
      (fact) => fact.kind === "spy" && fact.day === pub.day,
    );
    const joined =
      me.role === "bandit" && me.contact === pub.day
        ? me.mates
            .filter((mate) => mate.role === "mole")
            .map((mate) => (
              <p key={`mole-${mate.seat}`} className="yongmo-secret">
                {moleJoined
                  ? `끄나풀 ${josa(name(mate.seat), "은", "는")} 처음부터 한패요.`
                  : `끄나풀 ${josa(name(mate.seat), "이", "가")} 한패로 붙었소.`}
              </p>
            ))
        : [];
    if (acting) {
      const kind = me.action!.kind;
      heading = first || NIGHT[kind].ask;
      lines = [
        ...joined,
        ...Object.entries(me.mateActs).map(([mate, target]) => (
          <p key={mate}>
            {`한패 ${josa(name(Number(mate)), "은", "는")} ${josa(name(target), "을", "를")} 골랐소.`}
          </p>
        )),
      ];
      rows = (
        <div className="yongmo-buttons yongmo-acts">
          <button
            type="button"
            className="is-main"
            aria-pressed={armed === "act"}
            disabled={!!first}
            onClick={() => arm("act")}
          >
            {YONGMO_ACTION_TEXT[kind].verb}
          </button>
          <button
            type="button"
            disabled={session.busy || !!first}
            onClick={() => session.act(-1)}
          >
            밤을 보낸다
          </button>
        </div>
      );
    } else if (me.act >= 0 || session.rested) {
      // In a room the night runs its whole clock, whoever has chosen: the
      // seat waits for the dawn, shown by the disc beside the day's name.
      const chose = me.act >= 0 && me.action;
      heading = looked
        ? factLine(looked)
        : rechoosing && armed === "act"
          ? NIGHT.raid.ask
          : chose
            ? `${josa(name(me.act), "을", "를")} ${NIGHT[me.action!.kind].done}`
            : "날이 밝기를 기다리오";
      lines = [
        ...joined,
        // The side's choices stay in view, so a split can be settled.
        ...(me.action?.kind === "raid"
          ? Object.entries(me.mateActs).map(([mate, target]) => (
              <p key={mate}>
                {`한패 ${josa(name(Number(mate)), "은", "는")} ${josa(name(target), "을", "를")} 골랐소.`}
              </p>
            ))
          : []),
        ...((looked || chose) && !rechoosing
          ? [
              <p key="wait" className="yongmo-dock-quiet">
                날이 밝기를 기다리오
              </p>,
            ]
          : []),
      ];
      if (rechoosing)
        rows = (
          <div className="yongmo-buttons yongmo-acts">
            <button
              type="button"
              aria-pressed={armed === "act"}
              disabled={session.busy}
              onClick={() => arm("act")}
            >
              바꾼다
            </button>
          </div>
        );
    } else {
      heading =
        first ||
        (pub.day === 1 && me.mates.length
          ? `한패: ${me.mates.map((mate) => name(mate.seat)).join(", ")}`
          : pub.day === 1 && current && me.role !== "bandit"
            ? "첫날 밤에는 도적만 움직이오"
            : me.role === "traitor"
              ? "배신자는 짝수 밤에만 암살하오"
              : "오늘 밤은 할 일이 없소");
      rows = (
        <div className="yongmo-buttons">
          <button
            type="button"
            className="is-main"
            disabled={session.busy || !!first}
            onClick={() => session.act(-1)}
          >
            밤을 보낸다
          </button>
        </div>
      );
    }
  } else if (pub.phase === "talk") {
    heading = "공론이 이어지고 있소";
    if (nextButton) rows = <div className="yongmo-buttons">{nextButton}</div>;
  } else if (pub.phase === "vote") {
    if (voting) {
      heading = armed
        ? "누구를 도적으로 지목하겠소?"
        : "도적이라 여기는 이를 지목하시오";
      rows = (
        <div className="yongmo-buttons yongmo-acts">
          <button
            type="button"
            className="is-main"
            aria-pressed={armed === "vote"}
            onClick={() => arm("vote")}
          >
            도적 지목
          </button>
          <button
            type="button"
            disabled={session.busy}
            onClick={() => session.vote(-1)}
          >
            기권
          </button>
        </div>
      );
    } else
      heading =
        me.vote >= 0
          ? `${josa(name(me.vote), "을", "를")} 지목했소`
          : "기권했소";
  } else {
    heading =
      pub.phase === "plea"
        ? `${name(pub.accused)}의 최후의 변론`
        : judging
          ? `${josa(name(pub.accused), "을", "를")} 처형하겠소, 석방하겠소?`
          : me.seat === pub.accused
            ? "판결을 기다리오"
            : me.judge === 1
              ? "처형에 표를 던졌소"
              : "석방에 표를 던졌소";
    // The plea when made, else the accused's latest own words, else silence.
    if (plea || lastLine || pub.pleaded)
      lines = (
        <p className="yongmo-plea">
          {plea
            ? yongmoSpeechText(plea, name)
            : lastLine || "끝내 아무 말도 하지 않았소."}
        </p>
      );
    if (judging)
      rows = (
        <div className="yongmo-buttons yongmo-acts">
          <button
            type="button"
            className="is-main"
            disabled={session.busy}
            onClick={(event) =>
              openAsk(pub.accused, ["jail"], event.currentTarget)
            }
          >
            처형
          </button>
          <button
            type="button"
            className="is-free"
            disabled={session.busy}
            onClick={(event) =>
              openAsk(pub.accused, ["free"], event.currentTarget)
            }
          >
            석방
          </button>
        </div>
      );
    else if (nextButton)
      rows = <div className="yongmo-buttons">{nextButton}</div>;
  }
  // In a room by day, a seat that has chosen may ask the others to move on.
  if (!rows && session.hurry)
    rows = (
      <div className="yongmo-buttons">
        <button
          type="button"
          aria-pressed={session.hurry.sent}
          disabled={session.busy || session.hurry.sent}
          onClick={session.hurry.send}
        >
          {session.hurry.sent ? "넘어가자 했소" : "넘어가자"}
        </button>
      </div>
    );
  const nudge = session.nudge && !session.away && (
    <p className="yongmo-nudge" role="alert">
      곧 허수아비가 대신 두오. 화면을 누르면 이어서 두오.
    </p>
  );
  const showDock = pub.phase !== "draw" && !notice;
  // Where today stands among its steps: done, under way, still to come.
  const stepAt = STEPS.findIndex((step) => step.phase === pub.phase);
  const steps =
    stepAt < 0 ? null : (
      <ol className="yongmo-steps" aria-label="오늘의 차례">
        {STEPS.map((step, index) => (
          <li
            key={step.phase}
            className={
              index < stepAt ? "is-done" : index === stepAt ? "is-now" : ""
            }
            aria-current={index === stepAt ? "step" : undefined}
          >
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
    );
  // At the end every seat is shown with its role: the winners in their side's
  // colour, the rest in grey.
  // At the end every seat stands as a strip: the winning side in the middle,
  // the losing side split to either hand.
  // It waits for the last notice: struck behind it, the strips would already
  // stand still when the yard shows.
  const result = (() => {
    if (pub.phase !== "end" || notice) return null;
    const rows = pub.seats
      .map((_, seat) => ({
        seat,
        role: pub.roles[seat],
        won: !!pub.roles[seat] && sideOf(pub.roles[seat]) === pub.winner,
        out: pub.out.find((entry) => entry.seat === seat),
      }))
      .sort(
        (a, b) =>
          ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) ||
          a.seat - b.seat,
      );
    const won = rows.filter((row) => row.won);
    const lost = rows.filter((row) => !row.won);
    const left = lost.slice(0, Math.floor(lost.length / 2));
    return [...left, ...won, ...lost.slice(left.length)];
  })();

  return (
    <div
      className={`yongmo-table${night ? " is-night" : ""}`}
      data-phase={pub.phase}
      data-notice={notice || undefined}
    >
      <YongmoScene night={night} />
      <div className="yongmo-top">
        <div className="yongmo-brand">
          <YongmoFullscreenButton />
          <YongmoTitle />
        </div>
        <div className="yongmo-phase">
          <p role="status">
            <span className="yongmo-phase-long">{phaseLabel}</span>
            <span className="yongmo-phase-short" aria-hidden="true">
              {phaseShort}
            </span>
          </p>
          {pub.phase !== "end" && session.deadlineMs > 0 && (
            <YongmoClock
              key={`${session.phaseAtMs}/${session.deadlineMs}`}
              startMs={session.phaseAtMs}
              endMs={session.deadlineMs}
              night={night}
            />
          )}
        </div>
        <div className="yongmo-top-actions">
          {roleText && (
            <InfoHelp
              label={`내 정체: ${roleText.name}`}
              className="yongmo-mine"
              trigger={
                <>
                  <YongmoEmblem role={me.role as YongmoRole} />
                  <b>{roleText.name}</b>
                </>
              }
              sections={[
                {
                  title: `${roleText.name} · ${roleText.side}`,
                  text: roleText.does,
                  items: me.facts.length
                    ? me.facts.map(
                        (fact) =>
                          `${yongmoDayName(fact.day)} 밤 ${factLine(fact)}`,
                      )
                    : undefined,
                },
              ]}
            />
          )}
          <YongmoGuideButton
            selfGuard={solo || !pub.rules ? "solo" : pub.rules}
          />
          <YongmoSoundButton />
          <button type="button" className="yongmo-leave" onClick={askLeave}>
            나가기
          </button>
          <button
            type="button"
            className="yongmo-tool is-menu"
            aria-label="메뉴"
            aria-expanded={menu}
            onClick={() => setMenu((open) => !open)}
          >
            {yongmoMenuIcon}
          </button>
        </div>
      </div>

      {pub.phase === "draw" ? (
        <div className="yongmo-draw">
          <h2>
            {drew || drawing !== -1
              ? "패가 정해지고 있소"
              : "투전 한 장을 뽑으시오"}
          </h2>
          <ol className="yongmo-strips">
            {pub.slots.map((held, slot) => {
              // The strip tapped here, until the server's record has this seat.
              const owner =
                held < 0 && !drew && slot === drawing ? me.seat : held;
              return (
                <li
                  key={slot}
                  className={
                    owner < 0
                      ? ""
                      : owner === me.seat
                        ? "is-taken is-mine"
                        : "is-taken"
                  }
                  style={
                    { "--lean": slot - (pub.size - 1) / 2 } as CSSProperties
                  }
                >
                  {/* A pick waits on no other command: it is checked again on the server. */}
                  <button
                    type="button"
                    data-back={slot % 3}
                    disabled={owner >= 0 || drew || drawing !== -1}
                    aria-label={
                      owner >= 0
                        ? `${slot + 1}번 투전, ${name(owner)} 뽑음`
                        : `${slot + 1}번 투전 뽑기`
                    }
                    onClick={() => draw(slot)}
                  >
                    {owner >= 0 && <span>{name(owner)}</span>}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      ) : (
        <div
          className={`yongmo-board${writing || pleaWriting || ghost || chat ? " is-talking" : ""}`}
        >
          <div
            className={`yongmo-yard${result ? " is-result" : ""}`}
            ref={yard}
          >
            {result ? (
              <section
                className="yongmo-result"
                data-winner={pub.winner}
                aria-label="판 결과"
              >
                <h2 className="yongmo-result-title">
                  <span>
                    {pub.winner === "village"
                      ? "마을"
                      : pub.winner === "traitor"
                        ? "배신자"
                        : "도적"}
                  </span>
                  승리
                </h2>
                <ol
                  className="yongmo-result-list"
                  // Each strip sounds as it lands, so the sound keeps to the
                  // picture even when the strike starts late.
                  onAnimationStart={(event) => {
                    if (event.animationName !== "yongmo-strike") return;
                    const strip = event.target as HTMLElement;
                    // A strike already past its landing (the tab came back
                    // after it) stays quiet, so the held ones do not all
                    // sound together.
                    const strike = strip
                      .getAnimations()
                      .find(
                        (animation) =>
                          (animation as CSSAnimation).animationName ===
                          "yongmo-strike",
                      );
                    const late =
                      Number(strike?.currentTime ?? 0) -
                      Number(strike?.effect?.getTiming().delay ?? 0);
                    if (late > 300) return;
                    playYongmoStrike(
                      strip.classList.contains("is-won"),
                      Number(strip.dataset.order) || 0,
                      STRIKE_LANDS,
                    );
                  }}
                >
                  {result.map((row, index) => (
                    <li
                      key={row.seat}
                      className={[
                        row.won ? "is-won" : "is-lost",
                        row.role ? `is-${sideOf(row.role)}` : "",
                        row.seat === me.seat ? "is-me" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      // Struck from the middle outward, left then right, one
                      // after another.
                      data-order={strikeOrder(index, result.length)}
                      style={
                        {
                          "--k": strikeOrder(index, result.length),
                        } as CSSProperties
                      }
                    >
                      <span className="yongmo-result-strip">
                        <YongmoFace face={faces[row.seat]} hd />
                        <span className="yongmo-result-name">
                          {name(row.seat)}
                          {row.seat === me.seat && <em>나</em>}
                        </span>
                        {row.out && (
                          <i className="yongmo-result-out">
                            {row.out.by === "night" ? "피습" : "처형"}
                          </i>
                        )}
                        <b className="yongmo-result-role">
                          {row.role ? YONGMO_ROLE_TEXT[row.role].name : ""}
                        </b>
                      </span>
                      <strong className="yongmo-result-mark">
                        {row.won ? "승" : "패"}
                      </strong>
                    </li>
                  ))}
                </ol>
              </section>
            ) : (
              <ul
                className="yongmo-seats"
                ref={seatList}
                data-size={pub.size}
                data-marking={marking || undefined}
              >
                {pub.seats.map((seat, index) => {
                  const out = pub.out.find((entry) => entry.seat === index);
                  const role = pub.roles[index];
                  const kinds = offered(index);
                  const tag = known[index];
                  const speech = pub.phase !== "end" ? said[index] : undefined;
                  const body = (
                    <>
                      <span className="yongmo-sheet">
                        <YongmoFace face={faces[index]} />
                        {out && (
                          <i className="yongmo-stamp">
                            {out.by === "night" ? "피습" : "처형"}
                          </i>
                        )}
                        {asking?.seat === index && (
                          <i className="yongmo-pick" aria-hidden="true" />
                        )}
                        {seals[index] && !out && (
                          <i
                            key={seals[index].key}
                            className={`yongmo-seal${seals[index].mate ? " is-mate" : ""}`}
                            aria-hidden="true"
                          >
                            {seals[index].text}
                          </i>
                        )}
                        {/* On the portrait's foot, so the name keeps its one row at any size. */}
                        {!solo && seat.bot && (
                          <em className="yongmo-bot-tag">
                            {seat.away && !seat.gone ? "비움" : "허수아비"}
                          </em>
                        )}
                      </span>
                      <span className="yongmo-name">
                        {seat.name}
                        {index === me.seat && <em>나</em>}
                      </span>
                      <span className="yongmo-tags">
                        {role ? (
                          <b className={badRole(role) ? "is-bad" : ""}>
                            {YONGMO_ROLE_TEXT[role].name}
                          </b>
                        ) : (
                          <>
                            {claims[index] && (
                              <b className="is-claim">
                                {YONGMO_ROLE_TEXT[claims[index]].name} 자처
                              </b>
                            )}
                            {tag && (
                              <b className={tag.bad ? "is-bad" : "is-good"}>
                                {tag.text}
                              </b>
                            )}
                          </>
                        )}
                      </span>
                    </>
                  );
                  return (
                    <li
                      key={index}
                      className={[
                        out && "is-out",
                        index === me.seat && "is-me",
                        asking?.seat === index && "is-chosen",
                        seals[index] && !seals[index].mate && "is-sealed",
                        answering && pub.accused === index && "is-accused",
                        kinds.length > 0 && "is-target",
                        speech && "is-saying",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      {kinds.length ? (
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          onClick={(event) =>
                            openAsk(index, kinds, event.currentTarget)
                          }
                        >
                          {body}
                        </button>
                      ) : (
                        <div>{body}</div>
                      )}
                      {/* Beside the seat, not in it: a seat that turns
                        choosable keeps what it said without saying it again. */}
                      {speech && (
                        <q key={speech.long} aria-hidden="true">
                          <span className="is-long">{speech.long}</span>
                          <span className="is-short">{speech.short}</span>
                        </q>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {talk && writing ? (
            <aside
              className={`yongmo-log is-talk${talk.den && agreeing ? " is-agreeing" : ""}`}
              aria-label={talk.den ? "한패 귓속말" : "오늘 밤 짐작"}
            >
              <h2>
                {talk.den ? "한패 귓속말" : "오늘 밤 짐작"}
                <small>{talk.den ? "한패만 보오" : "나만 보오"}</small>
                {talk.said && (
                  <button
                    type="button"
                    className="yongmo-log-switch"
                    aria-label="공론 기록"
                    onClick={() => setReading(true)}
                  >
                    기록
                  </button>
                )}
              </h2>
              <ol ref={talkLog} aria-live="polite">
                {talk.den && <YongmoRecordNotice />}
                {[...new Set(talk.lines.map((line) => line.day))].map((day) => (
                  <li key={day}>
                    <h3>{yongmoDayName(day)} 밤</h3>
                    {talk.lines
                      .filter((line) => line.day === day)
                      .map((line, index) => (
                        <p
                          key={index}
                          className={
                            line.seat === me.seat ? "is-mine" : undefined
                          }
                        >
                          <b>
                            {line.seat === me.seat ? "나" : name(line.seat)}
                          </b>
                          {line.text}
                        </p>
                      ))}
                  </li>
                ))}
                {sleptLine && <li key="tonight">{sleptLine}</li>}
              </ol>
              {talk.den && agreeing ? (
                <YongmoAgree onAgree={() => setAgreed(true)} />
              ) : (
                <form className="yongmo-talk" onSubmit={sendLine}>
                  <YongmoLine
                    value={draft}
                    onChange={setDraft}
                    label={talk.den ? "한패에게 할 말" : "오늘 밤 짐작"}
                    placeholder={
                      talk.den ? "한패에게 귓속말" : "당할 사람? 도적?"
                    }
                  />
                  <button type="submit" disabled={!draft.trim() || sending}>
                    보내기
                  </button>
                </form>
              )}
            </aside>
          ) : (
            <aside
              className={`yongmo-log${amongGhosts ? " is-ghosts" : ""}${coverRecord ? " is-agreeing" : ""}`}
              aria-label={amongGhosts ? "저승 이야기" : "공론 기록"}
            >
              <h2>
                {fell ? (
                  // The fallen read the record or talk among themselves, a tab each.
                  <span
                    className="yongmo-log-tabs"
                    role="tablist"
                    aria-label="공론 기록과 저승 이야기"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={!ghostView}
                      onClick={() => setGhostView(false)}
                    >
                      공론 기록
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={ghostView}
                      onClick={() => setGhostView(true)}
                    >
                      저승
                      {ghostNew && (
                        <span
                          className="yongmo-log-dot"
                          role="img"
                          aria-label="새 말 있음"
                        />
                      )}
                    </button>
                  </span>
                ) : (
                  "공론 기록"
                )}
                {talk && (
                  <button
                    type="button"
                    className="yongmo-log-switch"
                    onClick={() => setReading(false)}
                  >
                    {talk.den ? "귓속말" : "짐작"}
                  </button>
                )}
              </h2>
              <ol ref={log}>
                {session.recorded && <YongmoRecordNotice />}
                {amongGhosts
                  ? // What the fallen have said, by day, as plain lines.
                    [...new Set(ghostLines.map((line) => line.day))].map(
                      (dayNo) => (
                        <li key={dayNo}>
                          <h3>
                            {yongmoDayName(dayNo)}{" "}
                            {pub.history.some((entry) => entry.day === dayNo)
                              ? "날"
                              : "밤"}
                          </h3>
                          {ghostLines
                            .filter((line) => line.day === dayNo)
                            .map((line) => (
                              <p
                                key={`ghost-${line.key}`}
                                className={
                                  line.seat === me.seat ? "is-mine" : undefined
                                }
                              >
                                <b>
                                  {line.seat === me.seat
                                    ? "나"
                                    : name(line.seat)}
                                </b>
                                {line.text}
                              </p>
                            ))}
                        </li>
                      ),
                    )
                  : pub.history.map((day) => {
                      const dayNo = day.day;
                      // The day's free talk, each line where it was said: among
                      // the statements, during the vote, or before the verdict.
                      // A line people wrote reads like what they said, never
                      // like the game's notices (user's instruction, 2026-12-18).
                      const talked = (pub.chat ?? [])
                        .map((line, order) => ({ ...line, order }))
                        .filter((line) => line.day === dayNo);
                      const chatLine = (line: (typeof talked)[number]) => (
                        <p
                          key={`chat-${line.order}`}
                          className={
                            line.seat === me.seat
                              ? "is-chat is-mine"
                              : "is-chat"
                          }
                        >
                          <b>
                            {line.seat === me.seat ? "나" : name(line.seat)}
                          </b>
                          {line.text}
                        </p>
                      );
                      const statements = pub.speeches.filter(
                        (speech) => speech.day === dayNo && !speech.plea,
                      );
                      return (
                        <li key={dayNo}>
                          <h3>{yongmoDayName(dayNo)} 날</h3>
                          <p
                            className={`yongmo-event${victimsOf(day).length ? " is-bad" : ""}`}
                          >
                            {dawnText(day, name)}
                          </p>
                          {statements.flatMap((speech, index) => [
                            ...talked
                              .filter(
                                (line) =>
                                  line.phase === "talk" && line.at === index,
                              )
                              .map(chatLine),
                            <p key={`said-${index}`}>
                              <b>{name(speech.seat)}</b>
                              {yongmoSpeechText(speech, name)}
                            </p>,
                          ])}
                          {talked
                            .filter(
                              (line) =>
                                (line.phase === "talk" &&
                                  line.at >= statements.length) ||
                                line.phase === "vote",
                            )
                            .map(chatLine)}
                          {day.tally && (
                            <p className="yongmo-event">
                              {`지목 ${[
                                ...tallyRows(day).map(
                                  (row) => `${name(row.seat)} ${row.count}표`,
                                ),
                                ...(day.tally.abstain
                                  ? [`기권 ${day.tally.abstain}표`]
                                  : []),
                              ].join(" · ")}. `}
                              {day.accused >= 0
                                ? `${josa(name(day.accused), "이", "가")} 변론에 섰소.`
                                : noAccused(day, current)}
                            </p>
                          )}
                          {(pub.lines ?? [])
                            .filter((line) => line.day === dayNo)
                            .map((line, index) => (
                              <p
                                key={`line-${index}`}
                                className={
                                  line.seat === me.seat ? "is-mine" : undefined
                                }
                              >
                                <b>{name(line.seat)}</b>
                                <i>변론</i>
                                {line.text}
                              </p>
                            ))}
                          {pub.speeches
                            .filter(
                              (speech) => speech.day === dayNo && speech.plea,
                            )
                            .map((speech, index) => (
                              <p key={`plea-${index}`}>
                                <b>{name(speech.seat)}</b>
                                <i>변론</i>
                                {yongmoSpeechText(speech, name)}
                              </p>
                            ))}
                          {talked
                            .filter((line) => line.phase === "judge")
                            .map(chatLine)}
                          {day.verdict && (
                            <p
                              className={`yongmo-event${day.voted >= 0 ? " is-bad" : ""}`}
                            >
                              {`처형 ${day.verdict.jail}표, 석방 ${day.verdict.free}표. ${josa(name(day.accused), "을", "를")} ${day.voted >= 0 ? "처형했소." : "풀어 주었소."}`}
                            </p>
                          )}
                          {session.asked && dayNo === pub.day && (
                            <p className="yongmo-event yongmo-asked">
                              {`넘어가기 (${session.asked.count}/${session.asked.of})`}
                            </p>
                          )}
                        </li>
                      );
                    })}
                {!amongGhosts && sleptLine && (
                  <li key="tonight">
                    <h3>{yongmoDayName(pub.day)} 밤</h3>
                    {sleptLine}
                  </li>
                )}
              </ol>
              {coverRecord && (
                <YongmoAgree onAgree={() => setAgreed(true)} />
              )}
              {pleaWriting && (
                <form className="yongmo-talk" onSubmit={sendPlea}>
                  <YongmoLine
                    value={draft}
                    onChange={setDraft}
                    label="변론할 말"
                    placeholder={
                      session.plea!.left
                        ? `변론 (${session.plea!.left}줄 남음)`
                        : "더 쓸 수 없소"
                    }
                    disabled={!session.plea!.left}
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim() || sending || !session.plea!.left}
                  >
                    보내기
                  </button>
                </form>
              )}
              {chat && !pleaWriting && !ghost && !agreeing && (
                <form className="yongmo-talk is-chat" onSubmit={sendChat}>
                  <YongmoLine
                    value={chatDraft}
                    onChange={setChatDraft}
                    label="모두에게 할 말"
                    placeholder={
                      chat.left
                        ? `한마디 (${chat.left}줄 남음)`
                        : "오늘은 더 쓸 수 없소"
                    }
                    disabled={!chat.left}
                  />
                  <button
                    type="submit"
                    disabled={!chatDraft.trim() || sending || !chat.left}
                  >
                    보내기
                  </button>
                </form>
              )}
              {amongGhosts && !pleaWriting && !agreeing && (
                <form className="yongmo-talk" onSubmit={sendGhost}>
                  <YongmoLine
                    value={ghostDraft}
                    onChange={setGhostDraft}
                    label="죽은 이에게 할 말"
                    placeholder="저승에서 한마디"
                  />
                  <button
                    type="submit"
                    disabled={!ghostDraft.trim() || sending}
                  >
                    보내기
                  </button>
                </form>
              )}
            </aside>
          )}
        </div>
      )}

      {/* The dock's place keeps one height through the game, notices included,
          so the portraits and the record never move as its contents change. */}
      {pub.phase !== "draw" && (
        <div className="yongmo-dock-slot">
          {showDock && (
            <section
              className="yongmo-dock"
              ref={dock}
              tabIndex={-1}
              aria-label="할 일"
            >
              {nudge}
              {session.error && (
                <p className="yongmo-dock-error" role="alert">
                  {session.error}
                </p>
              )}
              {steps}
              <div className="yongmo-dock-main">
                <div className="yongmo-dock-say" aria-live="polite">
                  <h2 className={headingBad ? "is-bad" : undefined}>
                    {heading}
                  </h2>
                  {lines}
                </div>
                {rows && <div className="yongmo-dock-act">{rows}</div>}
              </div>
            </section>
          )}
        </div>
      )}
      {!showDock && nudge && <div className="yongmo-nudge-float">{nudge}</div>}

      {asking && (
        <YongmoAsk
          face={faces[asking.seat]}
          title={sentence(asking.pick, asking.seat, asking.kinds)}
          choices={
            asking.kinds.length > 1 ? (
              <div
                className="yongmo-buttons is-choice"
                role="group"
                aria-label="할 일"
              >
                {asking.kinds.map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    aria-pressed={asking.pick === kind}
                    onClick={() => setAsk({ ...asking, pick: kind })}
                  >
                    {KIND_LABEL[kind]}
                  </button>
                ))}
              </div>
            ) : asking.pick === "report" ? (
              <div
                className={`yongmo-buttons is-choice${verdicts.length > 4 ? " is-many" : ""}`}
                role="group"
                aria-label="밝힐 내용"
              >
                {verdicts.map((verdict) => (
                  <button
                    key={verdict}
                    type="button"
                    aria-pressed={claimVerdict === verdict}
                    onClick={() => setClaimVerdict(verdict)}
                  >
                    {verdict === "clear"
                      ? "도적이 아니오"
                      : verdict === "bandit" && claimRole === "constable"
                        ? "도적이오"
                        : YONGMO_ROLE_TEXT[verdict as YongmoRole].name}
                  </button>
                ))}
              </div>
            ) : null
          }
          go={
            asking.pick === "act" && me.action
              ? NIGHT[me.action.kind].go
              : asking.pick
                ? KIND_GO[asking.pick]
                : // Unanswered: 처형/석방 differ, 수상하다/믿는다 both say it.
                  asking.kinds.includes("jail")
                  ? "판결한다"
                  : KIND_GO[asking.kinds[0]]
          }
          tone={
            asking.pick === "trust" || asking.pick === "free"
              ? "is-free"
              : "is-main"
          }
          ready={!!asking.pick && (asking.pick !== "report" || !!claimVerdict)}
          busy={session.busy}
          onGo={() => asking.pick && commit(asking.pick, asking.seat)}
          onCancel={() => closeAsk(false)}
        />
      )}

      {notice && (
        <div
          className="yongmo-notice"
          role="dialog"
          aria-modal="false"
          aria-label={
            notice === "role"
              ? "내 정체"
              : notice === "dawn"
                ? "아침 소식"
                : notice === "tally"
                  ? "지목 결과"
                  : "판결"
          }
        >
          {notice === "role" && roleText && (
            <div className="yongmo-reveal">
              <figure
                className={`yongmo-role-card${badRole(me.role) ? " is-bad" : ""}`}
              >
                <YongmoRoleArt role={me.role as YongmoRole} />
                <figcaption>
                  <strong>{roleText.name}</strong>
                  <span lang="zh-Hant">{roleText.hanja}</span>
                </figcaption>
              </figure>
              <div className="yongmo-reveal-text">
                <h2>{roleText.side}</h2>
                <p>{roleText.does}</p>
                {me.mates.length > 0 && (
                  <p className="yongmo-secret">
                    한패: {me.mates.map((mate) => name(mate.seat)).join(", ")}
                  </p>
                )}
              </div>
            </div>
          )}
          {notice === "dawn" && last && (
            <div className="yongmo-news">
              <h2>{yongmoDayName(last.day)} 날 아침</h2>
              {victimsOf(last).length > 0 && (
                <div className="yongmo-news-faces">
                  {victimsOf(last).map((seat) => (
                    <span className="yongmo-sheet" key={seat}>
                      <YongmoFace face={faces[seat]} />
                      <i className="yongmo-stamp">피습</i>
                    </span>
                  ))}
                </div>
              )}
              <p>{dawnText(last, name)}</p>
              {me.facts
                .filter((fact) => fact.day === last.day)
                .map((fact, index) => (
                  <p key={index} className="yongmo-secret">
                    {factLine(fact)}
                  </p>
                ))}
              {me.role === "bandit" &&
                !moleJoined &&
                me.contact === last.day &&
                me.mates
                  .filter((mate) => mate.role === "mole")
                  .map((mate) => (
                    <p key={mate.seat} className="yongmo-secret">
                      {`끄나풀 ${josa(name(mate.seat), "이", "가")} 한패로 붙었소.`}
                    </p>
                  ))}
            </div>
          )}
          {notice === "tally" && counted?.tally && (
            <div className="yongmo-news yongmo-count">
              <h2>{yongmoDayName(counted.day)} 날 지목</h2>
              {counted.accused >= 0 && (
                <span className="yongmo-sheet">
                  <YongmoFace face={faces[counted.accused]} />
                </span>
              )}
              <p className="yongmo-count-lead">
                {counted.accused >= 0
                  ? `${josa(name(counted.accused), "이", "가")} 최후의 변론에 섰소.`
                  : noAccused(counted, current)}
              </p>
              {voteList(counted)}
            </div>
          )}
          {notice === "verdict" && judged?.verdict && (
            <div className="yongmo-news yongmo-count">
              <h2>{yongmoDayName(judged.day)} 날 판결</h2>
              <span className="yongmo-sheet">
                <YongmoFace face={faces[judged.accused]} />
                <i
                  className={`yongmo-stamp${judged.voted >= 0 ? "" : " is-free"}`}
                >
                  {judged.voted >= 0 ? "처형" : "석방"}
                </i>
              </span>
              <p className="yongmo-count-lead">
                {judged.voted >= 0
                  ? `${josa(name(judged.accused), "을", "를")} 처형했소. 저승으로 갔소.`
                  : `${josa(name(judged.accused), "을", "를")} 풀어 주었소.`}
              </p>
              {verdictBar(judged)}
            </div>
          )}
          <button
            type="button"
            className="yongmo-notice-close"
            autoFocus
            onClick={dismiss}
          >
            {notice === "role"
              ? "알겠소"
              : notice === "tally"
                ? counted!.accused >= 0
                  ? "변론으로"
                  : "밤으로"
                : pub.phase === "end"
                  ? "결말 보기"
                  : notice === "dawn"
                    ? "공론으로"
                    : "밤으로"}
          </button>
        </div>
      )}

      {menu && (
        <div
          className="yongmo-notice yongmo-menu"
          role="dialog"
          aria-modal="false"
          aria-label="메뉴"
        >
          <div className="yongmo-news">
            <div className="yongmo-buttons">
              <YongmoSoundButton labelled />
              <button type="button" onClick={askLeave}>
                나가기
              </button>
            </div>
            <dl className="yongmo-rules">
              {rules[0].rows!.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd>{row.content}</dd>
                </div>
              ))}
            </dl>
            <ul className="yongmo-rules">
              {YONGMO_RULE_TEXT.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            className="yongmo-notice-close"
            autoFocus
            onClick={() => setMenu(false)}
          >
            닫기
          </button>
        </div>
      )}
      {parting && (
        <div
          className="yongmo-notice yongmo-parting"
          role="alertdialog"
          aria-modal="false"
          aria-label="나가기 확인"
        >
          <div className="yongmo-news">
            <h2>판에서 나가겠소?</h2>
            <div className="yongmo-buttons is-choice">
              <button type="button" autoFocus onClick={() => setParting(false)}>
                머문다
              </button>
              <button
                type="button"
                className="is-main"
                onClick={() => {
                  setParting(false);
                  session.leave();
                }}
              >
                나간다
              </button>
            </div>
          </div>
        </div>
      )}
      {session.away && <YongmoAway away={session.away} busy={session.busy} />}
    </div>
  );
}

/**
 * Shown while a bot keeps this seat because its player was away. Coming back
 * is one press; the third time away ends the game for this player.
 */
function YongmoAway({
  away,
  busy,
}: {
  away: NonNullable<YongmoSession["away"]>;
  busy: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  return (
    <div
      ref={box}
      className="yongmo-notice yongmo-away"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={id}
      onKeyDown={(event) => keepFocus(event, box.current)}
    >
      <div className="yongmo-news">
        <h2 id={id}>자리를 비웠소</h2>
        <p>허수아비가 대신 두고 있소.</p>
        <p className="yongmo-warn">
          {`세 번째로 비우면 이 판에서 빠지고 30분 동안 여럿이 하기를 할 수 없소. (지금 ${away.strikes}번째)`}
        </p>
        <div className="yongmo-buttons">
          <button
            type="button"
            className="is-main"
            autoFocus
            disabled={busy}
            onClick={() => away.back()}
          >
            돌아온다
          </button>
        </div>
      </div>
    </div>
  );
}
