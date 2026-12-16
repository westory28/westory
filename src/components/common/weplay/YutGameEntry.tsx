import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import type { YutSettings } from "../../../lib/yut";
import useYutPublication from "./useYutPublication";
import WeplayStudioIntro from "./WeplayStudioIntro";
import WeplayGameFrame from "./WeplayGameFrame";
import WeplayGameLoading from "./WeplayGameLoading";
import WeplayMusicButton from "./WeplayMusicButton";
import useYutMusic from "./useYutMusic";
import { prepareYutCast } from "./yut/useYutCast";
import { preloadYutArtwork } from "./yut/yutArtwork";
import "./weplay.css";
import "./weplay-catalog.css";

const loadYutGame = () => import("./yut/YutGame");
const YutGame = lazy(loadYutGame);

export default function YutGameEntry({
  portal,
  initialSettings,
  groupTitle = "위플레이",
}: {
  portal: "student" | "teacher";
  groupTitle?: string;
  initialSettings?: YutSettings;
}) {
  const access = useYutPublication(portal, true);
  const { config, currentUser } = useAuth();
  const uid = currentUser?.uid || "";
  const [introduced, setIntroduced] = useState(false);
  const [params, setParams] = useSearchParams();
  const [musicActive, setMusicActive] = useState(true);
  const allowed = access.status === "open";
  const admittedScope = useRef("");
  if (allowed) admittedScope.current = access.scope;
  // A failed publication refresh must block play without discarding the current
  // board or an uncertain command's receipt. Account/semester changes still reset.
  const retainGame = admittedScope.current === access.scope;
  const music = useYutMusic(musicActive && allowed);
  useEffect(() => {
    setIntroduced(false);
    // Download the game while publication is checked and the opening plays.
    void loadYutGame().catch(() => {});
  }, [portal, access.scope]);
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    // Once admitted, the opening's few seconds fetch what the menu paints.
    // The game's own code goes first so artwork never delays it.
    void loadYutGame().then(
      () => {
        if (active) preloadYutArtwork();
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [allowed]);
  useEffect(() => {
    // My avatar is asked for and drawn behind the opening as well, so the
    // first seat never starts as an animal.
    if (allowed) prepareYutCast(config, uid);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per admission
  }, [allowed, access.scope]);
  const accessNotice = !allowed && (
    <>
      <p role={access.status === "error" ? "alert" : "status"}>
        {access.status === "checking"
          ? "게임을 확인하고 있습니다."
          : access.status === "error"
            ? "게임을 확인하지 못했습니다. 연결 상태를 확인하고 다시 시도해 주세요."
            : "지금은 윷놀이가 열려 있지 않습니다."}
      </p>
      {access.status !== "checking" && (
        <button className="weplay-primary" onClick={access.retry}>
          다시 확인
        </button>
      )}
    </>
  );
  if (!allowed && !retainGame) {
    return (
      <main className="weplay-page" tabIndex={-1}>
        <header className="weplay-heading">
          <h1>마우저구 윷놀이</h1>
          <div className="weplay-game-navigation">
            <Link className="weplay-catalog-back" to={`/${portal}/weplay`}>
              전체 게임
            </Link>
            <WeplayMusicButton {...music} />
          </div>
        </header>
        {accessNotice}
      </main>
    );
  }
  return (
    <main className="weplay-game-page weplay-yut-page" tabIndex={-1}>
      <header className="weplay-heading">
        <h1 tabIndex={-1}>마우저구 윷놀이</h1>
        <nav
          className="weplay-game-navigation"
          aria-label={`${groupTitle} 화면 이동`}
        >
          <Link className="weplay-catalog-back" to={`/${portal}/weplay`}>
            전체 게임
          </Link>
          {portal === "teacher" && (
            <Link
              className="weplay-catalog-back"
              to="/teacher/weplay?game=joseon-yut"
            >
              게임 관리
            </Link>
          )}
        </nav>
      </header>
      {accessNotice}
      <div hidden={!allowed}>
        <WeplayGameFrame theme="yut">
          {!introduced ? (
            // The game keeps the sound in the frame's top-right corner, so
            // the opening does too, as in every Weplay game.
            <div className="weplay-yut-opening">
              <WeplayMusicButton {...music} />
              <WeplayStudioIntro onComplete={() => setIntroduced(true)} />
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="weplay-yut-opening">
                  <WeplayMusicButton {...music} />
                  <WeplayGameLoading
                    theme="yut"
                    label="윷판을 준비하고 있습니다"
                  />
                </div>
              }
            >
              <YutGame
                key={access.scope}
                suspended={!allowed}
                initialLobby={portal === "student" ? access.lobby : undefined}
                initialSettings={
                  portal === "student" ? access.settings : initialSettings
                }
                music={music}
                onMusicActiveChange={setMusicActive}
                portal={portal}
                preview={
                  portal === "teacher" && params.get("view") === "preview"
                }
                onBack={() =>
                  setParams(portal === "teacher" ? { game: "joseon-yut" } : {})
                }
              />
            </Suspense>
          )}
        </WeplayGameFrame>
      </div>
    </main>
  );
}
