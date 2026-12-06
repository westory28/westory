import { useState, type CSSProperties } from "react";
import type { YongmoRole } from "../../../../../functions/yongmoCore.mjs";
import { YONGMO_HANJA, YONGMO_TITLE } from "../../../../lib/yongmoText";

/**
 * The pictures of 용모파기. The illustrations are original works kept in
 * public/assets/weplay/yongmo; how they were made is in VISUALS.md there.
 */
const ART = `${import.meta.env.BASE_URL}assets/weplay/yongmo/`;
export const yongmoArt = (name: string) => `${ART}${name}.webp`;

/** Villager portraits: 0–11 men, 12–22 women. */
const FACES = 23;
/** A bot keeps the face that goes with its name in every game. */
const BOT_FACE: Record<string, number> = {
  돌쇠: 0,
  개똥: 1,
  칠복: 2,
  만득: 3,
  차돌: 4,
  덕배: 5,
  바우: 6,
  판돌: 7,
  막동: 8,
  업동: 9,
  순돌: 10,
  삼월: 12,
  언년: 13,
  옥분: 16,
  분이: 17,
  끝순: 18,
  오월: 19,
  간난: 22,
};

const seeded = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};

/**
 * One distinct portrait per seat. It depends only on the seed and the names,
 * so everyone at the same table sees the same faces.
 */
export function yongmoFaces(seed: number, names: string[]): number[] {
  const random = seeded(seed);
  const taken = new Set<number>();
  const faces = names.map((name) => {
    const face = BOT_FACE[name];
    if (face === undefined || taken.has(face)) return -1;
    taken.add(face);
    return face;
  });
  const free = Array.from({ length: FACES }, (_, face) => face).filter(
    (face) => !taken.has(face),
  );
  for (let index = free.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [free[index], free[other]] = [free[other], free[index]];
  }
  return faces.map((face) => (face >= 0 ? face : (free.pop() ?? 0)));
}

export function YongmoFace({ face }: { face: number }) {
  return (
    <img
      className="yongmo-face"
      src={yongmoArt(`face-${String(face).padStart(2, "0")}`)}
      alt=""
      width={224}
      height={224}
      decoding="async"
      draggable={false}
    />
  );
}

/** The small round portrait that stands for a role. */
export function YongmoEmblem({ role }: { role: YongmoRole }) {
  return (
    <img
      className="yongmo-emblem"
      src={yongmoArt(`mark-${role}`)}
      alt=""
      width={128}
      height={128}
      decoding="async"
      draggable={false}
    />
  );
}

export function YongmoRoleArt({ role }: { role: YongmoRole }) {
  return (
    <img
      className="yongmo-role-art"
      src={yongmoArt(`role-${role}`)}
      alt=""
      width={640}
      height={960}
      decoding="async"
      draggable={false}
    />
  );
}

// Where each drifting mote starts (% across, % down at night), its delay and its time.
const DRIFT = [
  [6, 58, 0, 17],
  [19, 34, -6, 23],
  [33, 66, -11, 15],
  [48, 42, -3, 26],
  [62, 72, -14, 19],
  [77, 38, -8, 16],
  [91, 61, -1, 22],
];

/**
 * The village yard. Day and night are the same place, so one fades into the
 * other. The yard is never quite still: leaves come down from the old tree by
 * day, and fireflies wander at night.
 */
export function YongmoScene({ night }: { night: boolean }) {
  return (
    <div
      className={`yongmo-scene${night ? " is-night" : ""}`}
      aria-hidden="true"
    >
      <img src={yongmoArt("day")} alt="" decoding="async" draggable={false} />
      <img
        className={night ? "is-on" : ""}
        src={yongmoArt("night")}
        alt=""
        decoding="async"
        draggable={false}
      />
      {DRIFT.map(([x, y, delay, time]) => (
        <i
          key={x}
          style={
            {
              "--x": `${x}%`,
              "--y": `${y}%`,
              "--delay": `${delay}s`,
              "--time": `${time}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

/** The brushed title. The lettering is a picture, so it is named for readers. */
export function YongmoTitle() {
  return (
    <span className="yongmo-title">
      <span className="yongmo-title-ink" role="img" aria-label={YONGMO_TITLE} />
      <span className="yongmo-title-seal" lang="zh-Hant">
        {YONGMO_HANJA}
      </span>
    </span>
  );
}

/**
 * The key picture behind the lobby and on the catalogue card. In the lobby it
 * moves: a short silent loop of the same picture (the camera never moves)
 * fades in over the still once it can play, unless the device saves data.
 */
export function YongmoKeyArt({ moving = false }: { moving?: boolean }) {
  const [play] = useState(
    () =>
      moving &&
      typeof window !== "undefined" &&
      !(navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData,
  );
  const [ready, setReady] = useState(false);
  return (
    <>
      <img
        className="yongmo-key-art"
        src={yongmoArt("cover")}
        alt=""
        width={1600}
        height={905}
        decoding="async"
        draggable={false}
      />
      {play && (
        <video
          className={`yongmo-key-art is-moving${ready ? " is-on" : ""}`}
          src={`${ART}cover.mp4`}
          muted
          loop
          autoPlay
          playsInline
          preload="auto"
          disablePictureInPicture
          tabIndex={-1}
          aria-hidden="true"
          onPlaying={() => setReady(true)}
        />
      )}
    </>
  );
}

export function YongmoCover() {
  return (
    <div className="yongmo-cover">
      <YongmoKeyArt />
      <YongmoTitle />
    </div>
  );
}
