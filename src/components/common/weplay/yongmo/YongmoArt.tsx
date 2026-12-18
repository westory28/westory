import { useEffect, useState, type CSSProperties } from "react";
import type { YongmoRole } from "../../../../../functions/yongmoCore.mjs";
import { YONGMO_HANJA, YONGMO_TITLE } from "../../../../lib/yongmoText";
import "./yongmo-keyart.css";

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

/**
 * Portraits close enough to pass for one person (the same hair and build):
 * never two of a set at one table (user's report, 2026-12-18: the same
 * character twice in a game). A bot whose face is taken so gets another.
 */
const LOOK_ALIKE: readonly (readonly number[])[] = [
  [0, 7],
  [1, 8],
  [2, 11],
  [3, 10],
  [12, 17],
  [13, 19],
  [18, 21],
  [20, 22],
];
const lookOf = (face: number) =>
  LOOK_ALIKE.find((set) => set.includes(face)) ?? [face];

const seeded = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};

/**
 * One portrait per seat, no two alike (`LOOK_ALIKE`). It depends only on the
 * seed and the names, so everyone at the same table sees the same faces.
 */
export function yongmoFaces(seed: number, names: string[]): number[] {
  const random = seeded(seed);
  // A face and its look-alikes leave the pool together.
  const taken = new Set<number>();
  const take = (face: number) => {
    for (const alike of lookOf(face)) taken.add(alike);
    return face;
  };
  const faces = names.map((name) => {
    const face = BOT_FACE[name];
    return face === undefined || taken.has(face) ? -1 : take(face);
  });
  const pool = Array.from({ length: FACES }, (_, face) => face);
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [pool[index], pool[other]] = [pool[other], pool[index]];
  }
  // Fifteen faces unlike each other are more than a table of twelve needs.
  return faces.map((face) => {
    if (face >= 0) return face;
    const free = pool.find((other) => !taken.has(other));
    return free === undefined ? 0 : take(free);
  });
}

/** A portrait's file: 224px for the seats, 768px (`hd`) for the end's tall strips. */
export const yongmoFaceArt = (face: number, hd = false) =>
  yongmoArt(`face-${String(face).padStart(2, "0")}${hd ? "-hd" : ""}`);

export function YongmoFace({
  face,
  hd = false,
}: {
  face: number;
  hd?: boolean;
}) {
  const side = hd ? 768 : 224;
  return (
    <img
      className="yongmo-face"
      src={yongmoFaceArt(face, hd)}
      alt=""
      width={side}
      height={side}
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

/*
 * In the lobby the picture lives: a short silent loop of it (cover.mp4, the
 * camera never moves) plays the torch flame, the constable's hat tassel and
 * robe, and the hair of the bandit hiding behind the wall. The wanted notice
 * on the boards is laid over that loop as pictures of its own: it hangs from
 * its two top nails and a light breeze lifts the rest of the sheet off the
 * wall, the free bottom corners a little more. The portrait is part of the
 * paper and never moves by itself, so the loop's own notice, whose portrait
 * stirs, is always covered.
 *
 * cover-notice/ holds, one picture each over the notice's box, the wall behind
 * the notice, the notice cut into five bands across it, its two bottom corners
 * and its shadow (VISUALS.md; the band tops and fold lines here are the ones
 * it was cut along). Each band bends at its top edge and carries the bands
 * below it; the bend leaves that edge where it is (yongmo-keyart.css). Lengths
 * are picture pixels of cover.webp (1600 x 905); the stage is the picture's
 * own box, so 1600 picture pixels are 100cqw.
 */
type Point = { x: number; y: number };
const px = (value: number) => `${(value / 16).toFixed(4)}cqw`;
/** The notice's box in the picture, which each of its pictures covers. */
const NOTICE_BOX = { x: 1271, y: 140, width: 281, height: 442 };
const PANEL = { wall: 0, band: 1, corner: 6, shadow: 8 };
/**
 * Where the still picture is laid over the loop (the loop is the still
 * stretched to 16:9, so they match once it fills the stage). The loop's own
 * sheet sways inside the notice's box, and the wall picture there is
 * see-through toward its edges: the still under it keeps that sheet from
 * showing beside the notice. Each piece reaches past the box by its feather
 * (0.5cqw, 8 picture pixels) so the box itself is fully covered. The second
 * piece is the notice's lower left, where the loop's sheet strays past the box.
 */
const LOOP_PATCHES = [
  { x: 1263, y: 132, width: 297, height: 460 },
  { x: 1254, y: 534, width: 80, height: 66 },
];
const NOTICE_ART = Array.from(
  { length: 9 },
  (_, index) => `${ART}cover-notice/${index}.webp`,
);
/**
 * A line just under the two top nails: the sheet bends below it. Points on
 * the sheet are given from its middle, along it (x) and down the sheet (y).
 */
const HINGE = { x: 1407.37, y: 205.75, tilt: -15.51 };
const ALONG = {
  x: Math.cos((HINGE.tilt * Math.PI) / 180),
  y: Math.sin((HINGE.tilt * Math.PI) / 180),
};
/** Where a point of the sheet is in the picture. */
const onSheet = ({ x, y }: Point): Point => ({
  x: HINGE.x + x * ALONG.x - y * ALONG.y,
  y: HINGE.y + x * ALONG.y + y * ALONG.x,
});
/** Where each band starts down the sheet, top to bottom. */
const BAND_TOPS = [0, 45, 105, 175, 255];
/** The two bottom corners (right, left) fold along a line across each. */
const FOLDS = [
  {
    from: { x: 50, y: 294.4 },
    to: { x: -35.2, y: 341.2 },
    corner: { x: 36.2, y: 350.7 },
    time: 6.4,
    delay: 0,
  },
  {
    from: { x: -201.8, y: 267 },
    to: { x: -154.6, y: 325.2 },
    corner: { x: -216, y: 317 },
    time: 7.6,
    delay: 1.3,
  },
].map(({ from, to, corner, ...timing }) => {
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  let normal = { x: (from.y - to.y) / length, y: (to.x - from.x) / length };
  const side =
    (corner.x - middle.x) * normal.x + (corner.y - middle.y) * normal.y;
  if (side < 0) normal = { x: -normal.x, y: -normal.y };
  // The fold's own frame in the picture: x along the fold, y toward the corner.
  const turn = HINGE.tilt + (Math.atan2(-normal.x, normal.y) * 180) / Math.PI;
  return { middle, turn, ...timing };
});

/** One of the notice's pictures, laid over its box. */
function NoticePanel({ index }: { index: number }) {
  return (
    <i
      className="yongmo-keyart-panel"
      style={{
        left: px(NOTICE_BOX.x),
        top: px(NOTICE_BOX.y),
        width: px(NOTICE_BOX.width),
        height: px(NOTICE_BOX.height),
        backgroundImage: `url("${NOTICE_ART[index]}")`,
      }}
    />
  );
}

/** A point to bend about, for a layer laid over the whole stage. */
const pivot = ({ x, y }: Point) => `${px(x)} ${px(y)}`;

function NoticeCorner({ index }: { index: number }) {
  const fold = FOLDS[index];
  return (
    <div
      className="yongmo-keyart-flap"
      style={
        {
          transformOrigin: pivot(onSheet(fold.middle)),
          "--ym-turn": `${fold.turn}deg`,
          "--ym-time": `${fold.time}s`,
          animationDelay: `${fold.delay}s`,
        } as CSSProperties
      }
    >
      <NoticePanel index={PANEL.corner + index} />
    </div>
  );
}

function NoticeBand({ index }: { index: number }) {
  return (
    <div
      className="yongmo-keyart-band"
      style={
        {
          transformOrigin: pivot(onSheet({ x: 0, y: BAND_TOPS[index] })),
          // The bands nearer the free edge give a little more.
          "--ym-gain": index > 2 ? "1.35" : "1",
          animationDelay: `${index * 0.12}s`,
        } as CSSProperties
      }
    >
      <NoticePanel index={PANEL.band + index} />
      {index < BAND_TOPS.length - 1 ? (
        <NoticeBand index={index + 1} />
      ) : (
        FOLDS.map((_, corner) => <NoticeCorner key={corner} index={corner} />)
      )}
    </div>
  );
}

/** The notice moves only once all its pictures are ready; until then it is the still. */
function useDecoded(sources: string[]) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    const decoding = sources.map((src) => {
      const image = new Image();
      image.src = src;
      return image.decode();
    });
    Promise.all(decoding).then(
      () => live && setReady(true),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [sources]);
  return ready;
}

function MovingKeyArt() {
  const ready = useDecoded(NOTICE_ART);
  const [playing, setPlaying] = useState(false);
  return (
    <div className="yongmo-keyart" aria-hidden="true">
      <div
        className="yongmo-keyart-stage"
        style={{ "--ym-turn": `${HINGE.tilt}deg` } as CSSProperties}
      >
        <img
          className="yongmo-key-art"
          src={yongmoArt("cover")}
          alt=""
          width={1600}
          height={905}
          decoding="async"
          draggable={false}
        />
        {/* Shown only once the notice covers its own, still portrait. */}
        <video
          className={`yongmo-keyart-loop${ready && playing ? " is-on" : ""}`}
          src={`${ART}cover.mp4`}
          muted
          loop
          autoPlay
          playsInline
          preload="auto"
          disablePictureInPicture
          tabIndex={-1}
          onPlaying={() => setPlaying(true)}
        />
        {ready && (
          <>
            {LOOP_PATCHES.map((patch) => (
              <i
                key={`${patch.x}/${patch.y}`}
                className="yongmo-keyart-patch"
                style={{
                  left: px(patch.x),
                  top: px(patch.y),
                  width: px(patch.width),
                  height: px(patch.height),
                  backgroundImage: `url("${yongmoArt("cover")}")`,
                  backgroundSize: `${px(1600)} ${px(905)}`,
                  backgroundPosition: `${px(-patch.x)} ${px(-patch.y)}`,
                }}
              />
            ))}
            <NoticePanel index={PANEL.wall} />
            <i
              className="yongmo-keyart-shadow"
              style={{ transformOrigin: pivot(HINGE) }}
            >
              <NoticePanel index={PANEL.shadow} />
            </i>
            <NoticeBand index={0} />
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The key picture behind the lobby and on the catalogue card. In the lobby
 * it moves, unless the device saves data.
 */
export function YongmoKeyArt({ moving = false }: { moving?: boolean }) {
  const [move] = useState(
    () =>
      moving &&
      typeof window !== "undefined" &&
      !(navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData,
  );
  if (move) return <MovingKeyArt />;
  return (
    <img
      className="yongmo-key-art"
      src={yongmoArt("cover")}
      alt=""
      width={1600}
      height={905}
      decoding="async"
      draggable={false}
    />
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
