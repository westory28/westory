import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { useAppToast } from "../../../../components/common/AppToastProvider";
import { sanitizeRichHtml } from "../../../../lib/sanitizeRichHtml";
import LessonAnswerFeedback from "../../../../components/common/LessonAnswerFeedback";
import LessonFootnoteDialog from "../../../../components/common/LessonFootnoteDialog";
import {
  InlineLoading,
  LoadingOverlay,
} from "../../../../components/common/LoadingState";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";
import { useAuth } from "../../../../contexts/AuthContext";
import { notifyPointsUpdated } from "../../../../lib/appEvents";
import { db } from "../../../../lib/firebase";
import {
  getLessonFootnoteUsageEntries,
  getLessonFootnoteUsageMap,
  getLessonContentSections,
  normalizeLessonData,
  sanitizeLessonFootnoteAnchorKey,
  type LessonData,
  type LessonFootnote,
} from "../../../../lib/lessonData";
import { normalizeWorksheetExamHighlights } from "../../../../lib/lessonWorksheet";
import {
  buildLessonAnswerSnapshot,
  getLessonAnswerStatus as getInputStatus,
} from "../../../../lib/lessonProgressAnswers";
import { claimPointActivityReward } from "../../../../lib/points";
import {
  isLessonRewardSettled,
  markLessonRewardSettled,
} from "../../../../lib/lessonRewardStatus";
import {
  saveLessonAnswers,
  recordLessonCorePointFind,
  claimLessonCorePointReward,
} from "../../../../lib/learningCommands";
import { emitSessionActivity } from "../../../../lib/sessionActivity";
import { isSemesterArchive } from "../../../../lib/semesterArchive";
import { getSemesterCollectionPath } from "../../../../lib/semesterScope";
import {
  readStudentLesson,
  readStudentLessonProgressCatalog,
} from "../../../../lib/studentLessonReadCache";
import { lazyWithRetry } from "../../../../lib/lazyWithRetry";
import {
  getGongsinQuestionUrl,
  useGongsinAvailability,
} from "../../../../lib/gongsinmoongo";
import "../lessonImageProtection.css";

const LessonWorksheetStage = lazyWithRetry(
  () => import("../../../../components/common/LessonWorksheetStage"),
  "student-lesson-worksheet-stage",
);

type AnswerStatus = "" | "correct" | "wrong";
type SaveCompletionPopupState = {
  title: string;
  message: string;
  detail?: string;
} | null;
type CorePointOverviewState = {
  loaded: boolean;
  totalCount: number;
  foundCount: number;
};

interface LessonContentProps {
  unitId: string | null;
  fallbackTitle?: string | null;
  lessonOverride?: LessonData | null;
  disablePersistence?: boolean;
  fullscreenPreview?: boolean;
  onClosePreview?: () => void;
  allowHiddenAccess?: boolean;
  /** Embedded review keeps answer saving, without loading whole-semester rewards. */
  reviewPopup?: boolean;
  onDraftStateChange?: (dirty: boolean, saving: boolean) => void;
  initialWorksheetPage?: number;
}

const EMPTY_BLANK_LABEL = "빈칸";
const LESSON_CORE_POINTS_REWARD_LABEL = "500위스";
const LESSON_REWARD_MIN_VIEW_MS = 30000;
const EMPTY_CORE_POINT_OVERVIEW: CorePointOverviewState = {
  loaded: false,
  totalCount: 0,
  foundCount: 0,
};
const applyInputStatus = (input: HTMLInputElement, status: AnswerStatus) => {
  input.classList.toggle("correct", status === "correct");
  input.classList.toggle("wrong", status === "wrong");
  if (status) {
    input.setAttribute("aria-invalid", String(status === "wrong"));
    input.title = status === "correct" ? "정답" : "오답";
  } else {
    input.removeAttribute("aria-invalid");
    input.removeAttribute("title");
  }
};
const getInlineBlankWidth = (answer: string) =>
  Math.min(220, Math.max(76, answer.length * 14 + 24));
const getInlineBlankFontSize = (width: number, textLength: number) =>
  Math.max(11, Math.min(19, (width - 12) / (Math.max(1, textLength) * 0.92)));
const preventLessonImageExport = (
  event: React.SyntheticEvent<HTMLDivElement>,
) => {
  const target = event.target;
  if (
    target instanceof Element &&
    (target.closest("img") || target.closest("a")?.querySelector("img"))
  ) {
    event.preventDefault();
  }
};
const LessonContent: React.FC<LessonContentProps> = ({
  unitId,
  fallbackTitle,
  lessonOverride = null,
  disablePersistence = false,
  fullscreenPreview = false,
  onClosePreview,
  allowHiddenAccess = false,
  reviewPopup = false,
  onDraftStateChange,
  initialWorksheetPage,
}) => {
  const { config, currentUser } = useAuth();
  const gongsinAvailability = useGongsinAvailability(
    !disablePersistence && !allowHiddenAccess && !fullscreenPreview,
  );
  const { showToast } = useAppToast();
  const normalizedLessonOverride = useMemo(
    () => (lessonOverride ? normalizeLessonData(lessonOverride) : null),
    [lessonOverride],
  );
  const [lesson, setLesson] = useState<LessonData | null>(
    normalizedLessonOverride,
  );
  const safeBodyHtml = useMemo(
    () =>
      sanitizeRichHtml(lesson ? getLessonContentSections(lesson).bodyHtml : ""),
    [lesson],
  );
  const worksheetAnswersById = useMemo(
    () =>
      new Map(
        (lesson ? getLessonContentSections(lesson).worksheet.blanks : []).map(
          (blank) => [
            blank.id,
            [blank.answer, ...(blank.alternativeAnswers || [])],
          ],
        ),
      ),
    [lesson],
  );
  const getAcceptedInputAnswers = (input: HTMLInputElement) =>
    (input.dataset.blankId &&
      worksheetAnswersById.get(input.dataset.blankId)) ||
    input.dataset.answer ||
    "";
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [lessonLoadRetry, setLessonLoadRetry] = useState(0);
  const [reviewZoomHost, setReviewZoomHost] = useState<HTMLDivElement | null>(
    null,
  );
  const [progressLoadRetry, setProgressLoadRetry] = useState(0);
  const [progressLoading, setProgressLoading] = useState(false);
  const [progressLoadError, setProgressLoadError] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [studentAnswers, setStudentAnswers] = useState<
    Record<string, { value?: string; status?: AnswerStatus }>
  >({});
  const [answerFeedback, setAnswerFeedback] = useState<{
    anchor: HTMLInputElement;
    correct: boolean;
    sequence: number;
  } | null>(null);
  const answerFeedbackSequenceRef = useRef(0);
  const composingInputsRef = useRef(new Set<HTMLInputElement>());
  const deferredBlurInputsRef = useRef(new Set<HTMLInputElement>());
  const compositionFramesRef = useRef(new Set<number>());
  const dismissAnswerFeedback = useCallback(() => setAnswerFeedback(null), []);
  const [worksheetScreenOpen, setWorksheetScreenOpen] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [activeWorksheetPage, setActiveWorksheetPage] = useState<number | null>(
    null,
  );
  const [saveCompletionPopup, setSaveCompletionPopup] =
    useState<SaveCompletionPopupState>(null);
  const [activeFootnote, setActiveFootnote] = useState<LessonFootnote | null>(
    null,
  );
  const [footnotePanelOpen, setFootnotePanelOpen] = useState(false);
  const [activeWorksheetFootnoteAnchorId, setActiveWorksheetFootnoteAnchorId] =
    useState<string | null>(null);
  const [activeFootnoteAnchorKey, setActiveFootnoteAnchorKey] = useState("");
  const [highlightedFootnoteAnchorKey, setHighlightedFootnoteAnchorKey] =
    useState("");
  const [foundCorePointIds, setFoundCorePointIds] = useState<string[]>([]);
  const [pendingCorePointRequests, setPendingCorePointRequests] = useState(
    () => new Set<string>(),
  );
  const [corePointRewardSettled, setCorePointRewardSettled] = useState(false);
  const [corePointOverviewFailed, setCorePointOverviewFailed] = useState(false);
  const [corePointOverview, setCorePointOverview] =
    useState<CorePointOverviewState>(EMPTY_CORE_POINT_OVERVIEW);

  const contentRef = useRef<HTMLDivElement | null>(null);
  const pendingAnswerRestoreRef = useRef<{
    scope: string;
    draftVersion: number;
    answers: Record<string, { value?: string; status?: AnswerStatus }>;
  } | null>(null);
  const foundCorePointIdsRef = useRef<string[]>([]);
  const corePointOverviewRef = useRef<CorePointOverviewState>(
    EMPTY_CORE_POINT_OVERVIEW,
  );
  const footnoteTriggerElementsRef = useRef<
    Record<string, HTMLButtonElement[]>
  >({});
  const footnoteReferenceElementsRef = useRef<
    Record<string, HTMLButtonElement | null>
  >({});
  const highlightTimerRef = useRef<number | null>(null);
  const viewStartedAtRef = useRef(Date.now());
  const interactedRef = useRef(false);
  const lessonRewardTimerRef = useRef<number | null>(null);
  const answerRevisionRef = useRef<number | null>(null);
  const draftVersionRef = useRef(0);
  const savingRef = useRef(false);
  const pendingCorePointRequestsRef = useRef(new Set<string>());
  const activeScopeRef = useRef("");
  const activeScope = `${currentUser?.uid}:${config?.year}:${config?.semester}:${unitId}`;
  if (activeScopeRef.current !== activeScope) answerRevisionRef.current = null;
  activeScopeRef.current = activeScope;
  const rewardRequestKey = JSON.stringify([
    "reward",
    currentUser?.uid,
    config?.year,
    config?.semester,
  ]);
  const findRequestKey = (id: string) =>
    JSON.stringify(["find", activeScope, id]);
  const corePointRewardPending = pendingCorePointRequests.has(rewardRequestKey);
  const overviewRequestKey = JSON.stringify(["overview", activeScope]);
  const corePointOverviewPending =
    pendingCorePointRequests.has(overviewRequestKey);
  const beginCorePointRequest = (key: string) => {
    const requests = pendingCorePointRequestsRef.current;
    if (requests.has(key)) return false;
    requests.add(key);
    setPendingCorePointRequests(new Set(requests));
    return true;
  };
  const endCorePointRequest = (key: string) => {
    const requests = pendingCorePointRequestsRef.current;
    requests.delete(key);
    setPendingCorePointRequests(new Set(requests));
  };
  const canPersist = Boolean(!disablePersistence && currentUser?.uid && unitId);
  const clearLessonRewardTimer = () => {
    if (lessonRewardTimerRef.current === null) return;
    window.clearTimeout(lessonRewardTimerRef.current);
    lessonRewardTimerRef.current = null;
  };
  const claimLessonReward = async () => {
    const result = await claimPointActivityReward({
      config,
      activityType: "lesson",
      sourceId: `lesson-${unitId}`,
      sourceLabel: lesson?.title || "수업 자료 학습",
    });
    if (result.awarded || result.duplicate) {
      markLessonRewardSettled(activeScope);
    }
    const amount = result.awarded
      ? Number(result.totalAwarded || result.amount) || 0
      : 0;
    if (amount > 0) notifyPointsUpdated();
    return { amount, duplicate: result.duplicate };
  };
  // Answers saved before the minimum study time still earn the reward once the
  // student has stayed long enough; saving must never drop it silently.
  const scheduleLessonReward = (afterSave: boolean) => {
    clearLessonRewardTimer();
    const operationScope = activeScope;
    const waitMs = Math.max(
      0,
      LESSON_REWARD_MIN_VIEW_MS - (Date.now() - viewStartedAtRef.current),
    );
    lessonRewardTimerRef.current = window.setTimeout(async () => {
      lessonRewardTimerRef.current = null;
      try {
        const { amount, duplicate } = await claimLessonReward();
        if (activeScopeRef.current !== operationScope) return;
        if (amount > 0) {
          showToast({
            tone: "reward",
            title: "수업 자료 학습 완료",
            message: `+${amount}위스가 반영되었습니다.`,
          });
        } else if (afterSave && duplicate) {
          showToast({
            tone: "info",
            title: "수업 자료 저장 완료",
            message: "이미 위스를 받은 자료입니다.",
          });
        }
      } catch (pointError) {
        console.error("Failed to claim lesson point reward:", pointError);
        if (!afterSave || activeScopeRef.current !== operationScope) return;
        showToast({
          tone: "warning",
          title: "위스 반영을 확인하지 못했습니다.",
          message: "답안은 저장됐습니다. 자료를 다시 열면 위스를 확인합니다.",
        });
      }
    }, waitMs);
    return Math.ceil(waitMs / 1000);
  };
  useEffect(() => clearLessonRewardTimer, [activeScope, lesson]);
  useEffect(() => {
    onDraftStateChange?.(hasUnsavedChanges, isSaving);
  }, [hasUnsavedChanges, isSaving, onDraftStateChange]);
  const interactiveFootnoteMap = useMemo(() => {
    if (!lesson) return new Map<string, LessonFootnote>();
    const normalized = normalizeLessonData(lesson, {
      title: fallbackTitle || "",
    });
    return new Map(
      normalized.footnotes.map((footnote) => [footnote.anchorKey, footnote]),
    );
  }, [fallbackTitle, lesson]);
  const worksheetPageImagesForNav = useMemo(() => {
    if (!lesson) return [];
    const normalized = normalizeLessonData(lesson, {
      title: fallbackTitle || "",
    });
    return getLessonContentSections(normalized).worksheet.pageImages;
  }, [fallbackTitle, lesson]);
  const currentCorePointIds = useMemo(() => {
    if (!lesson) return [];
    const normalized = normalizeLessonData(lesson, {
      title: fallbackTitle || "",
    });
    return getLessonContentSections(normalized).worksheet.examHighlights.map(
      (highlight) => highlight.id,
    );
  }, [fallbackTitle, lesson]);

  useEffect(
    () => () => {
      if (highlightTimerRef.current) {
        window.clearTimeout(highlightTimerRef.current);
      }
    },
    [],
  );

  useEffect(() => {
    foundCorePointIdsRef.current = foundCorePointIds;
  }, [foundCorePointIds]);

  useEffect(() => {
    corePointOverviewRef.current = corePointOverview;
  }, [corePointOverview]);

  useEffect(() => {
    const requestedPage = worksheetPageImagesForNav.find(
      (page) => page.page === initialWorksheetPage,
    );
    setActiveWorksheetPage(
      requestedPage?.page ?? worksheetPageImagesForNav[0]?.page ?? null,
    );
  }, [worksheetPageImagesForNav, initialWorksheetPage]);

  useEffect(() => {
    setAnswerFeedback(null);
    composingInputsRef.current.clear();
    deferredBlurInputsRef.current.clear();
    return () => {
      compositionFramesRef.current.forEach(window.cancelAnimationFrame);
      compositionFramesRef.current.clear();
    };
  }, [lesson, unitId, activeWorksheetPage]);

  useEffect(() => {
    if (footnotePanelOpen || saveCompletionPopup || worksheetScreenOpen) {
      setAnswerFeedback(null);
    }
  }, [footnotePanelOpen, saveCompletionPopup, worksheetScreenOpen]);

  useEffect(() => {
    const normalized = normalizedLessonOverride;
    setLesson(normalized);
    setIsBlocked(
      Boolean(
        !allowHiddenAccess &&
        normalized &&
        normalized.isVisibleToStudents === false,
      ),
    );
    setError(false);
    setProgressLoadError(false);
    setLoading(false);
    setStudentAnswers({});
    setHasUnsavedChanges(false);
    setSaveMessage("");
    setSaveCompletionPopup(null);
    setActiveWorksheetPage(null);
    setActiveFootnote(null);
    setFootnotePanelOpen(false);
    setActiveWorksheetFootnoteAnchorId(null);
    setActiveFootnoteAnchorKey("");
    setHighlightedFootnoteAnchorKey("");
    setFoundCorePointIds([]);
    setCorePointRewardSettled(false);
    setCorePointOverviewFailed(false);
    setCorePointOverview(EMPTY_CORE_POINT_OVERVIEW);
    viewStartedAtRef.current = Date.now();
    interactedRef.current = false;
  }, [allowHiddenAccess, normalizedLessonOverride]);

  useEffect(() => {
    if (lessonOverride || !unitId) {
      if (!lessonOverride) setLesson(null);
      return;
    }

    let cancelled = false;
    const fetchLesson = async () => {
      setLoading(true);
      setError(false);
      setProgressLoadError(false);
      setIsBlocked(false);
      setActiveWorksheetPage(null);
      try {
        const lessonData = await readStudentLesson(config, unitId);
        if (cancelled) return;
        if (lessonData) {
          const data = normalizeLessonData(lessonData, {
            unitId,
            title: fallbackTitle || "",
          });
          setLesson(data);
          setIsBlocked(
            !allowHiddenAccess && data.isVisibleToStudents === false,
          );
        } else {
          setLesson(null);
        }
        setStudentAnswers({});
        setHasUnsavedChanges(false);
        setSaveMessage("");
        setSaveCompletionPopup(null);
        setActiveWorksheetPage(null);
        setActiveFootnote(null);
        setFootnotePanelOpen(false);
        setActiveWorksheetFootnoteAnchorId(null);
        setActiveFootnoteAnchorKey("");
        setHighlightedFootnoteAnchorKey("");
        setFoundCorePointIds([]);
        setCorePointRewardSettled(false);
        setCorePointOverviewFailed(false);
        setCorePointOverview(EMPTY_CORE_POINT_OVERVIEW);
        viewStartedAtRef.current = Date.now();
        interactedRef.current = false;
      } catch (fetchError) {
        if (cancelled) return;
        console.error("Error fetching lesson:", fetchError);
        setError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void fetchLesson();
    return () => {
      cancelled = true;
    };
  }, [
    allowHiddenAccess,
    config?.year,
    config?.semester,
    currentUser,
    fallbackTitle,
    lessonOverride,
    unitId,
    lessonLoadRetry,
  ]);

  const getProgressRef = () => {
    if (!canPersist || !currentUser?.uid || !unitId) return null;
    return doc(
      db,
      `${getSemesterCollectionPath(config, "lesson_progress")}/${currentUser.uid}/units/${unitId}`,
    );
  };

  const getProgressRootRef = () => {
    if (!canPersist || !currentUser?.uid) return null;
    return doc(
      db,
      `${getSemesterCollectionPath(config, "lesson_progress")}/${currentUser.uid}`,
    );
  };

  const refreshCorePointOverview = async (currentUnitFoundIds?: string[]) => {
    const operationScope = activeScope;
    if (!canPersist || !currentUser?.uid) {
      const fallbackOverview = {
        loaded: false,
        totalCount: currentCorePointIds.length,
        foundCount: foundCorePointIdsRef.current.length,
      };
      setCorePointOverview(fallbackOverview);
      return fallbackOverview;
    }

    const [visibleLessons, progressRootSnap, progressUnitsSnap] =
      await Promise.all([
        readStudentLessonProgressCatalog(config, "core-point-ids"),
        getDoc(getProgressRootRef()!),
        getDocs(
          collection(
            db,
            `${getSemesterCollectionPath(config, "lesson_progress")}/${currentUser.uid}/units`,
          ),
        ),
      ]).catch((error) => {
        if (activeScopeRef.current === operationScope)
          setCorePointOverviewFailed(true);
        throw error;
      });
    if (activeScopeRef.current !== operationScope)
      throw new Error("수업 자료가 바뀌었습니다.");

    const progressByUnitId = new Map(
      progressUnitsSnap.docs.map((item) => [
        item.id,
        item.data() as { unitId?: string; corePointFinds?: unknown },
      ]),
    );
    let totalCount = 0;
    let foundCount = 0;

    visibleLessons.forEach((item) => {
      const lessonUnitId = String(item.unitId || "").trim();
      if (!lessonUnitId) return;
      const corePointIds =
        item.corePointIds ??
        normalizeWorksheetExamHighlights(item.worksheetExamHighlights).map(
          (highlight) => highlight.id,
        );
      if (!corePointIds.length) return;

      totalCount += corePointIds.length;
      const corePointIdSet = new Set(corePointIds);
      const savedFoundIds = progressByUnitId.get(lessonUnitId)?.corePointFinds;
      const rawFoundIds =
        lessonUnitId === unitId
          ? (currentUnitFoundIds ?? [
              ...(Array.isArray(savedFoundIds) ? savedFoundIds : []),
              ...foundCorePointIdsRef.current,
            ])
          : savedFoundIds;
      const foundIds = Array.isArray(rawFoundIds)
        ? rawFoundIds
            .map((value) => String(value || "").trim())
            .filter((value) => value && corePointIdSet.has(value))
        : [];
      foundCount += new Set(foundIds).size;
    });

    const nextOverview = {
      loaded: true,
      totalCount,
      foundCount: Math.min(foundCount, totalCount),
    };
    const progressRoot = progressRootSnap.exists()
      ? (progressRootSnap.data() as { corePointRewardClaimed?: boolean })
      : null;
    setCorePointOverview(nextOverview);
    setCorePointOverviewFailed(false);
    setCorePointRewardSettled(
      (confirmed) => confirmed || Boolean(progressRoot?.corePointRewardClaimed),
    );
    return nextOverview;
  };

  const getAnswerSnapshot = (options?: { finalize?: boolean }) => {
    const finalize = Boolean(options?.finalize);
    const container = contentRef.current;
    const worksheetBlanks = lesson
      ? getLessonContentSections(
          normalizeLessonData(lesson, { title: fallbackTitle || "" }),
        ).worksheet.blanks
      : [];
    const currentWorksheetBlankIds = worksheetBlanks.map((blank) => blank.id);
    const worksheetAnswerById = new Map(
      worksheetBlanks.map((blank) => [
        blank.id,
        [blank.answer, ...(blank.alternativeAnswers || [])],
      ]),
    );
    if (!container) {
      const snapshot = buildLessonAnswerSnapshot({
        existingAnswers: studentAnswers,
        worksheetBlankIds: currentWorksheetBlankIds,
      });
      if (!finalize) return snapshot;
      return {
        ...snapshot,
        answers: Object.fromEntries(
          Object.entries(snapshot.answers).map(([key, answer]) => [
            key,
            {
              value: answer.value,
              status: worksheetAnswerById.has(key)
                ? getInputStatus(
                    answer.value,
                    worksheetAnswerById.get(key) || "",
                    {
                      treatEmptyAsWrong: true,
                    },
                  )
                : answer.status,
            },
          ]),
        ),
      };
    }
    const inputs = container.querySelectorAll(
      ".cloze-input, .worksheet-blank-input",
    ) as NodeListOf<HTMLInputElement>;
    const renderedAnswers = Array.from(inputs).map((input, index) => {
      const status: AnswerStatus = finalize
        ? getInputStatus(input.value, getAcceptedInputAnswers(input), {
            treatEmptyAsWrong: true,
          })
        : input.classList.contains("correct")
          ? "correct"
          : input.classList.contains("wrong")
            ? "wrong"
            : "";
      return {
        key: input.dataset.blankId || input.dataset.blankIndex || String(index),
        value: input.value || "",
        status,
      };
    });
    const snapshot = buildLessonAnswerSnapshot({
      existingAnswers: studentAnswers,
      renderedAnswers,
      worksheetBlankIds: currentWorksheetBlankIds,
    });
    if (!finalize) return snapshot;
    return {
      ...snapshot,
      answers: Object.fromEntries(
        Object.entries(snapshot.answers).map(([key, answer]) => [
          key,
          {
            value: answer.value,
            status: worksheetAnswerById.has(key)
              ? getInputStatus(
                  answer.value,
                  worksheetAnswerById.get(key) || "",
                  {
                    treatEmptyAsWrong: true,
                  },
                )
              : answer.status,
          },
        ]),
      ),
    };
  };

  const applyAnswerStatusesToInputs = (
    answers: Record<string, { value?: string; status?: AnswerStatus }>,
  ) => {
    const container = contentRef.current;
    if (!container) return;
    const inputs = container.querySelectorAll(
      ".cloze-input, .worksheet-blank-input",
    ) as NodeListOf<HTMLInputElement>;
    inputs.forEach((input, index) => {
      const key =
        input.dataset.blankId || input.dataset.blankIndex || String(index);
      const status = answers[key]?.status || "";
      input.value = answers[key]?.value || "";
      applyInputStatus(input, status);
    });
  };

  const saveProgressToFirestore = async () => {
    const progressRef = getProgressRef();
    if (!progressRef || !currentUser?.uid || !unitId) return;
    const answerSnapshot = getAnswerSnapshot({ finalize: true });
    if (savingRef.current || !lesson) return;
    if (answerRevisionRef.current === null) {
      showToast({
        tone: "error",
        title: "학습 기록을 확인하지 못했습니다.",
        message: "입력 내용을 보관한 뒤 자료를 다시 열어 주세요.",
      });
      return;
    }
    const operationScope = activeScope;
    const savedDraftVersion = draftVersionRef.current;
    savingRef.current = true;
    try {
      emitSessionActivity();
      setIsSaving(true);
      const saved = await saveLessonAnswers(config, {
        unitId,
        expectedSemesterRevision: Number(lesson.semesterRevision),
        expectedContentRevision: Number(lesson.contentRevision || 0),
        expectedAnswerRevision: answerRevisionRef.current,
        answers: Object.fromEntries(
          Object.entries(answerSnapshot.answers).map(([key, answer]) => [
            key,
            answer.value || "",
          ]),
        ),
      });
      if (activeScopeRef.current !== operationScope) return;
      answerRevisionRef.current = saved.answerRevision;
      if (draftVersionRef.current === savedDraftVersion) {
        setStudentAnswers(saved.answers);
        applyAnswerStatusesToInputs(saved.answers);
        setAnswerFeedback(null);
        setHasUnsavedChanges(false);
        setSaveMessage("저장됨");
      }
      const accuracyPercent =
        saved.totalCount > 0
          ? Math.round((saved.correctCount / saved.totalCount) * 100)
          : 0;
      const accuracyMessage =
        saved.totalCount > 0
          ? `정답률 ${accuracyPercent}% · 정답 ${saved.correctCount}/${saved.totalCount}`
          : "저장되었습니다.";
      let toastMessage = accuracyMessage;
      let awardedPointAmount = 0;
      if (interactedRef.current) {
        const elapsedMs = Date.now() - viewStartedAtRef.current;
        if (isLessonRewardSettled(operationScope)) {
          toastMessage = `${accuracyMessage} · 이미 위스를 받은 자료입니다.`;
        } else if (elapsedMs < LESSON_REWARD_MIN_VIEW_MS) {
          const waitSeconds = scheduleLessonReward(true);
          toastMessage = `${accuracyMessage} · 이 자료를 ${waitSeconds}초 더 학습하면 위스 지급을 확인합니다.`;
        } else {
          clearLessonRewardTimer();
          try {
            const reward = await claimLessonReward();
            if (activeScopeRef.current !== operationScope) return;
            awardedPointAmount = reward.amount;
            if (reward.amount > 0) {
              toastMessage = `${accuracyMessage} · +${reward.amount}위스`;
            } else if (reward.duplicate) {
              toastMessage = `${accuracyMessage} · 이미 위스를 받은 자료입니다.`;
            }
          } catch (pointError) {
            console.error("Failed to claim lesson point reward:", pointError);
            toastMessage =
              "답안은 저장됐지만 위스 반영을 확인하지 못했습니다. 자료를 다시 열면 위스를 확인합니다.";
          }
        }
      }
      if (activeScopeRef.current !== operationScope) return;
      setSaveCompletionPopup(null);
      showToast({
        tone: awardedPointAmount > 0 ? "success" : "info",
        title: "수업 자료 저장 완료",
        message: toastMessage,
      });
    } catch (saveError) {
      if (activeScopeRef.current !== operationScope) return;
      console.error("Failed to save lesson progress:", saveError);
      setSaveMessage("저장 실패");
      setSaveCompletionPopup(null);
      showToast({
        tone: "error",
        title: "수업 자료 저장에 실패했습니다.",
        message:
          saveError instanceof Error
            ? saveError.message
            : "입력 내용을 보관한 뒤 다시 시도해 주세요.",
      });
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  const handleSaveAction = () => {
    if (!isSaving && hasUnsavedChanges) {
      void saveProgressToFirestore();
    }
  };

  const applyHierarchySpacing = (html: string) =>
    html.replace(/<p([^>]*)>([\s\S]*?)<\/p>/gi, (full, attrs, inner) => {
      const text = String(inner)
        .replace(/<[^>]+>/g, "")
        .replace(/&nbsp;|&#160;/g, " ")
        .trim();
      let levelClass = "";
      if (/^\d+\.\s/.test(text)) levelClass = "lesson-level-1";
      else if (/^\d+\)\s/.test(text)) levelClass = "lesson-level-2";
      else if (/^[\u2460-\u2473]\s*/.test(text)) levelClass = "lesson-level-3";
      else if (
        /^[\u2022\u00b7\u25aa\u25e6-]\s/.test(text) ||
        /^\u2192\s*/.test(text)
      )
        levelClass = "lesson-level-4";
      if (!levelClass) return full;
      const classMatch = String(attrs).match(/\bclass=(['"])(.*?)\1/i);
      if (!classMatch) return `<p${attrs} class="${levelClass}">${inner}</p>`;
      const merged = new Set(
        `${classMatch[2]} ${levelClass}`.split(/\s+/).filter(Boolean),
      );
      return `<p${String(attrs).replace(classMatch[0], `class=${classMatch[1]}${Array.from(merged).join(" ")}${classMatch[1]}`)}>${inner}</p>`;
    });

  const escapeHtmlText = (value: string) =>
    String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const escapeHtmlAttribute = (value: string) =>
    escapeHtmlText(value).replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  const renderContent = (
    html: string,
    footnoteNumberMap: Map<string, number>,
    footnoteMap: Map<string, LessonFootnote>,
  ) => {
    let blankIndex = 0;
    return applyHierarchySpacing(html).replace(
      /\[(.*?)\]/g,
      (_match, rawAnswer) => {
        const token = String(rawAnswer || "").trim();
        if (token.startsWith("fn:")) {
          const anchorKey = sanitizeLessonFootnoteAnchorKey(token.slice(3));
          const footnote = footnoteMap.get(anchorKey);
          if (!footnote) {
            return `<span class="lesson-footnote-missing" data-anchor-key="${escapeHtmlAttribute(anchorKey)}"></span>`;
          }
          const footnoteNumber = footnoteNumberMap.get(anchorKey) || 0;
          const label =
            footnote.label?.trim() ||
            footnote.title?.trim() ||
            `참고 ${footnoteNumber || ""}`;
          return `<button type="button" class="lesson-footnote-trigger" data-anchor-key="${escapeHtmlAttribute(anchorKey)}" aria-label="${escapeHtmlAttribute(`${label} 보기`)}"><span class="lesson-footnote-trigger__badge">${footnoteNumber || "i"}</span><span class="lesson-footnote-trigger__label">${escapeHtmlText(label)}</span></button>`;
        }
        const answer = token;
        const width = getInlineBlankWidth(answer);
        const fontSize = getInlineBlankFontSize(
          width,
          EMPTY_BLANK_LABEL.length,
        );
        const index = blankIndex++;
        return `<input type="text" class="cloze-input" data-answer="${escapeHtmlAttribute(answer)}" data-blank-index="${index}" placeholder="${escapeHtmlAttribute(EMPTY_BLANK_LABEL)}" autocomplete="off" style="width:${width}px; --blank-font-size:${fontSize}px;" />`;
      },
    );
  };

  const getBlankInput = (target: EventTarget | null) =>
    target instanceof HTMLInputElement &&
    target.matches(".cloze-input, .worksheet-blank-input")
      ? target
      : null;

  const handleLessonInput = (event: React.FormEvent<HTMLDivElement>) => {
    const target = getBlankInput(event.target);
    if (!target) return;
    applyInputStatus(target, "");
    setAnswerFeedback((current) =>
      current?.anchor === target ? null : current,
    );
    interactedRef.current = true;
    draftVersionRef.current += 1;
    setHasUnsavedChanges(true);
    setSaveMessage("저장 필요");
  };

  const checkBlurredAnswer = (target: HTMLInputElement) => {
    if (!target.isConnected || !contentRef.current?.contains(target)) return;
    const value = target.value;
    const status = getInputStatus(value, getAcceptedInputAnswers(target));
    applyInputStatus(target, status);
    if (target.dataset.blankId) {
      const blankId = target.dataset.blankId;
      setStudentAnswers((current) => ({
        ...current,
        [blankId]: { value, status },
      }));
    }
    // This is display-only feedback. Saving still sends values to the server
    // for authoritative grading and never runs from a blur event.
    setAnswerFeedback(
      status
        ? {
            anchor: target,
            correct: status === "correct",
            sequence: ++answerFeedbackSequenceRef.current,
          }
        : null,
    );
  };

  const handleLessonBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const target = getBlankInput(event.target);
    if (!target) return;
    if (composingInputsRef.current.has(target)) {
      deferredBlurInputsRef.current.add(target);
      return;
    }
    checkBlurredAnswer(target);
  };

  const handleLessonCompositionEnd = (
    event: React.CompositionEvent<HTMLDivElement>,
  ) => {
    const target = getBlankInput(event.target);
    if (!target) return;
    composingInputsRef.current.delete(target);
    if (!deferredBlurInputsRef.current.delete(target)) return;
    // The final Korean input event may follow compositionend. Grade only after
    // React has committed that value, and only if the input is still blurred.
    const frame = window.requestAnimationFrame(() => {
      compositionFramesRef.current.delete(frame);
      if (document.activeElement !== target) checkBlurredAnswer(target);
    });
    compositionFramesRef.current.add(frame);
  };

  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;
    const handleClick = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const trigger = target?.closest(
        ".lesson-footnote-trigger",
      ) as HTMLElement | null;
      if (!trigger) return;
      const anchorKey = sanitizeLessonFootnoteAnchorKey(
        trigger.dataset.anchorKey || "",
      );
      if (!anchorKey) return;
      openFootnote(anchorKey, "trigger");
    };
    container.addEventListener("click", handleClick);
    return () => container.removeEventListener("click", handleClick);
  }, [interactiveFootnoteMap]);

  useEffect(() => {
    const container = contentRef.current;
    if (!container) return;
    const triggerMap: Record<string, HTMLButtonElement[]> = {};
    const triggers = Array.from(
      container.querySelectorAll(".lesson-footnote-trigger"),
    ) as HTMLButtonElement[];
    triggers.forEach((trigger) => {
      const anchorKey = sanitizeLessonFootnoteAnchorKey(
        trigger.dataset.anchorKey || "",
      );
      if (!anchorKey) return;
      triggerMap[anchorKey] = [...(triggerMap[anchorKey] || []), trigger];
      const isActive = anchorKey === activeFootnoteAnchorKey;
      const isHighlighted = anchorKey === highlightedFootnoteAnchorKey;
      trigger.classList.toggle("is-active", isActive);
      trigger.classList.toggle("is-highlighted", isHighlighted);
    });
    footnoteTriggerElementsRef.current = triggerMap;
  }, [activeFootnoteAnchorKey, highlightedFootnoteAnchorKey, lesson]);

  useEffect(() => {
    answerRevisionRef.current = null;
    setProgressLoading(false);
    if (
      loading ||
      !canPersist ||
      !lesson ||
      (!lessonOverride && lesson.unitId !== unitId)
    )
      return;
    let cancelled = false;
    const restoreDraftVersion = draftVersionRef.current;
    const restoreProgress = async () => {
      const progressRef = getProgressRef();
      // Lazy/error recovery can commit the body after this effect starts.
      // Fetching the saved answers must not depend on an already-mounted DOM.
      if (!progressRef) return;
      setProgressLoading(true);
      try {
        const snap = await getDoc(progressRef);
        if (cancelled) return;
        setProgressLoadError(false);
        answerRevisionRef.current = snap.exists()
          ? Number(snap.data().answerRevision || 0)
          : 0;
        if (!snap.exists() || draftVersionRef.current !== restoreDraftVersion)
          return;
        const data = snap.data() as {
          answers?: Record<string, { value?: string; status?: AnswerStatus }>;
          corePointFinds?: unknown;
          completed?: boolean;
          contentRevision?: number;
        };
        const answers = data.answers || {};
        const currentCorePointIdSet = new Set(
          worksheet.examHighlights.map((highlight) => highlight.id),
        );
        const restoredCorePointIds = Array.isArray(data.corePointFinds)
          ? data.corePointFinds
              .map((value) => String(value || "").trim())
              .filter((value) => value && currentCorePointIdSet.has(value))
          : [];
        pendingAnswerRestoreRef.current = {
          scope: activeScope,
          draftVersion: restoreDraftVersion,
          answers,
        };
        setStudentAnswers(answers);
        setFoundCorePointIds(restoredCorePointIds);
        foundCorePointIdsRef.current = restoredCorePointIds;
        setHasUnsavedChanges(false);
        setSaveMessage("");
        // Recover a reward that an earlier visit saved but never received.
        if (
          !reviewPopup &&
          !isSemesterArchive &&
          data.completed === true &&
          Number(answerRevisionRef.current) >= 1 &&
          Number(data.contentRevision || 0) ===
            Number(lesson.contentRevision || 0) &&
          Object.values(answers).some((answer) => answer?.value?.trim()) &&
          !isLessonRewardSettled(activeScope)
        ) {
          scheduleLessonReward(false);
        }
      } catch (restoreError) {
        if (!cancelled) setProgressLoadError(true);
        console.error("Failed to restore lesson progress:", restoreError);
      } finally {
        if (!cancelled) setProgressLoading(false);
      }
    };
    const { bodyHtml, worksheet } = getLessonContentSections(lesson);
    if (
      (!bodyHtml &&
        !worksheet.blanks.length &&
        !worksheet.examHighlights.length) ||
      !unitId ||
      !currentUser?.uid
    )
      return;
    void restoreProgress();
    return () => {
      cancelled = true;
    };
  }, [
    canPersist,
    currentUser?.uid,
    config?.year,
    config?.semester,
    lesson,
    lessonOverride,
    loading,
    progressLoadRetry,
    unitId,
    reviewPopup,
  ]);

  useEffect(() => {
    if (
      reviewPopup ||
      !canPersist ||
      !currentUser?.uid ||
      loading ||
      !lesson ||
      (!lessonOverride && lesson.unitId !== unitId)
    ) {
      setCorePointOverview({
        loaded: false,
        totalCount: currentCorePointIds.length,
        foundCount: foundCorePointIdsRef.current.length,
      });
      return;
    }

    let cancelled = false;
    void refreshCorePointOverview()
      .then((overview) => {
        if (cancelled) return;
        corePointOverviewRef.current = overview;
      })
      .catch((overviewError) => {
        if (cancelled) return;
        console.warn("Failed to load core point overview:", overviewError);
        setCorePointOverview({
          loaded: false,
          totalCount: currentCorePointIds.length,
          foundCount: foundCorePointIdsRef.current.length,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [
    canPersist,
    config?.year,
    config?.semester,
    currentCorePointIds.length,
    currentUser?.uid,
    lesson,
    lessonOverride,
    loading,
    unitId,
    reviewPopup,
  ]);

  const handleReset = () => {
    if (!contentRef.current) return;
    if (!window.confirm("입력 내용을 모두 지울까요?")) return;
    const inputs = contentRef.current.querySelectorAll(
      ".cloze-input, .worksheet-blank-input",
    ) as NodeListOf<HTMLInputElement>;
    const nextAnswers: Record<
      string,
      { value?: string; status?: AnswerStatus }
    > = {};
    inputs.forEach((input, index) => {
      const key =
        input.dataset.blankId || input.dataset.blankIndex || String(index);
      input.value = "";
      applyInputStatus(input, "");
      nextAnswers[key] = { value: "", status: "" };
    });
    if (lesson) {
      getLessonContentSections(
        normalizeLessonData(lesson, { title: fallbackTitle || "" }),
      ).worksheet.blanks.forEach((blank) => {
        nextAnswers[blank.id] = { value: "", status: "" };
      });
    }
    setStudentAnswers(nextAnswers);
    setAnswerFeedback(null);
    draftVersionRef.current += 1;
    setHasUnsavedChanges(true);
    setSaveMessage("저장 필요");
    setSaveCompletionPopup(null);
  };

  const handleWorksheetAnswerChange = (
    blankId: string,
    value: string,
    _answer: string,
  ) => {
    setStudentAnswers((prev) => ({
      ...prev,
      [blankId]: { value, status: "" },
    }));
    interactedRef.current = true;
    draftVersionRef.current += 1;
    setHasUnsavedChanges(true);
    setSaveMessage("저장 필요");
    setSaveCompletionPopup(null);
  };

  if (!unitId && !lessonOverride)
    return (
      <div className="flex h-full flex-col items-center justify-center py-32 text-center animate-fadeIn">
        <div className="mb-4 text-6xl">📚</div>
        <h2 className="text-xl font-bold text-gray-700">
          학습할 단원을 선택해 주세요.
        </h2>
      </div>
    );
  if (loading)
    return (
      <InlineLoading
        className="min-h-[18rem] items-center"
        message="수업 자료를 불러오는 중입니다."
        showWarning
      />
    );
  if (error || !lesson)
    return (
      <div className="flex h-full flex-col items-center justify-center py-32 text-center animate-fadeIn">
        <div className="mb-4 text-6xl text-gray-200">📄</div>
        <h2 className="text-xl font-bold text-gray-500">
          수업 자료를 찾을 수 없습니다.
        </h2>
        {error && (
          <button
            type="button"
            className="mt-4 min-h-11 rounded-lg border px-4"
            onClick={() => setLessonLoadRetry((value) => value + 1)}
          >
            다시 불러오기
          </button>
        )}
      </div>
    );
  if (isBlocked)
    return (
      <div className="flex h-full flex-col items-center justify-center py-32 text-center animate-fadeIn">
        <div className="mb-4 text-6xl text-amber-400">🔒</div>
        <h2 className="text-xl font-bold text-gray-700">
          아직 학생에게 공개되지 않았습니다.
        </h2>
      </div>
    );

  const normalizedLesson = normalizeLessonData(lesson, {
    title: fallbackTitle || "",
  });
  const { bodyHtml, footnotes, worksheet } =
    getLessonContentSections(normalizedLesson);
  const footnoteUsageEntries = getLessonFootnoteUsageEntries(
    bodyHtml,
    footnotes,
  );
  const footnoteUsageMap = getLessonFootnoteUsageMap(bodyHtml, footnotes);
  const linkedFootnotes = footnoteUsageEntries.map((usage) => usage.footnote);
  const footnoteMap = new Map(
    footnotes.map((footnote) => [footnote.anchorKey, footnote]),
  );
  const footnoteByIdMap = new Map(
    footnotes.map((footnote) => [footnote.id, footnote]),
  );
  const footnoteNumberMap = new Map(
    linkedFootnotes.map((footnote, index) => [footnote.anchorKey, index + 1]),
  );
  const activeFootnoteBadgeLabel =
    activeFootnote && footnoteNumberMap.get(activeFootnote.anchorKey)
      ? `#${footnoteNumberMap.get(activeFootnote.anchorKey)}`
      : null;
  const embedUrl = normalizedLesson.videoUrl
    ? normalizedLesson.videoUrl.match(
        /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/,
      ) && RegExp.$2.length === 11
      ? `https://www.youtube.com/embed/${RegExp.$2}`
      : null
    : null;
  const resolvedWorksheetPage =
    activeWorksheetPage ?? worksheet.pageImages[0]?.page ?? null;
  const activeWorksheetPageIndex =
    resolvedWorksheetPage == null
      ? -1
      : worksheet.pageImages.findIndex(
          (pageImage) => pageImage.page === resolvedWorksheetPage,
        );
  const hasWorksheetPageControls =
    worksheet.pageImages.length > 1 && activeWorksheetPageIndex >= 0;
  const handleWorksheetPageChange = (direction: -1 | 1) => {
    if (!hasWorksheetPageControls) return;
    const nextPage = worksheet.pageImages[activeWorksheetPageIndex + direction];
    if (!nextPage) return;
    setActiveWorksheetPage(nextPage.page);
  };

  const focusReferenceCard = (anchorKey: string) => {
    window.requestAnimationFrame(() => {
      footnoteReferenceElementsRef.current[anchorKey]?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    });
  };

  const focusTrigger = (anchorKey: string) => {
    window.requestAnimationFrame(() => {
      const trigger = footnoteTriggerElementsRef.current[anchorKey]?.[0];
      trigger?.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "nearest",
      });
    });
  };

  const pulseFootnote = (anchorKey: string) => {
    setHighlightedFootnoteAnchorKey(anchorKey);
    if (highlightTimerRef.current) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedFootnoteAnchorKey("");
    }, 1800);
  };

  const openFootnote = (anchorKey: string, source: "trigger" | "reference") => {
    const footnote = interactiveFootnoteMap.get(anchorKey);
    if (!footnote) return;
    setActiveFootnote(footnote);
    setActiveFootnoteAnchorKey(anchorKey);
    setActiveWorksheetFootnoteAnchorId(null);
    setFootnotePanelOpen(true);
    pulseFootnote(anchorKey);
    if (source === "trigger") {
      focusReferenceCard(anchorKey);
      return;
    }
    focusTrigger(anchorKey);
  };

  const openWorksheetFootnoteAnchor = (anchorId: string) => {
    const anchor = worksheet.footnoteAnchors.find(
      (item) => item.id === anchorId,
    );
    if (!anchor) return;
    const footnote = footnoteByIdMap.get(anchor.footnoteId);
    if (!footnote) return;
    setActiveFootnote(footnote);
    setActiveWorksheetFootnoteAnchorId(anchorId);
    setActiveFootnoteAnchorKey(footnote.anchorKey || "");
    setFootnotePanelOpen(true);
    if (footnote.anchorKey) {
      pulseFootnote(footnote.anchorKey);
    }
  };

  const claimCorePointCompletionReward = async (
    nextFoundIds: string[],
    overview?: CorePointOverviewState,
  ) => {
    if (
      !canPersist ||
      !currentUser?.uid ||
      corePointRewardSettled ||
      !beginCorePointRequest(rewardRequestKey)
    )
      return;

    const operationScope = activeScope;
    try {
      const latestOverview =
        overview?.loaded === true
          ? overview
          : await refreshCorePointOverview(nextFoundIds);
      const remainingCount = Math.max(
        0,
        latestOverview.totalCount - latestOverview.foundCount,
      );
      if (latestOverview.totalCount <= 0 || remainingCount > 0) {
        showToast({
          tone: "info",
          title: "핵심포인트 진행 중",
          message:
            remainingCount > 0
              ? `전체 수업자료에서 남은 핵심포인트 ${remainingCount}개`
              : "아직 찾을 수 있는 핵심포인트가 없습니다.",
        });
        return;
      }

      const pointResult = await claimLessonCorePointReward(config);
      if (activeScopeRef.current !== operationScope) return;
      const totalAwarded = Number(
        pointResult.totalAwarded || pointResult.amount || 0,
      );
      if (pointResult.awarded && totalAwarded > 0) {
        notifyPointsUpdated();
        showToast({
          tone: "reward",
          title: "핵심포인트 완주",
          message: `+${totalAwarded}위스가 반영되었습니다.`,
        });
        setCorePointRewardSettled(true);
      } else if (pointResult.duplicate) {
        showToast({
          tone: "info",
          title: "핵심포인트 완주",
          message:
            pointResult.blockedMessage ||
            "핵심포인트 완주 보상은 이미 반영되었습니다.",
        });
        setCorePointRewardSettled(true);
      } else {
        showToast({
          tone: "warning",
          title: "위스를 받지 못했습니다.",
          message:
            pointResult.blockedMessage || "수령 버튼을 다시 눌러 주세요.",
        });
      }
    } catch (pointError) {
      if (activeScopeRef.current !== operationScope) return;
      console.error("Failed to claim core point reward:", pointError);
      showToast({
        tone: "warning",
        title: "위스를 받지 못했습니다.",
        message:
          pointError instanceof Error && pointError.message
            ? pointError.message
            : "수령 버튼을 다시 눌러 주세요.",
      });
    } finally {
      endCorePointRequest(rewardRequestKey);
    }
  };

  const handleFindCorePoint = async (highlightId: string) => {
    if (reviewPopup) return false;
    const operationScope = activeScope;
    const currentIdSet = new Set(currentCorePointIds);
    if (
      !currentIdSet.has(highlightId) ||
      foundCorePointIdsRef.current.includes(highlightId)
    )
      return false;
    let alreadyRecorded = false;
    if (canPersist && unitId) {
      const pendingKey = findRequestKey(highlightId);
      if (!beginCorePointRequest(pendingKey)) return false;
      try {
        const response = await recordLessonCorePointFind(
          config,
          unitId,
          highlightId,
        );
        alreadyRecorded = response.result.duplicate;
      } catch (error) {
        if (activeScopeRef.current === operationScope)
          showToast({
            tone: "error",
            title: "핵심포인트를 저장하지 못했습니다.",
            message:
              error instanceof Error ? error.message : "다시 눌러 주세요.",
          });
        return false;
      } finally {
        endCorePointRequest(pendingKey);
      }
      if (activeScopeRef.current !== operationScope) return false;
    }
    const previousFoundIds = foundCorePointIdsRef.current.filter((id) =>
      currentIdSet.has(id),
    );
    const nextFoundSet = new Set(previousFoundIds);
    if (nextFoundSet.has(highlightId)) return false;
    nextFoundSet.add(highlightId);
    const nextFoundIds = currentCorePointIds.filter((id) =>
      nextFoundSet.has(id),
    );
    foundCorePointIdsRef.current = nextFoundIds;
    setFoundCorePointIds(nextFoundIds);

    const foundDelta = Math.max(
      0,
      nextFoundIds.length - previousFoundIds.length,
    );
    const currentOverview = corePointOverviewRef.current;
    const nextTotalCount = currentOverview.loaded
      ? Math.max(currentOverview.totalCount, currentCorePointIds.length)
      : Math.max(currentCorePointIds.length, nextFoundIds.length);
    const nextOverview: CorePointOverviewState = currentOverview.loaded
      ? {
          ...currentOverview,
          totalCount: nextTotalCount,
          foundCount: Math.min(
            nextTotalCount,
            currentOverview.foundCount + foundDelta,
          ),
        }
      : {
          loaded: false,
          totalCount: nextTotalCount,
          foundCount: nextFoundIds.length,
        };
    corePointOverviewRef.current = nextOverview;
    setCorePointOverview(nextOverview);

    if (alreadyRecorded) {
      void refreshCorePointOverview(nextFoundIds).catch((overviewError) => {
        console.warn("Failed to refresh core point overview:", overviewError);
      });
      return false;
    }

    const remainingCount = Math.max(
      0,
      nextOverview.totalCount - nextOverview.foundCount,
    );

    if (remainingCount > 0) {
      showToast({
        tone: "reward",
        title: "핵심포인트 발견",
        message: nextOverview.loaded
          ? `전체 수업자료에서 남은 핵심포인트 ${remainingCount}개`
          : "전체 핵심포인트 진행률을 확인하고 있습니다.",
      });
      if (!nextOverview.loaded && canPersist) {
        void refreshCorePointOverview(nextFoundIds).catch((overviewError) => {
          console.warn("Failed to refresh core point overview:", overviewError);
        });
      }
      return true;
    }

    if (!nextOverview.loaded) {
      showToast({
        tone: "reward",
        title: "핵심포인트 발견",
        message: "전체 핵심포인트 진행률을 확인하고 있습니다.",
      });
      if (canPersist) {
        void refreshCorePointOverview(nextFoundIds)
          .then((overview) => {
            if (
              overview.loaded &&
              overview.totalCount > 0 &&
              overview.foundCount >= overview.totalCount
            ) {
              showToast({
                tone: "reward",
                title: "핵심포인트를 모두 찾았습니다.",
                message: `빛나는 핵심포인트 버튼을 눌러 ${LESSON_CORE_POINTS_REWARD_LABEL}를 받으세요.`,
              });
            }
          })
          .catch((overviewError) => {
            console.warn(
              "Failed to refresh core point overview:",
              overviewError,
            );
          });
      }
      return true;
    }

    showToast({
      tone: "reward",
      title: "핵심포인트를 모두 찾았습니다.",
      message: canPersist
        ? `빛나는 핵심포인트 버튼을 눌러 ${LESSON_CORE_POINTS_REWARD_LABEL}를 받으세요.`
        : "완료했습니다.",
    });
    return true;
  };

  const floatingSaveButtonLabel = isSaving
    ? "저장 중..."
    : hasUnsavedChanges
      ? "저장 가능"
      : saveMessage === "저장됨"
        ? "저장됨"
        : "저장";
  const displayedCorePointTotalCount = corePointOverview.loaded
    ? corePointOverview.totalCount
    : currentCorePointIds.length;
  const displayedCorePointFoundCount = corePointOverview.loaded
    ? corePointOverview.foundCount
    : foundCorePointIds.length;
  const showFloatingCorePointStatus =
    !reviewPopup && displayedCorePointTotalCount > 0;
  const isCorePointCompletionReady =
    corePointOverview.loaded &&
    displayedCorePointTotalCount > 0 &&
    displayedCorePointFoundCount >= displayedCorePointTotalCount;
  const corePointRewardReady =
    isCorePointCompletionReady && !corePointRewardSettled;
  const retryCorePointOverview = async () => {
    if (!beginCorePointRequest(overviewRequestKey)) return;
    const operationScope = activeScope;
    try {
      await refreshCorePointOverview();
    } catch {
      if (activeScopeRef.current === operationScope)
        showToast({
          tone: "warning",
          title: "핵심포인트를 확인하지 못했습니다.",
          message: "다시 확인해 주세요.",
        });
    } finally {
      endCorePointRequest(overviewRequestKey);
    }
  };
  const handleCorePointRewardClaim = () => {
    if (!corePointRewardReady || corePointRewardPending) return;
    void claimCorePointCompletionReward(
      foundCorePointIdsRef.current,
      corePointOverviewRef.current,
    );
  };
  const floatingCorePointStatusContent = (
    <>
      <span className="lesson-core-point-floating-status__label">
        <i className="fas fa-bolt" aria-hidden="true"></i>
        핵심포인트
      </span>
      <strong>
        {displayedCorePointFoundCount}/{displayedCorePointTotalCount}
      </strong>
      {(corePointRewardPending || corePointRewardReady) && (
        <span className="lesson-core-point-floating-status__meta">
          {corePointRewardPending
            ? "반영 중"
            : `${LESSON_CORE_POINTS_REWARD_LABEL} 받기`}
        </span>
      )}
    </>
  );
  const floatingCorePointRewardContent = (
    <>
      <span className="lesson-core-point-floating-status__reward-icon">
        <i className="fas fa-bolt" aria-hidden="true"></i>
      </span>
      <strong className="lesson-core-point-floating-status__reward">
        {corePointRewardPending
          ? "반영 중"
          : `${LESSON_CORE_POINTS_REWARD_LABEL} 받기`}
      </strong>
    </>
  );
  const showSaveControls = canPersist && !progressLoadError;
  const floatingSaveControls = showSaveControls ? (
    <div
      data-lesson-save-controls="true"
      className={
        reviewPopup
          ? "lesson-review-content__actions"
          : fullscreenPreview
            ? "pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,0px)+0.75rem)] right-[calc(env(safe-area-inset-right,0px)+0.75rem)] z-[70] flex justify-end"
            : "pointer-events-none fixed bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] right-[calc(env(safe-area-inset-right,0px)+1rem)] z-[70] flex justify-end sm:bottom-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] sm:right-[calc(env(safe-area-inset-right,0px)+1.5rem)]"
      }
    >
      <div
        className={
          reviewPopup
            ? "lesson-review-content__action-items"
            : "pointer-events-auto flex w-[11.75rem] flex-col gap-2 rounded-[1.35rem] border border-blue-100 bg-white/95 p-2 shadow-[0_18px_42px_rgba(37,99,235,0.18)] backdrop-blur-xl"
        }
      >
        {hasWorksheetPageControls && (
          <div
            className={
              reviewPopup
                ? "lesson-review-content__pages"
                : "grid grid-cols-[2.25rem_minmax(0,1fr)_2.25rem] items-center gap-1 rounded-full bg-blue-50/80 p-1"
            }
          >
            <button
              type="button"
              onClick={() => handleWorksheetPageChange(-1)}
              disabled={activeWorksheetPageIndex === 0}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
              aria-label="이전 페이지"
            >
              <span className="text-base font-black leading-none">&lt;</span>
            </button>
            <div className="min-w-0 text-center text-xs font-black leading-tight text-slate-700">
              페이지 {activeWorksheetPageIndex + 1} /{" "}
              {worksheet.pageImages.length}
            </div>
            <button
              type="button"
              onClick={() => handleWorksheetPageChange(1)}
              disabled={
                activeWorksheetPageIndex === worksheet.pageImages.length - 1
              }
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-35"
              aria-label="다음 페이지"
            >
              <span className="text-base font-black leading-none">&gt;</span>
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={handleSaveAction}
          disabled={isSaving || !hasUnsavedChanges}
          data-session-action="true"
          className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-4 ${
            isSaving
              ? "bg-blue-600 text-white focus-visible:ring-blue-100"
              : hasUnsavedChanges
                ? "bg-blue-600 text-white hover:bg-blue-700 focus-visible:ring-blue-100"
                : saveMessage === "저장됨"
                  ? "cursor-default bg-blue-50 text-blue-700 focus-visible:ring-blue-100"
                  : "cursor-not-allowed bg-slate-100 text-slate-400 focus-visible:ring-slate-100"
          }`}
          aria-label={floatingSaveButtonLabel}
        >
          <i
            className={`fas ${
              isSaving
                ? "fa-spinner fa-spin"
                : hasUnsavedChanges
                  ? "fa-floppy-disk"
                  : "fa-check"
            } text-sm`}
          ></i>
          <span>{floatingSaveButtonLabel}</span>
        </button>
        {showFloatingCorePointStatus && (
          <>
            {corePointRewardReady || corePointRewardPending ? (
              <button
                type="button"
                className={`lesson-core-point-floating-status lesson-core-point-floating-status--reward ${
                  corePointRewardReady && !corePointRewardPending
                    ? "is-claimable"
                    : ""
                } ${corePointRewardPending ? "is-pending" : ""}`}
                onClick={handleCorePointRewardClaim}
                disabled={corePointRewardPending}
                aria-busy={corePointRewardPending}
                aria-label={
                  corePointRewardPending
                    ? "핵심포인트 보상 반영 중"
                    : `핵심포인트 완주 보상 ${LESSON_CORE_POINTS_REWARD_LABEL} 받기`
                }
              >
                {floatingCorePointRewardContent}
              </button>
            ) : corePointOverviewFailed ? (
              <button
                type="button"
                className="lesson-core-point-floating-status"
                onClick={() => void retryCorePointOverview()}
                disabled={corePointOverviewPending}
                aria-busy={corePointOverviewPending}
                aria-label="핵심포인트 다시 확인"
              >
                {floatingCorePointStatusContent}
                <span className="lesson-core-point-floating-status__meta">
                  {corePointOverviewPending ? "확인 중" : "다시 확인"}
                </span>
              </button>
            ) : (
              <div
                className="lesson-core-point-floating-status"
                role="status"
                aria-live="polite"
              >
                {floatingCorePointStatusContent}
              </div>
            )}
          </>
        )}
        <button
          type="button"
          onClick={handleReset}
          disabled={isSaving}
          className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-full bg-blue-50 px-4 text-sm font-bold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <i className="fas fa-rotate-left text-xs"></i>
          <span>초기화</span>
        </button>
      </div>
    </div>
  ) : null;

  const lessonVideo = embedUrl ? (
    <div
      className="relative mb-6 h-0 overflow-hidden rounded-2xl bg-black shadow-md"
      style={{ paddingBottom: "56.25%" }}
    >
      <iframe
        className="absolute left-0 top-0 h-full w-full"
        src={embedUrl}
        frameBorder="0"
        allowFullScreen
        title="Lesson Video"
      />
    </div>
  ) : null;

  const content = (
    <div
      data-lesson-image-protection={!disablePersistence || undefined}
      onContextMenuCapture={
        disablePersistence ? undefined : preventLessonImageExport
      }
      onDragStartCapture={
        disablePersistence ? undefined : preventLessonImageExport
      }
      className={
        reviewPopup
          ? "lesson-review-content relative w-full min-w-0"
          : fullscreenPreview
            ? `relative mx-auto w-full max-w-[min(100vw-1.5rem,1600px)] animate-fadeIn ${canPersist ? "pb-36" : ""}`
            : `relative w-full min-w-0 animate-fadeIn ${canPersist ? "pb-36" : ""}`
      }
    >
      {!reviewPopup && floatingSaveControls}
      {isSaving && <LoadingOverlay />}
      <div
        className={
          reviewPopup
            ? "lesson-review-content__main"
            : fullscreenPreview
              ? "rounded-[28px] border border-white/70 bg-white/95 p-4 shadow-[0_24px_60px_rgba(15,23,42,0.08)] backdrop-blur md:p-5"
              : disablePersistence
                ? "p-4 md:p-6"
                : "ws-flat-section mb-6"
        }
      >
        <div className="ws-page-header">
          <h1 className="min-w-0 flex-1 text-2xl font-extrabold leading-tight text-slate-900 md:text-3xl">
            {normalizedLesson.title || fallbackTitle || "제목 없음"}
          </h1>
          {gongsinAvailability.enabled && unitId && (
            <Link
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50"
              to={getGongsinQuestionUrl({
                kind: "lesson",
                unitId,
                ...(resolvedWorksheetPage
                  ? { page: resolvedWorksheetPage }
                  : {}),
              })}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="이 자료 질문하기 (새 탭)"
            >
              이 자료 질문하기 ↗
            </Link>
          )}
          {fullscreenPreview && onClosePreview && (
            <button
              type="button"
              onClick={onClosePreview}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <i className="fas fa-times text-xs"></i>닫기
            </button>
          )}
        </div>

        {!reviewPopup && lessonVideo}
        {reviewPopup && !!worksheet.pageImages.length && (
          <div
            ref={setReviewZoomHost}
            className="lesson-review-content__toolbar"
          />
        )}

        {progressLoadError && (
          <div role="alert" className="py-4 text-red-700">
            저장된 학습지 입력을 불러오지 못했습니다.
            <button
              type="button"
              className="ml-2 min-h-11 rounded-lg border px-4"
              disabled={progressLoading}
              onClick={() => setProgressLoadRetry((value) => value + 1)}
            >
              다시 불러오기
            </button>
          </div>
        )}
        <div
          ref={(container) => {
            contentRef.current = container;
            const pending = pendingAnswerRestoreRef.current;
            if (!container || !pending) return;
            pendingAnswerRestoreRef.current = null;
            // Restore inline inputs after commit, without replacing newer typing.
            if (
              pending.scope === activeScopeRef.current &&
              pending.draftVersion === draftVersionRef.current
            )
              applyAnswerStatusesToInputs(pending.answers);
          }}
          hidden={progressLoadError}
          className={
            reviewPopup
              ? "lesson-review-content__scroll space-y-6"
              : "space-y-6"
          }
          onInput={handleLessonInput}
          onBlur={handleLessonBlur}
          onFocus={(event) => {
            const target = getBlankInput(event.target);
            if (!target) return;
            deferredBlurInputsRef.current.delete(target);
            setAnswerFeedback((current) =>
              current?.anchor === target ? null : current,
            );
          }}
          onCompositionStart={(event) => {
            const target = getBlankInput(event.target);
            if (target) composingInputsRef.current.add(target);
          }}
          onCompositionEnd={handleLessonCompositionEnd}
        >
          {reviewPopup && lessonVideo}
          {!!worksheet.pageImages.length && (
            <React.Suspense fallback={<InlineLoading />}>
              <LessonWorksheetStage
                pageImages={worksheet.pageImages}
                blanks={worksheet.blanks}
                examHighlights={worksheet.examHighlights}
                textRegions={worksheet.textRegions}
                footnoteAnchors={worksheet.footnoteAnchors}
                selectedFootnoteAnchorId={activeWorksheetFootnoteAnchorId}
                foundCorePointIds={foundCorePointIds}
                pendingCorePointIds={currentCorePointIds.filter((id) =>
                  pendingCorePointRequests.has(findRequestKey(id)),
                )}
                corePointRewardPending={corePointRewardPending}
                hideCorePointStatus
                footnoteTitles={Object.fromEntries(
                  footnotes.map((footnote) => [
                    footnote.id,
                    footnote.title || footnote.label || "각주",
                  ]),
                )}
                onActivateFootnoteAnchor={openWorksheetFootnoteAnchor}
                onFindCorePoint={handleFindCorePoint}
                mode="student-solve"
                studentCurrentPage={resolvedWorksheetPage}
                onStudentCurrentPageChange={setActiveWorksheetPage}
                hideStudentPageNavigator={canPersist}
                studentScrollContainerRef={reviewPopup ? contentRef : undefined}
                studentZoomControlsHost={
                  reviewPopup ? reviewZoomHost : undefined
                }
                studentAnswers={studentAnswers}
                onStudentAnswerChange={handleWorksheetAnswerChange}
                annotationEnabled={false}
                showPageLabel={false}
              />
            </React.Suspense>
          )}

          {!!bodyHtml && (
            <section
              className="note-content prose prose-blue max-w-none rounded-3xl border border-slate-200 bg-white p-6 leading-loose text-slate-700 shadow-sm md:p-10"
              dangerouslySetInnerHTML={{
                __html: renderContent(
                  safeBodyHtml,
                  footnoteNumberMap,
                  footnoteMap,
                ),
              }}
            />
          )}
          {!!linkedFootnotes.length && (
            <section className="rounded-3xl border border-slate-200 bg-slate-50/80 p-6 shadow-sm">
              <div className="text-xs font-bold uppercase tracking-[0.22em] text-slate-400">
                References
              </div>
              <div className="mt-3 space-y-3">
                {linkedFootnotes.map((footnote) => (
                  <button
                    key={footnote.id}
                    type="button"
                    ref={(element) => {
                      footnoteReferenceElementsRef.current[footnote.anchorKey] =
                        element;
                    }}
                    onClick={() =>
                      openFootnote(footnote.anchorKey, "reference")
                    }
                    className={`block w-full rounded-2xl border px-4 py-4 text-left transition hover:shadow-sm ${
                      activeFootnoteAnchorKey === footnote.anchorKey
                        ? "border-blue-300 bg-blue-50 shadow-sm"
                        : highlightedFootnoteAnchorKey === footnote.anchorKey
                          ? "border-amber-300 bg-amber-50"
                          : "border-slate-200 bg-white hover:border-blue-300"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-bold ${
                          activeFootnoteAnchorKey === footnote.anchorKey
                            ? "bg-blue-600 text-white"
                            : "bg-blue-50 text-blue-700"
                        }`}
                      >
                        {footnoteNumberMap.get(footnote.anchorKey)}
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-800">
                          {footnote.title ||
                            footnote.label ||
                            (footnoteNumberMap.get(footnote.anchorKey)
                              ? `각주 ${footnoteNumberMap.get(footnote.anchorKey)}`
                              : "각주")}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">
                          눌러서 참고자료 보기
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        {answerFeedback &&
          !footnotePanelOpen &&
          !saveCompletionPopup &&
          !worksheetScreenOpen && (
            <LessonAnswerFeedback
              key={answerFeedback.sequence}
              anchor={answerFeedback.anchor}
              correct={answerFeedback.correct}
              onComplete={dismissAnswerFeedback}
            />
          )}

        {saveCompletionPopup && (
          <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="lesson-save-completion-title"
              className="w-full max-w-sm rounded-[28px] border border-slate-200 bg-white p-6 shadow-[0_28px_80px_rgba(15,23,42,0.2)]"
            >
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <i className="fas fa-check text-lg"></i>
              </div>
              <h2
                id="lesson-save-completion-title"
                className="mt-4 text-center text-lg font-bold text-slate-900"
              >
                {saveCompletionPopup.title}
              </h2>
              <p className="mt-2 text-center text-sm leading-6 text-slate-600">
                {saveCompletionPopup.message}
              </p>
              {saveCompletionPopup.detail && (
                <p className="mt-1 text-center text-xs leading-5 text-slate-500">
                  {saveCompletionPopup.detail}
                </p>
              )}
              <button
                type="button"
                onClick={() => setSaveCompletionPopup(null)}
                className="mt-5 inline-flex w-full items-center justify-center rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700"
              >
                확인
              </button>
            </div>
          </div>
        )}

        <LessonFootnoteDialog
          open={footnotePanelOpen}
          footnote={activeFootnote}
          badgeLabel={activeFootnoteBadgeLabel}
          onClose={() => {
            setFootnotePanelOpen(false);
            setActiveWorksheetFootnoteAnchorId(null);
          }}
        />

        {worksheetScreenOpen && !fullscreenPreview && (
          <div className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-sm">
            <div className="h-full overflow-y-auto">
              <LessonContent
                unitId={unitId}
                fallbackTitle={fallbackTitle}
                lessonOverride={normalizedLesson}
                disablePersistence={disablePersistence}
                fullscreenPreview
                onClosePreview={() => setWorksheetScreenOpen(false)}
                allowHiddenAccess={allowHiddenAccess}
              />
            </div>
          </div>
        )}
      </div>

      {reviewPopup && floatingSaveControls}
      <style>{`
                .cloze-input { border: none; border-bottom: 2px solid #334155; text-align: center; font-weight: 700; color: #2563eb; background: transparent; padding: 0 4px; margin: 0 4px; transition: all 0.2s ease; font-size: var(--blank-font-size, 1rem); line-height: 1.2; }
                .cloze-input::placeholder, .worksheet-blank-input::placeholder { color: #94a3b8; opacity: 1; }
                .cloze-input:focus { outline: none; border-bottom-color: #2563eb; background-color: #eff6ff; }
                .cloze-input.correct { border-bottom-color: var(--ws-primary, #2563eb); color: var(--ws-primary, #2563eb); background-color: white; }
                .cloze-input.wrong { border-bottom-color: var(--ws-warning-text, #dc2626); color: var(--ws-warning-text, #dc2626); background-color: white; }
                .worksheet-blank-input { border-radius: 0; }
                .worksheet-blank-input:focus { box-shadow: inset 0 0 0 2px rgba(37, 99, 235, 0.2); }
                .note-content h1 { margin-top: 1em; margin-bottom: 0.5em; color: #111827; font-size: 1.5em; font-weight: 700; }
                .note-content h2 { margin-top: 1em; margin-bottom: 0.5em; border-left: 4px solid #2563eb; padding-left: 10px; color: #374151; font-size: 1.25em; font-weight: 700; }
                .note-content p { margin-bottom: 1em; white-space: pre-wrap; }
                .note-content p.lesson-level-1 { padding-left: 0.75rem; text-indent: -0.75rem; }
                 .note-content p.lesson-level-2 { padding-left: 2rem; text-indent: -1.2rem; }
                 .note-content p.lesson-level-3 { padding-left: 3.4rem; text-indent: -1.2rem; }
                 .note-content p.lesson-level-4 { padding-left: 4.8rem; text-indent: -1.2rem; }
                 .note-content img { margin: 10px 0; max-width: 100%; border-radius: 8px; }
                 .lesson-footnote-trigger { display: inline-flex; align-items: center; gap: 0.4rem; margin: 0 0.2rem; border: 1px solid #bfdbfe; background: #eff6ff; color: #1d4ed8; padding: 0.1rem 0.5rem; border-radius: 999px; font-size: 0.82rem; font-weight: 700; vertical-align: baseline; transition: transform 0.18s ease, box-shadow 0.18s ease, background-color 0.18s ease, border-color 0.18s ease; }
                 .lesson-footnote-trigger:hover { transform: translateY(-1px); box-shadow: 0 8px 18px rgba(37, 99, 235, 0.16); }
                 .lesson-footnote-trigger.is-active { border-color: #2563eb; background: #dbeafe; color: #1d4ed8; box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.14); }
                 .lesson-footnote-trigger.is-highlighted { border-color: #f59e0b; background: #fef3c7; color: #92400e; }
                 .lesson-footnote-trigger__badge { display: inline-flex; align-items: center; justify-content: center; min-width: 1.3rem; height: 1.3rem; border-radius: 999px; background: #2563eb; color: white; font-size: 0.72rem; }
                 .lesson-footnote-trigger.is-highlighted .lesson-footnote-trigger__badge { background: #f59e0b; }
                 .lesson-footnote-trigger__label { line-height: 1.2; }
                 .lesson-footnote-missing { display: none; }
             `}</style>
    </div>
  );

  return fullscreenPreview ? (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(219,234,254,0.9),_rgba(241,245,249,0.96)_38%,_rgba(226,232,240,1)_100%)] p-2 md:p-4">
      {content}
    </div>
  ) : (
    content
  );
};

export default LessonContent;
