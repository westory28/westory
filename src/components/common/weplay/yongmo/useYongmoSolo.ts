import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  YONGMO_BOT_NAMES,
  createYongmoGame,
  endYongmoPlea,
  endYongmoTalk,
  finishYongmoDraw,
  pickYongmoCard,
  playYongmoToEnd,
  resolveYongmoJudge,
  resolveYongmoNight,
  resolveYongmoVote,
  yongmoAct,
  yongmoBotDraw,
  yongmoBotPlea,
  yongmoBotSpeak,
  yongmoDealAnother,
  yongmoJudge,
  yongmoPlead,
  yongmoPrivateView,
  yongmoPublicView,
  yongmoSpeak,
  yongmoVote,
  type YongmoGame,
  type YongmoPrivate,
  type YongmoPublic,
} from "../../../../../functions/yongmoCore.mjs";
import type { YongmoSession } from "./yongmoSession";

const SEAT = 0;
// Nobody else is waited for here, so a choice would be answered the moment it
// is made: it stands this long first, its seal on the chosen portrait.
const SEAL_MS = 1200;
// A night with nothing for the player to do passes by itself after this long.
const IDLE_NIGHT_MS = 2500;
const random = Math.random;
// The role this browser's player was last dealt here, so the next game can
// deal another where a strip allows (user's instruction, 2026-12-18).
const LAST_ROLE = "westory:yongmo:solo-last-role";
const lastRole = () => {
  try {
    return localStorage.getItem(LAST_ROLE) ?? "";
  } catch {
    return "";
  }
};
const keepRole = (role: string) => {
  try {
    localStorage.setItem(LAST_ROLE, role);
  } catch {
    // Private windows may refuse; the next deal is then simply random.
  }
};
const newGame = (size: number, name: string) => {
  const names = [...YONGMO_BOT_NAMES]
    .filter((bot) => bot !== name)
    .sort(() => random() - 0.5);
  return createYongmoGame({
    seats: [
      { name, bot: false },
      ...names.slice(0, size - 1).map((bot) => ({ name: bot, bot: true })),
    ],
    rng: random,
  });
};

/**
 * One player and rule-based bots, entirely in this browser: no request is
 * made, and only the role last dealt is kept here. Leaving the page ends the game.
 */
export default function useYongmoSolo({
  size,
  name,
  onLeave,
}: {
  size: number;
  name: string;
  onLeave: () => void;
}): YongmoSession {
  const game = useRef<YongmoGame | null>(null);
  const [seed, setSeed] = useState(() => Math.floor(random() * 2 ** 31));
  if (!game.current) game.current = newGame(size, name);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");
  const [covered, setCovered] = useState(false);
  const bump = useCallback(() => setVersion((value) => value + 1), []);
  const run = useCallback(
    (work: (current: YongmoGame) => void) => {
      try {
        work(game.current!);
        setError("");
      } catch {
        setError("지금은 할 수 없는 행동입니다.");
      }
      bump();
    },
    [bump],
  );

  const view = useMemo(() => {
    const current = game.current!;
    // The engine edits its arrays in place; the table gets its own copy.
    return JSON.parse(
      JSON.stringify({
        pub: yongmoPublicView(current),
        me: yongmoPrivateView(current, SEAT),
      }),
    ) as { pub: YongmoPublic; me: YongmoPrivate };
  }, [version, seed]);
  const { pub, me } = view;
  const alive = pub.alive[SEAT];
  const botsToDraw = pub.seats.filter(
    (seat, index) => seat.bot && !pub.slots.includes(index),
  ).length;
  const botsToSpeak = pub.seats.filter(
    (seat, index) => seat.bot && pub.alive[index] && !pub.spoke.includes(index),
  ).length;

  // Bots draw one strip at a time and leave the player a real choice. Once the
  // player has drawn, the bots left draw together and the night follows a
  // moment later: one by one they kept a table of twelve waiting five seconds
  // (user's report, 2026-12-18: the draw dragged).
  useEffect(() => {
    if (pub.phase !== "draw") return;
    const free = pub.slots.filter((seat) => seat === -1).length;
    if (me.pick !== -1) {
      const timer = setTimeout(
        () =>
          run((current) => {
            if (botsToDraw)
              while (yongmoBotDraw(current, random) !== -1);
            else finishYongmoDraw(current, random);
          }),
        botsToDraw ? 250 : 650,
      );
      return () => clearTimeout(timer);
    }
    if (!botsToDraw || free <= 2) return;
    const timer = setTimeout(
      () => run((current) => yongmoBotDraw(current, random)),
      1300,
    );
    return () => clearTimeout(timer);
  }, [pub.phase, botsToDraw, me.pick, version, run]);

  // The role is kept once dealt, whether or not the game is played out.
  useEffect(() => {
    if (me.role) keepRole(me.role);
  }, [me.role, seed]);

  // Bots speak in turn, a breath apart, once the table is in view.
  useEffect(() => {
    if (pub.phase !== "talk" || covered || !botsToSpeak) return;
    const timer = setTimeout(
      () => run((current) => yongmoBotSpeak(current, random)),
      pub.spoke.length ? 1700 : 900,
    );
    return () => clearTimeout(timer);
  }, [pub.phase, covered, botsToSpeak, pub.spoke.length, run]);

  // An accused bot gives its last word once the table is in view.
  const botPleads =
    pub.phase === "plea" && !pub.pleaded && pub.seats[pub.accused]?.bot;
  useEffect(() => {
    if (!botPleads || covered) return;
    const timer = setTimeout(
      () => run((current) => yongmoBotPlea(current, random)),
      1200,
    );
    return () => clearTimeout(timer);
  }, [botPleads, covered, run]);

  // The player's night work or accusation, stamped and about to be answered.
  const sealed =
    (pub.phase === "night" && me.act >= 0) ||
    (pub.phase === "vote" && me.vote >= 0);
  useEffect(() => {
    if (!sealed) return;
    const timer = setTimeout(
      () =>
        run((current) =>
          current.phase === "night"
            ? resolveYongmoNight(current, random)
            : resolveYongmoVote(current, random),
        ),
      SEAL_MS,
    );
    return () => clearTimeout(timer);
  }, [sealed, run]);

  // There is no 밤을 보낸다 (user's instruction, 2026-12-18): with no work
  // tonight, or watching as one of the fallen, the night passes by itself after
  // a breath, and waits while a notice covers the table.
  const idleNight = pub.phase === "night" && !sealed && !(alive && me.action);
  useEffect(() => {
    if (!idleNight || covered) return;
    const timer = setTimeout(
      () =>
        run((current) => {
          if (current.phase === "night") resolveYongmoNight(current, random);
        }),
      IDLE_NIGHT_MS,
    );
    return () => clearTimeout(timer);
  }, [idleNight, covered, pub.day, run]);

  const nextLabel =
    pub.phase === "talk" && (!alive || me.spoke)
      ? "지목으로"
      : pub.phase === "vote" && !alive
        ? "지목 결과 보기"
        : pub.phase === "plea" && pub.pleaded
          ? alive
            ? "판결로"
            : "판결 보기"
          : pub.phase === "judge" && !alive
            ? "판결 보기"
            : "";
  return {
    pub,
    me,
    deadlineMs: 0,
    phaseAtMs: 0,
    away: null,
    nudge: false,
    busy: sealed,
    error,
    seed,
    pick: (slot) =>
      run((current) => {
        yongmoDealAnother(current, slot, lastRole(), random);
        pickYongmoCard(current, SEAT, slot);
      }),
    act: (target) => run((current) => yongmoAct(current, SEAT, target)),
    speak: (speech) => run((current) => yongmoSpeak(current, SEAT, speech)),
    vote: (target) =>
      run((current) => {
        yongmoVote(current, SEAT, target);
        if (target < 0) resolveYongmoVote(current, random);
      }),
    // Everyone who judges a person's plea here is a bot, so the verdict follows.
    plead: (speech) =>
      run((current) => {
        yongmoPlead(current, SEAT, speech);
        endYongmoPlea(current, random);
        resolveYongmoJudge(current, random);
      }),
    judge: (jail) =>
      run((current) => {
        yongmoJudge(current, SEAT, jail);
        resolveYongmoJudge(current, random);
      }),
    nextLabel,
    next: () =>
      run((current) => {
        if (!nextLabel) return;
        if (current.phase === "talk") endYongmoTalk(current, random);
        else if (current.phase === "vote") resolveYongmoVote(current, random);
        else if (current.phase === "plea") {
          endYongmoPlea(current, random);
          if (!current.alive[SEAT]) resolveYongmoJudge(current, random);
        } else if (current.phase === "judge")
          resolveYongmoJudge(current, random);
      }),
    finish:
      !alive && pub.phase !== "end"
        ? () => run((current) => playYongmoToEnd(current, random))
        : undefined,
    hold: setCovered,
    again: () => {
      game.current = newGame(size, name);
      setError("");
      setCovered(false);
      setSeed(Math.floor(random() * 2 ** 31));
    },
    leave: onLeave,
  };
}
