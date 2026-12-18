import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  YONGMO_AWAY_MS,
  YONGMO_CHAT_DAY,
  YONGMO_PLEA_LINES,
  yongmoChatOpen,
  type YongmoPhase,
  type YongmoPrivate,
  type YongmoPublic,
} from "../../../../../functions/yongmoCore.mjs";
import {
  commandYongmoRoom,
  subscribeYongmoRoom,
  subscribeYongmoSeat,
  yongmoDenied,
  yongmoErrorMessage,
  type YongmoCommand,
  type YongmoOpenRoom,
  type YongmoRoom,
  type YongmoSeat,
} from "../../../../lib/yongmoRoom";
import { invalidateWeplayRanking } from "../../../../lib/weplayRanking";
import { withWeplayRequestTimeout } from "../requestTimeout";
import type { YongmoRoomApi } from "./YongmoGame";
import {
  yongmoSeed,
  type YongmoNightLine,
  type YongmoSession,
} from "./yongmoSession";

/** A fresh key for one written line (letters and digits, as the room expects). */
function lineKey() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0")).join(
    "",
  );
}

interface State {
  scope: string;
  status: YongmoRoomApi["status"];
  rooms: YongmoOpenRoom[];
  room: YongmoRoom | null;
  seat: YongmoSeat | null;
  error: string;
  /** This device's time until which the account may not enter rooms; 0 when free. */
  keptOutUntilMs: number;
}
const idle = (scope: string): State => ({
  scope,
  status: "idle",
  rooms: [],
  room: null,
  seat: null,
  error: "",
  keptOutUntilMs: 0,
});
// After a deadline each seat waits its turn to ask the server to move on, so
// one request usually does it; the others see the new phase and stay quiet.
// A seat keeps asking, more slowly after a few tries, until the phase moves:
// a connection lost across the deadline must not leave the table stopped.
const ADVANCE_FIRST_MS = 400,
  ADVANCE_STEP_MS = 700,
  ADVANCE_RETRY_MS = 6000,
  ADVANCE_TRIES = 4,
  ADVANCE_SLOW_MS = 15000;
// At each time the room lists, the first two screens ask in turn whether a
// seat should go to a bot; a check that finds nobody writes nothing, so every
// other screen asking would only add reads. If neither can ask, the phase's
// deadline does the same. A room changed after that time has already been
// looked at.
const CHECK_FIRST_MS = 500,
  CHECK_STEP_MS = 1500,
  CHECKERS = 2;
// Shortly before its minute is up, a seat still owing a choice says it is at
// the screen, once, if there was any movement; otherwise the player is asked.
const HERE_LEAD_MS = 12000,
  // A refused "here" is tried again on movement, but not sooner than this.
  HERE_RETRY_MS = 5000;
const DISMISSED = "자리를 세 번 비워 이번 판에서 빠졌습니다.";
// Steps the people of a room may cut short together. Never the night, nor the
// accused's last word (user's instruction, 2026-12-18).
const DAY_PHASES: readonly YongmoPhase[] = ["talk", "vote", "judge"];
// Night guesses kept on this screen for the game: as many as the server keeps
// of the bandits' whispers.
const NOTES_KEEP = 40;
const nothing = () => {};

/** Whether this seat still owes the table a choice in the current phase. */
function owing(pub: YongmoPublic, me: YongmoPrivate, rested: boolean) {
  if (pub.seats[me.seat]?.bot) return false;
  const alive = pub.alive[me.seat];
  switch (pub.phase) {
    case "draw":
      return me.pick === -1;
    case "night":
      return alive && me.act === -1 && !rested;
    case "talk":
      return alive && !me.spoke;
    case "vote":
      return alive && me.vote === -2;
    case "plea":
      return pub.accused === me.seat && !pub.pleaded;
    case "judge":
      return alive && pub.accused !== me.seat && me.judge === -1;
    default:
      return false;
  }
}

/**
 * Rooms on the server. Nothing is requested until the player opens "여럿이";
 * after that the room and this account's own seat are followed live, and every
 * change goes through the room command, which checks it again.
 */
export default function useYongmoRoom(
  enabled: boolean,
  /** The server refused this account outright: the game may have been closed. */
  onDenied: () => void,
): YongmoRoomApi {
  const { config, currentUser } = useAuth();
  const uid = currentUser?.uid || "";
  const scope = `${enabled}/${uid}/${config?.year}/${config?.semester}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [stored, setStored] = useState(() => idle(scope));
  const state = stored.scope === scope ? stored : idle(scope);
  const [pending, setPending] = useState(0);
  // Server clock minus this device's, from the latest answer.
  const offset = useRef(0);
  const denied = useRef(onDenied);
  denied.current = onDenied;
  // The room this account has just asked to leave: its end is no surprise.
  const leaving = useRef("");

  const update = useCallback(
    (asked: string, change: (value: State) => State) =>
      setStored((value) =>
        scopeRef.current !== asked
          ? value
          : change(value.scope === asked ? value : idle(asked)),
      ),
    [],
  );
  // The newer of two copies of the same room: answers and live updates cross.
  const newer = (held: YongmoRoom | null, next: YongmoRoom | null) =>
    held && next && held.id === next.id && held.revision > next.revision
      ? held
      : next;

  /** Resolves to the server's answer once it has accepted the command, else false. */
  const send = useCallback(
    async (data: YongmoCommand, quiet = false) => {
      if (!enabled || !config || !uid) return false;
      const asked = scopeRef.current;
      if (!quiet) setPending((value) => value + 1);
      if (data.action === "leave") leaving.current = data.roomId;
      const sentAtMs = Date.now();
      try {
        // Stops waiting on a stalled connection so the buttons come back. The
        // command is not sent again here; every one is safe to repeat by hand.
        const answer = await withWeplayRequestTimeout(
          commandYongmoRoom(config, data),
        );
        if (scopeRef.current !== asked) return false;
        offset.current = answer.serverNowMs - (sentAtMs + Date.now()) / 2;
        const keptOutUntilMs = answer.keptOutUntilMs
          ? answer.keptOutUntilMs - offset.current
          : 0;
        update(asked, (value) => {
          const room =
            data.action === "leave" ||
            answer.dismissed ||
            answer.room?.status === "closed"
              ? null
              : newer(value.room, answer.room);
          return {
            ...value,
            status: "ready",
            // Being kept out is shown in the lobby on its own.
            error: keptOutUntilMs
              ? ""
              : answer.dismissed
                ? DISMISSED
                : quiet
                  ? value.error
                  : "",
            room,
            seat: room && value.room?.id === room.id ? value.seat : null,
            rooms: answer.rooms ?? (room ? [] : value.rooms),
            // The lobby always says; other answers only when it has just begun.
            keptOutUntilMs:
              keptOutUntilMs ||
              (data.action === "lobby" ? 0 : value.keptOutUntilMs),
          };
        });
        return answer;
      } catch (error) {
        // A leave that did not go through leaves this account in the room.
        if (data.action === "leave" && leaving.current === data.roomId)
          leaving.current = "";
        if (scopeRef.current !== asked) return false;
        if (yongmoDenied(error)) denied.current();
        if (quiet) return false;
        update(asked, (value) => ({
          ...value,
          status: data.action === "lobby" ? "error" : value.status,
          error: yongmoErrorMessage(error),
        }));
        return false;
      } finally {
        if (!quiet) setPending((value) => value - 1);
      }
    },
    [enabled, config, uid, update],
  );
  const sendRef = useRef(send);
  sendRef.current = send;

  const roomId = state.room?.id || "";
  const seated =
    !!state.room &&
    state.room.status !== "waiting" &&
    Number.isInteger(state.room.seatOf?.[uid]);
  // The room is followed for as long as this account is in it.
  useEffect(() => {
    if (!roomId || !config || !uid) return;
    const asked = scopeRef.current;
    let active = true;
    // Entering a room again forgets an earlier leave of the same room.
    leaving.current = "";
    const gone = (error?: unknown) => {
      if (!active) return;
      const expected = leaving.current === roomId;
      update(asked, (value) =>
        value.room?.id === roomId
          ? {
              ...value,
              room: null,
              seat: null,
              error: expected ? "" : "방이 닫혔거나 이용 시간이 지났습니다.",
            }
          : value,
      );
      // Says whether the room ended or the game was closed to this account.
      if (error && !expected) void sendRef.current({ action: "lobby" }, true);
    };
    const unsubscribe = subscribeYongmoRoom(
      config,
      roomId,
      (room) => {
        if (!active) return;
        if (!room || !room.participantUids?.includes(uid)) return gone();
        update(asked, (value) =>
          value.room?.id === roomId
            ? { ...value, room: newer(value.room, room) }
            : value,
        );
      },
      gone,
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [roomId, config?.year, config?.semester, uid, update]);
  useEffect(() => {
    if (!roomId || !seated || !config || !uid) return;
    const asked = scopeRef.current;
    let active = true;
    const unsubscribe = subscribeYongmoSeat(
      config,
      roomId,
      uid,
      (seat) => {
        if (active && seat)
          update(asked, (value) =>
            value.room?.id === roomId ? { ...value, seat } : value,
          );
      },
      // The room's own listener reports a room that can no longer be read.
      nothing,
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [roomId, seated, config?.year, config?.semester, uid, update]);

  const { room, seat } = state;
  // A room game that has just ended changes the week's ranking: the next look
  // at it asks the server afresh instead of showing what was kept.
  const finishedRound =
    room?.status === "finished" && seated ? `${room.id}/${room.round}` : "";
  useEffect(() => {
    if (finishedRound) invalidateWeplayRanking("yongmo-pagi");
  }, [finishedRound]);
  const playing =
    !!room && !!room.game && room.status !== "waiting" && seated && !!seat;
  // The two documents arrive one after the other. A pair that cannot belong
  // together is not shown; the last pair that did stays until the next one.
  const consistent =
    playing &&
    seat!.round === room!.round &&
    seat!.seat === room!.seatOf[uid] &&
    (room!.game!.phase === "draw" || !!seat!.me.role);
  const shown = useRef<{ room: YongmoRoom; seat: YongmoSeat } | null>(null);
  if (!playing || shown.current?.room.id !== room!.id) shown.current = null;
  if (consistent) shown.current = { room: room!, seat: seat! };
  const view = playing ? shown.current : null;
  const stage = view
    ? `${view.room.id}/${view.room.round}/${view.room.game!.phase}/${view.room.game!.day}/${view.room.deadlineMs}`
    : "";

  // When a phase's time is up, the server is asked to move on.
  useEffect(() => {
    if (!view || !view.room.deadlineMs || view.room.status !== "playing")
      return;
    const { id, deadlineMs, participantUids } = view.room;
    const { phase, day } = view.room.game!;
    const rank = Math.max(0, [...participantUids].sort().indexOf(uid));
    let tries = 0;
    const ask = () => {
      if (document.hidden) {
        timer = window.setTimeout(ask, ADVANCE_STEP_MS);
        return;
      }
      tries += 1;
      void sendRef.current({ action: "advance", roomId: id, phase, day }, true);
      timer = window.setTimeout(
        ask,
        tries < ADVANCE_TRIES ? ADVANCE_RETRY_MS : ADVANCE_SLOW_MS,
      );
    };
    let timer = window.setTimeout(
      ask,
      Math.max(0, deadlineMs - offset.current - Date.now()) +
        ADVANCE_FIRST_MS +
        rank * ADVANCE_STEP_MS,
    );
    // Back online after the deadline: ask in turn now, not at the next slow try.
    const online = () => {
      if (!tries) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(ask, ADVANCE_FIRST_MS + rank * ADVANCE_STEP_MS);
    };
    window.addEventListener("online", online);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", online);
    };
  }, [stage, uid]);

  // At the times the room listed when the phase opened, ask once whether a
  // seat should go to a bot. Any command after such a time has already looked,
  // so a room changed since then needs no asking. A hidden screen leaves it to
  // the others.
  const checks = view?.room.awayChecks?.join(",") || "";
  const changedAtMs = view?.room.updatedAtMs || 0;
  useEffect(() => {
    if (!view || !checks || view.room.status !== "playing") return;
    const { id, participantUids } = view.room;
    const { phase, day } = view.room.game!;
    const rank = Math.max(0, [...participantUids].sort().indexOf(uid));
    if (rank >= CHECKERS) return;
    const timers = checks
      .split(",")
      .map(Number)
      .filter((atMs) => atMs > changedAtMs)
      .map((atMs) =>
        window.setTimeout(
          () => {
            if (!document.hidden)
              void sendRef.current(
                { action: "advance", roomId: id, phase, day },
                true,
              );
          },
          Math.max(0, atMs - offset.current - Date.now()) +
            CHECK_FIRST_MS +
            rank * CHECK_STEP_MS,
        ),
      );
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [stage, checks, changedAtMs, uid]);

  // Presence costs nothing while the player keeps choosing. Only a seat that
  // still owes a choice near the end of its minute says it is here, once, and
  // only if the screen saw movement in that minute; otherwise it asks.
  const lastInput = useRef(Date.now());
  const [nudge, setNudge] = useState(false);
  const nudged = useRef(false);
  nudged.current = nudge;
  const [proof, setProof] = useState({ stage: "", atMs: 0 });
  const owes = !!view && owing(view.room.game!, view.seat.me, view.seat.rested);
  const phaseAtMs = view?.room.phaseAtMs || 0;
  const idleMs = view?.seat.idle || 0;
  const hereRetryAtMs = useRef(0);
  const sayHere = useCallback((roomId: string, at: string) => {
    const atMs = Date.now();
    nudged.current = false;
    setNudge(false);
    void sendRef.current({ action: "here", roomId }, true).then((sent) => {
      if (sent) return setProof({ stage: at, atMs });
      hereRetryAtMs.current = Date.now() + HERE_RETRY_MS;
      setNudge(true);
    });
  }, []);
  const sayHereRef = useRef(sayHere);
  const presence = useRef({ roomId: "", stage: "" });
  presence.current = { roomId: view?.room.id || "", stage };
  useEffect(() => {
    if (!owes || !phaseAtMs || view?.room.status !== "playing") {
      setNudge(false);
      return;
    }
    const roomId = view.room.id;
    const dueMs = Math.max(
      phaseAtMs - offset.current + YONGMO_AWAY_MS - idleMs,
      proof.stage === stage ? proof.atMs + YONGMO_AWAY_MS : 0,
    );
    const timer = window.setTimeout(
      () => {
        if (!document.hidden && lastInput.current >= dueMs - YONGMO_AWAY_MS)
          sayHereRef.current(roomId, stage);
        else setNudge(true);
      },
      Math.max(0, dueMs - HERE_LEAD_MS - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [owes, stage, phaseAtMs, idleMs, proof]);
  const watched = !!view;
  useEffect(() => {
    if (!watched) return;
    const moved = () => {
      if (document.hidden) return;
      lastInput.current = Date.now();
      const { roomId, stage: at } = presence.current;
      if (nudged.current && roomId && Date.now() >= hereRetryAtMs.current)
        sayHereRef.current(roomId, at);
    };
    const events = [
      "pointerdown",
      "pointermove",
      "keydown",
      "wheel",
      "touchstart",
      "scroll",
    ] as const;
    for (const name of events)
      window.addEventListener(name, moved, { capture: true, passive: true });
    document.addEventListener("visibilitychange", moved);
    return () => {
      for (const name of events)
        window.removeEventListener(name, moved, { capture: true });
      document.removeEventListener("visibilitychange", moved);
    };
  }, [watched]);

  // The lobby lets the account in again once its time out is over.
  const keptOutUntilMs = state.keptOutUntilMs;
  useEffect(() => {
    if (!keptOutUntilMs) return;
    const asked = scopeRef.current;
    const timer = window.setTimeout(
      () =>
        update(asked, (value) =>
          value.keptOutUntilMs === keptOutUntilMs
            ? { ...value, keptOutUntilMs: 0 }
            : value,
        ),
      Math.max(0, keptOutUntilMs - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [keptOutUntilMs, update]);

  // A written line keeps one key until the room has kept it: pressed again, or
  // sent again after an answer that never came, it is the same line to the
  // room, which writes it only once (user's report, 2026-12-18).
  const unsent = useRef({ line: "", key: "" });
  const writeLine = useCallback(
    async (
      action: "whisper" | "line" | "ghost" | "chat",
      roomId: string,
      text: string,
    ) => {
      const line = `${roomId}\u0001${action}\u0001${text}`;
      if (unsent.current.line !== line)
        unsent.current = { line, key: lineKey() };
      const answer = await send({
        action,
        roomId,
        text,
        key: unsent.current.key,
      });
      if (answer && unsent.current.line === line)
        unsent.current = { line: "", key: "" };
      return answer;
    },
    [send],
  );

  // The day step this seat has asked to move on from, until the room moves.
  const [hurried, setHurried] = useState("");
  // Guesses written at night never leave this screen: no request, no record.
  const [notes, setNotes] = useState<{
    game: string;
    lines: YongmoNightLine[];
  }>({ game: "", lines: [] });
  // The night whose whisper the server kept, before this seat's view shows it.
  const [whispered, setWhispered] = useState("");
  const busy = pending > 0;
  const session = useMemo<YongmoSession | null>(() => {
    if (!view) return null;
    const { id, hostUid, status, round, deadlineMs, phaseAtMs } = view.room;
    const move = (data: YongmoCommand) => void send(data);
    const game = view.room.game!;
    const mine = game.seats[view.seat.seat];
    // Once the game is over there is no seat to come back to.
    const still = status === "playing" && game.phase !== "end";
    const step = `${id}/${round}/${game.phase}/${game.day}`;
    // The seat's own view may still be the night's for a moment after dawn;
    // the public record says who has spoken today. The server checks again.
    const canHurry =
      status === "playing" &&
      DAY_PHASES.includes(game.phase) &&
      !!game.alive[view.seat.seat] &&
      !mine?.bot &&
      !owes &&
      (game.phase !== "talk" || game.spoke.includes(view.seat.seat)) &&
      !(game.phase === "judge" && game.accused === view.seat.seat);
    // At night every living person writes before choosing, so typing gives
    // nobody away. The bandits' side whispers once a living person of it can
    // read it; everyone else, a lone bandit included, notes a guess here.
    const me = view.seat.me,
      seatNo = view.seat.seat,
      gameKey = `${id}/${round}`;
    const den =
      (me.role === "bandit" || (me.role === "mole" && me.contact > 0)) &&
      me.mates.some(
        (mate) => game.alive[mate.seat] && !game.seats[mate.seat]?.bot,
      );
    const noted = notes.game === gameKey ? notes.lines : [];
    const tonight = (lines: YongmoNightLine[]) =>
      lines.some((line) => line.seat === seatNo && line.day === game.day);
    const night =
      status === "playing" &&
      game.phase === "night" &&
      !!game.alive[seatNo] &&
      !mine?.bot
        ? {
            den,
            lines: den ? (view.seat.den ?? []) : noted,
            // Either kind counts, should the side change during the night.
            said:
              tonight(view.seat.den ?? []) ||
              tonight(noted) ||
              whispered === step,
            async send(text: string) {
              if (!den) {
                setNotes((value) => ({
                  game: gameKey,
                  lines: [
                    ...(value.game === gameKey ? value.lines : []),
                    { seat: seatNo, day: game.day, text },
                  ].slice(-NOTES_KEEP),
                }));
                return true;
              }
              const answer = await writeLine("whisper", id, text);
              // Written is written: a refused or lost whisper never keeps the
              // side from its night's choice. Only a kept line clears the box.
              setWhispered(step);
              return !!answer && !!answer.whispered;
            },
          }
        : null;
    return {
      pub: view.room.game!,
      me: view.seat.me,
      rested: view.seat.rested,
      deadlineMs: deadlineMs ? deadlineMs - offset.current : 0,
      phaseAtMs: phaseAtMs && deadlineMs ? phaseAtMs - offset.current : 0,
      away:
        still && mine?.bot && mine.away && !mine.gone
          ? {
              strikes: mine.away,
              back: () => move({ action: "back", roomId: id }),
            }
          : null,
      nudge: nudge && owes,
      hurry: canHurry
        ? {
            sent: hurried === step,
            send() {
              setHurried(step);
              void send({
                action: "hurry",
                roomId: id,
                phase: game.phase,
                day: game.day,
              }).then((answer) => {
                // Only a counted ask stays marked; a refused one can be tried again.
                if (!answer || !answer.hurried)
                  setHurried((value) => (value === step ? "" : value));
              });
            },
          }
        : null,
      asked:
        status === "playing" &&
        DAY_PHASES.includes(game.phase) &&
        view.room.hurry?.round === round &&
        view.room.hurry.stage === `${game.phase}/${game.day}` &&
        view.room.hurry.count > 0
          ? { count: view.room.hurry.count, of: view.room.hurry.of }
          : null,
      slept:
        status === "playing" &&
        game.phase === "night" &&
        view.room.slept?.round === round &&
        view.room.slept.day === game.day
          ? { count: view.room.slept.count, of: view.room.slept.of }
          : null,
      night,
      // The fallen talk among themselves while the game goes on.
      ghost:
        still && game.phase !== "draw" && !game.alive[seatNo] && !mine?.bot
          ? {
              lines: view.seat.ghosts ?? [],
              async send(text: string) {
                const answer = await writeLine("ghost", id, text);
                return !!answer && !!answer.ghosted;
              },
            }
          : null,
      // At nine and twelve the living talk freely by day.
      chat:
        status === "playing" &&
        yongmoChatOpen(game) &&
        !!game.alive[seatNo] &&
        !mine?.bot
          ? {
              left: Math.max(
                0,
                YONGMO_CHAT_DAY -
                  (game.chat ?? []).filter(
                    (line) => line.day === game.day && line.seat === seatNo,
                  ).length,
              ),
              async send(text: string) {
                const answer = await writeLine("chat", id, text);
                return !!answer && !!answer.chatted;
              },
            }
          : null,
      recorded: true,
      // The accused writes in their own words until the plea is made.
      plea:
        status === "playing" &&
        game.phase === "plea" &&
        game.accused === seatNo &&
        !game.pleaded &&
        !mine?.bot
          ? {
              left: Math.max(
                0,
                YONGMO_PLEA_LINES -
                  (game.lines ?? []).filter(
                    (line) => line.day === game.day && line.seat === seatNo,
                  ).length,
              ),
              async send(text: string) {
                const answer = await writeLine("line", id, text);
                return !!answer && !!answer.lined;
              },
            }
          : null,
      ...(view.seat.prize ? { prize: view.seat.prize } : {}),
      ...(view.seat.capped ? { capped: view.seat.capped } : {}),
      busy,
      error: state.error,
      seed: yongmoSeed(`${id}/${round}`),
      pick: (slot) =>
        send({ action: "pick", roomId: id, slot }).then((answer) => !!answer),
      act: (target) => move({ action: "act", roomId: id, target }),
      speak: (speech) => move({ action: "speak", roomId: id, speech }),
      vote: (target) => move({ action: "vote", roomId: id, target }),
      plead: (speech) => move({ action: "plead", roomId: id, speech }),
      judge: (jail) => move({ action: "judge", roomId: id, jail }),
      // The room keeps its own time; nobody moves it on by hand.
      nextLabel: "",
      next: nothing,
      hold: nothing,
      again:
        status === "finished" && hostUid === uid
          ? () => move({ action: "again", roomId: id })
          : undefined,
      leave: () => move({ action: "leave", roomId: id }),
    };
  }, [
    view?.room,
    view?.seat,
    busy,
    state.error,
    uid,
    send,
    writeLine,
    nudge,
    owes,
    hurried,
    notes,
    whispered,
  ]);

  return {
    status: state.status,
    error: state.error,
    busy,
    keptOutUntilMs,
    rooms: state.rooms,
    waiting:
      room && room.status === "waiting"
        ? {
            id: room.id,
            size: room.size,
            host: room.hostUid === uid,
            members: room.members.map((member) => member.name),
          }
        : null,
    session,
    open() {
      update(scopeRef.current, (value) => ({
        ...value,
        status: value.status === "ready" ? "ready" : "loading",
        error: "",
      }));
      void send({ action: "lobby" });
    },
    create: (size) => void send({ action: "create", size }),
    join: (id) => void send({ action: "join", roomId: id }),
    resize: (size) => {
      if (room) void send({ action: "size", roomId: room.id, size });
    },
    start: () => {
      if (room) void send({ action: "start", roomId: room.id });
    },
    leave: () => {
      if (room) void send({ action: "leave", roomId: room.id });
    },
  };
}
