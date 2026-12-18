import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAuth } from "../../../../contexts/AuthContext";
import { notifyPointsUpdated } from "../../../../lib/appEvents";
import {
  commandYutRoom,
  getYutLobby,
  subscribeYutRoom,
  yutErrorMessage,
  normalizeYutSettings,
  YUT_PRIVATE_DAILY_LIMIT,
  type YutCommand,
  type YutLobby,
  type YutMove,
  type YutRoom,
  type YutSettings,
  type YutLobbySnapshot,
} from "../../../../lib/yut";
import {
  getLegalYutMoves,
  moveYut,
  yutBoostLimit,
  YUT_ROLES,
  YUT_MOVE_ANIMATION_MS,
  canThrowYutBack,
  addYutEmote,
  YUT_EMOTE_COOLDOWN_MS,
  YUT_EMOTE_VISIBLE_MS,
  YUT_WAITING_MS,
  readYutEffects,
  readYutStick,
  type YutBoost,
  type YutEffects,
  type YutEmoteKind,
} from "../../../../../functions/yutCore.mjs";
import {
  advanceYutPreviewBot,
  createYutPreview,
  previewYutCommand,
  YUT_PREVIEW_UID,
  type YutLocalMode,
} from "../../../../lib/yutPreview";
import type useYutMusic from "../useYutMusic";
import {
  PROFESSIONS,
  YUT_CHARACTER_SHEETS,
  YutSprite,
  YutPortrait,
  YutIcon,
  YutThrowMark,
  YutOrientationGuide,
} from "./YutArt";
import YutBoard, { yutNodeLabel } from "./YutBoard";
import YutThrow3D from "./YutThrow3D";
import { savedAvatarYut } from "../../../../features/avatar/savedEffects";
import { yutSkin } from "./yutSkins";
import { markedYutStick, yutStepText } from "./yutThrowResult";
import { YutTurnGauge } from "./YutReactions";
import YutVictoryCast from "./YutVictoryCast";
import YutStackChoice from "./YutStackChoice";
import { YutEntryScene } from "./YutEntryScene";
import { useYutCast, yutAccountScope } from "./useYutCast";
import YutThrowLoading from "./YutThrowLoading";
import type { YutAvatarSheets, YutPieceChoice } from "./yutAvatar";
import WeplayGameLoading from "../WeplayGameLoading";
import WeplayMusicButton from "../WeplayMusicButton";
import WeplayRanking from "../WeplayRanking";
import { invalidateWeplayRanking } from "../../../../lib/weplayRanking";
import useYutSoundEffects from "../useYutSoundEffects";
import useYutFullscreenGestures from "./useYutFullscreenGestures";
import { acquirePageScrollLock } from "../../../../lib/pageScrollLock";
import "@fontsource/noto-serif-kr/600.css";
import "./yut.css";
import "./yut-back-font.css";
import "./yut-feedback.css";
import "./yut-menu-controls.css";
import "./yut-throw-button.css";
import "./yut-player-hud.css";

async function withYutTimeout<T>(request: Promise<T>): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_resolve, reject) => {
        timer = window.setTimeout(
          () =>
            reject(
              Object.assign(
                new Error(
                  "연결이 지연되었습니다. 방 상태를 다시 확인해 주세요.",
                ),
                { code: "deadline-exceeded" },
              ),
            ),
          15000,
        );
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}
const uncertainYutFailure = (failure: unknown) => {
  const code = String((failure as { code?: string })?.code || "");
  return !code || /deadline|unavailable|network|internal|unknown/.test(code);
};
const isTurnCommand = (action: YutCommand["action"]) =>
  action === "throw" || action === "move" || action === "skip";

export function YutVictory({
  room,
  uid,
  local,
  busy,
  onClaim,
  avatars,
}: {
  room: YutRoom;
  avatars?: YutAvatarSheets;
  uid: string;
  local: boolean;
  busy: boolean;
  onClaim: () => void;
}) {
  const winner = room.players.find((player) => player.uid === room.winnerUid);
  const reward = local ? undefined : room.reward;
  return (
    <div
      className="yut-victory"
      role="status"
      aria-live="polite"
      data-winner={room.winnerUid || ""}
    >
      <div className="yut-victory-petals" aria-hidden="true">
        {Array.from({ length: 14 }, (_, index) => (
          <i
            key={index}
            style={{ "--petal-index": index } as React.CSSProperties}
          />
        ))}
      </div>
      <YutVictoryCast room={room} avatars={avatars} />
      <span className="yut-victory-ribbon">이번 판의 우승</span>
      <h2>{winner?.name || "참가자"}</h2>
      <strong className="yut-victory-congratulation">축하합니다!</strong>
      {reward && (
        <div className="yut-reward-receipt" data-reward-status={reward.status}>
          {reward.status === "paid" ? (
            <>
              <strong>+{reward.amount.toLocaleString()} 위스</strong>
              <span>우승 보상 지급 완료</span>
            </>
          ) : reward.status === "pending" ? (
            <>
              <strong>{reward.amount.toLocaleString()} 위스 지급 대기</strong>
              {reward.uid === uid ? (
                <button
                  className="yut-button"
                  type="button"
                  disabled={busy}
                  onClick={onClaim}
                >
                  보상 지급 다시 시도
                </button>
              ) : (
                <span>우승자의 보상 지급을 기다리고 있습니다.</span>
              )}
            </>
          ) : (
            <span>
              {room.finishReason === "forfeit"
                ? "중도 퇴장으로 끝난 판은 보상이 없습니다."
                : "이번 판은 위스 보상이 없습니다."}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function yutChargePower(start: number) {
  const cycle = ((performance.now() - start) / 1200) % 2;
  return 0.12 + 0.88 * (1 - Math.abs(1 - cycle));
}

const yutEffectNames = {
  "yut-geol": "걸",
  "yut-yut": "윷",
  "yut-mo": "모",
  "yut-back": "빽도",
} as const;
/** "모 +15% · 빽도 +10% · 확률 올리기 +1회", or "" without an effect. */
export function yutEffectText(effects?: YutEffects) {
  const lifts = readYutEffects(effects);
  const texts = (Object.keys(yutEffectNames) as (keyof typeof yutEffectNames)[])
    .filter((kind) => lifts[kind])
    .map((kind) => `${yutEffectNames[kind]} +${lifts[kind]}%`);
  if (lifts["yut-boost"]) texts.push(`확률 올리기 +${lifts["yut-boost"]}회`);
  return texts.join(" · ");
}

/** V2 strength changes probabilities; the server still draws and validates the result. */
export function YutPowerThrow({
  disabled,
  onThrow,
  rulesVersion = 2,
  boostsUsed = 0,
  effects,
}: {
  disabled: boolean;
  onThrow: (power: number, boost?: YutBoost) => void;
  rulesVersion?: number;
  boostsUsed?: number;
  /** This match's avatar effects, fixed by the server at the start. */
  effects?: YutEffects;
}) {
  const effectText = yutEffectText(effects);
  const [boost, setBoost] = useState<YutBoost>();
  const remaining = Math.max(0, yutBoostLimit(effects) - boostsUsed);
  const [charging, setCharging] = useState(false);
  const [power, setPower] = useState(0);
  const charge = useRef<{
    start: number;
    mode: "pointer" | "space" | "toggle";
  } | null>(null);
  const frame = useRef(0);
  const cancel = useCallback(() => {
    charge.current = null;
    cancelAnimationFrame(frame.current);
    setCharging(false);
    setPower(0);
  }, []);
  const start = (mode: "pointer" | "space" | "toggle") => {
    if (disabled || charge.current) return;
    charge.current = { start: performance.now(), mode };
    setCharging(true);
    const tick = () => {
      if (!charge.current) return;
      setPower(yutChargePower(charge.current.start));
      frame.current = requestAnimationFrame(tick);
    };
    tick();
  };
  const release = () => {
    if (!charge.current) return;
    const chosen = yutChargePower(charge.current.start);
    cancel();
    if (!disabled && !document.hidden)
      onThrow(chosen, rulesVersion === 2 && remaining > 0 ? boost : undefined);
  };
  useEffect(() => {
    if (disabled) cancel();
  }, [disabled, cancel]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) cancel();
    };
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", hide);
      cancelAnimationFrame(frame.current);
      charge.current = null;
    };
  }, [cancel]);
  return (
    <div className={`yut-power-control ${charging ? "is-charging" : ""}`}>
      {rulesVersion === 2 && (
        <div
          className="yut-boost-choices"
          role="group"
          aria-label="확률 올리기"
        >
          {effectText && (
            <span
              className="yut-power-help yut-avatar-effects"
              title="이 판에 적용되는 아바타 효과"
            >
              아바타 {effectText}
            </span>
          )}
          <div className="yut-boost-row">
            {([4, 5] as const).map((target) => {
              const name = target === 4 ? "윷" : "모";
              return (
                <button
                  key={target}
                  type="button"
                  className={`yut-button yut-boost-chip ${boost === target ? "yut-button--primary is-on" : ""}`}
                  aria-label={`${name} 확률 1.5배`}
                  aria-pressed={boost === target}
                  disabled={disabled || charging || remaining === 0}
                  onClick={() =>
                    setBoost(boost === target ? undefined : target)
                  }
                >
                  <b>{name}</b>
                  <small aria-hidden="true">×1.5</small>
                </button>
              );
            })}
            <span
              className="yut-power-help yut-boost-left"
              data-empty={remaining === 0 || undefined}
            >
              남은 {remaining}회
            </span>
          </div>
        </div>
      )}
      <div
        className="yut-power-meter"
        role="meter"
        aria-label="투척 힘"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(power * 100)}
        aria-valuetext={`힘 ${Math.round(power * 100)}%. ${rulesVersion === 1 ? "투척 연출의 세기이며 결과 확률에 영향을 주지 않습니다." : "힘에 따라 확률이 달라지며 결과는 확정되지 않습니다."}`}
      >
        <span style={{ width: `${power * 100}%` }} />
        <i />
      </div>
      <button
        type="button"
        className="yut-button yut-button--primary yut-throw-button"
        disabled={disabled}
        aria-label={
          charging && charge.current?.mode === "toggle"
            ? "힘을 멈추고 던지기"
            : "윷 던지기"
        }
        aria-describedby="yut-power-help"
        aria-pressed={charging}
        style={{ "--throw-power": power } as React.CSSProperties}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start("pointer");
        }}
        onPointerUp={() => {
          if (charge.current?.mode === "pointer") release();
        }}
        onPointerCancel={cancel}
        onLostPointerCapture={() => {
          if (charge.current?.mode === "pointer") cancel();
        }}
        onKeyDown={(event) => {
          if (event.code === "Space") {
            event.preventDefault();
            if (!event.repeat) start("space");
          }
          if (event.key === "Escape") {
            event.preventDefault();
            cancel();
          }
        }}
        onKeyUp={(event) => {
          if (event.code === "Space") {
            event.preventDefault();
            if (charge.current?.mode === "space") release();
          }
        }}
        onBlur={cancel}
        onClick={(event) => {
          if (event.detail === 0) {
            if (charge.current?.mode === "toggle") release();
            else start("toggle");
          }
        }}
      >
        <span className="yut-throw-button__mark">
          <YutThrowMark />
        </span>
        <span className="yut-throw-button__label">
          {charging
            ? charge.current?.mode === "toggle"
              ? "멈추고 던지기"
              : "손을 떼면 던집니다"
            : "윷 던지기"}
        </span>
      </button>
      <span id="yut-power-help" className="yut-power-help">
        {charging
          ? rulesVersion === 1
            ? "힘은 투척 연출에만 반영됩니다"
            : "세게 던질수록 윷·모 확률이 높아집니다"
          : "누르고 있다가 떼기 · Space도 가능"}
      </span>
      <span className="yut-sr-only">
        Enter 또는 보조기기 클릭으로 힘 조절을 시작하고 다시 누르면 던집니다.
        Esc로 취소합니다.
      </span>
    </div>
  );
}

function GameDialog({
  kind,
  onClose,
  onConfirm,
  throwSeconds = 5,
  moveSeconds = 25,
  blocked = false,
  pieceCount = 2,
  rulesVersion = 2,
}: {
  kind: "rules" | "leave";
  onClose: () => void;
  onConfirm: () => void;
  throwSeconds?: number;
  moveSeconds?: number;
  blocked?: boolean;
  pieceCount?: number;
  rulesVersion?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current;
    const trigger = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  return (
    <dialog
      className="yut-dialog"
      ref={ref}
      {...(blocked ? { inert: "" } : {})}
      onCancel={(event) => {
        event.preventDefault();
        if (!blocked) onClose();
      }}
      aria-labelledby="yut-dialog-title"
    >
      <div className="yut-dialog-top">
        <h2 id="yut-dialog-title">
          {kind === "rules" ? "윷판의 약속" : "이 판에서 나갈까요?"}
        </h2>
        <button
          type="button"
          className="yut-plain"
          aria-label="닫기"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      {kind === "rules" ? (
        <>
          <ol className="yut-rules">
            <li>
              내 말 {pieceCount}개를 모두 먼저 완주시키면 이깁니다. 남은 칸보다
              큰 결과가 나와도 출발 발판에 도착하며 완주합니다.
            </li>
            <li>
              도·개·걸·윷·모는 각각 1·2·3·4·5칸입니다. 먼저 말을 옮긴 뒤 다음
              윷을 던집니다.
            </li>
            {rulesVersion !== 1 && (
              <li>
                내 말 하나가 완주하고 다른 말이 판 위에 있으면 빽도가 나올 수
                있습니다. 윷·모보다 드물게 나오며 말을 뒤로 1칸 옮깁니다. 첫
                칸에서는 출발 발판으로 돌아가고, 다음에 앞으로 가면 완주합니다.
              </li>
            )}
            <li>윷·모가 나오거나 다른 사람의 말을 잡으면 한 번 더 던집니다.</li>
            <li>
              번호가 붙은 말을 고르고, 빛나는 발판을 선택한 뒤 결정 버튼을 눌러
              이동합니다. 모서리와 가운데에서는 지름길을 고를 수 있습니다.
            </li>
            <li>
              {rulesVersion === 1
                ? "내 말이 있는 칸에 도착하면 자동으로 업습니다."
                : "내 말이 있는 칸에 도착하면 업고 가기와 따로 가기를 고릅니다."}{" "}
              업힌 말은 함께 움직이며, 잡히면 함께 출발 전으로 돌아갑니다.
            </li>
            <li>
              {rulesVersion === 1
                ? "윷가락 앞뒤가 나올 확률은 같습니다. 힘은 투척 연출에만 반영됩니다."
                : "누르고 있으면 힘이 커졌다 작아집니다. 약하게 던지면 도·개, 세게 던지면 윷·모가 나올 확률이 높습니다. 한 사람당 한 판에 두 번, 윷이나 모 하나를 골라 그 확률을 1.5배로 올릴 수 있습니다."}
            </li>
            <li>
              윷은 {throwSeconds}초 안에 던져 주세요. 시간이 지나면 다음 차례로
              넘어갑니다. 이동할 길은 {moveSeconds}초 안에 결정합니다. 투척·이동
              연출은 제한 시간에 포함되지 않습니다.
            </li>
          </ol>
          <p className="yut-rule-note">
            네 말의 능력은 같습니다. 부여의 마가·우가·저가·구가 이름과 조선 문관
            복식을 함께 쓴 창작 캐릭터입니다. 싱글 모드는 컴퓨터 1~3명과 겨루며,
            위스와 플레이 기록을 남기지 않습니다.
          </p>
          <button
            type="button"
            className="yut-button yut-button--primary"
            onClick={onClose}
          >
            알겠습니다
          </button>
        </>
      ) : (
        <>
          <p>진행 중인 판에서 나가면 내 말이 제외됩니다.</p>
          <div className="yut-dialog-actions">
            <button className="yut-button" type="button" onClick={onClose}>
              계속하기
            </button>
            <button
              className="yut-button yut-button--danger"
              type="button"
              onClick={onConfirm}
            >
              방 나가기
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}

function CreateRoomDialog({
  initialCount,
  allowPrivate,
  remaining,
  onClose,
  onCreate,
}: {
  initialCount: 2 | 3 | 4;
  allowPrivate: boolean;
  remaining: number | null;
  onClose: () => void;
  onCreate: (maxPlayers: 2 | 3 | 4, visibility: "public" | "private") => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [count, setCount] = useState(initialCount);
  const [privateRoom, setPrivateRoom] = useState(false);
  useEffect(() => {
    const node = ref.current;
    const trigger = document.activeElement;
    node?.showModal();
    return () => {
      node?.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="yut-dialog yut-create-dialog"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-labelledby="yut-create-title"
    >
      <div className="yut-dialog-top">
        <h2 id="yut-create-title">새 판 만들기</h2>
        <button
          type="button"
          className="yut-icon-button"
          aria-label="닫기"
          onClick={onClose}
        >
          ×
        </button>
      </div>
      <fieldset className="yut-single-count">
        <legend>참가 인원</legend>
        {([2, 3, 4] as const).map((value) => (
          <button
            key={value}
            type="button"
            className={count === value ? "is-selected" : ""}
            aria-pressed={count === value}
            onClick={() => setCount(value)}
          >
            {value}명
          </button>
        ))}
      </fieldset>
      <label className="yut-private-option">
        <input
          type="checkbox"
          checked={privateRoom}
          disabled={!allowPrivate || remaining === 0}
          onChange={(event) => setPrivateRoom(event.target.checked)}
        />
        <span>비밀방으로 만들기</span>
      </label>
      {remaining !== null && (
        <p className="yut-private-quota">
          오늘 비밀방 참가 {remaining}/{YUT_PRIVATE_DAILY_LIMIT}회 남음
        </p>
      )}
      <div className="yut-dialog-actions">
        <button type="button" className="yut-button" onClick={onClose}>
          취소
        </button>
        <button
          type="button"
          className="yut-button yut-button--primary"
          onClick={() => onCreate(count, privateRoom ? "private" : "public")}
        >
          만들기
        </button>
      </div>
    </dialog>
  );
}

const requestKey = () => crypto.randomUUID();
// Menu order: greetings, good moments, calls at the board, rough moments.
const EMOTES: Record<YutEmoteKind, { symbol: string; label: string }> = {
  hello: { symbol: "👋", label: "안녕!" },
  ready: { symbol: "🙌", label: "준비!" },
  thanks: { symbol: "🙏", label: "고마워요!" },
  gg: { symbol: "🤝", label: "즐거웠어요!" },
  nice: { symbol: "👏", label: "좋아요!" },
  laugh: { symbol: "😂", label: "ㅋㅋㅋ" },
  cool: { symbol: "😎", label: "문제없지!" },
  cheer: { symbol: "🔥", label: "가 보자!" },
  yutcall: { symbol: "🎯", label: "윷 나와라!" },
  mocall: { symbol: "🌟", label: "모 나와라!" },
  caught: { symbol: "😏", label: "잡았다!" },
  run: { symbol: "🏃", label: "도망가자!" },
  oops: { symbol: "😅", label: "아차!" },
  wow: { symbol: "😮", label: "우와!" },
  shock: { symbol: "😱", label: "안 돼!" },
  cry: { symbol: "😭", label: "엉엉…" },
  angry: { symbol: "😠", label: "으으!" },
  think: { symbol: "🤔", label: "흠…" },
  pray: { symbol: "🤞", label: "제발!" },
  sorry: { symbol: "🙇", label: "미안해요!" },
};
const PLAYER_STATE_TEXT = {
  left: "퇴장",
  win: "승리",
  done: "판 종료",
  mine: "내 차례",
  turn: "차례",
  wait: "기다리는 중",
} as const;
const portraitViewport = () =>
  typeof window !== "undefined" &&
  window.innerWidth <= 1023 &&
  window.innerHeight > window.innerWidth;
export default function YutGame({
  portal,
  onBack,
  music,
  onMusicActiveChange,
  initialSettings,
  initialLobby,
  suspended = false,
}: {
  portal: "student" | "teacher";
  onBack: () => void;
  music: ReturnType<typeof useYutMusic>;
  onMusicActiveChange: (active: boolean) => void;
  initialSettings?: YutSettings;
  initialLobby?: YutLobbySnapshot;
  suspended?: boolean;
}) {
  const { config, currentUser, userData } = useAuth();
  const admissionSnapshot = useRef(initialLobby);
  const admissionConsumed = useRef(false);
  const expiryCheckRoom = useRef("");
  const expiryCheckStatus = useRef<"waiting" | "playing">("waiting");
  // The room and deadline already confirmed with the server. A reply that still
  // holds the room with the same deadline must not start another lobby read.
  const expiryChecked = useRef("");
  const sounds = useYutSoundEffects();
  useEffect(() => {
    const warm = (file: string, priority: "high" | "low" = "low") => {
      const image = new Image();
      image.decoding = "async";
      image.fetchPriority = priority;
      image.src = `${import.meta.env.BASE_URL}assets/weplay/yut/${file}`;
    };
    warm("board.webp", "high");
    // Give the first visible/walking poses priority; short later reactions are
    // warmed during idle time so their first frame is ready when it is needed.
    YUT_CHARACTER_SHEETS.slice(0, 4).forEach((action, index) =>
      warm(`animation-${action}.webp`, index < 2 ? "high" : "low"),
    );
    const later = () => {
      YUT_CHARACTER_SHEETS.slice(4).forEach((action) =>
        warm(`animation-${action}.webp`),
      );
      warm("stack-choice-carry.webp");
      warm("stack-choice-separate.webp");
    };
    if (typeof window.requestIdleCallback === "function") {
      const idle = window.requestIdleCallback(later, { timeout: 1500 });
      return () => window.cancelIdleCallback(idle);
    }
    const timer = window.setTimeout(later, 200);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    // Load before the first result exists, so its short reveal never swaps fonts.
    void document.fonts
      .load('400 120px "Yut Brush"', "도개걸윷모!")
      .catch(() => {});
  }, []);
  // A teacher's 체험하기 opens the same main screen as students and every
  // other Weplay game: solo, online and room code all start from here.
  const [localMode, setLocalMode] = useState<YutLocalMode | null>(null);
  const local = localMode !== null;
  const [singleCount, setSingleCount] = useState<2 | 3 | 4>(
    initialSettings?.defaultPlayerCount ?? 4,
  );
  const [singleOpen, setSingleOpen] = useState(false);
  const localPlayerName = useRef<{ scope: string; name?: string }>();
  const [throwPower, setThrowPower] = useState(0.65);
  const shellRef = useRef<HTMLElement>(null);
  const [portraitDevice, setPortraitDevice] = useState(portraitViewport);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [fullscreenMode, setFullscreenMode] = useState<
    "native" | "page" | null
  >(null);
  const fullscreen = fullscreenMode !== null;
  useYutFullscreenGestures(shellRef, fullscreen);
  const portrait = portraitDevice && !fullscreen;
  const viewport = useRef({
    width: window.innerWidth,
    height: window.innerHeight,
  });
  const [fullscreenSize, setFullscreenSize] = useState(viewport.current);
  const rotatedFullscreen =
    fullscreen && fullscreenSize.height > fullscreenSize.width;
  const canvasWidth = fullscreen
    ? Math.max(fullscreenSize.width, fullscreenSize.height)
    : viewport.current.width;
  const canvasHeight = fullscreen
    ? Math.min(fullscreenSize.width, fullscreenSize.height)
    : viewport.current.height;
  const [moving, setMoving] = useState(false);
  const [selectedMove, setSelectedMove] = useState<YutMove | null>(null);
  const [stackChoice, setStackChoice] = useState<{
    move: YutMove;
    roomId: string;
    revision: number;
  } | null>(null);
  const autoSkipKey = useRef("");
  const [boardMaxWidth, setBoardMaxWidth] = useState(720);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const [emotePending, setEmotePending] = useState(false);
  const [emoteError, setEmoteError] = useState("");
  const emotePanel = useRef<HTMLDivElement>(null);
  const emoteButton = useRef<HTMLButtonElement>(null);
  const emoteFlight = useRef(false);
  // The sender's own bubble shows at once; the server's copy of the same
  // request (same id) takes over without restarting it.
  const [sentEmote, setSentEmote] = useState<{
    id: string;
    roomId: string;
    kind: YutEmoteKind;
    atMs: number;
  } | null>(null);
  const pauseStart = useRef<number | null>(null);
  const [room, setRoom] = useState<YutRoom | null>(null);
  const [lobby, setLobby] = useState<YutLobby | null>(null);
  const localSettings = useRef(normalizeYutSettings(initialSettings));
  const settings = normalizeYutSettings(
    initialSettings || lobby?.settings || localSettings.current,
  );
  const remainingPrivate = lobby?.privatePlaysRemaining ?? null;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [pending, setPending] = useState("");
  // Display only: the move the player just confirmed, drawn while the server
  // decides. It never replaces the room that commands and timers read.
  const [shownMove, setShownMove] = useState<{
    request: YutCommand;
    room: YutRoom;
  } | null>(null);
  const [throwDelayed, setThrowDelayed] = useState(false);
  const networkBusy = loading || Boolean(pending);
  // Room updates never cover the board or move keyboard focus away from play.
  const initialLoading = loading && !room;
  useEffect(() => {
    setThrowDelayed(false);
    if (pending !== "throw") return;
    const timer = window.setTimeout(() => setThrowDelayed(true), 2500);
    return () => window.clearTimeout(timer);
  }, [pending]);
  const [disconnected, setDisconnected] = useState(false);
  const [needsSync, setNeedsSync] = useState(false);
  const [retry, setRetry] = useState(0);
  const [roomSubscription, setRoomSubscription] = useState(0);
  const [code, setCode] = useState("");
  const [selectedPiece, setSelectedPiece] = useState("");
  const [pieceSelectionKey, setPieceSelectionKey] = useState("");
  const [dialog, setDialog] = useState<"rules" | "leave" | "create" | null>(
    null,
  );
  const [clock, setClock] = useState(Date.now());
  const [serverOffset, setServerOffset] = useState(0);
  const serverOffsetRef = useRef(serverOffset);
  serverOffsetRef.current = serverOffset;
  const [toss, setToss] = useState<{
    key: string;
    sticks: boolean[];
    power: number;
    room: YutRoom;
  } | null>(null);
  const [settledThrow, setSettledThrow] = useState<string | null>(null);
  const [landedThrow, setLandedThrow] = useState<string | null>(null);
  const [revealedThrows, setRevealedThrows] = useState<
    Record<string, { label: string; value: number; atMs: number }>
  >({});
  const generation = useRef(0);
  const roomEpoch = useRef(0);
  const recoveryCommand = useRef<{ scope: string; data: YutCommand } | null>(
    null,
  );
  const clockSample = useRef({ latency: Infinity, atMs: 0 });
  const pendingRef = useRef<YutCommand | null>(null);
  const phaseReceivedAt = useRef(0);
  const mounted = useRef(true);
  const visualRoomId = useRef<string | null>(null);
  const loadedIdentity = useRef<string | null>(null);
  const membershipCheckRoom = useRef<string | null>(null);
  useEffect(() => {
    onMusicActiveChange(!portrait);
    return () => onMusicActiveChange(true);
  }, [portrait, onMusicActiveChange]);
  const uid = local ? YUT_PREVIEW_UID : currentUser?.uid || "";
  const accountScope = yutAccountScope(currentUser?.uid, config);
  const notifiedReward = useRef("");
  useEffect(() => {
    if (
      local ||
      portal !== "student" ||
      room?.reward?.status !== "paid" ||
      room.reward.uid !== uid
    )
      return;
    const key = `${accountScope}:${room.id}:${room.reward.uid}`;
    if (notifiedReward.current === key) return;
    notifiedReward.current = key;
    notifyPointsUpdated();
  }, [
    local,
    portal,
    accountScope,
    room?.id,
    room?.reward?.status,
    room?.reward?.uid,
    uid,
  ]);
  useEffect(() => {
    expiryCheckRoom.current = "";
    expiryChecked.current = "";
    membershipCheckRoom.current = null;
  }, [accountScope]);
  const identity = `${accountScope}:${localMode || "online"}`;
  const singlePlayerName =
    portal === "student" && localPlayerName.current?.scope === accountScope
      ? localPlayerName.current.name
      : undefined;
  // Avatar pieces are looked up beside the game and never hold it up. The
  // player's own piece is also known without a room: the choice on the entry
  // screen, and a match played alone (a teacher's practice room included).
  const signedInUid = currentUser?.uid || "";
  const onlineRoom = local ? null : room;
  const cast = useYutCast({
    config,
    scope: accountScope,
    uid: signedInUid,
    room: onlineRoom,
    self:
      !onlineRoom &&
      (portal === "teacher"
        ? local || lobby !== null
        : local
          ? localMode === "single"
          : lobby?.enabled === true),
  });
  const ownSheet = cast.sheets[signedInUid];
  const localSelf = portal === "teacher" || localMode === "single";
  const avatars = useMemo<YutAvatarSheets>(
    () =>
      !local
        ? cast.sheets
        : ownSheet && localSelf
          ? { [YUT_PREVIEW_UID]: ownSheet }
          : {},
    [local, localSelf, cast.sheets, ownSheet],
  );
  const avatarLoading = (person: string) =>
    local
      ? localSelf && person === YUT_PREVIEW_UID && cast.waiting.has(signedInUid)
      : cast.waiting.has(person);
  const [pieceSaving, setPieceSaving] = useState(false);
  const choosePiece = (choice: YutPieceChoice) => {
    if (pieceSaving || cast.piece === choice) return;
    setPieceSaving(true);
    cast
      .choose(choice)
      .catch((failure) => {
        if (mounted.current) setError(yutErrorMessage(failure));
      })
      .finally(() => {
        if (mounted.current) setPieceSaving(false);
      });
  };
  const identityRef = useRef(identity);
  identityRef.current = identity;
  const roomRef = useRef(room);
  roomRef.current = room;
  const modeUnavailable =
    portal === "student" &&
    (local
      ? !settings.allowSolo
      : Boolean(
          room &&
          (!settings.allowMultiplayer ||
            (room.visibility !== "public" && !settings.allowPrivateRooms)),
        ));
  useEffect(() => {
    if (!modeUnavailable) return;
    // Answers still on their way are dropped, and so is what waited for them.
    generation.current++;
    pendingRef.current = null;
    setPending("");
    setLoading(false);
    emoteFlight.current = false;
    setEmotePending(false);
    setDisconnected(false);
    setNeedsSync(false);
    setError("");
    setEmoteOpen(false);
    roomRef.current = null;
    setRoom(null);
    if (local) setLocalMode(null);
    else
      setLobby((previous) =>
        previous ? { ...previous, room: null } : previous,
      );
    setNote("이 게임 방식은 지금 이용할 수 없습니다.");
  }, [modeUnavailable, local]);
  const paused = local && (hidden || portrait || modeUnavailable || suspended);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const movingRef = useRef(moving);
  movingRef.current = moving;
  const currentToss = toss?.room.id === room?.id ? toss : null;
  const retainedThrow =
    currentToss &&
    room?.pendingThrow &&
    currentToss.room.turnUid === room.turnUid &&
    currentToss.room.turnDeadlineMs === room.turnDeadlineMs &&
    currentToss.sticks.every(
      (value, index) => value === room.pendingThrow?.sticks[index],
    );
  const throwKey = room?.pendingThrow
    ? room.lastEvent.kind === "throw"
      ? `${room.id}:${room.turnUid}:${room.lastEvent.atMs}`
      : retainedThrow
        ? currentToss.key
        : `${room.id}:${room.turnUid}:${room.turnDeadlineMs}:${room.pendingThrow.sticks.join("")}`
    : null;
  const settling = Boolean(
    (throwKey && throwKey !== settledThrow) ||
    (currentToss && currentToss.key !== settledThrow),
  );
  const settlingRef = useRef(settling);
  settlingRef.current = settling;
  const celebrating = Boolean(
    currentToss &&
    currentToss.key === landedThrow &&
    currentToss.key !== settledThrow,
  );
  useEffect(() => {
    if (!celebrating || paused) return;
    const timer = window.setTimeout(() => setSettledThrow(landedThrow), 750);
    return () => window.clearTimeout(timer);
  }, [celebrating, landedThrow, paused]);
  useEffect(() => {
    const changed = visualRoomId.current !== (room?.id || null);
    visualRoomId.current = room?.id || null;
    if (
      changed ||
      !room ||
      room.status === "waiting" ||
      room.status === "closed"
    ) {
      setToss(null);
      setSettledThrow(null);
      setLandedThrow(null);
      const remembered: Record<
        string,
        { label: string; value: number; atMs: number }
      > = {};
      for (const person of room?.players || [])
        if (
          person.lastThrow &&
          !(room?.pendingThrow && person.uid === room.turnUid)
        )
          remembered[person.uid] = person.lastThrow;
      setRevealedThrows(remembered);
    }
  }, [room?.id, room?.status]);
  useEffect(() => {
    if (!room || settling) return;
    setRevealedThrows((previous) => {
      const next = { ...previous };
      for (const person of room.players)
        if (person.lastThrow) next[person.uid] = person.lastThrow;
      return next;
    });
  }, [room?.id, room?.revision, settling]);
  useEffect(() => {
    if (moving) return;
    if (throwKey && room?.pendingThrow)
      setToss({
        key: throwKey,
        sticks: room.pendingThrow.sticks,
        power:
          room.players.find((person) => person.uid === room.turnUid)?.lastThrow
            ?.power ?? 0.65,
        room,
      });
  }, [throwKey, moving]);
  const acceptRoom = useCallback((next: YutRoom | null) => {
    const previous = roomRef.current;
    if (
      previous &&
      next &&
      previous.id === next.id &&
      (previous.syncRevision ?? previous.revision) >
        (next.syncRevision ?? next.revision)
    )
      return;
    const receivedAt = Date.now();
    if (next?.lastEvent)
      setServerOffset((offset) =>
        Math.max(offset, next.lastEvent.atMs - receivedAt),
      );
    if (
      next?.id !== previous?.id ||
      next?.turnDeadlineMs !== previous?.turnDeadlineMs
    )
      phaseReceivedAt.current = receivedAt;
    roomRef.current = next;
    setRoom(next);
  }, []);
  const recordServerTime = useCallback(
    (serverNowMs: number, sentAtMs: number) => {
      const receivedAtMs = Date.now(),
        latency = Math.max(0, receivedAtMs - sentAtMs);
      // The sample comes after server-side authorization, which can take most
      // of a slow round trip. Advancing it by half that trip can unlock input
      // before the server opens the phase or expire a player's turn early.
      // The server read its clock after the request left, so the offset is
      // at most serverNowMs - sentAtMs. A larger one means this device's clock
      // moved forward since it was measured: every turn would look over at
      // once, without a throw button, until a better sample came by chance.
      if (
        latency <= clockSample.current.latency ||
        receivedAtMs - clockSample.current.atMs > 60000 ||
        serverOffsetRef.current > serverNowMs - sentAtMs
      ) {
        clockSample.current = { latency, atMs: receivedAtMs };
        setServerOffset(serverNowMs - receivedAtMs);
      }
      setClock(receivedAtMs);
    },
    [],
  );

  const hasMatch = Boolean(room && room.status !== "waiting");
  useEffect(() => {
    const measure = () => {
      const compact = canvasWidth > canvasHeight && canvasHeight <= 560;
      // The board belongs to its frame. Page scrolling and browser chrome must
      // never change its scale while a player is choosing or moving a piece.
      const available =
        shellRef.current?.querySelector<HTMLElement>(".yut-game-content")
          ?.clientHeight || canvasHeight;
      const style = (selector: string) => {
        const node = shellRef.current?.querySelector(selector);
        return node ? getComputedStyle(node) : null;
      };
      const value = (input?: string) => parseFloat(input || "0") || 0;
      const contentStyle = style(".yut-game-content");
      const contentInsets =
        value(contentStyle?.paddingTop) + value(contentStyle?.paddingBottom);
      const shortStage = compact && available - contentInsets <= 360;
      shellRef.current?.toggleAttribute("data-short-stage", shortStage);
      const matchStyle = style(".yut-match"),
        boardStyle = style(".yut-isometric-board-wrap");
      shellRef.current?.style.setProperty(
        "--yut-emote-max-height",
        `${Math.max(44, available - contentInsets - (fullscreen ? 84 : 80))}px`,
      );
      const shellStyle = shellRef.current
        ? getComputedStyle(shellRef.current)
        : null;
      const overhead =
        value(matchStyle?.getPropertyValue("--yut-dock-height")) +
        value(matchStyle?.getPropertyValue("--yut-event-height")) +
        value(matchStyle?.paddingTop) +
        value(matchStyle?.paddingBottom) +
        contentInsets +
        value(boardStyle?.paddingTop) +
        value(shellStyle?.borderTopWidth) +
        value(shellStyle?.borderBottomWidth) +
        8;
      setBoardMaxWidth(
        Math.max(
          shortStage ? 160 : compact ? 260 : 320,
          (available - overhead - 6) * (compact ? 3 : 5 / 2),
        ),
      );
    };
    measure();
    const frame = window.requestAnimationFrame(measure);
    let frameWidth = shellRef.current?.clientWidth;
    const observer = new ResizeObserver(() => {
      const nextWidth = shellRef.current?.clientWidth;
      if (window.innerWidth <= 1023 && frameWidth === nextWidth) return;
      frameWidth = nextWidth;
      measure();
    });
    const frameNode = shellRef.current?.closest(".weplay-game-frame");
    if (frameNode) observer.observe(frameNode);
    const resize = () => {
      if (
        window.innerWidth <= 1023 &&
        window.innerWidth === viewport.current.width
      )
        return;
      viewport.current = {
        width: window.innerWidth,
        height: window.innerHeight,
      };
      setPortraitDevice(portraitViewport());
      setFullscreenSize(viewport.current);
      measure();
    };
    window.addEventListener("resize", resize);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [hasMatch, portrait, fullscreen, canvasWidth, canvasHeight]);
  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    const onFullscreen = () => {
      const active = document.fullscreenElement === shellRef.current;
      if (active) {
        viewport.current = {
          width: window.innerWidth,
          height: window.innerHeight,
        };
        setFullscreenSize(viewport.current);
      }
      setFullscreenMode(active ? "native" : null);
    };
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, []);
  useEffect(() => {
    if (!fullscreen) return;
    const release = acquirePageScrollLock();
    const previousFocus = document.activeElement as HTMLElement | null;
    if (fullscreenMode === "page")
      shellRef.current
        ?.querySelector<HTMLButtonElement>(".yut-floating-fullscreen")
        ?.focus();
    const escape = (event: KeyboardEvent) => {
      if (
        fullscreenMode !== "page" ||
        event.defaultPrevented ||
        shellRef.current?.querySelector("dialog[open]")
      )
        return;
      if (event.key === "Escape") {
        if (emotePanel.current?.querySelector(".yut-emote-menu")) return;
        setFullscreenMode(null);
      }
      if (event.key === "Tab") {
        const controls = Array.from(
          shellRef.current?.querySelectorAll<HTMLElement>(
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]',
          ) || [],
        ).filter(
          (node) => node.getClientRects().length && !node.closest("[inert]"),
        );
        const first = controls[0],
          last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", escape);
    return () => {
      release();
      document.removeEventListener("keydown", escape);
      if (fullscreenMode === "page") {
        const returnTo =
          shellRef.current?.querySelector<HTMLButtonElement>(
            ".yut-orientation-gate button",
          ) || previousFocus;
        if (returnTo?.isConnected) returnTo.focus();
      }
    };
  }, [fullscreen, fullscreenMode]);
  useEffect(() => {
    if (!local || room?.status !== "playing") {
      pauseStart.current = null;
      return;
    }
    if (paused) {
      pauseStart.current ??= Date.now();
      return;
    }
    if (pauseStart.current !== null) {
      const elapsed = Date.now() - pauseStart.current;
      pauseStart.current = null;
      const current = roomRef.current;
      if (current?.status === "playing") {
        const next = {
          ...current,
          phaseStartsAtMs: (current.phaseStartsAtMs || 0) + elapsed,
          turnDeadlineMs: current.turnDeadlineMs + elapsed,
        };
        roomRef.current = next;
        setRoom(next);
        setClock(Date.now());
      }
    }
  }, [paused, local, room?.status]);
  useEffect(() => {
    if (!emoteOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!emotePanel.current?.contains(event.target as Node))
        setEmoteOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setEmoteOpen(false);
        emoteButton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [emoteOpen]);
  const requestGameFullscreen = async () => {
    viewport.current = { width: window.innerWidth, height: window.innerHeight };
    setFullscreenSize(viewport.current);
    try {
      if (shellRef.current?.requestFullscreen) {
        await shellRef.current.requestFullscreen();
        return;
      }
    } catch {
      /* iPhone and restricted browsers use the same fixed game view below. */
    }
    setFullscreenMode("page");
  };
  const exitGameFullscreen = () => {
    if (document.fullscreenElement === shellRef.current)
      void document.exitFullscreen?.();
    else setFullscreenMode(null);
  };
  useEffect(() => {
    if (!suspended) return;
    setDialog(null);
    setStackChoice(null);
    setEmoteOpen(false);
    setSingleOpen(false);
    setFullscreenMode(null);
    if (document.fullscreenElement === shellRef.current)
      void document.exitFullscreen?.().catch(() => {});
  }, [suspended]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);
  useEffect(() => {
    const run = ++generation.current;
    const scope = identity;
    const retainedRoom =
      loadedIdentity.current === identity && retry > 0 ? roomRef.current : null;
    loadedIdentity.current = identity;
    roomEpoch.current++;
    roomRef.current = retainedRoom;
    if (recoveryCommand.current?.scope !== scope)
      recoveryCommand.current = null;
    if (!retainedRoom) clockSample.current = { latency: Infinity, atMs: 0 };
    pendingRef.current = null;
    setPending("");
    setMoving(false);
    setSelectedMove(null);
    autoSkipKey.current = "";
    setError("");
    setNote("");
    setDisconnected(false);
    if (!retainedRoom) {
      setRoom(null);
      setLobby(null);
      setToss(null);
      setSettledThrow(null);
      setLandedThrow(null);
      setRevealedThrows({});
    }
    setEmoteOpen(false);
    setSingleOpen(false);
    setEmoteError("");
    setEmotePending(false);
    emoteFlight.current = false;
    if (local) {
      setRoom(
        createYutPreview({
          mode: localMode || "preview",
          playerCount: singleCount,
          throwSeconds: localSettings.current.throwSeconds,
          moveSeconds: localSettings.current.moveSeconds,
          playerName: singlePlayerName,
        }),
      );
      setServerOffset(0);
      setClock(Date.now());
      setNeedsSync(false);
      setLoading(false);
      return;
    }
    if (!currentUser || !config?.year || !config?.semester) {
      setLoading(false);
      setError("로그인과 현재 학기 정보를 확인해 주세요.");
      return;
    }
    setLoading(true);
    const recovery = recoveryCommand.current;
    const readLobby = async () => {
      if (recovery) {
        // Only the explicit recovery button replays the exact uncertain request.
        // The server receipt prevents a second throw/join even after a lost reply.
        try {
          const sentAtMs = Date.now();
          const result = await withYutTimeout(
            commandYutRoom(config, recovery.data),
          );
          if (recoveryCommand.current === recovery)
            recoveryCommand.current = null;
          if (
            isTurnCommand(recovery.data.action) &&
            lobby &&
            retainedRoom &&
            result.room?.id === retainedRoom.id
          )
            return { data: { ...lobby, ...result }, sentAtMs };
        } catch (failure) {
          if (
            !uncertainYutFailure(failure) &&
            recoveryCommand.current === recovery
          )
            recoveryCommand.current = null;
          throw failure;
        }
      }
      if (
        !mounted.current ||
        generation.current !== run ||
        identityRef.current !== scope
      )
        return null;
      const sentAtMs = Date.now();
      const admission = admissionSnapshot.current;
      if (
        !admissionConsumed.current &&
        !recovery &&
        retry === 0 &&
        admission?.scope === accountScope &&
        sentAtMs - admission.receivedAtMs <= 10000
      ) {
        admissionConsumed.current = true;
        const elapsed = sentAtMs - admission.receivedAtMs;
        return {
          data: {
            ...admission.data,
            serverNowMs: admission.data.serverNowMs + elapsed,
          },
          sentAtMs: sentAtMs - (admission.receivedAtMs - admission.sentAtMs),
        };
      }
      admissionConsumed.current = true;
      return { data: await withYutTimeout(getYutLobby(config)), sentAtMs };
    };
    void readLobby()
      .then((response) => {
        if (
          !response ||
          !mounted.current ||
          generation.current !== run ||
          identityRef.current !== scope
        )
          return;
        const { data, sentAtMs } = response;
        setLobby(data);
        if (data.settings) {
          localSettings.current = normalizeYutSettings(data.settings);
          setSingleCount(data.settings.defaultPlayerCount);
        }
        recordServerTime(data.serverNowMs, sentAtMs);
        setDisconnected(false);
        setNeedsSync(false);
        setError("");
        acceptRoom(data.room);
        setRoomSubscription((value) => value + 1);
        if (!data.room && expiryCheckRoom.current)
          setNote(
            expiryCheckStatus.current === "playing"
              ? "5분 동안 아무도 윷을 던지거나 말을 옮기지 않아 판이 끝났습니다."
              : "방장이 5분 동안 활동하지 않아 방이 닫혔습니다.",
          );
        else if (!data.room && retainedRoom)
          setNote("방에서 나왔습니다. 새 방에 참가할 수 있습니다.");
        expiryCheckRoom.current = "";
      })
      .catch((failure) => {
        if (mounted.current && generation.current === run)
          setError(yutErrorMessage(failure));
      })
      .finally(() => {
        if (mounted.current && generation.current === run) setLoading(false);
      });
    return () => {
      generation.current++;
    };
    // Scope changes invalidate every pending response and room subscription.
  }, [identity, retry, acceptRoom, recordServerTime]);

  useEffect(() => {
    if (local || loading || suspended || !room?.id || !uid || !config) return;
    const scope = identity,
      id = room.id;
    const epoch = roomEpoch.current;
    let active = true;
    let serverConfirmed = false;
    return (() => {
      const unsubscribe = subscribeYutRoom(
        config,
        id,
        (next) => {
          if (
            !active ||
            identityRef.current !== scope ||
            roomEpoch.current !== epoch ||
            roomRef.current?.id !== id
          )
            return;
          const current = roomRef.current;
          if (
            next &&
            current &&
            (next.syncRevision ?? next.revision) <
              (current.syncRevision ?? current.revision)
          )
            return;
          if (
            next &&
            next.status !== "closed" &&
            next.participantUids.includes(uid)
          ) {
            acceptRoom(next);
            setDisconnected(false);
            membershipCheckRoom.current = null;
            // This server-confirmed revision makes the old turn request
            // impossible to apply again, even if its HTTP reply never arrives.
            const request = recoveryCommand.current?.data;
            if (
              request?.roomId === id &&
              isTurnCommand(request.action) &&
              request.expectedRevision !== undefined &&
              next.revision > request.expectedRevision
            ) {
              recoveryCommand.current = null;
              if (pendingRef.current === request) {
                pendingRef.current = null;
                setPending("");
              }
              setNeedsSync(false);
              setError("");
            }
          } else {
            roomEpoch.current++;
            recoveryCommand.current = null;
            roomRef.current = null;
            acceptRoom(null);
            // The server ended this room: nothing about it is left to confirm.
            setDisconnected(false);
            setNeedsSync(false);
            setError("");
            setNote(
              next && next.status !== "closed"
                ? "방에서 나왔습니다. 새 방에 참가할 수 있습니다."
                : "방이 닫혔습니다. 새 판을 열 수 있습니다.",
            );
          }
        },
        (failure) => {
          if (
            active &&
            identityRef.current === scope &&
            roomEpoch.current === epoch &&
            roomRef.current?.id === id
          ) {
            setDisconnected(true);
            setError(yutErrorMessage(failure));
            // Revoked membership terminates the Firestore listener without a
            // final room snapshot. Reconcile once through the authorized lobby.
            if (
              /permission-denied/.test(
                String((failure as { code?: string })?.code),
              ) &&
              membershipCheckRoom.current !== id
            ) {
              membershipCheckRoom.current = id;
              recoveryCommand.current = null;
              setRetry((value) => value + 1);
            }
          }
        },
        (connected) => {
          if (
            active &&
            identityRef.current === scope &&
            roomEpoch.current === epoch &&
            roomRef.current?.id === id
          ) {
            // A cached first snapshot is not a connection failure. Keep the
            // server-confirmed command result while Firestore connects.
            if (connected) {
              serverConfirmed = true;
              setDisconnected(false);
            } else if (serverConfirmed || !navigator.onLine) {
              setDisconnected(true);
            }
          }
        },
      );
      return () => {
        active = false;
        unsubscribe();
      };
    })();
  }, [
    room?.id,
    identity,
    roomSubscription,
    loading,
    suspended,
    local,
    uid,
    config?.year,
    config?.semester,
    acceptRoom,
  ]);

  useEffect(() => {
    if (!room || paused || hidden || suspended) return;
    setClock(Date.now());
    const timer = window.setInterval(() => setClock(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [room?.id, paused, hidden, suspended]);
  useEffect(() => {
    if (
      local ||
      !room ||
      (room.status !== "waiting" && room.status !== "playing")
    )
      return;
    // A started match closes five minutes after its last throw or move; the
    // server keeps expiresAtMs on that deadline.
    const deadline =
      room.status === "playing"
        ? room.expiresAtMs
        : Math.min(
            room.expiresAtMs,
            (room.hostActivityAtMs ?? room.createdAtMs) + YUT_WAITING_MS,
          );
    if (clock + serverOffset < deadline) return;
    const checkKey = `${room.id}:${deadline}`;
    if (
      expiryCheckRoom.current === room.id ||
      expiryChecked.current === checkKey
    )
      return;
    expiryChecked.current = checkKey;
    expiryCheckRoom.current = room.id;
    expiryCheckStatus.current = room.status;
    // Confirm with the server: a start accepted just before the deadline wins.
    setRetry((value) => value + 1);
  }, [local, room, clock, serverOffset]);
  useEffect(() => {
    if (
      !local ||
      room?.status !== "playing" ||
      room.turnUid === uid ||
      settling ||
      moving ||
      paused
    )
      return;
    const timer = window.setTimeout(
      () => {
        const current = roomRef.current;
        if (
          !current ||
          settlingRef.current ||
          pausedRef.current ||
          movingRef.current
        )
          return;
        try {
          const next = advanceYutPreviewBot(current);
          roomRef.current = next;
          setRoom(next);
        } catch (failure) {
          setError(yutErrorMessage(failure));
        }
      },
      Math.max(
        room.phase === "throw" ? 350 : 450,
        (room.phaseStartsAtMs || 0) - Date.now() + 30,
      ),
    );
    return () => window.clearTimeout(timer);
  }, [local, room, uid, settling, moving, paused]);

  // Measures the server clock again, at most once in five seconds. Only the
  // time is read; the room keeps coming from its subscription.
  const clockSyncAt = useRef(-Infinity);
  const syncServerClock = async () => {
    if (
      local ||
      !config ||
      !mounted.current ||
      performance.now() - clockSyncAt.current < 5000
    )
      return;
    clockSyncAt.current = performance.now();
    const scope = identityRef.current,
      sentAtMs = Date.now();
    try {
      const data = await withYutTimeout(getYutLobby(config));
      if (mounted.current && identityRef.current === scope)
        recordServerTime(data.serverNowMs, sentAtMs);
    } catch {
      /* The next answer from the server measures it again. */
    }
  };
  const command = async (
    action: YutCommand["action"],
    extra: Partial<YutCommand> = {},
    automatic = false,
  ) => {
    if (
      pendingRef.current ||
      suspended ||
      disconnected ||
      needsSync ||
      loading ||
      (modeUnavailable && !["leave", "close"].includes(action))
    )
      return;
    if (
      portal === "student" &&
      ["create", "join", "match"].includes(action) &&
      (lobby?.enabled !== true ||
        !settings.allowMultiplayer ||
        (action === "join" && !settings.allowPrivateRooms))
    )
      return;
    if ((portrait || hidden) && !["leave", "close"].includes(action)) return;
    if (
      (action === "throw" || action === "move") &&
      (settlingRef.current ||
        movingRef.current ||
        (roomRef.current?.phaseStartsAtMs || 0) >
          Date.now() + (local ? 0 : serverOffset))
    )
      return;
    if (
      ["throw", "move", "skip", "start"].includes(action) &&
      roomRef.current?.status === "finished"
    )
      return;
    music.start();
    setError("");
    setNote("");
    if (local) {
      try {
        if (action === "leave" || action === "close") {
          setLocalMode(null);
          return;
        }
        if (roomRef.current) {
          const next = previewYutCommand(roomRef.current, { action, ...extra });
          roomRef.current = next;
          setRoom(next);
          setClock(Date.now());
        }
      } catch (failure) {
        setError(yutErrorMessage(failure));
      }
      return;
    }
    const scope = identityRef.current,
      run = generation.current;
    const epoch = roomEpoch.current;
    const activeRoom = roomRef.current;
    const oldRoomId = activeRoom?.id;
    setPending(action);
    const data: YutCommand = {
      action,
      requestKey: requestKey(),
      ...(activeRoom
        ? { roomId: activeRoom.id, expectedRevision: activeRoom.revision }
        : {}),
      ...extra,
    };
    const recovery = { scope, data };
    pendingRef.current = data;
    recoveryCommand.current = recovery;
    let sentAtMs = Date.now();
    if (action === "move" && activeRoom && data.pieceId && data.route) {
      try {
        // The rules are deterministic, so the chosen move is drawn at once.
        // The server's room takes its place; a refusal or a lost reply
        // discards it. A move that would end the match waits for the server.
        const moved = moveYut(
          activeRoom,
          uid,
          data.pieceId,
          data.route,
          sentAtMs + serverOffset,
          data.stack ?? false,
        );
        if (moved.status === "playing")
          setShownMove({ request: data, room: moved });
      } catch {
        /* The server explains a move it does not accept. */
      }
    }
    // True once the room shows what another player did first.
    const movedOn = async () => {
      for (let waited = 0; waited < 2000; waited += 50) {
        if (
          !mounted.current ||
          pendingRef.current !== data ||
          generation.current !== run ||
          roomEpoch.current !== epoch ||
          roomRef.current?.id !== data.roomId
        )
          return false;
        if (roomRef.current!.revision > (data.expectedRevision ?? 0))
          return true;
        await new Promise((resolve) => window.setTimeout(resolve, 50));
      }
      return false;
    };
    const send = async () => {
      for (let attempt = 0; ; attempt++) {
        try {
          sentAtMs = Date.now();
          return await withYutTimeout(commandYutRoom(config, data));
        } catch (failure) {
          // Players often act in the same moment. The server wrote nothing for
          // the later one; the room it was refused for is already replaced.
          if (
            attempt > 4 ||
            !activeRoom ||
            !/aborted/.test(
              String((failure as { code?: string })?.code || ""),
            ) ||
            !(await movedOn())
          )
            throw failure;
          // Leaving and being ready mean the same in the newer room. Any other
          // action is chosen again from what the player now sees.
          if (
            action !== "leave" &&
            !(action === "ready" && roomRef.current?.status === "waiting")
          )
            return null;
          data.requestKey = requestKey();
          data.expectedRevision = roomRef.current?.revision;
        }
      }
    };
    try {
      const result = await send();
      if (!result) {
        if (recoveryCommand.current === recovery)
          recoveryCommand.current = null;
        return;
      }
      if (
        !mounted.current ||
        pendingRef.current !== data ||
        identityRef.current !== scope ||
        generation.current !== run ||
        roomEpoch.current !== epoch
      )
        return;
      if (oldRoomId && roomRef.current && roomRef.current.id !== oldRoomId)
        return;
      if (recoveryCommand.current === recovery) recoveryCommand.current = null;
      recordServerTime(result.serverNowMs, sentAtMs);
      setDisconnected(false);
      setError("");
      if (action === "leave" || action === "close") {
        roomEpoch.current++;
        roomRef.current = null;
      }
      acceptRoom(action === "leave" || action === "close" ? null : result.room);
      if (action === "leave" || action === "close") {
        const refreshedAtMs = Date.now();
        const refreshed = await withYutTimeout(getYutLobby(config));
        if (
          mounted.current &&
          identityRef.current === scope &&
          generation.current === run
        ) {
          setLobby(refreshed);
          recordServerTime(refreshed.serverNowMs, refreshedAtMs);
        }
      }
    } catch (failure) {
      if (pendingRef.current !== data) return;
      if (!uncertainYutFailure(failure) && recoveryCommand.current === recovery)
        recoveryCommand.current = null;
      const refused = /failed-precondition/.test(
        String((failure as { code?: string })?.code),
      );
      // A turn refused for its time (too early to throw, not yet over to
      // skip) means this device's clock ran ahead of the measured one. Measure
      // it again before this player's turns end without a throw button.
      if (refused && isTurnCommand(action)) void syncServerClock();
      if (automatic && refused) return;
      if (
        mounted.current &&
        identityRef.current === scope &&
        generation.current === run &&
        roomEpoch.current === epoch
      ) {
        const code = String((failure as { code?: string })?.code || "");
        if (activeRoom && /aborted/.test(code)) {
          // The room update has not come by itself: read the room once.
          setRetry((value) => value + 1);
          return;
        }
        setError(yutErrorMessage(failure));
        // A refused action is safe to try again from the subscribed room, and
        // a wrong code from the menu. Permission failures, uncertain writes and
        // a room that was not opened or left still require reconciliation.
        setNeedsSync(
          ["create", "match", "leave", "close"].includes(action) ||
            !(
              /failed-precondition|resource-exhausted/.test(code) ||
              (action === "join" && /not-found|invalid-argument/.test(code))
            ),
        );
      }
    } finally {
      setShownMove((shown) => (shown?.request === data ? null : shown));
      if (
        mounted.current &&
        pendingRef.current === data &&
        identityRef.current === scope &&
        generation.current === run
      ) {
        pendingRef.current = null;
        setPending("");
      }
    }
  };
  const player = room?.players.find((item) => item.uid === uid);
  // Legacy matches without rulesVersion keep V1 until they finish. A waiting
  // room upgrades on start, so lobby/waiting/preview instructions default to V2.
  const rulesVersion =
    room &&
    ["playing", "finished"].includes(room.status) &&
    room.rulesVersion !== 2
      ? 1
      : 2;
  const turn = room?.players.find((item) => item.uid === room.turnUid);
  const myTurn = room?.turnUid === uid;
  const moves = useMemo(
    () => (room ? getLegalYutMoves(room, uid) : []),
    [room, uid],
  );
  const serverClock = clock + (local ? 0 : serverOffset);
  // Give a late room update some of its delivery window back as play time.
  // Reserve the final second for the released input to reach the callable.
  const inputDeadline =
    room?.turnInputDeadlineMs &&
    room.phaseStartsAtMs &&
    room.turnInputDeadlineMs < room.turnDeadlineMs
      ? Math.min(
          room.turnDeadlineMs - 1000,
          room.turnInputDeadlineMs +
            Math.max(
              0,
              phaseReceivedAt.current + serverOffset - room.phaseStartsAtMs,
            ),
        )
      : room?.turnDeadlineMs || 0;
  const phaseDurationMs =
    (room?.phase === "move"
      ? (room.moveSeconds ?? 25)
      : (room?.throwSeconds ?? 5)) * 1000;
  const remainingMs = Math.max(
    0,
    Math.min(
      phaseDurationMs,
      inputDeadline - Math.max(room?.phaseStartsAtMs || 0, serverClock),
    ),
  );
  const seconds = Math.ceil(remainingMs / 1000);
  const busy =
    Boolean(pending) ||
    disconnected ||
    needsSync ||
    loading ||
    modeUnavailable ||
    suspended;
  const phaseWaiting = Boolean(
    room && serverClock < (room.phaseStartsAtMs || 0),
  );
  const finishing = Boolean(
    room?.status === "finished" &&
    (moving ||
      (room.lastEvent.move &&
        serverClock < room.lastEvent.atMs + YUT_MOVE_ANIMATION_MS)),
  );
  // The throw and its result own the middle of the screen until a move follows.
  const tossVisible =
    room?.status !== "finished" || settling || Boolean(finishing);
  const thrown = currentToss?.room.pendingThrow;
  // The back-do word has its own brush file: fetch it once it can be needed.
  const backReady = Boolean(
    room?.players.some((person) => canThrowYutBack(room, person.uid)),
  );
  useEffect(() => {
    if (backReady)
      void document.fonts?.load('96px "Yut Back"', "빽도!").catch(() => {});
  }, [backReady]);
  const applauded = useRef(new Set<string>());
  useEffect(() => {
    if (!room || room.status !== "finished" || !room.winnerUid || finishing)
      return;
    const key = `${room.id}:${room.winnerUid}`;
    if (applauded.current.has(key)) return;
    applauded.current.add(key);
    if (!local) invalidateWeplayRanking("joseon-yut");
    if (!hidden && !portrait) sounds.applause();
  }, [
    room?.id,
    room?.status,
    room?.winnerUid,
    finishing,
    hidden,
    portrait,
    sounds.applause,
  ]);
  useEffect(() => {
    if (
      !room ||
      room.status !== "playing" ||
      room.phase !== "throw" ||
      seconds > 0 ||
      busy ||
      settling ||
      moving ||
      paused ||
      hidden ||
      portrait
    )
      return;
    const position = room.players.findIndex((person) => person.uid === uid);
    const fallbackDelay =
      local || room.turnUid === uid
        ? local
          ? 0
          : 250
        : room.hostUid === uid
          ? 1800
          : 3000 + Math.max(0, position) * 750;
    if (serverClock < room.turnDeadlineMs + fallbackDelay) return;
    const key = `${room.id}:${room.turnUid}:${room.turnDeadlineMs}:${room.revision}`;
    if (autoSkipKey.current === key) return;
    autoSkipKey.current = key;
    void command("skip", {}, true);
  }, [
    room?.id,
    room?.revision,
    seconds,
    serverClock,
    busy,
    settling,
    moving,
    paused,
    hidden,
    portrait,
  ]);
  // The sender's bubble, if the server has not yet sent back that request.
  const ownSent =
    sentEmote &&
    sentEmote.roomId === room?.id &&
    room?.emotes?.[uid]?.id !== sentEmote.id &&
    sentEmote.atMs > (room?.emotes?.[uid]?.atMs || 0)
      ? sentEmote
      : null;
  const emoteCooldown = Math.max(
    0,
    Math.ceil(
      ((ownSent?.atMs || room?.emotes?.[uid]?.atMs || 0) +
        YUT_EMOTE_COOLDOWN_MS -
        serverClock) /
        1000,
    ),
  );
  const sendEmote = async (kind: YutEmoteKind) => {
    if (
      !room ||
      emoteFlight.current ||
      emoteCooldown ||
      portrait ||
      hidden ||
      suspended
    )
      return;
    const scope = identityRef.current,
      id = room.id;
    const run = generation.current;
    const key = requestKey();
    emoteFlight.current = true;
    setEmotePending(true);
    setEmoteError("");
    // Close the menu and show the bubble right away; the server confirms it.
    setEmoteOpen(false);
    if (!local)
      setSentEmote({
        id: key,
        roomId: id,
        kind,
        atMs: Date.now() + serverOffset,
      });
    try {
      if (local) {
        const current = roomRef.current;
        if (current) {
          const next = addYutEmote(current, uid, kind, key, Date.now());
          roomRef.current = next;
          setRoom(next);
          setClock(Date.now());
        }
      } else {
        const sentAtMs = Date.now();
        const result = await withYutTimeout(
          commandYutRoom(config, {
            action: "emote",
            kind,
            roomId: id,
            requestKey: key,
          }),
        );
        if (
          !mounted.current ||
          identityRef.current !== scope ||
          generation.current !== run ||
          roomRef.current?.id !== id
        )
          return;
        recordServerTime(result.serverNowMs, sentAtMs);
        acceptRoom(result.room);
      }
    } catch (failure) {
      if (
        mounted.current &&
        identityRef.current === scope &&
        generation.current === run &&
        roomRef.current?.id === id
      ) {
        // The bubble was never delivered: take it back and say why.
        setSentEmote((value) => (value?.id === key ? null : value));
        setEmoteError(yutErrorMessage(failure));
        setEmoteOpen(true);
      }
    } finally {
      if (
        mounted.current &&
        identityRef.current === scope &&
        generation.current === run
      ) {
        emoteFlight.current = false;
        setEmotePending(false);
      }
    }
  };
  const emoteBubble = (playerUid: string) => {
    const emote = (playerUid === uid && ownSent) || room?.emotes?.[playerUid];
    if (
      !emote ||
      serverClock >= emote.atMs + YUT_EMOTE_VISIBLE_MS ||
      !EMOTES[emote.kind]
    )
      return null;
    return (
      <span
        key={emote.id}
        className="yut-emote-bubble"
        role="status"
        data-emote-kind={emote.kind}
      >
        <span aria-hidden="true">{EMOTES[emote.kind].symbol}</span>
        {EMOTES[emote.kind].label}
      </span>
    );
  };
  const displayRoom =
    settling && currentToss && (!throwKey || currentToss.key === throwKey)
      ? currentToss.room
      : room;
  // Only while the confirmed room is still the one the move started from.
  const shownRoom =
    shownMove &&
    room &&
    shownMove.room.id === room.id &&
    shownMove.room.revision === room.revision + 1
      ? shownMove.room
      : null;
  const resultVisible = !settling && pending !== "throw";
  const primaryAction =
    room?.status === "finished"
      ? "again"
      : seconds === 0
        ? room && serverClock >= room.turnDeadlineMs
          ? "skip"
          : null
        : myTurn && room?.phase === "throw"
          ? "throw"
          : null;
  // The set of whoever throws: fixed per player by the server at the start. A
  // match played alone has no server, so it reads the player's saved avatar.
  const thrower = pending === "throw" ? uid : currentToss?.room.turnUid;
  const tossSkin =
    local && thrower === YUT_PREVIEW_UID
      ? readYutStick(savedAvatarYut(userData))
      : currentToss?.room.players.find((person) => person.uid === thrower)
          ?.yutStick ||
        room?.players.find((person) => person.uid === thrower)?.yutStick;
  const completeToss = useCallback(() => {
    if (toss) {
      setLandedThrow(toss.key);
      const result = toss.room.pendingThrow;
      if (result && toss.room.turnUid)
        setRevealedThrows((previous) => ({
          ...previous,
          [toss.room.turnUid!]: { ...result, atMs: toss.room.lastEvent.atMs },
        }));
    }
  }, [toss]);
  const moveSelectionKey =
    room?.phase === "move" && myTurn && room.pendingThrow
      ? `${accountScope}:${room.id}:${uid}:${room.phaseStartsAtMs}:${room.pendingThrow.value}`
      : "";
  const selectPiece = useCallback(
    (pieceId: string) => {
      setSelectedPiece(pieceId);
      setPieceSelectionKey(moveSelectionKey);
      setSelectedMove(null);
      setStackChoice(null);
    },
    [moveSelectionKey],
  );
  useEffect(() => {
    if (pieceSelectionKey === moveSelectionKey) return;
    const available =
      player?.pieces.filter((piece) =>
        moves.some((move) => move.pieceId === piece.id),
      ) || [];
    const outside = available.filter((piece) => piece.node !== "home");
    const together =
      outside.length > 1 &&
      outside.every(
        (piece) =>
          piece.node === outside[0].node &&
          (rulesVersion === 1 ||
            (piece.stackId && piece.stackId === outside[0].stackId)),
      );
    selectPiece(
      outside.length > 1 && !together
        ? ""
        : outside[0]?.id || available[0]?.id || "",
    );
  }, [
    moveSelectionKey,
    pieceSelectionKey,
    player,
    moves,
    rulesVersion,
    selectPiece,
  ]);
  const movePiece = (move: YutMove) => {
    if (move.pieceId === selectedPiece) setSelectedMove(move);
  };
  useEffect(() => {
    setSelectedMove(null);
    setStackChoice(null);
  }, [moveSelectionKey, selectedPiece]);
  useEffect(() => {
    if (seconds === 0 || portrait || hidden || busy) setStackChoice(null);
  }, [seconds, portrait, hidden, busy]);
  const confirmMove = (move: YutMove, stack?: boolean) => {
    const current = roomRef.current;
    if (
      !current ||
      move.pieceId !== selectedPiece ||
      current.status !== "playing" ||
      current.turnUid !== uid ||
      busy ||
      seconds === 0
    )
      return;
    const legal = getLegalYutMoves(current, uid).find(
      (candidate) =>
        candidate.pieceId === move.pieceId &&
        candidate.route === move.route &&
        candidate.targetNode === move.targetNode,
    );
    if (!legal) return;
    if (legal.canStack && stack === undefined) {
      setStackChoice({
        move: legal,
        roomId: current.id,
        revision: current.revision,
      });
      return;
    }
    setStackChoice(null);
    void command("move", {
      pieceId: legal.pieceId,
      route: legal.route,
      ...(stack !== undefined ? { stack } : {}),
    });
  };
  const autoFinishAttempt = useRef("");
  useEffect(() => {
    if (
      !moveSelectionKey ||
      pieceSelectionKey !== moveSelectionKey ||
      !selectedPiece ||
      !resultVisible ||
      settling ||
      moving ||
      phaseWaiting ||
      busy ||
      seconds === 0 ||
      portrait ||
      hidden ||
      dialog ||
      stackChoice
    )
      return;
    const finish = moves.find(
      (move) => move.pieceId === selectedPiece && move.targetNode === "finish",
    );
    if (!finish) return;
    const key = `${moveSelectionKey}:${selectedPiece}`;
    if (autoFinishAttempt.current === key) return;
    autoFinishAttempt.current = key;
    setSelectedMove(finish);
    confirmMove(finish);
  }, [
    moveSelectionKey,
    pieceSelectionKey,
    selectedPiece,
    resultVisible,
    settling,
    moving,
    phaseWaiting,
    busy,
    seconds,
    portrait,
    hidden,
    dialog,
    stackChoice,
    moves,
  ]);
  const beginLocal = (mode: YutLocalMode) => {
    if (suspended) return;
    music.start();
    if (
      !portrait &&
      (portal === "teacher" || (lobby?.enabled === true && settings.allowSolo))
    ) {
      localSettings.current = settings;
      localPlayerName.current = {
        scope: accountScope,
        name: portal === "student" ? lobby?.playerName : undefined,
      };
      setSingleOpen(false);
      setLocalMode(mode);
    }
  };
  useEffect(() => {
    // Nothing is left to leave once the room is gone.
    if (!room) setDialog((open) => (open === "leave" ? null : open));
  }, [room?.id]);
  const back = () => {
    if (room) setDialog("leave");
    else {
      exitGameFullscreen();
      onBack();
    }
  };

  return (
    <section
      ref={shellRef}
      className={`yut-game ${room ? "yut-game--in-room" : ""} ${room && room.status !== "waiting" && !portrait ? "yut-game--match" : ""} ${fullscreen ? "yut-game--fullscreen" : ""} ${rotatedFullscreen ? "yut-game--rotated-fullscreen" : ""}`}
      style={
        {
          "--yut-board-max-width": `${boardMaxWidth}px`,
          "--yut-fullscreen-height": `${fullscreenSize.height}px`,
          "--yut-canvas-width": `${canvasWidth}px`,
          "--yut-canvas-height": `${canvasHeight}px`,
        } as React.CSSProperties
      }
      data-floating-launcher-obstacle={fullscreen || undefined}
      aria-label="마우저구 윷놀이"
      data-motion-paused={hidden || portrait}
      onPointerDownCapture={sounds.unlock}
      onKeyDownCapture={sounds.unlock}
    >
      <div
        className="yut-game-content"
        {...(initialLoading ? { inert: "" } : {})}
      >
        <div
          className="yut-floating-controls"
          role="group"
          aria-label="게임 도구"
        >
          {room && !portrait && (
            <div className="yut-emote-control" ref={emotePanel}>
              <button
                ref={emoteButton}
                type="button"
                className="yut-icon-button"
                aria-label="감정표현"
                title="감정표현"
                aria-expanded={emoteOpen}
                aria-controls="yut-emote-menu"
                onClick={() => {
                  setEmoteOpen((value) => !value);
                  setEmoteError("");
                }}
              >
                <YutIcon name="emote" />
              </button>
              {emoteOpen && (
                <div
                  className="yut-emote-menu"
                  id="yut-emote-menu"
                  role="group"
                  aria-label="감정표현 선택"
                >
                  <div className="yut-emote-options">
                    {(Object.keys(EMOTES) as YutEmoteKind[]).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        disabled={emotePending || emoteCooldown > 0}
                        onClick={() => void sendEmote(kind)}
                        aria-label={EMOTES[kind].label}
                      >
                        <span aria-hidden="true">{EMOTES[kind].symbol}</span>
                        <span>{EMOTES[kind].label}</span>
                      </button>
                    ))}
                  </div>
                  {emoteCooldown > 0 && (
                    <p role="status">
                      {emoteCooldown}초 뒤 다시 보낼 수 있습니다.
                    </p>
                  )}
                  {emoteError && <p role="alert">{emoteError}</p>}
                </div>
              )}
            </div>
          )}
          {room && (
            <button
              type="button"
              className="yut-icon-button"
              aria-label="방 나가기"
              title="방 나가기"
              onClick={back}
              disabled={Boolean(pending)}
            >
              <YutIcon name="back" />
            </button>
          )}
          {/* Like every Weplay game, the sound keeps the top-right corner,
              windowed or fullscreen, with the rules just left of it. */}
          <button
            type="button"
            className="yut-icon-button"
            aria-label="게임 규칙 보기"
            title="게임 규칙"
            onClick={() => setDialog("rules")}
          >
            <YutIcon name="info" />
          </button>
          <button
            type="button"
            className="yut-icon-button"
            aria-label={
              music.failed
                ? "음악 재시도"
                : music.enabled
                  ? "소리 끄기"
                  : "소리 켜기"
            }
            title={
              music.failed
                ? "음악 재시도"
                : music.enabled
                  ? "소리 끄기"
                  : "소리 켜기"
            }
            aria-pressed={music.enabled}
            data-weplay-sound
            onClick={music.toggle}
          >
            <YutIcon name={music.enabled ? "sound" : "muted"} />
          </button>
        </div>
        {(error || note || disconnected || needsSync) && (
          <div
            className={`yut-message ${error || disconnected || needsSync ? "is-error" : ""}`}
            role={error || disconnected || needsSync ? "alert" : "status"}
          >
            <span>{error || note || "방 상태를 다시 확인해 주세요."}</span>
            {!local && (error || disconnected || needsSync) && (
              <button
                type="button"
                className="yut-button"
                onClick={() => setRetry((value) => value + 1)}
                disabled={Boolean(pending) || loading}
              >
                방 상태 다시 확인
              </button>
            )}
            {!disconnected && !needsSync && (
              <button
                type="button"
                className="yut-icon-button"
                aria-label="알림 닫기"
                onClick={() => {
                  setError("");
                  setNote("");
                }}
              >
                ×
              </button>
            )}
          </div>
        )}
        {portrait ? (
          <div className="yut-orientation-gate" role="status">
            <YutOrientationGuide />
            <h1>마우저구 윷놀이</h1>
            <p>가로로 돌리거나 전체 화면으로 시작하세요.</p>
            <button
              className="yut-button yut-button--primary"
              type="button"
              onClick={() => void requestGameFullscreen()}
            >
              전체 화면으로 열기
            </button>
            {room?.status === "playing" && !local && (
              <p className="yut-orientation-notice">
                온라인 판의 차례 시간은 계속 흐릅니다.
              </p>
            )}
          </div>
        ) : !room ? (
          <div className="yut-entry">
            <YutEntryScene />
            <div className="yut-entry-title">
              <h1>
                마우저구<span>윷놀이</span>
              </h1>
            </div>
            <div className="yut-entry-menu">
              <button
                type="button"
                className={`yut-button ${singleOpen ? "" : "yut-button--primary"} yut-wide yut-single-start yut-single-toggle`}
                aria-expanded={singleOpen}
                aria-controls="yut-single-options"
                onClick={() => setSingleOpen((value) => !value)}
                disabled={
                  Boolean(pending) ||
                  loading ||
                  (portal === "student" &&
                    (lobby?.enabled !== true || !settings.allowSolo))
                }
              >
                혼자서 시작 <YutIcon name="arrow" />
              </button>
              {singleOpen && (
                <div className="yut-single-options" id="yut-single-options">
                  <fieldset className="yut-single-count">
                    <legend>나를 포함한 참가 인원</legend>
                    {([2, 3, 4] as const).map((count) => (
                      <button
                        key={count}
                        type="button"
                        className={singleCount === count ? "is-selected" : ""}
                        aria-label={`${count}명`}
                        aria-pressed={singleCount === count}
                        onClick={() => setSingleCount(count)}
                        disabled={Boolean(pending) || loading}
                      >
                        {count}명
                      </button>
                    ))}
                  </fieldset>
                  <button
                    type="button"
                    className="yut-button yut-button--primary yut-single-confirm"
                    onClick={() => beginLocal("single")}
                    disabled={
                      Boolean(pending) ||
                      loading ||
                      (portal === "student" &&
                        (lobby?.enabled !== true || !settings.allowSolo))
                    }
                  >
                    싱글 시작
                  </button>
                </div>
              )}
              {loading ? (
                <p className="yut-loading" role="status">
                  윷판을 준비하고 있습니다.
                </p>
              ) : (
                <>
                  <button
                    type="button"
                    className="yut-button yut-wide"
                    disabled={
                      busy ||
                      !lobby ||
                      !settings.allowMultiplayer ||
                      (portal === "student" && !lobby.enabled)
                    }
                    onClick={() =>
                      void command("match", {
                        maxPlayers: settings.defaultPlayerCount,
                      })
                    }
                  >
                    {pending === "match" ? "친구를 찾는 중…" : "여럿이서 시작"}
                    <YutIcon name="arrow" />
                  </button>
                  <button
                    type="button"
                    className="yut-button yut-wide yut-create-start"
                    disabled={
                      busy ||
                      !lobby ||
                      !settings.allowMultiplayer ||
                      (portal === "student" && !lobby.enabled)
                    }
                    onClick={() => setDialog("create")}
                  >
                    새 판 만들기
                    <YutIcon name="arrow" />
                  </button>
                  <form
                    className="yut-join"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (
                        code.trim() &&
                        settings.allowMultiplayer &&
                        settings.allowPrivateRooms &&
                        remainingPrivate !== 0
                      )
                        void command("join", {
                          code: code.trim().toUpperCase(),
                        });
                    }}
                  >
                    <label className="yut-label" htmlFor="yut-room-code">
                      비밀방 코드
                    </label>
                    <div>
                      <input
                        id="yut-room-code"
                        value={code}
                        onChange={(event) =>
                          setCode(
                            event.target.value
                              .normalize("NFKC")
                              .replace(/[^a-zA-Z0-9]/g, "")
                              .slice(0, 6)
                              .toUpperCase(),
                          )
                        }
                        placeholder="6자리 코드"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={6}
                        disabled={busy}
                      />
                      <button
                        className="yut-button"
                        type="submit"
                        disabled={
                          busy ||
                          !lobby ||
                          code.length !== 6 ||
                          !settings.allowMultiplayer ||
                          !settings.allowPrivateRooms ||
                          remainingPrivate === 0 ||
                          (portal === "student" && !lobby.enabled)
                        }
                      >
                        {pending === "join" ? "입장 중" : "들어가기"}
                      </button>
                    </div>
                  </form>
                  {remainingPrivate !== null && (
                    <p className="yut-private-quota">
                      오늘 비밀방 참가 {remainingPrivate}/
                      {YUT_PRIVATE_DAILY_LIMIT}회 남음
                    </p>
                  )}
                  {cast.piece && (
                    <fieldset className="yut-single-count yut-piece-style">
                      <legend>내 말</legend>
                      {(["avatar", "classic"] as const).map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          className={cast.piece === choice ? "is-selected" : ""}
                          aria-pressed={cast.piece === choice}
                          disabled={busy || pieceSaving}
                          onClick={() => choosePiece(choice)}
                        >
                          {choice === "avatar" ? "내 아바타" : "동물 말"}
                        </button>
                      ))}
                    </fieldset>
                  )}
                </>
              )}
              {portal === "teacher" && (
                <button
                  type="button"
                  className="yut-practice"
                  onClick={() => beginLocal("preview")}
                  disabled={Boolean(pending) || loading}
                >
                  대기실부터 체험하기
                  <YutIcon name="arrow" />
                </button>
              )}
            </div>
          </div>
        ) : room.status === "waiting" ? (
          <div className="yut-waiting">
            <div className="yut-waiting-heading">
              <div>
                <span className="yut-eyebrow">
                  {local ? "체험 · 기록 미반영" : room.classLabel}
                </span>
                <h1>한 판의 인연</h1>
              </div>
              <div className="yut-room-code">
                {local ? (
                  <span>컴퓨터와 연습</span>
                ) : room.visibility === "public" ? (
                  <span>공개방 · 빠른 참가</span>
                ) : (
                  <>
                    <span>방 코드</span>
                    <strong>{room.code}</strong>
                    <button
                      type="button"
                      className="yut-icon-button"
                      aria-label="방 코드 복사"
                      title="방 코드 복사"
                      onClick={() => {
                        void navigator.clipboard?.writeText(room.code).then(
                          () => setNote("방 코드를 복사했습니다."),
                          () => setNote(`방 코드: ${room.code}`),
                        );
                      }}
                    >
                      <YutIcon name="copy" />
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="yut-waiting-footer">
              <span>
                {room.players.length}/{4 - (room.blockedSeats?.length || 0)}명
              </span>
              {room.hostUid === uid ? (
                <button
                  className="yut-button yut-button--primary"
                  type="button"
                  onClick={() => void command("start")}
                  disabled={
                    busy ||
                    room.players.length < 2 ||
                    room.players.some((person) => !person.ready)
                  }
                >
                  {pending === "start" ? "시작하는 중…" : "게임 시작"}
                  <YutIcon name="arrow" />
                </button>
              ) : (
                <button
                  className={`yut-button ${player?.ready ? "" : "yut-button--primary"}`}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void command("ready", { ready: !player?.ready })
                  }
                >
                  {player?.ready ? "준비 취소" : "준비 완료"}
                </button>
              )}
            </div>
            <div className="yut-waiting-seats">
              {[0, 1, 2, 3].map((index) => {
                const person = room.players.find(
                  (person) => YUT_ROLES.indexOf(person.role) === index,
                );
                const nameParts = person?.name.match(/^(.*?)\s*\(([^()]+)\)$/);
                const blocked = room.blockedSeats?.includes(index) || false;
                const canChange = room.hostUid === uid && !local;
                return (
                  <div
                    key={index}
                    className={`yut-seat ${person ? "is-filled" : ""} ${blocked ? "is-blocked" : ""}`}
                  >
                    {person ? (
                      <>
                        <span className="yut-seat-job">
                          {PROFESSIONS[person.role].clan}
                        </span>
                        <div className="yut-avatar">
                          {emoteBubble(person.uid)}
                          {avatarLoading(person.uid) ? (
                            <YutThrowLoading />
                          ) : (
                            <YutSprite
                              role={person.role}
                              motionKey={person.uid}
                              avatar={avatars[person.uid]}
                            />
                          )}
                        </div>
                        <strong className="yut-seat-name" title={person.name}>
                          <span>
                            {nameParts ? nameParts[1] : person.name}
                            {person.uid === uid && person.name !== "나" && (
                              <span className="yut-me">나</span>
                            )}
                          </span>
                          {nameParts && (
                            <span className="yut-seat-class">
                              {nameParts[2]}
                            </span>
                          )}
                        </strong>
                        <span
                          className={`yut-seat-status ${person.ready ? "is-ready" : ""}`}
                        >
                          {person.uid === room.hostUid
                            ? "방장"
                            : person.ready
                              ? "준비 완료"
                              : "준비 중"}
                        </span>
                        {canChange && person.uid !== uid && !person.ready && (
                          <button
                            type="button"
                            className="yut-seat-kick"
                            aria-label={`${person.name} 강퇴`}
                            disabled={busy}
                            onClick={() =>
                              void command("kick", { targetUid: person.uid })
                            }
                          >
                            강퇴
                          </button>
                        )}
                      </>
                    ) : canChange ? (
                      <button
                        type="button"
                        className="yut-seat-toggle"
                        aria-label={`${index + 1}번 자리 ${blocked ? "열기" : "막기"}`}
                        aria-pressed={blocked}
                        disabled={
                          busy ||
                          (!blocked && (room.blockedSeats?.length || 0) >= 2)
                        }
                        onClick={() =>
                          void command("seat", {
                            seat: index,
                            blocked: !blocked,
                          })
                        }
                      >
                        <span className="yut-empty-seat" aria-hidden="true">
                          {blocked ? "×" : "+"}
                        </span>
                        <strong>
                          {blocked ? "막힌 자리" : "기다리는 자리"}
                        </strong>
                        <span>{blocked ? "눌러서 열기" : "눌러서 막기"}</span>
                      </button>
                    ) : (
                      <>
                        <div className="yut-empty-seat" aria-hidden="true">
                          {blocked ? "×" : "—"}
                        </div>
                        <span>{blocked ? "막힌 자리" : "기다리는 자리"}</span>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="yut-match">
            <div
              className={`yut-match-stage ${settling || pending === "throw" ? "is-tossing" : ""}`}
            >
              <div className="yut-players" aria-label="참가자 현황">
                {(displayRoom || room).players.map((person, index) => {
                  const seat =
                    (displayRoom || room).players.length === 2
                      ? index + 2
                      : YUT_ROLES.indexOf(person.role);
                  const activeTurn =
                    displayRoom?.turnUid === person.uid &&
                    room.status !== "finished";
                  const last = revealedThrows[person.uid];
                  const nameParts = person.name.match(/^(.*?)\s*\(([^()]+)\)$/);
                  const finished = person.pieces.filter(
                    (piece) => piece.node === "finish",
                  ).length;
                  const state = !person.active
                    ? "left"
                    : room.status === "finished"
                      ? person.uid === room.winnerUid
                        ? "win"
                        : "done"
                      : activeTurn
                        ? person.uid === uid
                          ? "mine"
                          : "turn"
                        : "wait";
                  return (
                    <div
                      className={`yut-player yut-player--seat-${seat} ${activeTurn ? "is-turn" : ""} ${!person.active ? "is-left" : ""}`}
                      key={person.uid}
                      data-role={person.role}
                      data-state={state}
                    >
                      <div className="yut-avatar">
                        {emoteBubble(person.uid)}
                        <YutPortrait
                          role={person.role}
                          avatar={avatars[person.uid]}
                          loading={avatarLoading(person.uid)}
                          pose={
                            room.status === "finished" &&
                            room.winnerUid === person.uid
                              ? "win"
                              : room.status === "finished"
                                ? "lose"
                                : activeTurn
                                  ? settling
                                    ? "throw"
                                    : "turn"
                                  : "idle"
                          }
                        />
                      </div>
                      <div className="yut-player-details">
                        <strong title={person.name}>
                          <span className="yut-player-name">
                            {nameParts ? nameParts[1] : person.name}
                            {person.uid === uid && person.name !== "나" && (
                              <span className="yut-me">나</span>
                            )}
                          </span>
                          {nameParts && (
                            <span className="yut-player-class">
                              {nameParts[2]}
                            </span>
                          )}
                        </strong>
                        <span className="yut-player-meta">
                          <span className="yut-player-clan">
                            {PROFESSIONS[person.role].clan}
                          </span>
                          <span
                            className="yut-player-pieces"
                            role="img"
                            aria-label={`완주 ${finished}/${person.pieces.length}`}
                          >
                            {person.pieces.map((piece) => (
                              <i
                                key={piece.id}
                                data-done={piece.node === "finish" || undefined}
                              />
                            ))}
                          </span>
                          <span className="yut-player-done" aria-hidden="true">
                            {finished}/{person.pieces.length}
                          </span>
                        </span>
                        <span className="yut-player-status" data-state={state}>
                          {PLAYER_STATE_TEXT[state]}
                        </span>
                      </div>
                      {last && (
                        <span
                          className="yut-player-last"
                          data-result={last.value}
                          aria-label={`마지막 윷 결과 ${last.label}`}
                        >
                          {last.label}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="yut-board-area">
                <YutBoard
                  room={shownRoom || displayRoom || room}
                  avatars={avatars}
                  uid={uid}
                  selectedPiece={shownRoom ? "" : selectedPiece}
                  onSelectPiece={selectPiece}
                  moves={moves}
                  onMove={movePiece}
                  selectedMove={selectedMove}
                  onMotionChange={setMoving}
                  onStep={sounds.step}
                  disabled={
                    room.status !== "playing" ||
                    busy ||
                    settling ||
                    moving ||
                    phaseWaiting ||
                    seconds === 0
                  }
                  revealMoves={
                    room.status === "playing" &&
                    resultVisible &&
                    !moving &&
                    !phaseWaiting &&
                    !shownRoom
                  }
                >
                  {!tossVisible && (
                    <YutVictory
                      room={room}
                      avatars={avatars}
                      uid={uid}
                      local={local}
                      busy={busy}
                      onClaim={() => void command("claimReward")}
                    />
                  )}
                </YutBoard>
                {primaryAction === "throw" && (
                  <div
                    className="yut-throw-overlay"
                    hidden={busy || settling || moving || phaseWaiting}
                  >
                    <YutPowerThrow
                      key={`${room.id}:${uid}:${room.phaseStartsAtMs}`}
                      rulesVersion={rulesVersion}
                      boostsUsed={player?.boostsUsed}
                      effects={player?.avatarEffects}
                      disabled={
                        busy ||
                        settling ||
                        moving ||
                        phaseWaiting ||
                        portrait ||
                        hidden ||
                        Boolean(dialog)
                      }
                      onThrow={(power, boost) => {
                        setThrowPower(power);
                        void command(
                          "throw",
                          boost ? { power, boost } : { power },
                        );
                      }}
                    />
                  </div>
                )}
              </div>
              <div
                className="yut-action-dock"
                aria-hidden={settling || pending === "throw" || undefined}
              >
                <div className="yut-action-status">
                  <div className="yut-throw-result" role="status">
                    {settling || pending === "throw" ? (
                      <span>
                        {throwDelayed
                          ? "응답 기다리는 중"
                          : celebrating
                            ? "윷 결과를 확인하세요"
                            : "윷을 던지는 중"}
                      </span>
                    ) : room.pendingThrow ? (
                      <>
                        <strong data-result={room.pendingThrow.value}>
                          {room.pendingThrow.label}
                        </strong>
                        <span>
                          {yutStepText(room.pendingThrow.value)}
                          {room.pendingThrow.value >= 4 && " · 한 번 더"}
                        </span>
                      </>
                    ) : room.status === "finished" ? (
                      <span>한 판, 잘 놀았습니다.</span>
                    ) : !myTurn ? (
                      <span>{turn?.name || "친구"} 님의 차례</span>
                    ) : null}
                  </div>
                  {room.status === "playing" &&
                    !settling &&
                    !moving &&
                    !phaseWaiting &&
                    !busy && (
                      <YutTurnGauge
                        remainingMs={remainingMs}
                        totalMs={phaseDurationMs}
                        phase={room.phase}
                      />
                    )}
                  {room.status === "playing" &&
                    myTurn &&
                    room.phase === "move" &&
                    resultVisible && (
                      <span className="yut-move-hint" aria-live="polite">
                        {selectedMove
                          ? `${yutNodeLabel(selectedMove.targetNode)}까지`
                          : selectedPiece
                            ? "빛나는 발판 선택"
                            : "이동할 말 선택"}
                      </span>
                    )}
                </div>
                {primaryAction === "again" && !settling && !finishing ? (
                  <button
                    className="yut-button yut-button--primary"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      local
                        ? setRoom(
                            createYutPreview({
                              mode: localMode || "preview",
                              playerCount: singleCount,
                              throwSeconds: settings.throwSeconds,
                              moveSeconds: settings.moveSeconds,
                              playerName: singlePlayerName,
                            }),
                          )
                        : void command("leave")
                    }
                  >
                    새 판 준비하기
                    <YutIcon name="arrow" />
                  </button>
                ) : primaryAction === "skip" ? (
                  <button
                    type="button"
                    className="yut-button yut-button--primary"
                    disabled={busy}
                    onClick={() => void command("skip")}
                  >
                    다음 차례로 넘기기
                  </button>
                ) : primaryAction !== "throw" &&
                  room.status === "playing" &&
                  myTurn &&
                  room.phase === "move" &&
                  resultVisible ? (
                  <div className="yut-move-controls">
                    <div
                      className="yut-piece-choices"
                      role="group"
                      aria-label="이동할 말 선택"
                    >
                      {player?.pieces.map((piece) => {
                        const action =
                          piece.node === "finish"
                            ? "완주"
                            : piece.node === "home"
                              ? "출발"
                              : "이동";
                        const stacked = Boolean(
                          piece.stackId &&
                          player.pieces.some(
                            (other) =>
                              other.id !== piece.id &&
                              other.stackId === piece.stackId,
                          ),
                        );
                        return (
                          <button
                            key={piece.id}
                            type="button"
                            className={`yut-button yut-piece-choice ${selectedPiece === piece.id ? "is-selected" : ""}`}
                            aria-label={`${piece.id}번 말 ${action}${stacked ? " · 업힌 말 함께" : ""}`}
                            aria-pressed={selectedPiece === piece.id}
                            disabled={
                              piece.node === "finish" ||
                              !moves.some(
                                (move) => move.pieceId === piece.id,
                              ) ||
                              busy ||
                              moving ||
                              phaseWaiting ||
                              settling ||
                              seconds === 0 ||
                              hidden ||
                              portrait
                            }
                            onClick={() => selectPiece(piece.id)}
                          >
                            <span>
                              {piece.id}번 말 {action}
                            </span>
                            {stacked && <small>업힌 말 함께</small>}
                          </button>
                        );
                      })}
                    </div>
                    <div className="yut-move-confirm">
                      <button
                        type="button"
                        className="yut-button yut-button--primary"
                        disabled={
                          !selectedMove ||
                          busy ||
                          moving ||
                          phaseWaiting ||
                          seconds === 0
                        }
                        onClick={() => {
                          if (selectedMove) confirmMove(selectedMove);
                        }}
                      >
                        결정
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="yut-event" aria-live="polite">
              {resultVisible &&
                primaryAction !== "throw" &&
                !finishing &&
                room.lastEvent.kind !== "throw" && (
                  <span>{room.lastEvent.text}</span>
                )}
            </div>
            {tossVisible && (
              <div
                className="yut-toss-stage"
                data-cleared={
                  resultVisible && (room.phase !== "move" || myTurn || moving)
                }
              >
                {(settling || pending === "throw") && (
                  <div className="yut-toss-dimmer" aria-hidden="true" />
                )}
                <YutThrow3D
                  power={currentToss?.power ?? throwPower}
                  throwKey={currentToss?.key || null}
                  sticks={currentToss?.sticks || null}
                  marked={currentToss ? markedYutStick(currentToss.room) : -1}
                  skin={tossSkin}
                  rolling={pending === "throw"}
                  onComplete={completeToss}
                  onRelease={() =>
                    sounds.throw(currentToss?.power ?? throwPower)
                  }
                  onImpact={(index) =>
                    sounds.impact(index, yutSkin(tossSkin)?.tone)
                  }
                />
                {celebrating && settling && !resultVisible && thrown && (
                  <div
                    className={`yut-landing-result ${thrown.value >= 4 ? "is-bonus" : ""}`}
                    data-result={thrown.value}
                    role="status"
                    aria-live="assertive"
                  >
                    <strong>{thrown.label}!</strong>
                    <span>
                      {yutStepText(thrown.value)}
                      {thrown.value >= 4 ? " · 한 번 더" : ""}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        <WeplayRanking
          gameId="joseon-yut"
          portal={portal}
          disabled={suspended || initialLoading || !!dialog || !!stackChoice}
        />

        {!portrait && (
          <button
            type="button"
            className="yut-floating-fullscreen"
            aria-label={fullscreen ? "전체 화면 나가기" : "게임 전체 화면"}
            title={fullscreen ? "전체 화면 나가기" : "게임 전체 화면"}
            onClick={() => {
              if (fullscreen) exitGameFullscreen();
              else void requestGameFullscreen();
            }}
          >
            <YutIcon name={fullscreen ? "fullscreen-exit" : "fullscreen"} />
            <span>{fullscreen ? "전체 화면 나가기" : "전체 화면"}</span>
          </button>
        )}
        {dialog === "create" && (
          <CreateRoomDialog
            initialCount={settings.defaultPlayerCount}
            allowPrivate={settings.allowPrivateRooms}
            remaining={remainingPrivate}
            onClose={() => setDialog(null)}
            onCreate={(maxPlayers, visibility) => {
              setDialog(null);
              void command("create", { maxPlayers, visibility });
            }}
          />
        )}
        {dialog && dialog !== "create" && (
          <GameDialog
            rulesVersion={rulesVersion}
            kind={dialog}
            blocked={networkBusy}
            throwSeconds={room?.throwSeconds ?? settings.throwSeconds}
            moveSeconds={room?.moveSeconds ?? settings.moveSeconds}
            pieceCount={
              rulesVersion === 1
                ? (room?.pieceCount ?? room?.players[0]?.pieces.length ?? 1)
                : 2
            }
            onClose={() => setDialog(null)}
            onConfirm={() => {
              setDialog(null);
              void command("leave");
            }}
          />
        )}
        {stackChoice && player && (
          <YutStackChoice
            role={player.role}
            blocked={networkBusy}
            onClose={() => setStackChoice(null)}
            onConfirm={(stack) => {
              if (
                roomRef.current?.id === stackChoice.roomId &&
                roomRef.current?.revision === stackChoice.revision
              )
                confirmMove(stackChoice.move, stack);
              else setStackChoice(null);
            }}
          />
        )}
      </div>
      {initialLoading && (
        <>
          <WeplayGameLoading theme="yut" label="윷판을 준비하고 있습니다." />
          {/* The floating controls are inert while the board loads, so the
              sound stays reachable in their corner above the cover. */}
          <WeplayMusicButton {...music} />
        </>
      )}
    </section>
  );
}
