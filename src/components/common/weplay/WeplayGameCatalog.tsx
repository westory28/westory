import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import {
  WEPLAY_CATALOG_GAMES,
  getWeplayLobby,
  type WeplayCatalogGameId,
  type WeplayLobby,
} from "../../../lib/weplay";
import { withWeplayRequestTimeout } from "./requestTimeout";
import { useAuth } from "../../../contexts/AuthContext";
import { getStudentRouteAccess } from "../../../lib/studentMenuAccess";
import useYutPublication from "./useYutPublication";
import { prepareWeplayIntroAudio } from "./weplayIntroAudio";
import { InlineLoading } from "../LoadingState";
import useRhythmPublication from "./rhythm/useRhythmPublication";
import { RhythmCover } from "./rhythm/RhythmArt";
import useJumakState from "./jumak/useJumakState";
import { JumakCover } from "./jumak/JumakArt";
import WeplayUpdateHero from "./WeplayUpdateHero";
import { latestWeplayUpdates, newWeplayGameIds } from "./weplayUpdates";
import { useWeplayNews } from "./weplayNews";
import WeplayNewsEditor from "./WeplayNewsEditor";
import { isDeveloperUser } from "../../../lib/permissions";
import "./rhythm/rhythm.css";
import useYongmoPublication from "./yongmo/useYongmoPublication";
import { YongmoCover } from "./yongmo/YongmoArt";
import "./yongmo/yongmo.css";
import "./jumak/jumak.css";
import "./weplay-catalog.css";

export default function WeplayGameCatalog({
  gameTitle,
  portal,
  groupTitle,
  readNavalLobby,
}: {
  gameTitle: string;
  groupTitle?: string;
  portal: "student" | "teacher";
  readNavalLobby?: () => Promise<WeplayLobby | undefined>;
}) {
  const publication = useYutPublication(portal);
  const rhythmPublication = useRhythmPublication(portal, portal === "student");
  const jumakAccess = useJumakState(portal, portal === "student");
  const yongmoPublication = useYongmoPublication(portal, portal === "student");
  const { currentUser, config, menuConfig, configReady, menuConfigReady } =
    useAuth();
  const navalAllowed =
    configReady &&
    menuConfigReady &&
    getStudentRouteAccess(
      { pathname: "/student/weplay", search: "?game=history-rain" },
      config,
      menuConfig,
    ).allowed;
  const scope = `${currentUser?.uid}/${config?.year}/${config?.semester}/${navalAllowed}`;
  const [naval, setNaval] = useState({ scope: "", status: "checking" });
  const [revision, setRevision] = useState(0);
  const news = useWeplayNews();
  // Only the site administrator edits the banner wording (site_settings rules).
  const canEditNews =
    portal === "teacher" && isDeveloperUser(currentUser?.email);
  const [editingNews, setEditingNews] = useState<WeplayCatalogGameId | null>(
    null,
  );
  useEffect(() => {
    if (portal === "teacher" || !navalAllowed) return;
    let active = true;
    setNaval({ scope, status: "checking" });
    const request = readNavalLobby
      ? readNavalLobby()
      : withWeplayRequestTimeout(getWeplayLobby(config, false));
    void request
      .then((lobby) => {
        if (active)
          setNaval({
            scope,
            status: !lobby
              ? "error"
              : lobby.gameEnabled === true
                ? "open"
                : "closed",
          });
      })
      .catch(() => {
        if (active) setNaval({ scope, status: "error" });
      });
    return () => {
      active = false;
    };
  }, [portal, scope, revision, readNavalLobby]);
  const navalStatus = naval.scope === scope ? naval.status : "checking";
  const newGameIds = newWeplayGameIds();
  const newRank = (id: WeplayCatalogGameId) => {
    const rank = newGameIds.indexOf(id);
    return rank < 0 ? newGameIds.length : rank;
  };
  const games = WEPLAY_CATALOG_GAMES.filter(
    (game) =>
      portal === "teacher" ||
      (configReady &&
        menuConfigReady &&
        getStudentRouteAccess(
          { pathname: "/student/weplay", search: `?game=${game.id}` },
          config,
          menuConfig,
        ).allowed &&
        (game.id === "joseon-yut"
          ? publication.status === "open"
          : game.id === "gungdeok-rock"
            ? rhythmPublication.status === "open"
            : game.id === "bbang-jumak"
              ? jumakAccess.status === "open"
              : game.id === "yongmo-pagi"
                ? yongmoPublication.status === "open"
                : navalStatus === "open")),
  ).sort((left, right) => newRank(left.id) - newRank(right.id));
  const checking =
    portal === "student" &&
    ((navalAllowed && navalStatus === "checking") ||
      publication.status === "checking" ||
      rhythmPublication.status === "checking" ||
      jumakAccess.status === "checking" ||
      yongmoPublication.status === "checking");
  const editingGame = editingNews
    ? games.find((game) => game.id === editingNews)
    : undefined;
  const editingDefaults = editingNews
    ? latestWeplayUpdates([editingNews])[0]
    : undefined;
  const editingCurrent = editingNews
    ? latestWeplayUpdates([editingNews], news.news.entries)[0]
    : undefined;
  return (
    <section
      className="weplay-catalog"
      data-portal={portal}
      aria-labelledby="weplay-catalog-title"
    >
      <div className="weplay-catalog-heading">
        <h1 id="weplay-catalog-title" tabIndex={-1}>
          {groupTitle ?? (portal === "teacher" ? "위플레이 관리" : "위플레이")}
        </h1>
      </div>
      {checking || news.status === "loading" ? (
        // Holds the banner's place so cards that are already shown do not jump.
        <div className="weplay-hero-placeholder">
          <InlineLoading />
        </div>
      ) : (
        <WeplayUpdateHero
          portal={portal}
          games={games.map((game) => ({
            id: game.id,
            name: game.id === "history-rain" ? gameTitle : game.name,
            available:
              game.id !== "joseon-yut" || publication.status === "open",
          }))}
          edits={news.news.entries}
          // Editing starts only from the stored text and its revision, so a
          // save can never replace an edit this page has not read.
          onEdit={
            canEditNews && news.status === "ready" ? setEditingNews : undefined
          }
          paused={!!editingNews}
        />
      )}
      {canEditNews && editingGame && editingDefaults && editingCurrent && (
        <WeplayNewsEditor
          gameId={editingGame.id}
          gameName={
            editingGame.id === "history-rain" ? gameTitle : editingGame.name
          }
          defaults={editingDefaults}
          current={editingCurrent}
          revision={news.news.revision}
          onSaved={news.replace}
          onClose={() => setEditingNews(null)}
        />
      )}
      {portal === "student" &&
        ((navalAllowed && navalStatus === "error") ||
          publication.status === "error" ||
          rhythmPublication.status === "error" ||
          jumakAccess.status === "error" ||
          yongmoPublication.status === "error") && (
          <div role="alert">
            게임을 확인하지 못했습니다.{" "}
            <button
              type="button"
              className="weplay-catalog-retry"
              onClick={() => {
                setRevision((value) => value + 1);
                publication.retry();
                if (rhythmPublication.status === "error")
                  rhythmPublication.retry();
                if (jumakAccess.status === "error") jumakAccess.retry();
                if (yongmoPublication.status === "error")
                  yongmoPublication.retry();
              }}
            >
              다시 확인
            </button>
          </div>
        )}
      <div className="weplay-catalog-section-heading">
        <h2 id="weplay-catalog-games">전체 게임</h2>
        <span>{games.length}</span>
      </div>
      <ul
        className="weplay-catalog-grid"
        aria-labelledby="weplay-catalog-games"
      >
        {games.map((game) => {
          const available =
            game.id !== "joseon-yut" || publication.status === "open";
          const isNew = newGameIds.includes(game.id);
          const content = (
            <>
              {isNew && (
                <span className="weplay-game-card-new" aria-hidden="true">
                  <span>신</span>
                  <span>규</span>
                </span>
              )}
              {game.id === "gungdeok-rock" ? (
                <RhythmCover />
              ) : game.id === "bbang-jumak" ? (
                <JumakCover />
              ) : game.id === "yongmo-pagi" ? (
                <YongmoCover />
              ) : game.id === "joseon-yut" ? (
                <div className="weplay-yut-cover" aria-hidden="true">
                  <img
                    src={`${import.meta.env.BASE_URL}assets/weplay/yut/catalog-toss.webp`}
                    alt=""
                    width={1448}
                    height={1086}
                  />
                </div>
              ) : (
                <img
                  src={`${import.meta.env.BASE_URL}assets/weplay/naval/catalog-yi-sunsin.webp?v=sujagi-2`}
                  alt=""
                  width={960}
                  height={720}
                />
              )}
              <div className="weplay-game-card-body">
                {isNew && (
                  <span className="weplay-catalog-sr-only">새 게임</span>
                )}
                <h3>{game.id === "history-rain" ? gameTitle : game.name}</h3>
                <span className="weplay-game-card-kind">
                  {game.id === "joseon-yut"
                    ? "전통 · 전략 · 1~4인"
                    : game.id === "gungdeok-rock"
                      ? "국악 · 터치 리듬 · 1인"
                      : game.id === "bbang-jumak"
                        ? "전통 음식 · 순발력 · 1인"
                        : game.id === "yongmo-pagi"
                          ? "추리 · 역할 · 1~10인"
                          : "역사 · 타자 · 1인"}
                </span>
                {!available && (
                  <span className="weplay-game-card-action">
                    {publication.status === "checking"
                      ? "확인 중…"
                      : publication.status === "error"
                        ? "연결 확인 필요"
                        : "지금은 이용할 수 없음"}
                  </span>
                )}
              </div>
            </>
          );
          return (
            <li key={game.id}>
              {available ? (
                <Link
                  className="weplay-game-card"
                  data-game={game.id}
                  to={`/${portal}/weplay?game=${game.id}`}
                  onClick={(event) => {
                    if (
                      portal === "student" &&
                      !event.ctrlKey &&
                      !event.metaKey &&
                      !event.shiftKey &&
                      !event.altKey
                    )
                      prepareWeplayIntroAudio();
                  }}
                >
                  {content}
                </Link>
              ) : (
                <div
                  className="weplay-game-card is-unavailable"
                  data-game={game.id}
                  aria-disabled="true"
                >
                  {content}
                </div>
              )}
              {game.id === "joseon-yut" && publication.status === "error" && (
                <button
                  className="weplay-catalog-retry"
                  onClick={publication.retry}
                >
                  다시 확인
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
