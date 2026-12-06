import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../../../../contexts/AuthContext";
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
import { withWeplayRequestTimeout } from "../requestTimeout";
import type { YongmoRoomApi } from "./YongmoGame";
import { yongmoSeed, type YongmoSession } from "./yongmoSession";

interface State {
  scope: string;
  status: YongmoRoomApi["status"];
  rooms: YongmoOpenRoom[];
  room: YongmoRoom | null;
  seat: YongmoSeat | null;
  error: string;
}
const idle = (scope: string): State => ({
  scope,
  status: "idle",
  rooms: [],
  room: null,
  seat: null,
  error: "",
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
const nothing = () => {};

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

  const send = useCallback(
    async (data: YongmoCommand, quiet = false) => {
      if (!enabled || !config || !uid) return;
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
        if (scopeRef.current !== asked) return;
        offset.current = answer.serverNowMs - (sentAtMs + Date.now()) / 2;
        update(asked, (value) => {
          const room =
            data.action === "leave" || answer.room?.status === "closed"
              ? null
              : newer(value.room, answer.room);
          return {
            ...value,
            status: "ready",
            error: quiet ? value.error : "",
            room,
            seat: room && value.room?.id === room.id ? value.seat : null,
            rooms: answer.rooms ?? (room ? [] : value.rooms),
          };
        });
      } catch (error) {
        // A leave that did not go through leaves this account in the room.
        if (data.action === "leave" && leaving.current === data.roomId)
          leaving.current = "";
        if (scopeRef.current !== asked) return;
        if (yongmoDenied(error)) denied.current();
        if (quiet) return;
        update(asked, (value) => ({
          ...value,
          status: data.action === "lobby" ? "error" : value.status,
          error: yongmoErrorMessage(error),
        }));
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

  const busy = pending > 0;
  const session = useMemo<YongmoSession | null>(() => {
    if (!view) return null;
    const { id, hostUid, status, round, deadlineMs } = view.room;
    const move = (data: YongmoCommand) => void send(data);
    return {
      pub: view.room.game!,
      me: view.seat.me,
      rested: view.seat.rested,
      deadlineMs: deadlineMs ? deadlineMs - offset.current : 0,
      busy,
      error: state.error,
      seed: yongmoSeed(`${id}/${round}`),
      pick: (slot) => move({ action: "pick", roomId: id, slot }),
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
  }, [view?.room, view?.seat, busy, state.error, uid, send]);

  return {
    status: state.status,
    error: state.error,
    busy,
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
