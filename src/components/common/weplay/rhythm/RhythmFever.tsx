import {
  memo,
  useEffect,
  useRef,
  type CSSProperties,
  type RefObject,
} from "react";
import {
  BELT_FIRE_EDGE,
  DRUM_FIRE_BOX,
  FIRE_TIERS,
  RIM_FIRE_HEIGHT,
  paintBeltFire,
  paintComboFire,
  paintDrumFire,
  paintRimFire,
  type FireTier,
} from "./rhythmFirePaint";

/** 0 before the fever, then 1-4 from getFeverTier. */
type FeverTier = number;
const FIRE_LAYERS = ["glow", "a", "b", "flare"] as const;
type FireLayer = (typeof FIRE_LAYERS)[number];

/**
 * Paints every tier's surfaces one at a time, each in a task of its own, when
 * the fire is mounted for a song and again after its size has settled.
 */
function usePaintedFire(
  root: RefObject<HTMLElement>,
  paint: (canvas: HTMLCanvasElement, width: number, height: number) => void,
) {
  const paintRef = useRef(paint);
  paintRef.current = paint;
  useEffect(() => {
    const element = root.current!;
    let timer = 0;
    let width = 0;
    let height = 0;
    const repaint = () => {
      const canvases = Array.from(element.querySelectorAll("canvas"));
      // After a resize the burning tier is refreshed first.
      const lit = (canvas: Element) => (canvas.closest("[data-lit]") ? 0 : 1);
      canvases.sort((left, right) => lit(left) - lit(right));
      const next = () => {
        const canvas = canvases.shift();
        if (!canvas) return;
        paintRef.current(canvas, width, height);
        timer = window.setTimeout(next, 0);
      };
      next();
    };
    const observer = new ResizeObserver(() => {
      const box = element.firstElementChild as HTMLElement | null;
      if (!box?.clientWidth || !box.clientHeight) return;
      if (box.clientWidth === width && box.clientHeight === height) return;
      const first = !width;
      width = box.clientWidth;
      height = box.clientHeight;
      window.clearTimeout(timer);
      if (first) repaint();
      else timer = window.setTimeout(repaint, 200);
    });
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [root]);
}
const tierOf = (canvas: HTMLCanvasElement) =>
  Number(canvas.dataset.tier) as FireTier;
const layerOf = (canvas: HTMLCanvasElement) =>
  canvas.dataset.layer as FireLayer;

const percent = (value: number) => `${+(value * 100).toFixed(3)}%`;
const DRUM_BOX = {
  width: DRUM_FIRE_BOX.right - DRUM_FIRE_BOX.left,
  height: DRUM_FIRE_BOX.bottom - DRUM_FIRE_BOX.top,
};
// Every drum surface swells around the middle of the drum.
const DRUM_LAYER_STYLE: CSSProperties = {
  left: percent(DRUM_FIRE_BOX.left),
  top: percent(DRUM_FIRE_BOX.top),
  width: percent(DRUM_BOX.width),
  height: percent(DRUM_BOX.height),
  transformOrigin: `50% ${percent((0.5 - DRUM_FIRE_BOX.top) / DRUM_BOX.height)}`,
};
// Embers leave the drum outline at its sides and drift outward.
const DRUM_EMBERS = (
  [
    [7, "left"],
    [93, "right"],
  ] as const
).map(([left, side], index) => ({
  side,
  style: {
    left: `${left}%`,
    top: "30%",
    "--delay": `${index * -2850}ms`,
  } as CSSProperties,
}));
const LANE_SPARKS = (
  [
    [30, 3],
    [64, 4],
  ] as const
).map(([left, tier], index) => ({
  tier,
  style: { left: `${left}%`, "--delay": `${index * -2400}ms` } as CSSProperties,
}));

/** Burns behind the drum. Every tier waits painted; `data-lit` ignites one. */
export const RhythmDrumFire = memo(function RhythmDrumFire({
  tier,
}: {
  tier: FeverTier;
}) {
  const root = useRef<HTMLDivElement>(null);
  usePaintedFire(root, (canvas, drum) =>
    paintDrumFire(canvas, tierOf(canvas), layerOf(canvas), drum),
  );
  return (
    <div className="rhythm-fire" ref={root} aria-hidden="true">
      {FIRE_TIERS.map((own) => (
        <div
          key={own}
          className="rhythm-fever-aura rhythm-fever-aura--drum"
          data-lit={own === tier || undefined}
        >
          {FIRE_LAYERS.map((layer) => (
            <canvas
              key={layer}
              className={`rhythm-fire-layer rhythm-fire-layer--${layer}`}
              data-tier={own}
              data-layer={layer}
              style={DRUM_LAYER_STYLE}
            />
          ))}
          {own >= 3 &&
            DRUM_EMBERS.map((ember) => (
              <i
                key={ember.side}
                className={`rhythm-ember rhythm-ember--${ember.side}`}
                style={ember.style}
              />
            ))}
        </div>
      ))}
    </div>
  );
});

/** The drum's own outline on fire; it lies on the drum and moves with it. */
export const RhythmRimFire = memo(function RhythmRimFire({
  tier,
}: {
  tier: FeverTier;
}) {
  const root = useRef<HTMLDivElement>(null);
  usePaintedFire(root, (canvas, drum) =>
    paintRimFire(canvas, tierOf(canvas), drum),
  );
  return (
    <div className="rhythm-rim-fire" ref={root} aria-hidden="true">
      {FIRE_TIERS.map((own) => (
        <div key={own} data-lit={own === tier || undefined}>
          <canvas
            data-tier={own}
            style={{ height: percent(RIM_FIRE_HEIGHT) }}
          />
        </div>
      ))}
    </div>
  );
});

const beltLayerStyle = (layer: FireLayer): CSSProperties => {
  const { side, top, bottom } = BELT_FIRE_EDGE;
  return {
    left: -side,
    top: -top,
    width: `calc(100% + ${side * 2}px)`,
    height: `calc(100% + ${top + bottom}px)`,
    // The flames swell from the lane's top edge, the flare from its middle.
    transformOrigin:
      layer === "flare"
        ? `50% calc(50% + ${(top - bottom) / 2}px)`
        : `50% ${top}px`,
  };
};
const BELT_LAYER_STYLES = Object.fromEntries(
  FIRE_LAYERS.map((layer) => [layer, beltLayerStyle(layer)]),
) as Record<FireLayer, CSSProperties>;

/** Flames licking up behind the top edge of the note lane. */
export const RhythmBeltFire = memo(function RhythmBeltFire({
  tier,
}: {
  tier: FeverTier;
}) {
  const root = useRef<HTMLDivElement>(null);
  usePaintedFire(root, (canvas, width, height) =>
    paintBeltFire(
      canvas,
      tierOf(canvas),
      layerOf(canvas),
      width,
      height,
      Math.min(34, Math.max(22, width * 0.028)),
    ),
  );
  return (
    <div className="rhythm-fire" ref={root} aria-hidden="true">
      {FIRE_TIERS.map((own) => (
        <div
          key={own}
          className="rhythm-fever-aura rhythm-fever-aura--belt"
          data-lit={own === tier || undefined}
        >
          {FIRE_LAYERS.map((layer) => (
            <canvas
              key={layer}
              className={`rhythm-fire-layer rhythm-fire-layer--${layer}`}
              data-tier={own}
              data-layer={layer}
              style={BELT_LAYER_STYLES[layer]}
            />
          ))}
        </div>
      ))}
    </div>
  );
});

/** The flame behind the combo number; it stays while the number changes. */
export const RhythmComboFire = memo(function RhythmComboFire({
  tier,
}: {
  tier: FeverTier;
}) {
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    for (const canvas of root.current!.querySelectorAll("canvas"))
      paintComboFire(canvas, tierOf(canvas));
  }, []);
  return (
    <span className="rhythm-combo-fire" ref={root} aria-hidden="true">
      {FIRE_TIERS.map((own) => (
        <canvas
          key={own}
          data-tier={own}
          data-lit={own === tier || undefined}
        />
      ))}
    </span>
  );
});

/** Sparks rising through the lane, behind the notes and the target flower. */
export function RhythmLaneSparks({ tier }: { tier: FeverTier }) {
  return (
    <div className="rhythm-lane-sparks" aria-hidden="true">
      {LANE_SPARKS.map(
        (spark, index) =>
          spark.tier <= tier && (
            <i key={index} className="rhythm-ember" style={spark.style} />
          ),
      )}
    </div>
  );
}
