// Painted art for 빵주모의 주막. The pictures live in
// public/assets/weplay/jumak/v1/ (see jumakSprites.ts for their sizes); this
// file places them and adds the moving parts around them.
import { memo, type CSSProperties } from "react";
import type { JumakCookAction, JumakIngredientId, JumakVesselId } from "./jumakRecipes";
import { JUMAK_SPRITES, type JumakSpriteName } from "./jumakSprites";

const ART = `${import.meta.env.BASE_URL}assets/weplay/jumak/v1/`;
export const jumakArt = (name: JumakSpriteName) => `${ART}${name}.webp`;

export const JUMAK_GUEST_LOOKS = [
  "seonbi",
  "bobusang",
  "kkoma",
  "halmeoni",
  "nageune",
  "assi",
] as const;
export const JUMO_POSES = ["idle", "toss", "stir", "oops", "cheer", "wow"] as const;
export type JumoPose = (typeof JUMO_POSES)[number];
export type GuestMood = "wait" | "happy" | "sad";

/** Sprites are stored at twice their size on the stage. */
export function Sprite({
  name,
  scale = 0.5,
  className,
  style,
}: {
  name: JumakSpriteName;
  scale?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const [width, height] = JUMAK_SPRITES[name];
  return (
    <img
      className={className}
      src={jumakArt(name)}
      alt=""
      width={Math.round(width * scale)}
      height={Math.round(height * scale)}
      draggable={false}
      decoding="async"
      style={style}
    />
  );
}

let preloading: Promise<void> | null = null;
/** Fetch and decode every picture once, so nothing pops in mid-round. */
export function preloadJumakArt() {
  if (!preloading)
    preloading = Promise.all(
      (Object.keys(JUMAK_SPRITES) as JumakSpriteName[]).map(
        (name) =>
          new Promise<void>((resolve) => {
            const image = new Image();
            image.onload = () => {
              image.decode().then(resolve, resolve);
            };
            image.onerror = () => resolve();
            image.src = jumakArt(name);
          }),
      ),
    ).then(() => undefined);
  return preloading;
}

/* -------------------------------------------------------------- scenery */

/** The back wall, with light from the window and the yard beyond the door. */
export const JumakBackdrop = memo(function JumakBackdrop() {
  return (
    <div className="jumak-backdrop" aria-hidden="true">
      <Sprite name="bg" scale={0.8} className="jumak-bg" />
      <div className="jumak-yard">
        <span className="jumak-leaf jumak-leaf--1" />
        <span className="jumak-leaf jumak-leaf--2" />
        <span className="jumak-leaf jumak-leaf--3" />
        <div className="jumak-hen">
          <div className="jumak-hen-walk">
            <Sprite name="hen-1" scale={0.42} />
            <Sprite name="hen-2" scale={0.42} />
          </div>
          <div className="jumak-hen-peck">
            <Sprite name="hen-3" scale={0.42} />
            <Sprite name="hen-4" scale={0.42} />
          </div>
        </div>
      </div>
      <div className="jumak-light">
        {Array.from({ length: 9 }, (_, index) => (
          <span key={index} className={`jumak-mote jumak-mote--${index + 1}`} />
        ))}
      </div>
    </div>
  );
});

/** Counter, clay stove and the guests' platform. */
export const JumakForeground = memo(function JumakForeground() {
  return <Sprite name="fg" scale={0.8} className="jumak-fg" />;
});

export function JumakSign({ className = "" }: { className?: string }) {
  return (
    <div className={`jumak-sign ${className}`}>
      <Sprite name="sign" scale={0.5} />
      <span>빵주모의 주막</span>
    </div>
  );
}

/* ------------------------------------------------------------ characters */

export const JumakJumo = memo(function JumakJumo({
  pose,
  scale = 0.46,
  className = "",
}: {
  pose: JumoPose;
  scale?: number;
  className?: string;
}) {
  const [width, height] = JUMAK_SPRITES["jumo-idle"];
  return (
    <div
      className={`jumak-jumo ${className}`}
      style={{ width: width * scale, height: height * scale }}
      aria-hidden="true"
    >
      <div className="jumak-jumo-body">
        {JUMO_POSES.map((name) => (
          <Sprite
            key={name}
            name={`jumo-${name}`}
            scale={scale}
            className={name === pose ? "is-on" : undefined}
          />
        ))}
      </div>
    </div>
  );
});

export function guestLook(guest: number) {
  const count = JUMAK_GUEST_LOOKS.length;
  return JUMAK_GUEST_LOOKS[((guest % count) + count) % count];
}

export const JumakGuest = memo(function JumakGuest({
  guest,
  mood,
  scale = 0.5,
}: {
  guest: number;
  mood: GuestMood;
  scale?: number;
}) {
  const look = guestLook(guest);
  const [width, height] = JUMAK_SPRITES[`guest-${look}-wait`];
  return (
    <div
      className="jumak-guest-body"
      style={{
        width: width * scale,
        height: height * scale,
        marginTop: -height * scale,
        marginLeft: (-width * scale) / 2,
      }}
    >
      {(["wait", "happy", "sad"] as const).map((name) => (
        <Sprite
          key={name}
          name={`guest-${look}-${name}`}
          scale={scale}
          className={name === mood ? "is-on" : undefined}
        />
      ))}
    </div>
  );
});

/* ---------------------------------------------------------- food and pot */

/** The opening of each vessel, in % of its picture: centre x, centre y,
 * half width, half height. */
const MOUTH: Record<JumakVesselId, readonly [number, number, number, number]> = {
  "brass-bowl": [50, 31, 46, 28],
  "porcelain-bowl": [50, 30, 46, 27],
  ttukbaegi: [49, 24, 36, 19],
  plate: [50, 47, 42, 35],
};
/** Liquids are painted as a pool in the vessel; the rest are piled pictures. */
const POOL: Partial<Record<JumakIngredientId, string>> = {
  broth: "broth",
  "soy-sauce": "soy",
  batter: "batter",
  "sesame-oil": "oil",
  gochujang: "gochujang",
};
const PILE = [
  [0, -0.02],
  [-0.36, -0.2],
  [0.36, -0.18],
  [-0.12, -0.46],
  [0.22, -0.42],
  [0, -0.64],
] as const;

export function vesselBox(vessel: JumakVesselId, scale: number) {
  const [width, height] = JUMAK_SPRITES[`vessel-${vessel}`];
  return { width: width * scale, height: height * scale };
}

export function JumakVessel({
  vessel,
  scale,
  className,
}: {
  vessel: JumakVesselId;
  scale: number;
  className?: string;
}) {
  return <Sprite name={`vessel-${vessel}`} scale={scale} className={className} />;
}

export function JumakIngredient({
  id,
  className,
  scale = 0.5,
  style,
}: {
  id: JumakIngredientId;
  className?: string;
  scale?: number;
  style?: CSSProperties;
}) {
  return (
    <Sprite name={`ing-${id}`} scale={scale} className={className} style={style} />
  );
}

/** A finished dish drawn `width` wide: the picture shares its vessel's width. */
export function JumakDish({
  dishId,
  width,
  className,
}: {
  dishId: string;
  width: number;
  className?: string;
}) {
  const name = `dish-${dishId}` as JumakSpriteName;
  if (!(name in JUMAK_SPRITES)) return null;
  const [w, h] = JUMAK_SPRITES[name];
  return (
    <img
      className={className}
      src={jumakArt(name)}
      alt=""
      width={Math.round(width)}
      height={Math.round((h * width) / w)}
      draggable={false}
      decoding="async"
    />
  );
}

export interface PotProps {
  vessel: JumakVesselId;
  ingredients: readonly JumakIngredientId[];
  cooked: readonly JumakCookAction[];
  cooking: JumakCookAction | null;
  burnt: boolean;
  mixCount: number;
  mixTaps: number;
  dishId: string;
  ready: boolean;
  scale: number;
}

/** The vessel on the stove: what has gone in so far, the cooking, and the
 * finished dish once every step is done. */
export function JumakPot({
  vessel,
  ingredients,
  cooked,
  cooking,
  burnt,
  mixCount,
  mixTaps,
  dishId,
  ready,
  scale,
}: PotProps) {
  const { width, height } = vesselBox(vessel, scale);
  const [cx, cy, rx, ry] = MOUTH[vessel];
  const mx = (cx * width) / 100;
  const my = (cy * height) / 100;
  const hx = (rx * width) / 100;
  const hy = (ry * height) / 100;
  // Food may rise above the rim but never shows below its front edge.
  const clip = `path("M ${mx - hx} ${-height} L ${mx + hx} ${-height} L ${mx + hx} ${my} A ${hx} ${hy} 0 0 1 ${mx - hx} ${my} Z")`;
  const piece = width * (vessel === "plate" ? 0.44 : 0.5);
  let solid = 0;
  const pools = new Set<string>();
  const layers = ingredients.map((id, index) => {
    const pool = POOL[id];
    if (pool) {
      pools.add(pool);
      return <span key={index} className={`jumak-pool is-${pool}`} />;
    }
    const [ox, oy] = PILE[solid++ % PILE.length];
    return (
      <JumakIngredient
        key={index}
        id={id}
        className="jumak-pile"
        scale={piece / JUMAK_SPRITES[`ing-${id}`][0]}
        style={{
          left: mx + ox * hx - piece / 2,
          top: my + oy * hy - piece * 0.5,
        }}
      />
    );
  });
  const liquid = pools.has("broth");
  const frying = cooking === "stir-fry" || cooking === "pan-fry" || cooking === "flip";
  return (
    <div
      className={`jumak-pot is-${vessel}${cooking ? ` is-cooking is-${cooking}` : ""}${burnt ? " is-burnt" : ""}${ready ? " is-ready" : ""}${liquid ? " has-liquid" : ""}`}
      style={
        {
          width,
          height,
          "--mouth-x": `${mx}px`,
          "--mouth-y": `${my}px`,
          "--mouth-w": `${hx * 2}px`,
          "--mouth-h": `${hy * 2}px`,
        } as CSSProperties
      }
    >
      <JumakVessel vessel={vessel} scale={scale} className="jumak-pot-vessel" />
      <div className="jumak-pot-food" style={{ clipPath: clip }}>
        <div
          className={`jumak-pot-mix${mixCount ? ` is-turn-${mixCount % 2}` : ""}${cooking === "flip" ? " is-flipping" : ""}`}
          style={{ "--mixed": mixTaps ? mixCount / mixTaps : 0 } as CSSProperties}
        >
          {layers}
          {mixCount > 0 && <span className="jumak-pool is-mixed" />}
        </div>
        {(cooking === "boil" || (liquid && !ready)) && (
          <span className="jumak-bubbles">
            <i />
            <i />
            <i />
            <i />
          </span>
        )}
      </div>
      {ready && (
        <JumakDish dishId={dishId} width={width} className="jumak-pot-dish" />
      )}
      {cooking && (
        <span className="jumak-heat" aria-hidden="true">
          <Sprite name="fx-steam" scale={0.5} className="jumak-steam jumak-steam--1" />
          <Sprite name="fx-steam" scale={0.4} className="jumak-steam jumak-steam--2" />
          <Sprite name="fx-smoke" scale={0.5} className="jumak-smoke" />
          {frying && (
            <>
              <Sprite name="tool-paddle" scale={0.42} className="jumak-paddle" />
              <span className="jumak-sizzle">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </>
          )}
        </span>
      )}
      {burnt && !cooking && !ready && (
        <Sprite name="fx-smoke" scale={0.45} className="jumak-smoke is-after" />
      )}
      {mixCount > 0 && !ready && (
        <Sprite key={mixCount} name="tool-ladle" scale={0.42} className="jumak-ladle" />
      )}
      {ready && (
        <span className="jumak-done-sparkles" aria-hidden="true">
          <Sprite name="fx-sparkle" scale={0.36} />
          <Sprite name="fx-sparkle" scale={0.26} />
          <Sprite name="fx-sparkle" scale={0.3} />
        </span>
      )}
    </div>
  );
}

export function JumakFire({ burning }: { burning: boolean }) {
  return (
    <div className={`jumak-fire${burning ? " is-burning" : ""}`} aria-hidden="true">
      <span className="jumak-fire-glow" />
      <div className="jumak-fire-frames">
        <Sprite name="fire-1" scale={0.42} />
        <Sprite name="fire-2" scale={0.42} />
        <Sprite name="fire-3" scale={0.42} />
        <Sprite name="fire-4" scale={0.42} />
      </div>
      <span className="jumak-sparks">
        <i />
        <i />
        <i />
      </span>
    </div>
  );
}

/* ------------------------------------------------------------- the cover */

/** Catalog and teacher-page still. */
export function JumakCover() {
  return (
    <div className="jumak-cover" aria-hidden="true">
      <Sprite name="cover" scale={1} />
    </div>
  );
}
