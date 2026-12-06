import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  finishJumakGame,
  jumakErrorMessage,
  startJumakGame,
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
  JumakFire,
  JumakForeground,
  JumakGuest,
  JumakIngredient,
  JumakJumo,
  JumakPot,
  JumakSign,
  JumakVessel,
  Sprite,
  preloadJumakArt,
  vesselBox,
  type GuestMood,
  type JumoPose,
} from "./JumakArt";
import {
  JUMAK_BURN_PERMILLE,
  JUMAK_COOK_GRADE_LABELS,
  JUMAK_GOOD_WINDOW,
  JUMAK_MAX_EVENTS,
  JUMAK_MIXED_CATEGORY,
  JUMAK_PERFECT_WINDOW,
  JUMAK_ROUND_MS,
  JUMAK_WRONG_LOCK_MS,
  advanceJumak,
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
import {
  JUMAK_COOK_LABELS,
  JUMAK_DISHES,
  JUMAK_INGREDIENTS,
  JUMAK_RULES_VERSION,
  JUMAK_VESSELS,
  jumakDish,
  type JumakCookAction,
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
  tone: "score" | "combo";
  x: number;
  y: number;
}
interface Flight {
  id: number;
  what: { ingredient: JumakIngredientId } | { vessel: JumakVesselId };
  x: number;
  y: number;
  dx: number;
  dy: number;
}

/* ------------------------------------------------ where things stand */

const STAGE_W = 1280;
const STAGE_H = 720;
/** Bottom centre of the vessel on the stove. */
const STOVE = { x: 643, y: 402 };
const POT_SCALE = 0.55;
/** Bottom centre of a dish set on the guest's tray table. */
const SOBAN = { x: 1046, y: 412 };
const SOBAN_SCALE = 0.36;
const SHELF_SCALE = 0.34;
const SHELF_X = [74, 184, 294, 404];
const SHELF_Y = 438;
/** Ingredient bins: 9 columns × 2 rows along the bottom. */
const BIN = { left: 14, top: 508, width: 104, height: 98, gapX: 6, gapY: 6 };
const binCentre = (index: number) => ({
  x: BIN.left + (index % 9) * (BIN.width + BIN.gapX) + BIN.width / 2,
  y: BIN.top + Math.floor(index / 9) * (BIN.height + BIN.gapY) + 40,
});
const SCORE_COIN = { x: 1012, y: 31 };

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
const JUMO_LINES = {
  served: ["맛나게 드시구려!", "또 오시오!", "어서 드시오!"],
  wrong: ["아이고!", "어이쿠!", "이게 아닌데!"],
  burnt: ["어머, 탔네!", "불 조심!"],
};

const stepName = (step: JumakStep) =>
  step.kind === "vessel"
    ? VESSEL_NAMES[step.vessel]
    : step.kind === "add"
      ? INGREDIENT_NAMES[step.ingredient]
      : step.kind === "cook"
        ? JUMAK_COOK_LABELS[step.action]
        : `비비기 ${step.taps}번`;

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

/** What the vessel on the stove holds after the finished steps. */
function bowlOf(steps: readonly JumakStep[], done: number) {
  let vessel: JumakVesselId | undefined;
  const ingredients: JumakIngredientId[] = [];
  const cooked: JumakCookAction[] = [];
  for (const step of steps.slice(0, done)) {
    if (step.kind === "vessel") vessel = step.vessel;
    else if (step.kind === "add") ingredients.push(step.ingredient);
    else if (step.kind === "cook") cooked.push(step.action);
  }
  return { vessel, ingredients, cooked };
}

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
  if (step.kind === "vessel")
    return <JumakVessel vessel={step.vessel} scale={0.17} />;
  if (step.kind === "add")
    return <JumakIngredient id={step.ingredient} scale={0.3} />;
  if (step.kind === "cook")
    return (
      <span className={`jumak-step-cook is-${step.action}`}>
        <Sprite name="fire-2" scale={0.2} />
      </span>
    );
  return <Sprite name="tool-ladle" scale={0.19} />;
}

function IconButton({
  label,
  className = "",
  onClick,
  children,
}: {
  label: string;
  className?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`jumak-icon-button ${className}`}
      aria-label={label}
      title={label}
      onClick={onClick}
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
  const stage = useJumakStage(shellRef);
  const [fit, setFit] = useState({ scale: 0.5, x: 0, y: 0 });
  const [phase, setPhaseState] = useState<Phase>("menu");
  const phaseRef = useRef<Phase>("menu");
  const setPhase = (next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  };
  const [error, setError] = useState("");
  const [count, setCount] = useState(3);
  const [seconds, setSeconds] = useState(60);
  const [, setVersion] = useState(0);
  const rerender = () => setVersion((value) => value + 1);
  const [summary, setSummary] = useState<JumakSummary | null>(null);
  const [save, setSave] = useState<Save>({ status: "local" });
  const [muted, setMuted] = useState(isWeplayAudioMuted);
  const [jumo, setJumo] = useState<{ pose: JumoPose | null; line: string; n: number }>(
    { pose: null, line: "", n: 0 },
  );
  const [floating, setFloating] = useState<Floating[]>([]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [coins, setCoins] = useState<number[]>([]);
  const [shake, setShake] = useState({ key: "", n: 0 });
  const shakeN = useRef(0);
  const [grade, setGrade] = useState<{ grade: JumakCookGrade; n: number } | null>(
    null,
  );
  const [locked, setLocked] = useState(false);
  const [gap, setGap] = useState<{
    dishId: string;
    vessel: JumakVesselId;
    guest: number;
    mood: GuestMood;
    n: number;
  } | null>(null);
  const [patience, setPatience] = useState(0);
  const [quitArmed, setQuitArmed] = useState(false);
  const gapRef = useRef(false);
  const patienceRef = useRef(0);
  const jumoN = useRef(0);
  const pendingStart = useRef<object | null>(null);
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
  const potSlot = useRef<HTMLDivElement>(null);
  const scoreRef = useRef<HTMLDivElement>(null);
  const jumoSlot = useRef<HTMLDivElement>(null);
  const shownSeconds = useRef(60);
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

  const float = (text: string, tone: Floating["tone"], x: number, y: number) => {
    const id = ++floatId.current;
    setFloating((items) => [...items.slice(-5), { id, text, tone, x, y }]);
    later(() => setFloating((items) => items.filter((item) => item.id !== id)), 1100);
  };
  const fly = (what: Flight["what"], from: { x: number; y: number }, to: { x: number; y: number }) => {
    const id = ++floatId.current;
    setFlights((items) => [
      ...items.slice(-3),
      { id, what, x: from.x, y: from.y, dx: to.x - from.x, dy: to.y - from.y },
    ]);
    later(() => setFlights((items) => items.filter((item) => item.id !== id)), 340);
  };
  const say = (pose: JumoPose | null, line = "", ms = 0) => {
    const n = ++jumoN.current;
    setJumo({ pose, line, n });
    bump(jumoSlot.current, 1.04);
    later(
      () => {
        if (jumoN.current === n) setJumo({ pose: null, line: "", n });
      },
      ms || (line ? 1100 : 380),
    );
  };
  const pick = (lines: string[]) => lines[Math.floor(Math.random() * lines.length)];

  const react = (feedback: JumakFeedback[], source = "") => {
    let changed = false;
    for (const item of feedback) {
      if (item.type === "ignored") continue;
      changed = true;
      if (item.type === "wrong") {
        playJumakSound("wrong");
        const n = ++shakeN.current;
        setShake({ key: source, n });
        // Drop the class once the shake has played so the button gets its cue back.
        later(() => setShake((current) => (current.n === n ? { key: "", n } : current)), 340);
        say("oops", pick(JUMO_LINES.wrong), 800);
        setLocked(true);
        later(() => setLocked(false), JUMAK_WRONG_LOCK_MS);
      } else if (item.type === "step") {
        playJumakSound("tap");
        const potTop = { x: STOVE.x, y: STOVE.y - 70 };
        if (item.step.kind === "add") {
          const index = JUMAK_INGREDIENTS.findIndex(
            (entry) => entry.id === (item.step as { ingredient: string }).ingredient,
          );
          fly({ ingredient: item.step.ingredient }, binCentre(index), potTop);
          say("toss");
        } else if (item.step.kind === "vessel") {
          const index = JUMAK_VESSELS.findIndex(
            (entry) => entry.id === (item.step as { vessel: string }).vessel,
          );
          fly(
            { vessel: item.step.vessel },
            { x: SHELF_X[index], y: SHELF_Y - 36 },
            { x: STOVE.x, y: STOVE.y - 60 },
          );
        }
      } else if (item.type === "cook-start") playJumakSound("fire");
      else if (item.type === "cook-done") {
        setGrade((current) => ({ grade: item.grade, n: (current?.n || 0) + 1 }));
        playJumakSound(
          item.grade === "perfect" ? "perfect" : item.grade === "burnt" ? "burnt" : "good",
        );
        if (item.grade === "perfect") say("wow", "", 800);
        else if (item.grade === "burnt") say("oops", pick(JUMO_LINES.burnt), 900);
      } else if (item.type === "mix") {
        playJumakSound(item.done ? "tap" : "mix");
        say("stir");
      } else if (item.type === "served") {
        const state = engine.current!;
        const order = state.orders[Math.max(0, state.orderIndex - 1)];
        const dish = jumakDish(item.dishId);
        const base = dish?.base || 100;
        const first = dish?.steps[0];
        playJumakSound("serve");
        say(item.perfect ? "cheer" : null, pick(JUMO_LINES.served), 1000);
        gapRef.current = true;
        patienceRef.current = 0;
        setPatience(0);
        setGap((current) => ({
          dishId: item.dishId,
          vessel: first?.kind === "vessel" ? first.vessel : "porcelain-bowl",
          guest: order?.guest ?? 0,
          mood: item.perfect || item.points >= base * 0.7 ? "happy" : "sad",
          n: (current?.n || 0) + 1,
        }));
        const id = ++floatId.current;
        setCoins((items) => [...items.slice(-1), id]);
        later(() => setCoins((items) => items.filter((value) => value !== id)), 1000);
        float(`+${item.points + item.bonus + item.comboBonus}`, "score", SOBAN.x, 128);
        if (item.combo >= 2) float(`${item.combo}연속 완벽!`, "combo", SOBAN.x, 84);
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
    setFlights([]);
    setCoins([]);
    setFloating([]);
    setPhase("result");
    playJumakSound("end");
    if (preview || !current.sessionId) setSave({ status: "local" });
    else void submit(current);
  };

  const begin = async (mode: JumakMode, dishId?: string) => {
    if (!playable || phaseRef.current === "starting") return;
    lastStart.current = { mode, dishId };
    setError("");
    setSummary(null);
    setSave({ status: "local" });
    let next: Run;
    if (preview) {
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
      try {
        const started = await withWeplayRequestTimeout(
          startJumakGame(config, {
            requestId: requestId(),
            mode,
            ...(mode === "single" ? { dishId } : {}),
            rulesVersion: JUMAK_RULES_VERSION,
          }),
        );
        if (pendingStart.current !== marker) return;
        pendingStart.current = null;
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
    shownSeconds.current = 60;
    setSeconds(60);
    gapRef.current = false;
    setGap(null);
    setGrade(null);
    setFlights([]);
    setCoins([]);
    setFloating([]);
    setShake({ key: "", n: shakeN.current });
    patienceRef.current = 0;
    setPatience(0);
    setLocked(false);
    setQuitArmed(false);
    jumoN.current++;
    setJumo({ pose: null, line: "", n: jumoN.current });
    setPhase("countdown");
  };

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

  const api = useRef({ endRound, react });
  api.current = { endRound, react };

  // One frame loop drives the timer bar, the cook gauge, the heat on the pot,
  // the guest's patience and auto-burning; React only re-renders when
  // something it shows actually changes.
  useEffect(() => {
    if (phase !== "play") return;
    let frame = 0;
    const loop = () => {
      const state = engine.current;
      if (!state || phaseRef.current !== "play") return;
      const t = performance.now() - startAt.current;
      if (t >= JUMAK_ROUND_MS) {
        api.current.endRound();
        return;
      }
      const feedback = advanceJumak(state, t);
      if (feedback.length) api.current.react(feedback);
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
      const slot = potSlot.current;
      if (slot) {
        const cooking = state.cookStartMs !== null;
        slot.style.setProperty(
          "--heat",
          cooking ? (Math.min(progress, JUMAK_BURN_PERMILLE) / JUMAK_BURN_PERMILLE).toFixed(3) : "0",
        );
        // The pot glows in the "just right" window and rattles once it is overdone.
        const heat = !cooking
          ? ""
          : progress > JUMAK_GOOD_WINDOW[1]
            ? "hot"
            : progress >= JUMAK_PERFECT_WINDOW[0] && progress <= JUMAK_PERFECT_WINDOW[1]
              ? "ready"
              : "";
        if (slot.dataset.heat !== heat) slot.dataset.heat = heat;
      }
      if (gapRef.current && t >= state.orderStartMs) {
        gapRef.current = false;
        setGap(null);
      }
      if (!gapRef.current) {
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

  const act = (k: JumakEventKind, id?: string) => {
    const state = engine.current;
    if (phaseRef.current !== "play" || !state) return;
    const now = Math.round(performance.now() - startAt.current);
    if (now >= JUMAK_ROUND_MS || events.current.length >= JUMAK_MAX_EVENTS) return;
    const previous = events.current[events.current.length - 1]?.t ?? 0;
    const event: JumakEvent =
      id === undefined
        ? { t: Math.max(now, previous), k }
        : { t: Math.max(now, previous), k, id };
    const feedback = applyJumakEvent(state, event);
    // An ignored tap changes nothing the server would replay, so it is not sent.
    if (feedback[feedback.length - 1]?.type !== "ignored") events.current.push(event);
    react(feedback, id === undefined ? k : `${k}:${id}`);
  };
  // Pointer-down reacts at once; keyboard activation arrives as a click.
  const press = (k: JumakEventKind, id?: string) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      act(k, id);
    },
    onClick: (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0) act(k, id);
    },
    // Holding Enter would otherwise light and put out the fire in one press.
    onKeyDown: (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      if (event.repeat) event.preventDefault();
    },
  });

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
    setFlights([]);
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

  /* ------------------------------------------------------------- render */

  const state = engine.current;
  const playing = phase === "countdown" || phase === "play";
  const order = state && playing ? jumakOrder(state) : null;
  const dish = state && playing ? jumakCurrentDish(state) : null;
  const step = state && playing ? jumakCurrentStep(state) : undefined;
  const bowl = dish && state && !gap ? bowlOf(dish.steps, state.stepIndex) : null;
  const cooking = step?.kind === "cook" && state?.cookStartMs !== null ? step.action : null;
  const burnt = !!state?.cookGrades.includes("burnt");
  const ready = !!dish && !!state && state.stepIndex >= dish.steps.length;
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
  const wrongClass = (key: string) => (shake.key === key ? ` is-wrong-${shake.n % 2}` : "");
  const jumoPose: JumoPose = !playing
    ? phase === "result"
      ? "cheer"
      : "idle"
    : (jumo.pose ??
      (cooking || (step?.kind === "mix" && (state?.mixCount ?? 0) > 0) ? "stir" : "idle"));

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
      <IconButton label={muted ? "효과음 켜기" : "효과음 끄기"} onClick={toggleSound}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M11 4 5 9H2v6h3l6 5V4Z" />
          {muted ? (
            <path d="m16 9 6 6m0-6-6 6" />
          ) : (
            <path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14" />
          )}
        </svg>
      </IconButton>
      {preview && <span className="jumak-preview-badge">교사 미리보기</span>}
    </div>
  );

  const guestMood: GuestMood = patience >= 2 ? "sad" : "wait";
  const potBox = bowl?.vessel ? vesselBox(bowl.vessel, POT_SCALE) : null;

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
            className="jumak-stage"
            style={{
              transform: `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})`,
            }}
          >
            <JumakBackdrop />

            {/* ------------------------------------------- the people */}
            <div
              ref={jumoSlot}
              className={`jumak-jumo-slot${playing ? " is-cooking" : " is-host"}`}
            >
              <JumakJumo pose={jumoPose} />
            </div>
            {playing && jumo.line && (
              <p key={jumo.n} className="jumak-jumo-line">
                {jumo.line}
              </p>
            )}
            {playing && order && !gap && (
              <div key={`guest-${order.index}`} className="jumak-guest is-arriving">
                <JumakGuest guest={order.guest} mood={guestMood} />
                {patience >= 1 && (
                  <Sprite name="fx-drop" scale={0.32} className="jumak-emote is-drop" />
                )}
              </div>
            )}
            {playing && gap && (
              <div key={`leaving-${gap.n}`} className="jumak-guest is-leaving">
                <JumakGuest guest={gap.guest} mood={gap.mood} />
                {gap.mood === "happy" && (
                  <span className="jumak-hearts">
                    <Sprite name="fx-heart" scale={0.3} />
                    <Sprite name="fx-heart" scale={0.22} />
                  </span>
                )}
              </div>
            )}

            <JumakForeground />

            {/* ------------------------------------------ the counter */}
            {playing && (
              <div
                className={`jumak-shelf${locked || gap ? " is-locked" : ""}${phase === "countdown" ? " is-waiting" : ""}`}
                role="group"
                aria-label="그릇"
              >
                {JUMAK_VESSELS.map((item, index) => {
                  const box = vesselBox(item.id, SHELF_SCALE);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.name}
                      className={`jumak-shelf-vessel${wrongClass(`vessel:${item.id}`)}`}
                      style={{ left: SHELF_X[index] - 54 }}
                      {...press("vessel", item.id)}
                    >
                      <span className="jumak-shelf-picture" style={{ height: box.height }}>
                        <JumakVessel vessel={item.id} scale={SHELF_SCALE} />
                      </span>
                      <span className="jumak-shelf-label">{item.name}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* ---------------------------------------------- the stove */}
            {playing && <JumakFire burning={!!cooking} />}
            {playing && bowl?.vessel && dish && potBox && (
              <div
                ref={potSlot}
                key={`pot-${state?.orderIndex}`}
                className="jumak-pot-slot"
                style={{ left: STOVE.x - potBox.width / 2, top: STOVE.y - potBox.height }}
              >
                <JumakPot
                  vessel={bowl.vessel}
                  ingredients={bowl.ingredients}
                  cooked={bowl.cooked}
                  cooking={cooking}
                  burnt={burnt}
                  mixCount={step?.kind === "mix" ? state!.mixCount : 0}
                  mixTaps={step?.kind === "mix" ? step.taps : 0}
                  dishId={dish.id}
                  ready={ready}
                  scale={POT_SCALE}
                />
              </div>
            )}
            {playing && step?.kind === "cook" && (
              <div className={`jumak-cook-gauge${cooking ? " is-cooking" : ""}`} aria-hidden="true">
                <span className="jumak-cook-label">{JUMAK_COOK_LABELS[step.action]}</span>
                <div className="jumak-cook-track">
                  <div className="jumak-cook-zones">
                    <span
                      style={{ width: `${(JUMAK_GOOD_WINDOW[0] * 100) / JUMAK_BURN_PERMILLE}%` }}
                      className="is-under"
                    />
                    <span
                      style={{
                        width: `${((JUMAK_PERFECT_WINDOW[0] - JUMAK_GOOD_WINDOW[0]) * 100) / JUMAK_BURN_PERMILLE}%`,
                      }}
                      className="is-good"
                    />
                    <span
                      style={{
                        width: `${((JUMAK_PERFECT_WINDOW[1] - JUMAK_PERFECT_WINDOW[0]) * 100) / JUMAK_BURN_PERMILLE}%`,
                      }}
                      className="is-perfect"
                    />
                    <span
                      style={{
                        width: `${((JUMAK_GOOD_WINDOW[1] - JUMAK_PERFECT_WINDOW[1]) * 100) / JUMAK_BURN_PERMILLE}%`,
                      }}
                      className="is-good"
                    />
                    <span style={{ flex: 1 }} className="is-over" />
                  </div>
                  <div ref={cookMarker} className="jumak-cook-marker" />
                </div>
              </div>
            )}

            {/* ------------------------------------- serving and flying */}
            {playing && gap && (
              <div
                key={`served-${gap.n}`}
                className="jumak-served"
                style={
                  {
                    left: SOBAN.x,
                    top: SOBAN.y,
                    "--from-x": `${STOVE.x - SOBAN.x}px`,
                    "--from-y": `${STOVE.y - SOBAN.y}px`,
                  } as CSSProperties
                }
              >
                <JumakDish
                  dishId={gap.dishId}
                  width={vesselBox(gap.vessel, SOBAN_SCALE).width}
                />
              </div>
            )}
            {flights.map((item) => (
              <div
                key={item.id}
                className="jumak-flight"
                style={
                  {
                    left: item.x,
                    top: item.y,
                    "--dx": `${item.dx}px`,
                    "--dy": `${item.dy}px`,
                  } as CSSProperties
                }
              >
                <div className="jumak-flight-arc">
                  {"ingredient" in item.what ? (
                    <JumakIngredient id={item.what.ingredient} scale={0.46} />
                  ) : (
                    <JumakVessel vessel={item.what.vessel} scale={0.42} />
                  )}
                </div>
              </div>
            ))}
            {coins.map((id) => (
              <div
                key={id}
                className="jumak-coins"
                style={
                  {
                    left: SOBAN.x,
                    top: SOBAN.y - 60,
                    "--dx": `${SCORE_COIN.x - SOBAN.x}px`,
                    "--dy": `${SCORE_COIN.y - SOBAN.y + 60}px`,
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
              <p key={`grade-${grade.n}`} className={`jumak-grade is-${GRADE_TONE[grade.grade]}`}>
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
            {playing && dish && state && !gap && (
              <div className="jumak-order" key={`order-${state.orderIndex}`}>
                <div className="jumak-order-dish">
                  <JumakDish
                    dishId={dish.id}
                    width={vesselBox(
                      dish.steps[0]?.kind === "vessel" ? dish.steps[0].vessel : "porcelain-bowl",
                      0.33,
                    ).width}
                  />
                </div>
                <div className="jumak-order-body">
                  <p className="jumak-order-name">
                    <strong>{dish.name}</strong>
                    <Stars count={dish.stars} />
                  </p>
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
                          <span className="jumak-recipe-label">{stepName(item)}</span>
                        </li>
                      );
                    })}
                    <li
                      className={`jumak-recipe-step jumak-recipe-serve is-${ready ? "now" : "next"}`}
                      aria-current={ready ? "step" : undefined}
                    >
                      <span className="jumak-recipe-icon">
                        <Sprite name="fx-coin" scale={0.3} />
                      </span>
                      <span className="jumak-recipe-label">손님께 내기</span>
                    </li>
                  </ol>
                </div>
              </div>
            )}

            {/* --------------------------------------------- the top band */}
            <div className="jumak-hud">
              {hudTools}
              {playing && (
                <>
                  <div
                    className={`jumak-timer${seconds <= 10 ? " is-hurry" : ""}`}
                    role="timer"
                    aria-label={`남은 시간 ${seconds}초`}
                  >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M7 3h10M7 21h10M8 3c0 5 8 6 8 9s-8 4-8 9M16 3c0 5-8 6-8 9s8 4 8 9" />
                    </svg>
                    <div className="jumak-timer-track">
                      <div ref={timerFill} className="jumak-timer-fill" />
                    </div>
                    <span className="jumak-timer-text">{seconds}</span>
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
                  <button
                    type="button"
                    className={`jumak-quit${quitArmed ? " is-armed" : ""}`}
                    onClick={quit}
                  >
                    {quitArmed ? "정말 그만두기" : "그만하기"}
                  </button>
                </>
              )}
            </div>

            {/* ------------------------------------------- the bins */}
            {playing && (
              <div
                className={`jumak-controls${locked || gap ? " is-locked" : ""}${phase === "countdown" ? " is-waiting" : ""}`}
                role="group"
                aria-label="조리대"
              >
                <div className="jumak-ingredients" role="group" aria-label="재료">
                  {JUMAK_INGREDIENTS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={item.name}
                      className={`jumak-bin${wrongClass(`add:${item.id}`)}`}
                      {...press("add", item.id)}
                    >
                      <span className="jumak-bin-picture">
                        <JumakIngredient id={item.id} scale={0.42} />
                      </span>
                      <span className="jumak-bin-label">{item.name}</span>
                    </button>
                  ))}
                </div>
                <div className="jumak-actions" role="group" aria-label="조리">
                  <button
                    type="button"
                    className={`jumak-action jumak-action--fire${cooking ? " is-cooking" : ""}${step?.kind === "cook" ? " is-due" : ""}${wrongClass("fire")}`}
                    {...press("fire")}
                  >
                    <Sprite name="fire-1" scale={0.2} />
                    {cooking ? "불 끄기" : "불 지피기"}
                  </button>
                  <button
                    type="button"
                    className={`jumak-action jumak-action--mix${step?.kind === "mix" ? " is-due" : ""}`}
                    {...press("mix")}
                  >
                    <Sprite name="tool-ladle" scale={0.2} />
                    비비기
                  </button>
                  <button
                    type="button"
                    className={`jumak-action jumak-action--serve${ready ? " is-ready" : ""}${wrongClass("serve")}`}
                    {...press("serve")}
                  >
                    <Sprite name="fx-coin" scale={0.26} />
                    손님께 내기
                  </button>
                </div>
              </div>
            )}
            {playing && (
              <p className="jumak-sr" aria-live="polite">
                {step ? `다음: ${stepName(step)}` : dish ? "손님께 내기" : ""}
              </p>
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
                <div className="jumak-menu" aria-busy={phase === "starting"}>
                  <button
                    type="button"
                    className="jumak-mode"
                    disabled={!playable || phase === "starting"}
                    onClick={() => void begin("mixed")}
                  >
                    <span className="jumak-mode-dishes" aria-hidden="true">
                      {JUMAK_DISHES.map((item) => (
                        <span key={item.id}>
                          <JumakDish dishId={item.id} width={92} />
                        </span>
                      ))}
                    </span>
                    <strong>여러 가지 요리</strong>
                  </button>
                  <h2 className="jumak-menu-heading">한 가지 요리</h2>
                  <div className="jumak-dish-grid">
                    {JUMAK_DISHES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="jumak-dish-card"
                        disabled={!playable || phase === "starting"}
                        onClick={() => void begin("single", item.id)}
                      >
                        <span className="jumak-dish-card-picture">
                          <JumakDish dishId={item.id} width={104} />
                        </span>
                        <strong>{item.name}</strong>
                        <Stars count={item.stars} />
                      </button>
                    ))}
                  </div>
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
                        <li key={index} title={jumakDish(item.dishId)?.name}>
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
                        setPhase("menu");
                      }}
                    >
                      메뉴 고르기
                    </button>
                  </div>
                </section>
              </>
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
