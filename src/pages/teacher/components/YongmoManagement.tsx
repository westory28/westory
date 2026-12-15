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
  type YongmoRewards,
  type YongmoTalkLog,
} from "../../../lib/yongmoRoom";
import { yongmoDayName } from "../../../lib/yongmoText";
import {
  YONGMO_GUARD_SELF_UNTIL,
  YONGMO_PACES,
  yongmoTableRules,
  type YongmoPace,
  type YongmoTableRules,
} from "../../../../functions/yongmoCore.mjs";
import PortalWorkspace from "../../../components/common/PortalWorkspace";
import { InfoHelp } from "../../../components/common/InfoHelp";
import RefreshButton from "../../../components/common/RefreshButton";
import { useAppToast } from "../../../components/common/AppToastProvider";
import { InlineLoading } from "../../../components/common/LoadingState";
import { acquirePageScrollLock } from "../../../lib/pageScrollLock";
import { withWeplayRequestTimeout } from "../../../components/common/weplay/requestTimeout";
import { prepareWeplayIntroAudio } from "../../../components/common/weplay/weplayIntroAudio";
import YongmoOpening from "../../../components/common/weplay/yongmo/YongmoOpening";
import useYongmoPublication from "../../../components/common/weplay/yongmo/useYongmoPublication";
import { YongmoCover } from "../../../components/common/weplay/yongmo/YongmoArt";
import { YONGMO_HELP } from "../../../components/common/weplay/yongmo/yongmoHelp";
import WeplayRanking from "../../../components/common/weplay/WeplayRanking";
import "../../../components/common/weplay/yongmo/yongmo.css";
import "./YutManagement.css";
import "./YongmoManagement.css";

/** Where a kept line was written. */
const TALK_KIND: Record<YongmoTalkLog["lines"][number]["kind"], string> = {
  den: "귓속말",
  day: "낮 채팅",
  plea: "변론",
  ghost: "저승",
};
const TALK_RESULT: Record<string, string> = {
  village: "마을 승",
  bandits: "도적 승",
  traitor: "배신자 승",
};
/** A seat as a teacher reads it: class and number with the name played under. */
const talkSeat = (log: YongmoTalkLog, seat: number) => {
  const entry = log.seats[seat];
  if (!entry) return `${seat + 1}번 자리`;
  if (entry.bot) return `허수아비 ${entry.name}`;
  const label = entry.label
    ? `${entry.classLabel ? `${entry.classLabel} ` : ""}${entry.label}`
    : entry.name;
  return entry.label && !entry.label.endsWith(entry.name)
    ? `${label}(${entry.name})`
    : label;
};
const talkTime = (ms: number) =>
  new Date(ms).toLocaleString("ko-KR", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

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
// 0: to the end of the game; otherwise the last night a physician may tend themself.
const untilLabel = (night: number) =>
  night ? `${yongmoDayName(night)} 밤` : "끝까지";
const sameRules = (a: YongmoTableRules, b: YongmoTableRules) =>
  a.guardSelf === b.guardSelf && a.guardSelfUntil === b.guardSelfUntil;
// WIS rewards as typed: digits only, checked against the server's limits. The
// week's are steps of ranks, as in the other games' weekly rewards.
const WIN_MAX = 10_000;
const WEEKLY_MAX = 100_000;
const RANK_MAX = 50;
type TierDraft = { throughRank: string; wis: string };
type RewardDraft = { win: string; enabled: boolean; tiers: TierDraft[] };
const rewardDraft = (rewards: YongmoRewards): RewardDraft => ({
  win: String(rewards.win),
  enabled: rewards.weekly.enabled,
  tiers: rewards.weekly.tiers.map((tier) => ({
    throughRank: String(tier.throughRank),
    wis: String(tier.wis),
  })),
});
const amountOf = (value: string, max: number) =>
  /^\d{1,6}$/.test(value) && Number(value) <= max ? Number(value) : null;
// Each step ends past the one before, by the 50th.
const tiersOf = (tiers: TierDraft[]) => {
  const read = tiers.map((tier) => ({
    throughRank: amountOf(tier.throughRank, RANK_MAX),
    wis: amountOf(tier.wis, WEEKLY_MAX),
  }));
  return read.every(
    (tier, index) =>
      tier.throughRank !== null &&
      tier.wis !== null &&
      tier.throughRank > (read[index - 1]?.throughRank ?? 0),
  )
    ? (read as YongmoRewards["weekly"]["tiers"])
    : null;
};
const rewardsOf = (draft: RewardDraft): YongmoRewards | null => {
  const win = amountOf(draft.win, WIN_MAX);
  const tiers = tiersOf(draft.tiers);
  return win === null ||
    !tiers ||
    (draft.enabled && !tiers.some((tier) => tier.wis > 0))
    ? null
    : { win, weekly: { enabled: draft.enabled, tiers } };
};
const storedRewards = (value?: YongmoRewards): YongmoRewards | null =>
  value &&
  Number.isSafeInteger(value.win) &&
  typeof value.weekly?.enabled === "boolean" &&
  Array.isArray(value.weekly.tiers) &&
  value.weekly.tiers.every(
    (tier) =>
      Number.isSafeInteger(tier?.throughRank) &&
      Number.isSafeInteger(tier?.wis),
  )
    ? {
        win: value.win,
        weekly: {
          enabled: value.weekly.enabled,
          tiers: value.weekly.tiers.map(({ throughRank, wis }) => ({
            throughRank,
            wis,
          })),
        },
      }
    : null;
const sameRewards = (a: YongmoRewards, b: YongmoRewards) =>
  JSON.stringify(a) === JSON.stringify(b);
const digits = (value: string) => value.replace(/\D/g, "").slice(0, 6);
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

  // The semester's pace, table rules and WIS rewards, read once when this screen opens.
  const [pace, setPace] = useState<{
    scope: string;
    value: YongmoPace | null;
    rules: YongmoTableRules | null;
    rewards: YongmoRewards | null;
    error: string;
  }>({ scope: "", value: null, rules: null, rewards: null, error: "" });
  const [draftPace, setDraftPace] = useState<YongmoPace | null>(null);
  const [draftRules, setDraftRules] = useState<YongmoTableRules | null>(null);
  const [draftRewards, setDraftRewards] = useState<RewardDraft | null>(null);
  const storedPace = pace.scope === publication.scope ? pace : null;
  const paceDirty =
    !!storedPace?.value && !!draftPace && draftPace !== storedPace.value;
  const rulesDirty =
    !!storedPace?.rules &&
    !!draftRules &&
    !sameRules(draftRules, storedPace.rules);
  const shownRules = draftRules || storedPace?.rules || null;
  // Typed amounts count only once this semester's stored ones have arrived.
  const shownRewards = storedPace?.rewards ? draftRewards : null;
  const typedRewards = shownRewards ? rewardsOf(shownRewards) : null;
  const rewardsInvalid = !!shownRewards && !typedRewards;
  const rewardsProblem =
    !shownRewards || typedRewards
      ? ""
      : amountOf(shownRewards.win, WIN_MAX) === null
        ? "승리 보상은 0~10,000위스로 적어 주세요."
        : !tiersOf(shownRewards.tiers)
          ? "순위는 1~50위 오름차순, 보상은 0~100,000위스로 적어 주세요."
          : "매주 지급할 위스를 입력해 주세요.";
  const lastRank = shownRewards?.tiers.length
    ? (amountOf(shownRewards.tiers.at(-1)!.throughRank, RANK_MAX) ?? RANK_MAX)
    : 0;
  const setTiers = (change: (tiers: TierDraft[]) => TierDraft[]) =>
    setDraftRewards((value) =>
      value ? { ...value, tiers: change(value.tiers) } : value,
    );
  const setTier = (index: number, change: Partial<TierDraft>) =>
    setTiers((tiers) =>
      tiers.map((tier, at) => (at === index ? { ...tier, ...change } : tier)),
    );
  const rewardsDirty =
    !!storedPace?.rewards &&
    !!shownRewards &&
    (!typedRewards || !sameRewards(typedRewards, storedPace.rewards));
  const dirty = publicationDirty || paceDirty || rulesDirty || rewardsDirty;
  const loadPace = useCallback(async () => {
    if (!config) return;
    const scope = scopeRef.current;
    setPace({ scope, value: null, rules: null, rewards: null, error: "" });
    try {
      const answer = await withWeplayRequestTimeout(
        commandYongmoRoom(config, { action: "settings" }),
      );
      if (scopeRef.current !== scope) return;
      const rules = yongmoTableRules(answer.rules);
      const rewards = storedRewards(answer.rewards);
      setPace({
        scope,
        value: answer.pace || "normal",
        rules,
        rewards,
        error: "",
      });
      setDraftPace(answer.pace || "normal");
      setDraftRules(rules);
      setDraftRewards(rewards ? rewardDraft(rewards) : null);
    } catch (failure) {
      if (scopeRef.current === scope)
        setPace({
          scope,
          value: null,
          rules: null,
          rewards: null,
          error: yongmoErrorMessage(failure),
        });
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
    if (!canWrite || !config || !dirty || rewardsInvalid || savingRef.current)
      return;
    const scope = publication.scope;
    const desired = draft;
    const desiredPace = draftPace;
    const desiredRules = draftRules;
    const desiredRewards = typedRewards;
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
          setPace((value) => ({
            ...value,
            scope,
            value: answer.pace || desiredPace,
            error: "",
          }));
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
      if (rulesDirty && desiredRules) {
        try {
          const answer = await withWeplayRequestTimeout(
            commandYongmoRoom(config, { action: "rules", ...desiredRules }),
          );
          if (scopeRef.current !== scope) return;
          const rules = yongmoTableRules(answer.rules);
          setPace((value) => ({ ...value, scope, rules, error: "" }));
          setDraftRules(rules);
          showToast({
            title: "의관 자힐 설정을 저장했습니다.",
            tone: "success",
          });
        } catch (failure) {
          if (scopeRef.current === scope)
            showToast({
              tone: "error",
              title: "의관 자힐 설정 저장 실패",
              message: yongmoErrorMessage(failure),
            });
        }
      }
      if (rewardsDirty && desiredRewards) {
        try {
          const answer = await withWeplayRequestTimeout(
            commandYongmoRoom(config, { action: "rewards", ...desiredRewards }),
          );
          if (scopeRef.current !== scope) return;
          const rewards = storedRewards(answer.rewards) || desiredRewards;
          setPace((value) => ({ ...value, scope, rewards, error: "" }));
          setDraftRewards(rewardDraft(rewards));
          showToast({ title: "위스 보상을 저장했습니다.", tone: "success" });
        } catch (failure) {
          if (scopeRef.current === scope)
            showToast({
              tone: "error",
              title: "위스 보상 저장 실패",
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

  // Rooms are read only when the teacher opens the monitor or refreshes it.
  // The popup belongs to the semester (and mode) it was opened in: another
  // closes it in the same render, before any read for the new one.
  const monitorKey = `${publication.scope}|${preview ? "preview" : "manage"}`;
  const [monitorAt, setMonitorAt] = useState("");
  const monitorOpen = monitorAt === monitorKey;
  const monitorRef = useRef<HTMLDialogElement>(null);
  const [rooms, setRooms] = useState<{
    scope: string;
    list: YongmoManagedRoom[] | null;
    error: string;
  }>({ scope: "", list: null, error: "" });
  // What players wrote in the semester's games, read with the rooms.
  const [talk, setTalk] = useState<{
    scope: string;
    list: YongmoTalkLog[] | null;
    error: string;
  }>({ scope: "", list: null, error: "" });
  const talkShown =
    talk.scope === publication.scope
      ? talk
      : { scope: publication.scope, list: null, error: "" };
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
  const talkLoading = useRef(false);
  const loadTalk = useCallback(async () => {
    if (!config || talkLoading.current) return;
    const scope = scopeRef.current;
    talkLoading.current = true;
    try {
      const answer = await withWeplayRequestTimeout(
        commandYongmoRoom(config, { action: "talk" }),
      );
      if (scopeRef.current === scope)
        setTalk({ scope, list: answer.talk || [], error: "" });
    } catch (failure) {
      if (scopeRef.current === scope)
        setTalk((value) => ({
          scope,
          list: value.scope === scope ? value.list : null,
          error: yongmoErrorMessage(failure),
        }));
    } finally {
      talkLoading.current = false;
    }
  }, [config?.year, config?.semester]);
  const refreshMonitor = useCallback(() => {
    void loadRooms();
    void loadTalk();
  }, [loadRooms, loadTalk]);
  useEffect(() => {
    if (monitorOpen && canRead && !preview) refreshMonitor();
  }, [monitorOpen, canRead, preview, refreshMonitor]);
  useEffect(() => {
    if (!monitorOpen) setPendingClose("");
  }, [monitorOpen]);
  // The monitor is a modal popup over the page, as in 윷놀이's management.
  useEffect(() => {
    if (!monitorOpen) return;
    const dialog = monitorRef.current;
    if (!dialog) return;
    const opener = document.activeElement as HTMLElement | null;
    const releaseScrollLock = acquirePageScrollLock();
    dialog.showModal();
    return () => {
      dialog.close();
      releaseScrollLock();
      opener?.focus();
    };
  }, [monitorOpen]);
  const closeMonitor = () => setMonitorAt("");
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
        <div className="weplay-heading-title">
          <h1 tabIndex={-1}>용모파기</h1>
          <InfoHelp label="용모파기 놀이 방법" sections={YONGMO_HELP} />
        </div>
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
                      disabled={!dirty || rewardsInvalid || saving}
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
              <div className="yongmo-management-pace">
                <span
                  className="yongmo-management-pace-label"
                  id="yongmo-guard-label"
                >
                  의관 자힐
                  <InfoHelp
                    label="의관 자힐 안내"
                    sections={[
                      {
                        text: "의관이 밤에 자기 자신을 지킬 수 있는지와 그 기한입니다. 도적은 첫째 밤부터 습격하고 의관도 첫째 밤부터 지킵니다. 여럿이 하기에서 새로 시작하는 판부터 적용되고, 혼자 하기는 늘 끝까지 허용입니다. 다른 사람은 같은 사람을 여러 밤 잇달아 지킬 수 있습니다.",
                      },
                    ]}
                  />
                </span>
                <div
                  className="yongmo-management-pace-options"
                  role="group"
                  aria-labelledby="yongmo-guard-label"
                >
                  {[true, false].map((allowed) => (
                    <button
                      key={String(allowed)}
                      type="button"
                      aria-pressed={shownRules?.guardSelf === allowed}
                      disabled={!canWrite || saving || !shownRules}
                      onClick={() =>
                        setDraftRules((value) =>
                          yongmoTableRules({
                            ...(value || storedPace?.rules),
                            guardSelf: allowed,
                          }),
                        )
                      }
                    >
                      {allowed ? "허용" : "금지"}
                    </button>
                  ))}
                </div>
                <div
                  className="yongmo-management-pace-options yongmo-management-until"
                  role="group"
                  aria-labelledby="yongmo-guard-until-label"
                >
                  <span id="yongmo-guard-until-label">기한</span>
                  {YONGMO_GUARD_SELF_UNTIL.map((night) => (
                    <button
                      key={night}
                      type="button"
                      aria-pressed={
                        !!shownRules?.guardSelf &&
                        shownRules.guardSelfUntil === night
                      }
                      disabled={!canWrite || saving || !shownRules?.guardSelf}
                      onClick={() =>
                        setDraftRules((value) =>
                          yongmoTableRules({
                            ...(value || storedPace?.rules),
                            guardSelfUntil: night,
                          }),
                        )
                      }
                    >
                      {untilLabel(night)}
                    </button>
                  ))}
                </div>
              </div>
              <div className="yongmo-management-pace">
                <span className="yongmo-management-pace-label">
                  승리 보상
                  <InfoHelp
                    label="승리 보상 안내"
                    sections={[
                      {
                        text: "여럿이 하기에서 이긴 편 학생에게 각자 주는 위스입니다. 판이 끝날 때까지 남은 학생만 받고, 교사와 허수아비는 받지 않습니다. 학생마다 하루(한국 시간 0시 기준) 5판까지만 받습니다. 새로 시작하는 판부터 적용되며 0이면 주지 않습니다.",
                      },
                    ]}
                  />
                </span>
                <span className="yongmo-management-reward">
                  <input
                    aria-label="승리 보상 위스"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={shownRewards?.win ?? ""}
                    aria-invalid={
                      !!shownRewards &&
                      amountOf(shownRewards.win, WIN_MAX) === null
                    }
                    disabled={!canWrite || saving || !shownRewards}
                    onChange={(event) => {
                      const win = digits(event.target.value);
                      setDraftRewards((value) =>
                        value ? { ...value, win } : value,
                      );
                    }}
                  />
                  위스
                </span>
              </div>
              <div className="yongmo-management-pace">
                <span
                  className="yongmo-management-pace-label"
                  id="yongmo-reward-week-label"
                >
                  주간 랭킹 보상
                  <InfoHelp
                    label="주간 보상 안내"
                    sections={[
                      {
                        text: "월요일부터 일요일까지 한 주가 끝나면 그 주 방 대전 랭킹(이긴 판이 진 판보다 많은 학생) 순위대로 주는 위스입니다. 구간마다 앞 구간 다음 순위부터 적은 순위까지 같은 위스를 주며 50위까지 정할 수 있습니다. 정산할 때의 설정으로 주고, 중지하면 그 주에는 주지 않습니다.",
                      },
                    ]}
                  />
                </span>
                <div
                  className="yongmo-management-pace-options"
                  role="group"
                  aria-label="매주 지급"
                >
                  {[true, false].map((on) => (
                    <button
                      key={String(on)}
                      type="button"
                      aria-pressed={shownRewards?.enabled === on}
                      disabled={!canWrite || saving || !shownRewards}
                      onClick={() =>
                        setDraftRewards((value) =>
                          value ? { ...value, enabled: on } : value,
                        )
                      }
                    >
                      {on ? "사용" : "중지"}
                    </button>
                  ))}
                </div>
                {shownRewards && (
                  <div
                    className="yongmo-management-tiers"
                    role="group"
                    aria-labelledby="yongmo-reward-week-label"
                  >
                    {shownRewards.tiers.map((tier, index) => {
                      // The last rank read before this step (a blank one is skipped).
                      const after = shownRewards.tiers
                        .slice(0, index)
                        .reduce(
                          (last, earlier) =>
                            amountOf(earlier.throughRank, RANK_MAX) ?? last,
                          0,
                        );
                      const rank = amountOf(tier.throughRank, RANK_MAX);
                      return (
                        <div className="yongmo-management-tier" key={index}>
                          <span className="yongmo-management-reward">
                            {after + 1}위부터
                            <input
                              className="is-rank"
                              type="text"
                              inputMode="numeric"
                              autoComplete="off"
                              aria-label={`${index + 1}구간 마지막 순위`}
                              value={tier.throughRank}
                              aria-invalid={rank === null || rank <= after}
                              disabled={!canWrite || saving}
                              onChange={(event) =>
                                setTier(index, {
                                  throughRank: digits(event.target.value).slice(
                                    0,
                                    2,
                                  ),
                                })
                              }
                            />
                            위까지
                            <input
                              type="text"
                              inputMode="numeric"
                              autoComplete="off"
                              aria-label={`${index + 1}구간 지급 위스`}
                              value={tier.wis}
                              aria-invalid={
                                amountOf(tier.wis, WEEKLY_MAX) === null
                              }
                              disabled={!canWrite || saving}
                              onChange={(event) =>
                                setTier(index, {
                                  wis: digits(event.target.value),
                                })
                              }
                            />
                            위스씩
                          </span>
                          <button
                            type="button"
                            aria-label={`${index + 1}구간 삭제`}
                            disabled={!canWrite || saving}
                            onClick={() =>
                              setTiers((tiers) =>
                                tiers.filter((_, at) => at !== index),
                              )
                            }
                          >
                            삭제
                          </button>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      disabled={!canWrite || saving || lastRank >= RANK_MAX}
                      onClick={() =>
                        setTiers((tiers) => [
                          ...tiers,
                          { throughRank: String(lastRank + 1), wis: "0" },
                        ])
                      }
                    >
                      보상 구간 추가
                    </button>
                  </div>
                )}
              </div>
              {rewardsProblem && (
                <p className="yut-management-field-error" role="alert">
                  {rewardsProblem}
                </p>
              )}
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
                <WeplayRanking
                  gameId="yongmo-pagi"
                  portal="teacher"
                  variant="page"
                  className="yut-management-button"
                />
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
                <button
                  className="yut-management-button"
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={monitorOpen}
                  onClick={() => setMonitorAt(monitorKey)}
                >
                  플레이 모니터링
                </button>
              </div>
            </section>
          </div>
          {monitorOpen && (
            <dialog
              ref={monitorRef}
              className="yut-management-monitor"
              aria-labelledby="yongmo-monitor-title"
              onKeyDown={(event) => {
                if (event.key !== "Tab" || event.defaultPrevented) return;
                // Focus goes round inside the popup.
                const controls = Array.from(
                  event.currentTarget.querySelectorAll<HTMLElement>(
                    "button, [href], input, select, textarea, [tabindex]",
                  ),
                ).filter(
                  (element) =>
                    element.tabIndex >= 0 &&
                    !element.matches(":disabled") &&
                    element.getClientRects().length > 0,
                );
                const first = controls[0];
                const last = controls[controls.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                  event.preventDefault();
                  last?.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                  event.preventDefault();
                  first?.focus();
                }
              }}
              onCancel={(event) => {
                event.preventDefault();
                closeMonitor();
              }}
              onClick={(event) => {
                if (event.target !== event.currentTarget) return;
                const bounds = event.currentTarget.getBoundingClientRect();
                if (
                  event.clientX < bounds.left ||
                  event.clientX > bounds.right ||
                  event.clientY < bounds.top ||
                  event.clientY > bounds.bottom
                )
                  closeMonitor();
              }}
            >
              <div className="yut-management-monitor-header yut-management-row">
                <div className="yut-management-monitor-heading">
                  <h2 id="yongmo-monitor-title">방 현황</h2>
                  <span className="yut-management-muted" role="status">
                    {monitor.list ? `열린 방 ${monitor.list.length}` : ""}
                  </span>
                </div>
                <div className="yut-management-actions">
                  <RefreshButton
                    onClick={refreshMonitor}
                    label="방 현황 새로고침"
                  />
                  <button
                    type="button"
                    className="yut-management-button"
                    autoFocus
                    onClick={closeMonitor}
                  >
                    모니터링 닫기
                  </button>
                </div>
              </div>
              <div className="yut-management-monitor-body">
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
                <section
                  className="yongmo-management-talk"
                  aria-labelledby="yongmo-talk-title"
                >
                  <h3 id="yongmo-talk-title">지난 판 채팅 기록</h3>
                  <p className="yut-management-muted">
                    방에서 쓴 글(낮 채팅·변론·귓속말·저승 이야기)은 판이
                    끝나거나 방을 닫을 때 이번 학기 동안 보관됩니다. 최근
                    30판까지 보입니다. 학생 화면에는 기록된다는 알림이 맨 먼저
                    나옵니다.
                  </p>
                  {talkShown.error && (
                    <p className="yut-management-error" role="alert">
                      {talkShown.error}
                    </p>
                  )}
                  {!talkShown.list ? (
                    !talkShown.error && <InlineLoading />
                  ) : talkShown.list.length === 0 ? (
                    <p>아직 남은 기록이 없습니다.</p>
                  ) : (
                    <ul className="yongmo-management-talk-list">
                      {talkShown.list.map((log) => (
                        <li
                          className="ws-surface"
                          key={`${log.roomId}_${log.round}`}
                        >
                          <details>
                            <summary>
                              <b>{talkTime(log.endedAtMs)}</b>
                              <span>{log.size}명</span>
                              <span>
                                {log.ended
                                  ? TALK_RESULT[log.winner] || "끝남"
                                  : "중간에 닫힘"}
                              </span>
                              <span>{log.lines.length}줄</span>
                              <span className="yongmo-management-members">
                                {log.seats
                                  .filter((seat) => !seat.bot)
                                  .map((seat) => seat.name)
                                  .join(", ")}
                              </span>
                            </summary>
                            <ol>
                              {log.lines.map((line, index) => (
                                <li key={index}>
                                  <i>{TALK_KIND[line.kind]}</i>
                                  <small>
                                    {yongmoDayName(line.day)}{" "}
                                    {line.kind === "den" ? "밤" : "날"}
                                  </small>
                                  <b>{talkSeat(log, line.seat)}</b>
                                  <span>{line.text}</span>
                                </li>
                              ))}
                            </ol>
                          </details>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </dialog>
          )}
        </>
      )}
    </PortalWorkspace>
  );
}
