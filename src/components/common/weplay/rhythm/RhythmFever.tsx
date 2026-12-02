import type { CSSProperties } from "react";

/** 1-4, from getFeverTier. */
type FeverTier = number;
type FlameSpot = {
  tier: number;
  left: number;
  top?: number;
  lean: number;
  size: number;
};

// Each fire is drawn twice in slightly different poses, and only the two pose
// groups move (they cross-fade). Every flame inside stays still, so a whole
// fire costs the browser two running animations however many flames it has.
const POSE_B_SIZE = [1.14, 0.84, 1.1, 0.88, 1.12, 0.86, 1.06, 0.9];
const POSE_B_LEAN = [6, -5, 4, -6, 5, -4, 6, -5];
const flameStyle = (spot: FlameSpot, size: number, lean: number) =>
  ({
    left: `${spot.left.toFixed(2)}%`,
    top: spot.top === undefined ? undefined : `${spot.top.toFixed(2)}%`,
    "--lean": `${spot.lean + lean}deg`,
    "--size": +(spot.size * size).toFixed(3),
  }) as CSSProperties;
const posed = (spots: FlameSpot[]) =>
  spots.map((spot, index) => ({
    tier: spot.tier,
    a: flameStyle(spot, 1, 0),
    b: flameStyle(spot, POSE_B_SIZE[index], POSE_B_LEAN[index]),
  }));

// Flames rise from just inside the drum outline (drum-normalized, like the hit
// spots), so the drum itself hides every base. Higher tiers light more of them.
// The drum top nearly touches the lane, so flames there stay short enough to
// end below it; the open sides take the tall ones.
const DRUM_FLAMES = posed(
  (
    [
      [-40, 1, 0.85],
      [40, 1, 0.85],
      [-62, 1, 1.15],
      [62, 1, 1.15],
      [-84, 2, 1.1],
      [84, 2, 1.1],
      [-18, 3, 0.5],
      [18, 3, 0.5],
    ] as const
  ).map(([angle, tier, size]) => {
    const radians = (angle * Math.PI) / 180;
    return {
      tier,
      left: 50 + 46 * Math.sin(radians),
      top: 50 - 46 * Math.cos(radians),
      lean: Math.round(angle * 0.6),
      size,
    };
  }),
);
// The lane rushes left, so its flames lean back to the right.
const BELT_FLAMES = posed(
  (
    [
      [18, 1],
      [50, 1],
      [82, 1],
      [34, 2],
      [66, 2],
    ] as const
  ).map(([left, tier]) => ({ tier, left, lean: 14, size: 1 })),
);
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

function FirePoses({
  flames,
  tier,
}: {
  flames: ReturnType<typeof posed>;
  tier: FeverTier;
}) {
  return (["a", "b"] as const).map((pose) => (
    <div key={pose} className={`rhythm-fire-pose rhythm-fire-pose--${pose}`}>
      {flames.map(
        (flame, index) =>
          flame.tier <= tier && (
            <i key={index} className="rhythm-flame" style={flame[pose]} />
          ),
      )}
    </div>
  ));
}

/** Burns behind the drum. Mounted per tier, so each new tier ignites again. */
export function RhythmDrumFire({ tier }: { tier: FeverTier }) {
  return (
    <div
      className="rhythm-fever-aura rhythm-fever-aura--drum"
      aria-hidden="true"
    >
      <FirePoses flames={DRUM_FLAMES} tier={tier} />
      {tier >= 3 &&
        DRUM_EMBERS.map((ember) => (
          <i
            key={ember.side}
            className={`rhythm-ember rhythm-ember--${ember.side}`}
            style={ember.style}
          />
        ))}
    </div>
  );
}

/** Flames licking up behind the top edge of the note lane. */
export function RhythmBeltFire({ tier }: { tier: FeverTier }) {
  return (
    <div
      className="rhythm-fever-aura rhythm-fever-aura--belt"
      aria-hidden="true"
    >
      <FirePoses flames={BELT_FLAMES} tier={tier} />
    </div>
  );
}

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
