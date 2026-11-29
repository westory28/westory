/**
 * Decorative art for the public home. Everything is inline SVG/HTML or an
 * embedded avatar snapshot, so the login page requests no image files.
 * Game and feature colours come from each feature's existing palette.
 */
import type { CSSProperties } from "react";
import {
  PUBLIC_HOME_AVATARS,
  type PublicHomeAvatar,
} from "./publicHomeAvatars";
import { entryMaterial } from "../public-entry/entryMaterial";

const avatar = (id: string): PublicHomeAvatar =>
  PUBLIC_HOME_AVATARS.find((item) => item.id === id) ?? PUBLIC_HOME_AVATARS[0];

export function Minimi({
  look,
  className = "",
  decorative = true,
}: {
  look: PublicHomeAvatar;
  className?: string;
  decorative?: boolean;
}) {
  return (
    <img
      className={`ph-minimi ${className}`.trim()}
      src={look.src}
      width={look.width}
      height={look.height}
      alt={decorative ? "" : look.label}
      aria-hidden={decorative || undefined}
      decoding="async"
      draggable={false}
    />
  );
}

function Sparkle({ className }: { className: string }) {
  return (
    <svg
      className={`ph-sparkle ${className}`}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M12 1.5c.9 5.6 4.9 9.6 10.5 10.5-5.6.9-9.6 4.9-10.5 10.5C11.1 16.9 7.1 12.9 1.5 12 7.1 11.1 11.1 7.1 12 1.5Z"
        fill="currentColor"
      />
    </svg>
  );
}

export function CoinMark({ className = "" }: { className?: string }) {
  return (
    <svg
      className={`ph-coin ${className}`.trim()}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="10.5" fill="#fbbf24" />
      <circle
        cx="12"
        cy="12"
        r="8.4"
        fill="none"
        stroke="#92400e"
        strokeWidth="1.2"
        opacity=".55"
      />
      <text
        x="12"
        y="15.6"
        textAnchor="middle"
        fill="#92400e"
        fontFamily="Arial, Helvetica, sans-serif"
        fontSize="10.5"
        fontWeight="700"
        letterSpacing="-0.6"
      >
        Ws
      </text>
    </svg>
  );
}

/** Hero: four minimi friends on a soft stage with floating feature chips. */
export function HeroStage() {
  const crew = ["school-boy", "school-girl", "joseon-girl", "wing-boy"];
  return (
    <div
      className="ph-stage"
      role="img"
      aria-label="교복, 한복, 날개 차림의 미니미 친구들이 손을 흔드는 그림"
    >
      <div className="ph-stage-sun" aria-hidden="true" />
      <Sparkle className="ph-sparkle--a" />
      <Sparkle className="ph-sparkle--b" />
      <Sparkle className="ph-sparkle--c" />
      <span className="ph-float ph-float--coin" aria-hidden="true">
        <CoinMark />
        +30
      </span>
      <span className="ph-float ph-float--stock" aria-hidden="true">
        위스피 <b>▲ 2.4%</b>
      </span>
      <span className="ph-float ph-float--bubble" aria-hidden="true">
        세종대왕!
      </span>
      <span className="ph-float ph-float--note" aria-hidden="true">
        <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
          <path
            d="m3.5 8.5 3 3 6-7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        오답 노트
      </span>
      <div className="ph-stage-ground" aria-hidden="true" />
      <div className="ph-crew" aria-hidden="true">
        {crew.map((id, index) => (
          <span
            key={id}
            className="ph-crew-member ph-bob"
            style={{ "--i": index } as CSSProperties}
          >
            <Minimi look={avatar(id)} />
          </span>
        ))}
      </div>
    </div>
  );
}

/** 위스피: a rising market card (rising is red, the Korean convention used in-app). */
export function WispiArt() {
  return (
    <svg
      className="ph-art-svg"
      viewBox="0 0 320 200"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="ph-wispi-fill" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#dc2626" stopOpacity=".22" />
          <stop offset="1" stopColor="#dc2626" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect x="14" y="14" width="292" height="172" rx="20" fill="#fff" />
      <text x="34" y="44" fontSize="15" fontWeight="800" fill="#111827">
        위스피
      </text>
      <text x="88" y="44" fontSize="12" fontWeight="700" fill="#9ca3af">
        WsPI
      </text>
      <rect x="226" y="28" width="62" height="24" rx="12" fill="#fef2f2" />
      <text
        x="257"
        y="45"
        textAnchor="middle"
        fontSize="12"
        fontWeight="800"
        fill="#dc2626"
      >
        ▲ 2.4%
      </text>
      {[86, 116, 146].map((y) => (
        <line
          key={y}
          x1="34"
          x2="288"
          y1={y}
          y2={y}
          stroke="#f1f5f9"
          strokeWidth="2"
          strokeDasharray="4 6"
        />
      ))}
      <path
        d="M34 150 62 138 88 144 116 118 142 126 170 104 198 110 226 84 252 92 286 66 V166 H34Z"
        fill="url(#ph-wispi-fill)"
      />
      <path
        className="ph-draw"
        pathLength={1}
        d="M34 150 62 138 88 144 116 118 142 126 170 104 198 110 226 84 252 92 286 66"
        fill="none"
        stroke="#dc2626"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle className="ph-pulse" cx="286" cy="66" r="11" fill="#dc2626" />
      <circle
        cx="286"
        cy="66"
        r="6"
        fill="#dc2626"
        stroke="#fff"
        strokeWidth="3"
      />
      <g transform="translate(34 160)">
        <rect width="118" height="20" rx="10" fill="#eff6ff" />
        <text
          x="59"
          y="14"
          textAnchor="middle"
          fontSize="11"
          fontWeight="800"
          fill="#1e3a8a"
        >
          1,000유스 ⇄ 위스
        </text>
      </g>
    </svg>
  );
}

function NavalIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect x="14" y="12" width="36" height="30" rx="8" fill="#f8fafc" />
      <rect x="14" y="36" width="36" height="6" rx="3" fill="#cbd5e1" />
      <text
        x="32"
        y="34"
        textAnchor="middle"
        fontSize="18"
        fontWeight="900"
        fill="#163c4e"
      >
        타
      </text>
      <path
        d="M6 50c5 0 5-4 10-4s5 4 10 4 5-4 10-4 5 4 10 4 5-4 10-4 5 4 2 4"
        fill="none"
        stroke="#d8ae66"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M10 58c5 0 5-3 10-3s5 3 10 3 5-3 10-3 5 3 10 3 5-3 8-3"
        fill="none"
        stroke="#7dd3fc"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity=".7"
      />
    </svg>
  );
}

function YutIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {[
        { x: 10, r: -10, flat: true },
        { x: 22, r: -3, flat: false },
        { x: 34, r: 4, flat: true },
        { x: 46, r: 11, flat: false },
      ].map(({ x, r, flat }) => (
        <rect
          key={x}
          x={x}
          y="10"
          width="9"
          height="44"
          rx="4.5"
          transform={`rotate(${r} ${x + 4.5} 32)`}
          fill={flat ? "#fffaf0" : "#8a5a34"}
          stroke="#51331d"
          strokeWidth="2"
        />
      ))}
    </svg>
  );
}

function RhythmIcon() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <circle
        cx="30"
        cy="34"
        r="22"
        fill="#f5e8bc"
        stroke="#352c26"
        strokeWidth="3"
      />
      <circle cx="30" cy="34" r="9" fill="#c4442d" />
      <path
        d="m30 9 4 4-4 4-4-4Z"
        fill="#272966"
        stroke="#f5e8bc"
        strokeWidth="1.2"
      />
      <path
        d="M50 8v14.5a4 4 0 1 1-2.4-3.7V12l8-2v8"
        fill="none"
        stroke="#e5b51e"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** 위플레이: the three games students can actually play. */
export function WeplayArt() {
  return (
    <ul className="ph-games">
      <li className="ph-game ph-game--naval">
        <NavalIcon />
        <strong>내가 충무공이라고?!</strong>
        <span>역사 · 타자</span>
      </li>
      <li className="ph-game ph-game--yut">
        <YutIcon />
        <strong>마우저구 윷놀이</strong>
        <span>전략 · 1~4인</span>
      </li>
      <li className="ph-game ph-game--rhythm">
        <RhythmIcon />
        <strong>덩기덕 쿵더Rock</strong>
        <span>국악 · 리듬</span>
      </li>
    </ul>
  );
}

/** 아바타: wardrobe stand that shows whichever look is selected. */
export function AvatarArt({ look }: { look: PublicHomeAvatar }) {
  return (
    <div className="ph-wardrobe" aria-hidden="true">
      <span className="ph-hanger ph-hanger--a" />
      <span className="ph-hanger ph-hanger--b" />
      <span className="ph-hanger ph-hanger--c" />
      <div className="ph-wardrobe-stage">
        <Minimi key={look.id} look={look} className="ph-wardrobe-look" />
      </div>
      <span className="ph-effect-badge">모 +15%</span>
    </div>
  );
}

/** 평가 분석: answer check, wrong-answer note and per-item correct rates. */
export function AssessmentArt() {
  const bars = [86, 72, 91, 48, 78];
  return (
    <svg
      className="ph-art-svg"
      viewBox="0 0 320 200"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="14" y="20" width="132" height="160" rx="18" fill="#fff" />
      <rect x="30" y="38" width="86" height="9" rx="4.5" fill="#cbd5e1" />
      <rect x="30" y="52" width="60" height="9" rx="4.5" fill="#e2e8f0" />
      {[0, 1, 2, 3].map((index) => {
        const y = 74 + index * 24;
        const right = index === 2;
        const wrong = index === 0;
        return (
          <g key={index}>
            <circle
              cx="38"
              cy={y + 6}
              r="7"
              fill={right ? "#2563eb" : "#fff"}
              stroke={right ? "#2563eb" : wrong ? "#ef4444" : "#cbd5e1"}
              strokeWidth="2"
            />
            {right && (
              <path
                d={`m34.5 ${y + 6} 2.5 2.6 4.6-5`}
                fill="none"
                stroke="#fff"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            <rect
              x="52"
              y={y + 2}
              width={index % 2 ? 62 : 78}
              height="8"
              rx="4"
              fill={right ? "#bfdbfe" : "#e5e7eb"}
            />
            {wrong && (
              <path
                d={`M50 ${y + 6}h84`}
                stroke="#ef4444"
                strokeWidth="2"
                strokeLinecap="round"
              />
            )}
          </g>
        );
      })}
      <g transform="rotate(-5 96 168)">
        <rect x="66" y="150" width="76" height="32" rx="8" fill="#fef3c7" />
        <text
          x="104"
          y="171"
          textAnchor="middle"
          fontSize="12"
          fontWeight="800"
          fill="#92400e"
        >
          오답 노트
        </text>
      </g>
      <rect x="160" y="20" width="146" height="160" rx="18" fill="#fff" />
      <text x="176" y="46" fontSize="12" fontWeight="800" fill="#111827">
        문항별 정답률
      </text>
      {bars.map((value, index) => {
        const height = value * 0.96;
        const x = 178 + index * 24;
        const low = value < 60;
        return (
          <g key={index}>
            <rect x={x} y={64} width="14" height="96" rx="7" fill="#f1f5f9" />
            <rect
              className="ph-grow"
              x={x}
              y={160 - height}
              width="14"
              height={height}
              rx="7"
              fill={low ? "#f59e0b" : "#2563eb"}
              style={{ "--i": index } as CSSProperties}
            />
          </g>
        );
      })}
      {bars.map((_, index) => (
        <text
          key={index}
          x={185 + index * 24}
          y="176"
          textAnchor="middle"
          fontSize="10"
          fontWeight="700"
          fill="#64748b"
        >
          {index + 1}
        </text>
      ))}
    </svg>
  );
}

/** 생각모아: words students left for a real class question (anonymous counts). */
const wordSize = (count: number) =>
  count >= 6 ? "xl" : count >= 3 ? "lg" : count === 2 ? "md" : "sm";

export function ThinkArt() {
  const sorted = [...entryMaterial.words]
    .sort((a, b) => b.count - a.count || a.text.localeCompare(b.text, "ko"))
    .slice(0, 14);
  // Alternate large and small words so the board looks gathered, not ranked.
  const board: typeof sorted = [];
  for (let start = 0, end = sorted.length - 1; start <= end; start++, end--) {
    board.push(sorted[start]);
    if (start !== end) board.push(sorted[end]);
  }
  return (
    <div className="ph-think" aria-hidden="true">
      <p className="ph-think-question">{entryMaterial.cloudTitle}</p>
      <div className="ph-think-board">
        {board.map((word, index) => (
          <span
            key={word.text}
            className={`ph-word ph-word--${wordSize(word.count)}`}
            style={{ "--i": index } as CSSProperties}
          >
            {word.text}
          </span>
        ))}
      </div>
    </div>
  );
}

/** 위스: coin and a small podium for 명예의 전당. */
export function WisArt() {
  return (
    <div className="ph-podium" aria-hidden="true">
      <CoinMark className="ph-podium-coin" />
      <div className="ph-podium-row">
        <span className="ph-podium-step ph-podium-step--2">
          <Minimi look={avatar("school-boy")} />
          <b>2</b>
        </span>
        <span className="ph-podium-step ph-podium-step--1">
          <Minimi look={avatar("school-girl")} />
          <b>1</b>
        </span>
        <span className="ph-podium-step ph-podium-step--3">
          <Minimi look={avatar("wing-boy")} />
          <b>3</b>
        </span>
      </div>
    </div>
  );
}

export function LessonIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <rect
        x="9"
        y="5"
        width="30"
        height="38"
        rx="6"
        fill="#fff"
        stroke="#93c5fd"
        strokeWidth="2"
      />
      <rect x="15" y="13" width="18" height="3.5" rx="1.75" fill="#cbd5e1" />
      <rect x="15" y="21" width="8" height="3.5" rx="1.75" fill="#cbd5e1" />
      <rect x="25" y="19.5" width="9" height="6.5" rx="2" fill="#2563eb" />
      <rect x="15" y="30" width="16" height="3.5" rx="1.75" fill="#cbd5e1" />
      <path d="m35 31 6-6 3 3-6 6-4 1Z" fill="#f59e0b" />
    </svg>
  );
}

export function MapIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        d="M6 12 17 8l14 4 11-4v28l-11 4-14-4-11 4Z"
        fill="#ecfdf5"
        stroke="#34d399"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M17 8v28M31 12v28" stroke="#a7f3d0" strokeWidth="2" />
      <path
        d="M11 30c5-1 7-7 12-7s6 4 10 2"
        fill="none"
        stroke="#2563eb"
        strokeWidth="2"
        strokeDasharray="3 3"
        strokeLinecap="round"
      />
      <path d="M34 26c0 4-5 9-5 9s-5-5-5-9a5 5 0 0 1 10 0Z" fill="#ef4444" />
      <circle cx="29" cy="25.6" r="1.8" fill="#fff" />
    </svg>
  );
}

export function DictionaryIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path d="M10 8a4 4 0 0 1 4-4h24v34H14a4 4 0 0 0-4 4Z" fill="#2563eb" />
      <path d="M10 42a4 4 0 0 1 4-4h24v6H14a4 4 0 0 1-4-2Z" fill="#dbeafe" />
      <text
        x="24"
        y="27"
        textAnchor="middle"
        fontSize="15"
        fontWeight="900"
        fill="#fff"
      >
        ㄱ
      </text>
      <path d="M32 4v12l3-2 3 2V4Z" fill="#f59e0b" />
    </svg>
  );
}

export function DrumIcon() {
  const studs = Array.from({ length: 10 }, (_, index) => {
    const angle = (index / 10) * Math.PI * 2;
    return [24 + Math.cos(angle) * 17, 24 + Math.sin(angle) * 17];
  });
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r="21" fill="#293443" />
      <circle
        cx="24"
        cy="24"
        r="19"
        fill="none"
        stroke="#d6473b"
        strokeWidth="2.4"
      />
      <circle cx="24" cy="24" r="15" fill="#f3e7c7" />
      {studs.map(([x, y], index) => (
        <circle key={index} cx={x} cy={y} r="1.3" fill="#e7b937" />
      ))}
      <path
        d="M24 14a10 10 0 0 1 0 20 5 5 0 0 1 0-10 5 5 0 0 0 0-10Z"
        fill="#d6473b"
      />
      <path
        d="M24 14a10 10 0 0 0 0 20 5 5 0 0 0 0-10 5 5 0 0 1 0-10Z"
        fill="#315b9a"
      />
    </svg>
  );
}
