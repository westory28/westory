import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  finishJumakGame,
  getJumakChallenge,
  jumakErrorMessage,
  startJumakGame,
  type JumakChallenge,
  type JumakFinishResult,
} from "../../../../lib/jumak";
import { invalidateWeplayRanking } from "../../../../lib/weplayRanking";
import WeplayRanking from "../WeplayRanking";
import { withWeplayRequestTimeout } from "../requestTimeout";
import {
  isWeplayAudioMuted,
  onWeplayAudioMutedChange,
  setWeplayAudioMuted,
} from "../weplayAudioPreference";
import {
  JumakBackdrop,
  JumakDish,
  JumakForeground,
  JumakGuest,
  JumakIngredient,
  JumakJumo,
  JumakSign,
  JumakVessel,
  Sprite,
  preloadJumakArt,
  vesselBox,
  type GuestMood,
} from "./JumakArt";
import {
  JUMAK_BURN_PERMILLE,
  JUMAK_COOK_GRADE_LABELS,
  JUMAK_GOOD_WINDOW,
  JUMAK_MAX_EVENTS,
  JUMAK_MIXED_CATEGORY,
  JUMAK_PERFECT_WINDOW,
  JUMAK_ROUND_MS,
  applyJumakEvent,
  createJumakState,
  finishJumak,
  jumakCategory,
  jumakCookProgress,
  jumakCurrentDish,
  jumakCurrentStep,
  jumakOrder,
  type JumakCookGrade,
  type JumakEvent,
  type JumakEventKind,
  type JumakFeedback,
  type JumakMode,
  type JumakRound,
  type JumakState,
  type JumakSummary,
} from "./jumakCore";
import JumakKitchen, {
  PREP,
  PREP_SCALE,
  SOBAN_DISH,
  jumakGuideTarget,
  jumakHint,
  kitchenView,
  type JumakMoveResult,
} from "./JumakKitchen";
import {
  JUMAK_COOK_LABELS,
  JUMAK_DISHES,
  JUMAK_INGREDIENTS,
  JUMAK_RULES_VERSION,
  JUMAK_VESSELS,
  jumakDish,
  type JumakIngredientId,
  type JumakStep,
  type JumakVesselId,
} from "./jumakRecipes";
import { playJumakSound } from "./jumakSound";
import useJumakStage from "./useJumakStage";
import "./jumak.css";

type Phase = "menu" | "starting" | "countdown" | "play" | "result";
type Save =
  | { status: "local" }
  | { status: "saving" }
  | { status: "saved"; result: JumakFinishResult }
  | { status: "error"; message: string };
interface Run {
  round: JumakRound;
  sessionId?: string;
}
interface Floating {
  id: number;
  text: string;
  tone: "score" | "combo" | "bad";
  x: number;
  y: number;
}

/* ------------------------------------------------ where things stand */

const STAGE_W = 1280;
const ROUND_SECONDS = JUMAK_ROUND_MS / 1000;
/** 2:57 on the timer, "2분 57초" for screen readers. */
const clockTime = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
const spokenTime = (secs: number) =>
  [secs >= 60 ? `${Math.floor(secs / 60)}분` : "", secs % 60 || secs < 60 ? `${secs % 60}초` : ""].filter(Boolean).join(" ");
const STAGE_H = 720;
const SCORE_COIN = { x: 985, y: 32 };
/** The guest sits on the porch beyond the table, so the picture is drawn small. */
const GUEST_SCALE = 0.42;
/** Cooking stages the hearth shows, by per mille of the "just right" time. */
const COOK_STAGES = [
  [400, "warm"],
  [JUMAK_GOOD_WINDOW[0], "simmer"],
  [JUMAK_PERFECT_WINDOW[0], "near"],
  [JUMAK_PERFECT_WINDOW[1] + 1, "ready"],
  [JUMAK_GOOD_WINDOW[1] + 1, "late"],
  [JUMAK_BURN_PERMILLE + 1, "over"],
] as const;
const cookStage = (progress: number) =>
  COOK_STAGES.find(([limit]) => progress < limit)?.[1] ?? "burnt";

/** 길잡이 cooks one 장국밥 with the jumo talking it through; nothing is sent or kept. */
const GUIDE_ROUND: JumakRound = { mode: "single", dishId: "janggukbap", seed: 1 };
/** What the jumo says for each step of the guide's 장국밥. */
function guideLine(state: JumakState, stage: string): { lead?: string; text: string } {
  const step = jumakCurrentStep(state);
  if (!step) return { text: "다 됐어요! 뚝배기를 손님 상에 내요." };
  switch (step.kind) {
    case "vessel":
      return {
        lead: "손님이 장국밥을 주문했어요. 주문표 순서대로 만들어요.",
        text: "먼저 쟁반의 뚝배기를 그릇 자리에 놓아요.",
      };
    case "top":
      return step.ingredient === "rice"
        ? { text: "밥을 끌어다 뚝배기에 담아요." }
        : { text: "파를 얹어 마무리해요." };
    case "add":
      return step.ingredient === "broth"
        ? { lead: "국은 가마솥에서 끓여요.", text: "육수를 가마솥에 부어요." }
        : step.ingredient === "beef"
          ? { text: "소고기도 가마솥에 넣어요." }
          : { text: "간장으로 간을 해요." };
    case "cook":
      if (state.cookStartMs === null) return { text: "장작을 큰 아궁이에 넣어 불을 때요." };
      if (stage === "" || stage === "warm" || stage === "simmer")
        return { lead: "보글보글 끓는 중이에요.", text: "막대의 눈금이 초록 칸에 들 때까지 기다려요." };
      if (stage === "near") return { text: "곧이에요! 눈금을 지켜봐요." };
      if (stage === "ready")
        return { lead: "지금이에요!", text: "가마솥에서 그릇 자리로 끌어 국자로 부어요." };
      return { lead: "조금 오래 끓었어요.", text: "얼른 가마솥에서 그릇 자리로 끌어 부어요." };
    default:
      return { text: "주문표 순서대로 옮겨요." };
  }
}

const INGREDIENT_NAMES = Object.fromEntries(
  JUMAK_INGREDIENTS.map((item) => [item.id, item.name]),
) as Record<JumakIngredientId, string>;
const VESSEL_NAMES = Object.fromEntries(
  JUMAK_VESSELS.map((item) => [item.id, item.name]),
) as Record<JumakVesselId, string>;
const GRADE_TONE: Record<JumakCookGrade, string> = {
  perfect: "perfect",
  good: "good",
  under: "bad",
  over: "bad",
  burnt: "burnt",
};

const stepName = (step: JumakStep) =>
  step.kind === "vessel"
    ? VESSEL_NAMES[step.vessel]
    : step.kind === "pot"
      ? step.cookware === "beoncheol"
        ? "번철"
        : "뚝배기"
      : step.kind === "add" || step.kind === "top"
        ? INGREDIENT_NAMES[step.ingredient]
        : step.kind === "cook"
          ? JUMAK_COOK_LABELS[step.action]
          : `비비기 ${step.strokes}번`;

const requestId = () => {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
};

const randomSeed = () => {
  try {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  } catch {
    return Math.floor(Math.random() * 0xffffffff);
  }
};

const roundTitle = (round: Pick<JumakRound, "mode" | "dishId">) =>
  round.mode === "mixed"
    ? "여러 가지 요리"
    : jumakDish(round.dishId)?.name || "한 가지 요리";

/** The dish a finished order is served in. */
const servedIn = (dishId: string): JumakVesselId => {
  const steps = jumakDish(dishId)?.steps ?? [];
  const first = steps.find((step) => step.kind === "vessel");
  return first?.kind === "vessel" ? first.vessel : "ttukbaegi";
};

/** A little pop on an element without remounting it. */
function bump(node: Element | null | undefined, strength = 1.08) {
  if (!node || typeof (node as HTMLElement).animate !== "function") return;
  (node as HTMLElement).animate(
    [{ scale: "1" }, { scale: String(strength) }, { scale: "1" }],
    { duration: 220, easing: "ease-out" },
  );
}

/* ----------------------------------------------------------- small pieces */

function Stars({ count }: { count: number }) {
  return (
    <span className="jumak-stars" role="img" aria-label={`난이도 ${count}`}>
      {"★".repeat(count)}
      <span aria-hidden="true">{"★".repeat(3 - count)}</span>
    </span>
  );
}

function StepIcon({ step }: { step: JumakStep }) {
  if (step.kind === "vessel") return <JumakVessel vessel={step.vessel} scale={0.15} />;
  if (step.kind === "pot")
    return step.cookware === "beoncheol" ? (
      <Sprite name="pot-beoncheol" scale={0.09} />
    ) : (
      <JumakVessel vessel="ttukbaegi" scale={0.15} />
    );
  if (step.kind === "add" || step.kind === "top")
    return <JumakIngredient id={step.ingredient} scale={0.26} />;
  if (step.kind === "cook")
    return step.action === "flip" ? (
      <Sprite name="tool-spatula" scale={0.17} />
    ) : (
      <span className={`jumak-step-cook is-${step.action}`}>
        <Sprite name="fire-2" scale={0.18} />
      </span>
    );
  return <Sprite name="tool-spoon" scale={0.18} />;
}

function IconButton({
  label,
  className = "",
  onClick,
  sound = false,
  children,
}: {
  label: string;
  className?: string;
  onClick: () => void;
  /** The sound switch: the shared music must not start on its own click. */
  sound?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`jumak-icon-button ${className}`}
      aria-label={label}
      title={label}
      onClick={onClick}
      data-weplay-sound={sound || undefined}
    >
      {children}
    </button>
  );
}

/* --------------------------------------------------------------- the game */

export default function JumakGame({
  preview,
  playable,
}: {
  preview: boolean;
  playable: boolean;
}) {
  const { config } = useAuth();
  const shellRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const stage = useJumakStage(shellRef);
  const [fit, setFit] = useState({ scale: 0.5, x: 0, y: 0 });
  const fitRef = useRef(fit);
  fitRef.current = fit;
  const rotatedRef = useRef(stage.rotated);
  rotatedRef.current = stage.rotated;
  const [phase, setPhaseState] = useState<Phase>("menu");
  const phaseRef = useRef<Phase>("menu");
  const setPhase = (next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  };
  const [menuView, setMenuView] = useState<"modes" | "dishes">("modes");
  /** 연습 plays on this device only; 도전 is recorded and ranked, free a few times a day, then for WIS. */
  const [playMode, setPlayMode] = useState<"practice" | "challenge">("practice");
  const [challenge, setChallenge] = useState<JumakChallenge | null>(null);
  const [challengeLoading, setChallengeLoading] = useState(false);
  const challengeToken = useRef(0);
  /** The round waiting for the player to accept its WIS cost. */
  const [paidAsk, setPaidAsk] = useState<{ mode: JumakMode; dishId?: string } | null>(null);
  const paidCancelRef = useRef<HTMLButtonElement>(null);
  const paidTitleId = useId();
  const paidTextId = useId();
  const [error, setError] = useState("");
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(ROUND_SECONDS);
  const [, setVersion] = useState(0);
  const rerender = () => setVersion((value) => value + 1);
  const [summary, setSummary] = useState<JumakSummary | null>(null);
  const [save, setSave] = useState<Save>({ status: "local" });
  const [muted, setMuted] = useState(isWeplayAudioMuted);
  const [floating, setFloating] = useState<Floating[]>([]);
  const [coins, setCoins] = useState<number[]>([]);
  const [grade, setGrade] = useState<{ grade: JumakCookGrade; n: number } | null>(null);
  const [gap, setGap] = useState<{
    dishId: string;
    burnt: boolean;
    guest: number;
    mood: GuestMood;
    /** Sent back as 별로: why, and the guest throws the dish away. */
    rejected: "burnt" | "under" | null;
    n: number;
  } | null>(null);
  const [patience, setPatience] = useState(0);
  const [quitArmed, setQuitArmed] = useState(false);
  /** 길잡이 is on: a practice 장국밥 with no clock and no record. */
  const [guiding, setGuiding] = useState(false);
  const [guideDone, setGuideDone] = useState(false);
  /** How done the guide's pot is, so the jumo can say when to take it off. */
  const [guideStage, setGuideStage] = useState("");
  const guidingRef = useRef(false);
  const guideDoneRef = useRef(false);
  const guideHeading = useRef<HTMLHeadingElement>(null);
  /** Each practice starts with a fresh kitchen. */
  const [guideRound, setGuideRound] = useState(0);
  /** The last real round, kept for the ranking's category while the guide runs. */
  const runBeforeGuide = useRef<Run | null>(null);
  const gapRef = useRef(false);
  /** A cooking step of the current order burnt; its dish goes out dark. */
  const scorched = useRef(false);
  /** A cooking step of the current order came off the fire undercooked. */
  const raw = useRef(false);
  const patienceRef = useRef(0);
  const pendingStart = useRef<object | null>(null);
  /** A challenge start whose answer never came is sent again as the same request, so the server counts and charges it once. */
  const unanswered = useRef<{ key: string; id: string; atMs: number } | null>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const engine = useRef<JumakState | null>(null);
  const events = useRef<JumakEvent[]>([]);
  const startAt = useRef(0);
  const run = useRef<Run | null>(null);
  const mounted = useRef(true);
  const floatId = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const timerFill = useRef<HTMLDivElement>(null);
  const cookMarker = useRef<HTMLDivElement>(null);
  const hearth = useRef<HTMLDivElement>(null);
  const scoreRef = useRef<HTMLDivElement>(null);
  const shownSeconds = useRef(ROUND_SECONDS);
  const lastStart = useRef<{ mode: JumakMode; dishId?: string }>({
    mode: "mixed",
  });

  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      if (mounted.current) fn();
    }, ms);
    timers.current.add(id);
  };
  useEffect(() => {
    mounted.current = true;
    const pending = timers.current;
    void preloadJumakArt();
    return () => {
      mounted.current = false;
      run.current = null;
      pendingStart.current = null;
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);
  useEffect(() => onWeplayAudioMutedChange(setMuted), []);

  // The 1280×720 stage is drawn once and scaled into whatever room there is.
  useLayoutEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const update = () => {
      const style = getComputedStyle(node);
      const left = parseFloat(style.paddingLeft) || 0;
      const top = parseFloat(style.paddingTop) || 0;
      const width =
        node.clientWidth - left - (parseFloat(style.paddingRight) || 0);
      const height =
        node.clientHeight - top - (parseFloat(style.paddingBottom) || 0);
      if (width <= 0 || height <= 0) return;
      const scale = Math.min(width / STAGE_W, height / STAGE_H);
      setFit({
        scale,
        x: left + (width - STAGE_W * scale) / 2,
        y: top + (height - STAGE_H * scale) / 2,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [stage.portrait]);

  /** Screen point to stage point; the canvas may be turned for portrait phones. */
  const toStage = (clientX: number, clientY: number) => {
    const node = stageRef.current;
    const scale = fitRef.current.scale || 1;
    if (!node) return { x: 0, y: 0 };
    const box = node.getBoundingClientRect();
    return rotatedRef.current
      ? { x: (clientY - box.top) / scale, y: (box.right - clientX) / scale }
      : { x: (clientX - box.left) / scale, y: (clientY - box.top) / scale };
  };

  const float = (text: string, tone: Floating["tone"], x: number, y: number) => {
    const id = ++floatId.current;
    setFloating((items) => [...items.slice(-5), { id, text, tone, x, y }]);
    later(() => setFloating((items) => items.filter((item) => item.id !== id)), 1100);
  };

  const react = (feedback: JumakFeedback[]) => {
    let changed = false;
    for (const item of feedback) {
      if (item.type === "ignored") continue;
      changed = true;
      if (item.type === "wrong") playJumakSound("wrong");
      else if (item.type === "step") {
        const step = item.step;
        playJumakSound(
          step.kind === "vessel" || step.kind === "pot"
            ? "clack"
            : (step.kind === "add" || step.kind === "top") &&
                (step.ingredient === "broth" ||
                  step.ingredient === "soy-sauce" ||
                  step.ingredient === "sesame-oil" ||
                  step.ingredient === "batter")
              ? "pour"
              : "plop",
        );
      } else if (item.type === "cook-start") {
        const step = engine.current && jumakCurrentStep(engine.current);
        playJumakSound(step?.kind === "cook" && step.action !== "boil" ? "sizzle" : "fire");
      } else if (item.type === "cook-done") {
        setGrade((current) => ({ grade: item.grade, n: (current?.n || 0) + 1 }));
        if (item.grade === "burnt") scorched.current = true;
        if (item.grade === "under") raw.current = true;
        if (item.by === "flip") playJumakSound("flip");
        playJumakSound(
          item.grade === "perfect" ? "perfect" : item.grade === "burnt" ? "burnt" : "good",
        );
      } else if (item.type === "mix") {
        playJumakSound(item.done ? "perfect" : "mix");
      } else if (item.type === "served") {
        const state = engine.current!;
        const order = state.orders[Math.max(0, state.orderIndex - 1)];
        const base = jumakDish(item.dishId)?.base || 100;
        // Burnt or undercooked food: "별로야!", and the dish is thrown away.
        playJumakSound(item.rejected ? "reject" : "serve");
        gapRef.current = true;
        patienceRef.current = 0;
        setPatience(0);
        const burnt = scorched.current;
        scorched.current = false;
        raw.current = false;
        setGap((current) => ({
          dishId: item.dishId,
          burnt,
          guest: order?.guest ?? 0,
          mood: !item.rejected && (item.perfect || item.points >= base * 0.7) ? "happy" : "sad",
          rejected: item.rejected ? (burnt ? "burnt" : "under") : null,
          n: (current?.n || 0) + 1,
        }));
        const id = ++floatId.current;
        // The guide shows no score, so no coins fly to it; nor do they for food sent back.
        if (!guidingRef.current && !item.rejected) {
          setCoins((items) => [...items.slice(-1), id]);
          later(() => setCoins((items) => items.filter((value) => value !== id)), 1000);
        }
        float(
          `+${item.points + item.bonus + item.comboBonus}`,
          item.rejected ? "bad" : "score",
          SOBAN_DISH.x,
          item.rejected ? 380 : 176,
        );
        if (item.combo >= 2) float(`${item.combo}연속 완벽!`, "combo", SOBAN_DISH.x, 132);
        if (guidingRef.current) {
          guideDoneRef.current = true;
          setGuideDone(true);
        }
      }
    }
    if (changed) rerender();
  };

  const submit = async (current: Run) => {
    if (!config || !current.sessionId) return;
    setSave({ status: "saving" });
    try {
      const result = await withWeplayRequestTimeout(
        finishJumakGame(config, {
          sessionId: current.sessionId,
          events: events.current,
        }),
      );
      invalidateWeplayRanking("bbang-jumak");
      if (run.current !== current) return;
      setSave({ status: "saved", result });
    } catch (failure) {
      if (run.current !== current) return;
      setSave({
        status: "error",
        message: jumakErrorMessage(failure, "기록을 저장하지 못했습니다. 다시 저장해 주세요."),
      });
    }
  };

  const endRound = () => {
    const state = engine.current;
    const current = run.current;
    if (!state || !current || phaseRef.current !== "play") return;
    const result = finishJumak(state);
    setSummary(result);
    gapRef.current = false;
    setGap(null);
    setCoins([]);
    setFloating([]);
    setPhase("result");
    playJumakSound("end");
    if (preview || !current.sessionId) setSave({ status: "local" });
    else void submit(current);
  };

  /** Today's free rounds, read again whenever 도전 is chosen or a start is refused. */
  const loadChallenge = async (quiet = false) => {
    if (!config) return false;
    const token = ++challengeToken.current;
    setChallengeLoading(true);
    try {
      const next = await withWeplayRequestTimeout(getJumakChallenge(config));
      if (token !== challengeToken.current) return false;
      setChallenge(next);
      return true;
    } catch (failure) {
      if (token === challengeToken.current && !quiet)
        setError(jumakErrorMessage(failure, "오늘의 도전을 확인하지 못했습니다. 도전을 다시 눌러 주세요."));
      return false;
    } finally {
      if (token === challengeToken.current) setChallengeLoading(false);
    }
  };
  const chooseMode = async (next: "practice" | "challenge") => {
    if (phaseRef.current === "starting") return;
    setError("");
    setPaidAsk(null);
    // A teacher's preview tries the challenge on this device, spending nothing.
    if (next === "practice" || preview) setPlayMode(next);
    else if (await loadChallenge()) setPlayMode("challenge");
  };

  const begin = async (mode: JumakMode, dishId?: string, paid = false) => {
    if (!playable || phaseRef.current === "starting") return;
    const ranked = playMode === "challenge" && !preview;
    if (ranked && !challenge) return;
    // Once today's free rounds are used, each round asks before WIS is spent.
    if (ranked && challenge!.freeRemaining === 0 && !paid) {
      setError("");
      setPaidAsk({ mode, dishId });
      return;
    }
    setPaidAsk(null);
    lastStart.current = { mode, dishId };
    setError("");
    setSummary(null);
    setSave({ status: "local" });
    let next: Run;
    if (!ranked) {
      next = {
        round:
          mode === "mixed"
            ? { mode, seed: randomSeed() }
            : { mode, dishId, seed: randomSeed() },
      };
    } else {
      if (!config) return;
      setPhase("starting");
      const marker = {};
      pendingStart.current = marker;
      const key = `${mode}:${dishId ?? ""}:${paid}`;
      const held = unanswered.current;
      // Well inside the 30-minute session the server keeps for that request.
      if (!held || held.key !== key || Date.now() - held.atMs > 10 * 60_000)
        unanswered.current = { key, id: requestId(), atMs: Date.now() };
      try {
        const started = await withWeplayRequestTimeout(
          startJumakGame(config, {
            requestId: unanswered.current!.id,
            mode,
            ...(mode === "single" ? { dishId } : {}),
            rulesVersion: JUMAK_RULES_VERSION,
            paid,
          }),
        );
        if (pendingStart.current !== marker) return;
        pendingStart.current = null;
        unanswered.current = null;
        setChallenge((current) =>
          current ? { ...current, freeRemaining: started.freeRemaining } : current,
        );
        next = {
          sessionId: started.sessionId,
          round:
            started.mode === "mixed"
              ? { mode: "mixed", seed: started.seed }
              : { mode: "single", dishId: started.dishId, seed: started.seed },
        };
      } catch (failure) {
        if (pendingStart.current !== marker) return;
        pendingStart.current = null;
        setPhase("menu");
        setError(
          jumakErrorMessage(failure, "장사를 시작하지 못했습니다. 잠시 후 다시 시도해 주세요."),
        );
        // The count shown may be stale (a new day, another tab): read it again, quietly.
        void loadChallenge(true);
        return;
      }
    }
    let fresh: JumakState;
    try {
      fresh = createJumakState(next.round);
    } catch {
      setPhase("menu");
      setError("장사를 시작하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      return;
    }
    run.current = next;
    engine.current = fresh;
    events.current = [];
    shownSeconds.current = ROUND_SECONDS;
    setSeconds(ROUND_SECONDS);
    gapRef.current = false;
    scorched.current = false;
    raw.current = false;
    setGap(null);
    setGrade(null);
    setCoins([]);
    setFloating([]);
    patienceRef.current = 0;
    setPatience(0);
    setQuitArmed(false);
    setPhase("countdown");
  };

  /** 길잡이: a practice 장국밥 on this device only, without the countdown. */
  const startGuide = () => {
    if (!playable || phaseRef.current === "starting") return;
    let fresh: JumakState;
    try {
      fresh = createJumakState(GUIDE_ROUND);
    } catch {
      return;
    }
    setError("");
    if (!guidingRef.current) runBeforeGuide.current = run.current;
    run.current = { round: GUIDE_ROUND };
    engine.current = fresh;
    events.current = [];
    shownSeconds.current = ROUND_SECONDS;
    setSeconds(ROUND_SECONDS);
    gapRef.current = false;
    scorched.current = false;
    raw.current = false;
    setGap(null);
    setGrade(null);
    setCoins([]);
    setFloating([]);
    patienceRef.current = 0;
    setPatience(0);
    setQuitArmed(false);
    guidingRef.current = true;
    guideDoneRef.current = false;
    setGuiding(true);
    setGuideDone(false);
    setGuideStage("");
    setGuideRound((value) => value + 1);
    startAt.current = performance.now();
    setPhase("play");
    // The button pressed goes away; keyboard players keep their place in the game.
    requestAnimationFrame(() => shellRef.current?.focus({ preventScroll: true }));
  };
  const stopGuide = () => {
    guidingRef.current = false;
    guideDoneRef.current = false;
    setGuiding(false);
    setGuideDone(false);
    run.current = runBeforeGuide.current;
    runBeforeGuide.current = null;
    engine.current = null;
    gapRef.current = false;
    setGap(null);
    setGrade(null);
    setCoins([]);
    setFloating([]);
    setMenuView("modes");
    setPhase("menu");
  };
  useEffect(() => {
    if (guideDone) guideHeading.current?.focus({ preventScroll: true });
  }, [guideDone]);
  useEffect(() => {
    if (paidAsk) paidCancelRef.current?.focus({ preventScroll: true });
  }, [paidAsk]);

  // 3, 2, 1, then the round's clock starts at zero.
  useEffect(() => {
    if (phase !== "countdown") return;
    setCount(3);
    playJumakSound("count");
    const steps = [
      setTimeout(() => {
        setCount(2);
        playJumakSound("count");
      }, 700),
      setTimeout(() => {
        setCount(1);
        playJumakSound("count");
      }, 1400),
      setTimeout(() => {
        setCount(0);
        playJumakSound("go");
      }, 2100),
      setTimeout(() => {
        startAt.current = performance.now();
        setPhase("play");
      }, 2700),
    ];
    return () => steps.forEach(clearTimeout);
  }, [phase]);

  const api = useRef({ endRound, stopGuide });
  api.current = { endRound, stopGuide };

  // One frame loop drives the timer bar, the doneness gauge, how hard the pot
  // boils or sizzles and the guest's patience; React only re-renders when
  // something it shows actually changes.
  useEffect(() => {
    if (phase !== "play") return;
    let frame = 0;
    const loop = () => {
      const state = engine.current;
      if (!state || phaseRef.current !== "play") return;
      const t = performance.now() - startAt.current;
      if (t >= JUMAK_ROUND_MS) {
        // The guide has no clock to beat; left alone this long, it closes.
        if (guidingRef.current) api.current.stopGuide();
        else api.current.endRound();
        return;
      }
      const left = JUMAK_ROUND_MS - t;
      const share = Math.max(0, left / JUMAK_ROUND_MS);
      const fill = timerFill.current;
      if (fill) {
        fill.style.transform = `scaleX(${share})`;
        fill.style.setProperty("--left", share.toFixed(3));
      }
      const secs = Math.ceil(left / 1000);
      if (secs !== shownSeconds.current) {
        shownSeconds.current = secs;
        setSeconds(secs);
      }
      const progress = jumakCookProgress(state, t);
      if (cookMarker.current)
        cookMarker.current.style.left = `${(Math.min(progress, JUMAK_BURN_PERMILLE) * 100) / JUMAK_BURN_PERMILLE}%`;
      const node = hearth.current;
      if (node) {
        const next = state.cookStartMs === null ? "" : cookStage(progress);
        if (node.dataset.stage !== next) {
          // A soft knock when the food is just right, a hiss when it burns.
          if (next === "ready") playJumakSound("cue");
          else if (next === "burnt") playJumakSound("hiss");
          node.dataset.stage = next;
          if (guidingRef.current) setGuideStage(next);
        }
      }
      if (gapRef.current && t >= state.orderStartMs && !guideDoneRef.current) {
        gapRef.current = false;
        setGap(null);
      }
      if (!gapRef.current && !guidingRef.current) {
        const par = jumakCurrentDish(state).parMs;
        const waited = t - state.orderStartMs;
        const mood = waited > par * 1.6 ? 2 : waited > par ? 1 : 0;
        if (mood !== patienceRef.current) {
          patienceRef.current = mood;
          setPatience(mood);
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  /** Applies one move; the kitchen animates by the answer. */
  const act = (k: JumakEventKind, id?: string): JumakMoveResult => {
    const state = engine.current;
    if (phaseRef.current !== "play" || !state) return "ignored";
    const now = Math.round(performance.now() - startAt.current);
    if (now >= JUMAK_ROUND_MS || events.current.length >= JUMAK_MAX_EVENTS) return "ignored";
    const previous = events.current[events.current.length - 1]?.t ?? 0;
    const event: JumakEvent =
      id === undefined
        ? { t: Math.max(now, previous), k }
        : { t: Math.max(now, previous), k, id };
    const feedback = applyJumakEvent(state, event);
    const last = feedback[feedback.length - 1]?.type;
    // An ignored move changes nothing the server would replay, so it is not sent.
    if (last !== "ignored") events.current.push(event);
    react(feedback);
    return last === "ignored" ? "ignored" : last === "wrong" ? "wrong" : "ok";
  };

  const quit = () => {
    if (!quitArmed) {
      setQuitArmed(true);
      later(() => setQuitArmed(false), 2500);
      return;
    }
    run.current = null;
    engine.current = null;
    setQuitArmed(false);
    gapRef.current = false;
    setGap(null);
    setMenuView("modes");
    setPhase("menu");
  };

  const toggleSound = () => {
    setWeplayAudioMuted(!muted);
    setMuted(!muted);
  };

  // Keyboard players keep their place when the round ends, and the game keeps
  // focus when the button they pressed disappears (start, quit, play again).
  const shownPhase = useRef<Phase>("menu");
  useEffect(() => {
    const before = shownPhase.current;
    shownPhase.current = phase;
    if (phase === "result") resultHeading.current?.focus({ preventScroll: true });
    else if (phase !== before && (phase === "countdown" || phase === "menu")) {
      const active = document.activeElement;
      if (!active || active === document.body || !shellRef.current?.contains(active))
        shellRef.current?.focus({ preventScroll: true });
    }
  }, [phase]);
  const menuFocus = useRef<HTMLDivElement>(null);
  const changeMenu = (next: "modes" | "dishes") => {
    setMenuView(next);
    requestAnimationFrame(() =>
      menuFocus.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true }),
    );
  };

  /* ------------------------------------------------------------- render */

  const state = engine.current;
  const playing = phase === "countdown" || phase === "play";
  const order = state && playing ? jumakOrder(state) : null;
  const dish = state && playing ? jumakCurrentDish(state) : null;
  const view =
    state && dish
      ? kitchenView(
          dish,
          state.orderIndex,
          state.stepIndex,
          state.cookStartMs !== null,
          state.mixCount,
          state.cookGrades.includes("burnt"),
        )
      : null;
  const score = state?.score ?? 0;
  const currentRun = run.current;
  const shown =
    save.status === "saved"
      ? save.result
      : summary && {
          ...summary,
          rankingSkipped: false,
          weeklyBest: undefined,
          weeklyRank: undefined,
        };
  const rankingCategory = currentRun ? jumakCategory(currentRun.round) : JUMAK_MIXED_CATEGORY;
  const gate = stage.portrait && !playing;

  useEffect(() => {
    if (score) bump(scoreRef.current, 1.14);
  }, [score]);

  const hudTools = (
    <div className="jumak-tools">
      <IconButton
        className="jumak-fullscreen"
        label={stage.fullscreen ? "전체 화면 나가기" : "전체 화면"}
        onClick={() => (stage.fullscreen ? stage.exit() : void stage.enter())}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {stage.fullscreen ? (
            <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
          ) : (
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          )}
        </svg>
      </IconButton>
      {preview && <span className="jumak-preview-badge">교사 미리보기</span>}
    </div>
  );
  // Every Weplay game: fullscreen at the top left, sound in the top-right
  // corner with 길잡이 just left of it, ranking at the bottom left.
  const soundButton = (
    <IconButton label={muted ? "소리 켜기" : "소리 끄기"} onClick={toggleSound} sound>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M11 4 5 9H2v6h3l6 5V4Z" />
        {muted ? (
          <path d="m16 9 6 6m0-6-6 6" />
        ) : (
          <path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14" />
        )}
      </svg>
    </IconButton>
  );

  const guestMood: GuestMood = patience >= 2 ? "sad" : "wait";
  const gradeAt = view?.dish.cookware === "gamasot" ? 514 : 737;
  const doorway = playing && (
    <>
      {order && !gap && (
        <div key={`guest-${order.index}`} className="jumak-guest is-arriving">
          <JumakGuest guest={order.guest} mood={guestMood} scale={GUEST_SCALE} />
          {patience >= 1 && <Sprite name="fx-drop" scale={0.32} className="jumak-emote is-drop" />}
        </div>
      )}
      {gap && (
        <div
          key={`leaving-${gap.n}`}
          className={`jumak-guest is-leaving${gap.rejected ? " is-upset" : ""}`}
        >
          <JumakGuest guest={gap.guest} mood={gap.mood} scale={GUEST_SCALE} />
          {gap.rejected && <Sprite name="fx-smoke" scale={0.34} className="jumak-emote is-huff" />}
          {gap.mood === "happy" && (
            <span className="jumak-hearts">
              <Sprite name="fx-heart" scale={0.3} />
              <Sprite name="fx-heart" scale={0.22} />
            </span>
          )}
        </div>
      )}
    </>
  );

  return (
    <section
      ref={shellRef}
      className={`jumak-game jumak-game--${phase}${stage.fullscreen ? " jumak-game--fullscreen" : ""}${stage.rotated ? " jumak-game--rotated" : ""}`}
      style={
        {
          "--jumak-canvas-width": `${stage.width}px`,
          "--jumak-canvas-height": `${stage.height}px`,
        } as CSSProperties
      }
      aria-label="빵주모의 주막"
      tabIndex={-1}
    >
      <div className="jumak-canvas" ref={canvasRef}>
        {gate ? (
          <div className="jumak-orientation-gate" role="status">
            <JumakSign className="jumak-gate-sign" />
            <JumakJumo pose="cheer" scale={0.26} className="jumak-gate-jumo" />
            <p>가로로 돌리거나 전체 화면으로 시작하세요.</p>
            <button type="button" className="jumak-primary" onClick={() => void stage.enter()}>
              전체 화면으로 열기
            </button>
          </div>
        ) : (
          <div
            ref={stageRef}
            className="jumak-stage"
            style={{
              transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})`,
            }}
          >
            {!playing && (
              <>
                <JumakBackdrop />
                <div className="jumak-jumo-slot is-host">
                  <JumakJumo pose={phase === "result" ? "cheer" : "idle"} />
                </div>
                <JumakForeground />
              </>
            )}

            {/* ------------------------------------------- the kitchen */}
            {playing && view && (
              <JumakKitchen
                key={guiding ? `guide-${guideRound}` : "round"}
                view={view}
                active={phase === "play" && !gap && !guideDone}
                hearthRef={hearth}
                markerRef={cookMarker}
                toStage={toStage}
                onEvent={act}
                doorway={doorway}
                guide={guiding && !guideDone ? jumakGuideTarget(view, guideStage) : undefined}
              />
            )}

            {/* ------------------------------------- serving and coins */}
            {playing && gap?.rejected && (
              <p
                key={`say-${gap.n}`}
                className="jumak-say"
                style={{ left: SOBAN_DISH.x - 50, top: 236 }}
                role="status"
              >
                <strong>별로야!</strong>
                <span>{gap.rejected === "burnt" ? "다 탔잖아!" : "덜 익었잖아!"}</span>
              </p>
            )}
            {playing && gap && (
              <div
                key={`served-${gap.n}`}
                className={`jumak-served${gap.burnt ? " is-burnt" : ""}${gap.rejected ? " is-thrown" : ""}`}
                style={
                  {
                    left: SOBAN_DISH.x,
                    top: SOBAN_DISH.y,
                    "--from-x": `${PREP.x - SOBAN_DISH.x}px`,
                    "--from-y": `${PREP.y - SOBAN_DISH.y}px`,
                  } as CSSProperties
                }
              >
                <JumakDish
                  dishId={gap.dishId}
                  width={vesselBox(servedIn(gap.dishId), PREP_SCALE * 0.85).width}
                />
              </div>
            )}
            {coins.map((id) => (
              <div
                key={id}
                className="jumak-coins"
                style={
                  {
                    left: SOBAN_DISH.x,
                    top: SOBAN_DISH.y - 50,
                    "--dx": `${SCORE_COIN.x - SOBAN_DISH.x}px`,
                    "--dy": `${SCORE_COIN.y - SOBAN_DISH.y + 50}px`,
                  } as CSSProperties
                }
              >
                {[0, 1, 2, 3, 4].map((index) => (
                  <span key={index} className={`jumak-coin jumak-coin--${index + 1}`}>
                    <Sprite name="fx-coin" scale={0.3} />
                  </span>
                ))}
              </div>
            ))}
            {playing && grade && (
              <p
                key={`grade-${grade.n}`}
                className={`jumak-grade is-${GRADE_TONE[grade.grade]}`}
                style={{ left: gradeAt }}
              >
                {JUMAK_COOK_GRADE_LABELS[grade.grade]}
              </p>
            )}
            {floating.map((item) => (
              <p
                key={item.id}
                className={`jumak-float is-${item.tone}`}
                style={{ left: item.x, top: item.y }}
              >
                {item.text}
              </p>
            ))}

            {/* ---------------------------------------------- the order */}
            {playing && dish && state && view && !gap && (
              <div className="jumak-order" key={`order-${state.orderIndex}`}>
                <div className="jumak-order-top">
                  <span className="jumak-order-dish">
                    <JumakDish dishId={dish.id} width={78} />
                  </span>
                  <p className="jumak-order-name">
                    <strong>{dish.name}</strong>
                    <Stars count={dish.stars} />
                  </p>
                </div>
                <ol className="jumak-recipe" aria-label={`${dish.name} 조리 순서`}>
                  {dish.steps.map((item, index) => {
                    const status =
                      index < state.stepIndex ? "done" : index === state.stepIndex ? "now" : "next";
                    return (
                      <li
                        key={index}
                        className={`jumak-recipe-step is-${status}`}
                        aria-current={status === "now" ? "step" : undefined}
                      >
                        <span className="jumak-recipe-icon">
                          <StepIcon step={item} />
                        </span>
                        <span className="jumak-sr">{stepName(item)}</span>
                      </li>
                    );
                  })}
                  <li
                    className={`jumak-recipe-step is-${view.ready ? "now" : "next"}`}
                    aria-current={view.ready ? "step" : undefined}
                  >
                    <span className="jumak-recipe-icon">
                      <Sprite name="fx-coin" scale={0.26} />
                    </span>
                    <span className="jumak-sr">손님께 내기</span>
                  </li>
                </ol>
                <p className="jumak-order-hint" aria-live="polite">
                  {jumakHint(view)}
                </p>
              </div>
            )}

            {/* --------------------------------------------- the top band */}
            <div className="jumak-hud">
              {hudTools}
              {playing && !guiding && (
                <>
                  <div
                    className={`jumak-timer${seconds <= 10 ? " is-hurry" : ""}`}
                    role="timer"
                    aria-label={`남은 시간 ${spokenTime(seconds)}`}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9" />
                    </svg>
                    <div className="jumak-timer-track">
                      <div ref={timerFill} className="jumak-timer-fill" />
                    </div>
                    <span className="jumak-timer-text">{clockTime(seconds)}</span>
                  </div>
                  <div className="jumak-score">
                    <div className="jumak-score-coins" ref={scoreRef}>
                      <Sprite name="fx-coin" scale={0.3} />
                      <span>
                        <span className="jumak-sr">점수 </span>
                        {score.toLocaleString("ko-KR")}
                      </span>
                    </div>
                    <div className="jumak-score-bowls">
                      <span className="jumak-sr">완성 </span>
                      {state?.dishes ?? 0}
                      <span aria-hidden="true">그릇</span>
                    </div>
                  </div>
                  {(state?.combo ?? 0) >= 2 && (
                    <span key={state!.combo} className="jumak-combo">
                      {state!.combo}연속!
                    </span>
                  )}
                </>
              )}
              <div className="jumak-hud-end">
                {phase === "menu" && (
                  <button
                    type="button"
                    className="jumak-quit"
                    disabled={!playable || challengeLoading}
                    onClick={startGuide}
                  >
                    길잡이
                  </button>
                )}
                {playing && guiding && (
                  <button type="button" className="jumak-quit" onClick={stopGuide}>
                    길잡이 끝내기
                  </button>
                )}
                {playing && !guiding && (
                  <button
                    type="button"
                    className={`jumak-quit${quitArmed ? " is-armed" : ""}`}
                    onClick={quit}
                  >
                    {quitArmed ? (run.current?.sessionId ? "기록 없이 그만두기" : "정말 그만두기") : "그만하기"}
                  </button>
                )}
                {soundButton}
              </div>
            </div>

            {/* -------------------------------------------- 길잡이 */}
            {playing && guiding && state && !guideDone && (
              <div className="jumak-coach">
                <span className="jumak-coach-face" aria-hidden="true">
                  <Sprite name="jumo-idle" scale={0.22} />
                </span>
                <p role="status" aria-live="polite">
                  {(() => {
                    const line = guideLine(state, guideStage);
                    return (
                      <>
                        {line.lead && <strong>{line.lead}</strong>}
                        {line.text}
                      </>
                    );
                  })()}
                </p>
              </div>
            )}
            {playing && guiding && guideDone && (
              <section className="jumak-result jumak-guide-done" aria-labelledby="jumak-guide-title">
                <h2 id="jumak-guide-title" ref={guideHeading} tabIndex={-1}>
                  장국밥 완성!
                </h2>
                <ul className="jumak-guide-tips">
                  <li>장사는 3분 동안 손님이 계속 와요.</li>
                  <li>순서를 틀리면 손이 잠깐 멈추고 완벽 보너스가 사라져요.</li>
                  <li>타거나 덜 익으면 손님이 "별로야!" 하고 그릇을 던져요.</li>
                  <li>해물파전은 뒤집개로 뒤집고 떠요. 비빔밥은 숟가락으로 비벼요.</li>
                </ul>
                <div className="jumak-result-actions">
                  <button type="button" className="jumak-primary" onClick={stopGuide}>
                    메뉴로
                  </button>
                  <button type="button" className="jumak-secondary" onClick={startGuide}>
                    다시 보기
                  </button>
                </div>
              </section>
            )}

            {phase === "countdown" && (
              <p key={count} className={`jumak-count${count === 0 ? " is-go" : ""}`} role="status">
                {count || "장사 시작!"}
              </p>
            )}

            {/* ----------------------------------------------- the menu */}
            {(phase === "menu" || phase === "starting") && (
              <>
                <JumakSign className="jumak-menu-sign" />
                <div className="jumak-play-modes">
                  <div className="jumak-play-mode-options" role="group" aria-label="장사 방식">
                    <button
                      type="button"
                      aria-pressed={playMode === "practice"}
                      disabled={phase === "starting" || challengeLoading}
                      onClick={() => void chooseMode("practice")}
                    >
                      연습
                    </button>
                    <button
                      type="button"
                      aria-pressed={playMode === "challenge"}
                      disabled={!playable || phase === "starting" || challengeLoading}
                      onClick={() => void chooseMode("challenge")}
                    >
                      {challengeLoading ? "확인 중…" : "도전"}
                    </button>
                  </div>
                  {playMode === "challenge" && (preview || challenge) && (
                    <p className="jumak-challenge-status" role="status">
                      {preview
                        ? "체험 · 횟수·위스 차감 없음"
                        : `오늘 무료 ${challenge!.freeRemaining}/${challenge!.dailyFreeLimit}회${challenge!.freeRemaining === 0 ? ` · 한 판 ${challenge!.paidCost}위스` : ""}`}
                    </p>
                  )}
                </div>
                <div
                  ref={menuFocus}
                  className={`jumak-menu is-${menuView}`}
                  aria-busy={phase === "starting"}
                >
                  {menuView === "modes" ? (
                    <div className="jumak-modes">
                      <button
                        type="button"
                        className="jumak-mode is-single"
                        disabled={!playable || phase === "starting" || challengeLoading}
                        onClick={() => changeMenu("dishes")}
                      >
                        <span className="jumak-mode-picture" aria-hidden="true">
                          {[0, 1, 2].map((index) => (
                            <span key={index}>
                              <JumakDish dishId="tteokguk" width={150} />
                            </span>
                          ))}
                        </span>
                        <strong>한 가지 요리</strong>
                      </button>
                      <button
                        type="button"
                        className="jumak-mode is-mixed"
                        disabled={!playable || phase === "starting" || challengeLoading}
                        onClick={() => void begin("mixed")}
                      >
                        <span className="jumak-mode-picture" aria-hidden="true">
                          {JUMAK_DISHES.map((item) => (
                            <span key={item.id}>
                              <JumakDish dishId={item.id} width={112} />
                            </span>
                          ))}
                        </span>
                        <strong>여러 가지 요리</strong>
                      </button>
                    </div>
                  ) : (
                    <div className="jumak-dishes">
                      <div className="jumak-dishes-head">
                        <button
                          type="button"
                          className="jumak-back"
                          disabled={phase === "starting"}
                          onClick={() => changeMenu("modes")}
                        >
                          <span aria-hidden="true">←</span> 뒤로
                        </button>
                        <h2>한 가지 요리</h2>
                      </div>
                      <div className="jumak-dish-grid">
                        {JUMAK_DISHES.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className="jumak-dish-card"
                            disabled={!playable || phase === "starting" || challengeLoading}
                            onClick={() => void begin("single", item.id)}
                          >
                            <span className="jumak-dish-card-picture">
                              <JumakDish dishId={item.id} width={140} />
                            </span>
                            <strong>{item.name}</strong>
                            <Stars count={item.stars} />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {phase === "starting" && (
                    <p className="jumak-menu-status" role="status">
                      장사 준비 중…
                    </p>
                  )}
                  {error && (
                    <p className="jumak-menu-error" role="alert">
                      {error}
                    </p>
                  )}
                </div>
              </>
            )}

            {/* --------------------------------------------- the result */}
            {phase === "result" && shown && currentRun && (
              <>
                <div className="jumak-confetti" aria-hidden="true">
                  {Array.from({ length: 12 }, (_, index) => (
                    <span key={index} className={`jumak-rain jumak-rain--${index + 1}`}>
                      <Sprite name="fx-coin" scale={0.26} />
                    </span>
                  ))}
                </div>
                <section className="jumak-result" aria-labelledby="jumak-result-title">
                  <h2 id="jumak-result-title" ref={resultHeading} tabIndex={-1}>
                    장사 마감!
                  </h2>
                  <p className="jumak-result-mode">{roundTitle(currentRun.round)}</p>
                  <p className="jumak-result-score">
                    <strong>{shown.score.toLocaleString("ko-KR")}</strong>점
                  </p>
                  {summary && summary.served.length > 0 && (
                    <ul className="jumak-result-dishes" aria-label="판 음식">
                      {summary.served.slice(0, 14).map((item, index) => (
                        <li
                          key={index}
                          title={`${jumakDish(item.dishId)?.name ?? ""}${item.rejected ? " (별로)" : ""}`}
                          className={item.rejected ? "is-rejected" : undefined}
                        >
                          <JumakDish dishId={item.dishId} width={46} />
                          {item.perfect && <span aria-hidden="true">★</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                  <dl className="jumak-result-stats">
                    <div>
                      <dt>완성</dt>
                      <dd>{shown.dishes}그릇</dd>
                    </div>
                    <div>
                      <dt>정확도</dt>
                      <dd>{Math.round(shown.accuracy / 10)}%</dd>
                    </div>
                    <div>
                      <dt>한 그릇 평균</dt>
                      <dd>{shown.dishes ? `${(shown.averageMs / 1000).toFixed(1)}초` : "–"}</dd>
                    </div>
                    <div>
                      <dt>최고 연속</dt>
                      <dd>{shown.maxCombo}번</dd>
                    </div>
                  </dl>
                  <p className={`jumak-result-save is-${save.status}`} role="status">
                    {preview
                      ? "미리보기 기록은 저장되지 않습니다."
                      : !currentRun.sessionId
                        ? "연습 기록은 저장되지 않습니다."
                      : save.status === "saving"
                        ? "기록 저장 중…"
                        : save.status === "error"
                          ? save.message
                          : save.status === "saved"
                            ? save.result.rankingSkipped
                              ? save.result.score > 0
                                ? "주간 집계가 바뀌어 랭킹에는 반영되지 않았습니다."
                                : "완성한 요리가 없어 랭킹에 오르지 않았습니다."
                              : save.result.weeklyBest !== undefined
                                ? `이번 주 최고 ${save.result.weeklyBest.toLocaleString("ko-KR")}점${save.result.weeklyRank ? ` · ${save.result.weeklyRank}위` : ""}`
                                : "기록을 저장했습니다."
                            : ""}
                    {save.status === "error" && currentRun.sessionId && (
                      <button
                        type="button"
                        className="jumak-link-button"
                        onClick={() => void submit(currentRun)}
                      >
                        다시 저장
                      </button>
                    )}
                  </p>
                  <div className="jumak-result-actions">
                    <button
                      type="button"
                      className="jumak-primary"
                      disabled={!playable || save.status === "saving"}
                      onClick={() => void begin(lastStart.current.mode, lastStart.current.dishId)}
                    >
                      다시 하기
                    </button>
                    <button
                      type="button"
                      className="jumak-secondary"
                      disabled={save.status === "saving"}
                      onClick={() => {
                        setError("");
                        setMenuView("modes");
                        setPhase("menu");
                      }}
                    >
                      메뉴 고르기
                    </button>
                  </div>
                </section>
              </>
            )}

            {/* ------------------------------ asking before WIS is spent */}
            {paidAsk && (phase === "menu" || phase === "result") && (
              <div className="jumak-confirm-layer">
                <div
                  className="jumak-confirm"
                  role="alertdialog"
                  aria-modal="true"
                  aria-labelledby={paidTitleId}
                  aria-describedby={paidTextId}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    event.stopPropagation();
                    setPaidAsk(null);
                  }}
                >
                  <h2 id={paidTitleId}>{challenge?.paidCost ?? 50}위스로 도전할까요?</h2>
                  <p id={paidTextId}>
                    오늘 무료 도전을 모두 사용해 {challenge?.paidCost ?? 50}위스가 차감됩니다.
                  </p>
                  <div className="jumak-result-actions">
                    <button
                      type="button"
                      className="jumak-primary"
                      disabled={!playable}
                      onClick={() => void begin(paidAsk.mode, paidAsk.dishId, true)}
                    >
                      {challenge?.paidCost ?? 50}위스 내고 시작
                    </button>
                    <button
                      ref={paidCancelRef}
                      type="button"
                      className="jumak-secondary"
                      onClick={() => setPaidAsk(null)}
                    >
                      취소
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        {!gate && !playing && phase !== "starting" && (
          <WeplayRanking
            key={rankingCategory}
            gameId="bbang-jumak"
            portal={preview ? "teacher" : "student"}
            initialCategory={rankingCategory}
            disabled={!playable || save.status === "saving"}
          />
        )}
      </div>
    </section>
  );
}
