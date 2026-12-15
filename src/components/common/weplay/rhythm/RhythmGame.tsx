import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import RhythmLaneNotes from "./RhythmLaneNotes";
import { RHYTHM_PAUSE_LIMIT_SECONDS } from "./rhythmHelp";
import {
  ARRIVAL_FRAMES,
  PULSE_FRAMES,
  DRUM_FRAMES,
  MALLET_FRAMES,
  MASCOT_FRAMES,
  SPARK_COUNTS,
  SPARK_PATHS,
  createCompactFlight,
  replayStroke,
  type CollectedNote,
} from "./rhythmHitEffects";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  startRhythmRankingGame,
  finishRhythmRankingGame,
  getRhythmChallengeState,
  type RhythmChallengeState,
  type RhythmRankingEvent,
} from "../../../../lib/weplayRanking";
import WeplayRanking from "../WeplayRanking";
import RhythmDrum from "./RhythmDrum";
import {
  RhythmBeltFire,
  RhythmComboFire,
  RhythmDrumFire,
  RhythmLaneSparks,
  RhythmRimFire,
} from "./RhythmFever";
import {
  RhythmBrand,
  RhythmIcon,
  RhythmMascot,
  RhythmNoteArt,
  RhythmOrientationGuide,
  rhythmAsset,
} from "./RhythmArt";
import useRhythmStage, { rhythmPointerPosition } from "./useRhythmStage";
import { RhythmAudio } from "./rhythmAudio";
import { RHYTHM_SONGS, rhythmSongForWeek } from "./rhythmSongs";
import {
  COUNT_IN_SECONDS,
  HIT_WINDOW_SECONDS,
  applyJudgement,
  advanceMissedNotes,
  FEVER_BONUSES,
  getFeverTier,
  classifyDrumHit,
  createChart,
  createScore,
  judgeInput,
  rhythmMissShield,
  rhythmPerfectBonus,
  type DrumKind,
  type DrumHand,
  type RhythmDifficulty,
  type RhythmJudgement,
} from "./rhythmCore";
import { savedAvatarEffects } from "../../../../features/avatar/savedEffects";
import "./rhythm.css";

type Phase = "ready" | "starting" | "playing" | "paused" | "result";
const PAUSE_LIMIT_SECONDS = RHYTHM_PAUSE_LIMIT_SECONDS;
// A missed note is counted this long after its window closes: a strike made just
// in time can still be on its way from the keyboard or screen.
const MISS_GRACE_SECONDS = 0.04;
// A timer this late means the page was busy, with strikes waiting behind it.
const LATE_WAKE_MS = 16;
// The combos that raise the fever; each is cheered once.
const FEVER_COMBOS = [10, 20, 50, 100];
// The server refuses a challenge start within 5 s of the previous one.
const CHALLENGE_RESTART_COOLDOWN_MS = 5500;
const DIFFICULTIES: { id: RhythmDifficulty; name: string }[] = [
  { id: "easy", name: "중모리 장단" },
  { id: "normal", name: "자진모리 장단" },
  { id: "hard", name: "휘모리 장단" },
];
// Practice lists the songs of one kind at a time.
const SONG_GROUPS: { name: string; songIds: readonly string[] }[] = [
  { name: "아리랑", songIds: ["arirang", "jindo-arirang", "miryang-arirang"] },
  { name: "민요", songIds: ["doraji", "taepyeongga"] },
  { name: "창작곡", songIds: ["eolssu-run", "harvest-yard", "our-landscape"] },
  {
    name: "크리스마스",
    songIds: ["jingle-bells", "silent-night", "merry-christmas"],
  },
];
const JUDGEMENT_TEXT = {
  perfect: "지화자 좋다!",
  good: "얼씨구",
  ok: "좋다",
  miss: "어이쿠",
};
// Shown when the avatar's pet forgives an 어이쿠.
const SHIELD_TEXT = "펫이 막았다!";
// Only the top 36% of the drum shows (--rh-drum-show), so the targets sit low
// and wide, toward the player's hands. Rim targets sit on the middle of the
// painted rim band at 11 and 1 o'clock (radius 0.415, 30° from the top), well
// above the center targets; the mallet heads rest beside the center targets.
const HIT_SPOTS = [
  { kind: "rim", hand: "left", x: 0.293, y: 0.141, key: "Z" },
  { kind: "rim", hand: "right", x: 0.707, y: 0.141, key: "X" },
  { kind: "center", hand: "left", x: 0.355, y: 0.285, key: "←" },
  { kind: "center", hand: "right", x: 0.645, y: 0.285, key: "→" },
] as const;

export default function RhythmGame({
  preview = false,
  playable = true,
}: {
  preview?: boolean;
  playable?: boolean;
}) {
  const { config, userData } = useAuth();
  // The saved avatar's bonus to the 지화자 좋다! window. A challenge replaces it
  // with the value the server fixed for that run.
  const savedPerfectBonus = rhythmPerfectBonus(
    savedAvatarEffects(userData)["rhythm-perfect"],
  );
  const perfectBonus = useRef(0);
  // 어이쿠 the saved avatar's pet forgives; a challenge uses the server's value.
  const savedMissShield = rhythmMissShield(
    savedAvatarEffects(userData)["rhythm-shield"],
  );
  const missShield = useRef(0);
  const rankingRun = useRef<{
    requestId: string;
    songId: string;
    difficulty: string;
    sessionId?: string;
    events: RhythmRankingEvent[];
    endTime?: number;
    missLimit: number;
    paid: boolean;
  } | null>(null);
  const rankingSaveBusy = useRef(false);
  const [rankingSave, setRankingSave] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [songId, setSongId] = useState(RHYTHM_SONGS[0].id);
  const [mode, setMode] = useState<"practice" | "challenge">("practice");
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [pauseLeft, setPauseLeft] = useState(PAUSE_LIMIT_SECONDS);
  const [challenge, setChallenge] = useState<RhythmChallengeState | null>(null);
  const [challengeLoading, setChallengeLoading] = useState(false);
  const challengeLoadingRef = useRef(false);
  const [feedbackPoints, setFeedbackPoints] = useState(0);
  const [failedChallenge, setFailedChallenge] = useState(false);
  const [rankingSkipped, setRankingSkipped] = useState(false);
  const runMissLimit = useRef(Infinity);
  const runEndTime = useRef(0);
  const [difficulty, setDifficulty] = useState<RhythmDifficulty>("normal");
  const [phase, setPhase] = useState<Phase>("ready");
  const phaseRef = useRef<Phase>("ready");
  const playableRef = useRef(playable);
  playableRef.current = playable;
  // Beats left before the song begins; Infinity until its clock runs.
  const [countIn, setCountIn] = useState(Infinity);
  const progressRef = useRef<HTMLProgressElement>(null);
  const [score, setScore] = useState(createScore);
  const [feedback, setFeedback] = useState("");
  const [feedbackGrade, setFeedbackGrade] = useState<RhythmJudgement | null>(
    null,
  );
  const [collected, setCollected] = useState<CollectedNote[]>([]);
  const [arrivalId, setArrivalId] = useState(0);
  const [compactEffects, setCompactEffects] = useState(false);
  const pulseRef = useRef<HTMLDivElement>(null);
  const compactFlightRef = useRef<HTMLDivElement>(null);
  const compactFlight = useRef<ReturnType<typeof createCompactFlight> | null>(
    null,
  );
  const mallets = useRef<Partial<Record<DrumHand, HTMLImageElement | null>>>(
    {},
  );
  const hitLineRef = useRef<HTMLDivElement>(null);
  const touchSurface = useRef<HTMLDivElement>(null);
  const touchBounds = useRef<DOMRect | null>(null);
  const flightGeometry = useRef<{
    hitX: number;
    hitY: number;
    laneWidth: number;
    targetX: number;
    targetY: number;
  } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(0);
  const scoreTargetRef = useRef<HTMLElement>(null);
  const [lastStrike, setLastStrike] = useState<{
    kind: DrumKind;
    id: number;
  } | null>(null);
  useEffect(() => {
    if (!compactEffects || phase !== "playing") return;
    const element = compactFlightRef.current;
    if (!element) return;
    const flight = createCompactFlight(element, () =>
      replayStroke(scoreTargetRef.current, "score-arrival", ARRIVAL_FRAMES),
    );
    compactFlight.current = flight;
    return () => {
      flight.dispose();
      compactFlight.current = null;
    };
  }, [compactEffects, phase]);
  const [effects, setEffects] = useState<
    {
      id: number;
      kind: DrumKind;
      grade: RhythmJudgement | "tap";
      x: number;
      y: number;
    }[]
  >([]);
  const strikeId = useRef(0);
  const laneSync = useRef<(() => void) | null>(null);
  const frameProbe = useRef({ active: false, stalled: 0, frame: 0 });
  const drumArtRef = useRef<HTMLDivElement>(null);
  const mascotRef = useRef<HTMLDivElement>(null);
  const [feedbackId, setFeedbackId] = useState(0);
  const [error, setError] = useState("");
  // A student challenge restart abandons a run already paid for, so it asks first.
  const [restartConfirm, setRestartConfirm] = useState(false);
  const restartConfirmRef = useRef(false);
  const restartCancelRef = useRef<HTMLButtonElement>(null);
  const [restartLocked, setRestartLocked] = useState(false);
  const restartUnlockTimer = useRef(0);
  const restartTitleId = useId();
  const restartDescriptionId = useId();
  // A paid challenge start spends Wis, so the lobby asks first: switching to a
  // challenge moves the start button onto where the 장단 buttons were.
  const [paidStartConfirm, setPaidStartConfirm] = useState(false);
  const paidStartCancelRef = useRef<HTMLButtonElement>(null);
  const startButtonRef = useRef<HTMLButtonElement>(null);
  const paidStartTitleId = useId();
  const paidStartDescriptionId = useId();
  // Rhythm is played by listening to the chart. Another game's background
  // music preference must not silently mute a new rhythm session.
  const [muted, setMuted] = useState(false);
  const [offset, setOffset] = useState(0);
  const audio = useRef<RhythmAudio | null>(null);
  const judged = useRef(new Set<string>());
  const blockedUntil = useRef(0);
  // Song time up to which strikes and misses are settled; it never goes back.
  const settledUntil = useRef(-Infinity);
  const scoreRef = useRef(createScore());
  const generation = useRef(0);
  const gameRef = useRef<HTMLElement>(null);
  const resultRef = useRef<HTMLHeadingElement>(null);
  const calibrationRef = useRef<HTMLDetailsElement>(null);
  // A challenge plays the version its week is ranked on; practice the current one.
  const song =
    (mode === "challenge" && challenge
      ? rhythmSongForWeek(songId, challenge.weekId)
      : undefined) ||
    RHYTHM_SONGS.find((item) => item.id === songId) ||
    RHYTHM_SONGS[0];
  const songGroup = SONG_GROUPS.find((group) =>
    group.songIds.includes(song.id),
  );
  const lobbySongs =
    mode === "challenge"
      ? RHYTHM_SONGS.filter((item) => item.id === challenge?.songId)
      : songGroup
        ? songGroup.songIds.flatMap((id) =>
            RHYTHM_SONGS.filter((item) => item.id === id),
          )
        : RHYTHM_SONGS;
  const chart = useMemo(
    () => createChart(song, difficulty),
    [song, difficulty],
  );
  const setGamePhase = useCallback((value: Phase) => {
    phaseRef.current = value;
    if (value === "paused") setPauseLeft(PAUSE_LIMIT_SECONDS);
    setPhase(value);
  }, []);

  const selectChallenge = async () => {
    if (challengeLoadingRef.current || !playableRef.current) return;
    const token = generation.current;
    challengeLoadingRef.current = true;
    setChallengeLoading(true);
    setError("");
    try {
      const state = await getRhythmChallengeState(config);
      if (token !== generation.current) return;
      setChallenge(state);
      setPaidStartConfirm(false);
      rankingRun.current = null;
      setSongId(state.songId);
      setDifficulty((current) => (current === "hard" ? "hard" : "normal"));
      setMode("challenge");
    } catch {
      if (token === generation.current)
        setError(
          "이번 주 도전을 확인하지 못했습니다. 도전 버튼을 다시 눌러 주세요.",
        );
    } finally {
      challengeLoadingRef.current = false;
      if (token === generation.current) setChallengeLoading(false);
    }
  };

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const panel = calibrationRef.current;
      if (panel?.open && !panel.contains(event.target as Node))
        panel.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && calibrationRef.current?.open) {
        event.preventDefault();
        event.stopPropagation();
        calibrationRef.current.open = false;
        calibrationRef.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, []);
  useEffect(() => {
    audio.current?.setVolume(muted ? 0 : 0.65);
  }, [muted]);
  useEffect(
    () => () => {
      generation.current++;
      audio.current?.dispose();
      window.clearTimeout(restartUnlockTimer.current);
    },
    [],
  );
  useEffect(() => {
    if (phase === "result") resultRef.current?.focus();
  }, [phase]);
  useEffect(() => {
    const canvas = canvasRef.current!;
    const observer = new ResizeObserver(() => {
      setCanvasWidth(canvas.clientWidth);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const pause = useCallback(() => {
    // A challenge keeps real time: its song continues through the pause key,
    // another window, a hidden tab, the ranking and screen changes.
    if (phaseRef.current !== "playing" || modeRef.current === "challenge")
      return;
    const player = audio.current;
    const token = generation.current;
    setGamePhase("paused");
    void player?.pause().catch(() => {
      if (token !== generation.current || audio.current !== player) return;
      player.dispose();
      audio.current = null;
      setError("소리가 중단되었습니다. 곡을 다시 시작해 주세요.");
    });
  }, [setGamePhase]);
  const stage = useRhythmStage(gameRef, pause);
  const portraitRef = useRef(stage.portrait);
  portraitRef.current = stage.portrait;
  useEffect(() => {
    if (!playable) pause();
  }, [playable, pause]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) pause();
    };
    const key = (event: KeyboardEvent) => {
      if (event.code === "Escape") pause();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("blur", pause);
    window.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("blur", pause);
      window.removeEventListener("keydown", key);
    };
  }, [pause]);

  const start = async (paid = false) => {
    if (
      phaseRef.current === "starting" ||
      !playableRef.current ||
      portraitRef.current
    )
      return;
    if (
      mode === "challenge" &&
      (!challenge || (challenge.freeRemaining === 0 && !paid && !preview))
    )
      return;
    const newRun = phaseRef.current !== "ready";
    const token = ++generation.current;
    audio.current?.dispose();
    const player = new RhythmAudio();
    audio.current = player;
    judged.current = new Set();
    blockedUntil.current = 0;
    settledUntil.current = -Infinity;
    scoreRef.current = createScore();
    setScore(scoreRef.current);
    setCountIn(Infinity);
    setFeedback("");
    setFeedbackGrade(null);
    setFeedbackPoints(0);
    setFailedChallenge(false);
    setRankingSkipped(false);
    runMissLimit.current =
      mode === "challenge" ? challenge!.missLimit : Infinity;
    runEndTime.current = 0;
    setCollected([]);
    setCompactEffects(false);
    cancelAnimationFrame(frameProbe.current.frame);
    frameProbe.current = { active: false, stalled: 0, frame: 0 };
    setArrivalId(0);
    setLastStrike(null);
    setEffects([]);
    setError("");
    setRestartConfirm(false);
    setPaidStartConfirm(false);
    setGamePhase("starting");
    setRankingSave("idle");
    if (
      !preview &&
      mode === "challenge" &&
      (newRun ||
        !rankingRun.current ||
        rankingRun.current.songId !== songId ||
        rankingRun.current.difficulty !== difficulty)
    ) {
      rankingRun.current = {
        requestId: crypto.randomUUID(),
        songId,
        difficulty,
        events: [],
        missLimit: challenge!.missLimit,
        paid,
      };
    }
    if (mode === "practice" || preview) rankingRun.current = null;
    perfectBonus.current = savedPerfectBonus;
    missShield.current = savedMissShield;
    try {
      await player.start(
        song,
        muted ? 0 : 0.65,
        preview || mode === "practice"
          ? undefined
          : async () => {
              const run = rankingRun.current!;
              const saved = await startRhythmRankingGame(config, {
                requestId: run.requestId,
                songId: run.songId,
                difficulty: run.difficulty,
                paid: run.paid,
                chartVersion: song.arrangement ? 2 : 1,
                songCount: RHYTHM_SONGS.length,
              });
              window.clearTimeout(restartUnlockTimer.current);
              setRestartLocked(true);
              restartUnlockTimer.current = window.setTimeout(
                () => setRestartLocked(false),
                CHALLENGE_RESTART_COOLDOWN_MS,
              );
              if (token !== generation.current || rankingRun.current !== run)
                return false;
              run.sessionId = saved.sessionId;
              run.missLimit = saved.missLimit;
              perfectBonus.current = rhythmPerfectBonus(saved.perfectBonus);
              missShield.current = rhythmMissShield(saved.missShield);
              runMissLimit.current = saved.missLimit;
              setChallenge((state) =>
                state
                  ? { ...state, freeRemaining: saved.freeRemaining }
                  : state,
              );
              run.events = [];
              return playableRef.current;
            },
      );
      if (token !== generation.current) {
        player.dispose();
        return;
      }
      if (
        mode !== "challenge" &&
        (document.hidden || !playableRef.current || portraitRef.current)
      ) {
        await player.pause();
        if (token !== generation.current) return;
        setGamePhase("paused");
      } else setGamePhase("playing");
      gameRef.current?.focus({ preventScroll: true });
      if (!stage.fullscreen)
        gameRef.current?.scrollIntoView({
          block: "start",
          behavior: "instant",
        });
    } catch (reason) {
      if (token !== generation.current) return;
      player.dispose();
      setGamePhase("ready");
      const code =
        typeof reason === "object" && reason && "code" in reason
          ? String(reason.code)
          : "";
      const message =
        typeof reason === "object" && reason && "message" in reason
          ? String(reason.message)
          : "";
      setError(
        code.includes("resource-exhausted")
          ? "무료 도전 횟수 또는 위스 잔액을 확인해 주세요."
          : message.includes("새로 고친")
            ? "새 곡이 반영되었습니다. 화면을 새로 고친 뒤 다시 도전해 주세요."
            : "연주를 시작하지 못했습니다. 연결 상태를 확인한 뒤 다시 시작해 주세요.",
      );
    }
  };
  const resume = async () => {
    if (
      phaseRef.current !== "paused" ||
      !audio.current ||
      !playableRef.current ||
      portraitRef.current
    )
      return;
    const token = ++generation.current;
    const player = audio.current;
    setGamePhase("starting");
    try {
      if (token !== generation.current) return;
      if (!playableRef.current) {
        setGamePhase("paused");
        return;
      }
      await player.resume();
      if (token !== generation.current) return;
      if (
        mode !== "challenge" &&
        (document.hidden || !playableRef.current || portraitRef.current)
      ) {
        await player.pause();
        if (token !== generation.current) return;
        setGamePhase("paused");
        return;
      }
      blockedUntil.current = 0;
      setGamePhase("playing");
      setError("");
      gameRef.current?.focus({ preventScroll: true });
    } catch {
      if (token === generation.current) {
        player.dispose();
        audio.current = null;
        setGamePhase("paused");
        setError(
          "소리를 다시 시작하지 못했습니다. 곡 고르기로 돌아가 다시 시작해 주세요.",
        );
      }
    }
  };
  const resumeRef = useRef(resume);
  resumeRef.current = resume;
  // A practice pause ends by itself. Only seconds on the visible pause screen
  // count, so a hidden tab or an open ranking never restarts the sound.
  useEffect(() => {
    if (phase !== "paused" || mode === "challenge") return;
    let left = PAUSE_LIMIT_SECONDS;
    const timer = window.setInterval(() => {
      if (
        document.hidden ||
        !document.hasFocus() ||
        !audio.current ||
        !playableRef.current ||
        portraitRef.current ||
        gameRef.current?.querySelector(
          '.weplay-ranking-launch[aria-expanded="true"]',
        )
      )
        return;
      left -= 1;
      setPauseLeft(Math.max(0, left));
      if (left <= 0) void resumeRef.current();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, mode]);
  const saveRanking = useCallback(async () => {
    const run = rankingRun.current;
    if (preview || !run?.sessionId || rankingSaveBusy.current) return;
    rankingSaveBusy.current = true;
    setRankingSave("saving");
    try {
      const result = await finishRhythmRankingGame(config, {
        sessionId: run.sessionId,
        events: run.events,
        endTime: run.endTime ?? runEndTime.current,
      });
      if (rankingRun.current === run) {
        setRankingSave("saved");
        setRankingSkipped(result.rankingSkipped === true);
      }
    } catch {
      if (rankingRun.current === run) setRankingSave("error");
    } finally {
      rankingSaveBusy.current = false;
    }
  }, [preview, config?.year, config?.semester]);
  const finish = useCallback(
    (endTime: number, failed = false) => {
      if (phaseRef.current === "result") return;
      runEndTime.current = endTime;
      if (rankingRun.current) rankingRun.current.endTime = endTime;
      setFailedChallenge(failed);
      audio.current?.stop();
      setGamePhase("result");
      setFeedback("");
      void saveRanking();
    },
    [setGamePhase, saveRanking],
  );
  // Only the frame that draws a strike is timed, against the frame after it.
  // Three strikes in a row whose frame takes 40ms or longer switch to compact
  // effects for the rest of this run; one late frame can be startup or rotation.
  const sampleFrames = useCallback(() => {
    const probe = frameProbe.current;
    if (probe.active) return;
    probe.active = true;
    probe.frame = requestAnimationFrame((drawn) => {
      probe.frame = requestAnimationFrame((next) => {
        probe.active = false;
        if (phaseRef.current !== "playing") return;
        probe.stalled = next - drawn >= 40 ? probe.stalled + 1 : 0;
        if (probe.stalled < 3) return;
        setCompactEffects(true);
        setCollected([]);
        setEffects([]);
        setLastStrike(null);
      });
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(frameProbe.current.frame), []);
  useEffect(() => {
    if (phase !== "playing") return;
    let timer = 0;
    let dueAt = Infinity;
    let lastDisplayTime = -Infinity;
    let previousCount = -1;
    const beatSeconds = 60 / song.bpm;
    let active = true;
    let recovering = false;
    // The browser held the sound, not the player. Continue as soon as the page
    // is shown again; if the browser refuses, the player continues by hand.
    const recover = (player: RhythmAudio) => {
      if (recovering || document.hidden) return;
      recovering = true;
      void player.recover().then((running) => {
        recovering = false;
        if (
          running ||
          !active ||
          audio.current !== player ||
          phaseRef.current !== "playing"
        )
          return;
        setGamePhase("paused");
        setError("소리가 멈췄습니다. 계속 연주를 눌러 주세요.");
      });
    };
    // No frame loop: wake at the next miss deadline, count-in digit or progress
    // step. The main thread then renders only when the screen changes, and a
    // hidden challenge still ends on time.
    const wake = () => {
      window.clearTimeout(timer);
      const player = audio.current;
      if (!active || phaseRef.current !== "playing" || !player) return;
      // Let the strikes a busy page held back be judged before any miss.
      const late = !document.hidden && performance.now() - dueAt > LATE_WAKE_MS;
      dueAt = Infinity;
      if (late) {
        timer = window.setTimeout(wake, 0);
        return;
      }
      if (player.state !== "running" || !playableRef.current) {
        if (modeRef.current !== "challenge") {
          pause();
          return;
        }
        recover(player);
        timer = window.setTimeout(wake, 250);
        return;
      }
      const time = player.currentTime;
      const missedUntil = time - offset / 1000 - MISS_GRACE_SECONDS;
      const advanced = advanceMissedNotes(
        chart,
        judged.current,
        scoreRef.current,
        missedUntil,
        runMissLimit.current,
        missShield.current,
      );
      const next = advanced.score;
      if (next !== scoreRef.current) {
        const shielded = next.miss === scoreRef.current.miss;
        setFeedback(shielded ? SHIELD_TEXT : JUDGEMENT_TEXT.miss);
        setFeedbackGrade(shielded ? "good" : "miss");
        setFeedbackId((value) => value + 1);
        scoreRef.current = next;
        setScore(next);
        settledUntil.current = Math.max(settledUntil.current, missedUntil);
      }
      const remaining = Math.max(
        0,
        Math.ceil((COUNT_IN_SECONDS - time) / beatSeconds - 1e-3),
      );
      if (remaining !== previousCount) {
        previousCount = remaining;
        setCountIn(remaining);
      }
      if (time - lastDisplayTime >= 0.1 || time < lastDisplayTime) {
        lastDisplayTime = time;
        if (progressRef.current)
          progressRef.current.value = Math.max(0, time - COUNT_IN_SECONDS);
      }
      if (advanced.terminated) {
        finish(advanced.endedAt, true);
        return;
      }
      const end = song.duration + Math.max(0, offset / 1000);
      if (time >= end) {
        finish(song.duration);
        return;
      }
      let due = Math.min(end, time + 0.25);
      if (remaining)
        due = Math.min(due, COUNT_IN_SECONDS - (remaining - 1) * beatSeconds);
      const pending = chart.find((note) => !judged.current.has(note.id));
      if (pending)
        due = Math.min(
          due,
          pending.time +
            HIT_WINDOW_SECONDS +
            MISS_GRACE_SECONDS +
            offset / 1000 +
            0.002,
        );
      const wait = Math.max(4, (due - time) * 1000);
      dueAt = performance.now() + wait;
      timer = window.setTimeout(wake, wait);
    };
    wake();
    // Timers are slowed while a tab is hidden; catch up the moment it returns.
    document.addEventListener("visibilitychange", wake);
    return () => {
      active = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [
    phase,
    chart,
    song.bpm,
    song.duration,
    offset,
    finish,
    pause,
    setGamePhase,
  ]);

  const noteWidth = Math.min(106, Math.max(72, canvasWidth * 0.08));
  const closestNoteGap = useMemo(
    () =>
      chart.reduce(
        (gap, note, index) =>
          index ? Math.min(gap, note.time - chart[index - 1].time) : gap,
        2.4,
      ),
    [chart],
  );
  // Larger notes retain a clear gap even in the fastest chart on a small screen.
  const laneTravelSeconds = Math.min(
    2.4,
    Math.max(
      0.55,
      ((canvasWidth - 64) * 0.78 * closestNoteGap) / (noteWidth + 8),
    ),
  );
  useEffect(() => {
    if (phase !== "playing") return;
    const canvas = canvasRef.current;
    const marker = hitLineRef.current;
    const lane = marker?.parentElement;
    const scoreGroup = scoreTargetRef.current?.parentElement;
    if (!canvas || !marker || !lane || !scoreGroup) return;
    // Store stage-local coordinates. Scrolling moves the whole stage together,
    // and size/font/fullscreen changes refresh the cache outside the input path.
    const measure = () => {
      touchBounds.current =
        touchSurface.current?.getBoundingClientRect() ?? null;
      const scoreTarget = scoreTargetRef.current;
      if (!scoreTarget) return;
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const center = (element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        const point = rhythmPointerPosition(
          bounds,
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
          stage.rotated,
        );
        return { x: point.x * width, y: point.y * height };
      };
      const hit = center(marker);
      const target = center(scoreTarget);
      flightGeometry.current = {
        hitX: hit.x,
        hitY: hit.y,
        laneWidth: lane.clientWidth,
        targetX: target.x,
        targetY: target.y,
      };
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [canvas, lane, scoreGroup]) observer.observe(element);
    if (touchSurface.current) observer.observe(touchSurface.current);
    const invalidatePosition = () => {
      touchBounds.current = null;
    };
    window.addEventListener("scroll", invalidatePosition, true);
    window.addEventListener("resize", invalidatePosition);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", invalidatePosition, true);
      window.removeEventListener("resize", invalidatePosition);
      touchBounds.current = null;
      flightGeometry.current = null;
    };
  }, [phase, stage.rotated, stage.fullscreen]);

  const strike = useCallback(
    (
      kind: DrumKind,
      hand: DrumHand,
      event: Pick<Event, "timeStamp">,
      point?: { x: number; y: number },
    ) => {
      if (
        phaseRef.current !== "playing" ||
        !playableRef.current ||
        portraitRef.current ||
        !audio.current ||
        audio.current.state !== "running"
      )
        return;
      // Judged at the moment it was struck, however late the page handles it.
      const now = Math.max(
        audio.current.timeOf(event) - offset / 1000,
        settledUntil.current,
      );
      settledUntil.current = now;
      const advanced = advanceMissedNotes(
        chart,
        judged.current,
        scoreRef.current,
        now,
        runMissLimit.current,
        missShield.current,
      );
      if (advanced.score !== scoreRef.current) {
        const shielded = advanced.score.miss === scoreRef.current.miss;
        setScore(advanced.score);
        setFeedback(shielded ? SHIELD_TEXT : JUDGEMENT_TEXT.miss);
        setFeedbackGrade(shielded ? "good" : "miss");
        setFeedbackId((value) => value + 1);
      }
      scoreRef.current = advanced.score;
      if (advanced.terminated) {
        setScore(advanced.score);
        finish(advanced.endedAt, true);
        return;
      }
      if (rankingRun.current?.sessionId)
        rankingRun.current.events.push({
          time: now,
          kind,
          hand,
        });
      audio.current.hit(kind);
      const id = ++strikeId.current;
      const mallet = mallets.current[hand];
      if (mallet) {
        mallet.dataset.strikeId = String(id);
        mallet.dataset.kind = kind;
        replayStroke(
          mallet,
          `rhythm-mallet-${kind}`,
          MALLET_FRAMES[hand][kind],
        );
      }
      replayStroke(drumArtRef.current, "drum", DRUM_FRAMES);
      replayStroke(mascotRef.current, kind, MASCOT_FRAMES[kind]);
      const input = judgeInput(
        chart,
        judged.current,
        kind,
        hand,
        now,
        blockedUntil.current,
        perfectBonus.current,
      );
      blockedUntil.current = input.blockedUntil;
      const { note, judgement } = input;
      const grade = judgement === "ignored" ? "tap" : judgement;
      const spot = HIT_SPOTS.find(
        (item) => item.kind === kind && item.hand === hand,
      )!;
      const { x, y } = point ?? spot;
      if (compactEffects) {
        const pulse = pulseRef.current;
        if (pulse) {
          pulse.style.left = `${x * 100}%`;
          pulse.style.top = `${y * 100}%`;
          pulse.dataset.grade = grade;
          replayStroke(pulse, "pulse", PULSE_FRAMES);
        }
      } else {
        sampleFrames();
        setLastStrike({ kind, id });
        setEffects((previous) => [
          ...previous.slice(-7),
          { id, kind, grade, x, y },
        ]);
      }
      if (judgement === "ignored") return;
      const previousScore = scoreRef.current.score;
      const previousMisses = scoreRef.current.miss;
      scoreRef.current = applyJudgement(
        scoreRef.current,
        judgement,
        missShield.current,
      );
      const shielded =
        judgement === "miss" && scoreRef.current.miss === previousMisses;
      const earnedPoints = scoreRef.current.score - previousScore;
      setFeedbackPoints(earnedPoints);
      setScore(scoreRef.current);
      setFeedback(shielded ? SHIELD_TEXT : JUDGEMENT_TEXT[judgement]);
      setFeedbackGrade(shielded ? "good" : judgement);
      setFeedbackId((value) => value + 1);
      if (scoreRef.current.miss >= runMissLimit.current) {
        finish(now, true);
        return;
      }
      if (!note || judgement === "miss") return;
      const geometry = flightGeometry.current;
      if (geometry) {
        const x =
          geometry.hitX +
          ((note.time - now) * geometry.laneWidth * 0.78) / laneTravelSeconds;
        const flight = {
          id,
          kind,
          hand,
          grade: judgement,
          x,
          y: geometry.hitY,
          dx: geometry.targetX - x,
          dy: geometry.targetY - geometry.hitY,
          points: earnedPoints,
        };
        if (compactEffects) {
          compactFlight.current?.play(flight);
        } else {
          setCollected((items) => [...items.slice(-11), flight]);
        }
      }
      judged.current.add(note.id);
      laneSync.current?.();
    },
    [chart, offset, laneTravelSeconds, finish, compactEffects, sampleFrames],
  );
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.target instanceof Element &&
          event.target.closest("input,select,textarea,[contenteditable]"))
      )
        return;
      const kind =
        event.code === "ArrowLeft" || event.code === "ArrowRight"
          ? "center"
          : event.code === "KeyZ" || event.code === "KeyX"
            ? "rim"
            : null;
      if (
        kind &&
        phaseRef.current === "playing" &&
        !restartConfirmRef.current
      ) {
        event.preventDefault();
        strike(
          kind,
          event.code === "ArrowLeft" || event.code === "KeyZ"
            ? "left"
            : "right",
          event,
        );
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [strike]);

  const reset = () => {
    generation.current++;
    audio.current?.dispose();
    audio.current = null;
    blockedUntil.current = 0;
    setGamePhase("ready");
    setCountIn(Infinity);
    setError("");
    setEffects([]);
    setCollected([]);
    setRestartConfirm(false);
    setPaidStartConfirm(false);
    rankingRun.current = null;
    setRankingSave("idle");
  };
  // 다시하기 ends the current run and starts the same song and 장단 again.
  // A student challenge abandons a run the server never records, and the new
  // run uses a free try or 50위스, so it is confirmed first.
  const restartNeedsConfirm = mode === "challenge" && !preview;
  const restartPaid = restartNeedsConfirm && challenge?.freeRemaining === 0;
  const restartDisabled =
    !playable || (restartNeedsConfirm && (restartLocked || !challenge));
  const restartShown =
    restartConfirm && (phase === "playing" || phase === "paused");
  restartConfirmRef.current = restartShown;
  const requestRestart = () => {
    if (
      restartDisabled ||
      (phaseRef.current !== "playing" && phaseRef.current !== "paused")
    )
      return;
    if (restartNeedsConfirm) setRestartConfirm(true);
    else void start();
  };
  const cancelRestart = () => {
    setRestartConfirm(false);
    gameRef.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (restartShown) restartCancelRef.current?.focus({ preventScroll: true });
  }, [restartShown]);
  const startNeedsPayment =
    mode === "challenge" && !preview && challenge?.freeRemaining === 0;
  const paidStartShown =
    paidStartConfirm && phase === "ready" && startNeedsPayment;
  const requestStart = () => {
    if (startNeedsPayment) setPaidStartConfirm(true);
    else void start();
  };
  const cancelPaidStart = () => {
    setPaidStartConfirm(false);
    startButtonRef.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (paidStartShown)
      paidStartCancelRef.current?.focus({ preventScroll: true });
  }, [paidStartShown]);
  const active =
    phase === "playing" || phase === "paused" || phase === "starting";
  // A challenge only shows this screen when the browser itself held the sound.
  const pauseTimed =
    phase === "paused" && mode !== "challenge" && !!audio.current;
  const accuracyTotal = Math.max(
    chart.length,
    score.perfect + score.good + score.ok + score.miss,
  );
  const accuracy = accuracyTotal
    ? Math.round(
        ((score.perfect + score.good * 0.65 + score.ok * 0.3) / accuracyTotal) *
          100,
      )
    : 0;
  const feverTier = getFeverTier(score.combo);
  // Loading and the count-in show every tier's painted flames once at 1%
  // opacity, so the browser's one-time GPU setup for them is done before the
  // first fever ignites mid-song.
  const feverWarmup =
    (phase === "starting" || (phase === "playing" && countIn > 0)) &&
    feverTier === 0 &&
    !compactEffects;
  const sparkTier = feverTier || (feverWarmup ? 4 : 0);

  return (
    <section
      ref={gameRef}
      className={`rhythm-game rhythm-game--${phase}${stage.fullscreen ? " rhythm-game--fullscreen" : ""}${stage.rotated ? " rhythm-game--rotated" : ""}`}
      style={
        {
          "--rh-canvas-width": `${stage.width}px`,
          "--rh-canvas-height": `${stage.height}px`,
          "--rh-background": `url("${rhythmAsset("bg-stage")}")`,
          "--rh-plaque": `url("${rhythmAsset("button-plaque")}")`,
          "--rh-start-plaque": `url("${rhythmAsset("start-plaque")}")`,
        } as CSSProperties
      }
      tabIndex={-1}
      aria-label="덩기덕 쿵더Rock 경기장"
      data-fever={active ? feverTier : 0}
      data-fever-warmup={feverWarmup ? true : undefined}
      data-compact-effects={active && compactEffects ? true : undefined}
      data-mode={mode}
    >
      <div className="rhythm-canvas" ref={canvasRef}>
        <WeplayRanking
          gameId="gungdeok-rock"
          portal={preview ? "teacher" : "student"}
          initialCategory={`${songId}:${difficulty === "easy" ? "normal" : difficulty}`}
          disabled={
            !playable ||
            phase === "starting" ||
            (mode === "challenge" && phase === "playing") ||
            rankingSave === "saving"
          }
          onOpen={pause}
        />
        {stage.portrait ? (
          <div className="rhythm-orientation-gate" role="status">
            <RhythmMascot />
            <h2>
              <RhythmBrand />
            </h2>
            <RhythmOrientationGuide />
            <p>가로로 돌리거나 전체 화면으로 시작하세요.</p>
            <button
              className="rhythm-primary"
              type="button"
              onClick={() => void stage.enter()}
            >
              전체 화면으로 열기
            </button>
          </div>
        ) : (
          <>
            <div className="rhythm-stage-top">
              <div className="rhythm-stage-lead">
                {/* Every Weplay game keeps its fullscreen toggle at the top-left corner. */}
                <button
                  type="button"
                  className="rhythm-tool rhythm-icon-button rhythm-fullscreen"
                  onClick={() =>
                    stage.fullscreen ? stage.exit() : void stage.enter()
                  }
                  aria-label={
                    stage.fullscreen ? "전체 화면 나가기" : "전체 화면"
                  }
                >
                  <RhythmIcon name={stage.fullscreen ? "collapse" : "expand"} />
                </button>
                <span className="rhythm-eyebrow">
                  {preview ? "교사 미리보기" : "덩기덕 쿵더Rock"}
                </span>
              </div>
              {phase === "ready" && (
                <div
                  className="rhythm-mode-options"
                  role="group"
                  aria-label="연주 방식"
                >
                  <button
                    type="button"
                    className="rhythm-tool"
                    aria-pressed={mode === "practice"}
                    disabled={challengeLoading}
                    onClick={() => {
                      setMode("practice");
                      setPaidStartConfirm(false);
                      rankingRun.current = null;
                      setError("");
                    }}
                  >
                    연습
                  </button>
                  <button
                    type="button"
                    className="rhythm-tool"
                    aria-pressed={mode === "challenge"}
                    disabled={challengeLoading || !playable}
                    onClick={() => void selectChallenge()}
                  >
                    {challengeLoading ? "확인 중…" : "도전"}
                  </button>
                </div>
              )}
              <div className="rhythm-stage-tools">
                {phase === "ready" && (
                  <details className="rhythm-calibration" ref={calibrationRef}>
                    <summary
                      className="rhythm-tool rhythm-icon-button"
                      aria-label="소리·판정 시차"
                    >
                      ±
                    </summary>
                    <div className="rhythm-calibration-popover">
                      <label htmlFor="rhythm-offset">
                        판정 시차 {offset > 0 ? "+" : ""}
                        {offset}ms
                      </label>
                      <input
                        id="rhythm-offset"
                        type="range"
                        min={-250}
                        max={250}
                        step={10}
                        value={offset}
                        onChange={(event) =>
                          setOffset(Number(event.target.value))
                        }
                      />
                      <p>늦게 맞으면 +, 일찍 맞으면 − 방향으로 조절하세요.</p>
                    </div>
                  </details>
                )}
                {/* Pause and restart sit left of the sound, which keeps the
                    top-right corner as in every Weplay game. The how-to (i)
                    sits beside the page title, not in the game. Pausing
                    removes the leftmost button, so nothing slides under the
                    pointer; restarting keeps its button while the song loads. */}
                {phase === "playing" && mode !== "challenge" && (
                  <button
                    type="button"
                    className="rhythm-tool rhythm-icon-button"
                    onClick={pause}
                    aria-label="일시정지"
                  >
                    <RhythmIcon name="pause" />
                  </button>
                )}
                {(phase === "playing" || phase === "starting") && (
                  <button
                    type="button"
                    className="rhythm-tool rhythm-icon-button"
                    onClick={requestRestart}
                    disabled={phase !== "playing" || restartDisabled}
                    aria-label="다시하기"
                    aria-haspopup={restartNeedsConfirm ? "dialog" : undefined}
                  >
                    <RhythmIcon name="restart" />
                  </button>
                )}
                <button
                  type="button"
                  className="rhythm-tool rhythm-icon-button"
                  onClick={() => {
                    const nextMuted = !muted;
                    audio.current?.setVolume(nextMuted ? 0 : 0.65);
                    setMuted(nextMuted);
                  }}
                  aria-label={muted ? "소리 켜기" : "소리 끄기"}
                  aria-pressed={muted}
                >
                  <RhythmIcon name={muted ? "muted" : "sound"} />
                </button>
              </div>
            </div>
            {error && (
              <p className="rhythm-error" role="alert">
                {error}
              </p>
            )}
            {phase === "ready" ? (
              <div className="rhythm-lobby">
                <div className="rhythm-entry-scene">
                  <h2>
                    <RhythmBrand />
                  </h2>
                  <RhythmMascot />
                  <div className="rhythm-entry-notes" aria-hidden="true">
                    <RhythmNoteArt kind="center" />
                    <RhythmNoteArt kind="rim" />
                  </div>
                  <div className="rhythm-drum-legend">
                    <span>
                      <RhythmNoteArt kind="center" />
                      <b>가운데</b>
                      <kbd>← →</kbd>
                    </span>
                    <span>
                      <RhythmNoteArt kind="rim" />
                      <b>가장자리</b>
                      <kbd>Z X</kbd>
                    </span>
                  </div>
                </div>
                <div className="rhythm-song-panel">
                  <fieldset
                    className={
                      mode === "practice"
                        ? "rhythm-songs rhythm-songs--grouped"
                        : "rhythm-songs"
                    }
                  >
                    <legend>
                      {mode === "challenge" ? "이번 주 도전곡" : "오늘의 장단"}
                    </legend>
                    {mode === "practice" && (
                      <div
                        className="rhythm-song-groups"
                        role="group"
                        aria-label="곡 분류"
                      >
                        {SONG_GROUPS.map((group) => (
                          <button
                            type="button"
                            key={group.name}
                            aria-pressed={group === songGroup}
                            onClick={() => {
                              if (group !== songGroup)
                                setSongId(group.songIds[0]);
                            }}
                          >
                            {group.name}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="rhythm-song-list">
                      {lobbySongs.map((item) => (
                        <button
                          type="button"
                          key={item.id}
                          className={
                            item.title.length > 16
                              ? "rhythm-song rhythm-song--long rhythm-song--wide"
                              : item.title.length > 10
                                ? "rhythm-song rhythm-song--long"
                                : "rhythm-song"
                          }
                          aria-pressed={song.id === item.id}
                          onClick={() => setSongId(item.id)}
                        >
                          <span className="rhythm-song-name">
                            <strong>{item.title}</strong>
                          </span>
                          {song.id === item.id && (
                            <svg
                              className="rhythm-song-check"
                              width="26"
                              height="26"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="m5 12 4 4L19 6" />
                            </svg>
                          )}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset className="rhythm-difficulty">
                    <legend>장단</legend>
                    {DIFFICULTIES.filter(
                      (item) => mode === "practice" || item.id !== "easy",
                    ).map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        onClick={() => setDifficulty(item.id)}
                        aria-pressed={difficulty === item.id}
                      >
                        {item.name}
                      </button>
                    ))}
                  </fieldset>
                  {mode === "challenge" && challenge && (
                    <div className="rhythm-challenge-status">
                      <span>
                        {preview
                          ? "체험 · 횟수/위스 차감 없음"
                          : `오늘 무료 ${challenge.freeRemaining}/3회`}
                      </span>
                      <span>어이쿠 {challenge.missLimit}회면 종료</span>
                    </div>
                  )}
                  {(savedPerfectBonus > 0 || savedMissShield > 0) && (
                    <div className="rhythm-challenge-status rhythm-avatar-effect">
                      {savedPerfectBonus > 0 && (
                        <span>
                          아바타 효과 · 지화자 좋다! 판정 +{savedPerfectBonus}%
                        </span>
                      )}
                      {savedMissShield > 0 && (
                        <span>
                          아바타 효과 · 어이쿠 {savedMissShield}번 상쇄
                        </span>
                      )}
                    </div>
                  )}
                  <div className="rhythm-start-row">
                    <button
                      ref={startButtonRef}
                      type="button"
                      className="rhythm-primary rhythm-start-button"
                      disabled={!playable || challengeLoading}
                      aria-haspopup={startNeedsPayment ? "dialog" : undefined}
                      onClick={requestStart}
                    >
                      {mode === "practice"
                        ? "연주 시작"
                        : preview
                          ? "도전 체험 시작"
                          : challenge?.freeRemaining === 0
                            ? "50위스로 도전"
                            : "도전 시작"}{" "}
                      <RhythmIcon name="play" />
                    </button>
                  </div>
                </div>
                {paidStartShown && (
                  <div
                    className="rhythm-pause rhythm-restart-confirm"
                    role="alertdialog"
                    aria-modal="true"
                    aria-labelledby={paidStartTitleId}
                    aria-describedby={paidStartDescriptionId}
                    onKeyDown={(event) => {
                      if (event.key !== "Escape") return;
                      event.preventDefault();
                      event.stopPropagation();
                      cancelPaidStart();
                    }}
                  >
                    <h2 id={paidStartTitleId}>
                      {challenge?.paidCost ?? 50}위스로 도전할까요?
                    </h2>
                    <div
                      id={paidStartDescriptionId}
                      className="rhythm-restart-text"
                    >
                      <p>
                        <strong>
                          오늘 무료 도전을 모두 사용해{" "}
                          {challenge?.paidCost ?? 50}위스가 차감됩니다.
                        </strong>
                      </p>
                    </div>
                    <div>
                      <button
                        type="button"
                        className="rhythm-primary"
                        disabled={!playable || challengeLoading}
                        onClick={() => void start(true)}
                      >
                        {challenge?.paidCost ?? 50}위스 내고 시작
                      </button>
                      <button
                        ref={paidStartCancelRef}
                        type="button"
                        className="rhythm-tool"
                        onClick={cancelPaidStart}
                      >
                        취소
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : phase === "result" ? (
              <div className="rhythm-result">
                <RhythmMascot />
                <div className="rhythm-result-paper">
                  <span className="rhythm-eyebrow">{song.title}</span>
                  <h2 ref={resultRef} tabIndex={-1}>
                    {failedChallenge ? "도전 종료" : "한 판, 얼쑤!"}
                  </h2>
                  <strong className="rhythm-result-score">
                    {score.score.toLocaleString()}
                    <small>점</small>
                  </strong>
                  {failedChallenge && <p>어이쿠 {runMissLimit.current}회</p>}
                  <dl>
                    {[
                      ["정확도", `${accuracy}%`, ""],
                      ["최대 이어치기", score.maxCombo, ""],
                      ["지화자 좋다!", score.perfect, "perfect"],
                      ["얼씨구", score.good, "good"],
                      ["좋다", score.ok, "ok"],
                      ["어이쿠", score.miss, "miss"],
                      ...(score.shielded
                        ? [["어이쿠 상쇄", score.shielded, ""]]
                        : []),
                    ].map(([label, value, grade]) => (
                      <div key={label}>
                        <dt data-grade={grade || undefined}>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="rhythm-result-actions">
                    <button
                      type="button"
                      className="rhythm-tool"
                      onClick={reset}
                      disabled={rankingSave === "saving"}
                    >
                      곡 고르기
                    </button>
                    <button
                      type="button"
                      className="rhythm-primary"
                      disabled={!playable || rankingSave === "saving"}
                      onClick={() => {
                        if (mode === "challenge") {
                          reset();
                          void selectChallenge();
                        } else void start();
                      }}
                    >
                      한 번 더
                    </button>
                  </div>
                  {!preview && rankingSave === "saving" && (
                    <p role="status">기록을 저장하고 있습니다.</p>
                  )}
                  {rankingSkipped && (
                    <p role="status">
                      주차가 바뀌어 이번 연주는 랭킹에 반영되지 않습니다.
                    </p>
                  )}
                  {!preview && rankingSave === "error" && (
                    <div role="alert">
                      <p>기록을 저장하지 못했습니다.</p>
                      <button
                        type="button"
                        className="rhythm-tool"
                        onClick={() => void saveRanking()}
                      >
                        기록 다시 저장
                      </button>
                    </div>
                  )}
                </div>
                <div className="rhythm-confetti" aria-hidden="true">
                  {Array.from({ length: 12 }, (_, index) => (
                    <i key={index} style={{ "--i": index } as CSSProperties} />
                  ))}
                </div>
              </div>
            ) : (
              <div className="rhythm-performance">
                <div className="rhythm-scorebar">
                  <div>
                    <span>{song.title}</span>
                    <strong
                      ref={scoreTargetRef}
                      key={arrivalId}
                      className={arrivalId ? "rhythm-score-arrival" : ""}
                      data-score={score.score.toLocaleString()}
                    >
                      {score.score.toLocaleString()}
                      <small>점</small>
                    </strong>
                  </div>
                  <div className="rhythm-combo" data-hot={score.combo >= 10}>
                    <span>
                      {feverTier
                        ? `피버 +${FEVER_BONUSES[feverTier] * 100}%`
                        : "이어치기"}
                    </span>
                    <span className="rhythm-combo-count">
                      <RhythmComboFire tier={feverTier} />
                      <strong key={compactEffects ? "compact" : score.combo}>
                        {score.combo}
                        <small>콤보</small>
                      </strong>
                    </span>
                  </div>
                  {mode === "challenge" && (
                    <div className="rhythm-miss-counter">
                      <span>어이쿠</span>
                      <strong>
                        {score.miss}
                        <small>/{runMissLimit.current}</small>
                      </strong>
                    </div>
                  )}
                </div>
                <progress
                  className="rhythm-progress"
                  ref={progressRef}
                  value={0}
                  max={song.duration - COUNT_IN_SECONDS}
                  aria-label="연주 진행"
                />
                <div className="rhythm-play-field">
                  <div className="rhythm-lane-wrap">
                    <RhythmBeltFire tier={feverTier} />
                    <div
                      className="rhythm-lanes"
                      role="img"
                      aria-label="오른쪽에서 왼쪽으로 오는 한 줄 악보: 주홍 쿵, 남색 덕"
                    >
                      <div className="rhythm-lane-thread" />
                      {sparkTier >= 3 && <RhythmLaneSparks tier={sparkTier} />}
                      <div className="rhythm-hit-line" ref={hitLineRef}>
                        <svg viewBox="0 0 100 100" aria-hidden="true">
                          <path d="M50 5Q63 18 70 12Q72 28 88 30Q82 42 95 50Q82 63 88 70Q72 72 70 88Q58 82 50 95Q37 82 30 88Q28 72 12 70Q18 58 5 50Q18 37 12 30Q28 28 30 12Q42 18 50 5Z" />
                          <circle cx="50" cy="50" r="28" />
                          <circle cx="50" cy="50" r="20" />
                        </svg>
                      </div>
                      <RhythmLaneNotes
                        chart={chart}
                        audio={audio}
                        judged={judged}
                        playing={phase === "playing"}
                        offset={offset}
                        travelSeconds={laneTravelSeconds}
                        sync={laneSync}
                      />
                      {lastStrike && (
                        <div
                          key={lastStrike.id}
                          className={`rhythm-target-ripple rhythm-target-ripple--${lastStrike.kind}`}
                        />
                      )}
                    </div>
                    <div className="rhythm-lane-caption" aria-hidden="true">
                      <span>장단꽃에 맞춰요</span>
                      <span>← 장단이 와요</span>
                    </div>
                  </div>
                  <div className="rhythm-drum-zone">
                    <RhythmDrumFire tier={feverTier} />
                    <div className="rhythm-stage-mascot" ref={mascotRef}>
                      <RhythmMascot />
                    </div>
                    {/* The feedback and the cheer are siblings: a bare number
                        as the key of both left the 10th judgement on screen
                        for good when it was also the 10th combo. */}
                    <div
                      key={
                        compactEffects
                          ? "feedback"
                          : countIn
                            ? `count-${countIn}`
                            : `feedback-${feedbackId}`
                      }
                      className="rhythm-feedback"
                      data-grade={feedbackGrade}
                      aria-hidden="true"
                    >
                      {countIn > Math.max(3, song.beatsPerBar)
                        ? "준비"
                        : countIn || feedback}
                      {!countIn &&
                        feedbackGrade &&
                        feedbackGrade !== "miss" && (
                          <small>+{feedbackPoints.toLocaleString()}</small>
                        )}
                    </div>
                    {FEVER_COMBOS.map(
                      (combo) =>
                        (feverWarmup || combo === score.combo) && (
                          <div
                            key={`cheer-${combo}`}
                            className="rhythm-combo-cheer"
                            aria-hidden="true"
                          >
                            {combo}콤보 · 피버 +
                            {FEVER_BONUSES[getFeverTier(combo)] * 100}%
                          </div>
                        ),
                    )}
                    <div className="rhythm-drum-crop">
                      <div className="rhythm-play-drum">
                        <div ref={drumArtRef} className="rhythm-drum-visual">
                          <RhythmDrum />
                          <RhythmRimFire tier={feverTier} />
                        </div>
                        <div
                          className="rhythm-drum-touch"
                          ref={touchSurface}
                          onKeyDown={(event) => {
                            if (
                              event.repeat &&
                              (event.code === "Enter" || event.code === "Space")
                            )
                              event.preventDefault();
                          }}
                          onPointerDown={(event) => {
                            if (
                              event.pointerType === "mouse" &&
                              event.button !== 0
                            )
                              return;
                            const hitButton = (
                              event.target as Element
                            ).closest<HTMLButtonElement>("[data-hit-kind]");
                            if (hitButton) {
                              event.preventDefault();
                              strike(
                                hitButton.dataset.hitKind as DrumKind,
                                hitButton.dataset.hand as DrumHand,
                                event.nativeEvent,
                              );
                              return;
                            }
                            const bounds = (touchBounds.current ??=
                              event.currentTarget.getBoundingClientRect());
                            const point = rhythmPointerPosition(
                              bounds,
                              event.clientX,
                              event.clientY,
                              stage.rotated,
                            );
                            const kind = classifyDrumHit(point.x, point.y);
                            if (kind) {
                              event.preventDefault();
                              strike(
                                kind,
                                point.x < 0.5 ? "left" : "right",
                                event.nativeEvent,
                                point,
                              );
                            }
                          }}
                        >
                          {HIT_SPOTS.map((spot) => (
                            <button
                              key={`${spot.hand}-${spot.kind}`}
                              type="button"
                              className={`rhythm-hit-spot rhythm-${spot.kind}-button`}
                              data-hit-kind={spot.kind}
                              data-hand={spot.hand}
                              style={{
                                left: `${spot.x * 100}%`,
                                top: `${spot.y * 100}%`,
                              }}
                              aria-label={`${spot.hand === "left" ? "왼손" : "오른손"} ${spot.kind === "center" ? "가운데 쿵" : "가장자리 덕"} (${spot.key})`}
                              disabled={phase !== "playing" || !playable}
                              onClick={(event) => {
                                if (event.detail === 0)
                                  strike(
                                    spot.kind,
                                    spot.hand,
                                    event.nativeEvent,
                                  );
                              }}
                            >
                              <span>
                                <b>
                                  {spot.hand === "left" ? "왼" : "오"}
                                  <small>
                                    {spot.kind === "center" ? "쿵" : "덕"}
                                  </small>
                                </b>
                                <kbd>{spot.key}</kbd>
                              </span>
                            </button>
                          ))}
                        </div>
                        <div className="rhythm-hit-effects" aria-hidden="true">
                          {compactEffects && (
                            <div className="rhythm-hit-pulse" ref={pulseRef}>
                              <svg viewBox="-80 -80 160 160">
                                <path
                                  d={SPARK_PATHS.perfect}
                                  fill="currentColor"
                                />
                              </svg>
                            </div>
                          )}
                          {effects.map((effect) => (
                            <div
                              key={effect.id}
                              className={`rhythm-hit-effect rhythm-hit-effect--${effect.kind} rhythm-hit-effect--${effect.grade}`}
                              data-grade={effect.grade}
                              style={{
                                left: `${effect.x * 100}%`,
                                top: `${effect.y * 100}%`,
                              }}
                              onAnimationEnd={(event) => {
                                if (event.animationName === "rhythm-hit-word")
                                  setEffects((items) =>
                                    items.filter(
                                      (item) => item.id !== effect.id,
                                    ),
                                  );
                              }}
                            >
                              <i className="rhythm-shockwave" />
                              {effect.grade === "perfect" && (
                                <i className="rhythm-shockwave rhythm-shockwave--echo" />
                              )}
                              <b>
                                {effect.grade === "miss"
                                  ? "×"
                                  : effect.kind === "center"
                                    ? "쿵!"
                                    : "덕!"}
                              </b>
                              {effect.grade !== "tap" &&
                                effect.grade !== "miss" && (
                                  <svg
                                    className="rhythm-sparks"
                                    viewBox="-80 -80 160 160"
                                    data-sparks={SPARK_COUNTS[effect.grade]}
                                  >
                                    <path
                                      d={SPARK_PATHS[effect.grade]}
                                      fill="currentColor"
                                    />
                                  </svg>
                                )}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="rhythm-mallets" aria-hidden="true">
                      {(["left", "right"] as const).map((hand) => (
                        <div
                          className={`rhythm-mallet-position rhythm-mallet-position--${hand}`}
                          key={hand}
                        >
                          <img
                            ref={(el) => {
                              mallets.current[hand] = el;
                            }}
                            className={`rhythm-mallet rhythm-mallet--${hand}`}
                            data-kind="center"
                            data-strike-id="0"
                            src={rhythmAsset(`mallet-${hand}`)}
                            alt=""
                            width={320}
                            height={512}
                            draggable={false}
                          />
                        </div>
                      ))}
                    </div>
                    <div className="rhythm-play-legend">
                      <span>
                        <RhythmNoteArt kind="center" />
                        <b>가운데 쿵</b>
                        <kbd>← →</kbd>
                      </span>
                      <span>
                        <RhythmNoteArt kind="rim" />
                        <b>가장자리 덕</b>
                        <kbd>Z X</kbd>
                      </span>
                    </div>
                  </div>
                </div>
                {(phase === "paused" || phase === "starting") && (
                  <div className="rhythm-pause">
                    <RhythmMascot />
                    <h2>
                      {phase === "starting"
                        ? "장단을 준비하고 있어요"
                        : "잠시 쉬어 가요"}
                    </h2>
                    {pauseTimed && (
                      <p className="rhythm-pause-timer" role="timer">
                        <strong>{pauseLeft}</strong>초 뒤 자동으로 계속
                      </p>
                    )}
                    {phase === "paused" && (
                      <div>
                        <button
                          type="button"
                          className="rhythm-primary"
                          disabled={!playable || !audio.current}
                          onClick={() => void resume()}
                        >
                          계속 연주
                        </button>
                        <button
                          type="button"
                          className="rhythm-tool"
                          disabled={restartDisabled}
                          aria-haspopup={
                            restartNeedsConfirm ? "dialog" : undefined
                          }
                          onClick={requestRestart}
                        >
                          다시하기
                        </button>
                        <button
                          type="button"
                          className="rhythm-tool"
                          onClick={reset}
                        >
                          곡 고르기
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {restartShown && (
                  <div
                    className="rhythm-pause rhythm-restart-confirm"
                    role="alertdialog"
                    aria-modal="true"
                    aria-labelledby={restartTitleId}
                    aria-describedby={restartDescriptionId}
                    onKeyDown={(event) => {
                      if (event.key !== "Escape") return;
                      event.preventDefault();
                      event.stopPropagation();
                      cancelRestart();
                    }}
                  >
                    <h2 id={restartTitleId}>도전을 다시 시작할까요?</h2>
                    <div
                      id={restartDescriptionId}
                      className="rhythm-restart-text"
                    >
                      <p>
                        지금 연주는 기록되지 않고, 이미 사용한 도전은 돌려받을
                        수 없습니다.
                      </p>
                      <p>
                        {restartPaid ? (
                          <strong>
                            새 도전에 {challenge?.paidCost ?? 50}위스가
                            차감됩니다.
                          </strong>
                        ) : (
                          `새 도전에 오늘 무료 도전 1회를 사용합니다. (남은 무료 ${challenge?.freeRemaining ?? 0}회)`
                        )}
                      </p>
                      {phase === "playing" && (
                        <p>확인하는 동안에도 곡은 계속 흐릅니다.</p>
                      )}
                    </div>
                    <div>
                      <button
                        type="button"
                        className="rhythm-primary"
                        disabled={restartDisabled}
                        onClick={() => void start(restartPaid)}
                      >
                        {restartPaid
                          ? `${challenge?.paidCost ?? 50}위스로 다시 도전`
                          : "무료로 다시 도전"}
                      </button>
                      <button
                        ref={restartCancelRef}
                        type="button"
                        className="rhythm-tool"
                        onClick={cancelRestart}
                      >
                        {phase === "playing" ? "계속 연주" : "취소"}
                      </button>
                    </div>
                  </div>
                )}
                <span className="rhythm-sr-only" aria-live="polite">
                  {active
                    ? phase === "paused"
                      ? pauseTimed
                        ? `연주를 일시정지했습니다. ${PAUSE_LIMIT_SECONDS}초 뒤 자동으로 이어집니다.`
                        : "연주를 일시정지했습니다."
                      : "연주 중입니다."
                    : ""}
                </span>
              </div>
            )}
          </>
        )}
        <div className="rhythm-collection-layer" aria-hidden="true">
          {active && compactEffects && (
            <div
              ref={compactFlightRef}
              className="rhythm-collected-note rhythm-collected-note--compact"
            >
              <RhythmNoteArt kind="center" />
              <RhythmNoteArt kind="rim" />
              <b className="rhythm-note-hand">왼</b>
              <strong>+0</strong>
            </div>
          )}
          {collected.map((note) => (
            <div
              key={note.id}
              className={`rhythm-collected-note rhythm-collected-note--${note.grade}`}
              data-grade={note.grade}
              style={
                {
                  left: note.x,
                  top: note.y,
                  "--collect-x": `${note.dx}px`,
                  "--collect-y": `${note.dy}px`,
                } as CSSProperties
              }
              onAnimationEnd={(event) => {
                if (event.target !== event.currentTarget) return;
                setCollected((items) =>
                  items.filter((item) => item.id !== note.id),
                );
                setArrivalId(note.id);
              }}
            >
              <RhythmNoteArt kind={note.kind} />
              <b className="rhythm-note-hand">
                {note.hand === "left" ? "왼" : "오"}
              </b>
              <strong>+{note.points.toLocaleString()}</strong>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
