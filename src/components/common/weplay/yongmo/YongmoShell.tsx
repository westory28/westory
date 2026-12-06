import { createContext, useContext } from "react";

/**
 * What the screens of 용모파기 share with the frame around them: the sound
 * choice and the fullscreen stage. Mounted alone, the buttons do nothing.
 */
export interface YongmoShellValue {
  sound: { on: boolean; toggle(): void };
  full: { on: boolean; toggle(): void };
}
export const YongmoShellContext = createContext<YongmoShellValue>({
  sound: { on: false, toggle() {} },
  full: { on: false, toggle() {} },
});
export const useYongmoShell = () => useContext(YongmoShellContext);

const icon = (path: string) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
);

/** Kept at the top-left corner of the game in every state. */
export function YongmoFullscreenButton() {
  const { full } = useYongmoShell();
  const label = full.on ? "전체 화면 나가기" : "게임 전체 화면";
  return (
    <button
      type="button"
      className="yongmo-tool is-full"
      aria-label={label}
      title={label}
      onClick={full.toggle}
    >
      {icon(
        full.on
          ? "M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6"
          : "M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6",
      )}
    </button>
  );
}

export function YongmoSoundButton({
  labelled = false,
}: {
  labelled?: boolean;
}) {
  const { sound } = useYongmoShell();
  const label = sound.on ? "소리 끄기" : "소리 켜기";
  return (
    <button
      type="button"
      className="yongmo-tool is-sound"
      data-weplay-sound=""
      aria-label={labelled ? undefined : label}
      aria-pressed={sound.on}
      title={labelled ? undefined : label}
      onClick={sound.toggle}
    >
      {icon(
        sound.on
          ? "M11 4 5 9H2v6h3l6 5V4Zm4 4a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"
          : "M11 4 5 9H2v6h3l6 5V4Zm5 5 6 6m0-6-6 6",
      )}
      {labelled && <span>{sound.on ? "소리 켬" : "소리 끔"}</span>}
    </button>
  );
}

export const yongmoMenuIcon = icon("M4 7h16M4 12h16M4 17h16");
