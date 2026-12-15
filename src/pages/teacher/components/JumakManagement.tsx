import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import {
  canReadLessonManagement,
  canWriteLessonManagement,
} from "../../../lib/permissions";
import { saveJumakPublication } from "../../../lib/jumak";
import PortalWorkspace from "../../../components/common/PortalWorkspace";
import { useAppToast } from "../../../components/common/AppToastProvider";
import { InfoHelp } from "../../../components/common/InfoHelp";
import { InlineLoading } from "../../../components/common/LoadingState";
import JumakOpening from "../../../components/common/weplay/jumak/JumakOpening";
import { JUMAK_HELP } from "../../../components/common/weplay/jumak/jumakHelp";
import { JumakCover } from "../../../components/common/weplay/jumak/JumakArt";
import useJumakState from "../../../components/common/weplay/jumak/useJumakState";
import WeplayWeeklyRewards from "../../../components/common/weplay/WeplayWeeklyRewards";
import WeplayRanking from "../../../components/common/weplay/WeplayRanking";
import "./YutManagement.css";
import "../../../components/common/weplay/jumak/jumak.css";

export default function JumakManagement() {
  const { config, currentUser, userData, authPhase } = useAuth();
  const access = useJumakState("teacher");
  const { showToast } = useAppToast();
  const [params, setParams] = useSearchParams();
  const preview = params.get("view") === "preview";
  const [draft, setDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const scopeRef = useRef(access.scope);
  scopeRef.current = access.scope;
  const savingRef = useRef(false);
  const canRead =
    authPhase === "ready" &&
    canReadLessonManagement(userData, currentUser?.email);
  const manager = access.data?.manager ? access.data : null;
  const canWrite =
    authPhase === "ready" &&
    canWriteLessonManagement(userData, currentUser?.email) &&
    !!manager?.canWrite;
  const ready =
    !!manager && (access.status === "open" || access.status === "closed");
  const enabled = access.status === "open";
  const dirty = ready && draft !== enabled;

  useEffect(() => {
    setDraft(enabled);
    setError("");
    setSaving(false);
    savingRef.current = false;
  }, [access.scope, manager?.revision, enabled]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canWrite || !config || !manager || !dirty || savingRef.current)
      return;
    const scope = access.scope;
    const desired = draft;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await saveJumakPublication(
        config,
        desired,
        manager.revision,
      );
      if (scopeRef.current !== scope) return;
      access.acceptSaved(result);
      showToast({
        title: desired ? "학생에게 공개했습니다." : "학생 공개를 닫았습니다.",
        tone: "success",
      });
    } catch {
      if (scopeRef.current === scope) {
        setError(
          "공개 설정을 저장하지 못했습니다. 현재 상태를 다시 확인한 뒤 시도해 주세요.",
        );
        access.invalidate();
      }
    } finally {
      if (scopeRef.current === scope) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  };

  if (!canRead)
    return <p role="alert">위플레이 관리 화면을 볼 권한이 없습니다.</p>;
  return (
    <PortalWorkspace
      as="main"
      className="ws-page yut-management jumak-management"
      tabIndex={-1}
    >
      <header className="weplay-heading">
        <div className="jumak-management-title">
          <h1 tabIndex={-1}>빵주모의 주막</h1>
          <InfoHelp label="빵주모의 주막 하는 법" sections={JUMAK_HELP} />
        </div>
        <div className="weplay-game-navigation">
          <Link className="weplay-catalog-back" to="/teacher/weplay">
            전체 게임
          </Link>
          {preview && (
            <Link
              className="yut-management-button"
              to="/teacher/weplay?game=bbang-jumak"
            >
              게임 관리
            </Link>
          )}
        </div>
      </header>
      {preview ? (
        <JumakOpening key={access.scope} preview playable />
      ) : (
        <>
          {ready && !canWrite && (
            <p className="yut-management-muted">
              읽기 전용입니다. 게임 체험은 이용할 수 있습니다.
            </p>
          )}
          <div className="yut-management-layout">
            <form
              className="yut-management-settings ws-surface"
              onSubmit={(event) => void save(event)}
              aria-labelledby="jumak-management-title"
            >
              <div className="yut-management-row yut-management-section-heading">
                <h2 id="jumak-management-title">게임 운영</h2>
                <div className="yut-management-actions">
                  {ready && (
                    <span className="yut-management-muted" role="status">
                      {dirty ? "저장하지 않은 변경 사항" : "저장된 설정과 동일"}
                    </span>
                  )}
                  {canWrite && (
                    <button
                      className="yut-management-button is-primary"
                      type="submit"
                      disabled={!dirty || saving}
                    >
                      {saving ? "저장 중…" : "게임 설정 저장"}
                    </button>
                  )}
                </div>
              </div>
              <div className="yut-management-publication">
                <label className="yut-management-toggle">
                  <input
                    type="checkbox"
                    checked={draft}
                    disabled={!canWrite || !ready || saving}
                    onChange={(event) => setDraft(event.target.checked)}
                  />
                  학생에게 공개
                </label>
                {ready ? (
                  <span>
                    현재 <strong>{enabled ? "공개" : "비공개"}</strong>
                  </span>
                ) : access.status === "checking" ? (
                  <InlineLoading />
                ) : access.status === "closed" ? (
                  <span role="alert">공개 상태를 확인할 권한이 없습니다.</span>
                ) : null}
              </div>
              {access.status === "error" && (
                <p className="yut-management-error" role="alert">
                  {error || "공개 상태를 확인하지 못했습니다."}{" "}
                  <button
                    className="yut-management-button"
                    type="button"
                    onClick={() => {
                      setError("");
                      access.retry();
                    }}
                  >
                    다시 확인
                  </button>
                </p>
              )}
            </form>
            <section
              className="yut-management-preview ws-surface"
              aria-labelledby="jumak-preview-title"
            >
              <h2 id="jumak-preview-title">교사 체험</h2>
              <div className="teacher-weplay-preview-cover">
                <JumakCover />
              </div>
              <div className="yut-management-preview-actions">
                <WeplayRanking
                  gameId="bbang-jumak"
                  portal="teacher"
                  variant="page"
                  className="yut-management-button"
                />
                <button
                  className="yut-management-button is-primary"
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    setParams({ game: "bbang-jumak", view: "preview" })
                  }
                >
                  체험하기
                </button>
              </div>
              <p className="yut-management-muted">
                위스·랭킹·학생 기록에 반영되지 않습니다.
              </p>
            </section>
          </div>
          <WeplayWeeklyRewards gameId="bbang-jumak" />
        </>
      )}
    </PortalWorkspace>
  );
}
