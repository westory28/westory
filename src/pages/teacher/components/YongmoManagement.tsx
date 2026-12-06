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
import {
  YONGMO_PACES,
  type YongmoPace,
} from "../../../../functions/yongmoCore.mjs";
import PortalWorkspace from "../../../components/common/PortalWorkspace";
import { InfoHelp } from "../../../components/common/InfoHelp";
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
import "./YongmoManagement.css";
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
const PACE_LABEL: Record<YongmoPace, string> = {
  fast: "빠르게",
  normal: "보통",
  slow: "느긋하게",
};
const PACE_ORDER: YongmoPace[] = ["fast", "normal", "slow"];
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
  const publicationDirty = ready && draft !== publication.enabled;

  // The semester's pace, read once when this screen opens.
  const [pace, setPace] = useState<{
    scope: string;
    value: YongmoPace | null;
    error: string;
  }>({ scope: "", value: null, error: "" });
  const [draftPace, setDraftPace] = useState<YongmoPace | null>(null);
  const storedPace = pace.scope === publication.scope ? pace : null;
  const paceDirty =
    !!storedPace?.value && !!draftPace && draftPace !== storedPace.value;
  const dirty = publicationDirty || paceDirty;
  const loadPace = useCallback(async () => {
    if (!config) return;
    const scope = scopeRef.current;
    setPace({ scope, value: null, error: "" });
    try {
      const answer = await withWeplayRequestTimeout(
        commandYongmoRoom(config, { action: "settings" }),
      );
      if (scopeRef.current !== scope) return;
      setPace({ scope, value: answer.pace || "normal", error: "" });
      setDraftPace(answer.pace || "normal");
    } catch (failure) {
      if (scopeRef.current === scope)
        setPace({ scope, value: null, error: yongmoErrorMessage(failure) });
    }
  }, [config?.year, config?.semester]);
  useEffect(() => {
    if (canRead && !preview) void loadPace();
  }, [canRead, preview, publication.scope, loadPace]);

  useEffect(() => {
    setDraft(publication.enabled);
    setError("");
    setSaving(false);
    savingRef.current = false;
  }, [publication.scope, publication.revision, publication.enabled]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!canWrite || !config || !dirty || savingRef.current) return;
    const scope = publication.scope;
    const desired = draft;
    const desiredPace = draftPace;
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      if (publicationDirty) {
        try {
          const result = await saveYongmoPublication(
            config,
            desired,
            publication.revision,
          );
          if (scopeRef.current !== scope) return;
          publication.acceptSaved(result);
          showToast({
            title: desired
              ? "학생에게 공개했습니다."
              : "학생 공개를 닫았습니다.",
            tone: "success",
          });
        } catch {
          if (scopeRef.current === scope) {
            setError(
              "공개 설정을 저장하지 못했습니다. 현재 상태를 다시 확인한 뒤 시도해 주세요.",
            );
            publication.invalidate();
          }
          return;
        }
      }
      if (paceDirty && desiredPace) {
        try {
          const answer = await withWeplayRequestTimeout(
            commandYongmoRoom(config, { action: "pace", pace: desiredPace }),
          );
          if (scopeRef.current !== scope) return;
          setPace({ scope, value: answer.pace || desiredPace, error: "" });
          showToast({ title: "진행 속도를 저장했습니다.", tone: "success" });
        } catch (failure) {
          if (scopeRef.current === scope)
            showToast({
              tone: "error",
              title: "진행 속도 저장 실패",
              message: yongmoErrorMessage(failure),
            });
        }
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
                  {(ready || !!storedPace?.value) && (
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
              <div className="yongmo-management-pace">
                <span
                  className="yongmo-management-pace-label"
                  id="yongmo-pace-label"
                >
                  진행 속도
                  <InfoHelp
                    label="진행 속도 안내"
                    sections={[
                      {
                        text: "단계마다 주는 시간입니다. 낮에는 모두 고르거나 살아 있는 사람 절반 넘게 넘어가자고 하면 바로 넘어가고, 밤은 이 시간을 다 채웁니다. 새로 시작하는 판부터 적용됩니다.",
                        rows: PACE_ORDER.map((id) => ({
                          label: PACE_LABEL[id],
                          content: (
                            [
                              "draw",
                              "night",
                              "talk",
                              "vote",
                              "plea",
                              "judge",
                            ] as const
                          )
                            .map(
                              (phase) =>
                                `${PHASE[phase]} ${YONGMO_PACES[id][phase] / 1000}초`,
                            )
                            .join(" · "),
                        })),
                      },
                    ]}
                  />
                </span>
                <div
                  className="yongmo-management-pace-options"
                  role="group"
                  aria-labelledby="yongmo-pace-label"
                >
                  {PACE_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={(draftPace || storedPace?.value) === id}
                      disabled={!canWrite || saving || !storedPace?.value}
                      onClick={() => setDraftPace(id)}
                    >
                      {PACE_LABEL[id]}
                    </button>
                  ))}
                </div>
                {storedPace?.error ? (
                  <span className="yut-management-error" role="alert">
                    {storedPace.error}{" "}
                    <button
                      className="yut-management-button"
                      type="button"
                      onClick={() => void loadPace()}
                    >
                      다시 확인
                    </button>
                  </span>
                ) : (
                  !storedPace?.value && <InlineLoading />
                )}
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
