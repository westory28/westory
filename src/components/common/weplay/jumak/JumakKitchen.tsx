// The kitchen of 빵주모의 주막 while a round is played. The player is the
// cook: ingredients, dishes and tools are picked up from the shelves, the
// counters and the wall and carried to the stove, the serving spot or the
// guest. Things move only by dragging them (a tap puts the thing back), or
// with the keyboard (an item, then a place); JumakGame turns each move into
// an engine event and this file shows what happens to the food.
import {
  memo,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import {
  JumakBubbles as Bubbles,
  JumakIngredient,
  JumakPot,
  JumakVapour as Vapour,
  JumakVessel,
  Sprite,
} from "./JumakArt";
import {
  JUMAK_COOK_LABELS,
  JUMAK_INGREDIENTS,
  JUMAK_VESSELS,
  type JumakCookAction,
  type JumakCookwareId,
  type JumakDish,
  type JumakIngredientId,
  type JumakStep,
  type JumakVesselId,
} from "./jumakRecipes";
import {
  JUMAK_BURN_PERMILLE,
  JUMAK_GOOD_WINDOW,
  JUMAK_PERFECT_WINDOW,
  type JumakEventKind,
} from "./jumakCore";
import { JUMAK_SPRITES, type JumakSpriteName } from "./jumakSprites";
import { playJumakSound } from "./jumakSound";

/* ------------------------------------------------------------ the layout */

type Point = { x: number; y: number };
/** Top-left of the stove picture, drawn at half its stored size. */
const STOVE = { x: 345, y: 418 };
/** Bottom centre of the cauldron in the big hole and of a pot on the small one. */
const BIG = { x: 514, y: 480 };
const SMALL = { x: 737, y: 482 };
/** Bottom centre of each fire mouth. */
const MOUTHS = { big: { x: 502, y: 622 }, small: { x: 737, y: 622 } };
const WOOD = { x: 605, y: 714 };
/** Bottom centre of the serving dish on its mat. */
export const PREP = { x: 945, y: 658 };
export const PREP_SCALE = 0.42;
/** The guest's tray table stands on the porch floor beyond the doorsill
 * (y 529); the guest sits behind it, so the table hides the waist. */
const SOBAN = { x: 1075, y: 524 };
const SOBAN_SCALE = 0.44;
/** Bottom centre of a dish set on the table top. */
export const SOBAN_DISH = { x: SOBAN.x, y: 444 };
const SHELF_SCALE = 0.45;
const COUNTER_SCALE = 0.55;
/** The serving dishes are kept together on one tray on the right table:
 * two at the back, two in front. Bottom centres. */
const TRAY = { x: 1150, y: 710, scale: 0.356 };
const VESSEL_SCALE = 0.3;
const VESSEL_SPOTS: Record<JumakVesselId, { x: number; y: number; back: boolean }> = {
  ttukbaegi: { x: 1105, y: 645, back: true },
  "porcelain-bowl": { x: 1196, y: 645, back: true },
  "brass-bowl": { x: 1105, y: 690, back: false },
  plate: { x: 1196, y: 690, back: false },
};
/** Back row first, so the front dishes are drawn over it. */
const TRAY_VESSELS = [...JUMAK_VESSELS].sort(
  (a, b) => VESSEL_SPOTS[a.id].y - VESSEL_SPOTS[b.id].y,
);
const HAND_SCALE = 0.3;
/** Pointer travel over the bowl that counts as one stir with the spoon. */
const STROKE = 90;
/** A press that moves less than this on screen is a tap, whatever the stage size. */
const TAP_SLOP_PX = 12;

const SHELF: readonly (readonly [JumakIngredientId, number, number])[] = [
  ["soy-sauce", 85, 221],
  ["gochujang", 161, 221],
  ["sesame-oil", 237, 221],
  ["broth", 313, 221],
  ["rice", 85, 316],
  ["glutinous-rice", 161, 316],
  ["batter", 237, 316],
  ["garaetteok", 313, 316],
  ["namul", 85, 410],
  ["egg", 161, 410],
  ["jujube", 237, 410],
  ["ginseng", 313, 410],
];
const COUNTER: readonly (readonly [JumakIngredientId, number, number])[] = [
  ["beef", 62, 640],
  ["chicken", 174, 640],
  ["seafood", 286, 640],
  ["shiitake", 92, 700],
  ["green-onion", 204, 700],
  ["garlic", 316, 700],
];

export type JumakZone = "big" | "small" | "bigMouth" | "smallMouth" | "prep" | "guest";
const ZONES: Record<JumakZone, readonly [number, number, number, number]> = {
  big: [400, 362, 628, 505],
  small: [652, 372, 822, 505],
  bigMouth: [425, 530, 580, 648],
  smallMouth: [680, 535, 795, 648],
  prep: [848, 548, 1040, 706],
  guest: [950, 232, 1250, 546],
};
const ZONE_NAMES: Record<JumakZone, string> = {
  big: "가마솥",
  small: "작은 솥 자리",
  bigMouth: "큰 아궁이",
  smallMouth: "작은 아궁이",
  prep: "그릇 자리",
  guest: "손님 상",
};
const ZONE_ORDER: readonly JumakZone[] = ["big", "small", "bigMouth", "smallMouth", "prep", "guest"];
/** Where a dropped thing lands. */
const ZONE_POINT: Record<JumakZone, Point> = {
  big: { x: BIG.x, y: BIG.y - 40 },
  small: { x: SMALL.x, y: SMALL.y - 28 },
  bigMouth: { x: MOUTHS.big.x, y: MOUTHS.big.y - 30 },
  smallMouth: { x: MOUTHS.small.x, y: MOUTHS.small.y - 28 },
  prep: { x: PREP.x, y: PREP.y - 34 },
  guest: SOBAN_DISH,
};

/** Where the ladle's bowl hangs while it pours into the dish on the mat. */
const POUR_AT = { x: PREP.x - 4, y: PREP.y - 128 };

const zoneAt = (p: Point): JumakZone | null =>
  ZONE_ORDER.find((zone) => {
    const [x0, y0, x1, y1] = ZONES[zone];
    return p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  }) ?? null;

const INGREDIENT_NAMES = Object.fromEntries(
  JUMAK_INGREDIENTS.map((item) => [item.id, item.name]),
) as Record<JumakIngredientId, string>;
const VESSEL_NAMES = Object.fromEntries(
  JUMAK_VESSELS.map((item) => [item.id, item.name]),
) as Record<JumakVesselId, string>;
const COOKWARE_NAMES: Record<JumakCookwareId, string> = {
  gamasot: "가마솥",
  beoncheol: "번철",
  ttukbaegi: "뚝배기",
};

const size = (name: JumakSpriteName, scale: number) => {
  const [width, height] = JUMAK_SPRITES[name];
  return { width: width * scale, height: height * scale };
};

/* -------------------------------------------------- what the kitchen holds */

export interface KitchenView {
  dish: JumakDish;
  /** Which guest's order this is; a new order starts with a clean kitchen. */
  order: number;
  step: JumakStep | undefined;
  /** The dish on the serving mat, if any. */
  serving: JumakVesselId | null;
  servingItems: JumakIngredientId[];
  /** 번철 (always, unless a 뚝배기 dish is cooking there) or 뚝배기 on the small hole. */
  smallPot: "beoncheol" | "ttukbaegi";
  /** What has gone into the pot on the stove and is not served out yet. */
  potItems: JumakIngredientId[];
  cooking: JumakCookAction | null;
  /** The pancake has been turned over. */
  flipped: boolean;
  /** Stirs done and needed while the bowl is being mixed; 0 otherwise. */
  mixCount: number;
  mixStrokes: number;
  ready: boolean;
  /** A cooking step of this dish was left on the fire until it burnt. */
  burnt: boolean;
}

/** The kitchen after the finished steps of a dish. */
export function kitchenView(
  dish: JumakDish,
  order: number,
  stepIndex: number,
  cooking: boolean,
  mixCount: number,
  burnt = false,
): KitchenView {
  const cookTotal = dish.steps.filter((step) => step.kind === "cook").length;
  let serving: JumakVesselId | null = null;
  let smallPot: KitchenView["smallPot"] = "beoncheol";
  let potItems: JumakIngredientId[] = [];
  const servingItems: JumakIngredientId[] = [];
  let cooked = 0;
  for (const step of dish.steps.slice(0, stepIndex)) {
    if (step.kind === "vessel") serving = step.vessel;
    else if (step.kind === "pot") smallPot = step.cookware;
    else if (step.kind === "add") potItems.push(step.ingredient);
    else if (step.kind === "top") servingItems.push(step.ingredient);
    else if (step.kind === "cook" && ++cooked === cookTotal) {
      // Served out of the pot: the soup is ladled, the pan emptied, and a dish
      // cooked in its own 뚝배기 is carried over whole.
      servingItems.push(...potItems);
      potItems = [];
      if (smallPot === "ttukbaegi" && !serving) {
        serving = "ttukbaegi";
        smallPot = "beoncheol";
      }
    }
  }
  const step = dish.steps[stepIndex];
  return {
    dish,
    order,
    step,
    serving,
    servingItems,
    smallPot,
    potItems,
    cooking: step?.kind === "cook" && cooking ? step.action : null,
    flipped: cooked > 0 && cooked < cookTotal,
    mixCount: step?.kind === "mix" ? mixCount : 0,
    mixStrokes: step?.kind === "mix" ? step.strokes : 0,
    ready: stepIndex >= dish.steps.length,
    burnt,
  };
}

/** The hole the dish cooks in, or null for a dish only put together. */
const potZoneOf = (view: KitchenView): "big" | "small" | null =>
  view.dish.cookware === null ? null : view.dish.cookware === "gamasot" ? "big" : "small";

/** A pancake (해물파전) is turned over and lifted with the 뒤집개, never by hand. */
const spatulaDish = (view: KitchenView) =>
  view.dish.steps.some((step) => step.kind === "cook" && step.action === "pan-fry");
/** The 뒤집개 carried over the griddle picks the turned pancake up onto its blade. */
const canScoop = (view: KitchenView, zone: JumakZone | null) =>
  spatulaDish(view) && view.cooking === "flip" && zone === potZoneOf(view);

/** What to do next, as "thing → place", for the order slip. */
export function jumakHint(view: KitchenView) {
  const step = view.step;
  const pot = view.dish.cookware ? COOKWARE_NAMES[view.dish.cookware] : "";
  if (!step) return "손님 상에 내기";
  switch (step.kind) {
    case "vessel":
      return `${VESSEL_NAMES[step.vessel]} → 그릇 자리`;
    case "pot":
      return `${COOKWARE_NAMES[step.cookware]} → 작은 솥 자리`;
    case "add":
      return `${INGREDIENT_NAMES[step.ingredient]} → ${pot}`;
    case "top":
      return `${INGREDIENT_NAMES[step.ingredient]} → 그릇`;
    case "mix":
      return `숟가락으로 비비기 ${view.mixCount}/${step.strokes}`;
    default:
      if (!view.cooking)
        return step.action === "flip"
          ? "뒤집개 → 번철"
          : `장작 → ${potZoneOf(view) === "big" ? "큰" : "작은"} 아궁이`;
      if (view.cooking === "pan-fry") return "다 익으면 뒤집개 → 번철";
      if (spatulaDish(view)) return "다 익으면 뒤집개로 떠서 → 그릇";
      if (view.dish.cookware === "ttukbaegi") return "다 끓으면 뚝배기 → 그릇 자리";
      return view.dish.cookware === "gamasot"
        ? "다 끓으면 국자로 떠서 → 그릇"
        : "다 익으면 번철 음식 → 그릇";
  }
}

/* ---------------------------------------------------- moves and their events */

export type JumakSource =
  | { kind: "ingredient"; id: JumakIngredientId }
  | { kind: "vessel"; id: JumakVesselId }
  | { kind: "wood" }
  | { kind: "spatula" }
  | { kind: "spoon" }
  | { kind: "food" }
  | { kind: "bowl" };
export type JumakMoveResult = "ok" | "wrong" | "ignored";
type Move = { k: JumakEventKind; id?: string } | "misplaced" | null;

const sourceKey = (source: JumakSource) =>
  "id" in source ? `${source.kind}:${source.id}` : source.kind;
const sourceName = (source: JumakSource, view: KitchenView) => {
  switch (source.kind) {
    case "ingredient":
      return INGREDIENT_NAMES[source.id];
    case "vessel":
      return VESSEL_NAMES[source.id];
    case "wood":
      return "장작";
    case "spatula":
      return "뒤집개";
    case "spoon":
      return "숟가락";
    case "food":
      return `${view.dish.cookware ? COOKWARE_NAMES[view.dish.cookware] : ""} 음식`;
    default:
      return view.dish.name;
  }
};

/** The engine event a thing put in a place makes; "misplaced" for the right
 * move made at the wrong pot or fire, null when nothing happens there. */
function moveFor(source: JumakSource, zone: JumakZone, view: KitchenView): Move {
  const potZone = potZoneOf(view);
  const atPot = zone === "big" || zone === "small";
  switch (source.kind) {
    case "ingredient":
      if (zone === "prep") return { k: "top", id: source.id };
      if (!atPot) return null;
      return potZone && zone !== potZone ? "misplaced" : { k: "add", id: source.id };
    case "vessel":
      if (zone === "prep") return { k: "vessel", id: source.id };
      if (zone === "small" && source.id === "ttukbaegi") return { k: "pot", id: "ttukbaegi" };
      return atPot ? "misplaced" : null;
    case "wood": {
      if (zone !== "bigMouth" && zone !== "smallMouth") return null;
      const mouth = potZone === "big" ? "bigMouth" : "smallMouth";
      return potZone && zone !== mouth ? "misplaced" : { k: "fire" };
    }
    case "spatula":
      if (!atPot) return null;
      // Let go over the turned pancake without lifting it: nothing happens.
      if (canScoop(view, zone)) return null;
      return potZone && zone !== potZone ? "misplaced" : { k: "flip" };
    case "spoon":
      return zone === "prep" ? { k: "mix" } : null;
    case "food":
      return zone === "prep" ? { k: "plate" } : null;
    default:
      return zone === "guest" ? { k: "serve" } : null;
  }
}

/** Places that take the thing in hand, lit up while it is carried. */
function acceptsAny(source: JumakSource, zone: JumakZone) {
  switch (source.kind) {
    case "ingredient":
      return zone === "big" || zone === "small" || zone === "prep";
    case "vessel":
      return zone === "prep" || (zone === "small" && source.id === "ttukbaegi");
    case "spatula":
      return zone === "small" || zone === "big";
    case "wood":
      return zone === "bigMouth" || zone === "smallMouth";
    case "spoon":
    case "food":
      return zone === "prep";
    default:
      return zone === "guest";
  }
}

/* -------------------------------------------------------------- the pots */

const GAMASOT = (() => {
  const [width, height] = JUMAK_SPRITES["pot-gamasot"];
  const w = Math.round(width * 0.39);
  return { w, h: Math.round(height * 0.39 * 0.62), clip: 72 };
})();
const BEONCHEOL = (() => {
  const [width, height] = JUMAK_SPRITES["pot-beoncheol"];
  return { w: Math.round(width * 0.34), h: Math.round(height * 0.34 * 0.6) };
})();
/** Liquids colour the soup; the rest float in it. */
const SOUP_COLOR: Partial<Record<JumakIngredientId, string>> = {
  broth: "broth",
  "soy-sauce": "soy",
};
const FLOAT_SLOTS = [
  [-0.42, 0.05],
  [0.36, -0.1],
  [-0.05, -0.3],
  [0.12, 0.25],
  [-0.28, -0.32],
  [0.46, 0.18],
] as const;

function Floaters({
  items,
  rx,
  ry,
  piece,
}: {
  items: readonly JumakIngredientId[];
  rx: number;
  ry: number;
  piece: number;
}) {
  let slot = 0;
  return (
    <>
      {items.map((id, index) => {
        if (SOUP_COLOR[id] || id === "sesame-oil" || id === "batter") return null;
        const [ox, oy] = FLOAT_SLOTS[slot++ % FLOAT_SLOTS.length];
        const [w] = JUMAK_SPRITES[`ing-${id}`];
        return (
          <span
            key={`${id}-${index}`}
            className="jumak-floater"
            style={
              {
                left: rx + ox * rx - piece / 2,
                top: ry + oy * ry - piece * 0.55,
                "--bob-delay": `${-index * 0.37}s`,
              } as CSSProperties
            }
          >
            <JumakIngredient id={id} scale={piece / w} />
          </span>
        );
      })}
    </>
  );
}

/** The big iron cauldron sunk in the stove, and whatever boils in it. */
const Cauldron = memo(function Cauldron({
  items,
  cooking,
  wrong,
  ladled,
}: {
  items: readonly JumakIngredientId[];
  cooking: boolean;
  wrong: string;
  /** The soup is in the ladle: only a little is left in the pot. */
  ladled: boolean;
}) {
  const colors = items.map((id) => SOUP_COLOR[id]).filter(Boolean);
  const soup = colors.includes("broth") ? "broth" : colors[0];
  return (
    <div
      className={`jumak-cauldron${cooking ? " is-cooking" : ""}${ladled ? " is-ladled" : ""}${wrong}`}
      style={{
        left: BIG.x - GAMASOT.w / 2,
        top: BIG.y - GAMASOT.clip,
        width: GAMASOT.w,
        height: GAMASOT.clip,
      }}
    >
      <div className="jumak-cauldron-body">
        <img
          src={`${import.meta.env.BASE_URL}assets/weplay/jumak/v1/pot-gamasot.webp`}
          alt=""
          width={GAMASOT.w}
          height={GAMASOT.h}
          style={{ height: GAMASOT.h }}
          draggable={false}
          decoding="async"
        />
      </div>
      <div className={`jumak-surface${soup ? ` is-${soup}` : " is-empty"}`}>
        {colors.includes("soy") && soup === "broth" && <span className="jumak-soy-swirl" />}
        <Floaters items={items} rx={66} ry={19} piece={36} />
        {cooking && <Bubbles />}
        {cooking && <span className="jumak-foam" />}
      </div>
      {cooking && <Vapour />}
    </div>
  );
});

/** The flat iron griddle on the small hole: oil, a pancake or stir-fry. */
const Griddle = memo(function Griddle({
  items,
  cooking,
  flipped,
  flips,
  wrong,
  lifted,
}: {
  items: readonly JumakIngredientId[];
  cooking: JumakCookAction | null;
  flipped: boolean;
  flips: number;
  wrong: string;
  /** The food is on the spatula in hand: only the oil is left on the pan. */
  lifted: boolean;
}) {
  const oiled = items.includes("sesame-oil") || items.includes("soy-sauce");
  const pancake = items.includes("batter");
  const pieces = items.filter((id) => id !== "batter" && id !== "sesame-oil" && id !== "soy-sauce");
  return (
    <div
      className={`jumak-griddle${cooking ? " is-cooking" : ""}${wrong}`}
      style={{
        left: SMALL.x - BEONCHEOL.w / 2,
        top: SMALL.y - BEONCHEOL.h,
        width: BEONCHEOL.w,
        height: BEONCHEOL.h,
      }}
    >
      <Sprite
        name="pot-beoncheol"
        scale={0.34}
        className="jumak-griddle-body"
        style={{ height: BEONCHEOL.h }}
      />
      <div className={`jumak-pan${oiled ? " is-oiled" : ""}${items.includes("soy-sauce") ? " is-glazed" : ""}`}>
        {lifted ? null : pancake ? (
          <span key={flips} className={`jumak-pancake${flipped ? " is-flipped" : ""}${flips ? " is-tossed" : ""}`}>
            {!flipped && <Floaters items={pieces} rx={44} ry={13} piece={30} />}
          </span>
        ) : (
          <span className="jumak-stirfry">
            <Floaters items={pieces} rx={52} ry={15} piece={34} />
          </span>
        )}
        {cooking && (
          <span className="jumak-sizzle" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        )}
      </div>
      {cooking && <Vapour />}
      {cooking === "stir-fry" && (
        <span className="jumak-stir-hand" aria-hidden="true">
          <Sprite name="hand-paddle" scale={0.24} />
        </span>
      )}
    </div>
  );
});

function SmallPot({
  view,
  hidden,
  lifted,
  wrong,
  flips,
}: {
  view: KitchenView;
  hidden: boolean;
  lifted: boolean;
  wrong: string;
  flips: number;
}) {
  if (hidden) return null;
  if (view.smallPot === "beoncheol") {
    // Always on the stove; it holds food only for a dish fried on it.
    const mine = view.dish.cookware === "beoncheol";
    return (
      <Griddle
        items={mine ? view.potItems : []}
        cooking={mine ? view.cooking : null}
        flipped={mine && view.flipped}
        flips={mine ? flips : 0}
        wrong={wrong}
        lifted={mine && lifted}
      />
    );
  }
  const scale = 0.36;
  const box = size("vessel-ttukbaegi", scale);
  return (
    <div
      className={`jumak-small-pot${view.cooking ? " is-cooking" : ""}${wrong}`}
      style={{ left: SMALL.x - box.width / 2, top: SMALL.y + 8 - box.height }}
    >
      <JumakPot
        vessel="ttukbaegi"
        ingredients={view.potItems}
        mixCount={0}
        mixStrokes={0}
        dishId={view.dish.id}
        ready={false}
        scale={scale}
        boiling={!!view.cooking}
      />
    </div>
  );
}

/** Flames in a fire mouth; they catch, grow with the cooking and die down. */
function HearthFire({
  at,
  lit,
  steady,
  embers,
}: {
  at: Point;
  lit: boolean;
  /** Still burning from the step before (a pancake turned over). */
  steady: boolean;
  embers: number;
}) {
  const big = at === MOUTHS.big;
  return (
    <div
      className={`jumak-fire${big ? " is-big" : " is-small"}${lit ? " is-lit" : ""}${steady ? " is-steady" : ""}`}
      style={{ left: at.x, top: at.y }}
      aria-hidden="true"
    >
      <span className="jumak-fire-ash" />
      {!lit && embers > 0 && <span key={embers} className="jumak-embers" />}
      {lit && (
        <>
          <span className="jumak-fire-glow" />
          <span className="jumak-fire-frames">
            <Sprite name="fire-1" scale={big ? 0.34 : 0.27} />
            <Sprite name="fire-2" scale={big ? 0.34 : 0.27} />
            <Sprite name="fire-3" scale={big ? 0.34 : 0.27} />
            <Sprite name="fire-4" scale={big ? 0.34 : 0.27} />
          </span>
          <span className="jumak-sparks">
            <i />
            <i />
            <i />
            <i />
          </span>
        </>
      )}
    </div>
  );
}

/** The doneness gauge over the pot on the fire. */
function CookGauge({
  at,
  action,
  cooking,
  markerRef,
}: {
  at: Point;
  action: JumakCookAction;
  cooking: boolean;
  markerRef: RefObject<HTMLDivElement>;
}) {
  const span = (from: number, to: number) => `${((to - from) * 100) / JUMAK_BURN_PERMILLE}%`;
  return (
    <div
      className={`jumak-cook-gauge${cooking ? " is-cooking" : ""}`}
      style={{ left: at.x, top: at.y }}
      aria-hidden="true"
    >
      <span className="jumak-cook-label">{JUMAK_COOK_LABELS[action]}</span>
      <div className="jumak-cook-track">
        <div className="jumak-cook-zones">
          <span style={{ width: span(0, JUMAK_GOOD_WINDOW[0]) }} className="is-under" />
          <span style={{ width: span(JUMAK_GOOD_WINDOW[0], JUMAK_PERFECT_WINDOW[0]) }} className="is-good" />
          <span style={{ width: span(JUMAK_PERFECT_WINDOW[0], JUMAK_PERFECT_WINDOW[1]) }} className="is-perfect" />
          <span style={{ width: span(JUMAK_PERFECT_WINDOW[1], JUMAK_GOOD_WINDOW[1]) }} className="is-good" />
          <span style={{ flex: 1 }} className="is-over" />
        </div>
        <div ref={markerRef} className="jumak-cook-marker" />
      </div>
    </div>
  );
}

/* --------------------------------------------------------- the hand */

const HANDS = {
  open: { name: "hand-open", hot: [0.3, 0.3] },
  grab: { name: "hand-grab", hot: [0.1, 0.22] },
  ladle: { name: "hand-ladle", hot: [0.15, 0.72] },
  spatula: { name: "hand-spatula", hot: [0.14, 0.74] },
  spoon: { name: "hand-spoon", hot: [0.1, 0.86] },
} as const satisfies Record<string, { name: JumakSpriteName; hot: readonly [number, number] }>;
type HandKind = keyof typeof HANDS;

function handFor(source: JumakSource | null, view: KitchenView): HandKind {
  if (!source) return "open";
  if (source.kind === "spatula") return "spatula";
  if (source.kind === "spoon") return "spoon";
  if (source.kind === "food")
    return view.dish.cookware === "gamasot"
      ? "ladle"
      : view.dish.cookware === "beoncheol"
        ? "spatula"
        : "grab";
  return "grab";
}

/** The thing in hand (or flying back to its place). */
function Carried({ source, view }: { source: JumakSource; view: KitchenView }) {
  switch (source.kind) {
    case "ingredient":
      return <JumakIngredient id={source.id} scale={0.5} />;
    case "vessel":
      return <JumakVessel vessel={source.id} scale={0.3} />;
    case "wood":
      return <Sprite name="tool-firewood" scale={0.36} />;
    case "spatula":
      return <Sprite name="tool-spatula" scale={0.5} />;
    case "spoon":
      return <Sprite name="tool-spoon" scale={0.5} />;
    case "food":
      if (view.dish.cookware === "ttukbaegi")
        return (
          <JumakPot
            vessel="ttukbaegi"
            ingredients={view.potItems}
            mixCount={0}
            mixStrokes={0}
            dishId={view.dish.id}
            ready={false}
            scale={0.36}
            steaming
          />
        );
      return <Scoop view={view} />;
    default:
      return view.serving ? (
        <JumakPot
          vessel={view.serving}
          ingredients={view.servingItems}
          mixCount={0}
          mixStrokes={0}
          dishId={view.dish.id}
          ready={view.ready}
          scale={PREP_SCALE * 0.9}
          still
          burnt={view.burnt}
        />
      ) : null;
  }
}

/** The colour of a ladleful, matching the soup in the cauldron. */
function soupTone(items: readonly JumakIngredientId[]) {
  const colors = items.map((id) => SOUP_COLOR[id]);
  if (colors.includes("broth")) return colors.includes("soy") ? "seasoned" : "broth";
  return colors.includes("soy") ? "soy" : "broth";
}

/** Soup in the ladle's bowl, or the food on the spatula's blade. */
function Scoop({ view, tone }: { view: KitchenView; tone?: string }) {
  if (view.dish.cookware !== "gamasot")
    return (
      <span className={`jumak-scoop is-${view.potItems.includes("batter") ? "pancake" : "stirfry"}`} />
    );
  const bits = view.potItems
    .filter((id) => !SOUP_COLOR[id] && id !== "sesame-oil" && id !== "batter")
    .slice(-2);
  return (
    <span className={`jumak-scoop is-soup is-${tone ?? soupTone(view.potItems)}`}>
      {bits.map((id, index) => (
        <JumakIngredient key={id} id={id} scale={0.13} className={`jumak-scoop-bit is-${index + 1}`} />
      ))}
      <i className="jumak-scoop-steam" />
      <i className="jumak-scoop-steam is-2" />
    </span>
  );
}

/** Tools are part of the hand picture; food on a ladle or spatula sits on its
 * head; everything else is held in the fist. */
const inHandPicture = (source: JumakSource, view: KitchenView) =>
  source.kind === "spatula" ||
  source.kind === "spoon" ||
  (source.kind === "food" && view.dish.cookware !== "ttukbaegi");

/* ----------------------------------------------------------- the kitchen */

interface Held {
  source: JumakSource;
  from: Point;
  pointerId: number | null;
  /** drag: a finger or the mouse button is down; held: picked up with the keyboard. */
  mode: "drag" | "held";
  /** The 뒤집개 that lifted the food in hand; it goes back to the wall with it. */
  tool?: "spatula";
  down: Point;
  /** Carried farther than a tap from where it was pressed. */
  moved: boolean;
  last: Point;
  travel: number;
  strokes: number;
}
interface Fx {
  id: number;
  kind: "fly" | "back" | "splash" | "note" | "pour";
  source?: JumakSource;
  from: Point;
  to: Point;
  text?: string;
}

export interface JumakKitchenProps {
  view: KitchenView;
  /** False during the countdown: things can be looked at, not picked up. */
  active: boolean;
  hearthRef: RefObject<HTMLDivElement>;
  markerRef: RefObject<HTMLDivElement>;
  toStage: (clientX: number, clientY: number) => Point;
  onEvent: (k: JumakEventKind, id?: string) => JumakMoveResult;
  /** Guests and served dishes, drawn between the back wall and the tray table. */
  doorway?: ReactNode;
  /** 길잡이: what to pick up next (a thing, or a place to press) and where it goes. */
  guide?: JumakGuideTarget;
}

export interface JumakGuideTarget {
  from: JumakSource | JumakZone | null;
  to: JumakZone | null;
}

/** 길잡이: the thing to move for the current step, and the place it goes. */
export function jumakGuideTarget(view: KitchenView, stage: string): JumakGuideTarget {
  const step = view.step;
  const potZone = potZoneOf(view) ?? "small";
  if (!step) return view.ready ? { from: "prep", to: "guest" } : { from: null, to: null };
  switch (step.kind) {
    case "vessel":
      return { from: { kind: "vessel", id: step.vessel }, to: "prep" };
    case "pot":
      return { from: { kind: "vessel", id: "ttukbaegi" }, to: "small" };
    case "add":
      return { from: { kind: "ingredient", id: step.ingredient }, to: potZone };
    case "top":
      return { from: { kind: "ingredient", id: step.ingredient }, to: "prep" };
    case "mix":
      return { from: { kind: "spoon" }, to: "prep" };
    default:
      if (!view.cooking)
        return step.action === "flip"
          ? { from: { kind: "spatula" }, to: potZone }
          : { from: { kind: "wood" }, to: potZone === "big" ? "bigMouth" : "smallMouth" };
      if (stage === "" || stage === "warm" || stage === "simmer" || stage === "near")
        return { from: null, to: null };
      // The pancake is turned, then lifted, with the 뒤집개.
      return spatulaDish(view)
        ? { from: { kind: "spatula" }, to: potZone }
        : { from: potZone, to: "prep" };
  }
}

export default function JumakKitchen({
  view,
  active,
  hearthRef,
  markerRef,
  toStage,
  onEvent,
  doorway,
  guide,
}: JumakKitchenProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const zonesRef = useRef<HTMLDivElement>(null);
  const heldRef = useRef<Held | null>(null);
  const [held, setHeldState] = useState<Held | null>(null);
  const [hover, setHover] = useState<JumakZone | null>(null);
  const hoverRef = useRef<JumakZone | null>(null);
  const [mouse, setMouse] = useState(false);
  const [fx, setFx] = useState<Fx[]>([]);
  const [away, setAway] = useState<string[]>([]);
  const [wrong, setWrong] = useState<{ zone: JumakZone | null; n: number }>({ zone: null, n: 0 });
  const [embers, setEmbers] = useState<{ mouth: "big" | "small"; n: number } | null>(null);
  const [flips, setFlips] = useState(0);
  /** The ladle just dipped into the cauldron / is pouring into the dish. */
  const [scooping, setScooping] = useState(0);
  const [pouring, setPouring] = useState(0);
  const [announce, setAnnounce] = useState("");
  const fxId = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const pos = useRef<Point>({ x: 640, y: 420 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const potZone = potZoneOf(view);

  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  };
  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
    };
  }, []);

  // The fire dies down to embers once the food comes off it.
  const wasCooking = useRef<"big" | "small" | null>(null);
  const cookingAt = view.cooking ? potZone : null;
  useEffect(() => {
    if (wasCooking.current && !cookingAt)
      setEmbers((current) => ({ mouth: wasCooking.current!, n: (current?.n ?? 0) + 1 }));
    wasCooking.current = cookingAt;
  }, [cookingAt]);
  // A new guest starts with the pancake unturned.
  useEffect(() => setFlips(0), [view.order]);

  const setHeld = (next: Held | null) => {
    heldRef.current = next;
    setHeldState(next ? { ...next } : null);
  };
  const placeHand = (p: Point) => {
    pos.current = p;
    const node = handRef.current;
    if (node) node.style.translate = `${p.x}px ${p.y}px`;
  };
  const setHoverZone = (zone: JumakZone | null) => {
    if (hoverRef.current === zone) return;
    hoverRef.current = zone;
    setHover(zone);
  };
  const addFx = (item: Omit<Fx, "id">, ms: number) => {
    const id = ++fxId.current;
    setFx((items) => [...items.slice(-7), { ...item, id }]);
    later(() => setFx((items) => items.filter((entry) => entry.id !== id)), ms);
  };
  /** Things that are not an endless supply leave their place while carried. */
  const keepsPlace = (source: JumakSource) =>
    source.kind === "ingredient" || source.kind === "wood";

  /** Where a thing sits when it is not in hand. */
  const originOf = (source: JumakSource): Point => {
    const current = viewRef.current;
    switch (source.kind) {
      case "ingredient": {
        const spot = [...SHELF, ...COUNTER].find(([id]) => id === source.id)!;
        const scale = SHELF.includes(spot) ? SHELF_SCALE : COUNTER_SCALE;
        return { x: spot[1], y: spot[2] - size(`ing-${source.id}`, scale).height / 2 };
      }
      case "vessel": {
        const spot = VESSEL_SPOTS[source.id];
        return { x: spot.x, y: spot.y - size(`vessel-${source.id}`, VESSEL_SCALE).height / 2 };
      }
      case "wood":
        return { x: WOOD.x, y: WOOD.y - 40 };
      case "spatula":
        return { x: 448, y: 228 };
      case "spoon":
        return { x: 509, y: 228 };
      case "food":
        return potZoneOf(current) === "big" ? ZONE_POINT.big : ZONE_POINT.small;
      default:
        return ZONE_POINT.prep;
    }
  };

  const canPick = (source: JumakSource) => {
    const current = viewRef.current;
    if (source.kind === "food") return !!current.cooking;
    if (source.kind === "bowl") return !!current.serving;
    if (source.kind === "vessel")
      return current.serving !== source.id && !(source.id === "ttukbaegi" && current.smallPot === "ttukbaegi");
    return true;
  };
  /** What pressing a place picks up: the food on the fire, or the dish. A
   * pancake is only ever lifted with the 뒤집개. */
  const zoneSource = (zone: JumakZone): JumakSource | null => {
    const current = viewRef.current;
    if ((zone === "big" || zone === "small") && zone === potZoneOf(current) && current.cooking)
      return spatulaDish(current) ? null : { kind: "food" };
    if (zone === "prep") {
      if (current.mixStrokes) return { kind: "spoon" };
      if (current.serving) return { kind: "bowl" };
    }
    return null;
  };

  const pick = (source: JumakSource, p: Point, pointerId: number | null, mode: Held["mode"], from?: Point) => {
    if (!active || !canPick(source)) return false;
    const origin = from ?? originOf(source);
    setHeld({
      source,
      from: origin,
      pointerId,
      mode,
      down: p,
      moved: false,
      last: p,
      travel: 0,
      strokes: 0,
    });
    if (!keepsPlace(source)) setAway((keys) => [...keys, sourceKey(source)]);
    placeHand(p);
    if (source.kind === "food" && viewRef.current.dish.cookware === "gamasot") {
      // The ladle dips into the pot and comes up full.
      const n = Date.now();
      setScooping(n);
      later(() => setScooping((current) => (current === n ? 0 : current)), 460);
      addFx({ kind: "splash", from: ZONE_POINT.big, to: ZONE_POINT.big }, 420);
      playJumakSound("pour");
    } else playJumakSound("pick");
    setAnnounce(`${sourceName(source, viewRef.current)} 들기`);
    return true;
  };

  /** Remove one mark only: the thing may already be in hand again. */
  const unmarkAway = (key: string) =>
    setAway((keys) => {
      const index = keys.indexOf(key);
      return index < 0 ? keys : [...keys.slice(0, index), ...keys.slice(index + 1)];
    });

  const release = (h: Held, back: Point | null) => {
    setHeld(null);
    setHoverZone(null);
    const key = sourceKey(h.source);
    const comeBack = () => unmarkAway(key);
    // The spatula that lifted a pancake is hung back on the wall.
    if (h.tool) unmarkAway(h.tool);
    if (back && h.source.kind !== "spoon") {
      addFx({ kind: "back", source: h.source, from: back, to: h.from }, 260);
      later(comeBack, 240);
    } else comeBack();
  };

  /** The 뒤집개 slides under the turned pancake: the food is now in hand, and
   * let go anywhere but the dish it drops back onto the griddle. */
  const scoop = (h: Held, p: Point) => {
    h.source = { kind: "food" };
    h.tool = "spatula";
    h.from = ZONE_POINT.small;
    setAway((keys) => [...keys, "food"]);
    setHeldState({ ...h });
    addFx({ kind: "splash", from: ZONE_POINT.small, to: ZONE_POINT.small }, 420);
    placeHand(p);
    playJumakSound("flip");
    setAnnounce(`뒤집개로 ${viewRef.current.dish.name} 뜨기`);
  };

  /** Only a drag moves a thing: a tap puts it back and says so. */
  const tapped = (h: Held, p: Point) => {
    release(h, null);
    playJumakSound("bump");
    addFx({ kind: "note", from: p, to: p, text: "끌어서 옮겨요" }, 900);
  };

  const stroke = (h: Held) => {
    h.strokes++;
    const result = onEvent("mix");
    if (result === "ok") {
      addFx({ kind: "splash", from: ZONE_POINT.prep, to: ZONE_POINT.prep }, 420);
    }
  };

  /**
   * Keyboard: each Enter on the bowl with the spoon stirs once. The stir that
   * finishes the bowl, or one before the bowl is ready, puts the spoon back so
   * the next Enter picks up the bowl.
   */
  const stirWith = (h: Held) => {
    const { mixCount, mixStrokes } = viewRef.current;
    if (mixStrokes) stroke(h);
    if (mixCount + 1 >= mixStrokes) release(h, null);
  };

  const shake = (zone: JumakZone | null) =>
    setWrong((current) => ({ zone, n: current.n + 1 }));

  const drop = (h: Held, zone: JumakZone | null, p: Point) => {
    const current = viewRef.current;
    const move = zone ? moveFor(h.source, zone, current) : null;
    if (move === null) {
      release(h, p);
      return;
    }
    if (move === "misplaced") {
      playJumakSound("bump");
      addFx({ kind: "note", from: p, to: p, text: "여기가 아니에요" }, 900);
      release(h, p);
      return;
    }
    if (move.k === "mix") {
      // Dragging the spoon onto the bowl is one stir; a scrub already counted its stirs.
      if (!h.strokes) stroke(h);
      release(h, null);
      return;
    }
    const result = onEvent(move.k, move.id);
    if (result !== "ok") {
      if (result === "wrong") {
        shake(zone);
        addFx({ kind: "note", from: p, to: p, text: "앗!" }, 800);
      }
      release(h, p);
      return;
    }
    const to = ZONE_POINT[zone!];
    if (move.k === "add" || move.k === "top" || move.k === "fire") {
      addFx({ kind: "fly", source: h.source, from: p, to }, 300);
      if (move.k !== "fire") later(() => addFx({ kind: "splash", from: to, to }, 420), 240);
    }
    if (move.k === "flip") setFlips((value) => value + 1);
    if (move.k === "plate" && current.dish.cookware === "gamasot") {
      // The ladle tips over the dish and the soup runs into it.
      const n = Date.now();
      setPouring(n);
      later(() => setPouring((value) => (value === n ? 0 : value)), 520);
      addFx(
        { kind: "pour", from: POUR_AT, to, text: soupTone(current.potItems) },
        560,
      );
      later(() => addFx({ kind: "splash", from: to, to }, 420), 300);
      playJumakSound("pour");
    } else if (move.k === "plate") addFx({ kind: "splash", from: to, to }, 420);
    setAnnounce(`${sourceName(h.source, current)} → ${ZONE_NAMES[zone!]}`);
    release(h, null);
  };

  /* -------------------------------------------- pointer, tap and keys */

  const grab = (event: ReactPointerEvent, source: JumakSource, from?: Point) => {
    if (event.button !== 0 || heldRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const p = toStage(event.clientX, event.clientY);
    if (!pick(source, p, event.pointerId, "drag", from)) return;
    try {
      rootRef.current?.setPointerCapture(event.pointerId);
    } catch {
      /* the pointer may already be gone */
    }
  };
  const grabZone = (event: ReactPointerEvent, zone: JumakZone) => {
    if (heldRef.current) return;
    const source = zoneSource(zone);
    if (!source) return;
    // Scrubbing starts on the bowl itself.
    grab(event, source, source.kind === "spoon" ? ZONE_POINT.prep : undefined);
  };

  /** A drag shorter than this many stage pixels is a tap. A phone draws the
   * stage at about half size, so it is measured on screen. */
  const tapSlop = () => {
    const a = toStage(0, 0);
    const b = toStage(TAP_SLOP_PX, 0);
    return Math.hypot(b.x - a.x, b.y - a.y);
  };

  // A press puts back what the keyboard picked up: a click or a tap never
  // places it. The press goes on and may start a drag of its own.
  const onPointerDownCapture = (event: ReactPointerEvent) => {
    const h = heldRef.current;
    if (!h || h.mode !== "held") return;
    release(h, null);
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    const p = toStage(event.clientX, event.clientY);
    const h = heldRef.current;
    if (event.pointerType === "mouse" && !mouse) setMouse(true);
    if (!h) {
      if (event.pointerType === "mouse") placeHand(p);
      return;
    }
    // Only the dragging pointer carries things; a keyboard pick waits for keys.
    if (h.mode !== "drag" || h.pointerId !== event.pointerId) return;
    if (!h.moved && Math.hypot(p.x - h.down.x, p.y - h.down.y) >= tapSlop()) h.moved = true;
    placeHand(p);
    const zone = zoneAt(p);
    if (h.source.kind === "spatula" && canScoop(viewRef.current, zone)) scoop(h, p);
    setHoverZone(zone && acceptsAny(h.source, zone) ? zone : null);
    // Scrubbing the bowl with the spoon stirs it. Before the bowl is ready to
    // mix, only putting the spoon down counts.
    if (h.source.kind === "spoon" && zone === "prep" && viewRef.current.step?.kind === "mix") {
      h.travel += Math.hypot(p.x - h.last.x, p.y - h.last.y);
      while (h.travel >= STROKE) {
        h.travel -= STROKE;
        stroke(h);
      }
    }
    h.last = p;
  };
  const onPointerUp = (event: ReactPointerEvent) => {
    const h = heldRef.current;
    if (!h || h.mode !== "drag" || h.pointerId !== event.pointerId) return;
    const p = toStage(event.clientX, event.clientY);
    // Pressed and let go without dragging: nothing moves.
    if (!h.moved && Math.hypot(p.x - h.down.x, p.y - h.down.y) < tapSlop()) {
      tapped(h, p);
      return;
    }
    drop(h, zoneAt(p), p);
  };
  const onPointerCancel = (event: ReactPointerEvent) => {
    const h = heldRef.current;
    if (h && h.mode === "drag" && h.pointerId === event.pointerId) release(h, pos.current);
  };
  const onPointerLeave = (event: ReactPointerEvent) => {
    if (event.pointerType === "mouse" && !heldRef.current) setMouse(false);
  };

  // Keyboard: Enter on a thing picks it up, Enter on a place puts it down.
  const keyPick = (event: ReactMouseEvent, source: JumakSource) => {
    if (event.detail !== 0) return;
    const h = heldRef.current;
    if (h) {
      release(h, null);
      if (sourceKey(h.source) === sourceKey(source)) return;
    }
    const origin = originOf(source);
    if (pick(source, origin, null, "held", origin))
      zonesRef.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
  };
  const keyZone = (event: ReactMouseEvent, zone: JumakZone) => {
    if (event.detail !== 0) return;
    const h = heldRef.current;
    if (h) {
      if (h.source.kind === "spoon" && zone === "prep") stirWith(h);
      else if (h.source.kind === "spatula" && canScoop(viewRef.current, zone)) scoop(h, ZONE_POINT[zone]);
      else drop(h, zone, ZONE_POINT[zone]);
      return;
    }
    const source = zoneSource(zone);
    if (!source) return;
    if (source.kind === "spoon") {
      onEvent("mix");
      return;
    }
    pick(source, ZONE_POINT[zone], null, "held");
  };
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "Escape" && heldRef.current) {
      event.stopPropagation();
      release(heldRef.current, null);
    }
  };

  // A round that ends or a guest who leaves takes nothing in hand with it.
  useEffect(() => {
    if (!active && heldRef.current) release(heldRef.current, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  /* ------------------------------------------------------------ render */

  const isAway = (source: JumakSource) => away.includes(sourceKey(source));
  const wrongClass = (zone: JumakZone) =>
    wrong.zone === zone ? ` is-wrong-${wrong.n % 2}` : "";
  const thing = (
    source: JumakSource,
    label: string,
    className: string,
    style: CSSProperties,
    picture: ReactNode,
    tag?: string,
  ) => (
    <button
      key={sourceKey(source)}
      type="button"
      className={`jumak-thing ${className}${isAway(source) ? " is-away" : ""}${!held && guide?.from && typeof guide.from !== "string" && sourceKey(guide.from) === sourceKey(source) ? " is-guided" : ""}`}
      style={style}
      aria-label={label}
      aria-pressed={held ? sourceKey(held.source) === sourceKey(source) : false}
      data-source={sourceKey(source)}
      onPointerDown={(event) => grab(event, source)}
      onClick={(event) => keyPick(event, source)}
      tabIndex={active ? 0 : -1}
    >
      {picture}
      {tag && <span className="jumak-tag">{tag}</span>}
    </button>
  );
  const ingredient = (id: JumakIngredientId, x: number, bottom: number, scale: number, where: string) => {
    const box = size(`ing-${id}`, scale);
    return thing(
      { kind: "ingredient", id },
      INGREDIENT_NAMES[id],
      `jumak-ingredient-spot is-${where}`,
      { left: x - box.width / 2, top: bottom - box.height, width: box.width, height: box.height },
      <JumakIngredient id={id} scale={scale} />,
      INGREDIENT_NAMES[id],
    );
  };

  const hand = handFor(held?.source ?? null, view);
  const handSpec = HANDS[hand];
  const handBox = size(handSpec.name, HAND_SCALE);
  const ladleBox = size("hand-ladle", HAND_SCALE);
  /** The thing the guide wants carried: food from the pot, the dish from its place. */
  const guideKey =
    guide?.from == null
      ? null
      : typeof guide.from === "string"
        ? guide.from === "prep"
          ? "bowl"
          : "food"
        : sourceKey(guide.from);
  // The pouring ladle stands in for the hand until something else is picked up.
  const showHand = (!!held || (mouse && active)) && !(pouring && !held);
  const servingAway = isAway({ kind: "bowl" });
  /** A dish taken off the tray leaves its empty spot. */
  const vesselInUse = (id: JumakVesselId) =>
    view.serving === id || (id === "ttukbaegi" && view.smallPot === "ttukbaegi");
  const foodAway = isAway({ kind: "food" });
  const stoveBox = size("buttumak", 0.5);
  const gaugeAt = potZone === "big" ? { x: BIG.x, y: 352 } : { x: SMALL.x, y: 360 };

  return (
    <div
      ref={rootRef}
      className={`jumak-kitchen${mouse && active ? " is-mouse" : ""}${held ? " is-holding" : ""}${active ? "" : " is-waiting"}`}
      onPointerDownCapture={onPointerDownCapture}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
      onKeyDown={onKeyDown}
    >
      <Sprite name="kitchen" scale={0.8} className="jumak-kitchen-bg" />
      <span className="jumak-kitchen-light" aria-hidden="true" />
      <div className="jumak-doorway">{doorway}</div>
      <span
        className="jumak-soban-shade"
        style={{ left: SOBAN.x - 84, top: SOBAN.y - 56 }}
        aria-hidden="true"
      />
      <Sprite
        name="soban"
        scale={SOBAN_SCALE}
        className="jumak-soban"
        style={{
          left: SOBAN.x - size("soban", SOBAN_SCALE).width / 2,
          top: SOBAN.y - size("soban", SOBAN_SCALE).height,
        }}
      />

      {/* -------------------------------------------- stove and fire */}
      <div ref={hearthRef} className="jumak-hearth" data-stage="">
        <Sprite
          name="buttumak"
          scale={0.5}
          className="jumak-stove"
          style={{ left: STOVE.x, top: STOVE.y, width: stoveBox.width }}
        />
        <HearthFire
          at={MOUTHS.big}
          lit={cookingAt === "big"}
          steady={cookingAt === "big" && view.flipped}
          embers={embers?.mouth === "big" ? embers.n : 0}
        />
        <HearthFire
          at={MOUTHS.small}
          lit={cookingAt === "small"}
          steady={cookingAt === "small" && view.flipped}
          embers={embers?.mouth === "small" ? embers.n : 0}
        />
        <Cauldron
          items={potZone === "big" ? view.potItems : []}
          cooking={cookingAt === "big"}
          wrong={wrongClass("big")}
          ladled={potZone === "big" && foodAway}
        />
        <SmallPot
          view={view}
          hidden={view.smallPot === "ttukbaegi" && foodAway}
          lifted={foodAway}
          wrong={wrongClass("small")}
          flips={flips}
        />
      </div>
      {view.step?.kind === "cook" && (
        <CookGauge
          at={gaugeAt}
          action={view.step.action}
          cooking={!!view.cooking}
          markerRef={markerRef}
        />
      )}

      {/* --------------------------------------------- the counters */}
      <div className="jumak-counter is-left" aria-hidden="true">
        <Sprite name="counter" scale={0.8} />
      </div>
      <div className="jumak-counter is-right" aria-hidden="true">
        <Sprite name="counter" scale={0.8} />
      </div>
      <span className={`jumak-mat${hover === "prep" ? " is-hover" : ""}`} aria-hidden="true" />
      <Sprite
        name="tray"
        scale={TRAY.scale}
        className="jumak-tray"
        style={{
          left: TRAY.x - size("tray", TRAY.scale).width / 2,
          top: TRAY.y - size("tray", TRAY.scale).height,
        }}
      />
      {TRAY_VESSELS.map((item) => (
        <span
          key={item.id}
          className={`jumak-tray-slot${vesselInUse(item.id) ? " is-empty" : ""}`}
          style={{ left: VESSEL_SPOTS[item.id].x, top: VESSEL_SPOTS[item.id].y }}
          aria-hidden="true"
        />
      ))}

      {/* ------------------------------------------- things to take */}
      <div className="jumak-things" role="group" aria-label="부엌">
        {SHELF.map(([id, x, y]) => ingredient(id, x, y, SHELF_SCALE, "shelf"))}
        {COUNTER.map(([id, x, y]) => ingredient(id, x, y, COUNTER_SCALE, "counter"))}
        {TRAY_VESSELS.map((item) => {
          const box = size(`vessel-${item.id}`, VESSEL_SCALE);
          const spot = VESSEL_SPOTS[item.id];
          if (vesselInUse(item.id)) return null;
          return thing(
            { kind: "vessel", id: item.id },
            item.name,
            `jumak-vessel-spot ${spot.back ? "is-back" : "is-front"}`,
            {
              left: spot.x - box.width / 2,
              top: spot.y - box.height,
              width: box.width,
              height: box.height,
            },
            <JumakVessel vessel={item.id} scale={VESSEL_SCALE} />,
            item.name,
          );
        })}
        {/* The 번철 hangs on the wall while a 뚝배기 cooks on the small hole. */}
        {view.smallPot === "ttukbaegi" && (
          <span className="jumak-hung-pan" style={{ left: 530, top: 196 }} aria-hidden="true">
            <Sprite name="pot-beoncheol" scale={0.27} />
          </span>
        )}
        {/* 해물파전: the 뒤집개 glows along its edge while the pancake is on the fire. */}
        {thing(
          { kind: "spatula" },
          "뒤집개",
          `jumak-peg-tool is-spatula${spatulaDish(view) && view.cooking ? " is-needed" : ""}`,
          { left: 420, top: 168 },
          <Sprite name="tool-spatula" scale={0.42} />,
        )}
        {thing(
          { kind: "spoon" },
          "숟가락",
          "jumak-peg-tool is-spoon",
          { left: 481, top: 168 },
          <Sprite name="tool-spoon" scale={0.42} />,
        )}
        {thing(
          { kind: "wood" },
          "장작",
          "jumak-woodpile",
          {
            left: WOOD.x - size("woodpile", 0.5).width / 2,
            top: WOOD.y - size("woodpile", 0.5).height,
          },
          <Sprite name="woodpile" scale={0.5} />,
        )}
      </div>

      {/* --------------------------------------------- the serving dish */}
      {view.serving && !servingAway && (
        <div
          key={`${view.dish.id}-${view.serving}`}
          className={`jumak-serving${wrongClass("prep")}`}
          style={{
            left: PREP.x - size(`vessel-${view.serving}`, PREP_SCALE).width / 2,
            top: PREP.y - size(`vessel-${view.serving}`, PREP_SCALE).height,
          }}
        >
          <JumakPot
            vessel={view.serving}
            ingredients={view.servingItems}
            mixCount={view.mixCount}
            mixStrokes={view.mixStrokes}
            dishId={view.dish.id}
            ready={view.ready}
            scale={PREP_SCALE}
            burnt={view.burnt}
            steaming={view.servingItems.includes("broth") && !view.ready}
          />
        </div>
      )}

      {/* ------------------------- places to put things (and keyboard) */}
      <div ref={zonesRef} className="jumak-zones" role="group" aria-label="놓을 곳">
        {ZONE_ORDER.map((zone) => {
          const [x0, y0, x1, y1] = ZONES[zone];
          const lit = held && acceptsAny(held.source, zone);
          // While carrying, only the guide's own thing lights its place.
          const guided = held
            ? guide?.to === zone && lit && guideKey === sourceKey(held.source)
            : guide?.from === zone;
          return (
            <button
              key={zone}
              type="button"
              className={`jumak-zone is-${zone}${lit ? " is-open" : ""}${hover === zone ? " is-hover" : ""}${guided ? " is-guided" : ""}`}
              style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }}
              aria-label={ZONE_NAMES[zone]}
              onPointerDown={(event) => grabZone(event, zone)}
              onClick={(event) => keyZone(event, zone)}
              tabIndex={active ? 0 : -1}
            />
          );
        })}
      </div>

      {/* ------------------------------------------------ effects */}
      {fx.map((item) => {
        const style = {
          left: item.from.x,
          top: item.from.y,
          "--dx": `${item.to.x - item.from.x}px`,
          "--dy": `${item.to.y - item.from.y}px`,
        } as CSSProperties;
        if (item.kind === "note")
          return (
            <p key={item.id} className="jumak-note" style={style}>
              {item.text}
            </p>
          );
        if (item.kind === "splash") return <span key={item.id} className="jumak-splash" style={style} />;
        if (item.kind === "pour")
          return (
            <div key={item.id} className={`jumak-pour is-${item.text}`} style={style} aria-hidden="true">
              <span className="jumak-pour-stream" />
              <span className="jumak-pour-hand">
                <Sprite
                  name="hand-ladle"
                  scale={HAND_SCALE}
                  className="jumak-hand-picture"
                  style={{
                    left: -ladleBox.width * HANDS.ladle.hot[0],
                    top: -ladleBox.height * HANDS.ladle.hot[1],
                  }}
                />
                <span className="jumak-hand-item is-on-tool">
                  <Scoop view={view} tone={item.text} />
                </span>
              </span>
            </div>
          );
        return (
          <div key={item.id} className={`jumak-fly is-${item.kind}`} style={style} aria-hidden="true">
            <div className="jumak-fly-arc">
              <Carried source={item.source!} view={view} />
            </div>
          </div>
        );
      })}

      {/* ---------------------------------------------- the hand */}
      <div
        ref={handRef}
        className={`jumak-hand${showHand ? "" : " is-hidden"}${held?.mode === "held" ? " is-resting" : ""}${scooping ? " is-scooping" : ""}`}
        style={{ translate: `${pos.current.x}px ${pos.current.y}px` }}
        aria-hidden="true"
      >
        <span className="jumak-hand-body">
          {held && !inHandPicture(held.source, view) && (
            <span className={`jumak-hand-item is-${held.source.kind}`}>
              <Carried source={held.source} view={view} />
            </span>
          )}
          <Sprite
            name={handSpec.name}
            scale={HAND_SCALE}
            className={`jumak-hand-picture is-${hand}`}
            style={{ left: -handBox.width * handSpec.hot[0], top: -handBox.height * handSpec.hot[1] }}
          />
          {/* Food on a ladle or a spatula lies on top of the tool. */}
          {held?.source.kind === "food" && inHandPicture(held.source, view) && (
            <span className={`jumak-hand-item is-${held.source.kind} is-on-tool`}>
              <Carried source={held.source} view={view} />
            </span>
          )}
        </span>
      </div>
      <p className="jumak-sr" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}
