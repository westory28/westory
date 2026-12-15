import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  YONGMO_MIN_PLAYERS,
  YONGMO_ROLE_SETS,
  YONGMO_ROLES,
  YONGMO_SIZES,
} from "../../../../../functions/yongmoCore.mjs";
import { YONGMO_ROLE_TEXT } from "../../../../lib/yongmoText";
import useWeplayFullscreen from "../useWeplayFullscreen";
import { YongmoEmblem, YongmoKeyArt, YongmoTitle } from "./YongmoArt";
import {
  YongmoFullscreenButton,
  YongmoShellContext,
  YongmoSoundButton,
} from "./YongmoShell";
import { YongmoGuideButton } from "./YongmoGuide";
import YongmoTable from "./YongmoTable";
import useYongmoMusic, { type YongmoCue } from "./useYongmoMusic";
import useYongmoSolo from "./useYongmoSolo";
import type { YongmoSession } from "./yongmoSession";
import "./yongmo.css";

export interface YongmoRoomSummary {
  id: string;
  host: string;
  count: number;
  size: number;
}
export interface YongmoWaitingRoom {
  id: string;
  size: number;
  host: boolean;
  members: string[];
}
/**
 * Playing with others, as the screens need it. The account and network code
 * that provides it lives outside, so these screens can be mounted alone.
 */
export interface YongmoRoomApi {
  /** idle until the player first opens "여럿이". */
  status: "idle" | "loading" | "ready" | "error";
  error: string;
  busy: boolean;
  /** This device's time until which the account may not enter rooms; 0 or absent when free. */
  keptOutUntilMs?: number;
  rooms: YongmoRoomSummary[];
  waiting: YongmoWaitingRoom | null;
  /** Set while this account's room is being played or has just ended. */
  session: YongmoSession | null;
  open(): void;
  create(size: number): void;
  join(roomId: string): void;
  resize(size: number): void;
  start(): void;
  leave(): void;
}

/** Whole minutes left until `untilMs` on this device's clock, kept current; 0 once past. */
function useKeptOutMinutes(untilMs: number) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    setNowMs(Date.now());
    if (untilMs <= Date.now()) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(timer);
  }, [untilMs]);
  return untilMs > nowMs
    ? Math.max(1, Math.ceil((untilMs - nowMs) / 60000))
    : 0;
}

// Tables seat five, nine or twelve (user's instruction, 2026-12-15).
const SIZES = YONGMO_SIZES;

function Sizes({
  value,
  min = YONGMO_MIN_PLAYERS,
  disabled = false,
  onChange,
}: {
  value: number;
  min?: number;
  disabled?: boolean;
  onChange: (size: number) => void;
}) {
  // A waiting room made while other sizes were offered has no set until one is chosen.
  const set: Partial<Record<(typeof YONGMO_ROLES)[number], number>> =
    YONGMO_ROLE_SETS[value] ?? {};
  return (
    <>
      <fieldset className="yongmo-sizes">
        <legend>몇 사람이 둘러앉소?</legend>
        {SIZES.map((size) => (
          <button
            key={size}
            type="button"
            aria-pressed={value === size}
            aria-label={`${size}명`}
            disabled={disabled || size < min}
            onClick={() => onChange(size)}
          >
            {size}
            <small>명</small>
          </button>
        ))}
      </fieldset>
      <ul className="yongmo-roles" aria-label={`${value}명 판의 패`}>
        {YONGMO_ROLES.filter((role) => set[role]).map((role) => (
          <li
            key={role}
            className={
              role === "bandit" || role === "mole" || role === "traitor"
                ? "is-bad"
                : ""
            }
          >
            <YongmoEmblem role={role} />
            <span>{YONGMO_ROLE_TEXT[role].name}</span>
            <b>{set[role]}</b>
          </li>
        ))}
      </ul>
    </>
  );
}

function SoloGame({
  size,
  name,
  onLeave,
  onCue,
  onDeal,
}: {
  size: number;
  name: string;
  onLeave: () => void;
  onCue: (cue: YongmoCue) => void;
  onDeal?: () => void;
}) {
  const solo = useYongmoSolo({ size, name, onLeave });
  // Another game on the same table is a new start as well.
  const session = useMemo(
    () =>
      solo.again && onDeal
        ? {
            ...solo,
            again: () => {
              onDeal();
              solo.again!();
            },
          }
        : solo,
    [solo, onDeal],
  );
  return (
    <YongmoTable key={session.seed} session={session} solo onCue={onCue} />
  );
}

/**
 * The frame every screen of the game sits in: it is what goes fullscreen, and
 * it plays the music of whichever scene is showing.
 */
export default function YongmoGame({
  playerName,
  multi,
  active = true,
  onSoloStart,
  ranking,
}: {
  playerName: string;
  multi: YongmoRoomApi | null;
  /** false silences the game while it may not be played. */
  active?: boolean;
  /** A game against the bots is being dealt. */
  onSoloStart?: () => void;
  /** The ranking button, at the lobby's bottom left. */
  ranking?: ReactNode;
}) {
  const [solo, setSolo] = useState(0);
  const [size, setSize] = useState(9);
  const [tableCue, setTableCue] = useState<YongmoCue>("draw");
  const stage = useWeplayFullscreen();
  const playing = !!solo || !!multi?.session;
  // The lobby shares the music of the draw that follows it.
  const music = useYongmoMusic(playing ? tableCue : "draw", active);
  const { enter, exit, fullscreen } = stage;
  const shell = useMemo(
    () => ({
      sound: { on: music.enabled, toggle: music.toggle },
      full: {
        on: fullscreen,
        toggle: () => (fullscreen ? exit() : void enter()),
      },
    }),
    [music.enabled, music.toggle, fullscreen, enter, exit],
  );
  return (
    <YongmoShellContext.Provider value={shell}>
      <div
        ref={stage.host}
        className={`yongmo-shell${fullscreen ? " is-full" : ""}`}
        data-floating-launcher-obstacle={fullscreen || undefined}
        data-info-help-host={fullscreen || undefined}
      >
        {solo ? (
          <SoloGame
            key={solo}
            size={size}
            name={playerName}
            onLeave={() => setSolo(0)}
            onCue={setTableCue}
            onDeal={onSoloStart}
          />
        ) : multi?.session ? (
          <YongmoTable
            key={multi.session.seed}
            session={multi.session}
            solo={false}
            onCue={setTableCue}
          />
        ) : (
          <Lobby
            multi={multi}
            ranking={ranking}
            size={size}
            onSize={setSize}
            onSolo={() => {
              onSoloStart?.();
              setSolo(Date.now());
            }}
          />
        )}
      </div>
    </YongmoShellContext.Provider>
  );
}

function Lobby({
  multi,
  ranking,
  size,
  onSize,
  onSolo,
}: {
  multi: YongmoRoomApi | null;
  ranking?: ReactNode;
  size: number;
  onSize: (size: number) => void;
  onSolo: () => void;
}) {
  // Back from a game with others, the lobby opens where it was left.
  const [mode, setMode] = useState<"solo" | "multi">(() =>
    multi?.status === "ready" ? "multi" : "solo",
  );
  const waiting = multi?.waiting;
  const keptOut = useKeptOutMinutes(multi?.keptOutUntilMs || 0);
  return (
    <div className={`yongmo-lobby${multi && ranking ? " has-ranking" : ""}`}>
      <div className="yongmo-hero" aria-hidden="true">
        <YongmoKeyArt moving />
      </div>
      <div className="yongmo-lobby-tools">
        <YongmoFullscreenButton />
        <YongmoGuideButton />
        <YongmoSoundButton />
      </div>
      <p className="yongmo-lobby-title">
        <YongmoTitle />
      </p>
      {waiting && multi ? (
        <div className="yongmo-lobby-card">
          <h2>사람을 기다리는 중이오</h2>
          {multi.error && <p role="alert">{multi.error}</p>}
          <ul className="yongmo-members" aria-label="모인 사람">
            {waiting.members.map((member, index) => (
              <li key={index}>{member}</li>
            ))}
            {waiting.size > waiting.members.length && (
              <li className="is-empty">
                허수아비 {waiting.size - waiting.members.length}
              </li>
            )}
          </ul>
          {waiting.host && (
            <Sizes
              value={waiting.size}
              min={Math.max(YONGMO_MIN_PLAYERS, waiting.members.length)}
              disabled={multi.busy}
              onChange={multi.resize}
            />
          )}
          <div className="yongmo-buttons">
            {waiting.host && (
              <button
                type="button"
                className="is-main"
                disabled={multi.busy || waiting.members.length < 2}
                onClick={multi.start}
              >
                {waiting.members.length < 2 ? "사람이 모자라오" : "판을 벌인다"}
              </button>
            )}
            <button type="button" disabled={multi.busy} onClick={multi.leave}>
              방에서 나간다
            </button>
          </div>
        </div>
      ) : (
        <div className="yongmo-lobby-card">
          {multi && (
            <div className="yongmo-buttons is-choice" role="group">
              <button
                type="button"
                aria-pressed={mode === "solo"}
                onClick={() => setMode("solo")}
              >
                혼자 하기
              </button>
              <button
                type="button"
                aria-pressed={mode === "multi"}
                onClick={() => {
                  setMode("multi");
                  multi.open();
                }}
              >
                여럿이 하기
              </button>
            </div>
          )}
          {mode === "multi" && keptOut > 0 ? (
            <p role="status">
              자리를 세 번 비워 {keptOut}분 뒤에 다시 들어올 수 있소.
            </p>
          ) : (
            mode === "multi" &&
            multi?.error && <p role="alert">{multi.error}</p>
          )}
          {mode === "multi" && multi && multi.status !== "ready" ? (
            multi.status === "error" ? (
              <div className="yongmo-buttons">
                <button type="button" onClick={multi.open}>
                  다시 확인
                </button>
              </div>
            ) : (
              <p role="status">방을 살피는 중이오…</p>
            )
          ) : (
            <>
              <Sizes value={size} onChange={onSize} />
              <div className="yongmo-buttons">
                {mode === "solo" || !multi ? (
                  <button type="button" className="is-main" onClick={onSolo}>
                    시작하기
                  </button>
                ) : (
                  <button
                    type="button"
                    className="is-main"
                    disabled={multi.busy || keptOut > 0}
                    onClick={() => multi.create(size)}
                  >
                    방을 만든다
                  </button>
                )}
              </div>
              {mode === "multi" && multi && (
                <>
                  <ul className="yongmo-lobby-rooms" aria-label="열린 방">
                    {multi.rooms.map((room) => (
                      <li key={room.id}>
                        <span>
                          <b>{room.host}</b>의 방 · {room.count}/{room.size}명
                        </span>
                        <span className="yongmo-buttons">
                          <button
                            type="button"
                            disabled={multi.busy || keptOut > 0}
                            onClick={() => multi.join(room.id)}
                          >
                            들어간다
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <div className="yongmo-buttons">
                    <button
                      type="button"
                      disabled={multi.busy}
                      onClick={multi.open}
                    >
                      {multi.rooms.length
                        ? "방 다시 살피기"
                        : "열린 방 없음 · 다시 살피기"}
                    </button>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}
      {multi && ranking}
    </div>
  );
}
