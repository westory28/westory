import { useEffect } from "react";
import { Link } from "react-router-dom";
import { InfoHelp } from "../../InfoHelp";
import { InlineLoading } from "../../LoadingState";
import YongmoOpening, { loadYongmoPlay } from "./YongmoOpening";
import useYongmoPublication from "./useYongmoPublication";
import { YONGMO_HELP } from "./yongmoHelp";
import "../weplay.css";
import "../weplay-catalog.css";
import "../weplay-game-frame.css";

/**
 * The student's way into 용모파기. Nothing of the game is shown, alone or with
 * others, until the server says a teacher has opened it. Once it has, the
 * Weplay intro plays first and the game follows.
 */
export default function YongmoGameEntry({
  groupTitle = "위플레이",
}: {
  groupTitle?: string;
}) {
  const access = useYongmoPublication("student");
  useEffect(() => {
    // The game downloads while admission is being checked.
    void loadYongmoPlay().catch(() => {});
  }, []);
  return (
    <main className="weplay-game-page" tabIndex={-1}>
      <header className="weplay-heading">
        <div className="weplay-heading-title">
          <h1 tabIndex={-1}>용모파기</h1>
          <InfoHelp label="용모파기 놀이 방법" sections={YONGMO_HELP} />
        </div>
        <nav
          className="weplay-game-navigation"
          aria-label={`${groupTitle} 화면 이동`}
        >
          <Link className="weplay-catalog-back" to="/student/weplay">
            전체 게임
          </Link>
        </nav>
      </header>
      {access.status === "checking" && <InlineLoading />}
      {access.status === "closed" && (
        <p role="status">지금은 이용할 수 없는 게임입니다.</p>
      )}
      {access.status === "error" && (
        <p role="alert">
          게임을 확인하지 못했습니다.{" "}
          <button
            type="button"
            className="weplay-catalog-retry"
            onClick={access.retry}
          >
            다시 확인
          </button>
        </p>
      )}
      {access.status === "open" && (
        <YongmoOpening
          key={access.scope}
          portal="student"
          onDenied={access.recheck}
          onSoloStart={access.recheck}
        />
      )}
    </main>
  );
}
