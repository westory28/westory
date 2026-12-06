import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../../../contexts/AuthContext";
import {
  canReadLessonManagement,
  canWriteLessonManagement,
} from "../../../lib/permissions";
import {
  YONGMO_GAME_ID,
  saveYongmoPublication,
} from "../../../lib/yongmoPublication";
import {
  commandYongmoRoom,
  yongmoErrorMessage,
  type YongmoManagedRoom,
} from "../../../lib/yongmoRoom";
import PortalWorkspace from "../../../components/common/PortalWorkspace";
import RefreshButton from "../../../components/common/RefreshButton";
import { useAppToast } from "../../../components/common/AppToastProvider";
import { InlineLoading } from "../../../components/common/LoadingState";
import { withWeplayRequestTimeout } from "../../../components/common/weplay/requestTimeout";
import { prepareWeplayIntroAudio } from "../../../components/common/weplay/weplayIntroAudio";
import YongmoOpening from "../../../components/common/weplay/yongmo/YongmoOpening";
import useYongmoPublication from "../../../components/common/weplay/yongmo/useYongmoPublication";
import { YongmoCover } from "../../../components/common/weplay/yongmo/YongmoArt";
import "../../../components/common/weplay/yongmo/yongmo.css";
import "./YutManagement.css";
import "./points/WeplayPolicyPanel.css";

const PHASE: Record<string, string> = {
  draw: "투전",
  night: "밤",
  talk: "공론",
  vote: "지목",
  plea: "변론",
  judge: "판결",
  end: "끝",
};
const nothing = () => {};

export default function YongmoManagement() {
  const { config, currentUser, userData, authPhase } = useAuth();
  const publication = useYongmoPublication("teacher");
  const { showToast } = useAppToast();
  const [params, setParams] = useSearchParams();
  const preview = params.get("view") === "preview";
  const [draft, setDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const scopeRef = useRef(publication.scope);
  scopeRef.current = publication.scope;
  const savingRef = useRef(false);
  const canRead =
    authPhase === "ready" &&
    canReadLessonManagement(userData, currentUser?.email);
  const canWrite =
    authPhase === "ready" &&
    canWriteLessonManagement(userData, currentUser?.email);
  const ready =
    publication.status === "open" || publication.status === "closed";
  const dirty = ready && draft !== publication.enabled;

  useEffect(() => {
    setDraft(publication.enabled);
    setError("");
    setSaving(false);
    savingRef.current = false;
  }, [publication.scope, publication.revision, publication.enabled]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!canWrite || !config || !ready || !dirty || savingRef.current) return;
    const scope = publication.scope;
    const desired = draft;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      const result = await saveYongmoPublication(
        config,
        desired,
        publication.revision,
      );
      if (scopeRef.current !== scope) return;
      publication.acceptSaved(result);
      showToast({
        title: desired ? "학생에게 공개했습니다." : "학생 공개를 닫았습니다.",
        tone: "success",
      });
    } catch {
      if (scopeRef.current === scope) {
        setError(
          "공개 설정을 저장하지 못했습니다. 현재 상태를 다시 확인한 뒤 시도해 주세요.",
        );
        publication.invalidate();
      }
    } finally {
      if (scopeRef.current === scope) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  };

  // Rooms are read only when the teacher opens the list or refreshes it.
  const [roomsOpen, setRoomsOpen] = useState(false);
  const [rooms, setRooms] = useState<{
    scope: string;
    list: YongmoManagedRoom[] | null;
    error: string;
  }>({ scope: "", list: null, error: "" });
  const [pendingClose, setPendingClose] = useState("");
  const [closing, setClosing] = useState("");
  const loading = useRef(false);
  const monitor =
    rooms.scope === publication.scope
      ? rooms
      : { scope: publication.scope, list: null, error: "" };
  const loadRooms = useCallback(async () => {
    if (!config || loading.current) return;
    const scope = scopeRef.current;
    loading.current = true;
    try {
      const answer = await withWeplayRequestTimeout(
        commandYongmoRoom<YongmoManagedRoom>(config, { action: "rooms" }),
      );
      if (scopeRef.current === scope)
        setRooms({ scope, list: answer.rooms || [], error: "" });
    } catch (failure) {
      if (scopeRef.current === scope)
        setRooms((value) => ({
          scope,
          list: value.scope === scope ? value.list : null,
          error: yongmoErrorMessage(failure),
        }));
    } finally {
      loading.current = false;
    }
  }, [config?.year, config?.semester]);
  useEffect(() => {
    if (roomsOpen && canRead && !preview) void loadRooms();
  }, [roomsOpen, canRead, preview, publication.scope, loadRooms]);
  const closeRoom = async (room: YongmoManagedRoom) => {
    if (!canWrite || !config || closing || pendingClose !== room.id) return;
    const scope = publication.scope;
    setPendingClose("");
    setClosing(room.id);
    try {
      await withWeplayRequestTimeout(
        commandYongmoRoom(config, { action: "close", roomId: room.id }),
      );
      if (scopeRef.current !== scope) return;
      setRooms((value) =>
        value.scope === scope && value.list
          ? { ...value, list: value.list.filter((item) => item.id !== room.id) }
          : value,
      );
      showToast({ tone: "success", title: "방을 닫았습니다." });
    } catch (failure) {
      if (scopeRef.current === scope)
        showToast({
          tone: "error",
          title: "방 닫기 실패",
          message: yongmoErrorMessage(failure),
        });
    } finally {
      setClosing("");
    }
  };

  if (!canRead)
    return <p role="alert">위플레이 관리 화면을 볼 권한이 없습니다.</p>;
  return (
    <PortalWorkspace
      as="main"
      className="ws-page yut-management yongmo-management"
      tabIndex={-1}
    >
      <header className="weplay-heading">
        <h1 tabIndex={-1}>용모파기</h1>
        <div className="weplay-game-navigation">
          <Link className="weplay-catalog-back" to="/teacher/weplay">
            전체 게임
          </Link>
          {preview && (
            <Link
              className="yut-management-button"
              to={`/teacher/weplay?game=${YONGMO_GAME_ID}`}
            >
              게임 관리
            </Link>
          )}
        </div>
      </header>
      {preview ? (
        <YongmoOpening
          key={publication.scope}
          portal="teacher"
          onDenied={nothing}
        />
      ) : (
        <>
          {!canWrite && (
            <p className="yut-management-muted">
              읽기 전용입니다. 게임 체험은 이용할 수 있습니다.
            </p>
          )}
          <div className="yut-management-layout">
            <form
              className="yut-management-settings ws-surface"
              onSubmit={(event) => void save(event)}
              aria-labelledby="yongmo-management-title"
            >
              <div className="yut-management-row yut-management-section-heading">
                <h2 id="yongmo-management-title">게임 운영</h2>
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
                    현재{" "}
                    <strong>{publication.enabled ? "공개" : "비공개"}</strong>
                  </span>
                ) : publication.status === "checking" ? (
                  <InlineLoading />
                ) : null}
              </div>
              {publication.status === "error" && (
                <p className="yut-management-error" role="alert">
                  {error || "공개 상태를 확인하지 못했습니다."}{" "}
                  <button
                    className="yut-management-button"
                    type="button"
                    onClick={() => {
                      setError("");
                      publication.retry();
                    }}
                  >
                    다시 확인
                  </button>
                </p>
              )}
            </form>
            <section
              className="yut-management-preview ws-surface"
              aria-labelledby="yongmo-preview-title"
            >
              <h2 id="yongmo-preview-title">교사 체험</h2>
              <div className="teacher-weplay-preview-cover">
                <YongmoCover />
              </div>
              <div className="yut-management-preview-actions">
                <button
                  className="yut-management-button is-primary"
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    // The intro's sound is unlocked by this very click.
                    prepareWeplayIntroAudio();
                    setParams({ game: YONGMO_GAME_ID, view: "preview" });
                  }}
                >
                  체험하기
                </button>
              </div>
            </section>
          </div>
          <details
            className="weplay-policy"
            onToggle={(event) => setRoomsOpen(event.currentTarget.open)}
          >
            <summary
              className="weplay-policy__header"
              aria-expanded={roomsOpen}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
                className="weplay-policy__chevron"
              >
                <path d="m6 3 5 5-5 5" />
              </svg>
              <span className="weplay-policy__title">방 현황</span>
            </summary>
            {roomsOpen && (
              <div className="yongmo-management-rooms">
                <div className="yut-management-row">
                  <span className="yut-management-muted" role="status">
                    {monitor.list ? `열린 방 ${monitor.list.length}` : ""}
                  </span>
                  <RefreshButton onClick={loadRooms} label="방 현황 새로고침" />
                </div>
                {monitor.error && (
                  <p className="yut-management-error" role="alert">
                    {monitor.error}
                  </p>
                )}
                {!monitor.list ? (
                  !monitor.error && <InlineLoading />
                ) : monitor.list.length === 0 ? (
                  <p>대기 중이거나 진행 중인 방이 없습니다.</p>
                ) : (
                  <ul className="yut-management-room-list">
                    {monitor.list.map((room) => (
                      <li className="ws-surface" key={room.id}>
                        <div className="yut-management-row">
                          <div className="yut-management-room-heading">
                            <h3>{room.members[0] || "빈"}의 방</h3>
                            <span>
                              {room.members.length}/{room.size}명
                            </span>
                            <span>
                              {room.status === "playing"
                                ? `진행 중 · ${room.day}일 ${PHASE[room.phase] || ""}`
                                : "대기 중"}
                            </span>
                          </div>
                          {canWrite && (
                            <div className="yut-management-actions">
                              <button
                                type="button"
                                className="yut-management-button is-danger"
                                disabled={!!closing}
                                onClick={() => setPendingClose(room.id)}
                              >
                                {closing === room.id ? "닫는 중…" : "방 닫기"}
                              </button>
                            </div>
                          )}
                        </div>
                        {pendingClose === room.id && (
                          <div
                            className="yut-management-close-confirm"
                            role="group"
                            aria-label="방 닫기 확인"
                          >
                            <p>방을 닫으면 참여 중인 학생의 게임이 끝납니다.</p>
                            <div className="yut-management-actions">
                              <button
                                type="button"
                                className="yut-management-button"
                                onClick={() => setPendingClose("")}
                              >
                                취소
                              </button>
                              <button
                                type="button"
                                className="yut-management-button is-danger"
                                onClick={() => void closeRoom(room)}
                              >
                                방 닫기
                              </button>
                            </div>
                          </div>
                        )}
                        <p className="yongmo-management-members">
                          {room.members.join(", ")}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </details>
        </>
      )}
    </PortalWorkspace>
  );
}
