import { useRef, useState } from "react";
import WeplayMusicButton from "../WeplayMusicButton";
import WeplayStudioIntro from "../WeplayStudioIntro";
import useWeplayMusic from "../useWeplayMusic";
import JumakGame from "./JumakGame";

/** A slow folk tune for the inn; see public/assets/weplay/jumak/AUDIO.md. */
const JUMAK_BGM = `${import.meta.env.BASE_URL}assets/weplay/jumak/jumak-bgm.mp3?v=jumak-1`;

/**
 * The keyed entry owns one opening: the Weplay intro first, then the game.
 * The inn's music starts after the intro and plays through every screen; the
 * game's own sound switch mutes it through the shared Weplay preference.
 */
export default function JumakOpening({
  preview,
  playable,
}: {
  preview: boolean;
  playable: boolean;
}) {
  const [introduced, setIntroduced] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const music = useWeplayMusic(true, {
    source: JUMAK_BGM,
    volume: 0.3,
    autoStart: true,
  });
  const finish = () => {
    const restoreFocus = root.current?.contains(document.activeElement);
    setIntroduced(true);
    if (restoreFocus)
      requestAnimationFrame(() => {
        const entry = root.current?.closest<HTMLElement>(".jumak-entry");
        const target =
          entry?.querySelector<HTMLElement>("h1[tabindex]") ??
          root.current?.querySelector<HTMLElement>(".jumak-game");
        target?.focus({ preventScroll: true });
      });
  };
  return (
    <div ref={root} className="jumak-opening">
      {introduced ? (
        <JumakGame preview={preview} playable={playable} />
      ) : (
        <>
          <WeplayMusicButton {...music} />
          <WeplayStudioIntro onComplete={finish} />
        </>
      )}
    </div>
  );
}
