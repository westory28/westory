import { lazy, Suspense, useEffect, useState } from "react";
import { InlineLoading } from "../../LoadingState";
import WeplayMusicButton from "../WeplayMusicButton";
import WeplayStudioIntro from "../WeplayStudioIntro";
import useWeplayMusic from "../useWeplayMusic";
import "./yongmo-opening.css";

export const loadYongmoPlay = () => import("./YongmoPlay");
const YongmoPlay = lazy(loadYongmoPlay);

/**
 * The keyed entry owns one opening: the Weplay intro first, then the game.
 * The game mounts only after the intro, so no room is asked for and no scene
 * music starts behind it; its code downloads while the intro plays.
 */
export default function YongmoOpening(props: {
  portal: "student" | "teacher";
  /** The server refused this account; admission should be asked again. */
  onDenied: () => void;
  onSoloStart?: () => void;
}) {
  const [introduced, setIntroduced] = useState(false);
  useEffect(() => {
    void loadYongmoPlay().catch(() => {});
  }, []);
  return introduced ? (
    <Suspense fallback={<InlineLoading />}>
      <YongmoPlay {...props} />
    </Suspense>
  ) : (
    <YongmoIntro onComplete={() => setIntroduced(true)} />
  );
}

function YongmoIntro({ onComplete }: { onComplete: () => void }) {
  // The sonic logo's own switch; the scene music belongs to the game.
  const music = useWeplayMusic(false);
  return (
    <div className="yongmo-opening">
      <WeplayMusicButton {...music} />
      <WeplayStudioIntro onComplete={onComplete} />
    </div>
  );
}
