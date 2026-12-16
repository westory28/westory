import React, { useEffect, useRef, useState } from "react";
import frameAtlases from "./yutCharacterFrames.json";
import type { YutAvatarSheet } from "./yutAvatar";
import YutThrowLoading from "./YutThrowLoading";
import "./yut-character.css";

export type YutProfession = "sa" | "nong" | "gong" | "sang";
export type YutSpritePose =
  | "idle"
  | "turn"
  | "throw"
  | "walk"
  | "carry"
  | "boarding"
  | "win"
  | "lose"
  | "caught"
  | "pair-caught";
export const PROFESSIONS: Record<
  YutProfession,
  { color: string; clan: string; animal: string }
> = {
  sa: { color: "#7c9aa1", clan: "마가", animal: "말" },
  nong: { color: "#88a382", clan: "우가", animal: "소" },
  gong: { color: "#bc8068", clan: "저가", animal: "돼지" },
  sang: { color: "#c1a568", clan: "구가", animal: "개" },
};
export const YUT_CHARACTER_SHEETS = [
  "idle",
  "walk",
  "carry",
  "boarding",
  "win",
  "lose",
  "caught",
  "pair-caught",
] as const;
const asset = (file: string) =>
  `${import.meta.env.BASE_URL}assets/weplay/yut/${file}`;

/**
 * Every column is a separately drawn complete pose. Never deform body parts.
 * A player's baked avatar sheet replaces the animal atlas frame for frame: the
 * same three drawings per action, switched by the same CSS steps.
 */
export function YutSprite({
  role,
  className = "",
  pose = "idle",
  motionKey,
  avatar,
}: {
  role: YutProfession;
  className?: string;
  pose?: YutSpritePose;
  motionKey?: string;
  avatar?: YutAvatarSheet;
}) {
  const action = pose === "turn" || pose === "throw" ? "idle" : pose;
  const atlas = frameAtlases[action];
  const roleIndex = ["sa", "nong", "gong", "sang"].indexOf(role);
  const row = avatar ? avatar.actions[action] : atlas.rows[roleIndex];
  const sheet = avatar
    ? { href: avatar.url, width: avatar.width, height: avatar.height }
    : {
        href: asset(`animation-${action}.webp`),
        width: atlas.width,
        height: atlas.height,
      };
  const phase = Array.from(motionKey || role).reduce(
    (hash, character) => (hash * 31 + character.charCodeAt(0)) % 997,
    0,
  );
  return (
    <span
      className={`yut-sprite yut-character--${role} yut-sprite--${pose} yut-frame-sprite yut-frame--${action}${avatar ? " yut-avatar-sprite" : ""} ${className}`}
      data-sprite-action={action}
      data-sprite-frames="3"
      data-avatar-scale={avatar?.scale}
      style={
        {
          "--idle-duration": `${1400 + roleIndex * 110 + (phase % 4) * 40}ms`,
          "--idle-delay": `${-(roleIndex * 330 + ((phase * 307) % 600))}ms`,
        } as React.CSSProperties
      }
      aria-hidden="true"
    >
      {row.frames.map(([x, y, width, height, dx, dy], index) => (
        <svg
          key={index}
          className="yut-drawn-frame"
          data-frame-index={index}
          data-source-rect={[x, y, width, height].join(",")}
          viewBox={`0 0 ${row.size} ${row.size}`}
          focusable="false"
        >
          {/* A rectangular viewport isolates one complete drawing, never a limb. */}
          <svg
            x={dx}
            y={dy}
            width={width}
            height={height}
            viewBox={`${x} ${y} ${width} ${height}`}
            overflow="hidden"
          >
            <image
              href={sheet.href}
              width={sheet.width}
              height={sheet.height}
            />
          </svg>
        </svg>
      ))}
    </span>
  );
}

export function YutPawnArt({
  role,
  carried = false,
  boarding = false,
  walking = false,
  pose = "idle",
  className = "",
  motionKey,
  avatar,
}: {
  role: YutProfession;
  avatar?: YutAvatarSheet;
  carried?: boolean;
  boarding?: boolean;
  walking?: boolean;
  pose?: YutSpritePose;
  className?: string;
  motionKey?: string;
}) {
  const action =
    pose === "lose" || pose === "caught" || pose === "win"
      ? pose
      : boarding
        ? "boarding"
        : carried
          ? "carry"
          : walking
            ? "walk"
            : "idle";
  return (
    <span
      className={`yut-pawn-art ${carried ? "is-carried" : ""} ${walking ? "is-walking" : ""} ${className}`}
      data-carried={carried}
      data-boarding={boarding}
    >
      <YutSprite
        role={role}
        pose={action}
        motionKey={motionKey}
        avatar={avatar}
      />
    </span>
  );
}

export function YutStackOptionArt({
  role,
  carried,
}: {
  role: YutProfession;
  carried: boolean;
}) {
  return (
    <span
      className={`yut-stack-option-art yut-character--${role}`}
      aria-hidden="true"
      style={{
        backgroundImage: `url(${asset(`stack-choice-${carried ? "carry" : "separate"}.webp`)})`,
      }}
    />
  );
}

export function YutPortrait({
  role,
  avatar,
  loading = false,
}: {
  role: YutProfession;
  pose?: YutSpritePose;
  avatar?: YutAvatarSheet;
  loading?: boolean;
}) {
  return (
    <span
      className="yut-portrait"
      aria-hidden="true"
      // An avatar wears no clan robe: its ring carries the seat colour instead.
      data-art={avatar ? "avatar" : undefined}
      style={
        avatar
          ? ({
              "--piece-color": PROFESSIONS[role].color,
            } as React.CSSProperties)
          : undefined
      }
    >
      {loading ? (
        <YutThrowLoading />
      ) : (
        <YutSprite role={role} pose="idle" avatar={avatar} />
      )}
    </span>
  );
}

export function YutOrientationGuide() {
  const ref = useRef<SVGSVGElement>(null);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", visibility);
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    if (ref.current) observer.observe(ref.current);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      observer.disconnect();
    };
  }, []);
  return (
    <svg
      ref={ref}
      className="yut-orientation-animation"
      data-paused={hidden || !visible}
      width="72"
      height="72"
      viewBox="0 0 72 72"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <g className="yut-orientation-arrow">
        <path d="M36 6a30 30 0 0 1 30 30m-5-5 5 5 5-5" />
      </g>
      <g className="yut-orientation-phone">
        <rect x="26" y="19" width="20" height="34" rx="3" />
        <path d="M32 23h8M34 48h4" />
      </g>
    </svg>
  );
}

/** The four yut, fanned as they leave the hand. */
export function YutThrowMark() {
  return (
    <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
      {[-39, -13, 13, 39].map((turn, index) => (
        <g
          key={turn}
          className="yut-throw-mark-stick"
          style={{ "--turn": `${turn}deg` } as React.CSSProperties}
        >
          <rect x="13.7" y="4" width="4.6" height="19" rx="2.3" />
          {index % 2 === 0 && <path d="M16 9.4v7.6" />}
        </g>
      ))}
    </svg>
  );
}
export function YutIcon({
  name,
}: {
  name:
    | "back"
    | "info"
    | "sound"
    | "muted"
    | "arrow"
    | "copy"
    | "emote"
    | "fullscreen"
    | "fullscreen-exit"
    | "rotate";
}) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {name === "back" && <path d="m14 5-7 7 7 7M7 12h13" />}
      {name === "arrow" && <path d="M4 12h15m-6-6 6 6-6 6" />}
      {name === "info" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v6" />
          <circle cx="12" cy="7.5" r=".7" fill="currentColor" />
        </>
      )}
      {(name === "sound" || name === "muted") && (
        <>
          <path d="M11 4 5 9H2v6h3l6 5Z" />
          {name === "sound" ? (
            <>
              <path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14" />
            </>
          ) : (
            <path d="m16 9 6 6m0-6-6 6" />
          )}
        </>
      )}
      {name === "emote" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M8 14q4 5 8 0M8 8h.01M16 8h.01" />
        </>
      )}
      {name === "rotate" && (
        <>
          <rect
            x="8"
            y="3"
            width="9"
            height="16"
            rx="2"
            transform="rotate(30 12 12)"
          />
          <path d="M3 11a9 9 0 0 1 4-7m-4 0v7h6M21 13a9 9 0 0 1-4 7m4 0v-7h-6" />
        </>
      )}
      {name === "fullscreen" && (
        <path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5" />
      )}
      {name === "fullscreen-exit" && (
        <path d="M3 8h5V3m13 5h-5V3M8 21v-5H3m13 5v-5h5" />
      )}
      {name === "copy" && (
        <>
          <rect x="8" y="8" width="11" height="13" rx="1" />
          <path d="M15 8V3H4v13h4" />
        </>
      )}
    </svg>
  );
}
