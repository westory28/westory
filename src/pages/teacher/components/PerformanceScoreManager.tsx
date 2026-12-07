import NumericInput from "../../../components/common/NumericInput";
import RefreshButton from "../../../components/common/RefreshButton";
import { invalidateWrittenExamAnalysisCache } from "../../../lib/writtenExamAnalysisCache";
import InfoHelp from "../../../components/common/InfoHelp";
import { readScoreWorkbookRows } from "../../../lib/scoreWorkbookReader";
import { readWrittenExamScoreWorkbooks } from "../../../lib/writtenExamScoreWorkbooks";
import { isSemesterArchive } from "../../../lib/semesterArchive";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "./performance-score-list.css";
import "./written-score-upload.css";
import "../../../components/common/portalPage.css";
import { useSearchParams } from "react-router-dom";
import {
  collection,
  collectionGroup,
  deleteField,
  doc,
  type DocumentData,
  type DocumentReference,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  type WithFieldValue,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  InlineLoading,
  LoadingOverlay,
} from "../../../components/common/LoadingState";
import ExamOmrCard, {
  ExamOmrAnswerStrip,
} from "../../../components/common/ExamOmrCard";
import {
  getExamOmrCorrectState,
  type ExamOmrQuestionResult,
} from "../../../components/common/examOmr";
import { useAppDialog } from "../../../components/common/AppDialogProvider";
import { useAppToast } from "../../../components/common/AppToastProvider";
import { useAuth } from "../../../contexts/AuthContext";
import { db, getHttpsCallable } from "../../../lib/firebase";
import { callStudentDataService } from "../../../lib/studentProfileCommands";
import {
  getSemesterCollectionPath,
  getYearSemester,
} from "../../../lib/semesterScope";
import {
  PERFORMANCE_SCORE_ROSTERS_COLLECTION,
  PERFORMANCE_SCORE_CONFIRMATIONS_COLLECTION,
  PERFORMANCE_SCORE_ANSWER_SHEET_REQUESTS_COLLECTION,
  DEFAULT_PERFORMANCE_SCORE_WARNING_TEXT,
  PERFORMANCE_SCORE_OBJECTIONS_COLLECTION,
  PERFORMANCE_SCORE_KIND,
  PERFORMANCE_SCORE_WARNING_MAX_LENGTH,
  PERFORMANCE_SCORE_USER_COLLECTION,
  WRITTEN_EXAM_SCORE_KIND,
  WRITTEN_EXAM_SECTION_ESSAY,
  WRITTEN_EXAM_SECTION_OBJECTIVE,
  applyPerformanceScoreConfirmation,
  buildStudentLookupKey,
  buildStudentNameLookupKey,
  formatPerformanceScore,
  getPerformanceScorePercent,
  getLatestPerformanceScoreSignatureRecord,
  hasEnteredPerformanceScore,
  loadPerformanceScoreSettings,
  loadPerformanceScoreConfirmation,
  normalizePerformanceScoreSettings,
  normalizePerformanceScoreKind,
  normalizePerformanceScoreWarningText,
  normalizeSchoolValue,
  normalizeStudentName,
  roundScore,
  savePerformanceScoreSettings,
  sortPerformanceScoreRecords,
  type PerformanceScoreConfirmation,
  type PerformanceScoreSettings,
  type PerformanceScoreRecord,
  type PerformanceScoreRoster,
  type PerformanceScoreRosterRow,
  type PerformanceScoreItem,
  type PerformanceScoreKind,
} from "../../../lib/performanceScores";
import {
  parsePerformanceScoreWorkbook,
  splitPerformanceScoreUpload,
  type ParsedPerformanceScoreRow,
  type ParsedPerformanceScoreUpload,
} from "../../../lib/performanceScoreWorkbook";
import {
  parseWrittenExamEssayScoreWorkbook,
  parseWrittenExamFeedbackByItemKey,
} from "../../../lib/writtenExamEssayScoreWorkbook";
import { getTeacherScoreRequestQuery } from "./teacherScoreRequestQuery";
import {
  assertWrittenExamScoreAssessmentCompatible,
  getWrittenExamScoreContentKind,
  isSameWrittenExamScoreAssessment,
} from "../../../lib/writtenExamScoreIdentity";
import {
  createManagedNotifications,
  reviewPerformanceScoreObjection,
} from "../../../lib/notifications";
import {
  getPerformanceEnrollmentLabel,
  getStudentEnrollmentMovementTiming,
  isActiveRosterStudent,
  isStudentRegistrationPending,
  isStudentRosterProfile,
} from "../../../lib/studentRoster";

interface StudentProfile {
  uid: string;
  name: string;
  grade: string;
  class: string;
  number: string;
  email: string;
  movementLabel?: "전출" | "정원외";
  identityConflict?: boolean;
}

type ParsedScoreRow = ParsedPerformanceScoreRow;
type ParsedUpload = ParsedPerformanceScoreUpload;

interface PerformanceScoreManagerProps {
  scoreKind?: PerformanceScoreKind;
  navigation?: React.ReactNode;
  writtenExamMaterials?: (
    onBusyChange: (busy: boolean) => void,
  ) => React.ReactNode;
}

type WrittenExamUploadMode = "objective" | "essay";
type PreviewPageItem = number | { key: string; label: string };
type ObjectiveOmrSourceItem =
  | PerformanceScoreItem
  | PerformanceScoreRoster["items"][number];
type OmrPreviewState = {
  title: string;
  description: string;
  items: ExamOmrQuestionResult[];
};

const DEFAULT_GRADE_OPTIONS = ["1", "2", "3"];
const DEFAULT_CLASS_OPTIONS = Array.from({ length: 12 }, (_, index) =>
  String(index + 1),
);
const PREVIEW_PAGE_SIZE = 20;
const FIRESTORE_BATCH_WRITE_LIMIT = 450;
const FIRESTORE_DOCUMENT_SOFT_LIMIT_BYTES = 900 * 1024;
const FIRESTORE_ROSTER_PAYLOAD_TOO_LARGE =
  "performance-score-roster-payload-too-large";
const CLASS_SHEET_TEMPLATE_PATH =
  "templates/performance-score-class-sheet-template.xlsx";
const CLASS_SHEET_STUDENT_START_ROW = 7;
const CLASS_SHEET_STUDENT_END_ROW = 38;
const CLASS_SHEET_SUMMARY_START_ROW = 39;
const CLASS_SHEET_TEMPLATE_COLUMN_COUNT = 13;
const CLASS_SHEET_STUDENT_NAME_COLUMN = 4;
const CLASS_SHEET_STUDENT_NAME_COLUMN_WIDTH = 6.875;
const CLASS_SHEET_STUDENT_NAME_COLUMN_FALLBACK_WIDTH =
  CLASS_SHEET_STUDENT_NAME_COLUMN_WIDTH;
const CLASS_SHEET_STUDENT_NAME_COLUMN_MAX_FIT_WIDTH = 13;
const CLASS_SHEET_STUDENT_NAME_HEADER_ROW = CLASS_SHEET_STUDENT_START_ROW - 1;
const CLASS_SHEET_INTERNAL_HORIZONTAL_START_ROW = 7;
const CLASS_SHEET_INTERNAL_HORIZONTAL_START_COLUMN = 2;
const CLASS_SHEET_INTERNAL_HORIZONTAL_END_COLUMN =
  CLASS_SHEET_TEMPLATE_COLUMN_COUNT;
const CLASS_SHEET_INTERNAL_VERTICAL_START_ROW = 6;
const CLASS_SHEET_INTERNAL_VERTICAL_LEFT_COLUMN = 6;
const CLASS_SHEET_INTERNAL_VERTICAL_RIGHT_COLUMN = 7;
const CLASS_SHEET_RIGHT_SPACER_COLUMNS = [
  { column: 16, minWidth: 8 },
  { column: 15, minWidth: 12 },
  { column: 14, minWidth: 1 },
];
const CLASS_SHEET_SIGNATURE_START_COLUMN_INDEX = 10;
const CLASS_SHEET_SIGNATURE_END_COLUMN_INDEX = 13;
const CLASS_SHEET_SIGNATURE_VERTICAL_PADDING = 0;
const CLASS_SHEET_SIGNATURE_IMAGE_MAX_WIDTH = 64;
const CLASS_SHEET_SIGNATURE_IMAGE_MAX_HEIGHT = 18;
const CLASS_SHEET_SIGNATURE_CELL_HORIZONTAL_PADDING = 8;
const CLASS_SHEET_SIGNATURE_CANVAS_SCALE = 2;
const CLASS_SHEET_SIGNATURE_ALPHA_THRESHOLD = 8;
const CLASS_SHEET_SIGNATURE_COLUMN_PIXEL_WIDTH = 64;
const CLASS_SHEET_SIGNATURE_ROW_PIXEL_HEIGHT = 19;
const CLASS_SHEET_FOOTER_PAGE_FIRST_START_COLUMN = 9;
const CLASS_SHEET_FOOTER_PAGE_FIRST_END_COLUMN = 10;
const CLASS_SHEET_FOOTER_PAGE_SLASH_START_COLUMN = 11;
const CLASS_SHEET_FOOTER_PAGE_SLASH_END_COLUMN = 12;
const CLASS_SHEET_FOOTER_PAGE_LAST_START_COLUMN = 13;
const CLASS_SHEET_FOOTER_PAGE_LAST_END_COLUMN = 14;
const CLASS_SHEET_FOOTER_SCHOOL_START_COLUMN = 15;
const CLASS_SHEET_FOOTER_SCHOOL_END_COLUMN = 16;
const CLASS_SHEET_PRINT_INFO_START_COLUMN = 8;
const CLASS_SHEET_PRINT_INFO_END_COLUMN = 16;
const CLASS_SHEET_NICE_REFERENCE_STUDENT_COUNT = 32;
const CLASS_SHEET_NICE_REFERENCE_FOOTER_SPACER_HEIGHT = 152.45;
const CLASS_SHEET_STUDENT_ROW_HEIGHT = 14.1;
const CLASS_SHEET_PRINT_INFO_SPACER_ROW_HEIGHT = 6;
const CLASS_SHEET_PRINT_INFO_ROW_HEIGHT = 9;
const CLASS_SHEET_PRINT_INFO_FONT_SIZE = 7;
const CLASS_SHEET_PRINT_INFO_FONT_NAME = "바탕";
const CLASS_SHEET_PRINT_INFO_TRAILING_SPACES = "      ";
const CLASS_SHEET_TOTAL_SCORE_NUMBER_FORMAT = "#,##0.00";
const CLASS_SHEET_SCHOOL_NAME = "용신중학교";
// Use the print identifier in the teacher's approved reference workbook.
const CLASS_SHEET_PRINT_IP = "10.182.***.93";

const XLSX_MIME_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const SCORE_LIST_ALL_ROSTERS_VALUE = "__all_performance_scores__";
const SCORE_LIST_FIRST_SUMMARY_LABEL = "첫 번째 수행평가";
const SCORE_LIST_SECOND_SUMMARY_LABEL = "두 번째 수행평가";
const WRITTEN_EXAM_DEFAULT_ITEM_NAME = "논술형 점수";
const WRITTEN_EXAM_DEFAULT_SUBJECT = "역사";
const WRITTEN_EXAM_DEFAULT_MAX_SCORE = "20";

const WRITTEN_EXAM_UPLOAD_MODE_OPTIONS: Array<{
  key: WrittenExamUploadMode;
  label: string;
  shortLabel: string;
  icon: string;
  description: string;
  guideTitle: string;
  guideDescription: string;
  fileSelectLabel: string;
}> = [
  {
    key: "objective",
    label: "서답형 정오답 명렬표",
    shortLabel: "서답형",
    icon: "fa-list",
    description: "문항별 정답, 학생 마킹, 정오답이 들어 있는 엑셀입니다.",
    guideTitle: "서답형 파일 업로드",
    guideDescription:
      "OMR 판독 결과처럼 문항 번호, 정답, 배점, 학생별 마킹 결과가 들어 있는 명렬표를 선택해 주세요.",
    fileSelectLabel: "서답형 명렬표 파일 선택",
  },
  {
    key: "essay",
    label: "논술형 점수표",
    shortLabel: "논술형",
    icon: "fa-pen-to-square",
    description: "논술형 문항별 점수와 피드백을 입력한 엑셀입니다.",
    guideTitle: "논술형 파일 업로드",
    guideDescription:
      "논술형 1, 2번 문항의 하위 점수와 피드백을 입력한 점수표를 선택해 주세요.",
    fileSelectLabel: "논술형 점수표 파일 선택",
  },
];

const getWrittenExamUploadModeOption = (mode: WrittenExamUploadMode) =>
  WRITTEN_EXAM_UPLOAD_MODE_OPTIONS.find((option) => option.key === mode) ||
  WRITTEN_EXAM_UPLOAD_MODE_OPTIONS[0];

const getWrittenExamDetectedUploadLabel = (
  scoreContentKind: ParsedUpload["scoreContentKind"],
) => {
  if (scoreContentKind === "objective") return "서답형 정오답 명렬표";
  if (scoreContentKind === "essay") return "논술형 점수표";
  if (scoreContentKind === "mixed") return "서답형과 논술형이 섞인 점수표";
  return "정기시험 점수표";
};

const getWrittenExamContentKindBadgeLabel = (
  scoreContentKind: ParsedUpload["scoreContentKind"],
) => {
  if (scoreContentKind === "objective") return "서답형";
  if (scoreContentKind === "essay") return "논술형";
  if (scoreContentKind === "mixed") return "혼합";
  return "정기시험";
};

const isWrittenExamUploadModeCompatible = (
  mode: WrittenExamUploadMode,
  scoreContentKind: ParsedUpload["scoreContentKind"],
) => {
  if (mode === "objective") return scoreContentKind === "objective";
  return scoreContentKind === "essay";
};

const SCORE_MANAGER_COPY: Record<
  PerformanceScoreKind,
  {
    defaultTitle: (year: string, semester: string) => string;
    defaultSubject: string;
    pageTitle: string;
    pageDescription: string;
    scoreNameLabel: string;
    scoreKindLabel: string;
    scoreKindParticle: string;
    uploadTitle: string;
    uploadDescription: string;
    uploadSelectLabel: string;
    uploadSuccessTitle: string;
    uploadErrorContext: string;
    emptyRosterMessage: string;
    savingOverlayMessage: string;
    savingOverlayDetail: string;
    warningDescription: string;
    statsTitle: string;
    statsEmptyMessage: string;
    objectionsTitle: string;
    objectionsLoadingMessage: string;
    objectionsEmptyMessage: string;
    objectionItemHeader: string;
    answerSheetItemHeader: string;
    allScoresTitle: string;
  }
> = {
  [PERFORMANCE_SCORE_KIND]: {
    defaultTitle: (year, semester) =>
      `${year}학년도 ${semester}학기 수행평가 점수`,
    defaultSubject: "",
    pageTitle: "수행평가 점수 관리",
    pageDescription: "평가명을 선택해 학생별 점수와 평가 근거를 조회합니다.",
    scoreNameLabel: "수행평가",
    scoreKindLabel: "수행평가",
    scoreKindParticle: "를",
    uploadTitle: "수행평가 점수표 업로드",
    uploadDescription: "",
    uploadSelectLabel: "수행평가 선택",
    uploadSuccessTitle: "수행평가 명단을 인식했습니다.",
    uploadErrorContext: "엑셀 파일의 헤더와 점수 컬럼을 확인해 주세요.",
    emptyRosterMessage: "아직 저장된 수행평가 점수 명단이 없습니다.",
    savingOverlayMessage: "수행평가 점수표를 저장하는 중입니다.",
    savingOverlayDetail: "학생 점수와 학적 변동을 DB에 반영하고 있습니다.",
    warningDescription:
      "학생은 이 문구에 동의해야 내 수행평가 점수 확인, 서명, 이의 제기를 진행할 수 있습니다.",
    statsTitle: "수행평가 통계",
    statsEmptyMessage:
      "저장된 수행평가 점수표가 있으면 통계를 확인할 수 있습니다.",
    objectionsTitle: "수행평가 이의 목록",
    objectionsLoadingMessage: "수행평가 이의 목록을 불러오는 중입니다.",
    objectionsEmptyMessage: "제출된 수행평가 이의 제기가 없습니다.",
    objectionItemHeader: "수행평가 항목",
    answerSheetItemHeader: "수행평가 항목",
    allScoresTitle: "전체 수행평가 총점",
  },
  [WRITTEN_EXAM_SCORE_KIND]: {
    defaultTitle: (year, semester) =>
      `${year}학년도 ${semester}학기 정기시험 점수`,
    defaultSubject: WRITTEN_EXAM_DEFAULT_SUBJECT,
    pageTitle: "정기시험 점수 관리",
    pageDescription:
      "정기시험 점수표를 선택해 학생별 서답형 정오답, 논술형 점수와 피드백을 조회합니다.",
    scoreNameLabel: "정기시험",
    scoreKindLabel: "정기시험",
    scoreKindParticle: "을",
    uploadTitle: "정기시험 점수표 업로드",
    uploadDescription:
      "서답형과 논술형 중 하나를 먼저 선택한 뒤 엑셀 파일을 업로드합니다.",
    uploadSelectLabel: "논술형 항목명",
    uploadSuccessTitle: "정기시험 명단을 인식했습니다.",
    uploadErrorContext:
      "서답형 명렬표의 문항·정답·배점 행 또는 논술형 양식의 학년, 반, 번호, 이름, 점수, 피드백 컬럼을 확인해 주세요.",
    emptyRosterMessage: "아직 저장된 정기시험 점수 명단이 없습니다.",
    savingOverlayMessage: "정기시험 점수표를 저장하는 중입니다.",
    savingOverlayDetail:
      "학생별 서답형 정오답, 논술형 점수와 피드백을 DB에 반영하고 있습니다.",
    warningDescription:
      "학생은 이 문구에 동의해야 내 정기시험 점수 확인, 서명, 이의 제기를 진행할 수 있습니다.",
    statsTitle: "정기시험 통계",
    statsEmptyMessage:
      "저장된 정기시험 점수표가 있으면 통계를 확인할 수 있습니다.",
    objectionsTitle: "정기시험 이의 목록",
    objectionsLoadingMessage: "정기시험 이의 목록을 불러오는 중입니다.",
    objectionsEmptyMessage: "제출된 정기시험 이의 제기가 없습니다.",
    objectionItemHeader: "정기시험 항목",
    answerSheetItemHeader: "정기시험 항목",
    allScoresTitle: "전체 정기시험 점수",
  },
};

const toText = (value: unknown) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

const buildWrittenExamParsedUpload = (
  rows: unknown[][],
  params: {
    fileName: string;
    targetGrade: string;
    fallbackClass: string;
    title?: string;
    subject: string;
    itemName: string;
    maxScore: number;
  },
): ParsedUpload => {
  const parsedUpload = parseWrittenExamEssayScoreWorkbook(rows, params);
  return {
    sourceFileName: parsedUpload.sourceFileName,
    headerRowNumber: parsedUpload.headerRowNumber,
    title: parsedUpload.title,
    subject: parsedUpload.subject,
    items:
      parsedUpload.items.length > 0
        ? parsedUpload.items
        : [
            {
              name: parsedUpload.itemName,
              shortName: "논술형",
              itemKey: "essay-total",
              groupKey: "essay",
              groupLabel: "논술형",
              examSection: WRITTEN_EXAM_SECTION_ESSAY,
              maxScore: parsedUpload.totalMaxScore,
            },
          ],
    rows: parsedUpload.rows,
    totalMaxScore: parsedUpload.totalMaxScore,
    detectedClasses: parsedUpload.detectedClasses,
    scoreContentKind: parsedUpload.scoreContentKind,
  };
};

const getRosterTimestampSeconds = (value: unknown) => {
  if (
    typeof value === "object" &&
    value !== null &&
    "seconds" in value &&
    typeof (value as { seconds?: unknown }).seconds === "number"
  ) {
    return (value as { seconds: number }).seconds;
  }
  return 0;
};

const getRosterAssessmentOrder = (roster: PerformanceScoreRoster) => {
  const order = Number(roster.assessmentOrder || 0);
  if (Number.isFinite(order) && order > 0) return order;

  const text = `${roster.title || ""} ${roster.sourceFileName || ""}`;
  if (text.includes("고조선") || text.includes("8조법")) return 1;
  if (text.includes("삼국") || text.includes("무덤")) return 2;
  return 999;
};

const rosterHasWrittenExamSection = (
  roster: PerformanceScoreRoster,
  section:
    | typeof WRITTEN_EXAM_SECTION_OBJECTIVE
    | typeof WRITTEN_EXAM_SECTION_ESSAY,
) => (roster.items || []).some((item) => item.examSection === section);

const isWrittenExamObjectiveRoster = (roster: PerformanceScoreRoster) =>
  roster.scoreContentKind === "objective" ||
  rosterHasWrittenExamSection(roster, WRITTEN_EXAM_SECTION_OBJECTIVE);

const isWrittenExamEssayRoster = (roster: PerformanceScoreRoster) =>
  roster.scoreContentKind === "essay" ||
  rosterHasWrittenExamSection(roster, WRITTEN_EXAM_SECTION_ESSAY) ||
  (normalizePerformanceScoreKind(roster.scoreKind) ===
    WRITTEN_EXAM_SCORE_KIND &&
    !isWrittenExamObjectiveRoster(roster));

const getWrittenExamRosterContentOrder = (roster: PerformanceScoreRoster) => {
  if (
    normalizePerformanceScoreKind(roster.scoreKind) !== WRITTEN_EXAM_SCORE_KIND
  ) {
    return 0;
  }
  if (isWrittenExamObjectiveRoster(roster)) return 0;
  if (isWrittenExamEssayRoster(roster)) return 1;
  return 2;
};

const sortPerformanceScoreRosters = (items: PerformanceScoreRoster[]) =>
  [...items].sort(
    (a, b) =>
      getRosterAssessmentOrder(a) - getRosterAssessmentOrder(b) ||
      getWrittenExamRosterContentOrder(a) -
        getWrittenExamRosterContentOrder(b) ||
      String(a.title || "").localeCompare(String(b.title || ""), "ko") ||
      getRosterTimestampSeconds(b.createdAt) -
        getRosterTimestampSeconds(a.createdAt),
  );

const normalizePerformanceScoreRoster = (
  id: string,
  data: Omit<PerformanceScoreRoster, "id">,
): PerformanceScoreRoster => ({
  id,
  ...data,
  rows: Array.isArray(data.rows) ? data.rows : [],
  classes: Array.isArray(data.classes) ? data.classes : [],
  items: Array.isArray(data.items) ? data.items : [],
});

const getItemLabel = (item: { name: string; shortName?: string }) =>
  item.shortName || item.name;

const withPerformanceScoreMaximums = (
  upload: ParsedUpload,
  maximums: number[],
): ParsedUpload => {
  const totalMaxScore = roundScore(
    maximums.reduce((sum, value) => sum + value, 0),
  );
  return {
    ...upload,
    items: upload.items.map((item, index) => ({
      ...item,
      maxScore: maximums[index],
    })),
    totalMaxScore,
    rows: upload.rows.map((row) => ({
      ...row,
      items: row.items.map((item, index) => ({
        ...item,
        maxScore: maximums[index],
      })),
      totalMaxScore,
    })),
  };
};

const retainStoredPerformanceMaximums = (
  upload: ParsedUpload,
  previous?: PerformanceScoreRoster,
): ParsedUpload => {
  if (upload.format === "neis" || !previous) return upload;
  const inferredIndexes = new Set(upload.inferredMaxScoreItemIndexes || []);
  const maximums = upload.items.map((item, index) => {
    if (!inferredIndexes.has(index)) return item.maxScore;
    const observedMaximum = roundScore(
      Math.max(
        0,
        ...upload.rows.map((row) =>
          row.items[index]?.scoreEntered === false
            ? 0
            : Number(row.items[index]?.score || 0),
        ),
      ),
    );
    const prior = previous.items?.find((entry) => entry.name === item.name);
    return prior && Number.isFinite(prior.maxScore)
      ? Math.max(observedMaximum, prior.maxScore)
      : observedMaximum;
  });
  return maximums.some(
    (maximum, index) => maximum !== upload.items[index].maxScore,
  )
    ? withPerformanceScoreMaximums(upload, maximums)
    : upload;
};

const getPerformanceMaximumError = (
  upload: ParsedUpload,
  maximums: number[],
) => {
  for (const [index, maximum] of maximums.entries()) {
    const name = upload.items[index]?.name || `평가 항목 ${index + 1}`;
    if (!Number.isFinite(maximum) || maximum <= 0)
      return `${name}: 배점은 0보다 큰 숫자로 입력해 주세요.`;
    if (
      upload.rows.some(
        (row) =>
          row.items[index]?.scoreEntered !== false &&
          Number(row.items[index]?.score || 0) > maximum,
      )
    )
      return `${name}: 입력된 학생 점수보다 배점을 낮출 수 없습니다.`;
  }
  const total = roundScore(maximums.reduce((sum, maximum) => sum + maximum, 0));
  if (upload.rows.some((row) => row.totalScore > total))
    return "입력된 학생 총점보다 총배점을 낮출 수 없습니다.";
  return "";
};

function ScoreCriterionName({ index, name }: { index: number; name: string }) {
  const trigger = useRef<HTMLButtonElement | null>(null);
  const pinned = useRef(false);
  const [position, setPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const close = () => {
    pinned.current = false;
    setPosition(null);
  };
  const show = () => {
    const bounds = trigger.current?.getBoundingClientRect();
    if (!bounds) return;
    setPosition({
      left: Math.max(16, Math.min(bounds.left, window.innerWidth - 304)),
      top: bounds.bottom + 8,
    });
  };
  useEffect(() => {
    if (!position) return;
    const dismiss = (event: PointerEvent) => {
      if (!trigger.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", dismiss);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [position]);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={`평가 항목 ${index + 1} 이름 보기`}
        aria-expanded={Boolean(position)}
        aria-describedby={
          position ? `score-criterion-name-${index}` : undefined
        }
        onMouseEnter={show}
        onMouseLeave={() => {
          if (!pinned.current) close();
        }}
        onFocus={show}
        onBlur={close}
        onClick={() => {
          pinned.current = !pinned.current;
          if (pinned.current) show();
          else close();
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && position) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
        className="inline-flex h-9 min-w-6 items-center justify-center rounded text-xs font-black text-slate-600 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        {index + 1}
      </button>
      {position &&
        createPortal(
          <div
            id={`score-criterion-name-${index}`}
            role="tooltip"
            style={position}
            className="pointer-events-none fixed z-[100] w-72 max-w-[calc(100vw-32px)] whitespace-normal break-keep rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold leading-5 text-white shadow-lg"
          >
            {name}
          </div>,
          document.body,
        )}
    </>
  );
}

function ScoreUploadTableScroll({ children }: { children: React.ReactNode }) {
  const topScroll = useRef<HTMLDivElement | null>(null);
  const tableScroll = useRef<HTMLDivElement | null>(null);
  const [contentWidth, setContentWidth] = useState(0);
  const [overflowing, setOverflowing] = useState(false);

  useEffect(() => {
    const viewport = tableScroll.current;
    const table = viewport?.firstElementChild;
    if (!viewport || !table) return;
    const measure = () => {
      setContentWidth(viewport.scrollWidth);
      setOverflowing(viewport.scrollWidth > viewport.clientWidth);
      if (topScroll.current) topScroll.current.scrollLeft = viewport.scrollLeft;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(table);
    measure();
    return () => observer.disconnect();
  }, []);

  return (
    <div className="mt-3 rounded-xl border border-slate-200">
      <div
        ref={topScroll}
        role="region"
        aria-label="점수표 좌우 스크롤"
        tabIndex={0}
        hidden={!overflowing}
        onScroll={(event) => {
          if (tableScroll.current)
            tableScroll.current.scrollLeft = event.currentTarget.scrollLeft;
        }}
        className="score-upload-horizontal-scroll sticky -top-4 z-10 h-6 overflow-x-scroll overflow-y-hidden rounded-t-xl border-b border-slate-200 bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        <div
          aria-hidden="true"
          className="h-px"
          style={{ width: contentWidth }}
        />
      </div>
      <div
        ref={tableScroll}
        role="region"
        aria-label="업로드 점수표"
        tabIndex={0}
        onScroll={(event) => {
          if (topScroll.current)
            topScroll.current.scrollLeft = event.currentTarget.scrollLeft;
        }}
        className="overflow-x-auto rounded-b-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
      >
        {children}
      </div>
    </div>
  );
}

function ScoreUploadMaximumHelp() {
  return (
    <InfoHelp
      label="평가 배점 도움말"
      sections={[
        {
          rows: [
            {
              label: "배점이 없는 파일",
              content: "최고점을 기준으로 읽습니다.",
            },
            {
              label: "배점 수정",
              content: "실제 배점과 다르면 수정해 주세요.",
            },
          ],
        },
      ]}
    />
  );
}

const getWrittenExamItemMeta = (
  item: Pick<
    PerformanceScoreItem,
    | "name"
    | "shortName"
    | "itemKey"
    | "groupKey"
    | "groupLabel"
    | "examSection"
    | "questionNumber"
  >,
  index: number,
) => {
  const rawKey = String(item.itemKey || item.shortName || item.name || "");
  if (
    item.examSection === WRITTEN_EXAM_SECTION_OBJECTIVE ||
    item.groupKey === "objective" ||
    rawKey.startsWith("objective-")
  ) {
    const questionNumber =
      getFiniteNumber(item.questionNumber) ??
      getFiniteNumber(rawKey.replace(/[^\d]/g, "")) ??
      index + 1;
    return {
      key: `objective-${questionNumber}`,
      groupKey: "objective",
      groupLabel: item.groupLabel || "서답형",
      label: `${questionNumber}번`,
      fullLabel: `서답형 ${questionNumber}번`,
      detailed: true,
    };
  }
  const match = /^(\d+)\s*-\s*[\(\[]?\s*(\d+)\s*[\)\]]?$/.exec(rawKey.trim());
  if (!match) {
    return {
      key: rawKey || `item-${index}`,
      groupKey: String(item.groupKey || "essay"),
      groupLabel: item.groupLabel || "논술형",
      label: getItemLabel(item),
      fullLabel: getItemLabel(item),
      detailed: false,
    };
  }
  return {
    key: `${match[1]}-(${match[2]})`,
    groupKey: match[1],
    groupLabel: item.groupLabel || `${match[1]}번`,
    label: `(${match[2]})`,
    fullLabel: `${match[1]}-(${match[2]})`,
    detailed: true,
  };
};

const buildWrittenExamStatsGroups = (
  items: PerformanceScoreRoster["items"] | PerformanceScoreRecord["items"],
): WrittenExamStatsGroup[] => {
  const groups = new Map<string, WrittenExamStatsGroup>();
  (items || []).forEach((item, index) => {
    const meta = getWrittenExamItemMeta(item, index);
    const key: WrittenExamStatsGroupKey =
      meta.groupKey === "objective" ||
      meta.groupKey === "1" ||
      meta.groupKey === "2" ||
      meta.groupKey === "essay"
        ? (meta.groupKey as WrittenExamStatsGroupKey)
        : "essay";
    const group: WrittenExamStatsGroup = groups.get(key) || {
      key,
      label: meta.groupLabel,
      items: [],
      maxScore: 0,
    };
    const maxScore = getFiniteNumber(item.maxScore) ?? 0;
    group.items.push({
      item: item as PerformanceScoreItem,
      index,
      label: meta.label,
      fullLabel: meta.fullLabel,
    });
    group.maxScore = roundScore(group.maxScore + maxScore);
    groups.set(key, group);
  });
  const order = new Map<WrittenExamStatsGroupKey, number>([
    ["objective", 0],
    ["1", 1],
    ["2", 2],
    ["essay", 3],
    ["all", 4],
  ]);
  return Array.from(groups.values()).sort(
    (left, right) =>
      (order.get(left.key) ?? 99) - (order.get(right.key) ?? 99) ||
      left.label.localeCompare(right.label, "ko"),
  );
};

const getObjectiveOmrItems = (
  items: ObjectiveOmrSourceItem[] = [],
): ExamOmrQuestionResult[] =>
  items
    .map((item, index) => ({ item, meta: getWrittenExamItemMeta(item, index) }))
    .filter(({ meta }) => meta.groupKey === "objective")
    .map(({ item }, index) => ({
      questionNumber: item.questionNumber || index + 1,
      correctAnswer: item.correctAnswer || "",
      studentAnswer: item.studentAnswer || "",
      correct: item.answerCorrect,
      score: "score" in item ? item.score : undefined,
      maxScore: item.maxScore,
      scoreEntered: "scoreEntered" in item ? item.scoreEntered : undefined,
      invalid: item.answerStatus === "invalid",
    }))
    .sort(
      (left, right) =>
        Number(left.questionNumber) - Number(right.questionNumber),
    );

const hasObjectiveOmrItems = (items: ObjectiveOmrSourceItem[] = []) =>
  getObjectiveOmrItems(items).length > 0;

const getObjectiveOmrSummary = (items: ObjectiveOmrSourceItem[] = []) => {
  const omrItems = getObjectiveOmrItems(items);
  return {
    items: omrItems,
    correctCount: omrItems.filter(
      (item) => getExamOmrCorrectState(item) === true,
    ).length,
    incorrectCount: omrItems.filter(
      (item) => getExamOmrCorrectState(item) === false,
    ).length,
    pendingCount: omrItems.filter(
      (item) => getExamOmrCorrectState(item) === null,
    ).length,
  };
};

const isObjectiveWrittenExamScoreItem = (
  item: ObjectiveOmrSourceItem,
  index: number,
) => getWrittenExamItemMeta(item, index).groupKey === "objective";

const getPreviewPageItems = (
  currentPage: number,
  totalPages: number,
): PreviewPageItem[] => {
  if (totalPages <= 15) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const visiblePages = new Set<number>([1, totalPages]);
  for (let page = currentPage - 2; page <= currentPage + 2; page += 1) {
    if (page > 1 && page < totalPages) {
      visiblePages.add(page);
    }
  }

  const sortedPages = Array.from(visiblePages).sort((a, b) => a - b);
  return sortedPages.flatMap((page, index) => {
    const previousPage = sortedPages[index - 1];
    if (index > 0 && page - previousPage > 1) {
      return [{ key: `gap-${previousPage}-${page}`, label: "..." }, page];
    }
    return [page];
  });
};

const getRowDisplayName = (row: ParsedScoreRow) =>
  `${row.class || "-"}반 ${row.number || "-"}번 ${row.studentName || "(이름 없음)"}`;

const formatRowsForConfirm = (rows: ParsedScoreRow[], limit = 80) => {
  const listedRows = rows.slice(0, limit);
  const names = listedRows
    .map((row, index) => `${index + 1}. ${getRowDisplayName(row)}`)
    .join("\n");
  const remaining = rows.length - listedRows.length;
  return remaining > 0 ? `${names}\n... 외 ${remaining}명` : names;
};

const getApproximateJsonByteSize = (value: unknown) => {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return 0;
  }
};

const assertRosterPayloadFitsFirestore = (payload: unknown) => {
  const byteSize = getApproximateJsonByteSize(payload);
  if (byteSize <= FIRESTORE_DOCUMENT_SOFT_LIMIT_BYTES) return;
  throw new Error(FIRESTORE_ROSTER_PAYLOAD_TOO_LARGE);
};

const getFirestoreWriteErrorMessage = (error: unknown) => {
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";
  const message =
    error instanceof Error && error.message ? ` (${error.message})` : "";
  const rawMessage = error instanceof Error ? error.message : "";

  if (
    rawMessage === FIRESTORE_ROSTER_PAYLOAD_TOO_LARGE ||
    /maximum size|document.*too large|larger than/i.test(rawMessage)
  ) {
    return "점수표 문서가 Firestore 단일 문서 한도에 가까워 저장을 중단했습니다. 새로고침 후 다시 시도해도 반복되면 점수표를 반별로 나누어 업로드해 주세요.";
  }

  if (code === "permission-denied") {
    return `Firestore 권한이 거부되었습니다. 운영 Firestore rules 배포 상태를 확인해 주세요.${message}`;
  }
  if (code === "unavailable" || code === "deadline-exceeded") {
    return `Firestore 연결이 불안정합니다. 네트워크 상태를 확인한 뒤 다시 시도해 주세요.${message}`;
  }
  if (code) {
    return `Firestore 저장 오류가 발생했습니다: ${code}${message}`;
  }
  return `권한, 네트워크 상태, Firestore rules 배포 상태를 확인한 뒤 다시 시도해 주세요.${message}`;
};

const getObjectionReviewErrorMessage = (error: unknown) => {
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";
  if (code === "functions/failed-precondition") {
    return "이미 처리된 이의이거나, 입력한 변경 후 총점이 아직 학생 점수표에 저장된 총점과 일치하지 않습니다. 점수표를 먼저 수정·저장한 뒤 이의 목록을 새로고침해 다시 처리해 주세요.";
  }
  if (code === "functions/permission-denied") {
    return "점수 이의 처리 권한이 없습니다. 교사 계정과 권한 설정을 확인해 주세요.";
  }
  if (
    code === "functions/unavailable" ||
    code === "functions/deadline-exceeded"
  ) {
    return "서버 연결이 불안정합니다. 잠시 후 다시 시도해 주세요.";
  }
  return "권한, 네트워크 상태, 저장된 점수표 상태를 확인한 뒤 다시 시도해 주세요.";
};

const createBatchQueue = () => {
  const batches: Array<ReturnType<typeof writeBatch>> = [];
  let activeBatch = writeBatch(db);
  let activeWriteCount = 0;

  const rotateIfFull = () => {
    if (activeWriteCount < FIRESTORE_BATCH_WRITE_LIMIT) return;
    batches.push(activeBatch);
    activeBatch = writeBatch(db);
    activeWriteCount = 0;
  };

  const queueWrite = () => {
    activeWriteCount += 1;
  };

  return {
    set(
      ref: DocumentReference<DocumentData>,
      data: WithFieldValue<DocumentData>,
    ) {
      rotateIfFull();
      activeBatch.set(ref, data);
      queueWrite();
    },
    delete(ref: DocumentReference<DocumentData>) {
      rotateIfFull();
      activeBatch.delete(ref);
      queueWrite();
    },
    update(
      ref: DocumentReference<DocumentData>,
      data: WithFieldValue<DocumentData>,
    ) {
      rotateIfFull();
      activeBatch.update(ref, data);
      queueWrite();
    },
    async commit() {
      if (activeWriteCount > 0) {
        batches.push(activeBatch);
      }
      for (const batch of batches) {
        await batch.commit();
      }
    },
  };
};

const normalizeStudentProfile = (
  id: string,
  data: Record<string, unknown>,
) => ({
  uid: id,
  name: toText(data.studentName || data.name || data.displayName || ""),
  grade: normalizeSchoolValue(data.studentGrade || data.grade || ""),
  class: normalizeSchoolValue(data.studentClass || data.class || ""),
  number: normalizeSchoolValue(data.studentNumber || data.number || ""),
  email: toText(data.email),
});

interface StudentMatchIndexes {
  byNumber: Map<string, StudentProfile[]>;
  byName: Map<string, StudentProfile[]>;
}

const buildStudentMatchIndexes = (
  students: StudentProfile[],
): StudentMatchIndexes => {
  const byNumber = new Map<string, StudentProfile[]>();
  const byName = new Map<string, StudentProfile[]>();

  students.forEach((student) => {
    const numberKey = buildStudentLookupKey(
      student.grade,
      student.class,
      student.number,
    );
    if (student.grade && student.class && student.number) {
      byNumber.set(numberKey, [...(byNumber.get(numberKey) || []), student]);
    }

    const nameKey = buildStudentNameLookupKey(
      student.grade,
      student.class,
      student.name,
    );
    if (student.grade && student.class && student.name) {
      byName.set(nameKey, [...(byName.get(nameKey) || []), student]);
    }
  });

  return { byNumber, byName };
};

const getUniqueStudentMatch = (
  values: StudentProfile[] | undefined,
): StudentProfile | null => (values && values.length === 1 ? values[0] : null);

const studentIdentityKey = (
  grade: string,
  classValue: string,
  number: string,
  name: string,
) =>
  `${buildStudentLookupKey(grade, classValue, number)}:${normalizeStudentName(name)}`;

// Check all approved/legacy profiles before filtering the selected semester so
// an old unlinked score cannot move to the next holder of the same number.
const markStudentIdentityConflicts = (profiles: StudentProfile[]) => {
  const firstByKey = new Map<string, StudentProfile>();
  for (const student of profiles) {
    const key = studentIdentityKey(
      student.grade,
      student.class,
      student.number,
      student.name,
    );
    const prior = firstByKey.get(key);
    if (prior) {
      prior.identityConflict = true;
      student.identityConflict = true;
    } else firstByKey.set(key, student);
  }
};

const getStudentMatchByIdentity = (
  row: PerformanceScoreRosterRow,
  indexes: StudentMatchIndexes,
) => {
  const numbered = indexes.byNumber.get(
    buildStudentLookupKey(row.grade, row.class, row.number),
  );
  const matched =
    getUniqueStudentMatch(
      numbered?.filter(
        (student) =>
          normalizeStudentName(student.name) ===
          normalizeStudentName(row.studentName),
      ),
    ) || getUniqueStudentMatch(numbered);
  return matched?.identityConflict ? null : matched;
};

const matchRowsToStudents = (
  rows: ParsedScoreRow[],
  students: StudentProfile[],
): ParsedScoreRow[] => {
  const indexes = buildStudentMatchIndexes(students);
  return rows.map((row) => {
    const numberMatch = getStudentMatchByIdentity(row, indexes);
    if (numberMatch) {
      const sameName =
        Boolean(row.studentName) &&
        normalizeStudentName(row.studentName) ===
          normalizeStudentName(numberMatch.name);
      return {
        ...row,
        uid: sameName ? numberMatch.uid : "",
        studentName: row.studentName,
        matchStatus: sameName ? "matched" : "name-mismatch",
        academicStatus: sameName ? numberMatch.movementLabel || "" : "",
        matchMessage: sameName
          ? numberMatch.movementLabel || "학년, 반, 번호, 이름이 일치합니다."
          : "같은 학년·반·번호의 학생 이름이 다릅니다. 학생 명단과 파일을 확인해 주세요.",
      };
    }

    return {
      ...row,
      uid: "",
      matchStatus: "unmatched",
      matchMessage:
        "재학 학생 명단에 없습니다. 학생 명단 관리에서 등록·학적 상태를 확인해 주세요.",
    };
  });
};

const uploadStudentLinksChanged = (
  preview: ParsedScoreRow[],
  fresh: ParsedScoreRow[],
) =>
  preview.length !== fresh.length ||
  fresh.some(
    (row, index) =>
      row.uid !== preview[index].uid ||
      row.academicStatus !== preview[index].academicStatus,
  );

const wasExcludedBeforeScoreSemester = (
  profile: Record<string, unknown>,
  year: string,
  semester: string,
) => {
  const movementYear = String(profile.enrollmentYear || "");
  const movementSemester = String(profile.enrollmentSemester || "");
  if (!/^\d{4}$/.test(movementYear) || !/^[12]$/.test(movementSemester))
    return false;
  const timing = getStudentEnrollmentMovementTiming(
    profile,
    movementYear,
    movementSemester,
  );
  if (!timing) return false;
  return movementYear === year && movementSemester === semester
    ? timing === "before"
    : Number(movementYear) * 2 + Number(movementSemester) <
        Number(year) * 2 + Number(semester);
};

const getUploadMovementLookup = (
  students: StudentProfile[],
  before: StudentProfile[],
) => {
  const timing = new Map<
    string,
    "during" | "before" | "ambiguous" | undefined
  >();
  const beforeUids = new Set(before.map((student) => student.uid));
  for (const profile of [...students, ...before]) {
    const identity = studentIdentityKey(
      profile.grade,
      profile.class,
      profile.number,
      profile.name,
    );
    const value = profile.movementLabel
      ? "during"
      : beforeUids.has(profile.uid)
        ? "before"
        : undefined;
    timing.set(
      identity,
      profile.identityConflict || timing.has(identity) ? "ambiguous" : value,
    );
  }
  return (grade: string, classValue: string, number: string, name: string) => {
    const value = timing.get(
      studentIdentityKey(grade, classValue, number, name),
    );
    if (value === "ambiguous")
      throw new Error(
        "학년·반·번호와 이름이 같은 학생이 있습니다. 학생 명단을 확인해 주세요.",
      );
    return value;
  };
};

const getRosterRowStudentRepair = (
  row: PerformanceScoreRosterRow,
  indexes: StudentMatchIndexes,
  validStudentUids: Set<string>,
) => {
  // Excluded or deleted profiles must never cause score/signature deletion.
  if (row.uid) return row;
  if (
    !rosterRowHasScore(row) ||
    (row.enrollmentStatus && row.enrollmentStatus !== "active")
  )
    return row;

  const numberMatch = getStudentMatchByIdentity(row, indexes);
  if (numberMatch) {
    const sameName =
      Boolean(row.studentName) &&
      normalizeStudentName(row.studentName) ===
        normalizeStudentName(numberMatch.name);
    if (sameName) {
      return {
        ...row,
        uid: numberMatch.uid,
        studentName: row.studentName || numberMatch.name,
        matchStatus: sameName
          ? ("matched" as const)
          : ("name-mismatch" as const),
        matchMessage: sameName
          ? "학생 명단과 연결된 점수입니다."
          : `번호로 연결했습니다. 등록 명단 이름은 ${numberMatch.name || "이름 없음"}입니다.`,
      };
    }
  }

  return row;
};

const repairRosterRowsWithStudentProfiles = (
  rows: PerformanceScoreRosterRow[],
  students: StudentProfile[],
) => {
  if (!rows.length || !students.length)
    return { rows, changed: false, removedRows: [] };
  const indexes = buildStudentMatchIndexes(students);
  const validStudentUids = new Set(
    students.map((student) => student.uid).filter(Boolean),
  );
  let changed = false;
  const removedRows: PerformanceScoreRosterRow[] = [];
  const repairedRows = rows.flatMap((row) => {
    const repaired = getRosterRowStudentRepair(row, indexes, validStudentUids);
    if (!repaired) {
      changed = true;
      removedRows.push(row);
      return [];
    }
    const rowChanged =
      repaired.uid !== row.uid ||
      repaired.number !== row.number ||
      repaired.studentName !== row.studentName ||
      repaired.matchStatus !== row.matchStatus ||
      repaired.matchMessage !== row.matchMessage;
    if (rowChanged) changed = true;
    return [repaired];
  });
  return { rows: changed ? repairedRows : rows, changed, removedRows };
};

const clearLegacyScoreEnrollmentForActiveStudent = <T extends object>(
  source: T,
  archivedActive = false,
): T => {
  if (isSemesterArchive && !archivedActive) return source;
  const active = { ...source } as T & TransferScoreMeta;
  delete active.academicStatus;
  delete active.isTransferred;
  delete active.transferStatus;
  return active;
};

const buildActiveStudentRoster = (
  roster: PerformanceScoreRoster,
  activeStudents: StudentProfile[],
): PerformanceScoreRoster => {
  if (isSemesterArchive) {
    if (
      normalizePerformanceScoreKind(roster.scoreKind) !== "performance" ||
      !(roster.rows || []).some((row) => row.enrollmentStatus)
    )
      return roster;
    const scope = { year: roster.academicYear, semester: roster.semester };
    const rows = (roster.rows || []).flatMap((row) => {
      if (!row.enrollmentStatus) return [row];
      if (row.enrollmentStatus === "active")
        return [clearLegacyScoreEnrollmentForActiveStudent(row, true)];
      const label = getPerformanceEnrollmentLabel(row, scope);
      return label ? [{ ...row, academicStatus: label }] : [];
    });
    return { ...roster, rows };
  }
  const indexes = buildStudentMatchIndexes(activeStudents);
  const studentsByUid = new Map(
    activeStudents.map((student) => [student.uid, student]),
  );
  const includedUids = new Set<string>();
  const rows = [...(roster.rows || [])]
    .sort((a, b) => Number(Boolean(b.uid)) - Number(Boolean(a.uid)))
    .flatMap((row) => {
      if (!row.uid && row.enrollmentStatus && row.enrollmentStatus !== "active")
        return [];
      const student = row.uid
        ? studentsByUid.get(row.uid)
        : getStudentMatchByIdentity(row, indexes);
      if (
        !student ||
        includedUids.has(student.uid) ||
        (!row.uid &&
          normalizeStudentName(row.studentName) !==
            normalizeStudentName(student.name))
      )
        return [];
      includedUids.add(student.uid);
      return [
        {
          ...clearLegacyScoreEnrollmentForActiveStudent(row),
          ...(student.movementLabel
            ? { academicStatus: student.movementLabel }
            : {}),
          uid: student.uid,
          grade: student.grade,
          class: student.class,
          number: student.number,
          studentName: student.name,
        },
      ];
    });
  const targetGrades = new Set(
    [roster.targetGrade, ...(roster.rows || []).map((row) => row.grade)]
      .map(normalizeSchoolValue)
      .filter(Boolean),
  );
  const targetClasses = new Set(
    [
      roster.targetClass,
      ...(roster.classes || []),
      ...(roster.rows || []).map((row) => row.class),
    ]
      .map(normalizeSchoolValue)
      .filter(Boolean),
  );
  const gradeClasses = new Set(
    (roster.rows || []).map(
      (row) =>
        `${normalizeSchoolValue(row.grade)}:${normalizeSchoolValue(row.class)}`,
    ),
  );
  if (targetGrades.size === 1 && roster.targetGrade) {
    targetClasses.forEach((value) =>
      gradeClasses.add(`${normalizeSchoolValue(roster.targetGrade)}:${value}`),
    );
  }
  let nextRowNumber = Math.max(
    0,
    ...(roster.rows || []).map((row) => Number(row.rowNumber) || 0),
  );
  activeStudents.forEach((student) => {
    if (
      includedUids.has(student.uid) ||
      (student.movementLabel &&
        (!gradeClasses.has(`${student.grade}:${student.class}`) ||
          !student.class ||
          !student.number ||
          !student.name)) ||
      !targetGrades.has(student.grade) ||
      (targetClasses.size > 0 && !targetClasses.has(student.class))
    )
      return;
    rows.push({
      rowNumber: ++nextRowNumber,
      ...(student.movementLabel
        ? { academicStatus: student.movementLabel }
        : {}),
      uid: student.uid,
      grade: student.grade,
      class: student.class,
      number: student.number,
      studentName: student.name,
      items: (roster.items || []).map((item) =>
        buildScoreItemFromDefinition(item),
      ),
      enteredScoreCount: 0,
      totalScore: 0,
      totalMaxScore: roster.totalMaxScore || 0,
      feedback: "",
      evidence: "",
      matchStatus: "matched",
      matchMessage: "학생 명단에 등록된 학생입니다.",
    });
  });
  return { ...roster, rows };
};

const getMatchBadgeClass = (
  status: PerformanceScoreRosterRow["matchStatus"],
) => {
  if (status === "matched") return "bg-emerald-50 text-emerald-700";
  if (status === "name-mismatch") return "bg-amber-50 text-amber-700";
  return "bg-rose-50 text-rose-700";
};

const getMatchLabel = (status: PerformanceScoreRosterRow["matchStatus"]) => {
  if (status === "matched") return "연결";
  if (status === "name-mismatch") return "확인";
  return "미연결";
};

interface ClassSheetStudent {
  uid: string;
  grade: string;
  class: string;
  number: string;
  studentName: string;
  firstRecord?: PerformanceScoreRecord;
  secondRecord?: PerformanceScoreRecord;
}

type SortDirection = "asc" | "desc";
type ScoreListSortKey =
  | "grade"
  | "class"
  | "number"
  | "studentName"
  | "totalScore"
  | `item-${number}`;
type ClassStatsSortKey =
  | "class"
  | "count"
  | "average"
  | "max"
  | "min"
  | "difference"
  | "percent";
type ScoreStatsMode = "all" | "objective" | "essay" | "first" | "second";
type ScoreStatsStudentGroupKey = "perfect" | "nineties";
type WrittenExamStatsGroupKey = "all" | "objective" | "essay" | "1" | "2";

interface SortState<TKey extends string> {
  key: TKey;
  direction: SortDirection;
}

interface ScoreSummary {
  count: number;
  total: number;
  average: number | null;
  min: number | null;
  max: number | null;
  maxScore: number;
  percent: number | null;
}

interface ClassScoreSummary extends ScoreSummary {
  classValue: string;
  difference: number | null;
}

interface AssessmentContributionSummary {
  classValue: string;
  first: ScoreSummary;
  second: ScoreSummary;
  firstAverage: number | null;
  secondAverage: number | null;
  combinedAverage: number | null;
  combinedCount: number;
}

interface ItemScoreSummary {
  index: number;
  label: string;
  shortLabel?: string;
  fullLabel?: string;
  groupKey?: string;
  groupLabel?: string;
  name: string;
  maxScore: number;
  overall: ScoreSummary;
  selected: ScoreSummary;
  difference: number | null;
}

interface ScoreStatsStudent {
  key: string;
  grade: string;
  class: string;
  number: string;
  studentName: string;
  score: number;
  maxScore: number;
  percent: number;
}

interface ScoreStatsStudentGroup {
  key: ScoreStatsStudentGroupKey;
  label: string;
  description: string;
  overallStudents: ScoreStatsStudent[];
  selectedStudents: ScoreStatsStudent[];
}

interface WrittenExamStatsGroup {
  key: WrittenExamStatsGroupKey;
  label: string;
  items: Array<{
    item: PerformanceScoreItem;
    index: number;
    label: string;
    fullLabel: string;
  }>;
  maxScore: number;
}

interface NormalCurveSummary {
  count: number;
  mean: number | null;
  standardDeviation: number | null;
  points: Array<{ x: number; y: number }>;
}

type ScoreListRecordSource = "student-doc" | "roster-row";

type ScoreListRecord = PerformanceScoreRecord & {
  scoreSource?: ScoreListRecordSource;
  scoreDocumentExists?: boolean;
  enteredScoreCount?: number;
  localKey?: string;
  rosterRowNumber?: number;
  isManual?: boolean;
  academicStatus?: string;
  isTransferred?: boolean;
  transferStatus?: "transferred";
};

type TransferScoreMeta = {
  academicStatus?: string;
  isTransferred?: boolean;
  transferStatus?: string;
};

const TRANSFERRED_LABEL = "전출";
const MANUAL_SCORE_ROW_MESSAGE = "수동 추가 학생입니다.";
const ACADEMIC_STATUS_OPTIONS = [
  "재입학",
  "편입학",
  "전입학",
  TRANSFERRED_LABEL,
  "면제",
  "유예",
  "취학",
  "재취학",
  "명예졸업",
  "장기결석에 따른 정원 외 학적관리",
];

type PerformanceScoreObjectionStatus = "pending" | "accepted" | "rejected";
type PerformanceScoreObjectionReviewAction = Extract<
  PerformanceScoreObjectionStatus,
  "accepted" | "rejected"
>;

interface PerformanceScoreObjectionItem {
  name: string;
  shortName?: string;
  score: number | null;
  maxScore: number | null;
  scoreEntered?: boolean;
}

interface PerformanceScoreObjection {
  id: string;
  uid: string;
  scoreKind: PerformanceScoreKind;
  studentName: string;
  grade: string;
  class: string;
  number: string;
  scoreId: string;
  rosterId: string;
  scoreTitle: string;
  subject: string;
  assessmentOrder?: number | null;
  totalScore: number | null;
  totalMaxScore: number | null;
  scoreLabel: string;
  targetDetails?: string;
  items: PerformanceScoreObjectionItem[];
  reason: string;
  answerSheetRequested: boolean;
  status: PerformanceScoreObjectionStatus;
  requestedAt?: unknown;
  reviewedAt?: unknown;
  reviewedByName?: string;
  reviewMemo?: string;
  changedTotalScore?: number | null;
  changedScoreLabel?: string;
}

interface PerformanceScoreAnswerSheetRequest {
  id: string;
  uid: string;
  scoreKind: PerformanceScoreKind;
  studentName: string;
  grade: string;
  class: string;
  number: string;
  scoreId: string;
  rosterId: string;
  scoreTitle: string;
  subject: string;
  academicYear: string;
  semester: string;
  scoreLabel: string;
  targetDetails?: string;
  reason: string;
  status: "pending" | "reviewed";
  requestedAt?: unknown;
  reviewedAt?: unknown;
  reviewMemo?: string;
}

const SCORE_DISTRIBUTION_BUCKETS = [
  { label: "60% 미만", min: 0, max: 60 },
  { label: "60~69%", min: 60, max: 70 },
  { label: "70~79%", min: 70, max: 80 },
  { label: "80~89%", min: 80, max: 90 },
  { label: "90% 이상", min: 90, max: 101 },
];

const getFiniteNumber = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const getScoreItemBasePayload = (
  item: Partial<PerformanceScoreItem> & { name?: string },
): Omit<PerformanceScoreItem, "score" | "scoreEntered"> => {
  const shortName = toText(item.shortName);
  const itemKey = toText(item.itemKey);
  const groupKey = toText(item.groupKey);
  const groupLabel = toText(item.groupLabel);
  const examSection = toText(item.examSection);
  const questionNumber = getFiniteNumber(item.questionNumber);
  const correctAnswer = toText(item.correctAnswer);
  const studentAnswer = toText(item.studentAnswer);
  const answerStatus = toText(item.answerStatus);
  const answerChoices = Array.isArray(item.answerChoices)
    ? item.answerChoices.map(toText).filter(Boolean).slice(0, 10)
    : [];
  const feedback = String(item.feedback || "").slice(0, 1000);
  return {
    name: toText(item.name),
    ...(shortName ? { shortName } : {}),
    ...(itemKey ? { itemKey } : {}),
    ...(groupKey ? { groupKey } : {}),
    ...(groupLabel ? { groupLabel } : {}),
    ...(examSection === WRITTEN_EXAM_SECTION_OBJECTIVE ||
    examSection === WRITTEN_EXAM_SECTION_ESSAY
      ? { examSection }
      : {}),
    ...(questionNumber !== null ? { questionNumber } : {}),
    ...(correctAnswer ? { correctAnswer } : {}),
    ...(studentAnswer ? { studentAnswer } : {}),
    ...(typeof item.answerCorrect === "boolean"
      ? { answerCorrect: item.answerCorrect }
      : {}),
    ...(answerStatus === "correct" ||
    answerStatus === "incorrect" ||
    answerStatus === "blank" ||
    answerStatus === "invalid"
      ? { answerStatus }
      : {}),
    ...(answerChoices.length ? { answerChoices } : {}),
    maxScore: getFiniteNumber(item.maxScore) ?? 0,
    ...(item.ratio !== undefined ? { ratio: item.ratio } : {}),
    ...(feedback ? { feedback } : {}),
  };
};

const buildScoreItemFromDefinition = (
  item: Partial<PerformanceScoreItem> & { name?: string },
  options: { score?: number; scoreEntered?: boolean } = {},
): PerformanceScoreItem => ({
  ...getScoreItemBasePayload(item),
  score: options.score ?? 0,
  scoreEntered: options.scoreEntered ?? false,
});

const isObjectiveScoreItem = (item: Partial<PerformanceScoreItem>) => {
  const rawKey = toText(item.itemKey || item.shortName || item.name);
  return (
    item.examSection === WRITTEN_EXAM_SECTION_OBJECTIVE ||
    item.groupKey === "objective" ||
    rawKey.startsWith("objective-")
  );
};

const getRosterRowItemsForStorage = (
  items: PerformanceScoreItem[] | undefined,
  options: { preserveObjectiveItems?: boolean } = {},
) => {
  if (!Array.isArray(items)) return [];
  if (options.preserveObjectiveItems) return items;
  return items.filter((item) => !isObjectiveScoreItem(item));
};

const sanitizeScoreIntegerInput = (value: string) => {
  const normalized = value.replace(/,/g, "").trim();
  if (!normalized) return "";
  const integerPart = normalized.split(".")[0] ?? "";
  const digits = integerPart.replace(/\D/g, "");
  return digits.replace(/^0+(?=\d)/, "");
};

const parseScoreIntegerInput = (value: string) => {
  const normalized = sanitizeScoreIntegerInput(value);
  if (!normalized) return null;
  const score = Number(normalized);
  return Number.isFinite(score) ? score : null;
};

const toScoreEditInteger = (value: unknown) => {
  const score = getFiniteNumber(value);
  if (score === null || score < 0) return null;
  return Math.trunc(score);
};

const formatScoreDistributionBucketLabel = (
  bucket: (typeof SCORE_DISTRIBUTION_BUCKETS)[number],
  maxScore: number,
) => {
  if (maxScore <= 0) return bucket.label;
  const lower = roundScore((maxScore * bucket.min) / 100);
  const upper = roundScore((maxScore * bucket.max) / 100);
  if (bucket.min <= 0) {
    return `${formatPerformanceScore(upper)}점 미만`;
  }
  if (bucket.max >= 101) {
    return `${formatPerformanceScore(lower)}점 이상`;
  }
  return `${formatPerformanceScore(lower)}~${formatPerformanceScore(upper)}점 미만`;
};

const normalizeAcademicStatus = (value: unknown) => {
  const status = toText(value).slice(0, 80);
  if (!status || status === "-") return "";
  if (status === "transferred") return TRANSFERRED_LABEL;
  return status;
};

const getAcademicStatusLabel = (
  source?: (TransferScoreMeta & { academicStatus?: unknown }) | null,
) => {
  if (!source) return "";
  const status = normalizeAcademicStatus(source.academicStatus);
  if (status) return status;
  return source.isTransferred || source.transferStatus === "transferred"
    ? TRANSFERRED_LABEL
    : "";
};

const getAcademicStatusRecordMeta = (status: string) => {
  const academicStatus = normalizeAcademicStatus(status);
  if (!academicStatus) return {};
  return {
    academicStatus,
    ...(academicStatus === TRANSFERRED_LABEL
      ? {
          isTransferred: true,
          transferStatus: "transferred" as const,
        }
      : {}),
  };
};

const isTransferredScoreRecord = (
  record?: (PerformanceScoreRecord & TransferScoreMeta) | null,
) => Boolean(getAcademicStatusLabel(record));

const isPerformanceMovementRecord = (
  record?: (TransferScoreMeta & { scoreKind?: PerformanceScoreKind }) | null,
) =>
  Boolean(
    record &&
    normalizePerformanceScoreKind(record.scoreKind) === "performance" &&
    ["전출", "정원외"].includes(getAcademicStatusLabel(record)),
  );

const isTransferredRosterRow = (
  row?: (PerformanceScoreRosterRow & TransferScoreMeta) | null,
) => Boolean(getAcademicStatusLabel(row));

const getTimestampMillis = (value: unknown) => {
  if (!value) return 0;
  if (typeof (value as { toMillis?: () => number }).toMillis === "function") {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (typeof (value as { toDate?: () => Date }).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "seconds" in value &&
    typeof (value as { seconds?: unknown }).seconds === "number"
  ) {
    return (value as { seconds: number }).seconds * 1000;
  }
  if (value instanceof Date) return value.getTime();
  return 0;
};

const formatObjectionTime = (value: unknown) => {
  const millis = getTimestampMillis(value);
  if (!millis) return "-";
  return new Intl.DateTimeFormat("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(millis));
};

const getSignatureSubmittedAtValue = (record?: PerformanceScoreRecord | null) =>
  record?.confirmation?.confirmedAt || record?.signedAt || null;

const formatClassSheetSignatureSubmittedAt = (value: unknown) => {
  const millis = getTimestampMillis(value);
  if (!millis) return "";
  return new Intl.DateTimeFormat("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(millis));
};

const normalizeObjectionStatus = (
  value: unknown,
): PerformanceScoreObjectionStatus => {
  const status = String(value || "").trim();
  if (status === "accepted" || status === "rejected") return status;
  return "pending";
};

const getObjectionStatusMeta = (status: PerformanceScoreObjectionStatus) => {
  if (status === "accepted") {
    return {
      label: "수용",
      badgeClass: "bg-emerald-50 text-emerald-700",
      rowClass: "bg-white",
    };
  }
  if (status === "rejected") {
    return {
      label: "반려",
      badgeClass: "bg-rose-50 text-rose-700",
      rowClass: "bg-white",
    };
  }
  return {
    label: "대기",
    badgeClass: "bg-amber-50 text-amber-700",
    rowClass: "bg-amber-50/20",
  };
};

const normalizeObjectionItems = (
  items: unknown,
): PerformanceScoreObjectionItem[] =>
  (Array.isArray(items) ? items : []).map((item, index) => {
    const source = (item || {}) as Record<string, unknown>;
    return {
      name: toText(source.name) || `평가요소 ${index + 1}`,
      shortName: toText(source.shortName),
      score: getFiniteNumber(source.score),
      maxScore: getFiniteNumber(source.maxScore),
      scoreEntered: source.scoreEntered === false ? false : true,
    };
  });

const getObjectionScoreLabel = (
  score: number | null,
  maxScore: number | null,
) => {
  if (score === null && maxScore === null) return "-";
  if (maxScore === null || maxScore <= 0) {
    return `${formatPerformanceScore(score || 0)}점`;
  }
  return `${formatPerformanceScore(score || 0)} / ${formatPerformanceScore(maxScore)}점`;
};

const normalizePerformanceScoreObjection = (
  id: string,
  data: Record<string, unknown>,
): PerformanceScoreObjection => {
  const totalScore = getFiniteNumber(data.totalScore);
  const totalMaxScore = getFiniteNumber(data.totalMaxScore);
  return {
    id,
    uid: toText(data.uid),
    scoreKind: normalizePerformanceScoreKind(data.scoreKind),
    studentName: toText(data.studentName) || "학생",
    grade: normalizeSchoolValue(data.grade),
    class: normalizeSchoolValue(data.class),
    number: normalizeSchoolValue(data.number),
    scoreId: toText(data.scoreId),
    rosterId: toText(data.rosterId),
    scoreTitle: toText(data.scoreTitle) || "점수",
    subject: toText(data.subject),
    assessmentOrder: getFiniteNumber(data.assessmentOrder),
    totalScore,
    totalMaxScore,
    scoreLabel:
      toText(data.scoreLabel) ||
      getObjectionScoreLabel(totalScore, totalMaxScore),
    targetDetails: toText(data.targetDetails),
    items: normalizeObjectionItems(data.items),
    reason: toText(data.reason),
    answerSheetRequested: data.answerSheetRequested === true,
    status: normalizeObjectionStatus(data.status),
    requestedAt: data.requestedAt,
    reviewedAt: data.reviewedAt,
    reviewedByName: toText(data.reviewedByName),
    reviewMemo: toText(data.reviewMemo),
    changedTotalScore: getFiniteNumber(data.changedTotalScore),
    changedScoreLabel: toText(data.changedScoreLabel),
  };
};

const normalizePerformanceScoreAnswerSheetRequest = (
  id: string,
  data: Record<string, unknown>,
): PerformanceScoreAnswerSheetRequest => ({
  id,
  uid: toText(data.uid),
  scoreKind: normalizePerformanceScoreKind(data.scoreKind),
  studentName: toText(data.studentName) || "학생",
  grade: normalizeSchoolValue(data.grade),
  class: normalizeSchoolValue(data.class),
  number: normalizeSchoolValue(data.number),
  scoreId: toText(data.scoreId),
  rosterId: toText(data.rosterId),
  scoreTitle: toText(data.scoreTitle) || "점수",
  subject: toText(data.subject),
  academicYear: toText(data.academicYear),
  semester: toText(data.semester),
  scoreLabel: toText(data.scoreLabel),
  targetDetails: toText(data.targetDetails),
  reason: toText(data.reason),
  status: data.status === "reviewed" ? "reviewed" : "pending",
  requestedAt: data.requestedAt,
  reviewedAt: data.reviewedAt,
  reviewMemo: toText(data.reviewMemo),
});

const sortPerformanceScoreObjections = (
  objections: PerformanceScoreObjection[],
) =>
  [...objections].sort(
    (a, b) =>
      (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) ||
      getTimestampMillis(b.requestedAt) - getTimestampMillis(a.requestedAt) ||
      Number(a.grade) - Number(b.grade) ||
      Number(a.class) - Number(b.class) ||
      Number(a.number) - Number(b.number) ||
      a.studentName.localeCompare(b.studentName, "ko"),
  );

const sortPerformanceScoreAnswerSheetRequests = (
  requests: PerformanceScoreAnswerSheetRequest[],
) =>
  [...requests].sort(
    (a, b) =>
      (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) ||
      getTimestampMillis(b.requestedAt) - getTimestampMillis(a.requestedAt) ||
      Number(a.grade) - Number(b.grade) ||
      Number(a.class) - Number(b.class) ||
      Number(a.number) - Number(b.number) ||
      a.studentName.localeCompare(b.studentName, "ko"),
  );

const getEnteredItemScore = (
  item?: PerformanceScoreRecord["items"][number],
) => {
  if (!item || item.scoreEntered === false) return null;
  const score = getFiniteNumber(item.score);
  return score === null ? null : roundScore(score);
};

const getEnteredTotalScore = (record: PerformanceScoreRecord) => {
  if (record.enteredScoreCount === 0) return null;
  const totalScore = getFiniteNumber(record.totalScore);
  if (Number(record.enteredScoreCount) > 0 && totalScore !== null)
    return roundScore(totalScore);
  const items = Array.isArray(record.items) ? record.items : [];
  const enteredItemScores = items
    .map((item) => getEnteredItemScore(item))
    .filter((score): score is number => score !== null);

  if (items.length > 0 && enteredItemScores.length === 0) return null;

  if (totalScore !== null) return roundScore(totalScore);
  if (enteredItemScores.length > 0) {
    return roundScore(enteredItemScores.reduce((sum, score) => sum + score, 0));
  }
  return null;
};

const getEnteredItemsTotalScore = (items: PerformanceScoreRecord["items"]) => {
  const enteredScores = (items || [])
    .map((item) => getEnteredItemScore(item))
    .filter((score): score is number => score !== null);
  return enteredScores.length
    ? roundScore(enteredScores.reduce((sum, score) => sum + score, 0))
    : null;
};

const getRecordTotalMaxScore = (record: PerformanceScoreRecord) => {
  const totalMaxScore = getFiniteNumber(record.totalMaxScore);
  if (totalMaxScore !== null && totalMaxScore > 0) return totalMaxScore;
  const itemMaxScore = (record.items || []).reduce((sum, item) => {
    const score = getFiniteNumber(item.maxScore);
    return sum + (score && score > 0 ? score : 0);
  }, 0);
  return itemMaxScore > 0 ? itemMaxScore : 0;
};

const getWrittenExamStatsRecordForGroup = (
  record: PerformanceScoreRecord,
  groupKey: WrittenExamStatsGroupKey,
) => {
  if (groupKey === "all") return record;
  const selectedItems = (record.items || []).filter((item, index) => {
    const meta = getWrittenExamItemMeta(item, index);
    return groupKey === "essay"
      ? meta.groupKey !== "objective"
      : meta.groupKey === groupKey;
  });
  if (!selectedItems.length) return null;
  const totalScore = getEnteredItemsTotalScore(selectedItems);
  const totalMaxScore = selectedItems.reduce((sum, item) => {
    const maxScore = getFiniteNumber(item.maxScore);
    return sum + (maxScore && maxScore > 0 ? maxScore : 0);
  }, 0);
  return {
    ...record,
    items: selectedItems,
    totalScore: totalScore ?? Number.NaN,
    totalMaxScore: roundScore(totalMaxScore),
  };
};

const getWrittenExamStatsRecordForGroups = (
  record: PerformanceScoreRecord,
  groupKeys: WrittenExamStatsGroupKey[],
) => {
  const groupKeySet = new Set(groupKeys);
  if (groupKeySet.has("all")) return record;
  const selectedItems = (record.items || []).filter((item, index) => {
    const meta = getWrittenExamItemMeta(item, index);
    if (groupKeySet.has(meta.groupKey as WrittenExamStatsGroupKey)) {
      return true;
    }
    return groupKeySet.has("essay") && meta.groupKey !== "objective";
  });
  if (!selectedItems.length) return null;
  const totalScore = getEnteredItemsTotalScore(selectedItems);
  const totalMaxScore = selectedItems.reduce((sum, item) => {
    const maxScore = getFiniteNumber(item.maxScore);
    return sum + (maxScore && maxScore > 0 ? maxScore : 0);
  }, 0);
  return {
    ...record,
    items: selectedItems,
    totalScore: totalScore ?? Number.NaN,
    totalMaxScore: roundScore(totalMaxScore),
  };
};

const filterWrittenExamStatsRecords = (
  records: PerformanceScoreRecord[],
  groupKey: WrittenExamStatsGroupKey,
) =>
  groupKey === "all"
    ? records
    : records
        .map((record) => getWrittenExamStatsRecordForGroup(record, groupKey))
        .filter((record): record is PerformanceScoreRecord => record !== null);

const getScoreStudentIdentityAliases = (
  source: Pick<
    PerformanceScoreRecord,
    "uid" | "grade" | "class" | "number" | "studentName"
  >,
) => {
  const uid = toText(source.uid);
  const grade = normalizeSchoolValue(source.grade);
  const classValue = normalizeSchoolValue(source.class);
  const number = normalizeSchoolValue(source.number);
  const studentName = normalizeStudentName(source.studentName);
  const aliases: string[] = [];

  if (uid) aliases.push(`uid:${uid}`);
  if (grade && classValue && number) {
    aliases.push(`school:${grade}:${classValue}:${number}`);
  }
  if (classValue && number && studentName) {
    aliases.push(`class-number-name:${classValue}:${number}:${studentName}`);
  }

  return Array.from(new Set(aliases));
};

const getScoreStudentPrimaryIdentityKey = (
  source: Pick<
    PerformanceScoreRecord,
    "uid" | "grade" | "class" | "number" | "studentName"
  >,
) =>
  getScoreStudentIdentityAliases(source)[0] ||
  `student:${normalizeSchoolValue(source.grade)}:${normalizeSchoolValue(
    source.class,
  )}:${normalizeSchoolValue(source.number)}:${normalizeStudentName(
    source.studentName,
  )}`;

const getManualScoreStudentIdentityKey = (
  source: Pick<
    PerformanceScoreRecord,
    "grade" | "class" | "number" | "studentName"
  >,
) => {
  const grade = normalizeSchoolValue(source.grade);
  const classValue = normalizeSchoolValue(source.class);
  const number = normalizeSchoolValue(source.number);
  const studentName = normalizeStudentName(source.studentName);
  if (!grade || !classValue || !number || !studentName) return "";
  return `manual:${grade}:${classValue}:${number}:${studentName}`;
};

const getScoreSyncIdentityKeys = (
  source: Pick<
    PerformanceScoreRecord,
    "uid" | "grade" | "class" | "number" | "studentName"
  >,
) => {
  const uid = toText(source.uid);
  const keys: string[] = [];
  if (uid) keys.push(`uid:${uid}`);
  const manualKey = getManualScoreStudentIdentityKey(source);
  if (manualKey) keys.push(manualKey);
  return keys;
};

const hasDisplayableScoreRecord = (record?: PerformanceScoreRecord) =>
  Boolean(
    record &&
    (isTransferredScoreRecord(record) || getEnteredTotalScore(record) !== null),
  );

const chooseClassSheetRecord = (
  current: PerformanceScoreRecord | undefined,
  next: PerformanceScoreRecord,
) => {
  if (!current) return next;
  const currentHasScore = hasDisplayableScoreRecord(current);
  const nextHasScore = hasDisplayableScoreRecord(next);
  if (!currentHasScore && nextHasScore) return next;
  if (currentHasScore && !nextHasScore) return current;
  if (!current.uid && next.uid) return next;
  return current;
};

const addRecordToClassSheetStudentMap = (
  studentMap: Map<string, ClassSheetStudent>,
  record: PerformanceScoreRecord,
  slot: "firstRecord" | "secondRecord",
) => {
  const aliases = getScoreSyncIdentityKeys(record).filter((alias) => {
    const existingUid = studentMap.get(alias)?.uid;
    return !record.uid || !existingUid || record.uid === existingUid;
  });
  const key =
    aliases.find((alias) => studentMap.has(alias)) ||
    aliases[0] ||
    `record:${slot}:${studentMap.size}`;
  const current = studentMap.get(key) || {
    uid: record.uid,
    grade: record.grade,
    class: record.class,
    number: record.number,
    studentName: record.studentName,
  };

  current.uid = current.uid || record.uid;
  current.grade = current.grade || record.grade;
  current.class = current.class || record.class;
  current.number = current.number || record.number;
  current.studentName = current.studentName || record.studentName;
  current[slot] = chooseClassSheetRecord(current[slot], record);
  studentMap.set(key, current);
  aliases.forEach((alias) => studentMap.set(alias, current));
};

const getClassSheetStudentsFromMap = (
  studentMap: Map<string, ClassSheetStudent>,
) =>
  Array.from(new Set(studentMap.values())).filter(
    (student) =>
      hasDisplayableScoreRecord(student.firstRecord) ||
      hasDisplayableScoreRecord(student.secondRecord),
  );

const getSummaryMaxScore = (
  records: PerformanceScoreRecord[],
  fallbackMaxScore: unknown,
) => {
  const fallback = getFiniteNumber(fallbackMaxScore);
  if (fallback !== null && fallback > 0) return fallback;
  const observed = records.reduce(
    (max, record) => Math.max(max, getRecordTotalMaxScore(record)),
    0,
  );
  return observed > 0 ? observed : 0;
};

const buildScoreSummary = (
  records: PerformanceScoreRecord[],
  maxScore: number,
): ScoreSummary => {
  const scores = records
    .map((record) => getEnteredTotalScore(record))
    .filter((score): score is number => score !== null);
  const total = roundScore(scores.reduce((sum, score) => sum + score, 0));
  const average = scores.length ? roundScore(total / scores.length) : null;
  return {
    count: scores.length,
    total,
    average,
    min: scores.length ? Math.min(...scores) : null,
    max: scores.length ? Math.max(...scores) : null,
    maxScore,
    percent:
      average !== null && maxScore > 0
        ? roundScore((average / maxScore) * 100)
        : null,
  };
};

const buildItemScoreSummary = (
  records: PerformanceScoreRecord[],
  itemIndex: number,
  maxScore: number,
): ScoreSummary => {
  const scores = records
    .map((record) => getEnteredItemScore(record.items?.[itemIndex]))
    .filter((score): score is number => score !== null);
  const total = roundScore(scores.reduce((sum, score) => sum + score, 0));
  const average = scores.length ? roundScore(total / scores.length) : null;
  return {
    count: scores.length,
    total,
    average,
    min: scores.length ? Math.min(...scores) : null,
    max: scores.length ? Math.max(...scores) : null,
    maxScore,
    percent:
      average !== null && maxScore > 0
        ? roundScore((average / maxScore) * 100)
        : null,
  };
};

const formatScoreStat = (value: number | null) =>
  value === null ? "-" : formatPerformanceScore(value);

const formatScoreStatWithUnit = (value: number | null) =>
  value === null ? "-" : `${formatScoreStat(value)}점`;

const formatPercentStat = (value: number | null) =>
  value === null ? "-" : `${formatPerformanceScore(value)}%`;

const formatDifferenceStat = (value: number | null) => {
  if (value === null) return "-";
  if (value > 0) return `+${formatPerformanceScore(value)}점`;
  return `${formatPerformanceScore(value)}점`;
};

const getDifferenceTextClass = (value: number | null) => {
  if (value === null || value === 0) return "text-slate-600";
  return value > 0 ? "text-blue-700" : "text-rose-700";
};

const compareSchoolValue = (a: unknown, b: unknown) => {
  const aNumber = getFiniteNumber(normalizeSchoolValue(a));
  const bNumber = getFiniteNumber(normalizeSchoolValue(b));
  if (aNumber !== null && bNumber !== null && aNumber !== bNumber) {
    return aNumber - bNumber;
  }
  return String(a || "").localeCompare(String(b || ""), "ko", {
    numeric: true,
  });
};

const sortStudentIdentityRows = <
  T extends {
    grade: string;
    class: string;
    number: string;
    studentName: string;
  },
>(
  rows: T[],
) =>
  [...rows].sort(
    (a, b) =>
      compareSchoolValue(a.grade, b.grade) ||
      compareSchoolValue(a.class, b.class) ||
      compareSchoolValue(a.number, b.number) ||
      String(a.studentName || "").localeCompare(
        String(b.studentName || ""),
        "ko",
        { numeric: true },
      ),
  );

const getWrittenExamStudentMergeKey = (record: PerformanceScoreRecord) => {
  const uid = toText(record.uid);
  if (uid) return `uid:${uid}`;
  return [
    "identity",
    normalizeSchoolValue(record.grade),
    normalizeSchoolValue(record.class),
    normalizeSchoolValue(record.number),
    normalizeStudentName(record.studentName),
  ].join(":");
};

const mergeWrittenExamScoreRecordsByStudent = (
  records: PerformanceScoreRecord[],
) => {
  const byStudent = new Map<
    string,
    {
      record: PerformanceScoreRecord;
      itemKeys: Set<string>;
    }
  >();

  records.forEach((record) => {
    const studentKey = getWrittenExamStudentMergeKey(record);
    const current =
      byStudent.get(studentKey) ||
      ({
        record: {
          ...record,
          items: [],
          totalScore: Number.NaN,
          totalMaxScore: 0,
        },
        itemKeys: new Set<string>(),
      } as {
        record: PerformanceScoreRecord;
        itemKeys: Set<string>;
      });

    (record.items || []).forEach((item, index) => {
      const meta = getWrittenExamItemMeta(item, index);
      if (current.itemKeys.has(meta.key)) return;
      current.itemKeys.add(meta.key);
      current.record.items = [...(current.record.items || []), item];
    });

    byStudent.set(studentKey, current);
  });

  return sortStudentIdentityRows(
    Array.from(byStudent.values()).map(({ record }) => {
      const items = record.items || [];
      const totalScore = getEnteredItemsTotalScore(items);
      const totalMaxScore = items.reduce((sum, item) => {
        const maxScore = getFiniteNumber(item.maxScore);
        return sum + (maxScore && maxScore > 0 ? maxScore : 0);
      }, 0);
      return {
        ...record,
        items,
        totalScore: totalScore ?? Number.NaN,
        totalMaxScore: roundScore(totalMaxScore),
        enteredScoreCount: getEnteredItemScoreCount(items),
      };
    }),
  );
};

const buildScoreListSummaryStudents = (
  firstRecords: PerformanceScoreRecord[],
  secondRecords: PerformanceScoreRecord[],
) => {
  const studentMap = new Map<string, ClassSheetStudent>();

  firstRecords.forEach((record) =>
    addRecordToClassSheetStudentMap(studentMap, record, "firstRecord"),
  );
  secondRecords.forEach((record) =>
    addRecordToClassSheetStudentMap(studentMap, record, "secondRecord"),
  );
  return sortStudentIdentityRows(getClassSheetStudentsFromMap(studentMap));
};

const buildAssessmentContributionSummaries = (
  students: ClassSheetStudent[],
  params: {
    firstMaxScore: number;
    secondMaxScore: number;
  },
) => {
  const byClass = new Map<string, ClassSheetStudent[]>();
  students.forEach((student) => {
    const classValue = normalizeSchoolValue(student.class);
    if (!classValue) return;
    byClass.set(classValue, [...(byClass.get(classValue) || []), student]);
  });

  return Array.from(byClass.entries())
    .map(([classValue, classStudents]): AssessmentContributionSummary => {
      const scorableStudents = classStudents.filter(
        (student) =>
          !isTransferredScoreRecord(student.firstRecord) &&
          !isTransferredScoreRecord(student.secondRecord),
      );
      const first = buildScoreSummary(
        scorableStudents
          .map((student) => student.firstRecord)
          .filter((record): record is PerformanceScoreRecord =>
            Boolean(record),
          ),
        params.firstMaxScore,
      );
      const second = buildScoreSummary(
        scorableStudents
          .map((student) => student.secondRecord)
          .filter((record): record is PerformanceScoreRecord =>
            Boolean(record),
          ),
        params.secondMaxScore,
      );
      const combinedScores = scorableStudents
        .map((student) => {
          const firstScore = student.firstRecord
            ? getEnteredTotalScore(student.firstRecord)
            : null;
          const secondScore = student.secondRecord
            ? getEnteredTotalScore(student.secondRecord)
            : null;
          return firstScore !== null || secondScore !== null
            ? {
                firstScore: firstScore ?? 0,
                secondScore: secondScore ?? 0,
              }
            : null;
        })
        .filter(
          (
            score,
          ): score is {
            firstScore: number;
            secondScore: number;
          } => score !== null,
        );
      const combinedCount = combinedScores.length;
      const firstTotal = roundScore(
        combinedScores.reduce((sum, score) => sum + score.firstScore, 0),
      );
      const secondTotal = roundScore(
        combinedScores.reduce((sum, score) => sum + score.secondScore, 0),
      );
      const contributionTotal = roundScore(firstTotal + secondTotal);
      const firstAverage = combinedCount
        ? roundScore(firstTotal / combinedCount)
        : null;
      const secondAverage = combinedCount
        ? roundScore(secondTotal / combinedCount)
        : null;
      const combinedAverage = combinedCount
        ? roundScore(contributionTotal / combinedCount)
        : null;
      return {
        classValue,
        first,
        second,
        firstAverage,
        secondAverage,
        combinedAverage,
        combinedCount,
      };
    })
    .sort((a, b) => compareSchoolValue(a.classValue, b.classValue));
};

const buildWrittenExamContributionSummaries = (
  records: PerformanceScoreRecord[],
  params: {
    firstMaxScore: number;
    secondMaxScore: number;
    firstGroupKeys?: WrittenExamStatsGroupKey[];
    secondGroupKeys?: WrittenExamStatsGroupKey[];
  },
) => {
  const firstGroupKeys = params.firstGroupKeys || ["1"];
  const secondGroupKeys = params.secondGroupKeys || ["2"];
  const byClass = new Map<string, PerformanceScoreRecord[]>();
  records.forEach((record) => {
    const classValue = normalizeSchoolValue(record.class);
    if (!classValue || isTransferredScoreRecord(record)) return;
    byClass.set(classValue, [...(byClass.get(classValue) || []), record]);
  });

  return Array.from(byClass.entries())
    .map(([classValue, classRecords]): AssessmentContributionSummary => {
      const firstRecords = classRecords
        .map((record) =>
          getWrittenExamStatsRecordForGroups(record, firstGroupKeys),
        )
        .filter((record): record is PerformanceScoreRecord => record !== null);
      const secondRecords = classRecords
        .map((record) =>
          getWrittenExamStatsRecordForGroups(record, secondGroupKeys),
        )
        .filter((record): record is PerformanceScoreRecord => record !== null);
      const first = buildScoreSummary(firstRecords, params.firstMaxScore);
      const second = buildScoreSummary(secondRecords, params.secondMaxScore);
      const combinedScores = classRecords
        .map((record) => {
          const firstRecord = getWrittenExamStatsRecordForGroups(
            record,
            firstGroupKeys,
          );
          const secondRecord = getWrittenExamStatsRecordForGroups(
            record,
            secondGroupKeys,
          );
          const firstScore = firstRecord
            ? getEnteredTotalScore(firstRecord)
            : null;
          const secondScore = secondRecord
            ? getEnteredTotalScore(secondRecord)
            : null;
          return firstScore !== null || secondScore !== null
            ? {
                firstScore: firstScore ?? 0,
                secondScore: secondScore ?? 0,
              }
            : null;
        })
        .filter(
          (
            score,
          ): score is {
            firstScore: number;
            secondScore: number;
          } => score !== null,
        );
      const combinedCount = combinedScores.length;
      const firstTotal = roundScore(
        combinedScores.reduce((sum, score) => sum + score.firstScore, 0),
      );
      const secondTotal = roundScore(
        combinedScores.reduce((sum, score) => sum + score.secondScore, 0),
      );
      const contributionTotal = roundScore(firstTotal + secondTotal);
      const firstAverage = combinedCount
        ? roundScore(firstTotal / combinedCount)
        : null;
      const secondAverage = combinedCount
        ? roundScore(secondTotal / combinedCount)
        : null;
      const combinedAverage = combinedCount
        ? roundScore(contributionTotal / combinedCount)
        : null;
      return {
        classValue,
        first,
        second,
        firstAverage,
        secondAverage,
        combinedAverage,
        combinedCount,
      };
    })
    .sort((a, b) => compareSchoolValue(a.classValue, b.classValue));
};
const compareNullableNumber = (a: number | null, b: number | null) => {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
};

const compareScoreListRecords = (
  a: PerformanceScoreRecord,
  b: PerformanceScoreRecord,
  key: ScoreListSortKey,
) => {
  if (key === "grade") return compareSchoolValue(a.grade, b.grade);
  if (key === "class") return compareSchoolValue(a.class, b.class);
  if (key === "number") return compareSchoolValue(a.number, b.number);
  if (key === "studentName") {
    return String(a.studentName || "").localeCompare(
      String(b.studentName || ""),
      "ko",
      { numeric: true },
    );
  }
  if (key === "totalScore") {
    return compareNullableNumber(
      getEnteredTotalScore(a),
      getEnteredTotalScore(b),
    );
  }
  const itemIndex = Number(key.replace("item-", ""));
  return compareNullableNumber(
    getEnteredItemScore(a.items?.[itemIndex]),
    getEnteredItemScore(b.items?.[itemIndex]),
  );
};

const compareScoreRecordIdentity = (
  a: PerformanceScoreRecord,
  b: PerformanceScoreRecord,
) =>
  compareSchoolValue(a.grade, b.grade) ||
  compareSchoolValue(a.class, b.class) ||
  compareSchoolValue(a.number, b.number) ||
  String(a.studentName || "").localeCompare(String(b.studentName || ""), "ko", {
    numeric: true,
  });

const sortScoreListRecords = (
  records: PerformanceScoreRecord[],
  sort: SortState<ScoreListSortKey>,
) =>
  records
    .map((record, index) => ({ record, index }))
    .sort((a, b) => {
      const compared = compareScoreListRecords(a.record, b.record, sort.key);
      if (compared !== 0) {
        return sort.direction === "asc" ? compared : -compared;
      }
      return (
        compareScoreRecordIdentity(a.record, b.record) || a.index - b.index
      );
    })
    .map(({ record }) => record);

const getScoreListSummarySortScore = (
  student: ClassSheetStudent,
  key: ScoreListSortKey,
) => {
  const academicStatus =
    getAcademicStatusLabel(student.firstRecord) ||
    getAcademicStatusLabel(student.secondRecord);
  if (academicStatus) return null;

  const firstScore = student.firstRecord
    ? getEnteredTotalScore(student.firstRecord)
    : null;
  const secondScore = student.secondRecord
    ? getEnteredTotalScore(student.secondRecord)
    : null;

  if (key === "item-0") return firstScore;
  if (key === "item-1") return secondScore;
  if (key === "totalScore") {
    return firstScore !== null || secondScore !== null
      ? roundScore((firstScore ?? 0) + (secondScore ?? 0))
      : null;
  }
  return null;
};

const compareScoreListSummaryStudents = (
  a: ClassSheetStudent,
  b: ClassSheetStudent,
  key: ScoreListSortKey,
) => {
  if (key === "grade") return compareSchoolValue(a.grade, b.grade);
  if (key === "class") return compareSchoolValue(a.class, b.class);
  if (key === "number") return compareSchoolValue(a.number, b.number);
  if (key === "studentName") {
    return String(a.studentName || "").localeCompare(
      String(b.studentName || ""),
      "ko",
      { numeric: true },
    );
  }
  return compareNullableNumber(
    getScoreListSummarySortScore(a, key),
    getScoreListSummarySortScore(b, key),
  );
};

const sortScoreListSummaryStudents = (
  students: ClassSheetStudent[],
  sort: SortState<ScoreListSortKey>,
) =>
  students
    .map((student, index) => ({ student, index }))
    .sort((a, b) => {
      const compared = compareScoreListSummaryStudents(
        a.student,
        b.student,
        sort.key,
      );
      if (compared !== 0) {
        return sort.direction === "asc" ? compared : -compared;
      }
      return (
        compareSchoolValue(a.student.grade, b.student.grade) ||
        compareSchoolValue(a.student.class, b.student.class) ||
        compareSchoolValue(a.student.number, b.student.number) ||
        String(a.student.studentName || "").localeCompare(
          String(b.student.studentName || ""),
          "ko",
          { numeric: true },
        ) ||
        a.index - b.index
      );
    })
    .map(({ student }) => student);

const compareClassScoreSummaries = (
  a: ClassScoreSummary,
  b: ClassScoreSummary,
  key: ClassStatsSortKey,
) => {
  if (key === "class") return compareSchoolValue(a.classValue, b.classValue);
  if (key === "count") return a.count - b.count;
  if (key === "average") return compareNullableNumber(a.average, b.average);
  if (key === "max") return compareNullableNumber(a.max, b.max);
  if (key === "min") return compareNullableNumber(a.min, b.min);
  if (key === "difference")
    return compareNullableNumber(a.difference, b.difference);
  return compareNullableNumber(a.percent, b.percent);
};

const sortClassScoreSummaries = (
  summaries: ClassScoreSummary[],
  sort: SortState<ClassStatsSortKey>,
) =>
  summaries
    .map((summary, index) => ({ summary, index }))
    .sort((a, b) => {
      const compared = compareClassScoreSummaries(
        a.summary,
        b.summary,
        sort.key,
      );
      if (compared !== 0) {
        return sort.direction === "asc" ? compared : -compared;
      }
      return (
        compareSchoolValue(a.summary.classValue, b.summary.classValue) ||
        a.index - b.index
      );
    })
    .map(({ summary }) => summary);

const getRecordTotalScores = (records: PerformanceScoreRecord[]) =>
  records
    .map((record) => getEnteredTotalScore(record))
    .filter((score): score is number => score !== null);

const SCORE_STATS_TOP_STUDENT_LIMIT = 10;
const SCORE_STATS_SCORE_EPSILON = 0.0001;

const getScoreStatsStudent = (
  record: PerformanceScoreRecord,
  totalMaxScore: number,
  index: number,
): ScoreStatsStudent | null => {
  const score = getEnteredTotalScore(record);
  const recordMaxScore = getRecordTotalMaxScore(record) || totalMaxScore;
  if (score === null || recordMaxScore <= 0) return null;

  return {
    key: getScoreStudentPrimaryIdentityKey(record) || `record-${index}`,
    grade: normalizeSchoolValue(record.grade),
    class: normalizeSchoolValue(record.class),
    number: normalizeSchoolValue(record.number),
    studentName: toText(record.studentName) || "이름 없음",
    score,
    maxScore: recordMaxScore,
    percent: roundScore((score / recordMaxScore) * 100),
  };
};

const compareScoreStatsStudentIdentity = (
  a: ScoreStatsStudent,
  b: ScoreStatsStudent,
) =>
  compareSchoolValue(a.grade, b.grade) ||
  compareSchoolValue(a.class, b.class) ||
  compareSchoolValue(a.number, b.number) ||
  a.studentName.localeCompare(b.studentName, "ko", { numeric: true });

const compareScoreStatsStudentScore = (
  a: ScoreStatsStudent,
  b: ScoreStatsStudent,
) =>
  b.percent - a.percent ||
  b.score - a.score ||
  compareScoreStatsStudentIdentity(a, b);

const buildScoreStatsStudents = (
  records: PerformanceScoreRecord[],
  totalMaxScore: number,
) => {
  const byStudent = new Map<string, ScoreStatsStudent>();
  records.forEach((record, index) => {
    const student = getScoreStatsStudent(record, totalMaxScore, index);
    if (!student) return;

    const current = byStudent.get(student.key);
    if (!current || compareScoreStatsStudentScore(student, current) < 0) {
      byStudent.set(student.key, student);
    }
  });
  return Array.from(byStudent.values()).sort(compareScoreStatsStudentScore);
};

const isPerfectScoreStatsStudent = (student: ScoreStatsStudent) =>
  Math.abs(student.score - student.maxScore) <= SCORE_STATS_SCORE_EPSILON;

const isNinetiesScoreStatsStudent = (student: ScoreStatsStudent) =>
  student.percent >= 90 && student.percent < 100 - SCORE_STATS_SCORE_EPSILON;

const getScoreStatsPerfectLabel = (totalMaxScore: number) =>
  Math.abs(totalMaxScore - 100) <= SCORE_STATS_SCORE_EPSILON
    ? "100점"
    : `${formatPerformanceScore(totalMaxScore)}점 만점`;

const getScoreStatsNinetiesLabel = (totalMaxScore: number) =>
  Math.abs(totalMaxScore - 100) <= SCORE_STATS_SCORE_EPSILON
    ? "90점대"
    : "90%대";

const formatScoreStatsStudentIdentity = (student: ScoreStatsStudent) =>
  [
    student.grade ? `${student.grade}학년` : "",
    student.class ? `${student.class}반` : "",
    student.number ? `${student.number}번` : "",
    student.studentName,
  ]
    .filter(Boolean)
    .join(" ");

const formatScoreStatsStudentScore = (student: ScoreStatsStudent) =>
  Math.abs(student.maxScore - 100) <= SCORE_STATS_SCORE_EPSILON
    ? `${formatPerformanceScore(student.score)}점`
    : `${formatPerformanceScore(student.score)} / ${formatPerformanceScore(
        student.maxScore,
      )}점`;

const buildNormalCurveSummary = (
  records: PerformanceScoreRecord[],
  maxScore: number,
): NormalCurveSummary => {
  const scores = getRecordTotalScores(records);
  if (scores.length < 2 || maxScore <= 0) {
    return {
      count: scores.length,
      mean: scores.length === 1 ? scores[0] : null,
      standardDeviation: null,
      points: [],
    };
  }

  const mean = scores.reduce((sum, score) => sum + score, 0) / scores.length;
  const variance =
    scores.reduce((sum, score) => sum + (score - mean) ** 2, 0) / scores.length;
  const standardDeviation = Math.sqrt(variance);
  if (!Number.isFinite(standardDeviation) || standardDeviation <= 0) {
    return {
      count: scores.length,
      mean: roundScore(mean),
      standardDeviation: null,
      points: [],
    };
  }

  const pointCount = 72;
  const points = Array.from({ length: pointCount }, (_, index) => {
    const x = (maxScore * index) / (pointCount - 1);
    const y =
      (1 / (standardDeviation * Math.sqrt(2 * Math.PI))) *
      Math.exp(-0.5 * ((x - mean) / standardDeviation) ** 2);
    return { x, y };
  });

  return {
    count: scores.length,
    mean: roundScore(mean),
    standardDeviation: roundScore(standardDeviation),
    points,
  };
};

const buildNormalCurvePath = (
  curve: NormalCurveSummary,
  maxScore: number,
  maxDensity: number,
  width: number,
  height: number,
) => {
  if (!curve.points.length || maxScore <= 0 || maxDensity <= 0) return "";
  const paddingX = 10;
  const paddingY = 14;
  const graphWidth = width - paddingX * 2;
  const graphHeight = height - paddingY * 2;
  return curve.points
    .map((point, index) => {
      const x = paddingX + (point.x / maxScore) * graphWidth;
      const y = height - paddingY - (point.y / maxDensity) * graphHeight;
      return `${index === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
};

const getRosterRowEnteredScoreCount = (row: PerformanceScoreRosterRow) => {
  const enteredScoreCount = getFiniteNumber(row.enteredScoreCount);
  if (row.enteredScoreCount !== undefined)
    return enteredScoreCount === null ? 0 : Math.max(0, enteredScoreCount);
  // Older rows predate the count field. Use the student's entered-score
  // contract so real zero scores survive roster reads and document recovery.
  if (!hasEnteredPerformanceScore(row)) return 0;
  return (
    (row.items || []).filter((item) =>
      hasEnteredPerformanceScore({ items: [item] }),
    ).length || 1
  );
};

const getEnteredItemScoreCount = (items: PerformanceScoreRecord["items"]) =>
  (items || []).filter((item) => getEnteredItemScore(item) !== null).length;

const getScoreRecordEnteredScoreCount = (
  record: PerformanceScoreRecord & { enteredScoreCount?: number },
  itemsOverride?: PerformanceScoreRecord["items"],
) => {
  const academicStatus = getAcademicStatusLabel(record);
  if (academicStatus) return 1;

  const items = itemsOverride || record.items || [];
  const enteredItemCount = getEnteredItemScoreCount(items);
  if (enteredItemCount > 0) return enteredItemCount;

  const storedCount = getFiniteNumber(record.enteredScoreCount);
  const totalScore = getFiniteNumber(record.totalScore);
  if (storedCount !== null && storedCount > 0 && totalScore !== null) {
    return Math.max(1, Math.round(storedCount));
  }
  return totalScore !== null && totalScore > 0 ? 1 : 0;
};

const getScoreRecordFallbackTotalScore = (
  record: PerformanceScoreRecord & { enteredScoreCount?: number },
) => {
  const totalScore = getFiniteNumber(record.totalScore);
  if (getScoreRecordEnteredScoreCount(record) > 0 && totalScore !== null) {
    return roundScore(totalScore);
  }
  return getEnteredTotalScore(record);
};

const rosterRowHasScore = (row: PerformanceScoreRosterRow) => {
  if (isTransferredRosterRow(row)) return true;
  return getRosterRowEnteredScoreCount(row) > 0;
};

const isManualRosterRow = (row?: PerformanceScoreRosterRow | null) =>
  Boolean(
    row &&
    !row.uid &&
    (row.isManual || toText(row.matchMessage) === MANUAL_SCORE_ROW_MESSAGE),
  );

const getRosterRowsForStorage = (rows: PerformanceScoreRosterRow[]) =>
  rows.map((row) => ({
    ...row,
    items: getRosterRowItemsForStorage(row.items, {
      preserveObjectiveItems: isManualRosterRow(row),
    }),
  }));

const getCompactObjectiveRosterRowsForStorage = (
  rows: PerformanceScoreRosterRow[],
) =>
  rows.map((row) => ({
    ...row,
    items: [],
  }));

const shouldShowRosterRowInScoreList = (row: PerformanceScoreRosterRow) =>
  rosterRowHasScore(row) || isManualRosterRow(row);

const buildRecordFromRosterRow = (
  roster: PerformanceScoreRoster,
  row: PerformanceScoreRosterRow,
): PerformanceScoreRecord => {
  const hasScore = rosterRowHasScore(row);
  const academicStatus = getAcademicStatusLabel(row);
  const hasAcademicStatus = Boolean(academicStatus);
  const record = {
    id: roster.id,
    scoreKind: normalizePerformanceScoreKind(roster.scoreKind),
    ...(roster.scoreContentKind
      ? { scoreContentKind: roster.scoreContentKind }
      : {}),
    rosterId: roster.id,
    title: roster.title,
    subject: roster.subject,
    ...(roster.assessmentOrder
      ? { assessmentOrder: roster.assessmentOrder }
      : {}),
    academicYear: roster.academicYear,
    semester: roster.semester,
    grade: row.grade,
    class: row.class,
    number: row.number,
    studentName: row.studentName,
    uid: row.uid,
    items: hasAcademicStatus
      ? (roster.items || []).map((item) => buildScoreItemFromDefinition(item))
      : Array.isArray(row.items)
        ? row.items
        : [],
    enteredScoreCount: isPerformanceMovementRecord({
      scoreKind: roster.scoreKind,
      academicStatus,
    })
      ? 0
      : getRosterRowEnteredScoreCount(row),
    totalScore:
      hasScore && !hasAcademicStatus ? Number(row.totalScore || 0) : Number.NaN,
    totalMaxScore: row.totalMaxScore || roster.totalMaxScore || 0,
    feedback: row.feedback || "",
    evidence: row.evidence || row.feedback || "",
    sourceFileName: roster.sourceFileName,
    ...getAcademicStatusRecordMeta(academicStatus),
  } as PerformanceScoreRecord & TransferScoreMeta;
  return record;
};

const buildStudentScoreDocumentPayload = (
  roster: PerformanceScoreRoster,
  row: PerformanceScoreRosterRow,
  timestamp: ReturnType<typeof serverTimestamp>,
  scope: { year: string; semester: string },
): PerformanceScoreRecord | null => {
  if (!row.uid) return null;
  const record = buildRecordFromRosterRow(roster, row);
  const rowTotalScore = getFiniteNumber(row.totalScore);
  if (!hasDisplayableScoreRecord(record) && !rosterRowHasScore(row)) {
    return null;
  }

  const academicStatus = getAcademicStatusLabel(record);
  const hasAcademicStatus = Boolean(academicStatus);
  const items = (record.items || []).map((item) =>
    hasAcademicStatus
      ? {
          ...item,
          score: 0,
          scoreEntered: false,
        }
      : item,
  );
  const itemTotalScore = getEnteredItemsTotalScore(items);
  const totalScore = hasAcademicStatus
    ? 0
    : (itemTotalScore ??
      (rowTotalScore === null ? null : roundScore(rowTotalScore)));

  if (!hasAcademicStatus && totalScore === null) return null;

  return {
    scoreKind: normalizePerformanceScoreKind(roster.scoreKind),
    rosterId: roster.id,
    title: roster.title,
    subject: roster.subject,
    ...(roster.assessmentOrder
      ? { assessmentOrder: roster.assessmentOrder }
      : {}),
    academicYear: roster.academicYear || scope.year,
    semester: roster.semester || scope.semester,
    grade: row.grade,
    class: row.class,
    number: row.number,
    studentName: row.studentName,
    uid: row.uid,
    items,
    enteredScoreCount: getRosterRowEnteredScoreCount(row),
    totalScore: totalScore ?? 0,
    totalMaxScore: row.totalMaxScore || roster.totalMaxScore || 0,
    feedback: String(row.feedback || "").slice(0, 1000),
    evidence: String(row.evidence || row.feedback || "").slice(0, 1000),
    sourceFileName: roster.sourceFileName,
    uploadedBy: roster.uploadedBy || "",
    uploadedByEmail: roster.uploadedByEmail || "",
    uploadedAt: roster.createdAt || timestamp,
    updatedAt: timestamp,
    ...getAcademicStatusRecordMeta(academicStatus),
  };
};

const cloneScoreListRecords = (records: ScoreListRecord[]) =>
  records.map((record) => ({
    ...record,
    items: (record.items || []).map((item) => ({ ...item })),
    confirmation: record.confirmation
      ? { ...record.confirmation }
      : record.confirmation,
  }));

const getRosterRowLocalKey = (
  rosterId: string,
  row: PerformanceScoreRosterRow,
) => `row:${rosterId}:${row.rowNumber}`;

const getScoreListRecordKey = (record: PerformanceScoreRecord) =>
  record.uid
    ? `uid:${record.uid}:${record.id || record.rosterId || ""}`
    : (record as ScoreListRecord).localKey ||
      `manual:${record.id || record.rosterId || ""}:${record.grade}:${record.class}:${record.number}:${record.studentName}`;

const isManualScoreListRecord = (record: PerformanceScoreRecord) => !record.uid;

const isNewManualScoreListRecord = (record: PerformanceScoreRecord) =>
  isManualScoreListRecord(record) &&
  Boolean((record as ScoreListRecord).localKey?.startsWith("manual:"));

const isEmptyManualScoreListRecord = (record: PerformanceScoreRecord) =>
  isManualScoreListRecord(record) &&
  !isTransferredScoreRecord(record) &&
  !normalizeSchoolValue(record.number) &&
  !normalizeStudentName(record.studentName) &&
  getEnteredTotalScore(record) === null &&
  !String(record.evidence || record.feedback || "").trim();

const createManualScoreListRecord = (
  roster: PerformanceScoreRoster,
  params: {
    year: string;
    semester: string;
    grade: string;
    classValue: string;
    localKey: string;
  },
): ScoreListRecord => ({
  id: roster.id,
  scoreKind: normalizePerformanceScoreKind(roster.scoreKind),
  rosterId: roster.id,
  title: roster.title,
  subject: roster.subject,
  ...(roster.assessmentOrder
    ? { assessmentOrder: roster.assessmentOrder }
    : {}),
  academicYear: roster.academicYear || params.year,
  semester: roster.semester || params.semester,
  grade: normalizeSchoolValue(params.grade),
  class: normalizeSchoolValue(params.classValue),
  number: "",
  studentName: "",
  uid: "",
  items: (roster.items || []).map((item) => buildScoreItemFromDefinition(item)),
  enteredScoreCount: 0,
  totalScore: Number.NaN,
  totalMaxScore: roster.totalMaxScore || 0,
  feedback: "",
  evidence: "",
  sourceFileName: roster.sourceFileName,
  uploadedBy: roster.uploadedBy,
  uploadedByEmail: roster.uploadedByEmail,
  uploadedAt: roster.createdAt,
  scoreSource: "roster-row",
  scoreDocumentExists: false,
  localKey: params.localKey,
  isManual: true,
});

const buildScoreListRecordFromRosterRow = (
  roster: PerformanceScoreRoster,
  row: PerformanceScoreRosterRow,
): ScoreListRecord => ({
  ...buildRecordFromRosterRow(roster, row),
  localKey: getRosterRowLocalKey(roster.id, row),
  rosterRowNumber: row.rowNumber,
  scoreSource: "roster-row",
  scoreDocumentExists: false,
  ...(isManualRosterRow(row) ? { isManual: true } : {}),
});

// An earlier numeric score or signature in the student's document must never
// override the roster's current (or semester-archived) movement classification.
const projectScoreDocumentForRosterRow = (
  roster: PerformanceScoreRoster,
  row: PerformanceScoreRosterRow,
  stored?: ScoreListRecord,
): ScoreListRecord => {
  if (
    !stored ||
    isPerformanceMovementRecord({
      scoreKind: roster.scoreKind,
      academicStatus: getAcademicStatusLabel(row),
    })
  ) {
    return buildScoreListRecordFromRosterRow(roster, row);
  }
  const archivedActive =
    normalizePerformanceScoreKind(roster.scoreKind) === "performance" &&
    row.enrollmentStatus === "active";
  return {
    ...clearLegacyScoreEnrollmentForActiveStudent(stored, archivedActive),
    grade: row.grade,
    class: row.class,
    number: row.number,
    studentName: row.studentName,
  };
};

// A transfer changes enrollment, not scores earned before the transfer. Keep
// this read-only export projection separate from score editing and signing.
const projectClassSheetScoreDocumentForRosterRow = (
  roster: PerformanceScoreRoster,
  row: PerformanceScoreRosterRow,
  stored?: ScoreListRecord,
): ScoreListRecord => {
  const academicStatus = getAcademicStatusLabel(row);
  if (
    !isPerformanceMovementRecord({
      scoreKind: roster.scoreKind,
      academicStatus,
    })
  ) {
    return projectScoreDocumentForRosterRow(roster, row, stored);
  }
  const source = stored || row;
  const projected = buildScoreListRecordFromRosterRow(roster, row);
  if (!hasEnteredPerformanceScore(source)) return projected;
  return {
    ...projected,
    items: source.items || [],
    enteredScoreCount:
      source.enteredScoreCount ??
      Math.max(
        1,
        (source.items || []).filter(
          (item) => getEnteredItemScore(item) !== null,
        ).length,
      ),
    totalScore: Number(source.totalScore),
    totalMaxScore: source.totalMaxScore || roster.totalMaxScore,
    ...getAcademicStatusRecordMeta(academicStatus),
  };
};

const shouldIncludeRosterRowInScoreList = (row: PerformanceScoreRosterRow) =>
  Boolean(row.uid) || shouldShowRosterRowInScoreList(row);

const buildScoreListRecordsFromRosterRows = (roster: PerformanceScoreRoster) =>
  sortStudentIdentityRows(
    (roster.rows || [])
      .filter((row) => shouldIncludeRosterRowInScoreList(row))
      .map((row) => buildScoreListRecordFromRosterRow(roster, row)),
  );

const buildScoreListRecordFromDocument = (
  id: string,
  data: PerformanceScoreRecord,
): ScoreListRecord => ({
  id,
  ...data,
  items: Array.isArray(data.items) ? data.items : [],
  scoreSource: "student-doc",
  scoreDocumentExists: true,
});

const shouldUseScoreDocumentForRoster = (
  record: PerformanceScoreRecord,
  roster: PerformanceScoreRoster,
) => {
  if (record.rosterId && record.rosterId !== roster.id) return false;
  if (
    record.scoreKind &&
    normalizePerformanceScoreKind(record.scoreKind) !==
      normalizePerformanceScoreKind(roster.scoreKind)
  ) {
    return false;
  }
  if (
    record.academicYear &&
    roster.academicYear &&
    String(record.academicYear || "") !== String(roster.academicYear)
  ) {
    return false;
  }
  if (
    record.semester &&
    roster.semester &&
    String(record.semester || "") !== roster.semester
  ) {
    return false;
  }
  return true;
};

const clonePerformanceScoreConfirmation = (
  confirmation: PerformanceScoreConfirmation,
): PerformanceScoreConfirmation => ({
  ...confirmation,
});

const clonePerformanceScoreConfirmationMap = (
  confirmationsByUid: Map<string, PerformanceScoreConfirmation>,
) =>
  new Map(
    [...confirmationsByUid.entries()].map(([uid, confirmation]) => [
      uid,
      clonePerformanceScoreConfirmation(confirmation),
    ]),
  );

const getRecordItemsForRoster = (
  record: PerformanceScoreRecord,
  roster: PerformanceScoreRoster,
) =>
  (roster.items || []).map((item, index) => {
    const existing = record.items?.[index];
    const existingScore = getFiniteNumber(existing?.score);
    const existingMaxScore = getFiniteNumber(existing?.maxScore);
    const shortName = existing?.shortName || item.shortName;
    const ratio = existing?.ratio ?? item.ratio;
    const baseItem = getScoreItemBasePayload({
      name: existing?.name || item.name,
      shortName,
      itemKey: existing?.itemKey || item.itemKey,
      groupKey: existing?.groupKey || item.groupKey,
      groupLabel: existing?.groupLabel || item.groupLabel,
      examSection: existing?.examSection || item.examSection,
      questionNumber: existing?.questionNumber ?? item.questionNumber,
      correctAnswer: existing?.correctAnswer || item.correctAnswer,
      studentAnswer: existing?.studentAnswer || item.studentAnswer,
      answerCorrect:
        typeof existing?.answerCorrect === "boolean"
          ? existing.answerCorrect
          : item.answerCorrect,
      answerStatus: existing?.answerStatus || item.answerStatus,
      answerChoices: existing?.answerChoices || item.answerChoices,
      maxScore: existingMaxScore === null ? item.maxScore : existing?.maxScore,
      ratio,
      feedback:
        existing?.feedback ||
        ("feedback" in item && typeof item.feedback === "string"
          ? item.feedback
          : undefined),
    });
    return {
      ...baseItem,
      score: existingScore === null ? 0 : roundScore(existingScore),
      maxScore:
        existingMaxScore === null
          ? roundScore(Number(item.maxScore || 0))
          : roundScore(existingMaxScore),
      scoreEntered:
        existing?.scoreEntered === false ? false : existingScore !== null,
    };
  });

const normalizeScoreRecordForIntegerEdit = (
  record: ScoreListRecord,
): ScoreListRecord => {
  if (isTransferredScoreRecord(record)) return record;
  const items = (record.items || []).map((item) => {
    const score =
      item.scoreEntered === false ? null : toScoreEditInteger(item.score);
    return {
      ...item,
      score: score ?? 0,
      scoreEntered: score !== null,
    };
  });
  const itemTotalScore = getEnteredItemsTotalScore(items);
  const enteredScoreCount = getScoreRecordEnteredScoreCount(record, items);
  return {
    ...record,
    items,
    enteredScoreCount,
    totalScore:
      itemTotalScore ??
      (enteredScoreCount > 0
        ? (getScoreRecordFallbackTotalScore(record) ?? Number.NaN)
        : Number.NaN),
  };
};

const prepareScoreListRecordForInstantEdit = (
  record: ScoreListRecord,
): ScoreListRecord => {
  const normalized = normalizeScoreRecordForIntegerEdit(record);
  if (!normalized.uid || normalized.scoreDocumentExists === true) {
    return normalized;
  }
  return {
    ...normalized,
    scoreDocumentExists: true,
  };
};

const serializeScoreRecordForEdit = (
  record: PerformanceScoreRecord | undefined,
) => {
  if (!record) return "";
  return JSON.stringify({
    uid: record.uid || "",
    rosterId: record.rosterId || record.id || "",
    grade: normalizeSchoolValue(record.grade),
    class: normalizeSchoolValue(record.class),
    number: normalizeSchoolValue(record.number),
    studentName: normalizeStudentName(record.studentName),
    academicStatus: getAcademicStatusLabel(record),
    items: (record.items || []).map((item) => ({
      ...getScoreItemBasePayload(item),
      score: item.scoreEntered === false ? null : getEnteredItemScore(item),
      scoreEntered: item.scoreEntered !== false,
    })),
    enteredScoreCount: getScoreRecordEnteredScoreCount(record),
    totalScore: getEnteredTotalScore(record),
    totalMaxScore: getRecordTotalMaxScore(record),
    feedback: String(record.feedback || ""),
    evidence: String(record.evidence || record.feedback || ""),
    isTransferred: isTransferredScoreRecord(record),
  });
};

const hasScoreRecordChanged = (
  before: PerformanceScoreRecord | undefined,
  after: PerformanceScoreRecord,
) => serializeScoreRecordForEdit(before) !== serializeScoreRecordForEdit(after);

const needsStudentScoreDocumentSync = (record: ScoreListRecord) =>
  Boolean(
    record.uid &&
    record.scoreDocumentExists === false &&
    (hasDisplayableScoreRecord(record) ||
      getScoreRecordEnteredScoreCount(record) > 0),
  );

const buildRosterRowFromScoreRecord = (
  row: PerformanceScoreRosterRow,
  record: PerformanceScoreRecord,
  roster: PerformanceScoreRoster,
): PerformanceScoreRosterRow => {
  const academicStatus = getAcademicStatusLabel(record);
  const hasAcademicStatus = Boolean(academicStatus);
  const manual =
    !record.uid &&
    (Boolean((record as ScoreListRecord).isManual) || isManualRosterRow(row));
  const items = getRecordItemsForRoster(record, roster).map((item) =>
    hasAcademicStatus
      ? {
          ...item,
          score: 0,
          scoreEntered: false,
        }
      : item,
  );
  const itemTotalScore = getEnteredItemsTotalScore(items);
  const totalScore = itemTotalScore ?? getScoreRecordFallbackTotalScore(record);
  const matchStatus = hasAcademicStatus
    ? "unmatched"
    : row.matchStatus || (record.uid ? "matched" : "unmatched");
  const matchMessage = hasAcademicStatus
    ? `${academicStatus} 학생입니다.`
    : row.matchMessage ||
      (record.uid
        ? "학생 문서와 연결된 점수입니다."
        : MANUAL_SCORE_ROW_MESSAGE);
  const nextRow: PerformanceScoreRosterRow = {
    rowNumber: Number(row.rowNumber) || 0,
    uid: record.uid || row.uid || "",
    grade: record.grade || row.grade || "",
    class: record.class || row.class || "",
    number: record.number || row.number || "",
    studentName: record.studentName || row.studentName || "",
    items: getRosterRowItemsForStorage(items, {
      preserveObjectiveItems: manual,
    }),
    enteredScoreCount: getScoreRecordEnteredScoreCount(record, items),
    totalScore: hasAcademicStatus ? 0 : (totalScore ?? 0),
    totalMaxScore:
      getRecordTotalMaxScore(record) ||
      roster.totalMaxScore ||
      row.totalMaxScore ||
      0,
    feedback: String(record.feedback || "").slice(0, 1000),
    evidence: String(record.evidence || record.feedback || "").slice(0, 1000),
    matchStatus,
    matchMessage,
    ...(manual ? { isManual: true } : {}),
    ...getAcademicStatusRecordMeta(academicStatus),
  };
  return nextRow;
};

const hasSyncableManualScoreIdentity = (record: PerformanceScoreRecord) =>
  !record.uid &&
  Boolean((record as ScoreListRecord).isManual) &&
  Boolean(
    normalizeSchoolValue(record.grade) &&
    normalizeSchoolValue(record.class) &&
    normalizeSchoolValue(record.number) &&
    normalizeStudentName(record.studentName),
  );

type ManualScoreIdentityReplacement = {
  beforeKey: string;
  after: ScoreListRecord;
};

const getManualScoreIdentityReplacements = (
  editedRecords: ScoreListRecord[],
  originalByKey: Map<string, ScoreListRecord>,
) =>
  editedRecords
    .map((after): ManualScoreIdentityReplacement | null => {
      if (!hasSyncableManualScoreIdentity(after)) return null;
      const before = originalByKey.get(getScoreListRecordKey(after));
      if (!before || !hasSyncableManualScoreIdentity(before)) return null;
      const beforeKey = getManualScoreStudentIdentityKey(before);
      const afterKey = getManualScoreStudentIdentityKey(after);
      if (!beforeKey || !afterKey || beforeKey === afterKey) return null;
      return { beforeKey, after };
    })
    .filter((item): item is ManualScoreIdentityReplacement => item !== null);

const buildBlankManualRosterRowFromRecord = (
  record: PerformanceScoreRecord,
  roster: PerformanceScoreRoster,
  rowNumber: number,
): PerformanceScoreRosterRow => ({
  rowNumber,
  uid: "",
  grade: normalizeSchoolValue(record.grade),
  class: normalizeSchoolValue(record.class),
  number: normalizeSchoolValue(record.number),
  studentName: toText(record.studentName),
  items: getRosterRowItemsForStorage(
    (roster.items || []).map((item) => buildScoreItemFromDefinition(item)),
    { preserveObjectiveItems: true },
  ),
  enteredScoreCount: 0,
  totalScore: 0,
  totalMaxScore: roster.totalMaxScore || 0,
  feedback: String(record.feedback || "").slice(0, 1000),
  evidence: String(record.evidence || record.feedback || "").slice(0, 1000),
  matchStatus: "unmatched",
  matchMessage: MANUAL_SCORE_ROW_MESSAGE,
  isManual: true,
  ...getAcademicStatusRecordMeta(getAcademicStatusLabel(record)),
});

const manualRosterRowHasProtectedContent = (row: PerformanceScoreRosterRow) => {
  if (getRosterRowEnteredScoreCount(row) > 0) return true;

  const hasEnteredScore = (row.items || []).some(
    (item) => getEnteredItemScore(item) !== null,
  );
  if (hasEnteredScore) return true;

  const totalScore = getFiniteNumber(row.totalScore);
  if (totalScore !== null && totalScore > 0) return true;

  const text = String(row.evidence || row.feedback || "").trim();
  if (!text) return false;
  const academicStatus = getAcademicStatusLabel(row);
  return (
    text !== academicStatus &&
    text !== TRANSFERRED_LABEL &&
    text !== MANUAL_SCORE_ROW_MESSAGE
  );
};

const isAutoSyncedManualRosterRow = (row?: PerformanceScoreRosterRow | null) =>
  Boolean(
    row && isManualRosterRow(row) && !manualRosterRowHasProtectedContent(row),
  );

const applyManualScoreIdentityReplacements = (
  rows: PerformanceScoreRosterRow[],
  replacements: ManualScoreIdentityReplacement[],
) => {
  if (!replacements.length) return rows;
  let changed = false;
  const replacementByBeforeKey = new Map(
    replacements.map((replacement) => [
      replacement.beforeKey,
      replacement.after,
    ]),
  );
  const updatedRows = rows.map((row) => {
    if (!isAutoSyncedManualRosterRow(row)) return row;
    const replacement = replacementByBeforeKey.get(
      getManualScoreStudentIdentityKey(row),
    );
    if (!replacement) return row;
    changed = true;
    return {
      ...row,
      grade: normalizeSchoolValue(replacement.grade),
      class: normalizeSchoolValue(replacement.class),
      number: normalizeSchoolValue(replacement.number),
      studentName: toText(replacement.studentName),
      isManual: true,
      matchMessage: row.matchMessage || MANUAL_SCORE_ROW_MESSAGE,
    };
  });
  return changed ? updatedRows : rows;
};

const chooseManualRosterRow = (
  current: PerformanceScoreRosterRow,
  next: PerformanceScoreRosterRow,
) => {
  const currentHasScore = rosterRowHasScore(current);
  const nextHasScore = rosterRowHasScore(next);
  if (!currentHasScore && nextHasScore) return next;
  if (currentHasScore && !nextHasScore) return current;
  const currentHasEvidence = Boolean(
    String(current.evidence || current.feedback || "").trim(),
  );
  const nextHasEvidence = Boolean(
    String(next.evidence || next.feedback || "").trim(),
  );
  if (!currentHasEvidence && nextHasEvidence) return next;
  return current;
};

const dedupeManualRosterRows = (rows: PerformanceScoreRosterRow[]) => {
  const seen = new Map<
    string,
    { row: PerformanceScoreRosterRow; index: number }
  >();
  const removedIndexes = new Set<number>();

  rows.forEach((row, index) => {
    if (!isManualRosterRow(row)) return;
    const key = getManualScoreStudentIdentityKey(row);
    if (!key) return;
    const current = seen.get(key);
    if (!current) {
      seen.set(key, { row, index });
      return;
    }
    const preferred = chooseManualRosterRow(current.row, row);
    if (preferred === current.row) {
      removedIndexes.add(index);
      return;
    }
    removedIndexes.add(current.index);
    seen.set(key, { row, index });
  });

  return removedIndexes.size
    ? rows.filter((_, index) => !removedIndexes.has(index))
    : rows;
};

const collectManualScoreSyncRecords = (
  editedRecords: ScoreListRecord[],
  skippedManualIdentityKeys: Set<string>,
) => {
  const recordMap = new Map<string, ScoreListRecord>();
  const addRecord = (record: ScoreListRecord) => {
    if (!hasSyncableManualScoreIdentity(record)) return;
    const manualKey = getManualScoreStudentIdentityKey(record);
    if (manualKey && skippedManualIdentityKeys.has(manualKey)) return;
    const aliases = getScoreSyncIdentityKeys(record);
    const existingKey = aliases.find((alias) => recordMap.has(alias));
    const current = existingKey ? recordMap.get(existingKey) : undefined;
    const preferred = chooseClassSheetRecord(
      current,
      record,
    ) as ScoreListRecord;
    aliases.forEach((alias) => recordMap.set(alias, preferred));
  };

  editedRecords.forEach(addRecord);
  return Array.from(new Set(recordMap.values()));
};

const buildRosterRowsMeta = (
  roster: PerformanceScoreRoster,
  rows: PerformanceScoreRosterRow[],
) => {
  const classes = Array.from(
    new Set(rows.map((row) => normalizeSchoolValue(row.class)).filter(Boolean)),
  ).sort(compareSchoolValue);
  const matchedCount = rows.filter((row) => row.uid).length;
  return {
    classes,
    targetClass: classes.length === 1 ? classes[0] : roster.targetClass || "",
    rowCount: rows.length,
    matchedCount,
    unmatchedCount: Math.max(0, rows.length - matchedCount),
  };
};

const syncManualScoreRowsAcrossAssessments = (
  rosters: PerformanceScoreRoster[],
  editedRecords: ScoreListRecord[],
  replacements: ManualScoreIdentityReplacement[] = [],
  deletedRecords: ScoreListRecord[] = [],
) => {
  const syncGrades = new Set(
    [...editedRecords, ...deletedRecords]
      .filter(hasSyncableManualScoreIdentity)
      .map((record) => normalizeSchoolValue(record.grade))
      .filter(Boolean),
  );
  const targetRosters = rosters.filter((roster) => {
    if (!syncGrades.size) return true;
    const targetGrade = normalizeSchoolValue(roster.targetGrade);
    if (targetGrade && syncGrades.has(targetGrade)) return true;
    return (roster.rows || []).some((row) =>
      syncGrades.has(normalizeSchoolValue(row.grade)),
    );
  });
  const deletedManualIdentityKeys = new Set(
    deletedRecords
      .map((record) =>
        hasSyncableManualScoreIdentity(record)
          ? getManualScoreStudentIdentityKey(record)
          : "",
      )
      .filter(Boolean),
  );
  const skippedManualIdentityKeys = new Set([
    ...replacements.map((replacement) => replacement.beforeKey),
    ...deletedManualIdentityKeys,
  ]);
  const syncRecords = collectManualScoreSyncRecords(
    editedRecords,
    skippedManualIdentityKeys,
  );
  const updates = new Map<string, PerformanceScoreRosterRow[]>();

  if (
    !syncRecords.length &&
    !replacements.length &&
    !skippedManualIdentityKeys.size
  ) {
    return updates;
  }

  targetRosters.forEach((roster) => {
    let rows = dedupeManualRosterRows(
      applyManualScoreIdentityReplacements(roster.rows || [], replacements),
    );
    if (deletedManualIdentityKeys.size) {
      rows = rows.filter((row) => {
        if (!isAutoSyncedManualRosterRow(row)) return true;
        const key = getManualScoreStudentIdentityKey(row);
        return !key || !deletedManualIdentityKeys.has(key);
      });
    }
    let nextRowNumber = rows.reduce(
      (max, row) => Math.max(max, Number(row.rowNumber) || 0),
      0,
    );

    syncRecords.forEach((record) => {
      const recordAliases = new Set(getScoreSyncIdentityKeys(record));
      const existingIndex = rows.findIndex((row) =>
        getScoreSyncIdentityKeys(row).some((alias) => recordAliases.has(alias)),
      );
      if (existingIndex >= 0) {
        if (isAutoSyncedManualRosterRow(rows[existingIndex])) {
          rows = rows.map((row, index) =>
            index === existingIndex
              ? buildBlankManualRosterRowFromRecord(
                  record,
                  roster,
                  Number(row.rowNumber) || 0,
                )
              : row,
          );
        }
        return;
      }
      nextRowNumber += 1;
      rows = [
        ...rows,
        buildBlankManualRosterRowFromRecord(record, roster, nextRowNumber),
      ];
    });

    rows = dedupeManualRosterRows(rows);

    if (rows !== roster.rows) {
      updates.set(roster.id, rows);
    }
  });

  return updates;
};

const CLASS_SHEET_COLUMNS = [
  { width: 2.3 },
  { width: 7 },
  { width: 2 },
  { width: 8 },
  { width: 1 },
  { width: 9 },
  { width: 10 },
  { width: 7 },
  { width: 1.5 },
  { width: 4 },
  { width: 2 },
  { width: 2 },
  { width: 2 },
  { width: 4 },
  { width: 23 },
  { width: 18 },
];

const getTodayLabel = () => {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${year}.${month}.${day}.`;
};

const formatClassSheetPrintDateTime = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}.${month}.${day} ${hours}:${minutes}`;
};

const getClassSheetPrintInfoText = (params: {
  schoolName?: string;
  printedAt?: Date;
  clientIp?: string;
  teacherName?: string;
}) =>
  `${toText(params.schoolName) || CLASS_SHEET_SCHOOL_NAME}/${formatClassSheetPrintDateTime(
    params.printedAt,
  )}/${CLASS_SHEET_PRINT_IP}/${
    toText(params.teacherName) || "교사"
  }${CLASS_SHEET_PRINT_INFO_TRAILING_SPACES}`;

const loadClassSheetPrintClientInfo = async () => {
  return { clientIp: CLASS_SHEET_PRINT_IP };
};

const excelCell = (
  value: string | number,
  options: Record<string, unknown> = {},
) => ({
  value,
  type: typeof value === "number" ? Number : String,
  align: "center",
  alignVertical: "center",
  fontSize: 10,
  borderColor: "#111827",
  borderStyle: "thin",
  ...options,
});

const plainExcelCell = (
  value: string | number,
  options: Record<string, unknown> = {},
) => ({
  value,
  type: typeof value === "number" ? Number : String,
  align: "center",
  alignVertical: "center",
  fontSize: 10,
  ...options,
});

const makeExcelRow = (height?: number) => {
  const row = Array.from({ length: 16 }, () => null) as Array<unknown>;
  if (height) {
    row[0] = plainExcelCell("", { height });
  }
  return row;
};

const setExcelCell = (
  row: Array<unknown>,
  columnIndex: number,
  value: string | number,
  options: Record<string, unknown> = {},
) => {
  row[columnIndex] = excelCell(value, options);
};

const dataUrlToBlob = (dataUrl: string) => {
  const [meta, base64] = dataUrl.split(",");
  const contentType = /data:([^;]+)/.exec(meta || "")?.[1] || "image/png";
  const binary = window.atob(base64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: contentType });
};

const saveBlobAsFile = (blob: Blob, fileName: string) => {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

const getScoreNumber = (record?: PerformanceScoreRecord) => {
  if (
    !record ||
    isTransferredScoreRecord(record) ||
    !hasEnteredPerformanceScore(record)
  )
    return null;
  const score = Number(record.totalScore);
  return Number.isFinite(score) ? roundScore(score) : null;
};

const getClassSheetScoreCellValue = (record?: PerformanceScoreRecord) =>
  getAcademicStatusLabel(record) || getScoreNumber(record);

const getClassSheetScoreNumber = (record?: PerformanceScoreRecord) => {
  if (!record || !hasEnteredPerformanceScore(record)) return null;
  if (isTransferredScoreRecord(record) && !isPerformanceMovementRecord(record))
    return null;
  const score = getFiniteNumber(record.totalScore);
  return score === null ? null : roundScore(score);
};

const getClassSheetAcademicStatusLabel = (student: ClassSheetStudent) =>
  getAcademicStatusLabel(student.firstRecord) ||
  getAcademicStatusLabel(student.secondRecord);

const isClassSheetTransferredStudent = (student: ClassSheetStudent) =>
  Boolean(getClassSheetAcademicStatusLabel(student));

const isPerformanceMovementStudent = (student: ClassSheetStudent) =>
  isPerformanceMovementRecord(student.firstRecord) ||
  isPerformanceMovementRecord(student.secondRecord);

const getClassSheetStudentScoreCellValue = (
  student: ClassSheetStudent,
  record?: PerformanceScoreRecord,
) =>
  getClassSheetScoreNumber(record) ??
  (getAcademicStatusLabel(record) ||
    getClassSheetAcademicStatusLabel(student) ||
    null);

const getClassSheetSummaryScore = (
  _student: ClassSheetStudent,
  record?: PerformanceScoreRecord,
) => getClassSheetScoreNumber(record);

const getClassSheetTotalAverage = (students: ClassSheetStudent[]) => {
  const scores = students
    .filter((student) => !isPerformanceMovementStudent(student))
    .map(getClassSheetTotalScoreCellValue)
    .filter((score): score is number => typeof score === "number");
  return scores.length
    ? roundScore(scores.reduce((sum, score) => sum + score, 0) / scores.length)
    : "";
};

const getClassSheetAssessmentHeader = (roster?: PerformanceScoreRoster) => {
  if (!roster) return "";
  const ratios = roster.items.map((item) => getFiniteNumber(item.ratio));
  const ratio =
    ratios.length && ratios.every((value) => value !== null)
      ? ratios.reduce<number>((sum, value) => sum + (value ?? 0), 0)
      : roster.totalMaxScore;
  return `${roster.title}\n(만점 ${Number(roster.totalMaxScore).toFixed(2)}, ${Number(ratio).toFixed(2)}%)`;
};

const getClassSheetScoreRequirements = (
  students: ClassSheetStudent[],
  rosters: {
    firstRoster?: PerformanceScoreRoster;
    secondRoster?: PerformanceScoreRoster;
  },
) => ({
  requireFirst:
    Boolean(rosters.firstRoster) &&
    students.some(
      (student) =>
        getClassSheetSummaryScore(student, student.firstRecord) !== null,
    ),
  requireSecond:
    Boolean(rosters.secondRoster) &&
    students.some(
      (student) =>
        getClassSheetSummaryScore(student, student.secondRecord) !== null,
    ),
});

const getScoreListSummaryTotalOnlyLabel = (
  record?: PerformanceScoreRecord,
  forceAcademicStatus = "",
) => {
  const academicStatus =
    normalizeAcademicStatus(forceAcademicStatus) ||
    getAcademicStatusLabel(record);
  if (academicStatus) return academicStatus;
  if (!record) return "-";
  const score = getEnteredTotalScore(record);
  return score === null ? "-" : formatPerformanceScore(score);
};

const getScoreListCombinedTotalScore = (student: ClassSheetStudent) => {
  if (isClassSheetTransferredStudent(student)) return null;
  const firstScore = student.firstRecord
    ? getEnteredTotalScore(student.firstRecord)
    : null;
  const secondScore = student.secondRecord
    ? getEnteredTotalScore(student.secondRecord)
    : null;
  return firstScore !== null || secondScore !== null
    ? roundScore((firstScore ?? 0) + (secondScore ?? 0))
    : null;
};

const getScoreListCombinedTotalLabel = (student: ClassSheetStudent) => {
  const academicStatus = getClassSheetAcademicStatusLabel(student);
  if (academicStatus)
    return isPerformanceMovementStudent(student) ? "" : academicStatus;
  const totalScore = getScoreListCombinedTotalScore(student);
  return totalScore === null ? "-" : formatPerformanceScore(totalScore);
};

const buildCombinedScoreStatsRecord = (
  student: ClassSheetStudent,
  params: {
    year: string;
    semester: string;
    firstRoster?: PerformanceScoreRoster;
    secondRoster?: PerformanceScoreRoster;
    totalMaxScore: number;
  },
): PerformanceScoreRecord | null => {
  const totalScore = getScoreListCombinedTotalScore(student);
  if (totalScore === null) return null;
  const sourceRecord = student.secondRecord || student.firstRecord;
  return {
    id: `${SCORE_LIST_ALL_ROSTERS_VALUE}:${getClassSheetStudentKey(student)}`,
    rosterId: SCORE_LIST_ALL_ROSTERS_VALUE,
    title: "전체 수행평가 총점",
    subject:
      params.firstRoster?.subject ||
      params.secondRoster?.subject ||
      sourceRecord?.subject ||
      "역사",
    academicYear:
      params.firstRoster?.academicYear ||
      params.secondRoster?.academicYear ||
      sourceRecord?.academicYear ||
      params.year,
    semester:
      params.firstRoster?.semester ||
      params.secondRoster?.semester ||
      sourceRecord?.semester ||
      params.semester,
    grade: student.grade,
    class: student.class,
    number: student.number,
    studentName: student.studentName,
    uid: student.uid,
    items: [],
    totalScore,
    totalMaxScore: params.totalMaxScore,
    feedback: "",
    evidence: "",
    sourceFileName: "전체 수행평가 총점",
  };
};

const buildCombinedScoreStatsRecords = (
  students: ClassSheetStudent[],
  params: {
    year: string;
    semester: string;
    firstRoster?: PerformanceScoreRoster;
    secondRoster?: PerformanceScoreRoster;
    totalMaxScore: number;
  },
) =>
  sortPerformanceScoreRecords(
    students
      .map((student) => buildCombinedScoreStatsRecord(student, params))
      .filter((record): record is PerformanceScoreRecord => record !== null),
  );

const formatScoreListSummaryAssessmentLabel = (
  label: string,
  maxScore?: number | null,
) => {
  const formattedMaxScore = formatPerformanceScore(maxScore);
  return formattedMaxScore === "-" ? label : `${label}(${formattedMaxScore})`;
};

const getClassSheetTotalScoreCellValue = (student: ClassSheetStudent) => {
  const firstScore = getClassSheetScoreNumber(student.firstRecord);
  const secondScore = getClassSheetScoreNumber(student.secondRecord);
  return firstScore !== null || secondScore !== null
    ? roundScore((firstScore ?? 0) + (secondScore ?? 0))
    : "";
};

const getClassSheetStudentName = (student: ClassSheetStudent) =>
  student.studentName || "(이름 없음)";

const getClassSheetStudentNameWidthUnits = (value: string) =>
  Array.from(value).reduce(
    (sum, character) => sum + (character.charCodeAt(0) <= 0x007f ? 0.85 : 1.35),
    0,
  );

const getFittedClassSheetStudentNameColumnWidth = (
  students: ClassSheetStudent[],
  currentWidth: number,
) => {
  const safeCurrentWidth =
    currentWidth || CLASS_SHEET_STUDENT_NAME_COLUMN_FALLBACK_WIDTH;
  const maxNameWidth = students.reduce(
    (max, student) =>
      Math.max(
        max,
        getClassSheetStudentNameWidthUnits(getClassSheetStudentName(student)),
      ),
    0,
  );
  const fittedWidth = Math.max(
    CLASS_SHEET_STUDENT_NAME_COLUMN_FALLBACK_WIDTH,
    Math.min(
      CLASS_SHEET_STUDENT_NAME_COLUMN_MAX_FIT_WIDTH,
      Math.ceil(maxNameWidth + 0.5),
    ),
  );
  return Math.abs(fittedWidth - safeCurrentWidth) > 0.05
    ? fittedWidth
    : safeCurrentWidth;
};

const getClassSheetStudentNameWidthDelta = (
  nextWidth: number,
  currentWidth: number,
) =>
  Math.max(
    0,
    nextWidth -
      (currentWidth || CLASS_SHEET_STUDENT_NAME_COLUMN_FALLBACK_WIDTH),
  );

const getConfirmedSignatureRecord = (
  student: ClassSheetStudent,
  expected: { requireFirst?: boolean; requireSecond?: boolean } = {},
) => {
  if (isClassSheetTransferredStudent(student)) {
    if (isPerformanceMovementStudent(student)) return null;
    return (
      [student.secondRecord, student.firstRecord].find((record) =>
        isTransferredScoreRecord(record),
      ) ||
      student.secondRecord ||
      student.firstRecord ||
      null
    );
  }
  const requiredRecords: PerformanceScoreRecord[] = [];
  if (expected.requireFirst) {
    if (!student.firstRecord) return null;
    if (hasEnteredPerformanceScore(student.firstRecord))
      requiredRecords.push(student.firstRecord);
  } else if (
    student.firstRecord &&
    hasEnteredPerformanceScore(student.firstRecord)
  ) {
    requiredRecords.push(student.firstRecord);
  }
  if (expected.requireSecond) {
    if (!student.secondRecord) return null;
    if (hasEnteredPerformanceScore(student.secondRecord))
      requiredRecords.push(student.secondRecord);
  } else if (
    student.secondRecord &&
    hasEnteredPerformanceScore(student.secondRecord)
  ) {
    requiredRecords.push(student.secondRecord);
  }
  return getLatestPerformanceScoreSignatureRecord(requiredRecords);
};

const getClassSheetStudentKey = (student: ClassSheetStudent) =>
  getScoreSyncIdentityKeys(student)[0] ||
  getScoreStudentPrimaryIdentityKey(student);

const getRecordScoreId = (record?: PerformanceScoreRecord) =>
  record?.id || record?.rosterId || "";

const clearRecordSignature = (
  record?: PerformanceScoreRecord,
): PerformanceScoreRecord | undefined =>
  record
    ? {
        ...record,
        signatureName: undefined,
        signatureImage: undefined,
        signedAt: undefined,
        confirmation: null,
      }
    : undefined;

const buildClassSummaryWorkbook = (params: {
  year: string;
  semester: string;
  grade: string;
  classValue: string;
  subject: string;
  teacherName: string;
  schoolName?: string;
  printedAt?: Date;
  clientIp?: string;
  firstRoster?: PerformanceScoreRoster;
  secondRoster?: PerformanceScoreRoster;
  students: ClassSheetStudent[];
}) => {
  const rows: unknown[][] = [];

  const row1 = makeExcelRow(18.85);
  row1[11] = plainExcelCell(getTodayLabel(), {
    columnSpan: 5,
    fontSize: 10,
  });
  rows.push(row1);

  const row2 = makeExcelRow(28.05);
  row2[5] = plainExcelCell("수행평가 강의실별 일람표", {
    columnSpan: 10,
    fontSize: 15,
    fontWeight: "bold",
  });
  rows.push(row2);

  const row3 = makeExcelRow(16.55);
  row3[1] = plainExcelCell(
    `${params.year}학년도   ${params.semester}학기   주간   ${params.grade}학년   ${params.classValue} 강의실`,
    { columnSpan: 15, fontWeight: "bold" },
  );
  rows.push(row3);

  const row4 = makeExcelRow(14.1);
  row4[1] = plainExcelCell(`교과목 : ${params.subject || "역사"}`, {
    columnSpan: 8,
    align: "left",
  });
  row4[9] = plainExcelCell(
    `교과담당교사 (${params.teacherName || "방재석"}) 인`,
    { columnSpan: 7 },
  );
  rows.push(row4);

  rows.push(makeExcelRow(6));

  const header = makeExcelRow(42.45);
  setExcelCell(header, 1, "반/번호", {
    columnSpan: 2,
    fontWeight: "bold",
    backgroundColor: "#f1f5f9",
    wrap: true,
  });
  setExcelCell(header, 3, "성명", {
    fontWeight: "bold",
    backgroundColor: "#f1f5f9",
  });
  setExcelCell(header, 4, getClassSheetAssessmentHeader(params.firstRoster), {
    columnSpan: 2,
    fontWeight: "bold",
    backgroundColor: "#f1f5f9",
    wrap: true,
  });
  setExcelCell(header, 6, getClassSheetAssessmentHeader(params.secondRoster), {
    fontWeight: "bold",
    backgroundColor: "#f1f5f9",
    wrap: true,
  });
  setExcelCell(header, 7, "합계", {
    columnSpan: 2,
    fontWeight: "bold",
    backgroundColor: "#f1f5f9",
  });
  setExcelCell(header, 9, "비고", {
    columnSpan: 4,
    fontWeight: "bold",
    backgroundColor: "#f1f5f9",
  });
  rows.push(header);

  const images: Array<{
    content: Blob;
    contentType: string;
    width: number;
    height: number;
    dpi: number;
    anchor: { row: number; column: number };
    offsetX: number;
    offsetY: number;
    title: string;
    description: string;
  }> = [];

  params.students.forEach((student, index) => {
    const excelRowNumber = 7 + index;
    const firstScore = getClassSheetStudentScoreCellValue(
      student,
      student.firstRecord,
    );
    const secondScore = getClassSheetStudentScoreCellValue(
      student,
      student.secondRecord,
    );
    const totalScore = getClassSheetTotalScoreCellValue(student);
    const row = makeExcelRow(18);
    setExcelCell(row, 1, `${student.class}/${student.number}`, {
      columnSpan: 2,
    });
    setExcelCell(row, 3, getClassSheetStudentName(student), {
      align: "center",
      wrap: false,
    });
    setExcelCell(row, 4, firstScore ?? "", { columnSpan: 2 });
    setExcelCell(row, 6, secondScore ?? "");
    setExcelCell(row, 7, totalScore, { columnSpan: 2 });
    setExcelCell(row, 9, "", { columnSpan: 4 });
    rows.push(row);

    const signatureRecord = getConfirmedSignatureRecord(student, {
      requireFirst: Boolean(params.firstRoster),
      requireSecond: Boolean(params.secondRoster),
    });
    const signatureImage =
      signatureRecord?.signatureImage ||
      signatureRecord?.confirmation?.signatureImage ||
      "";
    if (signatureImage) {
      images.push({
        content: dataUrlToBlob(signatureImage),
        contentType: "image/png",
        width: 76,
        height: 22,
        dpi: 96,
        anchor: { row: excelRowNumber, column: 10 },
        offsetX: 18,
        offsetY: 0,
        title: `${student.studentName} 서명`,
        description: `${student.studentName} 수행평가 점수 확인 서명`,
      });
    }
  });

  const firstScores = params.students
    .map((student) => getClassSheetSummaryScore(student, student.firstRecord))
    .filter((score): score is number => score !== null);
  const secondScores = params.students
    .map((student) => getClassSheetSummaryScore(student, student.secondRecord))
    .filter((score): score is number => score !== null);
  const firstSum = roundScore(
    firstScores.reduce((sum, score) => sum + score, 0),
  );
  const secondSum = roundScore(
    secondScores.reduce((sum, score) => sum + score, 0),
  );

  const countRow = makeExcelRow(18);
  setExcelCell(countRow, 1, "응시생수", {
    columnSpan: 3,
    fontWeight: "bold",
  });
  setExcelCell(countRow, 4, `${firstScores.length} 명`, { columnSpan: 2 });
  setExcelCell(countRow, 6, `${secondScores.length} 명`);
  rows.push(countRow);

  const sumRow = makeExcelRow(18);
  setExcelCell(sumRow, 1, "총점", { columnSpan: 3, fontWeight: "bold" });
  setExcelCell(sumRow, 4, firstSum, { columnSpan: 2 });
  setExcelCell(sumRow, 6, secondSum);
  setExcelCell(sumRow, 7, roundScore(firstSum + secondSum), { columnSpan: 2 });
  rows.push(sumRow);

  const averageRow = makeExcelRow(18);
  setExcelCell(averageRow, 1, "평균", { columnSpan: 3, fontWeight: "bold" });
  setExcelCell(
    averageRow,
    4,
    firstScores.length ? roundScore(firstSum / firstScores.length) : "",
    {
      columnSpan: 2,
    },
  );
  setExcelCell(
    averageRow,
    6,
    secondScores.length ? roundScore(secondSum / secondScores.length) : "",
  );
  const totalAverage = getClassSheetTotalAverage(params.students);
  setExcelCell(averageRow, 7, totalAverage, { columnSpan: 2 });
  rows.push(averageRow);

  rows.push(makeExcelRow(120 - CLASS_SHEET_PRINT_INFO_ROW_HEIGHT));

  const footer = makeExcelRow(18);
  footer[8] = plainExcelCell(1, { columnSpan: 2 });
  footer[10] = plainExcelCell("/", { columnSpan: 2 });
  footer[12] = plainExcelCell(1, { columnSpan: 2 });
  footer[14] = plainExcelCell(params.schoolName || CLASS_SHEET_SCHOOL_NAME, {
    columnSpan: 2,
  });
  rows.push(footer);

  const printInfoFooter = makeExcelRow(CLASS_SHEET_PRINT_INFO_ROW_HEIGHT);
  printInfoFooter[CLASS_SHEET_PRINT_INFO_START_COLUMN - 1] = plainExcelCell(
    getClassSheetPrintInfoText(params),
    {
      columnSpan:
        CLASS_SHEET_PRINT_INFO_END_COLUMN -
        CLASS_SHEET_PRINT_INFO_START_COLUMN +
        1,
      align: "right",
      alignVertical: "top",
      fontFamily: CLASS_SHEET_PRINT_INFO_FONT_NAME,
      fontSize: CLASS_SHEET_PRINT_INFO_FONT_SIZE,
    },
  );
  rows.push(printInfoFooter);

  return { rows, images };
};

const setWorksheetCellValue = (
  worksheet: { getCell: (row: number, column: number) => { value: unknown } },
  row: number,
  column: number,
  value: string | number | null,
) => {
  worksheet.getCell(row, column).value = value;
};

const setWorksheetCellNumberFormat = (
  worksheet: { getCell: (row: number, column: number) => { numFmt?: string } },
  row: number,
  column: number,
  numberFormat: string,
) => {
  worksheet.getCell(row, column).numFmt = numberFormat;
};

const setClassSheetStudentNameCell = (
  worksheet: {
    getCell: (
      row: number,
      column: number,
    ) => { value: unknown; alignment?: unknown };
  },
  row: number,
  value: string,
) => {
  const cell = worksheet.getCell(row, CLASS_SHEET_STUDENT_NAME_COLUMN);
  cell.value = value;
  const currentAlignment =
    cell.alignment && typeof cell.alignment === "object" ? cell.alignment : {};
  cell.alignment = {
    ...(currentAlignment as Record<string, unknown>),
    horizontal: "center",
    vertical: "middle",
    wrapText: false,
  };
};

const centerClassSheetStudentNameHeader = (worksheet: {
  getCell: (
    row: number,
    column: number,
  ) => { value: unknown; alignment?: unknown };
}) => {
  const cell = worksheet.getCell(
    CLASS_SHEET_STUDENT_NAME_HEADER_ROW,
    CLASS_SHEET_STUDENT_NAME_COLUMN,
  );
  const currentAlignment =
    cell.alignment && typeof cell.alignment === "object" ? cell.alignment : {};
  cell.alignment = {
    ...(currentAlignment as Record<string, unknown>),
    horizontal: "center",
    vertical: "middle",
    wrapText: false,
  };
};

type ClassSheetBorderSide = { style?: string; color?: unknown };
type ClassSheetCellStyle = {
  style?: unknown;
  alignment?: unknown;
  border?: {
    left?: ClassSheetBorderSide;
    right?: ClassSheetBorderSide;
    top?: ClassSheetBorderSide;
    bottom?: ClassSheetBorderSide;
    diagonal?: unknown;
  };
};

// User-locked reference layout (2026-10-07): the original's fine dotted-looking
// separators are OOXML "hair". Never replace them with "thin" or reinterpret
// them as "dotted". The build checks the final XLSX, including merged cells.
const createClassSheetThinBorderSide = (): ClassSheetBorderSide => ({
  style: "hair",
  color: { indexed: 0 },
});

const cloneClassSheetBorder = (border: ClassSheetCellStyle["border"]) =>
  JSON.parse(JSON.stringify(border || {})) as NonNullable<
    ClassSheetCellStyle["border"]
  >;

const cloneClassSheetCellStyle = (style: ClassSheetCellStyle["style"]) =>
  JSON.parse(JSON.stringify(style || {})) as NonNullable<
    ClassSheetCellStyle["style"]
  >;

const setClassSheetCellHorizontalAlignment = (
  worksheet: {
    getCell: (row: number, column: number) => ClassSheetCellStyle;
  },
  row: number,
  column: number,
  horizontal: "left" | "center" | "right",
) => {
  const cell = worksheet.getCell(row, column);
  const currentAlignment =
    cell.alignment && typeof cell.alignment === "object" ? cell.alignment : {};
  cell.alignment = {
    ...(currentAlignment as Record<string, unknown>),
    horizontal,
    vertical: "middle",
  };
};

const setClassSheetCellBorder = (
  worksheet: {
    getCell: (row: number, column: number) => ClassSheetCellStyle;
  },
  row: number,
  column: number,
  border: ClassSheetCellStyle["border"],
) => {
  const cell = worksheet.getCell(row, column);
  cell.style = cloneClassSheetCellStyle(cell.style);
  cell.border = {
    ...cloneClassSheetBorder(cell.border),
    ...cloneClassSheetBorder(border),
  };
};

const applyClassSheetNiceStyleAdjustments = (
  worksheet: {
    getCell: (row: number, column: number) => ClassSheetCellStyle;
  },
  studentEndRow: number,
  summaryEndRow: number,
) => {
  setClassSheetCellHorizontalAlignment(worksheet, 3, 2, "left");
  setClassSheetCellHorizontalAlignment(worksheet, 4, 2, "left");

  const horizontalEndRow = Math.max(
    CLASS_SHEET_INTERNAL_HORIZONTAL_START_ROW,
    studentEndRow,
  );

  for (
    let row = CLASS_SHEET_INTERNAL_HORIZONTAL_START_ROW;
    row <= horizontalEndRow;
    row += 1
  ) {
    for (
      let column = CLASS_SHEET_INTERNAL_HORIZONTAL_START_COLUMN;
      column <= CLASS_SHEET_INTERNAL_HORIZONTAL_END_COLUMN;
      column += 1
    ) {
      const border: ClassSheetCellStyle["border"] = {};
      if (row > CLASS_SHEET_INTERNAL_HORIZONTAL_START_ROW) {
        border.top = createClassSheetThinBorderSide();
      }
      if (row < horizontalEndRow) {
        border.bottom = createClassSheetThinBorderSide();
      }
      if (border.top || border.bottom) {
        setClassSheetCellBorder(worksheet, row, column, border);
      }
    }
  }

  for (
    let row = CLASS_SHEET_INTERNAL_VERTICAL_START_ROW;
    row <= Math.max(CLASS_SHEET_INTERNAL_VERTICAL_START_ROW, summaryEndRow);
    row += 1
  ) {
    setClassSheetCellBorder(
      worksheet,
      row,
      CLASS_SHEET_INTERNAL_VERTICAL_LEFT_COLUMN,
      { right: createClassSheetThinBorderSide() },
    );
    setClassSheetCellBorder(
      worksheet,
      row,
      CLASS_SHEET_INTERNAL_VERTICAL_RIGHT_COLUMN,
      { left: createClassSheetThinBorderSide() },
    );
  }
};

const shrinkClassSheetRightSpacerColumns = (
  worksheet: { getColumn: (column: number) => { width?: number } },
  widthDelta: number,
) => {
  let remainingDelta = Math.max(0, widthDelta);
  CLASS_SHEET_RIGHT_SPACER_COLUMNS.forEach(({ column, minWidth }) => {
    if (remainingDelta <= 0) return;
    const worksheetColumn = worksheet.getColumn(column);
    const currentWidth = Number(worksheetColumn.width || 0);
    const shrinkableWidth = Math.max(0, currentWidth - minWidth);
    const nextShrink = Math.min(remainingDelta, shrinkableWidth);
    if (nextShrink <= 0) return;
    worksheetColumn.width = Number((currentWidth - nextShrink).toFixed(3));
    remainingDelta = Number((remainingDelta - nextShrink).toFixed(3));
  });
};

const cloneWorksheetStyle = (style: unknown) =>
  JSON.parse(JSON.stringify(style || {}));

type WorksheetMergeRange = {
  startRow: number;
  startColumn: number;
  endRow: number;
  endColumn: number;
};

type WorksheetInternalMerge = {
  model?: {
    top?: number;
    left?: number;
    bottom?: number;
    right?: number;
  };
};

type WorksheetMergeModel = {
  model?: { merges?: string[] };
  _merges?: Record<string, WorksheetInternalMerge>;
  unMergeCells?: (range: string) => void;
};

const getWorksheetColumnNumber = (columnName: string) =>
  columnName
    .toUpperCase()
    .split("")
    .reduce((value, character) => value * 26 + character.charCodeAt(0) - 64, 0);

const getWorksheetColumnName = (columnNumber: number) => {
  let value = Math.floor(columnNumber);
  let columnName = "";
  while (value > 0) {
    const remainder = (value - 1) % 26;
    columnName = String.fromCharCode(65 + remainder) + columnName;
    value = Math.floor((value - 1) / 26);
  }
  return columnName;
};

const parseWorksheetCellRef = (cellRef: string) => {
  const match = /^([A-Z]+)(\d+)$/i.exec(cellRef.trim());
  if (!match) return null;
  return {
    row: Number(match[2]),
    column: getWorksheetColumnNumber(match[1]),
  };
};

const parseWorksheetRange = (range: string): WorksheetMergeRange | null => {
  const [startRef, endRef = startRef] = range.split(":");
  const start = parseWorksheetCellRef(startRef);
  const end = parseWorksheetCellRef(endRef);
  if (!start || !end) return null;
  return {
    startRow: Math.min(start.row, end.row),
    startColumn: Math.min(start.column, end.column),
    endRow: Math.max(start.row, end.row),
    endColumn: Math.max(start.column, end.column),
  };
};

const worksheetRangesOverlap = (
  first: WorksheetMergeRange,
  second: WorksheetMergeRange,
) =>
  first.startRow <= second.endRow &&
  first.endRow >= second.startRow &&
  first.startColumn <= second.endColumn &&
  first.endColumn >= second.startColumn;

const parseWorksheetInternalMergeRange = (
  merge: WorksheetInternalMerge,
): WorksheetMergeRange | null => {
  const top = Number(merge.model?.top);
  const left = Number(merge.model?.left);
  const bottom = Number(merge.model?.bottom);
  const right = Number(merge.model?.right);
  if (![top, left, bottom, right].every(Number.isFinite)) return null;
  return {
    startRow: Math.min(top, bottom),
    startColumn: Math.min(left, right),
    endRow: Math.max(top, bottom),
    endColumn: Math.max(left, right),
  };
};

const formatWorksheetRange = (range: WorksheetMergeRange) =>
  `${getWorksheetColumnName(range.startColumn)}${range.startRow}:${getWorksheetColumnName(
    range.endColumn,
  )}${range.endRow}`;

const unmergeWorksheetRange = (
  worksheet: WorksheetMergeModel,
  range: string,
) => {
  const targetRange = parseWorksheetRange(range);
  const mergeRanges = Array.isArray(worksheet.model?.merges)
    ? [...worksheet.model.merges]
    : [];

  if (targetRange) {
    mergeRanges.forEach((mergeRange) => {
      const parsedMergeRange = parseWorksheetRange(mergeRange);
      if (
        parsedMergeRange &&
        worksheetRangesOverlap(targetRange, parsedMergeRange)
      ) {
        try {
          worksheet.unMergeCells?.(mergeRange);
        } catch {
          // ExcelJS may already have cleared the merge while row operations shift.
        }
      }
    });

    Object.entries(worksheet._merges || {}).forEach(([mergeKey, merge]) => {
      const parsedMergeRange = parseWorksheetInternalMergeRange(merge);
      if (
        parsedMergeRange &&
        worksheetRangesOverlap(targetRange, parsedMergeRange)
      ) {
        try {
          worksheet.unMergeCells?.(formatWorksheetRange(parsedMergeRange));
        } catch {
          // Some shifted template merges remain only in ExcelJS' internal map.
        }
        if (worksheet._merges) {
          delete worksheet._merges[mergeKey];
        }
      }
    });
  }

  try {
    worksheet.unMergeCells?.(range);
  } catch {
    // The range may already be unmerged after ExcelJS row insertion.
  }
};

const resetWorksheetRowMerge = (
  worksheet: {
    mergeCells: (
      startRow: number,
      startColumn: number,
      endRow: number,
      endColumn: number,
    ) => void;
    unMergeCells?: (range: string) => void;
  },
  row: number,
  startColumn: number,
  endColumn: number,
  range: string,
) => {
  unmergeWorksheetRange(worksheet, range);
  worksheet.mergeCells(row, startColumn, row, endColumn);
};

const resizeClassSheetStudentRows = (
  worksheet: {
    getRow: (row: number) => {
      height?: number;
      getCell: (column: number) => { style: unknown };
    };
    insertRows: (row: number, values: unknown[], style?: string) => void;
    spliceRows: (start: number, count: number) => void;
    mergeCells: (
      startRow: number,
      startColumn: number,
      endRow: number,
      endColumn: number,
    ) => void;
    unMergeCells?: (range: string) => void;
  },
  studentCount: number,
) => {
  const templateCapacity =
    CLASS_SHEET_STUDENT_END_ROW - CLASS_SHEET_STUDENT_START_ROW + 1;
  const rowDelta = studentCount - templateCapacity;

  const sourceRow = worksheet.getRow(CLASS_SHEET_STUDENT_END_ROW);

  if (rowDelta > 0) {
    worksheet.insertRows(
      CLASS_SHEET_SUMMARY_START_ROW,
      Array.from({ length: rowDelta }, () => []),
      "i",
    );

    for (let index = 0; index < rowDelta; index += 1) {
      const row = CLASS_SHEET_SUMMARY_START_ROW + index;
      const targetRow = worksheet.getRow(row);
      targetRow.height = sourceRow.height;
      for (
        let column = 1;
        column <= CLASS_SHEET_TEMPLATE_COLUMN_COUNT;
        column += 1
      ) {
        targetRow.getCell(column).style = cloneWorksheetStyle(
          sourceRow.getCell(column).style,
        );
      }
    }
  } else if (rowDelta < 0) {
    worksheet.spliceRows(
      CLASS_SHEET_STUDENT_START_ROW + studentCount,
      Math.abs(rowDelta),
    );
  }

  const studentEndRow = CLASS_SHEET_STUDENT_START_ROW + studentCount - 1;
  const summaryStartRow = CLASS_SHEET_SUMMARY_START_ROW + rowDelta;

  for (
    let row = CLASS_SHEET_STUDENT_START_ROW;
    row <= studentEndRow;
    row += 1
  ) {
    unmergeWorksheetRange(worksheet, `B${row}:D${row}`);
    resetWorksheetRowMerge(worksheet, row, 5, 6, `E${row}:F${row}`);
    resetWorksheetRowMerge(worksheet, row, 8, 9, `H${row}:I${row}`);
    resetWorksheetRowMerge(worksheet, row, 10, 13, `J${row}:M${row}`);
  }

  for (let index = 0; index < 3; index += 1) {
    const row = summaryStartRow + index;
    resetWorksheetRowMerge(worksheet, row, 2, 4, `B${row}:D${row}`);
    resetWorksheetRowMerge(worksheet, row, 5, 6, `E${row}:F${row}`);
    resetWorksheetRowMerge(worksheet, row, 8, 9, `H${row}:I${row}`);
    resetWorksheetRowMerge(worksheet, row, 10, 13, `J${row}:M${row}`);
  }

  return { studentEndRow, summaryStartRow };
};

const resetClassSheetFooter = (
  worksheet: {
    getCell: (
      row: number,
      column: number,
    ) => { value: unknown; alignment?: unknown };
    mergeCells: (
      startRow: number,
      startColumn: number,
      endRow: number,
      endColumn: number,
    ) => void;
    unMergeCells?: (range: string) => void;
  },
  footerRow: number,
  schoolName = CLASS_SHEET_SCHOOL_NAME,
) => {
  [
    `I${footerRow}:N${footerRow}`,
    `I${footerRow}:J${footerRow}`,
    `K${footerRow}:L${footerRow}`,
    `M${footerRow}:N${footerRow}`,
    `O${footerRow}:P${footerRow}`,
  ].forEach((range) => unmergeWorksheetRange(worksheet, range));
  for (
    let column = CLASS_SHEET_FOOTER_PAGE_FIRST_START_COLUMN;
    column <= CLASS_SHEET_FOOTER_SCHOOL_END_COLUMN;
    column += 1
  ) {
    setWorksheetCellValue(worksheet, footerRow, column, null);
  }

  worksheet.mergeCells(
    footerRow,
    CLASS_SHEET_FOOTER_PAGE_FIRST_START_COLUMN,
    footerRow,
    CLASS_SHEET_FOOTER_PAGE_FIRST_END_COLUMN,
  );
  worksheet.mergeCells(
    footerRow,
    CLASS_SHEET_FOOTER_PAGE_SLASH_START_COLUMN,
    footerRow,
    CLASS_SHEET_FOOTER_PAGE_SLASH_END_COLUMN,
  );
  worksheet.mergeCells(
    footerRow,
    CLASS_SHEET_FOOTER_PAGE_LAST_START_COLUMN,
    footerRow,
    CLASS_SHEET_FOOTER_PAGE_LAST_END_COLUMN,
  );
  worksheet.mergeCells(
    footerRow,
    CLASS_SHEET_FOOTER_SCHOOL_START_COLUMN,
    footerRow,
    CLASS_SHEET_FOOTER_SCHOOL_END_COLUMN,
  );

  [
    { column: CLASS_SHEET_FOOTER_PAGE_FIRST_START_COLUMN, value: 1 },
    { column: CLASS_SHEET_FOOTER_PAGE_SLASH_START_COLUMN, value: "/" },
    { column: CLASS_SHEET_FOOTER_PAGE_LAST_START_COLUMN, value: 1 },
  ].forEach(({ column, value }) => {
    const cell = worksheet.getCell(footerRow, column);
    cell.value = value;
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
  });

  const schoolCell = worksheet.getCell(
    footerRow,
    CLASS_SHEET_FOOTER_SCHOOL_START_COLUMN,
  );
  schoolCell.value = schoolName;
  schoolCell.alignment = {
    horizontal: "right",
    vertical: "middle",
    wrapText: true,
  };
};

const getClassSheetFooterSpacerHeight = (studentCount: number) => {
  const studentRowDelta =
    (Number(studentCount) - CLASS_SHEET_NICE_REFERENCE_STUDENT_COUNT) *
    CLASS_SHEET_STUDENT_ROW_HEIGHT;
  const niceSpacerHeight =
    CLASS_SHEET_NICE_REFERENCE_FOOTER_SPACER_HEIGHT - studentRowDelta;
  return Math.max(
    0,
    Number(
      (
        niceSpacerHeight -
        CLASS_SHEET_PRINT_INFO_SPACER_ROW_HEIGHT -
        CLASS_SHEET_PRINT_INFO_ROW_HEIGHT
      ).toFixed(2),
    ),
  );
};

const resetClassSheetPrintInfoFooter = (
  worksheet: {
    getCell: (
      row: number,
      column: number,
    ) => {
      value: unknown;
      alignment?: unknown;
      font?: unknown;
    };
    getRow: (row: number) => { height?: number };
    mergeCells: (
      startRow: number,
      startColumn: number,
      endRow: number,
      endColumn: number,
    ) => void;
    unMergeCells?: (range: string) => void;
  },
  footerRow: number,
  printInfoText: string,
  studentCount: number,
) => {
  const printInfoRow = footerRow + 2;
  const spacerRow = worksheet.getRow(footerRow - 1);
  spacerRow.height = getClassSheetFooterSpacerHeight(studentCount);

  for (let row = footerRow + 1; row < printInfoRow; row += 1) {
    worksheet.getRow(row).height = CLASS_SHEET_PRINT_INFO_SPACER_ROW_HEIGHT;
    unmergeWorksheetRange(worksheet, `H${row}:P${row}`);
    for (
      let column = CLASS_SHEET_PRINT_INFO_START_COLUMN;
      column <= CLASS_SHEET_PRINT_INFO_END_COLUMN;
      column += 1
    ) {
      setWorksheetCellValue(worksheet, row, column, null);
    }
  }

  unmergeWorksheetRange(worksheet, `H${printInfoRow}:P${printInfoRow}`);
  for (
    let column = CLASS_SHEET_PRINT_INFO_START_COLUMN;
    column <= CLASS_SHEET_PRINT_INFO_END_COLUMN;
    column += 1
  ) {
    setWorksheetCellValue(worksheet, printInfoRow, column, null);
  }

  worksheet.getRow(printInfoRow).height = CLASS_SHEET_PRINT_INFO_ROW_HEIGHT;
  worksheet.mergeCells(
    printInfoRow,
    CLASS_SHEET_PRINT_INFO_START_COLUMN,
    printInfoRow,
    CLASS_SHEET_PRINT_INFO_END_COLUMN,
  );

  const cell = worksheet.getCell(
    printInfoRow,
    CLASS_SHEET_PRINT_INFO_START_COLUMN,
  );
  cell.value = printInfoText;
  cell.alignment = {
    horizontal: "right",
    vertical: "top",
    shrinkToFit: true,
    wrapText: false,
  };
  cell.font = {
    name: CLASS_SHEET_PRINT_INFO_FONT_NAME,
    size: CLASS_SHEET_PRINT_INFO_FONT_SIZE,
  };
};

const joinUrlPath = (base: string, path: string) =>
  `${base.replace(/\/?$/, "/")}${path.replace(/^\/+/, "")}`;

const getClassSheetTemplateUrls = () => {
  const basePath = joinUrlPath(
    import.meta.env.BASE_URL || "/",
    CLASS_SHEET_TEMPLATE_PATH,
  );
  const rootPath = `/${CLASS_SHEET_TEMPLATE_PATH}`;

  if (typeof window === "undefined") {
    return Array.from(new Set([basePath, rootPath]));
  }

  return Array.from(
    new Set(
      [rootPath, basePath].map(
        (path) => new URL(path, window.location.origin).href,
      ),
    ),
  );
};

const fetchClassSheetTemplate = async () => {
  const errors: string[] = [];
  for (const url of getClassSheetTemplateUrls()) {
    try {
      const response = await fetch(url, { cache: "no-cache" });
      if (response.ok) return response;
      errors.push(`${url}: ${response.status}`);
    } catch (error) {
      errors.push(`${url}: ${error instanceof Error ? error.message : error}`);
    }
  }
  throw new Error(`class-sheet-template-not-found:${errors.join(", ")}`);
};

const normalizeClassSheetSignatureImage = (signatureImage: string) => {
  const trimmed = String(signatureImage || "").trim();
  if (!trimmed) return "";
  if (/^data:image\/png;base64,/i.test(trimmed)) return trimmed;
  if (/^[A-Za-z0-9+/]+=*$/.test(trimmed)) {
    return `data:image/png;base64,${trimmed}`;
  }
  return "";
};

const getClassSheetSignatureBase64Payload = (dataUrl: string) =>
  (dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl).replace(/\s/g, "");

const decodeClassSheetSignatureHeader = (dataUrl: string) => {
  if (typeof window === "undefined" || typeof window.atob !== "function") {
    return "";
  }
  try {
    return window.atob(
      getClassSheetSignatureBase64Payload(dataUrl).slice(0, 96),
    );
  } catch {
    return "";
  }
};

const getClassSheetSignaturePngDimensions = (dataUrl: string) => {
  const header = decodeClassSheetSignatureHeader(dataUrl);
  if (header.length < 24) return null;
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (signature.some((code, index) => header.charCodeAt(index) !== code)) {
    return null;
  }
  const readUInt32 = (offset: number) =>
    header.charCodeAt(offset) * 0x1000000 +
    header.charCodeAt(offset + 1) * 0x10000 +
    header.charCodeAt(offset + 2) * 0x100 +
    header.charCodeAt(offset + 3);
  const width = readUInt32(16);
  const height = readUInt32(20);
  return width > 0 && height > 0 ? { width, height } : null;
};

const getClassSheetColumnPixelWidth = (width?: number) => {
  if (!Number.isFinite(width) || !width || width <= 0) {
    return CLASS_SHEET_SIGNATURE_COLUMN_PIXEL_WIDTH;
  }
  return Math.max(1, Math.round(width * 7 + 5));
};

const getClassSheetSignatureCellPixelWidth = (
  worksheet: {
    getColumn: (column: number) => { width?: number };
  },
  startColumn = CLASS_SHEET_SIGNATURE_START_COLUMN_INDEX,
  endColumn = CLASS_SHEET_SIGNATURE_END_COLUMN_INDEX,
) => {
  let width = 0;
  for (let column = startColumn; column <= endColumn; column += 1) {
    width += getClassSheetColumnPixelWidth(worksheet.getColumn(column).width);
  }
  return width || CLASS_SHEET_SIGNATURE_IMAGE_MAX_WIDTH;
};

const getClassSheetColumnPositionByPixelOffset = (
  worksheet: { getColumn: (column: number) => { width?: number } },
  startColumn: number,
  endColumn: number,
  pixelOffset: number,
) => {
  let remainingOffset = Math.max(0, pixelOffset);
  for (let column = startColumn; column <= endColumn; column += 1) {
    const columnWidth = getClassSheetColumnPixelWidth(
      worksheet.getColumn(column).width,
    );
    if (remainingOffset <= columnWidth) {
      return column - 1 + remainingOffset / columnWidth;
    }
    remainingOffset -= columnWidth;
  }
  return endColumn - 1;
};

const getClassSheetSignatureImageSize = (
  dataUrl: string,
  maxWidth = CLASS_SHEET_SIGNATURE_IMAGE_MAX_WIDTH,
  maxHeight = CLASS_SHEET_SIGNATURE_IMAGE_MAX_HEIGHT,
) => {
  const dimensions = getClassSheetSignaturePngDimensions(dataUrl);
  const sourceWidth = dimensions?.width || maxWidth;
  const sourceHeight = dimensions?.height || maxHeight;
  const ratio = sourceWidth / sourceHeight;
  const maxRatio = maxWidth / maxHeight;

  if (!Number.isFinite(ratio) || ratio <= 0) {
    return {
      width: maxWidth,
      height: maxHeight,
    };
  }

  if (ratio > maxRatio) {
    return {
      width: maxWidth,
      height: Math.max(1, maxWidth / ratio),
    };
  }

  return {
    width: Math.max(1, maxHeight * ratio),
    height: maxHeight,
  };
};

const getClassSheetSignatureImagePosition = (
  worksheet: { getColumn: (column: number) => { width?: number } },
  row: number,
  dataUrl: string,
  startColumn = CLASS_SHEET_SIGNATURE_START_COLUMN_INDEX,
  endColumn = CLASS_SHEET_SIGNATURE_END_COLUMN_INDEX,
) => {
  const cellWidth = getClassSheetSignatureCellPixelWidth(
    worksheet,
    startColumn,
    endColumn,
  );
  const maxWidth = Math.min(
    CLASS_SHEET_SIGNATURE_IMAGE_MAX_WIDTH,
    Math.max(1, cellWidth - CLASS_SHEET_SIGNATURE_CELL_HORIZONTAL_PADDING * 2),
  );
  const size = getClassSheetSignatureImageSize(
    dataUrl,
    maxWidth,
    CLASS_SHEET_SIGNATURE_IMAGE_MAX_HEIGHT,
  );
  const horizontalCenterOffset = Math.max(0, cellWidth - size.width) / 2;
  const verticalCenterOffset =
    Math.max(0, CLASS_SHEET_SIGNATURE_IMAGE_MAX_HEIGHT - size.height) /
    2 /
    CLASS_SHEET_SIGNATURE_ROW_PIXEL_HEIGHT;

  return {
    tl: {
      col: getClassSheetColumnPositionByPixelOffset(
        worksheet,
        startColumn,
        endColumn,
        horizontalCenterOffset,
      ),
      row:
        row - 1 + CLASS_SHEET_SIGNATURE_VERTICAL_PADDING + verticalCenterOffset,
    },
    ext: size,
    editAs: "oneCell",
  };
};

const trimClassSheetSignatureImage = async (dataUrl: string) => {
  if (typeof document === "undefined") return dataUrl;

  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("signature-image-load-failed"));
      element.src = dataUrl;
    });
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) return dataUrl;

    const sourceCanvas = document.createElement("canvas");
    sourceCanvas.width = width;
    sourceCanvas.height = height;
    const sourceContext = sourceCanvas.getContext("2d");
    if (!sourceContext) return dataUrl;
    sourceContext.drawImage(image, 0, 0, width, height);

    const pixels = sourceContext.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const alpha = pixels[(y * width + x) * 4 + 3];
        if (alpha <= CLASS_SHEET_SIGNATURE_ALPHA_THRESHOLD) continue;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }

    if (maxX < 0 || maxY < 0) return dataUrl;
    const croppedWidth = maxX - minX + 1;
    const croppedHeight = maxY - minY + 1;
    const croppedCanvas = document.createElement("canvas");
    croppedCanvas.width = croppedWidth;
    croppedCanvas.height = croppedHeight;
    const croppedContext = croppedCanvas.getContext("2d");
    if (!croppedContext) return dataUrl;
    croppedContext.drawImage(
      sourceCanvas,
      minX,
      minY,
      croppedWidth,
      croppedHeight,
      0,
      0,
      croppedWidth,
      croppedHeight,
    );

    const outputWidth = croppedWidth * CLASS_SHEET_SIGNATURE_CANVAS_SCALE;
    const outputHeight = croppedHeight * CLASS_SHEET_SIGNATURE_CANVAS_SCALE;
    const outputCanvas = document.createElement("canvas");
    outputCanvas.width = outputWidth;
    outputCanvas.height = outputHeight;
    const outputContext = outputCanvas.getContext("2d");
    if (!outputContext) return croppedCanvas.toDataURL("image/png");

    outputContext.imageSmoothingEnabled = true;
    outputContext.imageSmoothingQuality = "high";
    const drawWidth = outputWidth;
    const drawHeight = outputHeight;

    outputContext.globalCompositeOperation = "source-over";
    outputContext.globalAlpha = 0.72;
    [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ].forEach(([offsetX, offsetY]) => {
      outputContext.drawImage(
        croppedCanvas,
        offsetX,
        offsetY,
        drawWidth,
        drawHeight,
      );
    });
    outputContext.globalAlpha = 1;
    outputContext.drawImage(croppedCanvas, 0, 0, drawWidth, drawHeight);

    return outputCanvas.toDataURL("image/png");
  } catch {
    return dataUrl;
  }
};

// Compact only the table: changing worksheet columns also moves the page title,
// teacher/date and print footer. Reuse the template's existing column widths.
const compactClassSheetAssessmentColumns = (
  worksheet: import("exceljs").Worksheet,
  summaryEndRow: number,
  requirements: { requireFirst: boolean; requireSecond: boolean },
) => {
  if (requirements.requireFirst && requirements.requireSecond) {
    return { startColumn: 10, endColumn: 13 };
  }
  const hasAssessment = requirements.requireFirst || requirements.requireSecond;
  const assessmentColumn = requirements.requireFirst ? 5 : 7;
  const ranges = [
    ...(hasAssessment
      ? [
          {
            source: assessmentColumn,
            sourceEnd: requirements.requireFirst ? 6 : 7,
            start: 5,
            end: 6,
          },
        ]
      : []),
    {
      source: 8,
      sourceEnd: 9,
      start: hasAssessment ? 7 : 5,
      end: hasAssessment ? 7 : 6,
    },
    {
      source: 10,
      sourceEnd: 13,
      start: hasAssessment ? 8 : 7,
      end: hasAssessment ? 9 : 7,
    },
  ];
  for (
    let row = CLASS_SHEET_STUDENT_NAME_HEADER_ROW;
    row <= summaryEndRow;
    row += 1
  ) {
    const cells = ranges.map((range) => ({
      ...range,
      value: worksheet.getCell(row, range.source).value,
      style: cloneWorksheetStyle(worksheet.getCell(row, range.source).style),
      right: cloneWorksheetStyle(
        worksheet.getCell(row, range.sourceEnd).border.right,
      ),
    }));
    unmergeWorksheetRange(worksheet, `E${row}:M${row}`);
    for (
      let column = 5;
      column <= CLASS_SHEET_TEMPLATE_COLUMN_COUNT;
      column += 1
    ) {
      const cell = worksheet.getCell(row, column);
      cell.value = null;
      cell.style = {};
    }
    cells.forEach(({ value, style, right, start, end }) => {
      if (start < end) worksheet.mergeCells(row, start, row, end);
      worksheet.getCell(row, start).value = value;
      for (let column = start; column <= end; column += 1) {
        const cell = worksheet.getCell(row, column);
        cell.style = cloneWorksheetStyle(style);
        cell.border = {
          ...cell.border,
          left:
            column === start
              ? { ...cloneWorksheetStyle(style.border?.left), style: "thin" }
              : undefined,
          right: column === end ? { ...right, style: "thin" } : undefined,
        };
      }
    });
  }
  return {
    startColumn: hasAssessment ? 8 : 7,
    endColumn: hasAssessment ? 9 : 7,
  };
};

const buildClassSummaryWorkbookFromTemplate = async (params: {
  year: string;
  semester: string;
  grade: string;
  classValue: string;
  subject: string;
  teacherName: string;
  schoolName?: string;
  printedAt?: Date;
  clientIp?: string;
  firstRoster?: PerformanceScoreRoster;
  secondRoster?: PerformanceScoreRoster;
  students: ClassSheetStudent[];
}) => {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const response = await fetchClassSheetTemplate();
  await workbook.xlsx.load(await response.arrayBuffer());
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new Error("class-sheet-template-empty");
  const scoreRequirements = getClassSheetScoreRequirements(
    params.students,
    params,
  );
  worksheet.pageSetup = {
    ...worksheet.pageSetup,
    paperSize: 9,
    orientation: "portrait",
    scale: 99,
    horizontalDpi: 1200,
    verticalDpi: 1200,
  };
  const studentNameColumn = worksheet.getColumn(
    CLASS_SHEET_STUDENT_NAME_COLUMN,
  );
  studentNameColumn.alignment = {
    ...(studentNameColumn.alignment || {}),
    horizontal: "center",
    vertical: "middle",
    wrapText: false,
  };
  studentNameColumn.width = CLASS_SHEET_STUDENT_NAME_COLUMN_WIDTH;
  const { studentEndRow, summaryStartRow } = resizeClassSheetStudentRows(
    worksheet,
    params.students.length,
  );
  const footerRow = summaryStartRow + 4;
  resetClassSheetFooter(
    worksheet,
    footerRow,
    params.schoolName || CLASS_SHEET_SCHOOL_NAME,
  );
  resetClassSheetPrintInfoFooter(
    worksheet,
    footerRow,
    getClassSheetPrintInfoText(params),
    params.students.length,
  );
  centerClassSheetStudentNameHeader(worksheet);
  setWorksheetCellValue(
    worksheet,
    6,
    5,
    getClassSheetAssessmentHeader(params.firstRoster),
  );
  setWorksheetCellValue(
    worksheet,
    6,
    7,
    getClassSheetAssessmentHeader(params.secondRoster),
  );

  setWorksheetCellValue(worksheet, 1, 12, getTodayLabel());
  setWorksheetCellValue(worksheet, 2, 6, "수행평가 강의실별 일람표");
  setWorksheetCellValue(
    worksheet,
    3,
    2,
    `${params.year}학년도   ${params.semester}학기   주간   ${params.grade}학년   ${params.classValue} 강의실`,
  );
  setWorksheetCellValue(
    worksheet,
    4,
    2,
    `교과목 : ${params.subject || "역사"}`,
  );
  setWorksheetCellValue(
    worksheet,
    4,
    10,
    `교과담당교사 (${params.teacherName || "방재석"}) 인`,
  );
  applyClassSheetNiceStyleAdjustments(
    worksheet,
    studentEndRow,
    summaryStartRow + 2,
  );
  for (
    let row = CLASS_SHEET_STUDENT_START_ROW;
    row <= studentEndRow;
    row += 1
  ) {
    [2, 3, 4, 5, 7, 8, 10].forEach((column) =>
      setWorksheetCellValue(worksheet, row, column, null),
    );
  }

  const imagesToAdd: Array<{
    row: number;
    dataUrl: string;
    title: string;
    description: string;
  }> = [];
  for (const [index, student] of params.students.entries()) {
    const row = CLASS_SHEET_STUDENT_START_ROW + index;
    const firstScore = getClassSheetStudentScoreCellValue(
      student,
      student.firstRecord,
    );
    const secondScore = getClassSheetStudentScoreCellValue(
      student,
      student.secondRecord,
    );
    const totalScore = getClassSheetTotalScoreCellValue(student);
    setWorksheetCellValue(
      worksheet,
      row,
      2,
      `${student.class}/${student.number}`,
    );
    setWorksheetCellValue(worksheet, row, 3, "");
    setClassSheetStudentNameCell(
      worksheet,
      row,
      getClassSheetStudentName(student),
    );
    setWorksheetCellValue(worksheet, row, 5, firstScore ?? null);
    setWorksheetCellValue(worksheet, row, 7, secondScore ?? null);
    setWorksheetCellValue(worksheet, row, 8, totalScore);
    [5, 7, 8].forEach((column) =>
      setWorksheetCellNumberFormat(
        worksheet,
        row,
        column,
        CLASS_SHEET_TOTAL_SCORE_NUMBER_FORMAT,
      ),
    );

    const signatureRecord = getConfirmedSignatureRecord(
      student,
      scoreRequirements,
    );
    const signatureImage =
      signatureRecord?.signatureImage ||
      signatureRecord?.confirmation?.signatureImage ||
      "";
    const signatureImageDataUrl =
      normalizeClassSheetSignatureImage(signatureImage);
    if (signatureImageDataUrl) {
      const trimmedSignatureImageDataUrl = await trimClassSheetSignatureImage(
        signatureImageDataUrl,
      );
      imagesToAdd.push({
        row,
        dataUrl: trimmedSignatureImageDataUrl,
        title: `${student.studentName} 서명`,
        description: `${student.studentName} 수행평가 점수 확인 서명`,
      });
    } else if (signatureImage) {
      console.warn("Skipping invalid class sheet signature image:", {
        row,
        studentName: student.studentName,
      });
    }
  }

  const firstScores = params.students
    .map((student) => getClassSheetSummaryScore(student, student.firstRecord))
    .filter((score): score is number => score !== null);
  const secondScores = params.students
    .map((student) => getClassSheetSummaryScore(student, student.secondRecord))
    .filter((score): score is number => score !== null);
  const firstSum = roundScore(
    firstScores.reduce((sum, score) => sum + score, 0),
  );
  const secondSum = roundScore(
    secondScores.reduce((sum, score) => sum + score, 0),
  );
  const summaryRow = summaryStartRow;
  setWorksheetCellValue(worksheet, summaryRow, 5, `${firstScores.length} 명`);
  setWorksheetCellValue(worksheet, summaryRow, 7, `${secondScores.length} 명`);
  setWorksheetCellValue(
    worksheet,
    summaryRow + 1,
    5,
    firstScores.length ? firstSum : null,
  );
  setWorksheetCellValue(
    worksheet,
    summaryRow + 1,
    7,
    secondScores.length ? secondSum : null,
  );
  setWorksheetCellValue(
    worksheet,
    summaryRow + 1,
    8,
    roundScore(firstSum + secondSum),
  );
  setWorksheetCellNumberFormat(
    worksheet,
    summaryRow + 1,
    8,
    CLASS_SHEET_TOTAL_SCORE_NUMBER_FORMAT,
  );
  setWorksheetCellValue(
    worksheet,
    summaryRow + 2,
    5,
    firstScores.length ? roundScore(firstSum / firstScores.length) : "",
  );
  setWorksheetCellValue(
    worksheet,
    summaryRow + 2,
    7,
    secondScores.length ? roundScore(secondSum / secondScores.length) : "",
  );
  setWorksheetCellValue(
    worksheet,
    summaryRow + 2,
    8,
    getClassSheetTotalAverage(params.students),
  );

  for (const row of [summaryRow + 1, summaryRow + 2]) {
    for (const column of [5, 7, 8]) {
      setWorksheetCellNumberFormat(
        worksheet,
        row,
        column,
        CLASS_SHEET_TOTAL_SCORE_NUMBER_FORMAT,
      );
    }
  }

  const signatureColumns = compactClassSheetAssessmentColumns(
    worksheet,
    summaryStartRow + 2,
    scoreRequirements,
  );
  imagesToAdd.forEach((image) => {
    const imageId = workbook.addImage({
      base64: image.dataUrl,
      extension: "png",
    });
    worksheet.addImage(imageId, {
      ...getClassSheetSignatureImagePosition(
        worksheet,
        image.row,
        image.dataUrl,
        signatureColumns.startColumn,
        signatureColumns.endColumn,
      ),
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: XLSX_MIME_TYPE });
};

const buildWrittenExamEssayTemplateWorkbook = async (params: {
  year: string;
  semester: string;
  grade: string;
  subject: string;
  itemName: string;
}) => {
  const ExcelJS = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Westory";
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet("논술형 점수");
  worksheet.views = [{ state: "frozen", ySplit: 4 }];
  worksheet.columns = [
    { key: "grade", width: 8 },
    { key: "class", width: 8 },
    { key: "number", width: 8 },
    { key: "studentName", width: 12 },
    { key: "total", width: 10 },
    { key: "item11", width: 9 },
    { key: "item12", width: 9 },
    { key: "item13", width: 9 },
    { key: "item21", width: 9 },
    { key: "item22", width: 9 },
    { key: "item23", width: 9 },
    { key: "item24", width: 9 },
    { key: "feedback", width: 48 },
  ];

  worksheet.mergeCells("A1:M1");
  worksheet.getCell("A1").value =
    `${params.year}학년도 ${params.semester}학기 ${params.grade}학년 ${params.subject || "역사"}과 정기시험 논술형 점수`;
  worksheet.getCell("A1").font = {
    name: "맑은 고딕",
    size: 15,
    bold: true,
    color: { argb: "FF111827" },
  };
  worksheet.getCell("A1").alignment = {
    horizontal: "center",
    vertical: "middle",
  };
  worksheet.getRow(1).height = 28;

  worksheet.mergeCells("A2:M2");
  worksheet.getCell("A2").value =
    "선생님 피드백은 1-(1): 내용, 2-(4): 내용처럼 문항 번호를 붙이면 학생 화면에서 문항별로 나누어 표시됩니다.";
  worksheet.getCell("A2").font = {
    name: "맑은 고딕",
    size: 10,
    bold: true,
    color: { argb: "FF1D4ED8" },
  };
  worksheet.getCell("A2").alignment = {
    horizontal: "left",
    vertical: "middle",
    wrapText: true,
  };
  worksheet.getRow(2).height = 34;

  worksheet.mergeCells("A3:M3");
  worksheet.getCell("A3").value =
    `${params.itemName || WRITTEN_EXAM_DEFAULT_ITEM_NAME} · 총점은 비워도 세부 문항 점수 합계로 자동 계산됩니다.`;
  worksheet.getCell("A3").font = {
    name: "맑은 고딕",
    size: 10,
    color: { argb: "FF475569" },
  };
  worksheet.getCell("A3").alignment = {
    horizontal: "left",
    vertical: "middle",
  };
  worksheet.getRow(3).height = 22;

  const headers = [
    "학년",
    "반",
    "번호",
    "이름",
    "총점",
    "1-(1)",
    "1-(2)",
    "1-(3)",
    "2-(1)",
    "2-(2)",
    "2-(3)",
    "2-(4)",
    "선생님 피드백",
  ];
  const headerRow = worksheet.getRow(4);
  headerRow.values = [undefined, ...headers];
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.font = {
      name: "맑은 고딕",
      size: 10,
      bold: true,
      color: { argb: "FFFFFFFF" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF2563EB" },
    };
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
    };
    cell.border = {
      top: { style: "thin", color: { argb: "FF93C5FD" } },
      left: { style: "thin", color: { argb: "FF93C5FD" } },
      bottom: { style: "thin", color: { argb: "FF93C5FD" } },
      right: { style: "thin", color: { argb: "FF93C5FD" } },
    };
  });

  for (let rowNumber = 5; rowNumber <= 44; rowNumber += 1) {
    const row = worksheet.getRow(rowNumber);
    row.height = 22;
    for (
      let columnNumber = 1;
      columnNumber <= headers.length;
      columnNumber += 1
    ) {
      const cell = row.getCell(columnNumber);
      cell.font = { name: "맑은 고딕", size: 10 };
      cell.alignment = {
        horizontal: columnNumber === 13 ? "left" : "center",
        vertical: "middle",
        wrapText: columnNumber === 13,
      };
      cell.border = {
        top: { style: "thin", color: { argb: "FFE2E8F0" } },
        left: { style: "thin", color: { argb: "FFE2E8F0" } },
        bottom: { style: "thin", color: { argb: "FFE2E8F0" } },
        right: { style: "thin", color: { argb: "FFE2E8F0" } },
      };
      if (columnNumber >= 5 && columnNumber <= 12) {
        cell.numFmt = "0.##";
      }
    }
  }

  worksheet.autoFilter = "A4:M4";
  worksheet.getColumn(13).alignment = {
    horizontal: "left",
    vertical: "middle",
    wrapText: true,
  };
  worksheet.pageSetup = {
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], { type: XLSX_MIME_TYPE });
};

function useTeacherScoreRequests<T extends { scoreKind: PerformanceScoreKind }>(
  collectionPath: string,
  scoreKind: PerformanceScoreKind,
  uid: string | undefined,
  open: boolean,
  version: number,
  normalize: (id: string, data: DocumentData) => T,
  sort: (items: T[]) => T[],
) {
  const scope = useMemo(
    () => ({ collectionPath, scoreKind, uid }),
    [collectionPath, scoreKind, uid],
  );
  const [result, setResult] = useState<{
    scope: typeof scope;
    version: number;
    rows: T[] | null;
    error: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const load = async () => {
      try {
        const snapshot = await getDocsFromServer(
          getTeacherScoreRequestQuery(
            db,
            scope.collectionPath,
            scope.scoreKind,
          ),
        );
        if (!active) return;
        const rows = snapshot.docs
          .map((item) => normalize(item.id, item.data()))
          .filter((item) => item.scoreKind === scope.scoreKind);
        setResult({ scope, version, rows: sort(rows), error: "" });
      } catch (error) {
        if (!active) return;
        const code =
          error instanceof Error && "code" in error ? error.code : "";
        const message =
          code === "permission-denied"
            ? "점수 조회 권한을 확인한 뒤 새로고침해 주세요."
            : code === "unavailable" || code === "deadline-exceeded"
              ? "서버 연결을 확인한 뒤 새로고침해 주세요."
              : "새로고침해 주세요.";
        setResult({ scope, version, rows: null, error: message });
        console.error(
          "Failed to read teacher score requests:",
          scope.collectionPath,
          code,
        );
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [scope, open, version, normalize, sort]);

  const current =
    result?.scope === scope && result.version === version ? result : null;
  const updateRows = (update: (rows: T[]) => T[]) =>
    setResult((previous) =>
      previous?.scope === scope && previous.version === version && previous.rows
        ? { ...previous, rows: update(previous.rows) }
        : previous,
    );

  return {
    rows: current?.rows ?? [],
    loaded: current?.rows != null,
    loading: open && !current,
    error: current?.error || "",
    updateRows,
  };
}

const PerformanceScoreManager: React.FC<PerformanceScoreManagerProps> = ({
  scoreKind = PERFORMANCE_SCORE_KIND,
  navigation,
  writtenExamMaterials,
}) => {
  const activeScoreKind = normalizePerformanceScoreKind(scoreKind);
  const managerCopy = SCORE_MANAGER_COPY[activeScoreKind];
  const isWrittenExamMode = activeScoreKind === WRITTEN_EXAM_SCORE_KIND;
  const usesCombinedPerformanceSummary =
    activeScoreKind === PERFORMANCE_SCORE_KIND;
  const classSheetEnabled = activeScoreKind === PERFORMANCE_SCORE_KIND;
  const signatureStatusModalEnabled = classSheetEnabled || isWrittenExamMode;
  const [searchParams, setSearchParams] = useSearchParams();
  const { config, currentUser, authGeneration } = useAuth();
  const { showToast } = useAppToast();
  const { confirm, prompt: promptDialog } = useAppDialog();
  const { year, semester } = getYearSemester(config);
  const scoreReadIdentity = `${currentUser?.uid}:${authGeneration}:${year}:${semester}:${activeScoreKind}`;
  const scoreReadIdentityRef = useRef(scoreReadIdentity);
  scoreReadIdentityRef.current = scoreReadIdentity;
  const rosterReadRunRef = useRef(0);
  const scoreListReadRunRef = useRef(0);
  const warningReadRunRef = useRef(0);
  const [title, setTitle] = useState("");
  const [subject, setSubject] = useState(managerCopy.defaultSubject);
  const [targetGrade, setTargetGrade] = useState("3");
  const [fallbackClass, setFallbackClass] = useState("");
  const [writtenExamItemName, setWrittenExamItemName] = useState(
    WRITTEN_EXAM_DEFAULT_ITEM_NAME,
  );
  const [writtenExamMaxScore, setWrittenExamMaxScore] = useState(
    WRITTEN_EXAM_DEFAULT_MAX_SCORE,
  );
  const [writtenExamUploadMode, setWrittenExamUploadMode] =
    useState<WrittenExamUploadMode>("objective");
  const [writtenExamMaterialsOpen, setWrittenExamMaterialsOpen] =
    useState(false);
  const [writtenExamMaterialsBusy, setWrittenExamMaterialsBusy] =
    useState(false);
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsLoaded, setStudentsLoaded] = useState(false);
  const [studentLoadError, setStudentLoadError] = useState("");
  const [parsed, setParsed] = useState<ParsedUpload | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rosters, setRosters] = useState<PerformanceScoreRoster[]>([]);
  const refreshVisibleScores = useRef(false);
  const [rostersLoading, setRostersLoading] = useState(true);
  const [deletingRosterId, setDeletingRosterId] = useState("");
  const [scoreWarningSettings, setScoreWarningSettings] =
    useState<PerformanceScoreSettings>(() =>
      normalizePerformanceScoreSettings(),
    );
  const [scoreWarningDraft, setScoreWarningDraft] = useState(
    DEFAULT_PERFORMANCE_SCORE_WARNING_TEXT,
  );
  const [scoreWarningLoading, setScoreWarningLoading] = useState(true);
  const [scoreWarningSaving, setScoreWarningSaving] = useState(false);
  const [scoreWarningModalOpen, setScoreWarningModalOpen] = useState(false);
  const [scoreWarningRequestedFor, setScoreWarningRequestedFor] = useState("");
  const [previewGradeFilter, setPreviewGradeFilter] = useState("all");
  const [previewClassFilter, setPreviewClassFilter] = useState("all");
  const [previewNumberFilter, setPreviewNumberFilter] = useState("all");
  const [uploadAssessmentOrder, setUploadAssessmentOrder] = useState("");
  const [editingUploadMaximums, setEditingUploadMaximums] = useState(false);
  const [uploadMaximumDrafts, setUploadMaximumDrafts] = useState<string[]>([]);
  const [uploadMaximumError, setUploadMaximumError] = useState("");
  const [previewPage, setPreviewPage] = useState(1);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const uploadDialogRef = useRef<HTMLElement | null>(null);
  const uploadPreviewDialogRef = useRef<HTMLElement | null>(null);
  const uploadFlowOpenerRef = useRef<HTMLElement | null>(null);
  const uploadFlowOpen = uploadModalOpen || Boolean(parsed);
  const uploadPreviewOpen = Boolean(parsed);

  useEffect(() => {
    if (!uploadFlowOpen) return;
    uploadFlowOpenerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    return () => {
      const opener = uploadFlowOpenerRef.current;
      uploadFlowOpenerRef.current = null;
      if (opener?.isConnected) opener.focus();
    };
  }, [uploadFlowOpen]);

  useEffect(() => {
    if (!uploadFlowOpen) return;
    const frame = window.requestAnimationFrame(() => {
      (uploadPreviewOpen
        ? uploadPreviewDialogRef.current
        : uploadDialogRef.current
      )?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [uploadFlowOpen, uploadPreviewOpen]);

  const closeScoreUploadDialog = (preview: boolean) => {
    if (saving || parsing || writtenExamMaterialsBusy) return;
    if (preview) setParsed(null);
    else setUploadModalOpen(false);
  };

  const handleScoreUploadDialogKeyDown = (
    event: React.KeyboardEvent<HTMLElement>,
    preview: boolean,
  ) => {
    const panel = event.currentTarget;
    if (
      !(event.target instanceof Element) ||
      event.target.closest('[role="dialog"], [role="alertdialog"]') !== panel
    )
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeScoreUploadDialog(preview);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        "button, [href], input, select, textarea, [tabindex]",
      ),
    ).filter(
      (element) =>
        element.tabIndex >= 0 &&
        !element.hasAttribute("disabled") &&
        element.getAttribute("aria-hidden") !== "true" &&
        element.getClientRects().length > 0,
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first) {
      event.preventDefault();
      panel.focus();
    } else if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === panel)
    ) {
      event.preventDefault();
      last.focus();
    } else if (
      !event.shiftKey &&
      (document.activeElement === last || document.activeElement === panel)
    ) {
      event.preventDefault();
      first.focus();
    }
  };
  const [omrPreview, setOmrPreview] = useState<OmrPreviewState | null>(null);
  const [scoreListRosterId, setScoreListRosterId] = useState(
    SCORE_LIST_ALL_ROSTERS_VALUE,
  );
  const [scoreListLoadedRosterId, setScoreListLoadedRosterId] = useState("");
  const [scoreListGradeFilter, setScoreListGradeFilter] = useState("all");
  const [scoreListClassFilter, setScoreListClassFilter] = useState("all");
  const [scoreListClassPage, setScoreListClassPage] = useState(1);
  const [scoreListSearch, setScoreListSearch] = useState("");
  const [scoreSearchOpen, setScoreSearchOpen] = useState(false);
  const scoreSearchInputId = React.useId();
  const scoreSearchInputRef = useRef<HTMLInputElement>(null);
  const scoreSearchToggleRef = useRef<HTMLButtonElement>(null);
  const scoreSearchExpanded = scoreSearchOpen || scoreListSearch.length > 0;
  useEffect(() => {
    if (!scoreSearchOpen) return;
    scoreSearchInputRef.current?.focus({ preventScroll: true });
  }, [scoreSearchOpen]);
  const closeScoreSearch = () => {
    setScoreListSearch("");
    setScoreSearchOpen(false);
    scoreSearchToggleRef.current?.focus();
  };
  const [scoreListRecords, setScoreListRecords] = useState<ScoreListRecord[]>(
    [],
  );
  const [scoreListSummaryStudents, setScoreListSummaryStudents] = useState<
    ClassSheetStudent[]
  >([]);
  const [scoreListSummaryLoadedKey, setScoreListSummaryLoadedKey] =
    useState("");
  const [scoreListLoading, setScoreListLoading] = useState(false);
  const [scoreListLoadError, setScoreListLoadError] = useState("");
  const [scoreEditing, setScoreEditing] = useState(false);
  const [scoreEditOriginalRecords, setScoreEditOriginalRecords] = useState<
    ScoreListRecord[]
  >([]);
  const beforeMovementProfilesRef = useRef<StudentProfile[]>([]);
  const studentsLoadPromiseRef = useRef<Promise<StudentProfile[]> | null>(null);
  const studentsCacheOwnerRef = useRef("");
  const studentsPromiseOwnerRef = useRef("");
  const studentsReadRunRef = useRef(0);
  const scoreDocumentSyncCheckedKeysRef = useRef<Set<string>>(
    new Set<string>(),
  );
  const scoreDocumentSyncRunRef = useRef(0);
  const rosterStudentLinkRepairKeyRef = useRef("");
  const scoreDocumentRecordsByRosterCacheRef = useRef<
    Map<string, ScoreListRecord[]>
  >(new Map());
  const scoreDocumentRecordPromisesByRosterRef = useRef<
    Map<string, Promise<ScoreListRecord[]>>
  >(new Map());
  const confirmationsByRosterCacheRef = useRef<
    Map<
      string,
      {
        scopeKey: string;
        confirmations: Map<string, PerformanceScoreConfirmation>;
      }
    >
  >(new Map());
  const confirmationPromisesByRosterRef = useRef<
    Map<
      string,
      {
        scopeKey: string;
        promise: Promise<Map<string, PerformanceScoreConfirmation>>;
      }
    >
  >(new Map());
  const [savingScoreEdits, setSavingScoreEdits] = useState(false);
  const [scoreStatsModalOpen, setScoreStatsModalOpen] = useState(false);
  const [scoreStatsRecords, setScoreStatsRecords] = useState<
    PerformanceScoreRecord[]
  >([]);
  const [scoreStatsLoadedRosterId, setScoreStatsLoadedRosterId] = useState("");
  const [scoreStatsLoading, setScoreStatsLoading] = useState(false);
  const [scoreStatsClassFilter, setScoreStatsClassFilter] = useState("");
  const [scoreStatsMode, setScoreStatsMode] = useState<ScoreStatsMode>("all");
  const [scoreStatsStudentGroupKey, setScoreStatsStudentGroupKey] =
    useState<ScoreStatsStudentGroupKey>("perfect");
  const [objectionModalOpen, setObjectionModalOpen] = useState(false);
  const [objectionRefreshVersion, setObjectionRefreshVersion] = useState(0);
  const [objectionReviewingAction, setObjectionReviewingAction] = useState<{
    id: string;
    status: PerformanceScoreObjectionReviewAction;
  } | null>(null);
  const [legacyAnswerSheetRequestsOpen, setLegacyAnswerSheetRequestsOpen] =
    useState(false);
  const objectionDialogRef = useRef<HTMLElement | null>(null);
  const [answerSheetRequestReviewingId, setAnswerSheetRequestReviewingId] =
    useState("");
  const [scoreListSort, setScoreListSort] = useState<
    SortState<ScoreListSortKey>
  >({ key: "number", direction: "asc" });
  const [classStatsSort, setClassStatsSort] = useState<
    SortState<ClassStatsSortKey>
  >({ key: "class", direction: "asc" });
  const [classSheetModalOpen, setClassSheetModalOpen] = useState(false);
  const [classSheetFirstRosterId, setClassSheetFirstRosterId] = useState("");
  const [classSheetSecondRosterId, setClassSheetSecondRosterId] = useState("");
  const [classSheetGradeFilter, setClassSheetGradeFilter] =
    useState(targetGrade);
  const [classSheetClassFilter, setClassSheetClassFilter] = useState("");
  const [classSheetPreviewStudents, setClassSheetPreviewStudents] = useState<
    ClassSheetStudent[]
  >([]);
  const [classSheetPreviewLoading, setClassSheetPreviewLoading] =
    useState(false);
  const [classSheetPreviewLoadedKey, setClassSheetPreviewLoadedKey] =
    useState("");
  const [rejectingSignatureKey, setRejectingSignatureKey] = useState("");
  const [exportingClassSheet, setExportingClassSheet] = useState(false);
  const [downloadingWrittenExamTemplate, setDownloadingWrittenExamTemplate] =
    useState(false);
  const writtenExamUploadModeOption = getWrittenExamUploadModeOption(
    writtenExamUploadMode,
  );
  const uploadHistoryRosters = useMemo(
    () =>
      !isWrittenExamMode
        ? rosters
        : rosters.filter(
            writtenExamUploadMode === "objective"
              ? isWrittenExamObjectiveRoster
              : isWrittenExamEssayRoster,
          ),
    [isWrittenExamMode, rosters, writtenExamUploadMode],
  );

  useEffect(() => {
    if (classSheetModalOpen && !isSemesterArchive)
      void loadStudents({ force: true });
  }, [classSheetModalOpen]);

  useEffect(() => {
    setTitle(managerCopy.defaultTitle(year, semester));
    if (managerCopy.defaultSubject) {
      setSubject(managerCopy.defaultSubject);
    }
  }, [managerCopy, semester, year]);

  useEffect(() => {
    refreshVisibleScores.current = false;
    setParsing(false);
    setParsed(null);
    setScoreListLoading(false);
    setStudentsLoading(false);
    setStudentsLoaded(false);
    setStudents([]);
    setScoreWarningModalOpen(false);
    setScoreWarningLoading(true);
    setScoreWarningRequestedFor("");
    scoreDocumentSyncCheckedKeysRef.current.clear();
    scoreDocumentSyncRunRef.current += 1;
    void loadRosters();
    return () => {
      rosterReadRunRef.current += 1;
      scoreListReadRunRef.current += 1;
      warningReadRunRef.current += 1;
      studentsLoadPromiseRef.current = null;
      studentsReadRunRef.current += 1;
    };
  }, [scoreReadIdentity]);

  useEffect(() => {
    if (scoreWarningRequestedFor === scoreReadIdentity)
      void loadScoreWarningSettings();
  }, [scoreReadIdentity, scoreWarningRequestedFor]);

  useEffect(() => {
    if (!refreshVisibleScores.current) return;
    refreshVisibleScores.current = false;
    void loadScoreListRecords(undefined, { refresh: true });
  }, [rosters]);

  useEffect(() => {
    setScoreListRosterId((current) => {
      if (
        current === SCORE_LIST_ALL_ROSTERS_VALUE ||
        (current && rosters.some((roster) => roster.id === current))
      ) {
        return current;
      }
      return rosters.length > 0 ? SCORE_LIST_ALL_ROSTERS_VALUE : "";
    });
  }, [rosters]);

  useEffect(() => {
    if (!parsed || !studentsLoaded) return;
    setParsed((current) => {
      if (!current) return current;
      // Keep the UID the teacher previewed, even if the number is reassigned.
      const refreshed = matchRowsToStudents(current.rows, students);
      return {
        ...current,
        rows: current.rows.map((row, index) =>
          row.uid ? row : refreshed[index],
        ),
      };
    });
  }, [students, studentsLoaded]);

  useEffect(() => {
    setPreviewPage(1);
  }, [
    previewGradeFilter,
    previewClassFilter,
    previewNumberFilter,
    parsed?.sourceFileName,
  ]);

  useEffect(() => {
    setScoreListClassPage(1);
  }, [
    scoreListClassFilter,
    scoreListGradeFilter,
    scoreListLoadedRosterId,
    scoreListSearch,
  ]);

  useEffect(() => {
    setScoreListSort({ key: "number", direction: "asc" });
    setClassStatsSort({ key: "class", direction: "asc" });
  }, [scoreListLoadedRosterId]);

  useEffect(() => {
    setClassSheetPreviewStudents([]);
    setClassSheetPreviewLoadedKey("");
  }, [
    classSheetFirstRosterId,
    classSheetSecondRosterId,
    classSheetGradeFilter,
    classSheetClassFilter,
  ]);

  const firstAssessmentRosterOptions = useMemo(
    () => rosters.filter((roster) => getRosterAssessmentOrder(roster) === 1),
    [rosters],
  );
  const secondAssessmentRosterOptions = useMemo(
    () => rosters.filter((roster) => getRosterAssessmentOrder(roster) === 2),
    [rosters],
  );
  const writtenExamObjectiveRosterOptions = useMemo(
    () => rosters.filter(isWrittenExamObjectiveRoster),
    [rosters],
  );
  const writtenExamEssayRosterOptions = useMemo(
    () => rosters.filter(isWrittenExamEssayRoster),
    [rosters],
  );
  const classSheetFirstRosterOptions = isWrittenExamMode
    ? writtenExamObjectiveRosterOptions
    : firstAssessmentRosterOptions;
  const classSheetSecondRosterOptions = isWrittenExamMode
    ? writtenExamEssayRosterOptions
    : secondAssessmentRosterOptions;

  const rosterCollectionPath = getSemesterCollectionPath(
    { year, semester },
    PERFORMANCE_SCORE_ROSTERS_COLLECTION,
  );
  const objectionCollectionPath = getSemesterCollectionPath(
    { year, semester },
    PERFORMANCE_SCORE_OBJECTIONS_COLLECTION,
  );
  const answerSheetRequestCollectionPath = getSemesterCollectionPath(
    { year, semester },
    PERFORMANCE_SCORE_ANSWER_SHEET_REQUESTS_COLLECTION,
  );
  const {
    rows: objections,
    loaded: objectionsLoaded,
    loading: objectionsLoading,
    error: objectionsError,
    updateRows: setObjections,
  } = useTeacherScoreRequests(
    objectionCollectionPath,
    activeScoreKind,
    currentUser?.uid,
    objectionModalOpen,
    objectionRefreshVersion,
    normalizePerformanceScoreObjection,
    sortPerformanceScoreObjections,
  );
  const {
    rows: answerSheetRequests,
    loaded: answerSheetRequestsLoaded,
    loading: answerSheetRequestsLoading,
    error: answerSheetRequestsError,
    updateRows: setAnswerSheetRequests,
  } = useTeacherScoreRequests(
    answerSheetRequestCollectionPath,
    activeScoreKind,
    currentUser?.uid,
    objectionModalOpen,
    objectionRefreshVersion,
    normalizePerformanceScoreAnswerSheetRequest,
    sortPerformanceScoreAnswerSheetRequests,
  );
  const resetRosterDetailReads = (rosterId: string) => {
    scoreDocumentRecordsByRosterCacheRef.current.delete(rosterId);
    scoreDocumentRecordPromisesByRosterRef.current.delete(rosterId);
    confirmationsByRosterCacheRef.current.delete(rosterId);
    confirmationPromisesByRosterRef.current.delete(rosterId);
  };
  const invalidateRosterReadCaches = (...rosterIds: string[]) => {
    rosterIds.filter(Boolean).forEach((rosterId) => {
      resetRosterDetailReads(rosterId);
      invalidateWrittenExamAnalysisCache(rosterId);
    });
  };
  const clearPerformanceScoreReadCaches = () => {
    scoreDocumentRecordsByRosterCacheRef.current.clear();
    scoreDocumentRecordPromisesByRosterRef.current.clear();
    confirmationsByRosterCacheRef.current.clear();
    confirmationPromisesByRosterRef.current.clear();
  };
  const rosterStudentLinkRepairKey = useMemo(() => {
    const studentKey = students
      .map(
        (student) =>
          `${student.uid}:${student.grade}:${student.class}:${student.number}:${normalizeStudentName(
            student.name,
          )}`,
      )
      .sort()
      .join("|");
    const rosterKey = rosters
      .map((roster) => {
        const repairableRows = (roster.rows || [])
          .filter((row) => rosterRowHasScore(row))
          .map(
            (row) =>
              `${row.rowNumber}:${row.uid}:${row.grade}:${row.class}:${row.number}:${normalizeStudentName(
                row.studentName,
              )}`,
          )
          .join(",");
        return `${roster.id}:${repairableRows}`;
      })
      .sort()
      .join("|");
    return `${year}:${semester}:${studentKey}:${rosterKey}`;
  }, [rosters, semester, students, year]);

  const parsedSummary = useMemo(() => {
    const rows = parsed?.rows || [];
    const matchedCount = rows.filter((row) => row.uid).length;
    const scoredCount = rows.filter((row) => row.enteredScoreCount > 0).length;
    const saveableCount = rows.filter(
      (row) => row.uid && (!isWrittenExamMode || row.enteredScoreCount > 0),
    ).length;
    const blankScoreCount = rows.filter(
      (row) => row.enteredScoreCount === 0,
    ).length;
    const warningCount = rows.filter(
      (row) => row.matchStatus === "name-mismatch",
    ).length;
    return {
      rowCount: rows.length,
      matchedCount,
      scoredCount,
      saveableCount,
      blankScoreCount,
      unmatchedCount: rows.length - matchedCount,
      warningCount,
    };
  }, [parsed, isWrittenExamMode]);

  const previewGradeOptions = useMemo(
    () =>
      [...new Set((parsed?.rows || []).map((row) => row.grade))]
        .filter(Boolean)
        .sort((a, b) => Number(a) - Number(b)),
    [parsed],
  );
  const previewClassOptions = useMemo(
    () =>
      [
        ...new Set(
          (parsed?.rows || [])
            .filter(
              (row) =>
                previewGradeFilter === "all" ||
                row.grade === previewGradeFilter,
            )
            .map((row) => row.class),
        ),
      ]
        .filter(Boolean)
        .sort((a, b) => Number(a) - Number(b)),
    [parsed, previewGradeFilter],
  );
  const previewNumberOptions = useMemo(
    () =>
      [
        ...new Set(
          (parsed?.rows || [])
            .filter(
              (row) =>
                (previewGradeFilter === "all" ||
                  row.grade === previewGradeFilter) &&
                (previewClassFilter === "all" ||
                  row.class === previewClassFilter),
            )
            .map((row) => row.number),
        ),
      ]
        .filter(Boolean)
        .sort((a, b) => Number(a) - Number(b)),
    [parsed, previewGradeFilter, previewClassFilter],
  );
  const previewStudentScope = useMemo(() => {
    const groups = new Map<
      string,
      { grade: string; class: string; numbers: number[] }
    >();
    (parsed?.rows || []).forEach((row) => {
      const key = `${row.grade}:${row.class}`;
      const group = groups.get(key) || {
        grade: row.grade,
        class: row.class,
        numbers: [],
      };
      group.numbers.push(Number(row.number));
      groups.set(key, group);
    });
    return [...groups.values()]
      .sort(
        (a, b) =>
          Number(a.grade) - Number(b.grade) ||
          Number(a.class) - Number(b.class),
      )
      .map((group) => {
        const numbers = group.numbers.filter(
          (number) => Number.isFinite(number) && number > 0,
        );
        const first = Math.min(...numbers);
        const last = Math.max(...numbers);
        const range = numbers.length
          ? `${first === last ? first : `${first}~${last}`}번`
          : "번호 없음";
        return `${group.grade || "-"}학년 ${group.class || "-"}반 ${range} (${group.numbers.length}명)`;
      });
  }, [parsed]);
  const filteredPreviewRows = useMemo(
    () =>
      (parsed?.rows || []).filter(
        (row) =>
          (previewGradeFilter === "all" || row.grade === previewGradeFilter) &&
          (previewClassFilter === "all" || row.class === previewClassFilter) &&
          (previewNumberFilter === "all" || row.number === previewNumberFilter),
      ),
    [parsed, previewGradeFilter, previewClassFilter, previewNumberFilter],
  );
  const previewShowsSingleClass =
    new Set(filteredPreviewRows.map((row) => `${row.grade}:${row.class}`))
      .size === 1;
  const previewPageSize = previewShowsSingleClass
    ? Math.max(1, filteredPreviewRows.length)
    : PREVIEW_PAGE_SIZE;
  const previewTotalPages = Math.max(
    1,
    Math.ceil(filteredPreviewRows.length / previewPageSize),
  );
  const safePreviewPage = Math.min(Math.max(1, previewPage), previewTotalPages);
  const previewStartIndex = (safePreviewPage - 1) * previewPageSize;
  const previewRows = filteredPreviewRows.slice(
    previewStartIndex,
    previewStartIndex + previewPageSize,
  );
  const parsedHasObjectiveOmr = hasObjectiveOmrItems(parsed?.items || []);
  const previewRangeLabel = filteredPreviewRows.length
    ? `${previewStartIndex + 1}-${Math.min(previewStartIndex + previewPageSize, filteredPreviewRows.length)}`
    : "0";
  const previewPageItems = useMemo(
    () => getPreviewPageItems(safePreviewPage, previewTotalPages),
    [safePreviewPage, previewTotalPages],
  );
  const isSinglePerformanceUpload =
    !isWrittenExamMode && parsed?.format !== "neis";
  const existingUploadAssessmentOrder = useMemo(() => {
    if (!isSinglePerformanceUpload) return "";
    const existing = rosters.find(
      (roster) =>
        roster.title === title.trim() &&
        roster.subject === "역사" &&
        roster.targetGrade === parsed?.rows[0]?.grade,
    );
    const order = existing ? getRosterAssessmentOrder(existing) : 0;
    return order === 1 || order === 2 ? String(order) : "";
  }, [isSinglePerformanceUpload, rosters, title, parsed]);
  const selectedUploadAssessmentOrder =
    existingUploadAssessmentOrder || uploadAssessmentOrder;

  const selectedScoreRoster = useMemo(
    () => rosters.find((roster) => roster.id === scoreListRosterId) || null,
    [rosters, scoreListRosterId],
  );
  const scoreListAllSelected =
    scoreListRosterId === SCORE_LIST_ALL_ROSTERS_VALUE;
  const scoreListSummaryRosters = useMemo(
    () => ({
      firstRoster: isWrittenExamMode
        ? writtenExamObjectiveRosterOptions[0]
        : firstAssessmentRosterOptions[0],
      secondRoster: isWrittenExamMode
        ? writtenExamEssayRosterOptions[0]
        : secondAssessmentRosterOptions[0],
    }),
    [
      firstAssessmentRosterOptions,
      isWrittenExamMode,
      secondAssessmentRosterOptions,
      writtenExamEssayRosterOptions,
      writtenExamObjectiveRosterOptions,
    ],
  );
  const scoreListSummaryLoadKey = [
    SCORE_LIST_ALL_ROSTERS_VALUE,
    scoreListSummaryRosters.firstRoster?.id || "",
    scoreListSummaryRosters.secondRoster?.id || "",
  ].join(":");
  const scoreListSummaryCacheReady =
    scoreListSummaryLoadedKey === scoreListSummaryLoadKey;
  const firstScoreListSummaryMaxScore = getFiniteNumber(
    scoreListSummaryRosters.firstRoster?.totalMaxScore,
  );
  const secondScoreListSummaryMaxScore = getFiniteNumber(
    scoreListSummaryRosters.secondRoster?.totalMaxScore,
  );
  const combinedScoreListSummaryMaxScore =
    firstScoreListSummaryMaxScore !== null ||
    secondScoreListSummaryMaxScore !== null
      ? roundScore(
          (firstScoreListSummaryMaxScore ?? 0) +
            (secondScoreListSummaryMaxScore ?? 0),
        )
      : null;
  const firstScoreListSummaryHeader = formatScoreListSummaryAssessmentLabel(
    isWrittenExamMode
      ? "서답형"
      : scoreListSummaryRosters.firstRoster?.title ||
          SCORE_LIST_FIRST_SUMMARY_LABEL,
    firstScoreListSummaryMaxScore,
  );
  const secondScoreListSummaryHeader = formatScoreListSummaryAssessmentLabel(
    isWrittenExamMode
      ? "논술형"
      : scoreListSummaryRosters.secondRoster?.title ||
          SCORE_LIST_SECOND_SUMMARY_LABEL,
    secondScoreListSummaryMaxScore,
  );
  const combinedScoreListSummaryHeader = formatScoreListSummaryAssessmentLabel(
    isWrittenExamMode ? "합계" : "수행평가 총점",
    combinedScoreListSummaryMaxScore,
  );
  const scoreStatsFirstRoster = scoreListSummaryRosters.firstRoster;
  const scoreStatsSecondRoster = scoreListSummaryRosters.secondRoster;
  const writtenExamStatsGroups = useMemo(() => {
    if (!isWrittenExamMode) return [];
    const byKey = new Map<string, PerformanceScoreRoster["items"][number]>();
    rosters.forEach((roster) => {
      (roster.items || []).forEach((item, index) => {
        const meta = getWrittenExamItemMeta(item, index);
        if (!byKey.has(meta.key)) {
          byKey.set(meta.key, item);
        }
      });
    });
    return buildWrittenExamStatsGroups(Array.from(byKey.values()));
  }, [isWrittenExamMode, rosters]);
  const writtenExamStatsGroupKey: WrittenExamStatsGroupKey =
    isWrittenExamMode && scoreStatsMode === "objective"
      ? "objective"
      : isWrittenExamMode && scoreStatsMode === "essay"
        ? "essay"
        : "all";
  const writtenExamObjectiveStatsGroup =
    writtenExamStatsGroups.find((group) => group.key === "objective") || null;
  const writtenExamFirstStatsGroup =
    writtenExamStatsGroups.find((group) => group.key === "1") || null;
  const writtenExamSecondStatsGroup =
    writtenExamStatsGroups.find((group) => group.key === "2") || null;
  const writtenExamStandaloneEssayStatsGroup =
    writtenExamStatsGroups.find((group) => group.key === "essay") || null;
  const writtenExamEssayStatsGroups = writtenExamStatsGroups.filter(
    (group) => group.key !== "objective",
  );
  const writtenExamFirstGroupMaxScore =
    writtenExamFirstStatsGroup?.maxScore || 0;
  const writtenExamSecondGroupMaxScore =
    writtenExamSecondStatsGroup?.maxScore || 0;
  const writtenExamStandaloneEssayGroupMaxScore =
    writtenExamStandaloneEssayStatsGroup?.maxScore || 0;
  const writtenExamObjectiveGroupMaxScore =
    writtenExamObjectiveStatsGroup?.maxScore || 0;
  const hasWrittenExamObjectiveStats = writtenExamObjectiveGroupMaxScore > 0;
  const writtenExamEssayGroupMaxScore = roundScore(
    writtenExamFirstGroupMaxScore +
      writtenExamSecondGroupMaxScore +
      writtenExamStandaloneEssayGroupMaxScore,
  );
  const hasWrittenExamEssayStats = writtenExamEssayGroupMaxScore > 0;
  const selectedWrittenExamStatsGroups =
    isWrittenExamMode && scoreStatsMode === "objective"
      ? writtenExamObjectiveStatsGroup
        ? [writtenExamObjectiveStatsGroup]
        : []
      : isWrittenExamMode && scoreStatsMode === "essay"
        ? writtenExamEssayStatsGroups
        : [];
  const scoreStatsSelectedRoster = isWrittenExamMode
    ? null
    : scoreStatsMode === "first"
      ? scoreStatsFirstRoster
      : scoreStatsMode === "second"
        ? scoreStatsSecondRoster
        : null;
  const scoreStatsAllSelected = scoreStatsMode === "all";
  const writtenExamScoreStatsRosters = useMemo(() => {
    if (!isWrittenExamMode) return [];
    const sourceRosters =
      scoreStatsMode === "objective"
        ? writtenExamObjectiveRosterOptions
        : scoreStatsMode === "essay"
          ? writtenExamEssayRosterOptions
          : [
              scoreListSummaryRosters.firstRoster,
              scoreListSummaryRosters.secondRoster,
            ];
    const seen = new Set<string>();
    return sourceRosters.filter((roster): roster is PerformanceScoreRoster => {
      if (!roster || seen.has(roster.id)) return false;
      seen.add(roster.id);
      return true;
    });
  }, [
    isWrittenExamMode,
    scoreListSummaryRosters,
    scoreStatsMode,
    writtenExamEssayRosterOptions,
    writtenExamObjectiveRosterOptions,
  ]);
  const scoreStatsSelectionReady = isWrittenExamMode
    ? writtenExamScoreStatsRosters.length > 0
    : !usesCombinedPerformanceSummary && scoreStatsMode === "all"
      ? rosters.length > 0
      : scoreStatsMode === "all"
        ? Boolean(scoreStatsFirstRoster && scoreStatsSecondRoster)
        : Boolean(scoreStatsSelectedRoster);
  const scoreStatsAnyAvailable = isWrittenExamMode
    ? writtenExamObjectiveRosterOptions.length > 0 ||
      writtenExamEssayRosterOptions.length > 0
    : usesCombinedPerformanceSummary
      ? Boolean(
          (scoreStatsFirstRoster && scoreStatsSecondRoster) ||
          scoreStatsFirstRoster ||
          scoreStatsSecondRoster,
        )
      : rosters.length > 0;
  const scoreStatsLoadKey = isWrittenExamMode
    ? [
        activeScoreKind,
        scoreStatsMode,
        ...writtenExamScoreStatsRosters.map((roster) => roster.id),
      ].join(":")
    : !usesCombinedPerformanceSummary && scoreStatsMode === "all"
      ? [
          activeScoreKind,
          SCORE_LIST_ALL_ROSTERS_VALUE,
          ...rosters.map((roster) => roster.id),
        ].join(":")
      : scoreStatsMode === "all"
        ? scoreListSummaryLoadKey
        : [scoreStatsMode, scoreStatsSelectedRoster?.id || ""].join(":");
  const scoreStatsTitle = isWrittenExamMode
    ? scoreStatsMode === "objective"
      ? "서답형"
      : scoreStatsMode === "essay"
        ? "논술형"
        : managerCopy.allScoresTitle
    : !usesCombinedPerformanceSummary && scoreStatsMode === "all"
      ? managerCopy.allScoresTitle
      : scoreStatsMode === "all"
        ? combinedScoreListSummaryHeader
        : scoreStatsMode === "first"
          ? firstScoreListSummaryHeader
          : secondScoreListSummaryHeader;
  const scoreStatsTotalMaxScore =
    isWrittenExamMode && scoreStatsMode === "objective"
      ? writtenExamObjectiveGroupMaxScore
      : isWrittenExamMode && scoreStatsMode === "essay"
        ? writtenExamEssayGroupMaxScore
        : !usesCombinedPerformanceSummary && scoreStatsMode === "all"
          ? rosters.reduce(
              (max, roster) =>
                Math.max(max, getFiniteNumber(roster.totalMaxScore) ?? 0),
              0,
            )
          : scoreStatsMode === "all"
            ? combinedScoreListSummaryMaxScore
            : scoreStatsSelectedRoster?.totalMaxScore;
  const scoreStatsModeOptions: Array<{
    mode: ScoreStatsMode;
    label: string;
    disabled: boolean;
  }> = isWrittenExamMode
    ? [
        {
          mode: "all",
          label: "전체",
          disabled: !scoreStatsAnyAvailable,
        },
        {
          mode: "objective",
          label: "서답형",
          disabled: !hasWrittenExamObjectiveStats,
        },
        {
          mode: "essay",
          label: "논술형",
          disabled: !hasWrittenExamEssayStats,
        },
      ]
    : usesCombinedPerformanceSummary
      ? [
          {
            mode: "all",
            label: "전체",
            disabled: !(scoreStatsFirstRoster && scoreStatsSecondRoster),
          },
          {
            mode: "first",
            label: `1차 ${SCORE_LIST_FIRST_SUMMARY_LABEL}`,
            disabled: !scoreStatsFirstRoster,
          },
          {
            mode: "second",
            label: `2차 ${SCORE_LIST_SECOND_SUMMARY_LABEL}`,
            disabled: !scoreStatsSecondRoster,
          },
        ]
      : [
          {
            mode: "all",
            label: "전체",
            disabled: rosters.length === 0,
          },
        ];

  useEffect(() => {
    setClassSheetFirstRosterId((current) => {
      if (
        current &&
        classSheetFirstRosterOptions.some((roster) => roster.id === current)
      ) {
        return current;
      }
      if (
        selectedScoreRoster &&
        classSheetFirstRosterOptions.some(
          (roster) => roster.id === selectedScoreRoster.id,
        )
      ) {
        return selectedScoreRoster.id;
      }
      return classSheetFirstRosterOptions[0]?.id || "";
    });
  }, [classSheetFirstRosterOptions, selectedScoreRoster]);

  useEffect(() => {
    setClassSheetSecondRosterId((current) => {
      if (
        current &&
        classSheetSecondRosterOptions.some((roster) => roster.id === current)
      ) {
        return current;
      }
      if (
        selectedScoreRoster &&
        classSheetSecondRosterOptions.some(
          (roster) => roster.id === selectedScoreRoster.id,
        )
      ) {
        return selectedScoreRoster.id;
      }
      return classSheetSecondRosterOptions[0]?.id || "";
    });
  }, [classSheetSecondRosterOptions, selectedScoreRoster]);

  const scoreListGradeOptions = useMemo(() => {
    const values = new Set<string>();
    rosters.forEach((roster) => {
      if (roster.targetGrade) values.add(roster.targetGrade);
      (buildActiveStudentRoster(roster, students).rows || []).forEach((row) => {
        if (row.grade) values.add(row.grade);
      });
    });
    return Array.from(values).sort(
      (a, b) => Number(a) - Number(b) || a.localeCompare(b, "ko"),
    );
  }, [rosters, students]);
  const scoreListClassOptions = useMemo(() => {
    const values = new Set<string>();
    const sourceRosters = scoreListAllSelected
      ? usesCombinedPerformanceSummary || isWrittenExamMode
        ? [
            scoreListSummaryRosters.firstRoster,
            scoreListSummaryRosters.secondRoster,
          ]
        : rosters
      : [selectedScoreRoster];
    sourceRosters.filter(Boolean).forEach((roster) => {
      (roster?.classes || []).forEach((classValue) => {
        if (classValue) values.add(classValue);
      });
      (roster
        ? buildActiveStudentRoster(roster, students).rows || []
        : []
      ).forEach((row) => {
        if (row.class) values.add(row.class);
      });
    });
    return Array.from(values).sort(
      (a, b) => Number(a) - Number(b) || a.localeCompare(b, "ko"),
    );
  }, [
    isWrittenExamMode,
    rosters,
    scoreListAllSelected,
    scoreListSummaryRosters,
    selectedScoreRoster,
    usesCombinedPerformanceSummary,
    students,
  ]);
  const scoreListReady =
    !scoreListAllSelected &&
    !!selectedScoreRoster &&
    scoreListLoadedRosterId === selectedScoreRoster.id;
  const scoreListSummaryReady =
    (usesCombinedPerformanceSummary || isWrittenExamMode) &&
    scoreListAllSelected &&
    scoreListLoadedRosterId === SCORE_LIST_ALL_ROSTERS_VALUE &&
    scoreListSummaryCacheReady;
  const scoreListAllRecordsReady =
    !usesCombinedPerformanceSummary &&
    !isWrittenExamMode &&
    scoreListAllSelected &&
    scoreListLoadedRosterId === SCORE_LIST_ALL_ROSTERS_VALUE;
  const scoreListDisplayReady = scoreListReady || scoreListAllRecordsReady;
  const scoreListSearchKey = useMemo(
    () => normalizeStudentName(scoreListSearch).toLocaleLowerCase(),
    [scoreListSearch],
  );
  const scoreListSearchActive = scoreListSearchKey.length > 0;
  const scoreListBaseRecords = useMemo(() => {
    if (!scoreListDisplayReady) return [];
    return scoreListRecords.filter((record) => {
      if (
        !isSemesterArchive &&
        !students.some((student) => student.uid === record.uid)
      )
        return false;
      const gradeMatched =
        scoreListGradeFilter === "all" ||
        normalizeSchoolValue(record.grade) ===
          normalizeSchoolValue(scoreListGradeFilter);
      const identityKey = normalizeStudentName(
        `${record.studentName} ${record.class}반 ${record.number}번`,
      ).toLocaleLowerCase();
      const searchMatched =
        !scoreListSearchActive || identityKey.includes(scoreListSearchKey);
      return gradeMatched && searchMatched;
    });
  }, [
    scoreListDisplayReady,
    scoreListGradeFilter,
    scoreListRecords,
    scoreListSearchActive,
    scoreListSearchKey,
    students,
  ]);
  const scoreListSummaryBaseStudents = useMemo(() => {
    if (!scoreListSummaryReady) return [];
    return scoreListSummaryStudents.filter((student) => {
      if (
        !isSemesterArchive &&
        !students.some((profile) => profile.uid === student.uid)
      )
        return false;
      const gradeMatched =
        scoreListGradeFilter === "all" ||
        normalizeSchoolValue(student.grade) ===
          normalizeSchoolValue(scoreListGradeFilter);
      const identityKey = normalizeStudentName(
        `${student.studentName} ${student.class}반 ${student.number}번`,
      ).toLocaleLowerCase();
      const searchMatched =
        !scoreListSearchActive || identityKey.includes(scoreListSearchKey);
      return gradeMatched && searchMatched;
    });
  }, [
    scoreListGradeFilter,
    scoreListSearchActive,
    scoreListSearchKey,
    scoreListSummaryReady,
    scoreListSummaryStudents,
    students,
  ]);
  const scoreListClassPageOptions = useMemo(() => {
    if (scoreListSearchActive) return [];
    if (scoreListClassFilter !== "all") return [scoreListClassFilter];
    const values = new Set<string>();
    const sourceRows = scoreListSummaryReady
      ? scoreListSummaryBaseStudents
      : scoreListBaseRecords;
    sourceRows.forEach((record) => {
      if (record.class) values.add(record.class);
    });
    return Array.from(values).sort(
      (a, b) => Number(a) - Number(b) || a.localeCompare(b, "ko"),
    );
  }, [
    scoreListBaseRecords,
    scoreListClassFilter,
    scoreListSearchActive,
    scoreListSummaryBaseStudents,
    scoreListSummaryReady,
  ]);
  const scoreListClassTotalPages = Math.max(
    1,
    scoreListClassPageOptions.length,
  );
  const safeScoreListClassPage = Math.min(
    Math.max(1, scoreListClassPage),
    scoreListClassTotalPages,
  );
  const activeScoreListClass = scoreListSearchActive
    ? ""
    : scoreListClassFilter !== "all"
      ? scoreListClassFilter
      : scoreListClassPageOptions[safeScoreListClassPage - 1] || "";
  const filteredScoreListRecords = useMemo(() => {
    if (!scoreListDisplayReady) return [];
    if (scoreListSearchActive) {
      if (scoreListClassFilter === "all") return scoreListBaseRecords;
      return scoreListBaseRecords.filter(
        (record) =>
          normalizeSchoolValue(record.class) ===
          normalizeSchoolValue(scoreListClassFilter),
      );
    }
    if (!scoreListDisplayReady || !activeScoreListClass) return [];
    return scoreListBaseRecords.filter(
      (record) =>
        normalizeSchoolValue(record.class) ===
        normalizeSchoolValue(activeScoreListClass),
    );
  }, [
    activeScoreListClass,
    scoreListBaseRecords,
    scoreListClassFilter,
    scoreListDisplayReady,
    scoreListSearchActive,
  ]);
  const filteredScoreListSummaryStudents = useMemo(() => {
    if (scoreListSearchActive) {
      if (!scoreListSummaryReady) return [];
      if (scoreListClassFilter === "all") return scoreListSummaryBaseStudents;
      return scoreListSummaryBaseStudents.filter(
        (student) =>
          normalizeSchoolValue(student.class) ===
          normalizeSchoolValue(scoreListClassFilter),
      );
    }
    if (!scoreListSummaryReady || !activeScoreListClass) return [];
    return scoreListSummaryBaseStudents.filter(
      (student) =>
        normalizeSchoolValue(student.class) ===
        normalizeSchoolValue(activeScoreListClass),
    );
  }, [
    activeScoreListClass,
    scoreListClassFilter,
    scoreListSearchActive,
    scoreListSummaryBaseStudents,
    scoreListSummaryReady,
  ]);
  const sortedFilteredScoreListSummaryStudents = useMemo(
    () =>
      sortScoreListSummaryStudents(
        filteredScoreListSummaryStudents,
        scoreListSort,
      ),
    [filteredScoreListSummaryStudents, scoreListSort],
  );
  const sortedFilteredScoreListRecords = useMemo(
    () => sortScoreListRecords(filteredScoreListRecords, scoreListSort),
    [filteredScoreListRecords, scoreListSort],
  );
  const scoreListDisplayItems = useMemo(() => {
    if (selectedScoreRoster) return selectedScoreRoster.items || [];
    const byName = new Map<string, PerformanceScoreRoster["items"][number]>();
    rosters.forEach((roster) => {
      (roster.items || []).forEach((item, index) => {
        const key = item.name || item.shortName || `item-${index}`;
        if (!byName.has(key)) byName.set(key, item);
      });
    });
    scoreListRecords.forEach((record) => {
      (record.items || []).forEach((item, index) => {
        const key = item.name || item.shortName || `item-${index}`;
        if (!byName.has(key)) byName.set(key, item);
      });
    });
    return Array.from(byName.values());
  }, [rosters, scoreListRecords, selectedScoreRoster]);
  const scoreListDisplayItemEntries = useMemo(
    () =>
      scoreListDisplayItems.map((item, index) => ({
        item,
        index,
      })),
    [scoreListDisplayItems],
  );
  const scoreListTableItemEntries = useMemo(
    () =>
      scoreListDisplayItemEntries.filter(
        ({ item, index }) =>
          !(
            isWrittenExamMode &&
            !scoreEditing &&
            isObjectiveWrittenExamScoreItem(item, index)
          ),
      ),
    [isWrittenExamMode, scoreEditing, scoreListDisplayItemEntries],
  );
  const scoreListHasObjectiveOmr =
    isWrittenExamMode &&
    (hasObjectiveOmrItems(scoreListDisplayItems) ||
      scoreListRecords.some((record) =>
        hasObjectiveOmrItems(record.items || []),
      ));
  const scoreListShowsObjectiveSummary =
    scoreListHasObjectiveOmr && !scoreEditing;
  const scoreListDisplayTitle =
    selectedScoreRoster?.title || managerCopy.allScoresTitle;
  const scoreListDisplayMaxScore =
    selectedScoreRoster?.totalMaxScore ||
    scoreListRecords.reduce(
      (max, record) =>
        Math.max(max, getFiniteNumber(record.totalMaxScore) ?? 0),
      0,
    );
  const scoreStatsFallbackRecords = useMemo(() => {
    if (isWrittenExamMode) {
      if (
        writtenExamScoreStatsRosters.some((roster) =>
          isWrittenExamObjectiveRoster(roster),
        )
      ) {
        return [];
      }
      const records = writtenExamScoreStatsRosters.flatMap((roster) =>
        (buildActiveStudentRoster(roster, students).rows || [])
          .filter((row) => rosterRowHasScore(row))
          .map((row) => buildRecordFromRosterRow(roster, row)),
      );
      return writtenExamStatsGroupKey === "all"
        ? mergeWrittenExamScoreRecordsByStudent(records)
        : filterWrittenExamStatsRecords(records, writtenExamStatsGroupKey);
    }
    if (scoreStatsAllSelected) {
      if (!usesCombinedPerformanceSummary) {
        return rosters.flatMap((roster) =>
          (buildActiveStudentRoster(roster, students).rows || [])
            .filter((row) => rosterRowHasScore(row))
            .map((row) => buildRecordFromRosterRow(roster, row)),
        );
      }
      const summaryStudents = scoreListSummaryCacheReady
        ? scoreListSummaryStudents
        : scoreStatsFirstRoster && scoreStatsSecondRoster
          ? buildScoreListSummaryStudents(
              buildScoreListRecordsFromRosterRows(
                buildActiveStudentRoster(scoreStatsFirstRoster, students),
              ),
              buildScoreListRecordsFromRosterRows(
                buildActiveStudentRoster(scoreStatsSecondRoster, students),
              ),
            )
          : [];
      return buildCombinedScoreStatsRecords(summaryStudents, {
        year,
        semester,
        firstRoster: scoreStatsFirstRoster,
        secondRoster: scoreStatsSecondRoster,
        totalMaxScore: combinedScoreListSummaryMaxScore ?? 0,
      });
    }
    if (!scoreStatsSelectedRoster) return [];
    return (
      buildActiveStudentRoster(scoreStatsSelectedRoster, students).rows || []
    )
      .filter((row) => rosterRowHasScore(row))
      .map((row) => buildRecordFromRosterRow(scoreStatsSelectedRoster, row));
  }, [
    combinedScoreListSummaryMaxScore,
    isWrittenExamMode,
    rosters,
    scoreListSummaryCacheReady,
    scoreListSummaryStudents,
    scoreStatsAllSelected,
    scoreStatsFirstRoster,
    scoreStatsSecondRoster,
    scoreStatsSelectedRoster,
    semester,
    usesCombinedPerformanceSummary,
    writtenExamScoreStatsRosters,
    writtenExamStatsGroupKey,
    year,
    students,
  ]);
  const scoreStatsCombinedStudents = useMemo(() => {
    if (!usesCombinedPerformanceSummary) return [];
    if (!scoreStatsAllSelected) return [];
    const combined = scoreListSummaryCacheReady
      ? scoreListSummaryStudents
      : scoreStatsFirstRoster && scoreStatsSecondRoster
        ? buildScoreListSummaryStudents(
            buildScoreListRecordsFromRosterRows(
              buildActiveStudentRoster(scoreStatsFirstRoster, students),
            ),
            buildScoreListRecordsFromRosterRows(
              buildActiveStudentRoster(scoreStatsSecondRoster, students),
            ),
          )
        : [];
    return isSemesterArchive
      ? combined
      : combined.filter((student) =>
          students.some((profile) => profile.uid === student.uid),
        );
  }, [
    scoreListSummaryCacheReady,
    scoreListSummaryStudents,
    scoreStatsAllSelected,
    scoreStatsFirstRoster,
    scoreStatsSecondRoster,
    usesCombinedPerformanceSummary,
    students,
  ]);
  const scoreStatsRecordsReady =
    !!scoreStatsLoadKey && scoreStatsLoadedRosterId === scoreStatsLoadKey;
  const scoreStatsSourceRecords = useMemo(() => {
    const selectRecords = () => {
      if (isWrittenExamMode) {
        return scoreStatsRecordsReady
          ? scoreStatsRecords
          : scoreStatsFallbackRecords;
      }
      if (scoreStatsRecordsReady) return scoreStatsRecords;
      if (
        scoreStatsAllSelected &&
        scoreListSummaryCacheReady &&
        scoreListSummaryStudents.length > 0
      ) {
        return scoreStatsFallbackRecords;
      }
      if (
        !scoreStatsAllSelected &&
        scoreListReady &&
        scoreStatsSelectedRoster &&
        scoreListLoadedRosterId === scoreStatsSelectedRoster.id &&
        scoreListRecords.length > 0
      ) {
        return scoreListRecords;
      }
      return scoreStatsFallbackRecords;
    };
    const selectedRecords = selectRecords();
    if (isSemesterArchive)
      return selectedRecords.filter(
        (record) => !isPerformanceMovementRecord(record),
      );
    const activeByUid = new Map(
      students.map((student) => [student.uid, student]),
    );
    return selectedRecords.flatMap((record) => {
      const student = activeByUid.get(record.uid);
      return student &&
        !student.movementLabel &&
        !isPerformanceMovementRecord(record)
        ? [
            {
              ...record,
              grade: student.grade,
              class: student.class,
              number: student.number,
              studentName: student.name,
            },
          ]
        : [];
    });
  }, [
    students,
    scoreListLoadedRosterId,
    scoreListReady,
    scoreListRecords,
    scoreListSummaryCacheReady,
    scoreListSummaryStudents.length,
    scoreStatsFallbackRecords,
    scoreStatsAllSelected,
    scoreStatsRecords,
    scoreStatsRecordsReady,
    scoreStatsSelectedRoster,
    isWrittenExamMode,
  ]);
  const scoreStatsClassOptions = useMemo(() => {
    const values = new Set<string>();
    const sourceRosters = isWrittenExamMode
      ? writtenExamScoreStatsRosters
      : scoreStatsAllSelected
        ? usesCombinedPerformanceSummary
          ? [scoreStatsFirstRoster, scoreStatsSecondRoster]
          : rosters
        : [scoreStatsSelectedRoster];
    sourceRosters.filter(Boolean).forEach((roster) => {
      (roster?.classes || []).forEach((classValue) => {
        const normalized = normalizeSchoolValue(classValue);
        if (normalized) values.add(normalized);
      });
      (roster?.rows || []).forEach((row) => {
        const normalized = normalizeSchoolValue(row.class);
        if (normalized) values.add(normalized);
      });
    });
    scoreStatsSourceRecords.forEach((record) => {
      const normalized = normalizeSchoolValue(record.class);
      if (normalized) values.add(normalized);
    });
    return Array.from(values).sort(compareSchoolValue);
  }, [
    rosters,
    isWrittenExamMode,
    scoreStatsAllSelected,
    scoreStatsFirstRoster,
    scoreStatsSecondRoster,
    scoreStatsSelectedRoster,
    scoreStatsSourceRecords,
    usesCombinedPerformanceSummary,
    writtenExamScoreStatsRosters,
  ]);
  const scoreStatsClassOptionsKey = scoreStatsClassOptions.join("|");

  useEffect(() => {
    setScoreStatsClassFilter((current) => {
      if (current && scoreStatsClassOptions.includes(current)) return current;
      if (
        scoreListClassFilter !== "all" &&
        scoreStatsClassOptions.includes(scoreListClassFilter)
      ) {
        return scoreListClassFilter;
      }
      if (
        activeScoreListClass &&
        scoreStatsClassOptions.includes(activeScoreListClass)
      ) {
        return activeScoreListClass;
      }
      return scoreStatsClassOptions[0] || "";
    });
  }, [activeScoreListClass, scoreListClassFilter, scoreStatsClassOptionsKey]);

  const scoreStatsSelectedRecords = useMemo(() => {
    if (!scoreStatsClassFilter) return [];
    return scoreStatsSourceRecords.filter(
      (record) =>
        normalizeSchoolValue(record.class) ===
        normalizeSchoolValue(scoreStatsClassFilter),
    );
  }, [scoreStatsClassFilter, scoreStatsSourceRecords]);
  const scoreStats = useMemo(() => {
    const totalMaxScore = getSummaryMaxScore(
      scoreStatsSourceRecords,
      scoreStatsTotalMaxScore,
    );
    const overall = buildScoreSummary(scoreStatsSourceRecords, totalMaxScore);
    const selected = buildScoreSummary(
      scoreStatsSelectedRecords,
      totalMaxScore,
    );
    const selectedDifference =
      selected.average !== null && overall.average !== null
        ? roundScore(selected.average - overall.average)
        : null;
    const overallScoreStudents = buildScoreStatsStudents(
      scoreStatsSourceRecords,
      totalMaxScore,
    );
    const selectedScoreStudents = buildScoreStatsStudents(
      scoreStatsSelectedRecords,
      totalMaxScore,
    );
    const highScoreGroups: ScoreStatsStudentGroup[] = [
      {
        key: "perfect",
        label: getScoreStatsPerfectLabel(totalMaxScore),
        description: "만점 학생",
        overallStudents: overallScoreStudents.filter(
          isPerfectScoreStatsStudent,
        ),
        selectedStudents: selectedScoreStudents.filter(
          isPerfectScoreStatsStudent,
        ),
      },
      {
        key: "nineties",
        label: getScoreStatsNinetiesLabel(totalMaxScore),
        description: "만점 제외 90점대 학생",
        overallStudents: overallScoreStudents.filter(
          isNinetiesScoreStatsStudent,
        ),
        selectedStudents: selectedScoreStudents.filter(
          isNinetiesScoreStatsStudent,
        ),
      },
    ];
    const byClass = new Map<string, PerformanceScoreRecord[]>();
    scoreStatsSourceRecords.forEach((record) => {
      const classValue = normalizeSchoolValue(record.class);
      if (!classValue) return;
      byClass.set(classValue, [...(byClass.get(classValue) || []), record]);
    });
    const classSummaries = Array.from(byClass.entries()).map(
      ([classValue, records]) => {
        const summary = buildScoreSummary(records, totalMaxScore);
        return {
          ...summary,
          classValue,
          difference:
            summary.average !== null && overall.average !== null
              ? roundScore(summary.average - overall.average)
              : null,
        };
      },
    );
    const sortedClassSummaries = sortClassScoreSummaries(
      classSummaries,
      classStatsSort,
    );
    const itemSummarySourceItems =
      isWrittenExamMode && scoreStatsMode !== "all"
        ? selectedWrittenExamStatsGroups.flatMap((group) =>
            group.items.map(({ item }) => item),
          )
        : usesCombinedPerformanceSummary && scoreStatsAllSelected
          ? []
          : scoreStatsSelectedRoster?.items || scoreListDisplayItems;
    const itemSummaries: ItemScoreSummary[] = itemSummarySourceItems.map(
      (item, index) => {
        const writtenExamItemMeta = isWrittenExamMode
          ? getWrittenExamItemMeta(item, index)
          : null;
        const itemMaxScore = getSummaryMaxScore(
          [],
          getFiniteNumber(item.maxScore) || 0,
        );
        const itemOverall = buildItemScoreSummary(
          scoreStatsSourceRecords,
          index,
          itemMaxScore,
        );
        const itemSelected = buildItemScoreSummary(
          scoreStatsSelectedRecords,
          index,
          itemMaxScore,
        );
        return {
          index,
          label: writtenExamItemMeta
            ? selectedWrittenExamStatsGroups.length > 0
              ? writtenExamItemMeta.label
              : writtenExamItemMeta.fullLabel
            : getItemLabel(item),
          shortLabel: writtenExamItemMeta?.label,
          fullLabel: writtenExamItemMeta?.fullLabel,
          groupKey: writtenExamItemMeta?.groupKey,
          groupLabel: writtenExamItemMeta?.groupLabel,
          name: item.name,
          maxScore: itemMaxScore,
          overall: itemOverall,
          selected: itemSelected,
          difference:
            itemSelected.average !== null && itemOverall.average !== null
              ? roundScore(itemSelected.average - itemOverall.average)
              : null,
        };
      },
    );
    const getBucketCount = (
      records: PerformanceScoreRecord[],
      bucket: (typeof SCORE_DISTRIBUTION_BUCKETS)[number],
    ) =>
      records.filter((record) => {
        const score = getEnteredTotalScore(record);
        const recordMaxScore = getRecordTotalMaxScore(record) || totalMaxScore;
        if (score === null || recordMaxScore <= 0) return false;
        const percent = (score / recordMaxScore) * 100;
        return percent >= bucket.min && percent < bucket.max;
      }).length;
    const distribution = SCORE_DISTRIBUTION_BUCKETS.map((bucket) => ({
      ...bucket,
      overallCount: getBucketCount(scoreStatsSourceRecords, bucket),
      selectedCount: getBucketCount(scoreStatsSelectedRecords, bucket),
    }));
    const maxDistributionCount = Math.max(
      1,
      ...distribution.flatMap((bucket) => [
        bucket.overallCount,
        bucket.selectedCount,
      ]),
    );
    const overallCurve = buildNormalCurveSummary(
      scoreStatsSourceRecords,
      totalMaxScore,
    );
    const selectedCurve = buildNormalCurveSummary(
      scoreStatsSelectedRecords,
      totalMaxScore,
    );
    const maxCurveDensity = Math.max(
      0,
      ...overallCurve.points.map((point) => point.y),
      ...selectedCurve.points.map((point) => point.y),
    );
    return {
      totalMaxScore,
      overall,
      selected,
      selectedDifference,
      classSummaries: sortedClassSummaries,
      highScoreGroups,
      topStudents: overallScoreStudents.slice(0, SCORE_STATS_TOP_STUDENT_LIMIT),
      assessmentContributions:
        usesCombinedPerformanceSummary && scoreStatsAllSelected
          ? buildAssessmentContributionSummaries(scoreStatsCombinedStudents, {
              firstMaxScore: firstScoreListSummaryMaxScore ?? 0,
              secondMaxScore: secondScoreListSummaryMaxScore ?? 0,
            })
          : [],
      writtenExamContributions:
        isWrittenExamMode && scoreStatsAllSelected
          ? buildWrittenExamContributionSummaries(scoreStatsSourceRecords, {
              firstMaxScore: hasWrittenExamObjectiveStats
                ? writtenExamObjectiveGroupMaxScore
                : writtenExamEssayGroupMaxScore,
              secondMaxScore: hasWrittenExamObjectiveStats
                ? writtenExamEssayGroupMaxScore
                : 0,
              firstGroupKeys: hasWrittenExamObjectiveStats
                ? ["objective"]
                : ["essay"],
              secondGroupKeys: hasWrittenExamObjectiveStats ? ["essay"] : [],
            })
          : [],
      itemSummaries,
      distribution,
      maxDistributionCount,
      normalCurve: {
        overall: overallCurve,
        selected: selectedCurve,
        maxDensity: maxCurveDensity,
      },
    };
  }, [
    classStatsSort,
    scoreListDisplayItems,
    isWrittenExamMode,
    selectedWrittenExamStatsGroups,
    scoreStatsAllSelected,
    scoreStatsCombinedStudents,
    scoreStatsSelectedRecords,
    scoreStatsSelectedRoster,
    scoreStatsSourceRecords,
    scoreStatsTotalMaxScore,
    firstScoreListSummaryMaxScore,
    secondScoreListSummaryMaxScore,
    usesCombinedPerformanceSummary,
    writtenExamFirstGroupMaxScore,
    writtenExamSecondGroupMaxScore,
    writtenExamObjectiveGroupMaxScore,
    writtenExamEssayGroupMaxScore,
    hasWrittenExamObjectiveStats,
  ]);
  const writtenExamItemSummaryGroups = useMemo(() => {
    if (!isWrittenExamMode) return [];
    const groups = new Map<
      string,
      {
        key: string;
        label: string;
        maxScore: number;
        items: ItemScoreSummary[];
      }
    >();

    scoreStats.itemSummaries.forEach((item) => {
      const rawKey = item.groupKey || "essay";
      const key = rawKey === "objective" ? "objective" : "essay";
      const label = rawKey === "objective" ? "서답형" : "논술형";
      const group = groups.get(key) || {
        key,
        label,
        maxScore: 0,
        items: [],
      };
      group.maxScore = roundScore(group.maxScore + item.maxScore);
      group.items.push(item);
      groups.set(key, group);
    });

    return Array.from(groups.values()).sort((left, right) => {
      if (left.key === "objective" && right.key !== "objective") return -1;
      if (right.key === "objective" && left.key !== "objective") return 1;
      const leftNumber = getFiniteNumber(left.key);
      const rightNumber = getFiniteNumber(right.key);
      if (
        leftNumber !== null &&
        rightNumber !== null &&
        leftNumber !== rightNumber
      ) {
        return leftNumber - rightNumber;
      }
      return left.label.localeCompare(right.label, "ko", { numeric: true });
    });
  }, [isWrittenExamMode, scoreStats.itemSummaries]);
  const showScoreStatsItemDetail =
    (!isWrittenExamMode || writtenExamItemSummaryGroups.length === 0) &&
    (!scoreStatsAllSelected || !usesCombinedPerformanceSummary);
  const scoreStatsContributionSummaries = isWrittenExamMode
    ? scoreStats.writtenExamContributions
    : scoreStats.assessmentContributions;
  const showScoreStatsContributionSection =
    scoreStatsAllSelected &&
    (isWrittenExamMode || usesCombinedPerformanceSummary);
  const scoreStatsContributionMaxScore = isWrittenExamMode
    ? hasWrittenExamObjectiveStats
      ? roundScore(
          writtenExamObjectiveGroupMaxScore + writtenExamEssayGroupMaxScore,
        )
      : writtenExamEssayGroupMaxScore
    : scoreStats.totalMaxScore;
  const scoreStatsContributionTitle = isWrittenExamMode
    ? hasWrittenExamObjectiveStats
      ? "학급별 서답형·논술형 점수"
      : "학급별 논술형 점수"
    : "학급별 1·2차 수행평가 점수";
  const scoreStatsFirstContributionLabel = isWrittenExamMode
    ? hasWrittenExamObjectiveStats
      ? "서답형"
      : "논술형"
    : `1차 ${SCORE_LIST_FIRST_SUMMARY_LABEL}`;
  const scoreStatsSecondContributionLabel = isWrittenExamMode
    ? hasWrittenExamObjectiveStats
      ? "논술형"
      : ""
    : `2차 ${SCORE_LIST_SECOND_SUMMARY_LABEL}`;
  const scoreStatsFirstContributionMaxScore = isWrittenExamMode
    ? hasWrittenExamObjectiveStats
      ? writtenExamObjectiveGroupMaxScore
      : writtenExamEssayGroupMaxScore
    : firstScoreListSummaryMaxScore;
  const scoreStatsSecondContributionMaxScore = isWrittenExamMode
    ? hasWrittenExamObjectiveStats
      ? writtenExamEssayGroupMaxScore
      : 0
    : secondScoreListSummaryMaxScore;
  const showScoreStatsSecondContribution = Boolean(
    scoreStatsSecondContributionLabel && scoreStatsSecondContributionMaxScore,
  );
  const scoreStatsContributionEmptyMessage = isWrittenExamMode
    ? hasWrittenExamObjectiveStats
      ? "반별 서답형·논술형 평균을 계산할 데이터가 없습니다."
      : "반별 논술형 평균을 계산할 데이터가 없습니다."
    : "반별 1·2차 점수 평균을 계산할 데이터가 없습니다.";
  const activeScoreStatsStudentGroup =
    scoreStats.highScoreGroups.find(
      (group) => group.key === scoreStatsStudentGroupKey,
    ) ||
    scoreStats.highScoreGroups[0] ||
    null;
  const objectionSummary = useMemo(
    () => ({
      total: objections.length,
      pending: objections.filter((item) => item.status === "pending").length,
      accepted: objections.filter((item) => item.status === "accepted").length,
      rejected: objections.filter((item) => item.status === "rejected").length,
    }),
    [objections],
  );
  const answerSheetRequestSummary = useMemo(
    () => ({
      total: answerSheetRequests.length,
      pending: answerSheetRequests.filter((item) => item.status === "pending")
        .length,
      reviewed: answerSheetRequests.filter((item) => item.status === "reviewed")
        .length,
    }),
    [answerSheetRequests],
  );
  const objectionRequestsBusy = Boolean(
    objectionReviewingAction || answerSheetRequestReviewingId,
  );
  const pendingObjectionRequestCount =
    objectionSummary.pending + answerSheetRequestSummary.pending;
  const summaryExportRosters = useMemo(() => {
    return {
      firstRoster:
        rosters.find((roster) => roster.id === classSheetFirstRosterId) ||
        undefined,
      secondRoster:
        rosters.find((roster) => roster.id === classSheetSecondRosterId) ||
        undefined,
    };
  }, [classSheetFirstRosterId, classSheetSecondRosterId, rosters]);
  const classSheetGradeOptions = useMemo(() => {
    const values = new Set<string>();
    if (targetGrade) values.add(targetGrade);
    [summaryExportRosters.firstRoster, summaryExportRosters.secondRoster]
      .filter(Boolean)
      .forEach((roster) => {
        if (roster?.targetGrade) values.add(roster.targetGrade);
        (roster
          ? buildActiveStudentRoster(roster, students).rows || []
          : []
        ).forEach((row) => {
          if (row.grade) values.add(row.grade);
        });
      });
    return Array.from(values).sort(
      (a, b) => Number(a) - Number(b) || a.localeCompare(b, "ko"),
    );
  }, [summaryExportRosters, targetGrade, students]);
  const classSheetClassOptions = useMemo(() => {
    const values = new Set<string>();
    [summaryExportRosters.firstRoster, summaryExportRosters.secondRoster]
      .filter(Boolean)
      .forEach((roster) => {
        (roster?.classes || []).forEach((classValue) => {
          if (classValue) values.add(classValue);
        });
        (roster
          ? buildActiveStudentRoster(roster, students).rows || []
          : []
        ).forEach((row) => {
          if (row.class) values.add(row.class);
        });
      });
    return Array.from(values).sort(
      (a, b) => Number(a) - Number(b) || a.localeCompare(b, "ko"),
    );
  }, [summaryExportRosters, students]);
  const classSheetSelectionKey = [
    classSheetFirstRosterId,
    classSheetSecondRosterId,
    classSheetGradeFilter,
    classSheetClassFilter,
  ].join("|");
  const classSheetPreviewReady =
    !!classSheetPreviewLoadedKey &&
    classSheetPreviewLoadedKey === classSheetSelectionKey;
  const classSheetSignatureRequirements = useMemo(
    () =>
      !isWrittenExamMode && classSheetPreviewReady
        ? getClassSheetScoreRequirements(
            classSheetPreviewStudents,
            summaryExportRosters,
          )
        : {
            requireFirst: Boolean(summaryExportRosters.firstRoster),
            requireSecond: Boolean(summaryExportRosters.secondRoster),
          },
    [
      summaryExportRosters,
      isWrittenExamMode,
      classSheetPreviewReady,
      classSheetPreviewStudents,
    ],
  );
  const classSheetModalTitle = isWrittenExamMode
    ? "정기시험 서명 현황"
    : "일람표 다운로드";
  const classSheetFirstRosterLabel = isWrittenExamMode
    ? "서답형 점수표"
    : "1차 점수표";
  const classSheetSecondRosterLabel = isWrittenExamMode
    ? "논술형 점수표"
    : "2차 점수표";
  const classSheetFirstScoreLabel = isWrittenExamMode ? "서답형" : "1차 점수";
  const classSheetSecondScoreLabel = isWrittenExamMode ? "논술형" : "2차 점수";
  const classSheetEmptyScoreMessage = isWrittenExamMode
    ? "선택한 학년과 반에 저장된 정기시험 점수가 없습니다."
    : "선택한 학년과 반에 저장된 수행평가 점수가 없습니다.";
  const classSheetLookupDescription = isWrittenExamMode
    ? "학년과 반을 선택한 뒤 현황 조회를 누르면 정기시험 점수와 서명 현황이 표시됩니다."
    : "학년과 반을 선택한 뒤 현황 조회를 누르면 점수와 서명 현황이 표시됩니다.";
  const classSheetStatusSummary = useMemo(() => {
    const firstScoredCount = classSheetPreviewStudents.filter(
      (student) =>
        getClassSheetSummaryScore(student, student.firstRecord) !== null,
    ).length;
    const secondScoredCount = classSheetPreviewStudents.filter(
      (student) =>
        getClassSheetSummaryScore(student, student.secondRecord) !== null,
    ).length;
    const signatureStudents = classSheetPreviewStudents.filter(
      (student) => !isPerformanceMovementStudent(student),
    );
    const signedCount = signatureStudents.filter((student) =>
      getConfirmedSignatureRecord(student, classSheetSignatureRequirements),
    ).length;
    const firstSignedCount = signatureStudents.filter(
      (student) =>
        Boolean(
          student.firstRecord?.signatureImage ||
          student.firstRecord?.confirmation?.signatureImage,
        ) && classSheetSignatureRequirements.requireFirst,
    ).length;
    const secondSignedCount = signatureStudents.filter(
      (student) =>
        Boolean(
          student.secondRecord?.signatureImage ||
          student.secondRecord?.confirmation?.signatureImage,
        ) && classSheetSignatureRequirements.requireSecond,
    ).length;
    const secondOnlySignedCount = signatureStudents.filter((student) => {
      const firstSigned = Boolean(
        student.firstRecord?.signatureImage ||
        student.firstRecord?.confirmation?.signatureImage,
      );
      const secondSigned = Boolean(
        student.secondRecord?.signatureImage ||
        student.secondRecord?.confirmation?.signatureImage,
      );
      return (
        classSheetSignatureRequirements.requireFirst &&
        classSheetSignatureRequirements.requireSecond &&
        secondSigned &&
        !firstSigned
      );
    }).length;
    return {
      totalCount: classSheetPreviewStudents.length,
      firstScoredCount,
      secondScoredCount,
      firstSignedCount,
      secondSignedCount,
      secondOnlySignedCount,
      signedCount,
      unsignedCount: Math.max(0, signatureStudents.length - signedCount),
    };
  }, [classSheetPreviewStudents, classSheetSignatureRequirements]);

  useEffect(() => {
    setClassSheetGradeFilter((current) =>
      current && classSheetGradeOptions.includes(current)
        ? current
        : classSheetGradeOptions[0] || targetGrade,
    );
  }, [classSheetGradeOptions, targetGrade]);

  useEffect(() => {
    setClassSheetClassFilter((current) =>
      current && classSheetClassOptions.includes(current)
        ? current
        : classSheetClassOptions[0] || "",
    );
  }, [classSheetClassOptions]);

  const loadScoreWarningSettings = async (
    options: { refresh?: boolean } = {},
  ) => {
    const readRun = ++warningReadRunRef.current;
    const owner = scoreReadIdentity;
    const isCurrent = () =>
      readRun === warningReadRunRef.current &&
      owner === scoreReadIdentityRef.current;
    const preserveDraft =
      options.refresh && scoreWarningDraft !== scoreWarningSettings.warningText;
    setScoreWarningLoading(true);
    try {
      const settings = await loadPerformanceScoreSettings(config, {
        fromServer: options.refresh,
      });
      if (!isCurrent()) return;
      setScoreWarningSettings(settings);
      if (!preserveDraft) setScoreWarningDraft(settings.warningText);
    } catch (error) {
      if (!isCurrent()) return;
      console.error(
        "Failed to load performance score warning settings:",
        error,
      );
      showToast({
        tone: "error",
        title: "경고 문구를 불러오지 못했습니다.",
        message: "권한과 네트워크 상태를 확인한 뒤 다시 시도해 주세요.",
      });
    } finally {
      if (isCurrent()) setScoreWarningLoading(false);
    }
  };

  const saveScoreWarningSettings = async () => {
    if (scoreWarningSaving) return;
    const normalizedText =
      normalizePerformanceScoreWarningText(scoreWarningDraft);
    if (scoreWarningDraft.length > PERFORMANCE_SCORE_WARNING_MAX_LENGTH) {
      showToast({
        tone: "warning",
        title: "문구가 너무 깁니다.",
        message: `${PERFORMANCE_SCORE_WARNING_MAX_LENGTH}자 이내로 줄여 주세요.`,
      });
      return;
    }
    setScoreWarningSaving(true);
    try {
      const saved = await savePerformanceScoreSettings(config, {
        warningText: normalizedText,
        updatedBy: currentUser?.uid,
      });
      const nextSettings = {
        ...scoreWarningSettings,
        ...saved,
        updatedAt: new Date(),
        updatedBy: currentUser?.uid || "",
      };
      setScoreWarningSettings(nextSettings);
      setScoreWarningDraft(saved.warningText);
      showToast({
        tone: "success",
        title: "경고 문구를 저장했습니다.",
        message: `학생은 이 문구에 동의해야 ${managerCopy.scoreKindLabel} 점수 확인과 서명을 진행할 수 있습니다.`,
      });
    } catch (error) {
      console.error(
        "Failed to save performance score warning settings:",
        error,
      );
      showToast({
        tone: "error",
        title: "경고 문구 저장에 실패했습니다.",
        message: "권한과 네트워크 상태를 확인한 뒤 다시 저장해 주세요.",
      });
    } finally {
      setScoreWarningSaving(false);
    }
  };

  const loadStudents = async (
    options: { force?: boolean; throwOnError?: boolean } = {},
  ): Promise<StudentProfile[]> => {
    const owner = scoreReadIdentity;
    if (
      !options.force &&
      studentsLoaded &&
      studentsCacheOwnerRef.current === owner
    )
      return students;
    if (
      studentsLoadPromiseRef.current &&
      studentsPromiseOwnerRef.current === owner
    )
      return studentsLoadPromiseRef.current;

    const readRun = ++studentsReadRunRef.current;
    setStudentsLoading(true);
    setStudentLoadError("");
    const loadPromise = (async () => {
      const snap = await getDocsFromServer(collection(db, "users"));
      if (
        owner !== scoreReadIdentityRef.current ||
        readRun !== studentsReadRunRef.current
      )
        return [];
      const loaded: StudentProfile[] = [];
      const before: StudentProfile[] = [];
      const allProfiles: StudentProfile[] = [];
      snap.forEach((item) => {
        const data = item.data() as Record<string, unknown>;
        if (!isStudentRosterProfile(data)) return;
        if (isStudentRegistrationPending(data)) return;
        const profile: StudentProfile = normalizeStudentProfile(item.id, data);
        allProfiles.push(profile);
        const movementLabel = !isWrittenExamMode
          ? getPerformanceEnrollmentLabel(data, { year, semester })
          : "";
        if (!movementLabel && !isActiveRosterStudent(data)) {
          if (
            !isWrittenExamMode &&
            wasExcludedBeforeScoreSemester(data, year, semester)
          )
            before.push(profile);
          return;
        }
        if (!profile.name && !profile.number && !profile.class) return;
        if (data.role === "teacher" && !profile.number) return;
        if (movementLabel) profile.movementLabel = movementLabel;
        loaded.push(profile);
      });
      markStudentIdentityConflicts(allProfiles);
      beforeMovementProfilesRef.current = before;
      studentsCacheOwnerRef.current = owner;
      setStudents(loaded);
      setStudentsLoaded(true);
      return loaded;
    })();

    studentsLoadPromiseRef.current = loadPromise;
    studentsPromiseOwnerRef.current = owner;
    try {
      return await loadPromise;
    } catch (error) {
      if (
        owner !== scoreReadIdentityRef.current ||
        studentsLoadPromiseRef.current !== loadPromise
      )
        return [];
      console.error("Failed to load students for performance scores:", error);
      setStudentsLoaded(false);
      setStudentLoadError(
        "학생 명단을 불러오지 못했습니다. 학생 연결을 위해 학생 명단 조회 권한이 필요합니다.",
      );
      if (options.throwOnError) throw error;
      return [];
    } finally {
      if (
        owner === scoreReadIdentityRef.current &&
        studentsLoadPromiseRef.current === loadPromise
      ) {
        studentsLoadPromiseRef.current = null;
        setStudentsLoading(false);
      }
    }
  };

  const loadScoreDocumentRecordsForRoster = async (
    roster: PerformanceScoreRoster,
    fromServer = false,
  ) => {
    const owner = scoreReadIdentity;
    const cached = scoreDocumentRecordsByRosterCacheRef.current.get(roster.id);
    if (cached) return cloneScoreListRecords(cached);

    const cachedPromise = scoreDocumentRecordPromisesByRosterRef.current.get(
      roster.id,
    );
    if (cachedPromise) {
      return cloneScoreListRecords(await cachedPromise);
    }

    const loadPromise = (async () => {
      const snap = await (fromServer ? getDocsFromServer : getDocs)(
        query(
          collectionGroup(db, PERFORMANCE_SCORE_USER_COLLECTION),
          where("rosterId", "==", roster.id),
        ),
      );
      return sortStudentIdentityRows(
        snap.docs
          .map((item) =>
            buildScoreListRecordFromDocument(
              item.id,
              item.data() as PerformanceScoreRecord,
            ),
          )
          .filter((record) => shouldUseScoreDocumentForRoster(record, roster)),
      );
    })();

    scoreDocumentRecordPromisesByRosterRef.current.set(roster.id, loadPromise);
    try {
      const loaded = await loadPromise;
      if (
        owner === scoreReadIdentityRef.current &&
        scoreDocumentRecordPromisesByRosterRef.current.get(roster.id) ===
          loadPromise
      ) {
        scoreDocumentRecordsByRosterCacheRef.current.set(
          roster.id,
          cloneScoreListRecords(loaded),
        );
      }
      return cloneScoreListRecords(loaded);
    } finally {
      if (
        scoreDocumentRecordPromisesByRosterRef.current.get(roster.id) ===
        loadPromise
      )
        scoreDocumentRecordPromisesByRosterRef.current.delete(roster.id);
    }
  };

  const loadScoreDocumentRecordsForLinkedRows = async (
    roster: PerformanceScoreRoster,
    linkedRows: PerformanceScoreRosterRow[],
    fromServer = false,
  ) => {
    const chunkPromises: Array<Promise<ScoreListRecord[]>> = [];
    for (let index = 0; index < linkedRows.length; index += 40) {
      const chunk = linkedRows.slice(index, index + 40);
      chunkPromises.push(
        Promise.all(
          chunk.map((row) =>
            (fromServer ? getDocFromServer : getDoc)(
              doc(
                db,
                "users",
                row.uid,
                PERFORMANCE_SCORE_USER_COLLECTION,
                roster.id,
              ),
            ),
          ),
        ).then((snaps) =>
          snaps.flatMap((snap) =>
            snap.exists()
              ? [
                  buildScoreListRecordFromDocument(
                    snap.id,
                    snap.data() as PerformanceScoreRecord,
                  ),
                ]
              : [],
          ),
        ),
      );
    }
    const loaded = (await Promise.all(chunkPromises)).flat();
    return sortStudentIdentityRows(
      loaded.filter((record) =>
        shouldUseScoreDocumentForRoster(record, roster),
      ),
    );
  };

  const loadPerformanceScoreConfirmationsForRoster = async (
    rosterId: string,
    studentUids: string[],
  ) => {
    const uids = [
      ...new Set(studentUids.map((uid) => uid.trim()).filter(Boolean)),
    ].sort();
    const scopeKey = JSON.stringify(uids);
    const cached = confirmationsByRosterCacheRef.current.get(rosterId);
    if (cached?.scopeKey === scopeKey) {
      return clonePerformanceScoreConfirmationMap(cached.confirmations);
    }

    const cachedPromise = confirmationPromisesByRosterRef.current.get(rosterId);
    if (cachedPromise?.scopeKey === scopeKey) {
      return clonePerformanceScoreConfirmationMap(await cachedPromise.promise);
    }

    const loadPromise = (async () => {
      const confirmationsByUid = new Map<
        string,
        PerformanceScoreConfirmation
      >();
      // Read only known roster members. A collection-group query requires a
      // separate rules grant and can prevent an otherwise valid roster opening.
      for (let index = 0; index < uids.length; index += 20) {
        const chunk = uids.slice(index, index + 20);
        const confirmations = await Promise.all(
          chunk.map((uid) =>
            loadPerformanceScoreConfirmation(uid, rosterId, {
              throwOnError: true,
              fromServer: true,
            }),
          ),
        );
        confirmations.forEach((confirmation, offset) => {
          const uid = chunk[offset];
          if (
            confirmation &&
            confirmation.uid === uid &&
            confirmation.rosterId === rosterId
          ) {
            confirmationsByUid.set(uid, confirmation);
          }
        });
      }
      return confirmationsByUid;
    })();

    const pending = { scopeKey, promise: loadPromise };
    confirmationPromisesByRosterRef.current.set(rosterId, pending);
    try {
      const loaded = await loadPromise;
      if (confirmationPromisesByRosterRef.current.get(rosterId) === pending) {
        confirmationsByRosterCacheRef.current.set(rosterId, {
          scopeKey,
          confirmations: clonePerformanceScoreConfirmationMap(loaded),
        });
      }
      return clonePerformanceScoreConfirmationMap(loaded);
    } finally {
      if (confirmationPromisesByRosterRef.current.get(rosterId) === pending) {
        confirmationPromisesByRosterRef.current.delete(rosterId);
      }
    }
  };

  const syncMissingStudentScoreDocuments = async (
    loadedRosters: PerformanceScoreRoster[],
    syncRunId: number,
  ) => {
    if (isSemesterArchive) return;
    const activeStudentUids = new Set(
      (await loadStudents({ force: true }))
        .filter((student) => !student.movementLabel)
        .map((student) => student.uid)
        .filter(Boolean),
    );
    const candidates = loadedRosters.flatMap((roster) =>
      (roster.rows || [])
        .filter(
          (row) =>
            row.uid && activeStudentUids.has(row.uid) && rosterRowHasScore(row),
        )
        .map((row) => {
          const key = `${year}:${semester}:${row.uid}:${roster.id}`;
          return {
            key,
            roster,
            row,
            ref: doc(
              db,
              "users",
              row.uid,
              PERFORMANCE_SCORE_USER_COLLECTION,
              roster.id,
            ),
          };
        })
        .filter(
          (candidate) =>
            !scoreDocumentSyncCheckedKeysRef.current.has(candidate.key),
        ),
    );

    if (!candidates.length) return;

    try {
      const missingCandidates: typeof candidates = [];
      const existingKeys: string[] = [];
      const candidatesByRosterId = new Map<string, typeof candidates>();
      candidates.forEach((candidate) => {
        const existing = candidatesByRosterId.get(candidate.roster.id) || [];
        existing.push(candidate);
        candidatesByRosterId.set(candidate.roster.id, existing);
      });

      await Promise.all(
        [...candidatesByRosterId.values()].map(async (rosterCandidates) => {
          const roster = rosterCandidates[0]?.roster;
          if (!roster) return;

          try {
            const documentRecords =
              await loadScoreDocumentRecordsForRoster(roster);
            const existingUids = new Set(
              documentRecords
                .map((record) => String(record.uid || "").trim())
                .filter(Boolean),
            );
            rosterCandidates.forEach((candidate) => {
              if (existingUids.has(candidate.row.uid)) {
                existingKeys.push(candidate.key);
                return;
              }
              missingCandidates.push(candidate);
            });
          } catch (error) {
            console.warn(
              "Falling back to direct score document checks:",
              error,
            );
            for (let index = 0; index < rosterCandidates.length; index += 40) {
              const chunk = rosterCandidates.slice(index, index + 40);
              const snaps = await Promise.all(
                chunk.map((candidate) => getDoc(candidate.ref)),
              );
              snaps.forEach((snap, chunkIndex) => {
                const candidate = chunk[chunkIndex];
                if (snap.exists()) {
                  existingKeys.push(candidate.key);
                  return;
                }
                missingCandidates.push(candidate);
              });
            }
          }
        }),
      );

      if (scoreDocumentSyncRunRef.current !== syncRunId) return;

      if (!missingCandidates.length) {
        existingKeys.forEach((key) =>
          scoreDocumentSyncCheckedKeysRef.current.add(key),
        );
        return;
      }

      const writtenKeys: string[] = [];
      const writtenRosterIds = new Set<string>();

      for (let index = 0; index < missingCandidates.length; index += 20) {
        const chunk = missingCandidates.slice(index, index + 20);
        await Promise.all(
          chunk.map(async (candidate) => {
            let shouldMarkChecked = false;
            await runTransaction(db, async (transaction) => {
              if (scoreDocumentSyncRunRef.current !== syncRunId) return;

              const scoreSnap = await transaction.get(candidate.ref);
              if (scoreSnap.exists()) {
                shouldMarkChecked = true;
                return;
              }

              const studentSnap = await transaction.get(
                doc(db, "users", candidate.row.uid),
              );
              if (
                !studentSnap.exists() ||
                !isActiveRosterStudent(studentSnap.data())
              )
                return;

              const rosterSnap = await transaction.get(
                doc(db, rosterCollectionPath, candidate.roster.id),
              );
              if (!rosterSnap.exists()) return;

              const latestRoster = normalizePerformanceScoreRoster(
                rosterSnap.id,
                rosterSnap.data() as Omit<PerformanceScoreRoster, "id">,
              );
              const latestRow =
                (latestRoster.rows || []).find(
                  (row) =>
                    row.uid === candidate.row.uid &&
                    Number(row.rowNumber) === Number(candidate.row.rowNumber),
                ) ||
                (latestRoster.rows || []).find(
                  (row) => row.uid === candidate.row.uid,
                );
              if (!latestRow || !rosterRowHasScore(latestRow)) return;

              const payload = buildStudentScoreDocumentPayload(
                latestRoster,
                latestRow,
                serverTimestamp(),
                { year, semester },
              );
              if (!payload) return;

              transaction.set(candidate.ref, payload);
              shouldMarkChecked = true;
            });

            if (shouldMarkChecked) {
              writtenKeys.push(candidate.key);
              writtenRosterIds.add(candidate.roster.id);
            }
          }),
        );
      }

      if (writtenRosterIds.size) {
        invalidateRosterReadCaches(...writtenRosterIds);
      }
      [...existingKeys, ...writtenKeys].forEach((key) =>
        scoreDocumentSyncCheckedKeysRef.current.add(key),
      );
    } catch (error) {
      console.error(
        "Failed to sync missing performance score documents:",
        error,
      );
    }
  };

  const loadRosters = async (
    options: { syncMissingDocuments?: boolean; refresh?: boolean } = {},
  ) => {
    const readRun = ++rosterReadRunRef.current;
    const owner = scoreReadIdentity;
    const isCurrent = () =>
      readRun === rosterReadRunRef.current &&
      owner === scoreReadIdentityRef.current;
    const syncRunId = scoreDocumentSyncRunRef.current + 1;
    scoreDocumentSyncRunRef.current = syncRunId;
    clearPerformanceScoreReadCaches();
    setRostersLoading(true);
    try {
      const snap = await getDocsFromServer(
        query(
          collection(db, rosterCollectionPath),
          ...(isWrittenExamMode
            ? [where("scoreKind", "==", activeScoreKind)]
            : [orderBy("createdAt", "desc")]),
        ),
      );
      if (!isCurrent()) return;
      const loaded = snap.docs
        .map((item) => {
          const data = item.data() as Omit<PerformanceScoreRoster, "id">;
          return normalizePerformanceScoreRoster(item.id, data);
        })
        .filter(
          (roster) =>
            normalizePerformanceScoreKind(roster.scoreKind) === activeScoreKind,
        );
      setRosters(sortPerformanceScoreRosters(loaded));
      setScoreListLoadError("");
      if (options.syncMissingDocuments) {
        void syncMissingStudentScoreDocuments(loaded, syncRunId);
      }
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Failed to load performance score rosters:", error);
      refreshVisibleScores.current = false;
      if (options.refresh) {
        setScoreListLoadError("새로고침하지 못했습니다. 다시 시도해 주세요.");
        return;
      }
      setRosters([]);
      setScoreListRosterId("");
      setScoreListLoadedRosterId("");
      setScoreListRecords([]);
      setScoreListSummaryStudents([]);
      setScoreListSummaryLoadedKey("");
      setScoreEditing(false);
      setScoreEditOriginalRecords([]);
      setScoreListLoadError(
        `저장된 ${managerCopy.scoreKindLabel} 점수표를 불러오지 못했습니다.`,
      );
      showToast({
        tone: "error",
        title: "저장된 점수표를 불러오지 못했습니다.",
        message: "권한과 네트워크 상태를 확인한 뒤 다시 시도해 주세요.",
      });
    } finally {
      if (isCurrent()) setRostersLoading(false);
    }
  };

  const repairSavedRosterStudentLinks = async (
    sourceRosters: PerformanceScoreRoster[],
    expectedRepairKey: string,
  ) => {
    const studentSnapshot = students;
    if (!studentSnapshot.length || !sourceRosters.length) return;

    try {
      const repairedRosters: PerformanceScoreRoster[] = [];

      for (const roster of sourceRosters) {
        const repairedRoster = await runTransaction(db, async (transaction) => {
          const rosterRef = doc(db, rosterCollectionPath, roster.id);
          const latestSnap = await transaction.get(rosterRef);
          if (!latestSnap.exists()) return null;

          const latestRoster = normalizePerformanceScoreRoster(
            latestSnap.id,
            latestSnap.data() as Omit<PerformanceScoreRoster, "id">,
          );
          const repaired = repairRosterRowsWithStudentProfiles(
            latestRoster.rows || [],
            studentSnapshot.filter((student) => !student.movementLabel),
          );
          if (!repaired.changed) return null;
          const newLinks = repaired.rows.filter(
            (row, index) => row.uid && !latestRoster.rows[index]?.uid,
          );
          const profiles = await Promise.all(
            newLinks.map((row) => transaction.get(doc(db, "users", row.uid))),
          );
          if (
            newLinks.some((row, index) => {
              const snap = profiles[index];
              if (
                !snap.exists() ||
                !isActiveRosterStudent(snap.data()) ||
                !isStudentRosterProfile(snap.data())
              )
                return true;
              const current = normalizeStudentProfile(snap.id, snap.data());
              return (
                studentIdentityKey(
                  row.grade,
                  row.class,
                  row.number,
                  row.studentName,
                ) !==
                studentIdentityKey(
                  current.grade,
                  current.class,
                  current.number,
                  current.name,
                )
              );
            })
          )
            return null;

          const repairedRowsForStorage = getRosterRowsForStorage(repaired.rows);
          const meta = buildRosterRowsMeta(
            latestRoster,
            repairedRowsForStorage,
          );
          const nextRoster = {
            ...latestRoster,
            rows: repairedRowsForStorage,
            classes: meta.classes,
            targetClass: meta.targetClass,
            rowCount: meta.rowCount,
            matchedCount: meta.matchedCount,
            unmatchedCount: meta.unmatchedCount,
            updatedAt: new Date(),
          };
          assertRosterPayloadFitsFirestore(nextRoster);
          transaction.update(rosterRef, {
            rows: repairedRowsForStorage,
            classes: meta.classes,
            targetClass: meta.targetClass,
            rowCount: meta.rowCount,
            matchedCount: meta.matchedCount,
            unmatchedCount: meta.unmatchedCount,
            updatedAt: serverTimestamp(),
          });
          return nextRoster;
        });
        if (repairedRoster) repairedRosters.push(repairedRoster);
      }

      if (!repairedRosters.length) return;
      if (rosterStudentLinkRepairKeyRef.current !== expectedRepairKey) return;

      invalidateRosterReadCaches(...repairedRosters.map((roster) => roster.id));
      setRosters((current) => {
        const byId = new Map(
          repairedRosters.map((roster) => [roster.id, roster]),
        );
        return sortPerformanceScoreRosters(
          current.map((roster) => byId.get(roster.id) || roster),
        );
      });

      const syncRunId = scoreDocumentSyncRunRef.current + 1;
      scoreDocumentSyncRunRef.current = syncRunId;
      void syncMissingStudentScoreDocuments(repairedRosters, syncRunId);
    } catch (error) {
      console.error("Failed to repair performance score student links:", error);
    }
  };

  useEffect(() => {
    if (
      isSemesterArchive ||
      studentsCacheOwnerRef.current !== scoreReadIdentity ||
      !students.length ||
      !rosters.length ||
      rostersLoading
    )
      return;
    if (rosterStudentLinkRepairKeyRef.current === rosterStudentLinkRepairKey) {
      return;
    }
    const currentRepairKey = rosterStudentLinkRepairKey;
    rosterStudentLinkRepairKeyRef.current = currentRepairKey;
    void repairSavedRosterStudentLinks(rosters, currentRepairKey);
  }, [rosterStudentLinkRepairKey, rosters, rostersLoading, students.length]);

  const loadScoreRecordsForRoster = async (
    roster: PerformanceScoreRoster,
    options: {
      includeStudentDocuments?: boolean;
      includeConfirmations?: boolean;
      fromServer?: boolean;
    } = {},
  ) => {
    const owner = scoreReadIdentity;
    const studentSnapshot = isSemesterArchive
      ? []
      : await loadStudents({ force: true, throwOnError: true });
    if (owner !== scoreReadIdentityRef.current) return [];
    const activeRoster = buildActiveStudentRoster(roster, studentSnapshot);
    const rosterRows = activeRoster.rows || [];
    const shouldIncludeStudentDocuments =
      options.includeStudentDocuments || isWrittenExamObjectiveRoster(roster);
    if (!shouldIncludeStudentDocuments) {
      return buildScoreListRecordsFromRosterRows(activeRoster);
    }

    resetRosterDetailReads(roster.id);

    const linkedRows = rosterRows.filter((row) => row.uid);
    let documentRecords: ScoreListRecord[] = [];
    try {
      documentRecords = await loadScoreDocumentRecordsForRoster(
        roster,
        options.fromServer,
      );
    } catch (error) {
      if (owner !== scoreReadIdentityRef.current) return [];
      console.warn(
        "Falling back to direct performance score document reads:",
        error,
      );
      documentRecords = await loadScoreDocumentRecordsForLinkedRows(
        roster,
        linkedRows,
        options.fromServer,
      );
    }
    if (owner !== scoreReadIdentityRef.current) return [];

    const documentRecordsByUid = new Map(
      documentRecords
        .filter((record) => record.uid)
        .map((record) => [record.uid, record]),
    );
    const loaded = linkedRows.map((row) =>
      projectScoreDocumentForRosterRow(
        roster,
        row,
        documentRecordsByUid.get(row.uid),
      ),
    );
    rosterRows
      .filter((row) => !row.uid && shouldShowRosterRowInScoreList(row))
      .forEach((row) => {
        loaded.push(buildScoreListRecordFromRosterRow(roster, row));
      });
    if (options.includeConfirmations === false)
      return sortStudentIdentityRows(loaded);
    const confirmationsByUid = await loadPerformanceScoreConfirmationsForRoster(
      roster.id,
      loaded.filter(hasEnteredPerformanceScore).map((record) => record.uid),
    );
    return sortStudentIdentityRows(
      loaded.map((record) => ({
        ...record,
        ...applyPerformanceScoreConfirmation(
          record,
          confirmationsByUid.get(record.uid) || null,
        ),
      })),
    );
  };

  const loadScoreListRecords = async (
    rosterOverride?: PerformanceScoreRoster,
    options: { startEdit?: boolean; refresh?: boolean } = {},
  ) => {
    const roster = rosterOverride || selectedScoreRoster;
    const loadingAllScores = !rosterOverride && scoreListAllSelected;
    if (
      scoreListLoading ||
      savingScoreEdits ||
      (!loadingAllScores && !roster)
    ) {
      return;
    }
    const readRun = ++scoreListReadRunRef.current;
    const owner = scoreReadIdentity;
    const isCurrent = () =>
      readRun === scoreListReadRunRef.current &&
      owner === scoreReadIdentityRef.current;
    setScoreListLoading(true);
    setScoreListLoadError("");
    setScoreEditing(false);
    setScoreEditOriginalRecords([]);
    if (!options.refresh) {
      setScoreListLoadedRosterId("");
      setScoreListRecords([]);
      setScoreListSummaryStudents([]);
      setScoreListSummaryLoadedKey("");
    }
    try {
      if (loadingAllScores) {
        if (isWrittenExamMode) {
          const { firstRoster, secondRoster } = scoreListSummaryRosters;
          if (!firstRoster && !secondRoster) {
            setScoreListLoadError(
              "전체 조회를 하려면 서답형 또는 논술형 점수표가 필요합니다.",
            );
            showToast({
              tone: "warning",
              title: "전체 조회를 할 수 없습니다.",
              message:
                "서답형 또는 논술형 점수표를 업로드한 뒤 다시 조회해 주세요.",
            });
            return;
          }
          const [firstRecords, secondRecords] = await Promise.all([
            firstRoster
              ? loadScoreRecordsForRoster(firstRoster, {
                  includeStudentDocuments: true,
                  fromServer: options.refresh,
                })
              : Promise.resolve([]),
            secondRoster
              ? loadScoreRecordsForRoster(secondRoster, {
                  includeStudentDocuments: true,
                  fromServer: options.refresh,
                })
              : Promise.resolve([]),
          ]);
          if (!isCurrent()) return;
          setScoreListSummaryStudents(
            buildScoreListSummaryStudents(firstRecords, secondRecords),
          );
          setScoreListSummaryLoadedKey(scoreListSummaryLoadKey);
          setScoreListLoadedRosterId(SCORE_LIST_ALL_ROSTERS_VALUE);
          return;
        }

        if (!usesCombinedPerformanceSummary) {
          const loadedRecords = (
            await Promise.all(
              rosters.map((roster) =>
                loadScoreRecordsForRoster(roster, {
                  fromServer: options.refresh,
                }),
              ),
            )
          ).flat();
          if (!isCurrent()) return;
          setScoreListRecords(
            isWrittenExamMode
              ? mergeWrittenExamScoreRecordsByStudent(loadedRecords)
              : sortStudentIdentityRows(loadedRecords),
          );
          setScoreListLoadedRosterId(SCORE_LIST_ALL_ROSTERS_VALUE);
          setScoreListSummaryLoadedKey("");
          return;
        }

        const { firstRoster, secondRoster } = scoreListSummaryRosters;
        if (!firstRoster || !secondRoster) {
          setScoreListLoadError(
            "전체 조회는 두 수행평가 점수표가 모두 필요합니다.",
          );
          showToast({
            tone: "warning",
            title: "전체 조회를 할 수 없습니다.",
            message:
              "두 수행평가 점수표를 모두 업로드한 뒤 다시 조회해 주세요.",
          });
          return;
        }
        const [firstRecords, secondRecords] = await Promise.all([
          loadScoreRecordsForRoster(firstRoster, {
            fromServer: options.refresh,
          }),
          loadScoreRecordsForRoster(secondRoster, {
            fromServer: options.refresh,
          }),
        ]);
        if (!isCurrent()) return;
        setScoreListSummaryStudents(
          buildScoreListSummaryStudents(firstRecords, secondRecords),
        );
        setScoreListSummaryLoadedKey(scoreListSummaryLoadKey);
        setScoreListLoadedRosterId(SCORE_LIST_ALL_ROSTERS_VALUE);
        return;
      }

      if (!roster) return;
      const sortedLoaded = await loadScoreRecordsForRoster(roster, {
        includeStudentDocuments: options.startEdit === true,
        fromServer: options.refresh,
      });
      if (!isCurrent()) return;
      setScoreListLoadedRosterId(roster.id);
      if (options.startEdit) {
        setScoreEditOriginalRecords(cloneScoreListRecords(sortedLoaded));
        setScoreListRecords(
          sortedLoaded.map((record) =>
            normalizeScoreRecordForIntegerEdit(record),
          ),
        );
        setScoreEditing(true);
      } else {
        setScoreListRecords(sortedLoaded);
      }
    } catch (error) {
      if (!isCurrent()) return;
      console.error("Failed to load performance score list:", error);
      if (!options.refresh) {
        setScoreListLoadedRosterId("");
        setScoreListRecords([]);
        setScoreListSummaryStudents([]);
        setScoreListSummaryLoadedKey("");
      }
      setScoreEditing(false);
      setScoreEditOriginalRecords([]);
      setScoreListLoadError("점수 목록을 불러오지 못했습니다.");
      showToast({
        tone: "error",
        title: "점수 목록을 불러오지 못했습니다.",
        message: "권한과 네트워크 상태를 확인한 뒤 다시 조회해 주세요.",
      });
    } finally {
      if (isCurrent()) setScoreListLoading(false);
    }
  };

  const loadScoreStatsRecords = async () => {
    if (!scoreStatsSelectionReady || scoreStatsLoading) return;
    if (scoreStatsLoadedRosterId === scoreStatsLoadKey) {
      return;
    }

    setScoreStatsLoading(true);
    try {
      if (isWrittenExamMode) {
        const loadedRecords = (
          await Promise.all(
            writtenExamScoreStatsRosters.map((roster) =>
              loadScoreRecordsForRoster(roster, {
                includeConfirmations: false,
              }),
            ),
          )
        ).flat();
        const scopedRecords =
          writtenExamStatsGroupKey === "all"
            ? mergeWrittenExamScoreRecordsByStudent(loadedRecords)
            : filterWrittenExamStatsRecords(
                loadedRecords,
                writtenExamStatsGroupKey,
              );
        setScoreStatsRecords(sortStudentIdentityRows(scopedRecords));
        setScoreStatsLoadedRosterId(scoreStatsLoadKey);
        return;
      }

      if (scoreStatsAllSelected) {
        if (!usesCombinedPerformanceSummary) {
          const loadedRecords = (
            await Promise.all(
              rosters.map((roster) => loadScoreRecordsForRoster(roster)),
            )
          ).flat();
          setScoreStatsRecords(sortStudentIdentityRows(loadedRecords));
          setScoreStatsLoadedRosterId(scoreStatsLoadKey);
          return;
        }

        const firstRoster = scoreStatsFirstRoster;
        const secondRoster = scoreStatsSecondRoster;
        if (!firstRoster || !secondRoster) {
          showToast({
            tone: "warning",
            title: "전체 통계를 볼 수 없습니다.",
            message:
              "두 수행평가 점수표를 모두 업로드한 뒤 다시 시도해 주세요.",
          });
          return;
        }
        let summaryStudents = scoreListSummaryCacheReady
          ? scoreListSummaryStudents
          : [];
        if (!scoreListSummaryCacheReady) {
          const [firstRecords, secondRecords] = await Promise.all([
            loadScoreRecordsForRoster(firstRoster),
            loadScoreRecordsForRoster(secondRoster),
          ]);
          summaryStudents = buildScoreListSummaryStudents(
            firstRecords,
            secondRecords,
          );
          setScoreListSummaryStudents(summaryStudents);
          setScoreListSummaryLoadedKey(scoreListSummaryLoadKey);
        }
        const combinedStatsRecords = buildCombinedScoreStatsRecords(
          summaryStudents,
          {
            year,
            semester,
            firstRoster,
            secondRoster,
            totalMaxScore: combinedScoreListSummaryMaxScore ?? 0,
          },
        );
        if (scoreListAllSelected) {
          setScoreListLoadedRosterId(SCORE_LIST_ALL_ROSTERS_VALUE);
        }
        setScoreStatsRecords(combinedStatsRecords);
        setScoreStatsLoadedRosterId(scoreStatsLoadKey);
        return;
      }

      if (!scoreStatsSelectedRoster) return;
      const sortedLoaded = await loadScoreRecordsForRoster(
        scoreStatsSelectedRoster,
      );
      setScoreStatsRecords(sortedLoaded);
      setScoreStatsLoadedRosterId(scoreStatsLoadKey);
    } catch (error) {
      console.error("Failed to load performance score statistics:", error);
      showToast({
        tone: "error",
        title: "통계 데이터를 불러오지 못했습니다.",
        message: "권한과 네트워크 상태를 확인한 뒤 다시 열어 주세요.",
      });
    } finally {
      setScoreStatsLoading(false);
    }
  };

  const refreshObjectionRequests = () =>
    setObjectionRefreshVersion((value) => value + 1);

  const openObjectionModal = () => {
    setObjectionModalOpen(true);
    refreshObjectionRequests();
  };

  const closeObjectionModal = () => {
    if (objectionRequestsBusy) return;
    setObjectionModalOpen(false);
    if (
      !["objections", "answer-sheet-requests"].includes(
        searchParams.get("panel") || "",
      )
    )
      return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("panel");
    setSearchParams(nextParams, { replace: true });
  };

  const markAnswerSheetRequestReviewed = async (
    item: PerformanceScoreAnswerSheetRequest,
  ) => {
    if (objectionRequestsBusy) return;
    const memo = await promptDialog({
      title: "답안지 확인 요청 처리",
      message: `${item.studentName} 학생의 답안지 확인 요청을 확인 완료로 표시합니다. 남길 메모가 있으면 입력해 주세요.`,
      inputLabel: "처리 메모",
      initialValue: item.reviewMemo || "",
      multiline: true,
      maxLength: 240,
      confirmLabel: "확인 완료",
      tone: "info",
    });
    if (memo === null) return;

    setAnswerSheetRequestReviewingId(item.id);
    try {
      await updateDoc(doc(db, answerSheetRequestCollectionPath, item.id), {
        status: "reviewed",
        reviewedAt: serverTimestamp(),
        reviewedBy: currentUser?.uid || "",
        reviewMemo: memo.trim().slice(0, 240),
        updatedAt: serverTimestamp(),
      });
      invalidateRosterReadCaches(item.rosterId || item.scoreId);
      const reviewMemo = memo.trim().slice(0, 240);
      setAnswerSheetRequests((current) =>
        sortPerformanceScoreAnswerSheetRequests(
          current.map((requestItem) =>
            requestItem.id === item.id
              ? {
                  ...requestItem,
                  status: "reviewed",
                  reviewedAt: new Date(),
                  reviewMemo,
                }
              : requestItem,
          ),
        ),
      );
      showToast({
        tone: "success",
        title: "답안지 확인 요청을 처리했습니다.",
        message: "요청 목록 상태가 갱신되었습니다.",
      });
    } catch (error) {
      console.error("Failed to mark answer sheet request reviewed:", error);
      showToast({
        tone: "error",
        title: "답안지 확인 요청 처리에 실패했습니다.",
        message: "권한과 네트워크 상태를 확인한 뒤 다시 시도해 주세요.",
      });
    } finally {
      setAnswerSheetRequestReviewingId("");
    }
  };

  useEffect(() => {
    const panel = searchParams.get("panel");
    if (
      !["objections", "answer-sheet-requests"].includes(panel || "") ||
      objectionModalOpen
    )
      return;
    if (panel === "answer-sheet-requests")
      setLegacyAnswerSheetRequestsOpen(true);
    openObjectionModal();
  }, [searchParams, objectionModalOpen]);

  useEffect(() => {
    if (!objectionModalOpen) return;
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const frame = window.requestAnimationFrame(() =>
      objectionDialogRef.current?.focus(),
    );
    return () => {
      window.cancelAnimationFrame(frame);
      if (opener?.isConnected) opener.focus();
    };
  }, [objectionModalOpen]);

  const handleObjectionDialogKeyDown = (
    event: React.KeyboardEvent<HTMLElement>,
  ) => {
    const panel = event.currentTarget;
    if (
      !(event.target instanceof Element) ||
      event.target.closest('[role="dialog"], [role="alertdialog"]') !== panel
    )
      return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeObjectionModal();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        "button, summary, [href], input, select, textarea, [tabindex]",
      ),
    ).filter(
      (element) =>
        element.tabIndex >= 0 &&
        !element.hasAttribute("disabled") &&
        element.getClientRects().length > 0,
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first) {
      event.preventDefault();
      panel.focus();
    } else if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === panel)
    ) {
      event.preventDefault();
      last.focus();
    } else if (
      !event.shiftKey &&
      (document.activeElement === last || document.activeElement === panel)
    ) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleReviewObjection = async (
    objection: PerformanceScoreObjection,
    status: PerformanceScoreObjectionReviewAction,
  ) => {
    if (objectionRequestsBusy) return;

    let changedTotalScore: number | null = null;
    let changedScoreLabel = "";
    let reviewMemo = "";
    if (status === "accepted") {
      const defaultScore =
        objection.changedTotalScore ?? objection.totalScore ?? "";
      const rawScore = await promptDialog({
        title: "변경 후 점수 입력",
        message: [
          `${objection.studentName} 학생의 ${objection.scoreTitle} 이의 제기를 수용합니다.`,
          `현재 점수: ${objection.scoreLabel}`,
          "수용 전 점수표에서 실제 점수를 수정·저장한 뒤, 학생 화면에 반영된 변경 후 총점을 입력해 주세요.",
        ].join("\n"),
        inputLabel: "변경 후 총점",
        initialValue: String(defaultScore),
        placeholder: "예: 29",
        inputMode: "decimal",
        confirmLabel: "점수 확인",
        required: true,
        requiredMessage: "변경 후 총점을 입력해 주세요.",
        tone: "info",
      });
      if (rawScore === null) return;
      changedTotalScore = getFiniteNumber(rawScore.replace(/,/g, "").trim());
      if (changedTotalScore === null) {
        showToast({
          tone: "warning",
          title: "변경 후 점수를 확인해 주세요.",
          message: "수용 처리에는 학생에게 안내할 변경 후 총점이 필요합니다.",
        });
        return;
      }
      if (
        changedTotalScore < 0 ||
        (objection.totalMaxScore !== null &&
          objection.totalMaxScore > 0 &&
          changedTotalScore > objection.totalMaxScore)
      ) {
        showToast({
          tone: "warning",
          title: "점수 범위를 확인해 주세요.",
          message: `변경 후 점수는 0점 이상 ${formatPerformanceScore(
            objection.totalMaxScore || 0,
          )}점 이하로 입력해야 합니다.`,
        });
        return;
      }
      changedScoreLabel = getObjectionScoreLabel(
        changedTotalScore,
        objection.totalMaxScore,
      );
      const memo = await promptDialog({
        title: "처리 메모 입력",
        message: "학생에게 함께 보낼 처리 메모가 있으면 입력해 주세요.",
        inputLabel: "처리 메모",
        initialValue: objection.reviewMemo || "",
        placeholder: "예: 확인 결과 총점이 수정되었습니다.",
        confirmLabel: "메모 확인",
        multiline: true,
        maxLength: 240,
        tone: "info",
      });
      if (memo === null) return;
      reviewMemo = memo.trim().slice(0, 240);
    } else {
      const memo = await promptDialog({
        title: "반려 사유 입력",
        message: `${objection.studentName} 학생에게 전달할 ${objection.scoreTitle} 이의 반려 사유를 입력해 주세요.`,
        inputLabel: "반려 사유",
        initialValue: objection.reviewMemo || "",
        placeholder: "예: 해당 부분은 채점 기준상 추가 점수 대상이 아닙니다.",
        confirmLabel: "반려 사유 확인",
        multiline: true,
        maxLength: 240,
        required: true,
        requiredMessage: "반려 사유를 입력해 주세요.",
        tone: "danger",
      });
      if (memo === null) return;
      reviewMemo = memo.trim().slice(0, 240);
      if (!reviewMemo) {
        showToast({
          tone: "warning",
          title: "반려 사유를 입력해 주세요.",
          message:
            "학생이 처리 결과를 이해할 수 있도록 반려 사유가 필요합니다.",
        });
        return;
      }
    }

    const confirmed = await confirm({
      title:
        status === "accepted"
          ? "이의 제기를 수용할까요?"
          : "이의 제기를 반려할까요?",
      message:
        status === "accepted"
          ? `${objection.studentName} 학생에게 ${objection.scoreTitle} 이의 제기가 수용되었고 변경 후 점수가 ${changedScoreLabel}이라고 알립니다. 입력한 총점이 저장된 학생 점수와 일치할 때만 처리됩니다.`
          : `${objection.studentName} 학생에게 ${objection.scoreTitle} 이의 제기가 반려되었다고 알립니다.`,
      confirmLabel:
        status === "accepted" ? "수용 알림 보내기" : "반려 알림 보내기",
      tone: status === "accepted" ? "info" : "danger",
    });
    if (!confirmed) return;

    setObjectionReviewingAction({ id: objection.id, status });
    try {
      const result = await reviewPerformanceScoreObjection(config, {
        objectionId: objection.id,
        status,
        changedTotalScore,
        reviewMemo,
      });
      invalidateRosterReadCaches(objection.rosterId || objection.scoreId);
      setScoreStatsRecords([]);
      setScoreStatsLoadedRosterId("");
      setClassSheetPreviewStudents([]);
      setClassSheetPreviewLoadedKey("");
      setObjections((current) =>
        sortPerformanceScoreObjections(
          current.map((item) =>
            item.id === objection.id
              ? {
                  ...item,
                  status,
                  reviewedAt: new Date(),
                  reviewMemo,
                  changedTotalScore:
                    status === "accepted"
                      ? changedTotalScore
                      : item.changedTotalScore,
                  changedScoreLabel:
                    status === "accepted"
                      ? changedScoreLabel
                      : item.changedScoreLabel,
                }
              : item,
          ),
        ),
      );
      showToast({
        tone: "success",
        title:
          status === "accepted"
            ? "이의 제기를 수용했습니다."
            : "이의 제기를 반려했습니다.",
        message: result.notificationCreated
          ? status === "accepted"
            ? `학생에게 변경 후 점수 ${changedScoreLabel} 안내를 보냈습니다.`
            : "학생에게 반려 알림을 보냈습니다."
          : "처리 상태는 저장했지만 알림 설정 때문에 학생 알림은 새로 생성되지 않았습니다.",
      });
    } catch (error) {
      console.error("Failed to review performance score objection:", error);
      showToast({
        tone: "error",
        title: "이의 제기 처리에 실패했습니다.",
        message: getObjectionReviewErrorMessage(error),
      });
    } finally {
      setObjectionReviewingAction(null);
    }
  };

  const startScoreEdit = () => {
    if (!selectedScoreRoster || !scoreListReady || scoreListLoading) return;
    const editableRecords = scoreListRecords.map(
      prepareScoreListRecordForInstantEdit,
    );
    setScoreEditOriginalRecords(cloneScoreListRecords(scoreListRecords));
    setScoreListRecords(editableRecords);
    setScoreEditing(true);
  };

  const cancelScoreEdit = () => {
    setScoreListRecords(cloneScoreListRecords(scoreEditOriginalRecords));
    setScoreEditOriginalRecords([]);
    setScoreEditing(false);
  };

  const updateScoreListItemScore = (
    recordKey: string,
    itemIndex: number,
    value: string,
  ) => {
    if (!selectedScoreRoster) return;
    const parsedScore = parseScoreIntegerInput(value);

    setScoreListRecords((current) =>
      current.map((record) => {
        if (getScoreListRecordKey(record) !== recordKey) return record;
        const items = getRecordItemsForRoster(record, selectedScoreRoster);
        const currentItem = items[itemIndex];
        if (!currentItem) return record;
        const nextItems = items.map((item, index) =>
          index === itemIndex
            ? {
                ...item,
                score: parsedScore === null ? 0 : parsedScore,
                scoreEntered: parsedScore !== null,
              }
            : item,
        );
        const nextTotalScore = getEnteredItemsTotalScore(nextItems);
        return {
          ...record,
          items: nextItems,
          enteredScoreCount: getScoreRecordEnteredScoreCount(record, nextItems),
          totalScore: nextTotalScore ?? Number.NaN,
        };
      }),
    );
  };

  const updateScoreListEvidence = (recordKey: string, value: string) => {
    const evidence = value.slice(0, 1000);
    const feedbackByItemKey = isWrittenExamMode
      ? parseWrittenExamFeedbackByItemKey(evidence)
      : new Map<string, string>();
    setScoreListRecords((current) =>
      current.map((record) =>
        getScoreListRecordKey(record) === recordKey
          ? {
              ...record,
              items: isWrittenExamMode
                ? (record.items || []).map((item) => ({
                    ...item,
                    feedback:
                      feedbackByItemKey.get(
                        item.itemKey || item.shortName || item.name,
                      ) || "",
                  }))
                : record.items,
              feedback: evidence,
              evidence,
            }
          : record,
      ),
    );
  };

  const editScoreListEvidence = async (recordKey: string) => {
    const record = scoreListRecords.find(
      (item) => getScoreListRecordKey(item) === recordKey,
    );
    if (!record) return;
    const result = await promptDialog({
      title: "사유 작성",
      message: `${record.class}반 ${record.number}번 ${record.studentName || "학생"}의 감점 요인 또는 학적 변동 사유를 작성합니다.`,
      inputLabel: "사유",
      initialValue: String(record.evidence || record.feedback || ""),
      placeholder: "학생에게 보여줄 사유를 입력하세요.",
      confirmLabel: "사유 저장",
      multiline: true,
      maxLength: 1000,
      tone: "info",
    });
    if (result === null) return;
    updateScoreListEvidence(recordKey, result);
  };

  const showScoreListEvidence = async (record: PerformanceScoreRecord) => {
    await confirm({
      title: "사유",
      message: String(
        record.evidence || record.feedback || "작성된 사유가 없습니다.",
      ),
      confirmLabel: "닫기",
      tone: "info",
    });
  };

  const openOmrPreviewForRow = (row: ParsedScoreRow) => {
    const items = getObjectiveOmrItems(row.items || []);
    if (!items.length) return;
    setOmrPreview({
      title: `${getRowDisplayName(row)} 서답형 OMR`,
      description: "업로드 전 인식된 학생 답안과 정오답을 확인합니다.",
      items,
    });
  };

  const openOmrPreviewForRecord = (record: PerformanceScoreRecord) => {
    const items = getObjectiveOmrItems(record.items || []);
    if (!items.length) return;
    setOmrPreview({
      title: `${record.class || "-"}반 ${record.number || "-"}번 ${
        record.studentName || "(이름 없음)"
      } 서답형 OMR`,
      description: "저장된 서답형 답안과 정오답을 문항별로 확인합니다.",
      items,
    });
  };

  const saveScoreListEdits = async () => {
    if (
      !selectedScoreRoster ||
      !scoreListReady ||
      !scoreEditing ||
      savingScoreEdits ||
      isSemesterArchive
    )
      return;
    const originalByKey = new Map(
      scoreEditOriginalRecords.map((record) => [
        getScoreListRecordKey(record),
        record,
      ]),
    );
    const changedRecords = scoreListRecords.filter(
      (record) =>
        record.uid &&
        hasScoreRecordChanged(
          originalByKey.get(getScoreListRecordKey(record)),
          record,
        ),
    );
    if (!changedRecords.length) {
      setScoreEditing(false);
      setScoreEditOriginalRecords([]);
      return;
    }
    // Each changed score and confirmation plus the roster must fit one atomic commit.
    if (changedRecords.length > 249) {
      showToast({
        tone: "warning",
        title: "한 번에 수정할 수 있는 학생 수를 초과했습니다.",
        message: "249명 이하로 나누어 점수를 수정·저장해 주세요.",
      });
      return;
    }
    const invalidRecord = changedRecords.find((record) =>
      getRecordItemsForRoster(record, selectedScoreRoster).some((item) => {
        const score = getEnteredItemScore(item);
        const maxScore = getFiniteNumber(item.maxScore);
        return (
          score !== null &&
          (!Number.isInteger(score) ||
            score < 0 ||
            (maxScore !== null && maxScore > 0 && score > maxScore))
        );
      }),
    );
    if (invalidRecord) {
      showToast({
        tone: "warning",
        title: "점수 범위를 확인해 주세요.",
        message: `${invalidRecord.class}반 ${invalidRecord.number}번 ${invalidRecord.studentName} 학생의 점수가 허용 범위를 벗어났습니다.`,
      });
      return;
    }
    const signedChangedCount = changedRecords.filter((record) => {
      const original = originalByKey.get(getScoreListRecordKey(record));
      return Boolean(
        record.signatureImage ||
        record.confirmation?.signatureImage ||
        original?.signatureImage ||
        original?.confirmation?.signatureImage,
      );
    }).length;
    if (
      signedChangedCount > 0 &&
      !(await confirm({
        title: "서명 완료 학생의 점수 변경",
        message: `이미 서명한 학생 ${signedChangedCount}명의 점수 또는 근거가 변경됩니다. 기존 서명은 반려되며 학생이 다시 확인하고 서명해야 합니다.`,
        confirmLabel: "변경 저장",
        tone: "warning",
      }))
    )
      return;

    setSavingScoreEdits(true);
    let scoresSaved = false;
    try {
      const rosterRef = doc(db, rosterCollectionPath, selectedScoreRoster.id);
      const savedRoster = await runTransaction(db, async (transaction) => {
        const rosterSnap = await transaction.get(rosterRef);
        if (!rosterSnap.exists())
          throw new Error("점수표가 삭제되었습니다. 다시 조회해 주세요.");
        const latestRoster = normalizePerformanceScoreRoster(
          rosterSnap.id,
          rosterSnap.data() as Omit<PerformanceScoreRoster, "id">,
        );
        if (
          JSON.stringify(latestRoster.items) !==
          JSON.stringify(selectedScoreRoster.items)
        )
          throw new Error(
            "평가 기준이 변경되었습니다. 다시 조회한 뒤 수정해 주세요.",
          );
        const snapshots = await Promise.all(
          changedRecords.map(async (record) => {
            const scoreRef = doc(
              db,
              "users",
              record.uid,
              PERFORMANCE_SCORE_USER_COLLECTION,
              latestRoster.id,
            );
            const confirmationRef = doc(
              scoreRef,
              PERFORMANCE_SCORE_CONFIRMATIONS_COLLECTION,
              record.uid,
            );
            const [studentSnap, scoreSnap] = await Promise.all([
              transaction.get(doc(db, "users", record.uid)),
              transaction.get(scoreRef),
              transaction.get(confirmationRef),
            ]);
            if (
              !studentSnap.exists() ||
              !isActiveRosterStudent(studentSnap.data())
            )
              throw new Error(
                "학생 명단 또는 학적 상태가 변경되었습니다. 다시 조회한 뒤 수정해 주세요.",
              );
            const profile = normalizeStudentProfile(
              studentSnap.id,
              studentSnap.data(),
            );
            if (!isStudentRosterProfile(studentSnap.data()))
              throw new Error(
                "학생 명단과 연결되지 않은 점수입니다. 다시 조회해 주세요.",
              );
            const original = originalByKey.get(getScoreListRecordKey(record));
            const latestRow = (latestRoster.rows || []).find(
              (row) => row.uid === record.uid,
            );
            // Only the explicit UID may claim or update an old score. A blank
            // participant may still receive a new UID-bound row.
            if (
              !latestRow &&
              !scoreSnap.exists() &&
              original &&
              hasDisplayableScoreRecord(original)
            ) {
              throw new Error(
                "기존 점수의 학생 연결이 바뀌었습니다. 명단을 다시 조회해 주세요.",
              );
            }
            const latestRecord = scoreSnap.exists()
              ? clearLegacyScoreEnrollmentForActiveStudent(
                  buildScoreListRecordFromDocument(
                    scoreSnap.id,
                    scoreSnap.data() as PerformanceScoreRecord,
                  ),
                )
              : latestRow
                ? buildScoreListRecordFromRosterRow(
                    latestRoster,
                    clearLegacyScoreEnrollmentForActiveStudent(latestRow),
                  )
                : undefined;
            if (
              (!latestRecord && original?.scoreDocumentExists) ||
              (latestRecord &&
                original &&
                hasScoreRecordChanged(
                  {
                    ...original,
                    uid: record.uid,
                    grade: profile.grade,
                    class: profile.class,
                    number: profile.number,
                    studentName: profile.name,
                  },
                  {
                    ...latestRecord,
                    uid: record.uid,
                    grade: profile.grade,
                    class: profile.class,
                    number: profile.number,
                    studentName: profile.name,
                  },
                ))
            ) {
              throw new Error(
                "다른 화면에서 점수가 변경되었습니다. 다시 조회한 뒤 수정해 주세요.",
              );
            }
            return {
              record: {
                ...record,
                grade: profile.grade,
                class: profile.class,
                number: profile.number,
                studentName: profile.name,
              },
              scoreRef,
              confirmationRef,
              scoreData: scoreSnap.exists() ? scoreSnap.data() : null,
            };
          }),
        );
        const recordsByUid = new Map(
          snapshots.map((entry) => [entry.record.uid, entry.record]),
        );
        const usedUids = new Set<string>();
        // Preserve every untouched row, including students excluded from the active roster.
        const nextRows = (latestRoster.rows || []).map((row) => {
          const record = recordsByUid.get(row.uid);
          if (!record) return row;
          usedUids.add(record.uid);
          return buildRosterRowFromScoreRecord(row, record, latestRoster);
        });
        let rowNumber = Math.max(
          0,
          ...nextRows.map((row) => Number(row.rowNumber) || 0),
        );
        snapshots.forEach(({ record }) => {
          if (usedUids.has(record.uid)) return;
          nextRows.push(
            buildRosterRowFromScoreRecord(
              {
                rowNumber: ++rowNumber,
                uid: record.uid,
                grade: record.grade,
                class: record.class,
                number: record.number,
                studentName: record.studentName,
                totalScore: 0,
                totalMaxScore: latestRoster.totalMaxScore,
                matchStatus: "matched",
                matchMessage: "학생 명단과 연결된 점수입니다.",
              },
              record,
              latestRoster,
            ),
          );
        });
        const storageRows = getRosterRowsForStorage(nextRows);
        const meta = buildRosterRowsMeta(latestRoster, storageRows);
        const timestamp = serverTimestamp();
        const rosterPayload = {
          rows: storageRows,
          ...meta,
          updatedAt: timestamp,
        };
        assertRosterPayloadFitsFirestore({ ...latestRoster, ...rosterPayload });
        transaction.update(rosterRef, rosterPayload);
        snapshots.forEach(
          ({ record, scoreRef, confirmationRef, scoreData }) => {
            const items = getRecordItemsForRoster(record, latestRoster);
            const totalScore =
              getEnteredItemsTotalScore(items) ??
              getScoreRecordFallbackTotalScore(record);
            transaction.delete(confirmationRef);
            if (
              isWrittenExamMode &&
              totalScore === null &&
              !scoreData?.objectionPending
            ) {
              transaction.delete(scoreRef);
              return;
            }
            transaction.set(
              scoreRef,
              {
                scoreKind: normalizePerformanceScoreKind(
                  latestRoster.scoreKind,
                ),
                ...(latestRoster.scoreContentKind
                  ? { scoreContentKind: latestRoster.scoreContentKind }
                  : {}),
                rosterId: latestRoster.id,
                title: latestRoster.title,
                subject: latestRoster.subject,
                ...(latestRoster.assessmentOrder
                  ? { assessmentOrder: latestRoster.assessmentOrder }
                  : {}),
                academicYear: latestRoster.academicYear || year,
                semester: latestRoster.semester || semester,
                grade: record.grade,
                class: record.class,
                number: record.number,
                studentName: record.studentName,
                uid: record.uid,
                items,
                enteredScoreCount: getScoreRecordEnteredScoreCount(
                  record,
                  items,
                ),
                totalScore: totalScore ?? 0,
                totalMaxScore:
                  getRecordTotalMaxScore(record) ||
                  latestRoster.totalMaxScore ||
                  0,
                feedback: String(record.feedback || "").slice(0, 1000),
                evidence: String(
                  record.evidence || record.feedback || "",
                ).slice(0, 1000),
                sourceFileName: latestRoster.sourceFileName,
                uploadedBy:
                  record.uploadedBy ||
                  latestRoster.uploadedBy ||
                  currentUser?.uid ||
                  "",
                uploadedByEmail:
                  record.uploadedByEmail ||
                  latestRoster.uploadedByEmail ||
                  currentUser?.email ||
                  "",
                uploadedAt:
                  record.uploadedAt || latestRoster.createdAt || timestamp,
                updatedAt: timestamp,
                signatureName: deleteField(),
                signatureImage: deleteField(),
                signedAt: deleteField(),
                confirmation: deleteField(),
              },
              { merge: true },
            );
          },
        );
        return {
          ...latestRoster,
          ...meta,
          rows: storageRows,
          updatedAt: new Date(),
        };
      });
      scoresSaved = true;
      invalidateRosterReadCaches(selectedScoreRoster.id);
      setRosters((current) =>
        sortPerformanceScoreRosters(
          current.map((roster) =>
            roster.id === savedRoster.id ? savedRoster : roster,
          ),
        ),
      );
      const freshRecords = await loadScoreRecordsForRoster(savedRoster, {
        includeStudentDocuments: true,
      });
      setScoreListRecords(freshRecords);
      setScoreEditOriginalRecords([]);
      setScoreEditing(false);
      setScoreStatsRecords([]);
      setScoreStatsLoadedRosterId("");
      setScoreListSummaryStudents([]);
      setScoreListSummaryLoadedKey("");
      setClassSheetPreviewStudents([]);
      setClassSheetPreviewLoadedKey("");
      showToast({
        tone: "success",
        title: `${managerCopy.scoreKindLabel} 점수표를 수정했습니다.`,
        message:
          signedChangedCount > 0
            ? "변경된 점수와 근거를 저장하고 기존 확인 서명을 반려했습니다."
            : "변경된 점수와 근거를 저장했습니다.",
      });
    } catch (error) {
      console.error("Failed to update performance scores:", error);
      if (scoresSaved) {
        setScoreEditing(false);
        setScoreListLoadedRosterId("");
        setScoreEditOriginalRecords([]);
      }
      showToast({
        tone: scoresSaved ? "warning" : "error",
        title: scoresSaved
          ? "점수는 저장되었지만 목록을 새로 불러오지 못했습니다."
          : "점수표 수정에 실패했습니다.",
        message: scoresSaved
          ? "다시 조회하여 저장된 점수를 확인해 주세요."
          : error instanceof Error && !("code" in error)
            ? error.message
            : getFirestoreWriteErrorMessage(error),
      });
    } finally {
      setSavingScoreEdits(false);
    }
  };

  const loadRosterRecordsForClass = async (
    roster: PerformanceScoreRoster | undefined,
    classValue: string,
    gradeValue: string,
  ) => {
    if (!roster) return [];
    // Student signatures can arrive after the previous preview was opened.
    resetRosterDetailReads(roster.id);
    const studentSnapshot = isSemesterArchive
      ? []
      : await loadStudents({ force: true, throwOnError: true });
    const activeRoster = buildActiveStudentRoster(roster, studentSnapshot);
    const classRows = (activeRoster.rows || []).filter(
      (row) =>
        normalizeSchoolValue(row.class) === normalizeSchoolValue(classValue) &&
        (!gradeValue ||
          normalizeSchoolValue(row.grade) === normalizeSchoolValue(gradeValue)),
    );
    const linkedRows = classRows.filter((row) => row.uid);
    const documentRecords: ScoreListRecord[] = [];
    // A move can leave the old class on the score document. Query the UIDs
    // selected by the current enrollment and keep alternate legacy document IDs.
    for (let offset = 0; offset < linkedRows.length; offset += 30) {
      const chunk = linkedRows.slice(offset, offset + 30);
      try {
        const snap = await getDocsFromServer(
          query(
            collectionGroup(db, PERFORMANCE_SCORE_USER_COLLECTION),
            where("rosterId", "==", roster.id),
            where(
              "uid",
              "in",
              chunk.map((row) => row.uid),
            ),
          ),
        );
        documentRecords.push(
          ...snap.docs
            .map((item) =>
              buildScoreListRecordFromDocument(
                item.id,
                item.data() as PerformanceScoreRecord,
              ),
            )
            .filter((record) =>
              shouldUseScoreDocumentForRoster(record, roster),
            ),
        );
      } catch (error) {
        // Preserve the original lookup for alternate legacy document IDs on
        // installations that have only the rosterId collection-group index.
        const code = (error as { code?: string })?.code;
        if (code !== "permission-denied" && code !== "failed-precondition")
          throw error;
        documentRecords.length = 0;
        if (code === "failed-precondition") {
          try {
            documentRecords.push(
              ...(await loadScoreDocumentRecordsForRoster(roster, true)),
            );
            break;
          } catch (fallbackError) {
            const fallbackCode = (fallbackError as { code?: string })?.code;
            if (
              fallbackCode !== "permission-denied" &&
              fallbackCode !== "failed-precondition"
            )
              throw fallbackError;
          }
        }
        documentRecords.push(
          ...(await loadScoreDocumentRecordsForLinkedRows(
            roster,
            linkedRows,
            true,
          )),
        );
        break;
      }
    }

    const documentRecordsByUid = new Map(
      documentRecords
        .filter((record) => record.uid)
        .map((record) => [record.uid, record]),
    );
    const loaded: PerformanceScoreRecord[] = linkedRows.map((row) =>
      projectClassSheetScoreDocumentForRosterRow(
        roster,
        row,
        documentRecordsByUid.get(row.uid),
      ),
    );
    classRows
      .filter((row) => !row.uid && shouldShowRosterRowInScoreList(row))
      .forEach((row) => {
        loaded.push(projectClassSheetScoreDocumentForRosterRow(roster, row));
      });

    const confirmationsByUid = await loadPerformanceScoreConfirmationsForRoster(
      roster.id,
      loaded.filter(hasEnteredPerformanceScore).map((record) => record.uid),
    );

    const withConfirmations = loaded.map((record) =>
      record.uid
        ? applyPerformanceScoreConfirmation(
            record,
            confirmationsByUid.get(record.uid) || null,
          )
        : record,
    );
    return sortPerformanceScoreRecords(withConfirmations).sort(
      (a, b) =>
        Number(a.grade) - Number(b.grade) ||
        Number(a.class) - Number(b.class) ||
        Number(a.number) - Number(b.number) ||
        String(a.studentName || "").localeCompare(
          String(b.studentName || ""),
          "ko",
        ),
    );
  };

  const ensureClassSheetSelection = () => {
    const hasFirstRoster = Boolean(summaryExportRosters.firstRoster);
    const hasSecondRoster = Boolean(summaryExportRosters.secondRoster);
    if (classSheetEnabled && !hasFirstRoster && !hasSecondRoster) {
      showToast({
        tone: "warning",
        title: "일람표 점수표를 선택해 주세요.",
        message: "수행평가 점수표를 하나 이상 선택해 주세요.",
      });
      return false;
    }
    if (isWrittenExamMode && !hasFirstRoster && !hasSecondRoster) {
      showToast({
        tone: "warning",
        title: "정기시험 점수표를 선택해 주세요.",
        message:
          "서답형 또는 논술형 점수표가 하나 이상 있어야 서명 현황을 확인할 수 있습니다.",
      });
      return false;
    }
    if (!classSheetClassFilter) {
      showToast({
        tone: "warning",
        title: "반을 선택해 주세요.",
        message: isWrittenExamMode
          ? "서명 현황은 학급별로 조회합니다."
          : "일람표는 학급별로 생성합니다.",
      });
      return false;
    }
    return true;
  };

  const loadClassSheetStudentsForSelection = async () => {
    const [firstRecords, secondRecords] = await Promise.all([
      loadRosterRecordsForClass(
        summaryExportRosters.firstRoster,
        classSheetClassFilter,
        classSheetGradeFilter,
      ),
      loadRosterRecordsForClass(
        summaryExportRosters.secondRoster,
        classSheetClassFilter,
        classSheetGradeFilter,
      ),
    ]);

    const studentMap = new Map<string, ClassSheetStudent>();
    firstRecords.forEach((record) =>
      addRecordToClassSheetStudentMap(studentMap, record, "firstRecord"),
    );
    secondRecords.forEach((record) =>
      addRecordToClassSheetStudentMap(studentMap, record, "secondRecord"),
    );

    return getClassSheetStudentsFromMap(studentMap).sort(
      (a, b) =>
        Number(a.grade) - Number(b.grade) ||
        Number(a.class) - Number(b.class) ||
        Number(a.number) - Number(b.number) ||
        String(a.studentName || "").localeCompare(
          String(b.studentName || ""),
          "ko",
        ),
    );
  };

  const refreshClassSheetPreview = async () => {
    if (!ensureClassSheetSelection() || classSheetPreviewLoading) return;
    setClassSheetPreviewLoading(true);
    try {
      const studentsForSheet = await loadClassSheetStudentsForSelection();
      setClassSheetPreviewStudents(studentsForSheet);
      setClassSheetPreviewLoadedKey(classSheetSelectionKey);
      if (!studentsForSheet.length) {
        showToast({
          tone: "warning",
          title: "조회할 학생 점수가 없습니다.",
          message: classSheetEmptyScoreMessage,
        });
      }
    } catch (error) {
      console.error("Failed to load class sheet status:", error);
      showToast({
        tone: "error",
        title: isWrittenExamMode
          ? "서명 현황을 불러오지 못했습니다."
          : "일람표 현황을 불러오지 못했습니다.",
        message: "점수와 서명 기록을 다시 확인한 뒤 시도해 주세요.",
      });
    } finally {
      setClassSheetPreviewLoading(false);
    }
  };

  const downloadClassSummarySheet = async () => {
    if (!ensureClassSheetSelection() || exportingClassSheet) return;
    const exportGrade = classSheetGradeFilter || targetGrade;
    setExportingClassSheet(true);
    try {
      const studentsForSheet = await loadClassSheetStudentsForSelection();
      setClassSheetPreviewStudents(studentsForSheet);
      setClassSheetPreviewLoadedKey(classSheetSelectionKey);

      if (!studentsForSheet.length) {
        showToast({
          tone: "warning",
          title: "다운로드할 학생 점수가 없습니다.",
          message: "현재 선택한 학년과 반에 저장된 수행평가 점수가 없습니다.",
        });
        return;
      }

      const scoreRequirements = getClassSheetScoreRequirements(
        studentsForSheet,
        summaryExportRosters,
      );
      const unsignedStudents = studentsForSheet.filter(
        (student) =>
          !isPerformanceMovementStudent(student) &&
          !getConfirmedSignatureRecord(student, scoreRequirements),
      );
      if (unsignedStudents.length > 0) {
        const visibleUnsignedStudents = unsignedStudents.slice(0, 50);
        const remaining = unsignedStudents.length - 50;
        const confirmed = await confirm({
          tone: "warning",
          title: `${classSheetClassFilter}반 서명 미완료 학생이 있습니다.`,
          message: (
            <div className="space-y-3">
              <p>
                서명 미완료 학생 {unsignedStudents.length}명이 있습니다. 그래도
                일람표를 다운로드할까요?
              </p>
              <div className="max-h-64 overflow-y-auto rounded-lg border border-amber-100 bg-amber-50/70 px-3 py-2">
                <ol className="space-y-1 text-sm font-bold text-amber-950">
                  {visibleUnsignedStudents.map((student, index) => (
                    <li
                      key={`${student.class}-${student.number}-${student.uid || student.studentName}`}
                    >
                      {index + 1}. {student.class}반 {student.number}번{" "}
                      {student.studentName}
                    </li>
                  ))}
                </ol>
                {remaining > 0 && (
                  <div className="mt-2 text-xs font-black text-amber-700">
                    외 {remaining}명
                  </div>
                )}
              </div>
            </div>
          ),
          confirmLabel: "그래도 다운로드",
        });
        if (!confirmed) return;
      }

      const teacherName = currentUser?.displayName || "방재석";
      const printClientInfo = await loadClassSheetPrintClientInfo();
      const exportParams = {
        year,
        semester,
        grade: exportGrade,
        classValue: classSheetClassFilter,
        subject:
          summaryExportRosters.firstRoster?.subject ||
          summaryExportRosters.secondRoster?.subject ||
          selectedScoreRoster?.subject ||
          "역사",
        teacherName,
        schoolName: CLASS_SHEET_SCHOOL_NAME,
        printedAt: new Date(),
        clientIp: printClientInfo.clientIp,
        firstRoster: summaryExportRosters.firstRoster,
        secondRoster: summaryExportRosters.secondRoster,
        students: studentsForSheet,
      };
      const blob = await buildClassSummaryWorkbookFromTemplate(exportParams);
      saveBlobAsFile(
        blob,
        `${year}학년도 ${semester}학기 ${exportGrade}학년 역사과 수행평가 일람표 ${classSheetClassFilter}반.xlsx`,
      );
      showToast({
        tone: "success",
        title: "일람표를 다운로드했습니다.",
        message: `${classSheetClassFilter}반 ${studentsForSheet.length}명의 점수와 서명 상태를 반영했습니다.`,
      });
    } catch (error) {
      console.error("Failed to export performance score class sheet:", error);
      showToast({
        tone: "error",
        title: "일람표 다운로드에 실패했습니다.",
        message:
          error instanceof Error
            ? `원본 일람표 양식과 서명 기록을 다시 확인해 주세요. (${error.message})`
            : "원본 일람표 양식과 점수, 서명 기록을 다시 확인해 주세요.",
      });
    } finally {
      setExportingClassSheet(false);
    }
  };

  const downloadWrittenExamTemplate = async () => {
    if (!isWrittenExamMode || downloadingWrittenExamTemplate) return;
    const safeGrade = targetGrade.trim() || "3";
    const safeSubject = subject.trim() || managerCopy.defaultSubject || "역사";
    const safeItemName =
      writtenExamItemName.trim() || WRITTEN_EXAM_DEFAULT_ITEM_NAME;

    setDownloadingWrittenExamTemplate(true);
    try {
      const blob = await buildWrittenExamEssayTemplateWorkbook({
        year,
        semester,
        grade: safeGrade,
        subject: safeSubject,
        itemName: safeItemName,
      });
      saveBlobAsFile(
        blob,
        `${year}학년도 ${semester}학기 ${safeGrade}학년 ${safeSubject}과 정기시험 논술형 점수 양식.xlsx`,
      );
      showToast({
        tone: "success",
        title: "논술형 점수 양식을 다운로드했습니다.",
        message: "엑셀에 전체 학급 점수를 입력한 뒤 그대로 업로드해 주세요.",
      });
    } catch (error) {
      console.error("Failed to create written exam essay template:", error);
      showToast({
        tone: "error",
        title: "양식 다운로드에 실패했습니다.",
        message: "잠시 후 다시 시도해 주세요.",
      });
    } finally {
      setDownloadingWrittenExamTemplate(false);
    }
  };

  const rejectClassSheetSignature = async (student: ClassSheetStudent) => {
    if (rejectingSignatureKey || isPerformanceMovementStudent(student)) return;
    if (!student.uid) {
      showToast({
        tone: "warning",
        title: "학생 계정 연결을 확인해 주세요.",
        message: "서명 반려는 위스토리 학생 계정과 연결된 명단만 가능합니다.",
      });
      return;
    }

    const recordsToReject = [
      summaryExportRosters.firstRoster ? student.firstRecord : undefined,
      summaryExportRosters.secondRoster ? student.secondRecord : undefined,
    ].filter((record): record is PerformanceScoreRecord =>
      Boolean(record && getRecordScoreId(record)),
    );
    const signedRecords = recordsToReject.filter(
      (record) => record.signatureImage || record.confirmation?.signatureImage,
    );

    if (!signedRecords.length) {
      showToast({
        tone: "warning",
        title: "반려할 서명이 없습니다.",
        message: "이미 서명 미완료 상태인 학생입니다.",
      });
      return;
    }

    const scoreTitles = signedRecords
      .map((record, index) => `${index + 1}. ${record.title}`)
      .join("\n");
    const confirmed = await confirm({
      title: "점수 확인 서명을 반려할까요?",
      message: [
        `${student.class}반 ${student.number}번 ${student.studentName} 학생의 점수 확인 서명을 반려할까요?`,
        "학생 점수는 유지되고, 확인 서명만 삭제됩니다.",
        "반려 후에만 학생이 다시 서명할 수 있습니다.",
        "",
        scoreTitles,
      ].join("\n"),
      confirmLabel: "서명 반려",
      tone: "danger",
    });
    if (!confirmed) return;

    const studentKey = getClassSheetStudentKey(student);
    const rejectedScoreKindLabel = isWrittenExamMode ? "정기시험" : "수행평가";
    const rejectedScoreTargetUrl = isWrittenExamMode
      ? "/student/score/written-exam"
      : "/student/score/performance";
    const rejectedSignatureDedupeType = isWrittenExamMode
      ? "written_exam_score_signature_rejected"
      : "performance_score_signature_rejected";
    setRejectingSignatureKey(studentKey);
    try {
      await runTransaction(db, async (transaction) => {
        if (!isWrittenExamMode) {
          const profile = await transaction.get(doc(db, "users", student.uid));
          if (!profile.exists() || !isActiveRosterStudent(profile.data())) {
            throw new Error(
              "학적이 변경되었습니다. 일람표를 다시 조회해 주세요.",
            );
          }
        }
        signedRecords.forEach((record) => {
          const ref = doc(
            db,
            "users",
            student.uid,
            PERFORMANCE_SCORE_USER_COLLECTION,
            getRecordScoreId(record),
          );
          transaction.update(ref, {
            signatureName: deleteField(),
            signatureImage: deleteField(),
            signedAt: deleteField(),
          });
          transaction.delete(
            doc(ref, PERFORMANCE_SCORE_CONFIRMATIONS_COLLECTION, student.uid),
          );
        });
      });

      const rejectedScoreTitles = signedRecords
        .map((record) => record.title)
        .filter(Boolean);
      const rejectedScoreTitle =
        rejectedScoreTitles.length === 1
          ? rejectedScoreTitles[0]
          : `${rejectedScoreTitles.length}개 ${rejectedScoreKindLabel}`;
      const rejectedScoreIds = signedRecords
        .map(getRecordScoreId)
        .filter(Boolean);
      const rejectedSignatureTokens = signedRecords
        .map((record) => {
          const scoreId = getRecordScoreId(record);
          const signatureMillis = getTimestampMillis(
            record.confirmation?.confirmedAt ||
              record.signedAt ||
              record.confirmation?.updatedAt ||
              record.updatedAt,
          );
          return `${scoreId}:${signatureMillis}`;
        })
        .filter(Boolean)
        .sort();
      let notificationSent = false;
      try {
        const notificationResult = await createManagedNotifications(config, {
          recipientUids: [student.uid],
          type: "performance_score_signature_rejected",
          title: `${rejectedScoreKindLabel} 서명 반려`,
          body: `교사가 ${rejectedScoreTitle} 점수 확인 서명을 반려했습니다. 점수를 다시 확인한 뒤 서명해 주세요.`,
          targetUrl: rejectedScoreTargetUrl,
          entityType: "performance_score_signature",
          entityId: rejectedScoreIds.join("|"),
          priority: "high",
          dedupeKey: `${rejectedSignatureDedupeType}:${year}:${semester}:${student.uid}:${rejectedSignatureTokens.join("|") || rejectedScoreIds.join("|")}`,
          templateValues: {
            studentName: student.studentName,
            studentScope: `${student.class}반 ${student.number}번`,
            scoreTitle: rejectedScoreTitle,
            scoreCount: signedRecords.length,
          },
        });
        notificationSent = notificationResult.createdCount > 0;
      } catch (notificationError) {
        console.warn(
          "Failed to create performance score signature rejection notification:",
          notificationError,
        );
      }

      setClassSheetPreviewStudents((current) =>
        current.map((item) =>
          getClassSheetStudentKey(item) === studentKey
            ? {
                ...item,
                firstRecord: clearRecordSignature(item.firstRecord),
                secondRecord: clearRecordSignature(item.secondRecord),
              }
            : item,
        ),
      );
      showToast({
        tone: "success",
        title: "서명을 반려했습니다.",
        message: notificationSent
          ? `${student.studentName} 학생에게 서명 반려 알림을 보냈습니다.`
          : `${student.studentName} 학생은 다시 ${rejectedScoreKindLabel} 점수 확인 및 서명을 진행할 수 있습니다. 알림은 전송하지 못했습니다.`,
      });
    } catch (error) {
      console.error("Failed to reject performance score signature:", error);
      showToast({
        tone: "error",
        title: "서명 반려에 실패했습니다.",
        message: getFirestoreWriteErrorMessage(error),
      });
    } finally {
      setRejectingSignatureKey("");
    }
  };

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    const file = files[0];
    event.target.value = "";
    if (!file) return;
    const owner = scoreReadIdentity;

    if (!targetGrade.trim()) {
      showToast({
        tone: "warning",
        title: "대상 학년을 선택해 주세요.",
        message: "파일에 학년 컬럼이 없을 때 학생 연결에 사용됩니다.",
      });
      return;
    }

    setParsing(true);
    try {
      const writtenUpload = isWrittenExamMode
        ? await readWrittenExamScoreWorkbooks(files, {
            targetGrade,
            fallbackClass,
            subject: subject.trim() || managerCopy.defaultSubject,
            itemName:
              writtenExamItemName.trim() || WRITTEN_EXAM_DEFAULT_ITEM_NAME,
            maxScore: Number(writtenExamMaxScore),
          })
        : null;
      if (owner !== scoreReadIdentityRef.current) return;
      if (
        writtenUpload &&
        !isWrittenExamUploadModeCompatible(
          writtenExamUploadMode,
          writtenUpload.scoreContentKind,
        )
      ) {
        throw new Error(
          `${writtenExamUploadModeOption.label} 업로드를 선택했지만 파일은 ${getWrittenExamDetectedUploadLabel(writtenUpload.scoreContentKind)} 형식입니다. 업로드 종류를 확인해 주세요.`,
        );
      }
      const studentSnapshot = await loadStudents({
        force: true,
        throwOnError: true,
      });
      if (owner !== scoreReadIdentityRef.current) return;
      let parsedUpload: ParsedUpload = writtenUpload
        ? writtenUpload
        : parsePerformanceScoreWorkbook(await readScoreWorkbookRows(file), {
            movementTiming: getUploadMovementLookup(
              studentSnapshot,
              beforeMovementProfilesRef.current,
            ),
            fileName: file.name,
            targetGrade,
            fallbackClass,
          });
      if (owner !== scoreReadIdentityRef.current) return;
      if (
        isWrittenExamMode &&
        !isWrittenExamUploadModeCompatible(
          writtenExamUploadMode,
          parsedUpload.scoreContentKind,
        )
      ) {
        const selectedLabel = getWrittenExamUploadModeOption(
          writtenExamUploadMode,
        ).label;
        const detectedLabel = getWrittenExamDetectedUploadLabel(
          parsedUpload.scoreContentKind,
        );
        throw new Error(
          `${selectedLabel} 업로드를 선택했지만 파일은 ${detectedLabel} 형식으로 인식되었습니다. 업로드 종류를 바꾸거나 파일을 다시 확인해 주세요.`,
        );
      }
      const assessmentConfig = {
        title: parsedUpload.title,
        subject: isWrittenExamMode
          ? parsedUpload.subject || managerCopy.defaultSubject
          : "역사",
        assessmentOrder: parsedUpload.assessmentOrder,
      };
      setTitle(assessmentConfig.title);
      setSubject(assessmentConfig.subject);
      if (parsedUpload.rows[0]?.grade)
        setTargetGrade(parsedUpload.rows[0].grade);
      const existingAssessment = rosters.find((roster) =>
        isWrittenExamMode
          ? isSameWrittenExamScoreAssessment(roster, {
              ...parsedUpload,
              ...assessmentConfig,
              targetGrade: parsedUpload.rows[0]?.grade,
            })
          : roster.title === assessmentConfig.title &&
            roster.subject === assessmentConfig.subject &&
            roster.targetGrade === parsedUpload.rows[0]?.grade,
      );
      if (!isWrittenExamMode)
        parsedUpload = retainStoredPerformanceMaximums(
          parsedUpload,
          existingAssessment,
        );
      const matchedRows = matchRowsToStudents(
        parsedUpload.rows,
        studentSnapshot,
      );
      const existingOrder = existingAssessment
        ? getRosterAssessmentOrder(existingAssessment)
        : parsedUpload.assessmentOrder;
      const availableOrder = [1, 2].find(
        (order) =>
          !rosters.some(
            (roster) =>
              roster.targetGrade === parsedUpload.rows[0]?.grade &&
              getRosterAssessmentOrder(roster) === order,
          ),
      );
      setUploadAssessmentOrder(
        existingOrder === 1 || existingOrder === 2
          ? String(existingOrder)
          : availableOrder
            ? String(availableOrder)
            : "",
      );
      const fileGrades = [...new Set(matchedRows.map((row) => row.grade))];
      const fileClasses = [...new Set(matchedRows.map((row) => row.class))];
      setPreviewGradeFilter(fileGrades.length === 1 ? fileGrades[0] : "all");
      setPreviewClassFilter(fileClasses.length === 1 ? fileClasses[0] : "all");
      setPreviewNumberFilter("all");
      setPreviewPage(1);
      setEditingUploadMaximums(false);
      setUploadMaximumDrafts([]);
      setUploadMaximumError("");

      setParsed({
        ...parsedUpload,
        title: assessmentConfig.title || parsedUpload.title,
        subject: assessmentConfig.subject || parsedUpload.subject,
        assessmentOrder: assessmentConfig.assessmentOrder,
        rows: matchedRows,
      });
      setUploadModalOpen(false);
      showToast({
        tone: "success",
        title: managerCopy.uploadSuccessTitle,
        message: `${matchedRows.length}명 · ${parsedUpload.items.length}개 평가 항목을 확인했습니다.`,
      });
    } catch (error) {
      if (owner !== scoreReadIdentityRef.current) return;
      console.error("Failed to parse performance score workbook:", error);
      showToast({
        tone: "error",
        title: "파일 인식에 실패했습니다.",
        message:
          error instanceof Error
            ? error.message
            : managerCopy.uploadErrorContext,
      });
    } finally {
      if (owner === scoreReadIdentityRef.current) setParsing(false);
    }
  };

  const updateFeedback = (rowKey: string, feedback: string) => {
    const nextFeedback = feedback.slice(0, 1000);
    const feedbackByItemKey = isWrittenExamMode
      ? parseWrittenExamFeedbackByItemKey(nextFeedback)
      : new Map<string, string>();
    setParsed((current) =>
      current
        ? {
            ...current,
            rows: current.rows.map((row) =>
              row.rowKey === rowKey
                ? {
                    ...row,
                    items: isWrittenExamMode
                      ? row.items.map((item) => ({
                          ...item,
                          feedback:
                            feedbackByItemKey.get(
                              item.itemKey || item.shortName || item.name,
                            ) || "",
                        }))
                      : row.items,
                    feedback: nextFeedback,
                    evidence: nextFeedback,
                  }
                : row,
            ),
          }
        : current,
    );
  };

  const toggleUploadMaximums = () => {
    if (!parsed || !isSinglePerformanceUpload || saving) return;
    if (!editingUploadMaximums) {
      setUploadMaximumDrafts(parsed.items.map((item) => String(item.maxScore)));
      setUploadMaximumError("");
      setEditingUploadMaximums(true);
      return;
    }
    const maximums = uploadMaximumDrafts.map((value) =>
      value.trim() ? roundScore(Number(value)) : NaN,
    );
    const error = getPerformanceMaximumError(parsed, maximums);
    if (error) {
      setUploadMaximumError(error);
      return;
    }
    setParsed({
      ...withPerformanceScoreMaximums(parsed, maximums),
      // Applying the editor makes these maxima an explicit teacher choice.
      inferredMaxScoreItemIndexes: [],
    });
    setUploadMaximumError("");
    setEditingUploadMaximums(false);
  };

  const saveParsedScores = async () => {
    if (!parsed || saving || editingUploadMaximums) return;
    setSaving(true);
    const completed: string[] = [];
    try {
      const freshStudents = await loadStudents({
        force: true,
        throwOnError: true,
      });
      const freshRows = matchRowsToStudents(parsed.rows, freshStudents);
      if (
        !isWrittenExamMode &&
        uploadStudentLinksChanged(parsed.rows, freshRows)
      ) {
        throw new Error(
          "학적 상태가 변경되었습니다. 파일을 다시 선택해 명단을 확인해 주세요.",
        );
      }
      const unresolved = freshRows.filter(
        (row) =>
          (!isWrittenExamMode || row.enteredScoreCount > 0) &&
          (!row.uid || row.matchStatus !== "matched"),
      );
      setParsed({ ...parsed, rows: freshRows });
      if (unresolved.length) {
        showToast({
          tone: "warning",
          title: "학생 명단을 확인해 주세요.",
          message: `명단과 일치하지 않는 ${unresolved.length}명이 있습니다. 학생 명단 관리에서 등록·학적을 확인하거나 업로드 파일을 수정해 주세요.`,
        });
        return;
      }
      if (
        parsed.academicYear &&
        parsed.semester &&
        (parsed.academicYear !== year || parsed.semester !== semester)
      ) {
        const accepted = await confirm({
          tone: "warning",
          title: "파일의 학기가 현재 학기와 다릅니다.",
          message: `파일: ${parsed.academicYear}학년도 ${parsed.semester}학기\n저장 대상: ${year}학년도 ${semester}학기`,
          confirmLabel: "현재 학기에 저장",
        });
        if (!accepted) return;
      }
      let source = {
        ...parsed,
        title: title.trim(),
        rows: freshRows,
        subject: isWrittenExamMode ? subject.trim() || parsed.subject : "역사",
        ...(isSinglePerformanceUpload
          ? { assessmentOrder: Number(selectedUploadAssessmentOrder) }
          : {}),
      };
      if (
        isSinglePerformanceUpload &&
        ![1, 2].includes(Number(selectedUploadAssessmentOrder))
      )
        throw new Error("일람표에 등록할 평가 순서를 선택해 주세요.");
      if (isSinglePerformanceUpload) {
        source = retainStoredPerformanceMaximums(
          source,
          rosters.find(
            (roster) =>
              roster.title === source.title &&
              roster.subject === source.subject &&
              roster.targetGrade === source.rows[0]?.grade,
          ),
        );
        const error = getPerformanceMaximumError(
          source,
          source.items.map((item) => item.maxScore),
        );
        if (error) {
          setParsed(source);
          setUploadMaximumDrafts(
            source.items.map((item) => String(item.maxScore)),
          );
          setEditingUploadMaximums(true);
          setUploadMaximumError(error);
          return;
        }
      }
      // NEIS columns are separate assessments; grading-result columns are
      // criteria belonging to one assessment, stored in a single roster.
      const uploads =
        !isWrittenExamMode && source.format === "neis"
          ? splitPerformanceScoreUpload(source)
          : [source];
      if (uploads.length === 1) uploads[0].title = title.trim();
      if (uploads.some((upload) => !upload.title.trim()))
        throw new Error("평가명을 입력해 주세요.");
      if (
        isWrittenExamMode &&
        !freshRows.some((row) => row.enteredScoreCount > 0)
      )
        throw new Error("입력된 점수가 없습니다.");
      const localRosters: PerformanceScoreRoster[] = [];
      for (const upload of uploads) {
        const uploadRows = upload.rows.filter(
          (row) => !isWrittenExamMode || row.enteredScoreCount > 0,
        );
        if (!uploadRows.length) continue;
        const grade = uploadRows[0].grade;
        if (uploadRows.some((row) => row.grade !== grade))
          throw new Error("학년별로 파일을 나누어 업로드해 주세요.");
        const writtenIdentity = { ...upload, targetGrade: grade };
        if (isWrittenExamMode)
          assertWrittenExamScoreAssessmentCompatible(rosters, writtenIdentity);
        const sameAssessment = rosters.filter((roster) =>
          isWrittenExamMode
            ? isSameWrittenExamScoreAssessment(roster, writtenIdentity)
            : roster.title === upload.title &&
              roster.targetGrade === grade &&
              roster.subject === upload.subject,
        );
        if (sameAssessment.length > 1)
          throw new Error(
            `${upload.title}: 같은 평가명의 업로드 기록이 여러 개입니다. 업로드 기록을 먼저 확인해 주세요.`,
          );
        const keyBytes = new TextEncoder().encode(
          `${year}|${semester}|${activeScoreKind}|${grade}|${upload.subject}|${upload.title}${isWrittenExamMode ? `|${getWrittenExamScoreContentKind(upload)}` : ""}`,
        );
        const digest = await crypto.subtle.digest("SHA-256", keyBytes);
        const key = Array.from(new Uint8Array(digest))
          .map((byte) => byte.toString(16).padStart(2, "0"))
          .join("");
        const rosterId = sameAssessment[0]?.id || `score-${key.slice(0, 40)}`;
        const rosterRef = doc(db, rosterCollectionPath, rosterId);
        const saved = await runTransaction(db, async (transaction) => {
          const rosterSnapshot = await transaction.get(rosterRef);
          const previous = rosterSnapshot.exists()
            ? (rosterSnapshot.data() as PerformanceScoreRoster)
            : null;
          if (
            isWrittenExamMode &&
            previous &&
            !isSameWrittenExamScoreAssessment(previous, writtenIdentity)
          ) {
            throw new Error(
              "기존 점수표의 평가명 또는 종류가 변경되었습니다. 업로드 기록을 새로고침한 뒤 다시 확인해 주세요.",
            );
          }
          // Re-read criteria in the transaction so another teacher's latest
          // maxima cannot be replaced by a stale inferred preview.
          const effectiveUpload = isSinglePerformanceUpload
            ? retainStoredPerformanceMaximums(upload, previous || undefined)
            : upload;
          const effectiveEnteredRows = effectiveUpload.rows.filter(
            (row) => row.enteredScoreCount > 0,
          );
          const effectiveRows = isWrittenExamMode
            ? effectiveEnteredRows
            : effectiveUpload.rows;
          if (isSinglePerformanceUpload) {
            const error = getPerformanceMaximumError(
              effectiveUpload,
              effectiveUpload.items.map((item) => item.maxScore),
            );
            if (error) throw new Error(error);
          }
          const assessmentOrder =
            previous?.assessmentOrder || effectiveUpload.assessmentOrder;
          const assessmentItems = effectiveUpload.items.map((item) => {
            const priorItem =
              effectiveUpload.format === "neis"
                ? previous?.items?.find((entry) => entry.name === item.name)
                : undefined;
            return priorItem
              ? {
                  ...item,
                  ...(priorItem.itemKey ? { itemKey: priorItem.itemKey } : {}),
                  ...(priorItem.ratio !== undefined
                    ? { ratio: priorItem.ratio }
                    : {}),
                }
              : item;
          });
          const incomingIds = new Set(
            effectiveEnteredRows.map((row) => row.uid),
          );
          const criteriaKey = (items: PerformanceScoreRoster["items"]) =>
            JSON.stringify(
              items.map((item) => ({
                name: item.name,
                maxScore: item.maxScore,
              })),
            );
          if (
            previous &&
            (previous.totalMaxScore !== effectiveUpload.totalMaxScore ||
              criteriaKey(previous.items || []) !==
                criteriaKey(effectiveUpload.items)) &&
            (previous.rows || []).some(
              (row) => !incomingIds.has(row.uid) && rosterRowHasScore(row),
            )
          ) {
            throw new Error(
              `${effectiveUpload.title}: 기존 명단과 평가 기준이 다릅니다. 같은 평가 기준의 파일을 사용하거나 전체 학급 점수를 함께 업로드해 주세요.`,
            );
          }
          // A roster change after preview must not route a score to another child.
          const includedClasses = new Set(
            effectiveRows.map((row) => row.class),
          );
          const rowUids = new Set(effectiveRows.map((row) => row.uid));
          const additionalMovements = !isWrittenExamMode
            ? freshStudents.filter(
                (student) =>
                  student.movementLabel &&
                  student.grade === grade &&
                  includedClasses.has(student.class) &&
                  !rowUids.has(student.uid) &&
                  !(previous?.rows || []).some(
                    (row) => row.uid === student.uid,
                  ),
              )
            : [];
          const profiles = await Promise.all(
            [...effectiveRows, ...additionalMovements].map((row) =>
              transaction.get(doc(db, "users", row.uid)),
            ),
          );
          const movementSnapshot = (data: Record<string, unknown>) => ({
            enrollmentStatus: String(data.enrollmentStatus),
            enrollmentYear: year,
            enrollmentSemester: semester,
            enrollmentMovementTiming: "during" as const,
            enrollmentMovementDate:
              typeof data.enrollmentMovementDate === "string"
                ? data.enrollmentMovementDate
                : null,
          });
          const scoreRefs = effectiveRows.map((row) =>
            doc(
              db,
              "users",
              row.uid,
              PERFORMANCE_SCORE_USER_COLLECTION,
              rosterId,
            ),
          );
          const previousScores = await Promise.all(
            scoreRefs.map((ref) => transaction.get(ref)),
          );
          effectiveRows.forEach((row, index) => {
            const profile = profiles[index];
            const current = profile.exists()
              ? normalizeStudentProfile(profile.id, profile.data())
              : null;
            if (
              !current ||
              (row.academicStatus && !isWrittenExamMode
                ? getPerformanceEnrollmentLabel(profile.data(), {
                    year,
                    semester,
                  }) !== row.academicStatus
                : !isActiveRosterStudent(profile.data())) ||
              current.grade !== row.grade ||
              current.class !== row.class ||
              current.number !== row.number ||
              normalizeStudentName(current.name) !==
                normalizeStudentName(row.studentName)
            ) {
              throw new Error(
                "학생 명단이 변경되었습니다. 파일을 다시 선택해 명단을 확인해 주세요.",
              );
            }
          });
          const timestamp = serverTimestamp();
          const preservedScoreUids = new Set<string>();
          const incomingRows: PerformanceScoreRosterRow[] = effectiveRows.map(
            ({ rowKey: _key, academicStatus, ...row }, index) => {
              if (academicStatus && !isWrittenExamMode) {
                preservedScoreUids.add(row.uid);
                const existing = previous?.rows?.find(
                  (entry) => entry.uid === row.uid,
                );
                return {
                  ...(existing || {
                    ...row,
                    items: [],
                    enteredScoreCount: 0,
                    totalScore: 0,
                    feedback: "",
                    evidence: "",
                  }),
                  ...movementSnapshot(profiles[index].data()!),
                };
              }
              // NEIS has no feedback columns. Reimporting its scores must not
              // erase a teacher's existing explanation or invalidate an
              // otherwise unchanged signed score.
              const prior =
                previousScores[index].data() ||
                previous?.rows?.find((entry) => entry.uid === row.uid);
              // Blank reuploads register pending assessments; they never erase
              // an existing grade or invalidate the student's confirmation.
              if (
                row.enteredScoreCount === 0 &&
                prior &&
                hasEnteredPerformanceScore(prior as PerformanceScoreRecord)
              ) {
                if (previousScores[index].exists())
                  preservedScoreUids.add(row.uid);
                return {
                  ...row,
                  items: prior.items || [],
                  enteredScoreCount: getScoreRecordEnteredScoreCount(
                    prior as PerformanceScoreRecord,
                  ),
                  totalScore: prior.totalScore,
                  totalMaxScore: prior.totalMaxScore,
                  feedback: String(prior.feedback || ""),
                  evidence: String(prior.evidence || prior.feedback || ""),
                };
              }
              const identifiedItems = row.items.map((item) => {
                const definition = assessmentItems.find(
                  (entry) => entry.name === item.name,
                );
                return effectiveUpload.format === "neis" && definition
                  ? {
                      ...item,
                      ...(definition.itemKey
                        ? { itemKey: definition.itemKey }
                        : {}),
                      ...(definition.ratio !== undefined
                        ? { ratio: definition.ratio }
                        : {}),
                    }
                  : item;
              });
              const retainedItems =
                effectiveUpload.format === "neis" && prior
                  ? identifiedItems.map((item) => {
                      const priorItem = (prior.items || []).find(
                        (entry: PerformanceScoreItem) =>
                          entry.name === item.name,
                      );
                      return priorItem?.feedback !== undefined
                        ? { ...item, feedback: String(priorItem.feedback) }
                        : item;
                    })
                  : identifiedItems;
              return {
                ...row,
                ...(effectiveUpload.format === "neis" && prior
                  ? {
                      feedback: String(prior.feedback || ""),
                      evidence: String(prior.evidence || prior.feedback || ""),
                    }
                  : {}),
                items: retainedItems,
                matchStatus: "matched",
                matchMessage: "학생 명단과 일치합니다.",
              };
            },
          );
          const incomingUids = new Set(incomingRows.map((row) => row.uid));
          const mergedRows = [
            ...(previous?.rows || []).filter(
              (row) => !incomingUids.has(row.uid),
            ),
            ...incomingRows.map((row) => ({
              ...row,
              items: getRosterRowItemsForStorage(row.items),
            })),
          ];
          let nextRowNumber = Math.max(
            0,
            ...mergedRows.map((row) => Number(row.rowNumber) || 0),
          );
          additionalMovements.forEach((student, index) => {
            const snap = profiles[effectiveRows.length + index];
            if (!snap.exists()) return;
            const data = snap.data();
            const profile = normalizeStudentProfile(snap.id, data);
            if (
              !getPerformanceEnrollmentLabel(data, { year, semester }) ||
              profile.grade !== grade ||
              !includedClasses.has(profile.class) ||
              !profile.name ||
              !profile.number
            )
              return;
            mergedRows.push({
              uid: profile.uid,
              grade,
              class: profile.class,
              number: profile.number,
              studentName: profile.name,
              rowNumber: ++nextRowNumber,
              items: [],
              enteredScoreCount: 0,
              totalScore: 0,
              totalMaxScore: effectiveUpload.totalMaxScore,
              matchStatus: "matched",
              matchMessage: "",
              ...movementSnapshot(data),
            });
          });
          const classes = [...new Set(mergedRows.map((row) => row.class))].sort(
            (a, b) => Number(a) - Number(b),
          );
          const rosterPayload = {
            scoreKind: activeScoreKind,
            ...(effectiveUpload.scoreContentKind
              ? { scoreContentKind: effectiveUpload.scoreContentKind }
              : {}),
            title: effectiveUpload.title,
            subject: effectiveUpload.subject,
            ...(assessmentOrder ? { assessmentOrder } : {}),
            academicYear: year,
            semester,
            targetGrade: grade,
            targetClass: classes.length === 1 ? classes[0] : "",
            classes,
            items: assessmentItems,
            totalMaxScore: effectiveUpload.totalMaxScore,
            rows: mergedRows,
            rowCount: mergedRows.length,
            matchedCount: mergedRows.filter((row) => row.uid).length,
            unmatchedCount: mergedRows.filter((row) => !row.uid).length,
            sourceFileName: effectiveUpload.sourceFileName,
            uploadedBy: currentUser?.uid || "",
            uploadedByEmail: currentUser?.email || "",
            createdAt: previous?.createdAt || timestamp,
            updatedAt: timestamp,
          };
          assertRosterPayloadFitsFirestore(rosterPayload);
          transaction.set(rosterRef, rosterPayload);
          const comparable = (value: unknown) =>
            JSON.stringify(value, (_key, entry) =>
              entry && typeof entry === "object" && !Array.isArray(entry)
                ? Object.fromEntries(
                    Object.entries(entry).sort(([a], [b]) =>
                      a.localeCompare(b),
                    ),
                  )
                : entry,
            );
          incomingRows.forEach((row, index) => {
            if (preservedScoreUids.has(row.uid)) return;
            const content = {
              scoreKind: activeScoreKind,
              ...(effectiveUpload.scoreContentKind
                ? { scoreContentKind: effectiveUpload.scoreContentKind }
                : {}),
              rosterId,
              title: effectiveUpload.title,
              subject: effectiveUpload.subject,
              ...(assessmentOrder ? { assessmentOrder } : {}),
              academicYear: year,
              semester,
              grade: row.grade,
              class: row.class,
              number: row.number,
              studentName: row.studentName,
              uid: row.uid,
              items: row.items,
              enteredScoreCount: row.enteredScoreCount,
              totalScore: row.totalScore,
              totalMaxScore: row.totalMaxScore,
              feedback: row.feedback || "",
              evidence: row.evidence || row.feedback || "",
            };
            const old = previousScores[index].data();
            const unchanged =
              old &&
              Object.entries(content).every(
                ([field, value]) =>
                  comparable(old[field]) === comparable(value),
              );
            if (!unchanged)
              transaction.set(
                scoreRefs[index],
                {
                  ...content,
                  sourceFileName: effectiveUpload.sourceFileName,
                  uploadedBy: currentUser?.uid || "",
                  uploadedByEmail: currentUser?.email || "",
                  uploadedAt: timestamp,
                  updatedAt: timestamp,
                  signatureName: deleteField(),
                  signatureImage: deleteField(),
                  signedAt: deleteField(),
                },
                { merge: true },
              );
          });
          return { ...rosterPayload, id: rosterId } as PerformanceScoreRoster;
        });
        completed.push(upload.title);
        localRosters.push(saved);
        invalidateRosterReadCaches(rosterId);
      }
      setRosters((current) =>
        sortPerformanceScoreRosters([
          ...localRosters,
          ...current.filter(
            (roster) => !localRosters.some((saved) => saved.id === roster.id),
          ),
        ]),
      );
      setParsed(null);
      setScoreListRosterId(
        localRosters.length > 1
          ? SCORE_LIST_ALL_ROSTERS_VALUE
          : localRosters[0]?.id || "",
      );
      setScoreListLoadedRosterId("");
      setScoreListRecords([]);
      setScoreListLoadError("");
      setScoreEditing(false);
      setScoreEditOriginalRecords([]);
      setScoreListSummaryStudents([]);
      setScoreListSummaryLoadedKey("");
      showToast({
        tone: "success",
        title: "점수를 저장했습니다.",
        message: `${completed.length}개 평가 · ${freshRows.length}명의 명단을 확인했습니다.`,
      });
    } catch (error) {
      showToast({
        tone: "error",
        title: "점수 저장을 완료하지 못했습니다.",
        message: `${completed.length ? `저장 완료: ${completed.join(", ")}. 다시 저장하면 같은 평가를 갱신합니다. ` : ""}${error instanceof Error ? error.message : getFirestoreWriteErrorMessage(error)}`,
      });
    } finally {
      setSaving(false);
    }
  };

  const deleteRoster = async (roster: PerformanceScoreRoster) => {
    if (deletingRosterId || scoreEditing || savingScoreEdits) return;
    const confirmed = await confirm({
      title: `${managerCopy.scoreKindLabel} 점수표를 삭제할까요?`,
      message: `${roster.title} 업로드 기록과 학생별 점수 문서를 삭제합니다.`,
      confirmLabel: "삭제",
      tone: "danger",
    });
    if (!confirmed) return;

    scoreDocumentSyncRunRef.current += 1;
    setDeletingRosterId(roster.id);
    try {
      const batchQueue = createBatchQueue();
      const deletedPaths = new Set<string>();
      const queueDelete = (ref: DocumentReference<DocumentData>) => {
        if (deletedPaths.has(ref.path)) return;
        deletedPaths.add(ref.path);
        batchQueue.delete(ref);
      };
      const staleScoreDocs = await getDocs(
        query(
          collectionGroup(db, PERFORMANCE_SCORE_USER_COLLECTION),
          where("rosterId", "==", roster.id),
        ),
      );
      staleScoreDocs.forEach((scoreDoc) => {
        const ownerUid =
          scoreDoc.ref.parent.parent?.id ||
          String((scoreDoc.data() as PerformanceScoreRecord).uid || "");
        if (ownerUid) {
          queueDelete(
            doc(
              scoreDoc.ref,
              PERFORMANCE_SCORE_CONFIRMATIONS_COLLECTION,
              ownerUid,
            ),
          );
        }
        queueDelete(scoreDoc.ref);
      });
      (roster.rows || [])
        .filter((row) => row.uid)
        .forEach((row) => {
          queueDelete(
            doc(
              db,
              "users",
              row.uid,
              PERFORMANCE_SCORE_USER_COLLECTION,
              roster.id,
              PERFORMANCE_SCORE_CONFIRMATIONS_COLLECTION,
              row.uid,
            ),
          );
          queueDelete(
            doc(
              db,
              "users",
              row.uid,
              PERFORMANCE_SCORE_USER_COLLECTION,
              roster.id,
            ),
          );
        });
      // Keep the upload record available for retry until all score batches pass.
      batchQueue.delete(doc(db, rosterCollectionPath, roster.id));
      await batchQueue.commit();
      invalidateRosterReadCaches(roster.id);
      if (scoreListRosterId === roster.id || scoreListAllSelected) {
        setScoreListLoadedRosterId("");
        setScoreListRecords([]);
        setScoreListSummaryStudents([]);
        setScoreListSummaryLoadedKey("");
        setScoreEditing(false);
        setScoreEditOriginalRecords([]);
      }
      if (
        scoreStatsLoadedRosterId.split(":").includes(roster.id) ||
        scoreStatsLoadedRosterId.startsWith(SCORE_LIST_ALL_ROSTERS_VALUE)
      ) {
        setScoreStatsRecords([]);
        setScoreStatsLoadedRosterId("");
      }
      setClassSheetPreviewStudents([]);
      setClassSheetPreviewLoadedKey("");
      setRosters((current) =>
        sortPerformanceScoreRosters(
          current.filter((item) => item.id !== roster.id),
        ),
      );
      showToast({
        tone: "success",
        title: "업로드 기록을 삭제했습니다.",
        message: `학생별 ${managerCopy.scoreKindLabel} 점수 문서도 함께 삭제했습니다.`,
      });
    } catch (error) {
      console.error("Failed to delete performance score roster:", error);
      showToast({
        tone: "error",
        title: "삭제에 실패했습니다.",
        message: getFirestoreWriteErrorMessage(error),
      });
    } finally {
      setDeletingRosterId("");
    }
  };

  const selectScoreRoster = (rosterId: string) => {
    setScoreListRosterId(rosterId);
    setScoreListLoadedRosterId("");
    setScoreListRecords([]);
    setScoreListSummaryStudents([]);
    setScoreListSummaryLoadedKey("");
    setScoreListLoadError("");
    setScoreEditing(false);
    setScoreEditOriginalRecords([]);
    setScoreListClassFilter("all");
    setScoreListClassPage(1);
  };

  const openRosterForEditing = async (roster: PerformanceScoreRoster) => {
    if (scoreListLoading || scoreEditing || savingScoreEdits) return;
    setScoreListRosterId(roster.id);
    setScoreListSummaryStudents([]);
    setScoreListSummaryLoadedKey("");
    setScoreListClassFilter("all");
    setScoreListClassPage(1);
    setScoreListSearch("");
    setUploadModalOpen(false);
    await loadScoreListRecords(roster, { startEdit: true });
  };

  const openScoreStatsModal = () => {
    if (!scoreStatsAnyAvailable) return;
    if (isWrittenExamMode && ["first", "second"].includes(scoreStatsMode)) {
      setScoreStatsMode("all");
    } else if (!scoreStatsSelectionReady) {
      setScoreStatsMode(
        scoreStatsFirstRoster && scoreStatsSecondRoster
          ? "all"
          : scoreStatsFirstRoster
            ? "first"
            : "second",
      );
    }
    setScoreStatsModalOpen(true);
  };

  useEffect(() => {
    if (!scoreStatsModalOpen || !scoreStatsSelectionReady) return;
    void loadScoreStatsRecords();
  }, [scoreStatsModalOpen, scoreStatsLoadKey, scoreStatsSelectionReady]);

  const selectedScoreClassLabel = scoreStatsClassFilter
    ? `${scoreStatsClassFilter}반`
    : "선택 학급";
  const scoreStatsButtonDisabled =
    rostersLoading ||
    !scoreStatsAnyAvailable ||
    scoreEditing ||
    savingScoreEdits;
  const scoreStatsButtonTitle = scoreStatsButtonDisabled
    ? `저장된 ${managerCopy.scoreKindLabel} 점수표가 있어야 통계를 확인할 수 있습니다.`
    : isWrittenExamMode
      ? "전체, 서답형, 논술형 정기시험 통계 보기"
      : usesCombinedPerformanceSummary
        ? `전체, 1차 ${SCORE_LIST_FIRST_SUMMARY_LABEL}, 2차 ${SCORE_LIST_SECOND_SUMMARY_LABEL} 수행평가 통계 보기`
        : `${managerCopy.allScoresTitle} 통계 보기`;

  const toggleScoreListSort = (key: ScoreListSortKey) => {
    setScoreListSort((current) =>
      current.key === key
        ? {
            key,
            direction: current.direction === "asc" ? "desc" : "asc",
          }
        : { key, direction: "asc" },
    );
  };

  const toggleClassStatsSort = (key: ClassStatsSortKey) => {
    setClassStatsSort((current) =>
      current.key === key
        ? {
            key,
            direction: current.direction === "asc" ? "desc" : "asc",
          }
        : { key, direction: "asc" },
    );
  };

  const getScoreListAriaSort = (
    key: ScoreListSortKey,
  ): "ascending" | "descending" | "none" =>
    scoreListSort.key === key
      ? scoreListSort.direction === "asc"
        ? "ascending"
        : "descending"
      : "none";

  const getClassStatsAriaSort = (
    key: ClassStatsSortKey,
  ): "ascending" | "descending" | "none" =>
    classStatsSort.key === key
      ? classStatsSort.direction === "asc"
        ? "ascending"
        : "descending"
      : "none";

  const getSortIconClass = (active: boolean, direction: SortDirection) => {
    if (!active) return "fas fa-sort text-[10px] text-slate-300";
    return direction === "asc"
      ? "fas fa-sort-up text-[10px] text-blue-600"
      : "fas fa-sort-down text-[10px] text-blue-600";
  };

  const renderScoreListHeader = (
    key: ScoreListSortKey,
    label: React.ReactNode,
    align: "left" | "right" = "left",
  ) => {
    const active = scoreListSort.key === key;
    return (
      <th
        key={String(key)}
        className={`whitespace-nowrap px-3 py-3 ${align === "right" ? "text-right" : ""}`}
        aria-sort={getScoreListAriaSort(key)}
      >
        <button
          type="button"
          onClick={() => toggleScoreListSort(key)}
          className={`inline-flex w-full items-center gap-1 text-xs font-black text-slate-500 transition hover:text-blue-700 ${
            align === "right" ? "justify-end" : "justify-start"
          }`}
        >
          <span>{label}</span>
          <i
            className={getSortIconClass(active, scoreListSort.direction)}
            aria-hidden="true"
          ></i>
        </button>
      </th>
    );
  };

  const renderClassStatsHeader = (
    key: ClassStatsSortKey,
    label: React.ReactNode,
    align: "left" | "right" = "left",
  ) => {
    const active = classStatsSort.key === key;
    return (
      <th
        key={String(key)}
        className={`whitespace-nowrap px-3 py-3 ${align === "right" ? "text-right" : ""}`}
        aria-sort={getClassStatsAriaSort(key)}
      >
        <button
          type="button"
          onClick={() => toggleClassStatsSort(key)}
          className={`inline-flex w-full items-center gap-1 text-xs font-black text-slate-500 transition hover:text-blue-700 ${
            align === "right" ? "justify-end" : "justify-start"
          }`}
        >
          <span>{label}</span>
          <i
            className={getSortIconClass(active, classStatsSort.direction)}
            aria-hidden="true"
          ></i>
        </button>
      </th>
    );
  };

  const scoreManagerActions = (
    <div
      className={`score-manager-actions flex flex-wrap items-center gap-2 ${isWrittenExamMode && navigation ? "score-manager-actions--written" : ""}`}
    >
      <RefreshButton
        onClick={async () => {
          refreshVisibleScores.current = Boolean(scoreListLoadedRosterId);
          await loadRosters({ refresh: true });
        }}
        loading={rostersLoading || scoreListLoading}
        disabled={scoreEditing || savingScoreEdits}
        label="점수 관리 새로고침"
      />
      <button
        type="button"
        onClick={() => {
          setScoreWarningRequestedFor(scoreReadIdentity);
          setScoreWarningModalOpen(true);
        }}
        disabled={scoreWarningSaving}
        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm font-bold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        aria-label="학생 점수 확인 경고 문구 설정"
        title="학생 점수 확인 경고 문구 설정"
      >
        <i
          className={`fas fa-cog text-xs ${
            (scoreWarningRequestedFor === scoreReadIdentity &&
              scoreWarningLoading) ||
            scoreWarningSaving
              ? "animate-spin"
              : ""
          }`}
          aria-hidden="true"
        />
      </button>
      <button
        type="button"
        onClick={openScoreStatsModal}
        disabled={scoreStatsButtonDisabled}
        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-3 text-sm font-black text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
        title={scoreStatsButtonTitle}
      >
        <i className="fas fa-chart-column text-xs" aria-hidden="true" />
        <span className="score-manager-action-label">통계</span>
      </button>
      <button
        type="button"
        onClick={openObjectionModal}
        disabled={objectionsLoading || scoreEditing || savingScoreEdits}
        title="이의제기"
        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-3 text-sm font-black text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <i
          className={`fas fa-circle-question text-xs ${
            objectionsLoading ? "animate-spin" : ""
          }`}
          aria-hidden="true"
        />
        <span className="score-manager-action-label">이의제기</span>
        {objectionsLoaded &&
          answerSheetRequestsLoaded &&
          pendingObjectionRequestCount > 0 && (
            <span className="score-manager-action-count rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-black text-rose-600">
              {pendingObjectionRequestCount}
            </span>
          )}
      </button>
      <button
        type="button"
        onClick={() => setUploadModalOpen(true)}
        title={parsing ? "인식 중..." : "업로드"}
        disabled={parsing || scoreEditing || savingScoreEdits}
        className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-3 text-sm font-black text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
      >
        <i className="fas fa-file-arrow-up text-xs" aria-hidden="true"></i>
        <span className="score-manager-action-label">
          {parsing ? "인식 중..." : "업로드"}
        </span>
      </button>
      {signatureStatusModalEnabled && (
        <button
          type="button"
          onClick={() => setClassSheetModalOpen(true)}
          title={isWrittenExamMode ? "서명 현황" : "일람표"}
          disabled={
            rostersLoading ||
            rosters.length === 0 ||
            scoreEditing ||
            savingScoreEdits
          }
          className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-blue-200 bg-white px-3 text-sm font-black text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <i
            className={`fas ${isWrittenExamMode ? "fa-file-signature" : "fa-file-download"} text-xs`}
            aria-hidden="true"
          />
          <span className="score-manager-action-label">
            {isWrittenExamMode ? "서명 현황" : "일람표"}
          </span>
        </button>
      )}
    </div>
  );

  return (
    <div className="space-y-6" aria-busy={savingScoreEdits || undefined}>
      {scoreListLoading && <LoadingOverlay />}
      {savingScoreEdits && (
        <LoadingOverlay
          message={managerCopy.savingOverlayMessage}
          detail={managerCopy.savingOverlayDetail}
          warning="저장이 완료될 때까지 다른 버튼을 누르지 마세요."
          zIndexClassName="z-[240]"
        />
      )}

      {omrPreview && (
        <div className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-900/45 px-3 py-3 sm:px-4 sm:py-6">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="written-exam-omr-preview-title"
            className="flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-4 py-3 sm:px-5 sm:py-4">
              <div className="min-w-0 break-keep">
                <h3
                  id="written-exam-omr-preview-title"
                  className="text-lg font-black text-slate-900"
                >
                  {omrPreview.title}
                </h3>
                <p className="mt-1 text-sm font-semibold leading-6 text-slate-500">
                  {omrPreview.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOmrPreview(null)}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50"
                aria-label="서답형 OMR 미리보기 닫기"
              >
                <i className="fas fa-times" aria-hidden="true"></i>
              </button>
            </div>
            <div className="overflow-y-auto px-3 py-3 sm:px-5 sm:py-4">
              <ExamOmrCard
                title="서답형 OMR 답안"
                items={omrPreview.items}
                mode="teacher"
                showScore
                panelItemCount={5}
                panelGridClassName="grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-4"
                className="border-0 !shadow-none"
              />
            </div>
            <div className="flex justify-end border-t border-slate-200 px-4 py-3 sm:px-5 sm:py-4">
              <button
                type="button"
                onClick={() => setOmrPreview(null)}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-black text-slate-700 transition hover:bg-slate-50"
              >
                닫기
              </button>
            </div>
          </section>
        </div>
      )}

      {scoreWarningModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4 py-6">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="performance-score-warning-title"
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div className="min-w-0 break-keep">
                <h3
                  id="performance-score-warning-title"
                  className="text-lg font-black text-slate-900"
                >
                  학생 점수 확인 경고 문구
                </h3>
                <p className="mt-1 text-sm font-semibold leading-6 text-slate-500">
                  {managerCopy.warningDescription}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScoreWarningModalOpen(false)}
                disabled={scoreWarningSaving}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="경고 문구 설정 닫기"
              >
                <i className="fas fa-times" aria-hidden="true"></i>
              </button>
            </div>

            <div className="overflow-y-auto px-5 py-4">
              <div className="flex justify-end">
                <RefreshButton
                  onClick={() => loadScoreWarningSettings({ refresh: true })}
                  loading={scoreWarningLoading}
                  disabled={scoreWarningSaving}
                  label="경고 문구 새로고침"
                />
              </div>

              <textarea
                lang="ko"
                inputMode="text"
                value={scoreWarningDraft}
                onChange={(event) => setScoreWarningDraft(event.target.value)}
                disabled={scoreWarningLoading || scoreWarningSaving}
                maxLength={PERFORMANCE_SCORE_WARNING_MAX_LENGTH + 1}
                rows={6}
                className="mt-3 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm font-bold leading-6 text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-50 disabled:bg-slate-50"
                placeholder={DEFAULT_PERFORMANCE_SCORE_WARNING_TEXT}
              />
              <div
                className={`mt-2 text-xs font-bold ${
                  scoreWarningDraft.length >
                  PERFORMANCE_SCORE_WARNING_MAX_LENGTH
                    ? "text-rose-600"
                    : "text-slate-500"
                }`}
              >
                {scoreWarningDraft.length}/
                {PERFORMANCE_SCORE_WARNING_MAX_LENGTH}자 · 현재 버전{" "}
                {scoreWarningSettings.warningVersion}
              </div>
            </div>

            <div className="flex flex-col gap-2 border-t border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() =>
                  setScoreWarningDraft(DEFAULT_PERFORMANCE_SCORE_WARNING_TEXT)
                }
                disabled={scoreWarningLoading || scoreWarningSaving}
                className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                기본 문구
              </button>
              <button
                type="button"
                onClick={() => void saveScoreWarningSettings()}
                disabled={
                  scoreWarningLoading ||
                  scoreWarningSaving ||
                  scoreWarningDraft.length >
                    PERFORMANCE_SCORE_WARNING_MAX_LENGTH
                }
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-black text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <i className="fas fa-save text-xs" aria-hidden="true" />
                {scoreWarningSaving ? "저장 중" : "문구 저장"}
              </button>
            </div>
          </section>
        </div>
      )}

      {uploadModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4 py-6">
          <section
            ref={uploadDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="score-upload-modal-title"
            aria-busy={parsing || saving || writtenExamMaterialsBusy}
            onKeyDown={(event) => handleScoreUploadDialogKeyDown(event, false)}
            className="w-full max-w-3xl overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4">
              <div>
                <h3
                  id="score-upload-modal-title"
                  className="text-lg font-black text-slate-900"
                >
                  {managerCopy.uploadTitle}
                </h3>
                {!isWrittenExamMode && (
                  <p className="mt-1 text-sm font-semibold text-slate-500">
                    {managerCopy.uploadDescription}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => closeScoreUploadDialog(false)}
                disabled={parsing || saving || writtenExamMaterialsBusy}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="업로드 창 닫기"
              >
                <i className="fas fa-times" aria-hidden="true"></i>
              </button>
            </div>

            <div className="max-h-[78vh] overflow-y-auto px-5 py-5">
              {isWrittenExamMode && (
                <div
                  className="ws-page-tabs written-score-upload-modes"
                  role="tablist"
                  aria-label="정기시험 업로드 종류"
                  onKeyDown={(event) => {
                    if (parsing || writtenExamMaterialsBusy) return;
                    if (
                      !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                        event.key,
                      )
                    )
                      return;
                    const tabs = Array.from(
                      event.currentTarget.querySelectorAll<HTMLButtonElement>(
                        '[role="tab"]',
                      ),
                    );
                    const index = tabs.indexOf(
                      event.target as HTMLButtonElement,
                    );
                    if (index < 0) return;
                    event.preventDefault();
                    const next =
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? tabs.length - 1
                          : (index +
                              (event.key === "ArrowRight" ? 1 : -1) +
                              tabs.length) %
                            tabs.length;
                    tabs[next].focus();
                    tabs[next].click();
                  }}
                >
                  {WRITTEN_EXAM_UPLOAD_MODE_OPTIONS.map((option) => {
                    const selected =
                      !writtenExamMaterialsOpen &&
                      writtenExamUploadMode === option.key;
                    return (
                      <div
                        className="written-score-upload-choice"
                        key={option.key}
                      >
                        <button
                          type="button"
                          role="tab"
                          id={`written-score-upload-tab-${option.key}`}
                          aria-selected={selected}
                          aria-controls="written-score-upload-panel"
                          tabIndex={selected ? 0 : -1}
                          aria-disabled={parsing || writtenExamMaterialsBusy}
                          className={selected ? "is-active" : ""}
                          onClick={() => {
                            if (parsing || writtenExamMaterialsBusy) return;
                            setWrittenExamMaterialsOpen(false);
                            setWrittenExamUploadMode(option.key);
                          }}
                        >
                          {option.shortLabel}
                        </button>
                        <InfoHelp label={`${option.shortLabel} 업로드 안내`}>
                          <p>{option.guideDescription}</p>
                          <p>
                            같은 시험의 학급별 엑셀을 여러 개 선택할 수
                            있습니다. 내용이 있는 모든 시트를 함께 읽고,
                            학생·문항이 충돌하면 저장 전에 알려 드립니다.
                          </p>
                        </InfoHelp>
                      </div>
                    );
                  })}
                  {writtenExamMaterials && (
                    <div className="written-score-upload-choice">
                      <button
                        type="button"
                        role="tab"
                        id="written-score-upload-tab-materials"
                        aria-selected={writtenExamMaterialsOpen}
                        aria-controls="written-score-upload-panel"
                        tabIndex={writtenExamMaterialsOpen ? 0 : -1}
                        aria-disabled={parsing || writtenExamMaterialsBusy}
                        className={writtenExamMaterialsOpen ? "is-active" : ""}
                        onClick={() => {
                          if (!parsing && !writtenExamMaterialsBusy)
                            setWrittenExamMaterialsOpen(true);
                        }}
                      >
                        원안지·문항정보표
                      </button>
                      <InfoHelp label="원안지·문항정보표 업로드 안내">
                        <p>
                          등록한 정기시험 점수표에 원안지 PDF와 문항정보표를
                          연결합니다.
                        </p>
                      </InfoHelp>
                    </div>
                  )}
                </div>
              )}
              <div
                id={
                  isWrittenExamMode ? "written-score-upload-panel" : undefined
                }
                role={isWrittenExamMode ? "tabpanel" : undefined}
                aria-labelledby={
                  isWrittenExamMode
                    ? `written-score-upload-tab-${writtenExamMaterialsOpen ? "materials" : writtenExamUploadMode}`
                    : undefined
                }
              >
                {isWrittenExamMode && writtenExamMaterialsOpen ? (
                  writtenExamMaterials?.(setWrittenExamMaterialsBusy)
                ) : (
                  <>
                    <div
                      className={
                        isWrittenExamMode
                          ? "written-score-upload-scope"
                          : "mt-4 grid gap-3 sm:grid-cols-2"
                      }
                    >
                      {isWrittenExamMode && (
                        <label className="block written-score-upload-subject">
                          <span className="text-xs font-black text-slate-600">
                            과목
                          </span>
                          <input
                            lang="ko"
                            inputMode="text"
                            type="text"
                            value={subject}
                            onChange={(event) => setSubject(event.target.value)}
                            disabled={parsing}
                            className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-50 disabled:bg-slate-100"
                          />
                        </label>
                      )}
                      <label className="block">
                        <span className="text-xs font-black text-slate-600">
                          대상 학년
                        </span>
                        <select
                          value={targetGrade}
                          onChange={(event) =>
                            setTargetGrade(event.target.value)
                          }
                          disabled={parsing}
                          className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-50 disabled:bg-slate-100"
                        >
                          {DEFAULT_GRADE_OPTIONS.map((grade) => (
                            <option key={grade} value={grade}>
                              {grade}학년
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-xs font-black text-slate-600">
                          기본 반
                        </span>
                        <select
                          value={fallbackClass}
                          onChange={(event) =>
                            setFallbackClass(event.target.value)
                          }
                          disabled={parsing}
                          className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-50 disabled:bg-slate-100"
                        >
                          <option value="">파일에서 인식</option>
                          {DEFAULT_CLASS_OPTIONS.map((classValue) => (
                            <option key={classValue} value={classValue}>
                              {classValue}반
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {isWrittenExamMode && writtenExamUploadMode === "essay" && (
                      <div className="written-score-upload-essay">
                        <label className="block">
                          <span className="text-xs font-black text-slate-600">
                            {managerCopy.uploadSelectLabel}
                          </span>
                          <input
                            lang="ko"
                            inputMode="text"
                            type="text"
                            value={writtenExamItemName}
                            onChange={(event) =>
                              setWrittenExamItemName(event.target.value)
                            }
                            disabled={parsing}
                            className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-50 disabled:bg-slate-100"
                          />
                        </label>
                        <label className="block">
                          <span className="text-xs font-black text-slate-600">
                            기본 만점
                          </span>
                          <NumericInput
                            allowEmpty
                            type="number"
                            min="0"
                            step="0.1"
                            value={writtenExamMaxScore}
                            onChange={(event) =>
                              setWrittenExamMaxScore(event.target.value)
                            }
                            disabled={parsing}
                            className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-50 disabled:bg-slate-100"
                          />
                        </label>
                      </div>
                    )}
                    <div
                      className={
                        isWrittenExamMode
                          ? "written-score-upload-file-actions"
                          : ""
                      }
                    >
                      <label
                        className={
                          isWrittenExamMode
                            ? "written-score-upload-file"
                            : "mt-5 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-blue-200 bg-blue-50 px-4 py-8 text-center transition hover:bg-blue-100 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-blue-600"
                        }
                      >
                        <i
                          className={
                            isWrittenExamMode
                              ? "fas fa-file-excel"
                              : "fas fa-file-excel mb-3 text-2xl text-blue-600"
                          }
                          aria-hidden="true"
                        />
                        <span>
                          {parsing
                            ? "파일 인식 중..."
                            : isWrittenExamMode
                              ? `${writtenExamUploadModeOption.shortLabel} 엑셀 선택`
                              : "엑셀 파일 선택"}
                        </span>
                        {!isWrittenExamMode && (
                          <span className="mt-1 text-xs font-bold text-blue-700">
                            .xlsx 파일을 선택하면 미리보기 화면으로 이동합니다.
                          </span>
                        )}
                        <input
                          type="file"
                          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                          multiple={isWrittenExamMode}
                          className="sr-only"
                          aria-label={
                            isWrittenExamMode
                              ? `${writtenExamUploadModeOption.shortLabel} 엑셀 선택`
                              : "엑셀 파일 선택"
                          }
                          onChange={(event) => void handleUpload(event)}
                          disabled={parsing}
                        />
                      </label>
                      {isWrittenExamMode &&
                        writtenExamUploadMode === "essay" && (
                          <button
                            type="button"
                            onClick={() => void downloadWrittenExamTemplate()}
                            disabled={parsing || downloadingWrittenExamTemplate}
                            className="written-score-upload-template"
                          >
                            {downloadingWrittenExamTemplate
                              ? "생성 중"
                              : "논술형 양식 다운로드"}
                          </button>
                        )}
                    </div>
                    <div className="mt-5 border-t border-slate-200 pt-4">
                      <div className="flex items-center justify-between gap-3">
                        <h4 className="text-sm font-black text-slate-800">
                          업로드 기록
                        </h4>
                        <span className="text-xs font-bold text-slate-400">
                          {uploadHistoryRosters.length}개
                        </span>
                      </div>
                      {rostersLoading ? (
                        <LoadingOverlay />
                      ) : uploadHistoryRosters.length === 0 ? (
                        <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm font-bold text-slate-400">
                          아직 저장된 업로드 기록이 없습니다.
                        </div>
                      ) : (
                        <div className="mt-3 space-y-2">
                          {uploadHistoryRosters.map((roster) => (
                            <div
                              key={roster.id}
                              className={`flex flex-col gap-3 rounded-lg border px-3 py-3 sm:flex-row sm:items-center sm:justify-between ${
                                scoreListRosterId === roster.id
                                  ? "border-blue-200 bg-blue-50/60"
                                  : "border-slate-200 bg-white"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h5 className="truncate text-sm font-black text-slate-900">
                                    {roster.title}
                                  </h5>
                                  {isWrittenExamMode &&
                                    roster.scoreContentKind && (
                                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-black text-slate-700">
                                        {getWrittenExamContentKindBadgeLabel(
                                          roster.scoreContentKind,
                                        )}
                                      </span>
                                    )}
                                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-black text-blue-700">
                                    {roster.targetGrade}학년
                                  </span>
                                  {roster.classes?.length > 0 && (
                                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-black text-slate-600">
                                      {roster.classes.join(", ")}반
                                    </span>
                                  )}
                                </div>
                                <div className="mt-1 flex flex-wrap gap-2 text-[11px] font-bold text-slate-500">
                                  <span>저장 {roster.matchedCount}명</span>
                                  <span>전체 {roster.rowCount}명</span>
                                  <span>
                                    만점{" "}
                                    {formatPerformanceScore(
                                      roster.totalMaxScore,
                                    )}
                                    점
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    selectScoreRoster(roster.id);
                                    setUploadModalOpen(false);
                                  }}
                                  disabled={scoreEditing || savingScoreEdits}
                                  className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-blue-200 bg-white px-3 text-xs font-black text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <i
                                    className="fas fa-list"
                                    aria-hidden="true"
                                  ></i>
                                  선택
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void openRosterForEditing(roster)
                                  }
                                  disabled={
                                    scoreListLoading ||
                                    scoreEditing ||
                                    savingScoreEdits
                                  }
                                  className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-white px-3 text-xs font-black text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <i
                                    className="fas fa-pen-to-square"
                                    aria-hidden="true"
                                  ></i>
                                  수정
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void deleteRoster(roster)}
                                  disabled={
                                    deletingRosterId === roster.id ||
                                    scoreEditing ||
                                    savingScoreEdits
                                  }
                                  className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-white px-3 text-xs font-black text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <i
                                    className="fas fa-trash"
                                    aria-hidden="true"
                                  ></i>
                                  {deletingRosterId === roster.id
                                    ? "삭제 중"
                                    : "삭제"}
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {scoreStatsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-3 py-4 sm:px-4 sm:py-6">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="performance-score-stats-title"
            className="flex max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          >
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <h3
                  id="performance-score-stats-title"
                  className="text-lg font-black text-slate-900"
                >
                  {managerCopy.statsTitle}
                </h3>
                <p className="mt-1 break-keep text-sm font-semibold leading-6 text-slate-500">
                  <span className="whitespace-nowrap">{scoreStatsTitle}</span> ·{" "}
                  <span className="whitespace-nowrap">
                    {selectedScoreClassLabel}
                  </span>{" "}
                  기준 · 평균은 점수 입력 학생만 산출합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScoreStatsModalOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50"
                aria-label="통계 보기 창 닫기"
              >
                <i className="fas fa-times" aria-hidden="true"></i>
              </button>
            </div>

            <div className="overflow-y-auto">
              {!scoreStatsSelectionReady ? (
                <div className="m-5 break-keep rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-12 text-center text-sm font-bold text-slate-400">
                  {managerCopy.statsEmptyMessage}
                </div>
              ) : (
                <div className="grid min-h-[min(72vh,760px)] lg:grid-cols-[236px_minmax(0,1fr)]">
                  <aside className="min-w-0 border-b border-slate-200 bg-slate-50 p-4 lg:border-b-0 lg:border-r">
                    <div className="text-[11px] font-black uppercase text-blue-600">
                      Statistics
                    </div>
                    <div className="text-xs font-black text-slate-500">
                      보기 기준
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 lg:grid-cols-1">
                      {scoreStatsModeOptions.map((option) => {
                        const selected = scoreStatsMode === option.mode;
                        return (
                          <button
                            key={option.mode}
                            type="button"
                            onClick={() => setScoreStatsMode(option.mode)}
                            disabled={option.disabled || scoreStatsLoading}
                            className={`inline-flex min-h-10 min-w-0 items-center justify-center rounded-xl border px-3 py-2 text-sm font-black transition disabled:cursor-not-allowed disabled:opacity-40 ${
                              selected
                                ? "border-blue-600 bg-blue-600 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:text-blue-700"
                            }`}
                          >
                            <span className="whitespace-nowrap">
                              {option.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <label className="mt-4 block">
                      <span className="mb-1.5 block text-xs font-black text-slate-500">
                        자세히 볼 반
                      </span>
                      <select
                        value={scoreStatsClassFilter}
                        onChange={(event) =>
                          setScoreStatsClassFilter(event.target.value)
                        }
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                      >
                        {scoreStatsClassOptions.length === 0 ? (
                          <option value="">반 정보 없음</option>
                        ) : (
                          scoreStatsClassOptions.map((classValue) => (
                            <option key={classValue} value={classValue}>
                              {classValue}반
                            </option>
                          ))
                        )}
                      </select>
                    </label>
                  </aside>
                  <div className="min-w-0 space-y-5 px-4 py-4 sm:px-5">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <div className="break-keep text-sm font-black text-slate-900">
                        {scoreStatsTitle}
                      </div>
                      <div className="mt-1 break-keep text-xs font-bold leading-5 text-slate-500">
                        전체 {scoreStats.overall.count}명 산출 · 반별 비교 기준
                        · 개별 학생 점수는 표시하지 않습니다.
                      </div>
                    </div>

                    {scoreStatsLoading && <LoadingOverlay />}

                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <div className="rounded-lg bg-slate-50 px-4 py-3">
                        <div className="text-xs font-black text-slate-500">
                          전체 평균
                        </div>
                        <div className="mt-1 text-2xl font-black text-slate-900">
                          {formatScoreStat(scoreStats.overall.average)}
                          <span className="ml-1 text-sm text-slate-400">
                            / {formatPerformanceScore(scoreStats.totalMaxScore)}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-bold text-slate-500">
                          평균 산출 {scoreStats.overall.count}명
                        </div>
                      </div>
                      <div className="rounded-lg bg-blue-50 px-4 py-3">
                        <div className="text-xs font-black text-blue-700">
                          {selectedScoreClassLabel} 평균
                        </div>
                        <div className="mt-1 text-2xl font-black text-blue-900">
                          {formatScoreStat(scoreStats.selected.average)}
                          <span className="ml-1 text-sm text-blue-400">
                            / {formatPerformanceScore(scoreStats.totalMaxScore)}
                          </span>
                        </div>
                        <div className="mt-1 text-xs font-bold text-blue-700">
                          평균 산출 {scoreStats.selected.count}명
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-4 py-3">
                        <div className="text-xs font-black text-slate-500">
                          전체 평균 대비
                        </div>
                        <div
                          className={`mt-1 text-2xl font-black ${getDifferenceTextClass(
                            scoreStats.selectedDifference,
                          )}`}
                        >
                          {formatDifferenceStat(scoreStats.selectedDifference)}
                        </div>
                        <div className="mt-1 text-xs font-bold text-slate-500">
                          선택 학급 평균 - 전체 평균
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 px-4 py-3">
                        <div className="text-xs font-black text-slate-500">
                          선택 학급 최고 / 최저
                        </div>
                        <div className="mt-1 text-2xl font-black text-slate-900">
                          {formatScoreStat(scoreStats.selected.max)}
                          <span className="mx-1 text-sm text-slate-400">/</span>
                          {formatScoreStat(scoreStats.selected.min)}
                        </div>
                        <div className="mt-1 text-xs font-bold text-slate-500">
                          현재 표시 학급 기준
                        </div>
                      </div>
                    </div>

                    <section className="rounded-xl border border-slate-200 bg-white p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <h4 className="text-sm font-black text-slate-900">
                            고득점 학생 현황
                          </h4>
                          <p className="mt-1 text-xs font-bold text-slate-500">
                            {scoreStatsTitle} 기준 100점, 90점대, 상위권 학생을
                            확인합니다.
                          </p>
                        </div>
                        <span className="inline-flex w-max rounded-full bg-slate-100 px-3 py-1 text-[11px] font-black text-slate-600">
                          상위권 Top {SCORE_STATS_TOP_STUDENT_LIMIT}
                        </span>
                      </div>

                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {scoreStats.highScoreGroups.map((group) => {
                          const selected =
                            activeScoreStatsStudentGroup?.key === group.key;
                          return (
                            <button
                              key={group.key}
                              type="button"
                              onClick={() =>
                                setScoreStatsStudentGroupKey(group.key)
                              }
                              aria-pressed={selected}
                              className={`min-w-0 rounded-lg border px-4 py-3 text-left transition ${
                                selected
                                  ? "border-blue-500 bg-blue-50 text-blue-900"
                                  : "border-slate-200 bg-white text-slate-700 hover:border-blue-200 hover:bg-slate-50"
                              }`}
                            >
                              <div className="flex min-w-0 items-center justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="truncate text-base font-black">
                                    {group.label}
                                  </div>
                                  <div className="mt-0.5 text-[11px] font-bold text-slate-500">
                                    {group.description}
                                  </div>
                                </div>
                                {selected && (
                                  <span className="shrink-0 rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-black text-white">
                                    명단
                                  </span>
                                )}
                              </div>
                              <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-black">
                                <div className="rounded-md bg-slate-100 px-3 py-2 text-slate-600">
                                  전체
                                  <span className="ml-2 text-slate-900">
                                    {group.overallStudents.length}명
                                  </span>
                                </div>
                                <div className="rounded-md bg-blue-100 px-3 py-2 text-blue-700">
                                  {selectedScoreClassLabel}
                                  <span className="ml-2 text-blue-900">
                                    {group.selectedStudents.length}명
                                  </span>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      {activeScoreStatsStudentGroup && (
                        <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1.2fr)_minmax(260px,0.8fr)]">
                          <div className="grid gap-3 lg:grid-cols-2">
                            {(["overall", "selected"] as const).map((scope) => {
                              const students =
                                scope === "overall"
                                  ? activeScoreStatsStudentGroup.overallStudents
                                  : activeScoreStatsStudentGroup.selectedStudents;
                              const title =
                                scope === "overall"
                                  ? "전체 명단"
                                  : `${selectedScoreClassLabel} 명단`;
                              return (
                                <div
                                  key={scope}
                                  className="min-w-0 rounded-lg bg-slate-50 px-3 py-3"
                                >
                                  <div className="flex items-center justify-between gap-3">
                                    <h5 className="text-xs font-black text-slate-700">
                                      {activeScoreStatsStudentGroup.label}{" "}
                                      {title}
                                    </h5>
                                    <span className="shrink-0 text-xs font-black text-slate-500">
                                      {students.length}명
                                    </span>
                                  </div>
                                  {students.length === 0 ? (
                                    <div className="mt-3 rounded-md bg-white px-3 py-5 text-center text-xs font-bold text-slate-400">
                                      해당 학생 없음
                                    </div>
                                  ) : (
                                    <ol className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                                      {students.map((student) => (
                                        <li
                                          key={`${scope}-${student.key}`}
                                          className="flex min-w-0 items-center justify-between gap-3 rounded-md bg-white px-3 py-2 text-xs"
                                        >
                                          <span className="min-w-0 truncate font-bold text-slate-700">
                                            {formatScoreStatsStudentIdentity(
                                              student,
                                            )}
                                          </span>
                                          <span className="shrink-0 font-black text-blue-700">
                                            {formatScoreStatsStudentScore(
                                              student,
                                            )}
                                          </span>
                                        </li>
                                      ))}
                                    </ol>
                                  )}
                                </div>
                              );
                            })}
                          </div>

                          <div className="min-w-0 rounded-lg bg-slate-50 px-3 py-3">
                            <div className="flex items-center justify-between gap-3">
                              <h5 className="text-xs font-black text-slate-700">
                                상위권 학생
                              </h5>
                              <span className="shrink-0 text-xs font-black text-slate-500">
                                Top {scoreStats.topStudents.length}
                              </span>
                            </div>
                            {scoreStats.topStudents.length === 0 ? (
                              <div className="mt-3 rounded-md bg-white px-3 py-5 text-center text-xs font-bold text-slate-400">
                                산출 가능한 학생 없음
                              </div>
                            ) : (
                              <ol className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                                {scoreStats.topStudents.map(
                                  (student, index) => (
                                    <li
                                      key={`top-${student.key}`}
                                      className="flex min-w-0 items-center gap-3 rounded-md bg-white px-3 py-2 text-xs"
                                    >
                                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-black text-white">
                                        {index + 1}
                                      </span>
                                      <span className="min-w-0 flex-1 truncate font-bold text-slate-700">
                                        {formatScoreStatsStudentIdentity(
                                          student,
                                        )}
                                      </span>
                                      <span className="shrink-0 font-black text-blue-700">
                                        {formatScoreStatsStudentScore(student)}
                                      </span>
                                    </li>
                                  ),
                                )}
                              </ol>
                            )}
                          </div>
                        </div>
                      )}
                    </section>

                    <div className="grid gap-5 xl:grid-cols-2">
                      {showScoreStatsContributionSection && (
                        <section className="rounded-xl border border-slate-200 bg-white p-4">
                          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <h4 className="text-sm font-black text-slate-900">
                                {scoreStatsContributionTitle}
                              </h4>
                            </div>
                            <div className="flex max-w-full shrink-0 flex-row flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-black sm:justify-end">
                              <span className="inline-flex whitespace-nowrap items-center gap-1 text-amber-700">
                                <span className="h-2 w-5 shrink-0 rounded-full bg-amber-400" />
                                {scoreStatsFirstContributionLabel}
                              </span>
                              {showScoreStatsSecondContribution && (
                                <span className="inline-flex whitespace-nowrap items-center gap-1 text-indigo-700">
                                  <span className="h-2 w-5 shrink-0 rounded-full bg-indigo-500" />
                                  {scoreStatsSecondContributionLabel}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="mt-4 space-y-3">
                            {scoreStatsContributionSummaries.length === 0 ? (
                              <div className="flex h-32 items-center justify-center text-center text-sm font-bold leading-6 text-slate-400">
                                {scoreStatsContributionEmptyMessage}
                              </div>
                            ) : (
                              scoreStatsContributionSummaries.map((summary) => {
                                const firstAverage = summary.firstAverage;
                                const secondAverage = summary.secondAverage;
                                const firstWidth =
                                  firstAverage !== null &&
                                  scoreStatsContributionMaxScore > 0
                                    ? Math.min(
                                        100,
                                        Math.max(
                                          0,
                                          (firstAverage /
                                            scoreStatsContributionMaxScore) *
                                            100,
                                        ),
                                      )
                                    : 0;
                                const secondWidth =
                                  secondAverage !== null &&
                                  scoreStatsContributionMaxScore > 0
                                    ? Math.min(
                                        100,
                                        Math.max(
                                          0,
                                          (secondAverage /
                                            scoreStatsContributionMaxScore) *
                                            100,
                                        ),
                                      )
                                    : 0;
                                const tooltipId = `${isWrittenExamMode ? "written-exam" : "assessment"}-score-tooltip-${summary.classValue}`;
                                const tooltipText =
                                  showScoreStatsSecondContribution
                                    ? `${summary.classValue}반 ${scoreStatsFirstContributionLabel} 평균 ${formatScoreStatWithUnit(
                                        firstAverage,
                                      )}, ${scoreStatsSecondContributionLabel} 평균 ${formatScoreStatWithUnit(
                                        secondAverage,
                                      )}, 합산 총점 평균 ${formatScoreStatWithUnit(
                                        summary.combinedAverage,
                                      )}`
                                    : `${summary.classValue}반 ${scoreStatsFirstContributionLabel} 평균 ${formatScoreStatWithUnit(
                                        firstAverage,
                                      )}`;
                                return (
                                  <div
                                    key={`assessment-contribution-${summary.classValue}`}
                                    className="grid gap-2 lg:grid-cols-[90px_1fr_130px]"
                                  >
                                    <div className="text-sm font-black text-slate-800">
                                      {summary.classValue}반
                                    </div>
                                    <div
                                      className="group relative h-8 min-w-0 outline-none"
                                      tabIndex={0}
                                      aria-describedby={tooltipId}
                                      title={tooltipText}
                                    >
                                      <div className="h-8 overflow-hidden rounded-lg bg-slate-100">
                                        <div className="flex h-full">
                                          <div
                                            className="h-full shrink-0 bg-amber-400"
                                            style={{
                                              width: `${firstWidth}%`,
                                            }}
                                          />
                                          <div
                                            className="h-full shrink-0 bg-indigo-500"
                                            style={{
                                              width: `${secondWidth}%`,
                                            }}
                                          />
                                        </div>
                                      </div>
                                      <div
                                        id={tooltipId}
                                        role="tooltip"
                                        className="pointer-events-none absolute left-1/2 top-0 z-20 hidden w-max max-w-[90vw] -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded-lg bg-slate-900 px-3 py-2 text-left text-xs font-bold leading-5 text-white shadow-xl group-hover:block group-focus:block sm:max-w-[520px]"
                                      >
                                        <div className="text-[11px] font-black text-slate-300">
                                          {summary.classValue}반 · 산출{" "}
                                          {summary.combinedCount}명
                                        </div>
                                        <div className="mt-1 grid gap-1">
                                          <div>
                                            {scoreStatsFirstContributionLabel}:{" "}
                                            {formatScoreStatWithUnit(
                                              firstAverage,
                                            )}{" "}
                                            /{" "}
                                            {formatPerformanceScore(
                                              scoreStatsFirstContributionMaxScore,
                                            )}
                                            점
                                          </div>
                                          {showScoreStatsSecondContribution && (
                                            <div>
                                              {
                                                scoreStatsSecondContributionLabel
                                              }
                                              :{" "}
                                              {formatScoreStatWithUnit(
                                                secondAverage,
                                              )}{" "}
                                              /{" "}
                                              {formatPerformanceScore(
                                                scoreStatsSecondContributionMaxScore,
                                              )}
                                              점
                                            </div>
                                          )}
                                          <div className="border-t border-white/15 pt-1 font-black">
                                            합산 총점 평균:{" "}
                                            {formatScoreStatWithUnit(
                                              summary.combinedAverage,
                                            )}{" "}
                                            /{" "}
                                            {formatPerformanceScore(
                                              scoreStatsContributionMaxScore,
                                            )}
                                            점
                                          </div>
                                        </div>
                                      </div>
                                    </div>
                                    <div className="text-right text-sm font-black text-slate-900">
                                      {formatScoreStat(summary.combinedAverage)}
                                      <span className="ml-1 text-xs text-slate-400">
                                        /{" "}
                                        {formatPerformanceScore(
                                          scoreStatsContributionMaxScore,
                                        )}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </section>
                      )}

                      <section className="rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <h4 className="text-sm font-black text-slate-900">
                              정규분포 곡선
                            </h4>
                          </div>
                          <div className="shrink-0 text-right text-[11px] font-bold text-slate-500">
                            <div>
                              전체 평균{" "}
                              {formatScoreStat(
                                scoreStats.normalCurve.overall.mean,
                              )}
                            </div>
                            <div>
                              선택 평균{" "}
                              {formatScoreStat(
                                scoreStats.normalCurve.selected.mean,
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="mt-4 rounded-lg border border-slate-100 bg-slate-50 px-3 py-3">
                          {scoreStats.normalCurve.maxDensity > 0 ? (
                            <svg
                              viewBox="0 0 420 180"
                              className="h-48 w-full"
                              role="img"
                              aria-label="전체와 선택 학급의 정규분포 곡선"
                            >
                              <line
                                x1="10"
                                y1="166"
                                x2="410"
                                y2="166"
                                stroke="#cbd5e1"
                                strokeWidth="1"
                              />
                              {[0, 0.5, 1].map((ratio) => (
                                <g key={ratio}>
                                  <line
                                    x1={10 + ratio * 400}
                                    y1="162"
                                    x2={10 + ratio * 400}
                                    y2="170"
                                    stroke="#cbd5e1"
                                    strokeWidth="1"
                                  />
                                  <text
                                    x={10 + ratio * 400}
                                    y="178"
                                    textAnchor="middle"
                                    className="fill-slate-500 text-[10px] font-bold"
                                  >
                                    {formatPerformanceScore(
                                      scoreStats.totalMaxScore * ratio,
                                    )}
                                  </text>
                                </g>
                              ))}
                              <path
                                d={buildNormalCurvePath(
                                  scoreStats.normalCurve.overall,
                                  scoreStats.totalMaxScore,
                                  scoreStats.normalCurve.maxDensity,
                                  420,
                                  180,
                                )}
                                fill="none"
                                stroke="#64748b"
                                strokeWidth="3"
                                strokeLinecap="round"
                              />
                              <path
                                d={buildNormalCurvePath(
                                  scoreStats.normalCurve.selected,
                                  scoreStats.totalMaxScore,
                                  scoreStats.normalCurve.maxDensity,
                                  420,
                                  180,
                                )}
                                fill="none"
                                stroke="#2563eb"
                                strokeWidth="3"
                                strokeLinecap="round"
                              />
                            </svg>
                          ) : (
                            <div className="flex h-48 items-center justify-center text-center text-sm font-bold leading-6 text-slate-400">
                              정규분포 곡선을 그리려면 같은 반에 서로 다른
                              점수의 산출 대상이 2명 이상 필요합니다.
                            </div>
                          )}
                        </div>
                        <div className="mt-3 flex flex-wrap gap-3 text-[11px] font-black">
                          <span className="inline-flex whitespace-nowrap items-center gap-1 text-slate-600">
                            <span className="h-2 w-5 shrink-0 rounded-full bg-slate-500" />
                            전체
                          </span>
                          <span className="inline-flex whitespace-nowrap items-center gap-1 text-blue-700">
                            <span className="h-2 w-5 shrink-0 rounded-full bg-blue-600" />
                            {selectedScoreClassLabel}
                          </span>
                          <span className="whitespace-nowrap text-slate-400">
                            표준편차 전체{" "}
                            {formatScoreStat(
                              scoreStats.normalCurve.overall.standardDeviation,
                            )}{" "}
                            · 선택{" "}
                            {formatScoreStat(
                              scoreStats.normalCurve.selected.standardDeviation,
                            )}
                          </span>
                        </div>
                      </section>

                      {isWrittenExamMode &&
                        writtenExamItemSummaryGroups.length > 0 && (
                          <section className="rounded-xl border border-slate-200 bg-white p-4">
                            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                              <div>
                                <h4 className="text-sm font-black text-slate-900">
                                  문항별 평균 비교
                                </h4>
                              </div>
                              <span className="text-xs font-black text-blue-700">
                                {scoreStatsMode === "all"
                                  ? "전체 문항 기준"
                                  : `${scoreStatsTitle} 기준`}
                              </span>
                            </div>
                            <div className="mt-4 overflow-hidden rounded-lg border border-slate-100">
                              <table className="w-full table-fixed text-left text-xs">
                                <thead className="bg-slate-50 text-[11px] font-black text-slate-500">
                                  <tr>
                                    <th className="px-3 py-2">문항</th>
                                    <th className="w-16 whitespace-nowrap px-3 py-2 text-right">
                                      만점
                                    </th>
                                    <th className="w-20 whitespace-nowrap px-3 py-2 text-right">
                                      전체 평균
                                    </th>
                                    <th className="w-20 whitespace-nowrap px-3 py-2 text-right">
                                      {selectedScoreClassLabel} 평균
                                    </th>
                                    <th className="w-16 whitespace-nowrap px-3 py-2 text-right">
                                      차이
                                    </th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {writtenExamItemSummaryGroups.map((group) => (
                                    <React.Fragment key={group.key}>
                                      <tr className="bg-slate-50/70">
                                        <td
                                          colSpan={5}
                                          className="px-3 py-2 font-black text-slate-800"
                                        >
                                          <span className="whitespace-nowrap">
                                            {group.label}
                                          </span>
                                          <span className="ml-2 text-[11px] font-bold text-slate-500">
                                            {group.items.length}개 문항 · 만점{" "}
                                            {formatPerformanceScore(
                                              group.maxScore,
                                            )}
                                            점
                                          </span>
                                        </td>
                                      </tr>
                                      {group.items.map((item) => (
                                        <tr
                                          key={`${group.key}-${item.name}-${item.index}`}
                                          className="bg-white"
                                        >
                                          <td className="min-w-0 px-3 py-2 font-black text-slate-900">
                                            {item.shortLabel || item.label}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-2 text-right font-bold text-slate-500">
                                            {formatPerformanceScore(
                                              item.maxScore,
                                            )}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-2 text-right font-black text-slate-700">
                                            {formatScoreStat(
                                              item.overall.average,
                                            )}
                                          </td>
                                          <td className="whitespace-nowrap px-3 py-2 text-right font-black text-blue-700">
                                            {formatScoreStat(
                                              item.selected.average,
                                            )}
                                          </td>
                                          <td
                                            className={`whitespace-nowrap px-3 py-2 text-right font-black ${getDifferenceTextClass(
                                              item.difference,
                                            )}`}
                                          >
                                            {formatDifferenceStat(
                                              item.difference,
                                            )}
                                          </td>
                                        </tr>
                                      ))}
                                    </React.Fragment>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </section>
                        )}

                      <section className="rounded-xl border border-slate-200 bg-white">
                        <div className="border-b border-slate-100 px-4 py-3">
                          <h4 className="text-sm font-black text-slate-900">
                            학급별 평균 비교
                          </h4>
                          <p className="mt-1 text-xs font-bold text-slate-500">
                            헤더를 누르면 해당 기준으로 오름차순과 내림차순을
                            전환합니다.
                          </p>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[480px] text-left text-sm">
                            <thead className="bg-slate-50 text-xs font-black text-slate-500">
                              <tr>
                                {renderClassStatsHeader("class", "반")}
                                {renderClassStatsHeader(
                                  "count",
                                  "산출 인원",
                                  "right",
                                )}
                                {renderClassStatsHeader(
                                  "average",
                                  "평균",
                                  "right",
                                )}
                                {renderClassStatsHeader(
                                  "difference",
                                  "전체 평균 대비",
                                  "right",
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {scoreStats.classSummaries.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={4}
                                    className="px-4 py-10 text-center text-sm font-bold text-slate-400"
                                  >
                                    비교할 학급 통계가 없습니다.
                                  </td>
                                </tr>
                              ) : (
                                scoreStats.classSummaries.map((summary) => {
                                  const selected =
                                    normalizeSchoolValue(summary.classValue) ===
                                    normalizeSchoolValue(scoreStatsClassFilter);
                                  return (
                                    <tr
                                      key={summary.classValue}
                                      className={
                                        selected ? "bg-blue-50/50" : ""
                                      }
                                    >
                                      <td className="whitespace-nowrap px-3 py-3">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setScoreStatsClassFilter(
                                              summary.classValue,
                                            )
                                          }
                                          className="font-black text-slate-900 transition hover:text-blue-700"
                                        >
                                          {summary.classValue}반
                                        </button>
                                        {selected && (
                                          <span className="ml-2 rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-black text-white">
                                            선택
                                          </span>
                                        )}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-700">
                                        {summary.count}명
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-3 text-right font-black text-slate-900">
                                        {formatScoreStat(summary.average)}
                                      </td>
                                      <td
                                        className={`whitespace-nowrap px-3 py-3 text-right font-black ${getDifferenceTextClass(
                                          summary.difference,
                                        )}`}
                                      >
                                        {formatDifferenceStat(
                                          summary.difference,
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                      </section>

                      {showScoreStatsItemDetail && (
                        <section className="rounded-xl border border-slate-200 bg-white">
                          <div className="border-b border-slate-100 px-4 py-3">
                            <h4 className="text-sm font-black text-slate-900">
                              {isWrittenExamMode
                                ? "문항별 평균 비교 상세"
                                : "평가 요소별 평균 비교"}
                            </h4>
                            <p className="mt-1 text-xs font-bold text-slate-500">
                              {isWrittenExamMode
                                ? "각 하위 문항은 해당 문항 점수가 입력된 학생만 평균에 포함합니다."
                                : "각 평가 요소는 해당 요소 점수가 입력된 학생만 평균에 포함합니다."}
                            </p>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full min-w-[600px] text-left text-sm">
                              <thead className="bg-slate-50 text-xs font-black text-slate-500">
                                <tr>
                                  <th className="px-3 py-3">
                                    {isWrittenExamMode ? "문항" : "평가 요소"}
                                  </th>
                                  <th className="px-3 py-3 text-right">만점</th>
                                  <th className="px-3 py-3 text-right">
                                    전체 평균
                                  </th>
                                  <th className="px-3 py-3 text-right">
                                    {selectedScoreClassLabel} 평균
                                  </th>
                                  <th className="px-3 py-3 text-right">
                                    전체 대비
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {scoreStats.itemSummaries.length === 0 ? (
                                  <tr>
                                    <td
                                      colSpan={5}
                                      className="px-4 py-10 text-center text-sm font-bold text-slate-400"
                                    >
                                      {isWrittenExamMode
                                        ? "문항 정보가 없습니다."
                                        : "평가 요소 정보가 없습니다."}
                                    </td>
                                  </tr>
                                ) : (
                                  scoreStats.itemSummaries.map((item) => (
                                    <tr key={`${item.name}-${item.index}`}>
                                      <td className="px-3 py-3">
                                        {isWrittenExamMode ? (
                                          <div className="flex flex-wrap items-center gap-2">
                                            {item.groupLabel && (
                                              <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-black text-blue-700">
                                                {item.groupLabel}
                                              </span>
                                            )}
                                            <span
                                              className="max-w-[220px] truncate font-black text-slate-900"
                                              title={
                                                item.fullLabel || item.name
                                              }
                                            >
                                              {item.shortLabel || item.label}
                                            </span>
                                          </div>
                                        ) : (
                                          <div
                                            className="max-w-[280px] truncate font-black text-slate-900"
                                            title={item.name}
                                          >
                                            {item.label}
                                          </div>
                                        )}
                                        <div className="mt-1 text-[11px] font-bold text-slate-400">
                                          전체 {item.overall.count}명 · 선택{" "}
                                          {item.selected.count}명 산출
                                        </div>
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-700">
                                        {formatPerformanceScore(item.maxScore)}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-700">
                                        {formatScoreStat(item.overall.average)}
                                      </td>
                                      <td className="whitespace-nowrap px-3 py-3 text-right font-black text-blue-700">
                                        {formatScoreStat(item.selected.average)}
                                      </td>
                                      <td
                                        className={`whitespace-nowrap px-3 py-3 text-right font-black ${getDifferenceTextClass(
                                          item.difference,
                                        )}`}
                                      >
                                        {formatDifferenceStat(item.difference)}
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        </section>
                      )}

                      <section className="rounded-xl border border-slate-200 bg-white p-4">
                        <div>
                          <h4 className="text-sm font-black text-slate-900">
                            총점 점수 구간별 분포
                          </h4>
                          <p className="mt-1 text-xs font-bold text-slate-500">
                            전체와 {selectedScoreClassLabel}의 점수 구간별 학생
                            수를 비교합니다.
                          </p>
                        </div>
                        <div className="mt-4 space-y-4">
                          {scoreStats.distribution.map((bucket) => {
                            const overallWidth =
                              (bucket.overallCount /
                                scoreStats.maxDistributionCount) *
                              100;
                            const selectedWidth =
                              (bucket.selectedCount /
                                scoreStats.maxDistributionCount) *
                              100;
                            return (
                              <div
                                key={bucket.label}
                                className="grid gap-2 md:grid-cols-[90px_1fr]"
                              >
                                <div className="text-xs font-black text-slate-600">
                                  {formatScoreDistributionBucketLabel(
                                    bucket,
                                    scoreStats.totalMaxScore,
                                  )}
                                </div>
                                <div className="space-y-1.5">
                                  <div className="grid grid-cols-[64px_1fr_48px] items-center gap-2">
                                    <span className="text-[11px] font-black text-slate-500">
                                      전체
                                    </span>
                                    <div className="h-4 rounded-full bg-slate-100">
                                      <div
                                        className="h-4 rounded-full bg-slate-500"
                                        style={{ width: `${overallWidth}%` }}
                                      />
                                    </div>
                                    <span className="text-right text-[11px] font-black text-slate-600">
                                      {bucket.overallCount}명
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-[64px_1fr_48px] items-center gap-2">
                                    <span className="text-[11px] font-black text-blue-700">
                                      선택
                                    </span>
                                    <div className="h-4 rounded-full bg-blue-50">
                                      <div
                                        className="h-4 rounded-full bg-blue-600"
                                        style={{ width: `${selectedWidth}%` }}
                                      />
                                    </div>
                                    <span className="text-right text-[11px] font-black text-blue-700">
                                      {bucket.selectedCount}명
                                    </span>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end border-t border-slate-200 px-5 py-4">
              <button
                type="button"
                onClick={() => setScoreStatsModalOpen(false)}
                className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 transition hover:bg-slate-50"
              >
                닫기
              </button>
            </div>
          </section>
        </div>
      )}

      {objectionModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4 py-6">
          <section
            ref={objectionDialogRef}
            tabIndex={-1}
            onKeyDown={handleObjectionDialogKeyDown}
            role="dialog"
            aria-modal="true"
            aria-labelledby="performance-score-objections-title"
            className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <h3
                  id="performance-score-objections-title"
                  className="text-lg font-black text-slate-900"
                >
                  {managerCopy.objectionsTitle}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <RefreshButton
                  onClick={refreshObjectionRequests}
                  loading={objectionsLoading || answerSheetRequestsLoading}
                  disabled={objectionRequestsBusy}
                  label="이의 목록 새로고침"
                />
                <button
                  type="button"
                  onClick={closeObjectionModal}
                  disabled={objectionRequestsBusy}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50"
                  aria-label="이의 목록 창 닫기"
                >
                  <i className="fas fa-times" aria-hidden="true"></i>
                </button>
              </div>
            </div>

            <div className="overflow-y-auto px-5 py-4">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  {
                    label: "전체 이의",
                    value: objectionSummary.total,
                    className: "bg-slate-50 text-slate-900",
                  },
                  {
                    label: "처리 대기",
                    value: objectionSummary.pending,
                    className: "bg-amber-50 text-amber-800",
                  },
                  {
                    label: "수용",
                    value: objectionSummary.accepted,
                    className: "bg-emerald-50 text-emerald-800",
                  },
                  {
                    label: "반려",
                    value: objectionSummary.rejected,
                    className: "bg-rose-50 text-rose-800",
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className={`rounded-lg px-4 py-3 ${item.className}`}
                  >
                    <div className="text-xs font-black opacity-80">
                      {item.label}
                    </div>
                    <div className="mt-1 text-2xl font-black">
                      {objectionsLoaded ? `${item.value}건` : "—"}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
                {objectionsLoading ? (
                  <InlineLoading
                    message={managerCopy.objectionsLoadingMessage}
                  />
                ) : objectionsLoaded && objections.length === 0 ? (
                  <div className="bg-slate-50 px-4 py-12 text-center text-sm font-bold text-slate-400">
                    {managerCopy.objectionsEmptyMessage}
                  </div>
                ) : !objectionsLoaded ? (
                  <div
                    role="status"
                    className="bg-slate-50 px-4 py-12 text-center text-sm font-bold text-slate-600"
                  >
                    이의 목록을 불러오지 못했습니다. {objectionsError}
                  </div>
                ) : (
                  <table className="w-full min-w-[1070px] table-fixed text-left text-sm">
                    <colgroup>
                      <col className="w-[150px]" />
                      <col className="w-[210px]" />
                      <col className="w-[130px]" />
                      <col className="w-[280px]" />
                      <col className="w-[110px]" />
                      <col className="w-[190px]" />
                    </colgroup>
                    <thead className="bg-slate-50 text-xs font-black text-slate-500">
                      <tr>
                        <th className="px-4 py-3">학생</th>
                        <th className="px-4 py-3">
                          {managerCopy.objectionItemHeader}
                        </th>
                        <th className="px-4 py-3">해당 점수</th>
                        <th className="px-4 py-3">이의 제기 사유</th>
                        <th className="px-4 py-3">시간</th>
                        <th className="px-4 py-3 text-center">상태/처리</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {objections.map((objection) => {
                        const statusMeta = getObjectionStatusMeta(
                          objection.status,
                        );
                        const reviewingStatus =
                          objectionReviewingAction?.id === objection.id
                            ? objectionReviewingAction.status
                            : null;
                        return (
                          <tr
                            key={objection.id}
                            className={statusMeta.rowClass}
                          >
                            <td className="px-4 py-4 align-top">
                              <div className="font-black text-slate-900">
                                {objection.studentName}
                              </div>
                              <div className="mt-1 text-xs font-bold text-slate-500">
                                {objection.grade || "-"}학년{" "}
                                {objection.class || "-"}반{" "}
                                {objection.number || "-"}번
                              </div>
                            </td>
                            <td className="px-4 py-4 align-top">
                              <div className="font-black text-slate-900">
                                {objection.scoreTitle}
                              </div>
                              <div className="mt-1 text-xs font-bold text-slate-500">
                                {objection.subject || "과목 정보 없음"}
                              </div>
                            </td>
                            <td className="px-4 py-4 align-top">
                              <div className="font-black text-blue-700">
                                {objection.scoreLabel}
                              </div>
                              {objection.targetDetails && (
                                <div className="mt-1 whitespace-pre-wrap break-keep text-xs font-bold leading-5 text-blue-800">
                                  대상: {objection.targetDetails}
                                </div>
                              )}
                              {objection.status === "accepted" &&
                                objection.changedScoreLabel && (
                                  <div className="mt-1 text-xs font-bold text-emerald-700">
                                    변경 후 {objection.changedScoreLabel}
                                  </div>
                                )}
                            </td>
                            <td className="px-4 py-4 align-top">
                              {objection.answerSheetRequested && (
                                <span className="mb-2 inline-flex rounded-full bg-blue-50 px-2.5 py-1 text-xs font-black text-blue-700">
                                  답안지 확인 요청
                                </span>
                              )}
                              <p className="whitespace-pre-wrap break-words font-semibold leading-6 text-slate-700">
                                {objection.reason || "사유 없음"}
                              </p>
                              {objection.reviewMemo && (
                                <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-bold leading-5 text-slate-500">
                                  처리 메모: {objection.reviewMemo}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-4 align-top text-xs font-bold leading-5 text-slate-500">
                              <div>
                                요청{" "}
                                {formatObjectionTime(objection.requestedAt)}
                              </div>
                              {objection.status !== "pending" && (
                                <div className="mt-1">
                                  처리{" "}
                                  {formatObjectionTime(objection.reviewedAt)}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-4 align-top">
                              {objection.status === "pending" ? (
                                <div className="flex justify-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleReviewObjection(
                                        objection,
                                        "rejected",
                                      )
                                    }
                                    disabled={objectionRequestsBusy}
                                    className="inline-flex h-8 min-w-[44px] items-center justify-center whitespace-nowrap rounded-lg border border-rose-200 bg-white px-2.5 text-xs font-black text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    {reviewingStatus === "rejected"
                                      ? "반려 처리 중"
                                      : "반려"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleReviewObjection(
                                        objection,
                                        "accepted",
                                      )
                                    }
                                    disabled={objectionRequestsBusy}
                                    className="inline-flex h-8 min-w-[44px] items-center justify-center whitespace-nowrap rounded-lg bg-blue-600 px-2.5 text-xs font-black text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                                  >
                                    {reviewingStatus === "accepted"
                                      ? "수용 처리 중"
                                      : "수용"}
                                  </button>
                                </div>
                              ) : (
                                <div className="flex justify-center">
                                  <span
                                    className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-black ${statusMeta.badgeClass}`}
                                  >
                                    {statusMeta.label}
                                  </span>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
              <details
                className="mt-5 rounded-xl border border-slate-200 p-4"
                open={legacyAnswerSheetRequestsOpen}
                onToggle={(event) =>
                  setLegacyAnswerSheetRequestsOpen(event.currentTarget.open)
                }
              >
                <summary className="cursor-pointer rounded text-sm font-black text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600">
                  이전 답안지 확인 요청
                  <span className="ml-2 text-xs font-bold text-slate-500">
                    {answerSheetRequestsLoading
                      ? "불러오는 중"
                      : answerSheetRequestsLoaded
                        ? `전체 ${answerSheetRequestSummary.total}건 · 대기 ${answerSheetRequestSummary.pending}건 · 확인 완료 ${answerSheetRequestSummary.reviewed}건`
                        : "조회 실패"}
                  </span>
                </summary>
                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
                  {answerSheetRequestsLoading ? (
                    <InlineLoading message="답안지 확인 요청을 불러오는 중입니다." />
                  ) : answerSheetRequestsLoaded &&
                    answerSheetRequests.length === 0 ? (
                    <div className="bg-slate-50 px-4 py-12 text-center text-sm font-bold text-slate-400">
                      이전 답안지 확인 요청이 없습니다.
                    </div>
                  ) : !answerSheetRequestsLoaded ? (
                    <div
                      role="status"
                      className="bg-slate-50 px-4 py-12 text-center text-sm font-bold text-slate-600"
                    >
                      이전 답안지 확인 요청을 불러오지 못했습니다.{" "}
                      {answerSheetRequestsError}
                    </div>
                  ) : (
                    <table className="w-full min-w-[960px] table-fixed text-left text-sm">
                      <colgroup>
                        <col className="w-[150px]" />
                        <col className="w-[220px]" />
                        <col className="w-[120px]" />
                        <col className="w-[330px]" />
                        <col className="w-[110px]" />
                        <col className="w-[140px]" />
                      </colgroup>
                      <thead className="bg-slate-50 text-xs font-black text-slate-500">
                        <tr>
                          <th className="px-4 py-3">학생</th>
                          <th className="px-4 py-3">
                            {managerCopy.answerSheetItemHeader}
                          </th>
                          <th className="px-4 py-3">해당 점수</th>
                          <th className="px-4 py-3">확인 요청 사유</th>
                          <th className="px-4 py-3">요청 시간</th>
                          <th className="px-4 py-3 text-center">상태/처리</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {answerSheetRequests.map((item) => (
                          <tr key={item.id}>
                            <td className="px-4 py-4 align-top">
                              <div className="font-black text-slate-900">
                                {item.studentName}
                              </div>
                              <div className="mt-1 text-xs font-bold text-slate-500">
                                {item.grade || "-"}학년 {item.class || "-"}반{" "}
                                {item.number || "-"}번
                              </div>
                            </td>
                            <td className="px-4 py-4 align-top">
                              <div className="font-black text-slate-900">
                                {item.scoreTitle}
                              </div>
                              <div className="mt-1 text-xs font-bold text-slate-500">
                                {item.subject || "과목 정보 없음"}
                              </div>
                            </td>
                            <td className="px-4 py-4 align-top">
                              <div className="font-black text-blue-700">
                                {item.scoreLabel || "-"}
                              </div>
                              {item.targetDetails && (
                                <div className="mt-1 whitespace-pre-wrap break-keep text-xs font-bold leading-5 text-blue-800">
                                  대상: {item.targetDetails}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-4 align-top">
                              <p className="whitespace-pre-wrap break-words font-semibold leading-6 text-slate-700">
                                {item.reason || "사유 없음"}
                              </p>
                              {item.reviewMemo && (
                                <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs font-bold leading-5 text-slate-500">
                                  처리 메모: {item.reviewMemo}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-4 align-top text-xs font-bold leading-5 text-slate-500">
                              {formatObjectionTime(item.requestedAt)}
                            </td>
                            <td className="px-4 py-4 align-top text-center">
                              {item.status === "pending" ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void markAnswerSheetRequestReviewed(item)
                                  }
                                  disabled={objectionRequestsBusy}
                                  className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-lg bg-blue-600 px-3 text-xs font-black text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                                >
                                  {answerSheetRequestReviewingId === item.id
                                    ? "처리 중"
                                    : "확인 완료"}
                                </button>
                              ) : (
                                <span className="inline-flex whitespace-nowrap rounded-full bg-emerald-50 px-3 py-1 text-xs font-black text-emerald-700">
                                  확인 완료
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </details>
            </div>

            <div className="flex justify-end border-t border-slate-200 px-5 py-4">
              <button
                type="button"
                onClick={closeObjectionModal}
                disabled={objectionRequestsBusy}
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 transition hover:bg-slate-50"
              >
                닫기
              </button>
            </div>
          </section>
        </div>
      )}

      {signatureStatusModalEnabled && classSheetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4 py-6">
          <section
            role="dialog"
            aria-modal="true"
            aria-label={classSheetModalTitle}
            className={`score-class-sheet--compact ${isWrittenExamMode ? "score-class-sheet--written " : ""}flex max-h-[calc(100vh-2rem)] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl`}
          >
            {classSheetPreviewLoading && <LoadingOverlay />}
            <div className="score-class-sheet-header flex flex-col gap-3 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  {classSheetModalTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setClassSheetModalOpen(false)}
                disabled={classSheetPreviewLoading || exportingClassSheet}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                aria-label={`${classSheetModalTitle} 창 닫기`}
              >
                <i className="fas fa-times" aria-hidden="true"></i>
              </button>
            </div>

            <div className="score-class-sheet-body min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <div className="score-class-sheet-filters grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_110px_110px_auto] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_130px_130px_auto]">
                <div className="score-class-sheet-filter-fields">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-black text-slate-500">
                      {isWrittenExamMode ? "서답형" : "1차"}
                    </span>
                    <select
                      aria-label={classSheetFirstRosterLabel}
                      value={classSheetFirstRosterId}
                      onChange={(event) =>
                        setClassSheetFirstRosterId(event.target.value)
                      }
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                    >
                      {classSheetFirstRosterOptions.length === 0 ? (
                        <option value="">
                          {isWrittenExamMode
                            ? "서답형 점수표 없음"
                            : "1차 점수표 없음"}
                        </option>
                      ) : (
                        classSheetFirstRosterOptions.map((roster) => (
                          <option key={roster.id} value={roster.id}>
                            {roster.title}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-black text-slate-500">
                      {isWrittenExamMode ? "논술형" : "2차"}
                    </span>
                    <select
                      aria-label={classSheetSecondRosterLabel}
                      value={classSheetSecondRosterId}
                      onChange={(event) =>
                        setClassSheetSecondRosterId(event.target.value)
                      }
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                    >
                      {classSheetSecondRosterOptions.length === 0 ? (
                        <option value="">
                          {isWrittenExamMode
                            ? "논술형 점수표 없음"
                            : "2차 점수표 없음"}
                        </option>
                      ) : (
                        classSheetSecondRosterOptions.map((roster) => (
                          <option key={roster.id} value={roster.id}>
                            {roster.title}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-black text-slate-500">
                      학년
                    </span>
                    <select
                      value={classSheetGradeFilter}
                      onChange={(event) =>
                        setClassSheetGradeFilter(event.target.value)
                      }
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                    >
                      {(classSheetGradeOptions.length
                        ? classSheetGradeOptions
                        : DEFAULT_GRADE_OPTIONS
                      ).map((grade) => (
                        <option key={grade} value={grade}>
                          {grade}학년
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-black text-slate-500">
                      반
                    </span>
                    <select
                      value={classSheetClassFilter}
                      onChange={(event) =>
                        setClassSheetClassFilter(event.target.value)
                      }
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                    >
                      {classSheetClassOptions.length === 0 ? (
                        <option value="">반 없음</option>
                      ) : (
                        classSheetClassOptions.map((classValue) => (
                          <option key={classValue} value={classValue}>
                            {classValue}반
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => void refreshClassSheetPreview()}
                    aria-label={
                      classSheetPreviewLoading ? "조회 중" : "현황 조회"
                    }
                    disabled={
                      classSheetPreviewLoading ||
                      exportingClassSheet ||
                      !classSheetClassFilter
                    }
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-black text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 lg:w-auto"
                  >
                    <i
                      className={`fas fa-search text-xs ${classSheetPreviewLoading ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    ></i>
                    {classSheetPreviewLoading
                      ? "조회 중"
                      : isWrittenExamMode
                        ? "현황 조회"
                        : "조회"}
                  </button>
                </div>
              </div>

              {classSheetPreviewReady ? (
                <div
                  className={`score-class-sheet-results mt-4 ${isWrittenExamMode ? "space-y-4" : ""}`}
                >
                  <div
                    className={`score-class-sheet-summary grid gap-2 sm:grid-cols-2 ${
                      isWrittenExamMode ? "lg:grid-cols-6" : "lg:grid-cols-5"
                    }`}
                  >
                    {[
                      {
                        label: "학급 인원",
                        compactLabel: "인원",
                        value: `${classSheetStatusSummary.totalCount}명`,
                        tone: "bg-slate-50 text-slate-700",
                      },
                      {
                        label: classSheetFirstScoreLabel,
                        compactLabel: isWrittenExamMode ? "서답" : "1차",
                        value: `${classSheetStatusSummary.firstScoredCount}명`,
                        tone: "bg-blue-50 text-blue-700",
                      },
                      {
                        label: classSheetSecondScoreLabel,
                        compactLabel: isWrittenExamMode ? "논술" : "2차",
                        value: `${classSheetStatusSummary.secondScoredCount}명`,
                        tone: "bg-blue-50 text-blue-700",
                      },
                      isWrittenExamMode
                        ? {
                            label: "논술형만 서명",
                            compactLabel: "논술서명",
                            value: `${classSheetStatusSummary.secondOnlySignedCount}명`,
                            tone: "bg-amber-50 text-amber-700",
                          }
                        : null,
                      {
                        label: "서명 완료",
                        compactLabel: "완료",
                        value: `${classSheetStatusSummary.signedCount}명`,
                        tone: "bg-emerald-50 text-emerald-700",
                      },
                      {
                        label: "서명 미완료",
                        compactLabel: "미완료",
                        value: `${classSheetStatusSummary.unsignedCount}명`,
                        tone: "bg-rose-50 text-rose-700",
                      },
                    ]
                      .filter(
                        (
                          item,
                        ): item is {
                          label: string;
                          compactLabel: string;
                          value: string;
                          tone: string;
                        } => Boolean(item),
                      )
                      .map((item) => (
                        <div
                          key={item.label}
                          role="group"
                          aria-label={`${item.label} ${item.value}`}
                          className={`rounded-lg px-3 py-3 ${item.tone}`}
                        >
                          <div
                            className="text-[11px] font-black"
                            aria-hidden="true"
                          >
                            <span className="score-class-sheet-label-full">
                              {item.label}
                            </span>
                            <span className="score-class-sheet-label-compact">
                              {item.compactLabel}
                            </span>
                          </div>
                          <div
                            className="mt-1 text-lg font-black"
                            aria-hidden="true"
                          >
                            <span className="score-class-sheet-label-full">
                              {item.value}
                            </span>
                            <span className="score-class-sheet-label-compact">
                              {item.value.replace(/명$/, "")}
                            </span>
                          </div>
                        </div>
                      ))}
                  </div>

                  <div
                    className="score-class-sheet-table max-h-[min(46vh,520px)] overflow-auto rounded-xl border border-slate-200"
                    tabIndex={0}
                    aria-label="학생별 점수와 서명 현황"
                  >
                    <table className="w-full table-fixed text-left text-sm">
                      <colgroup>
                        <col className="w-[10%]" />
                        <col className="w-[7%]" />
                        <col className="w-[14%]" />
                        <col className="w-[10%]" />
                        <col className="w-[10%]" />
                        <col className="w-[8%]" />
                        <col className="w-[1%]" />
                        <col className="w-[40%]" />
                      </colgroup>
                      <thead className="sticky top-0 z-10 bg-slate-50 text-xs font-black text-slate-500">
                        <tr>
                          <th className="px-3 py-3 text-center">상태</th>
                          <th className="px-3 py-3 text-center">번호</th>
                          <th className="px-3 py-3">이름</th>
                          <th className="px-3 py-3 text-right">
                            {classSheetFirstScoreLabel}
                          </th>
                          <th className="px-3 py-3 text-right">
                            {classSheetSecondScoreLabel}
                          </th>
                          <th className="px-3 py-3 text-right">합계</th>
                          <th aria-hidden="true"></th>
                          <th className="px-3 py-3 text-center">서명 현황</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {classSheetPreviewStudents.length === 0 ? (
                          <tr>
                            <td
                              colSpan={8}
                              className="px-4 py-10 text-center text-sm font-bold text-slate-400"
                            >
                              {classSheetEmptyScoreMessage}
                            </td>
                          </tr>
                        ) : (
                          classSheetPreviewStudents.map((student) => {
                            const academicStatusLabel =
                              getClassSheetAcademicStatusLabel(student);
                            const transferredStudent =
                              isClassSheetTransferredStudent(student);
                            const firstScore = getClassSheetScoreNumber(
                              student.firstRecord,
                            );
                            const secondScore = getClassSheetScoreNumber(
                              student.secondRecord,
                            );
                            const totalScore =
                              firstScore !== null || secondScore !== null
                                ? roundScore(
                                    (firstScore ?? 0) + (secondScore ?? 0),
                                  )
                                : null;
                            const signatureRecord = getConfirmedSignatureRecord(
                              student,
                              classSheetSignatureRequirements,
                            );
                            const signatureDisplayRecord = signatureRecord;
                            const signatureImage =
                              signatureDisplayRecord?.signatureImage ||
                              signatureDisplayRecord?.confirmation
                                ?.signatureImage ||
                              "";
                            const signatureSubmittedAtValue =
                              getSignatureSubmittedAtValue(
                                signatureDisplayRecord,
                              );
                            const signatureSubmittedAtMillis =
                              getTimestampMillis(signatureSubmittedAtValue);
                            const signatureSubmittedAtLabel =
                              formatClassSheetSignatureSubmittedAt(
                                signatureSubmittedAtValue,
                              );
                            const firstRecordSigned = Boolean(
                              student.firstRecord?.signatureImage ||
                              student.firstRecord?.confirmation?.signatureImage,
                            );
                            const secondRecordSigned = Boolean(
                              student.secondRecord?.signatureImage ||
                              student.secondRecord?.confirmation
                                ?.signatureImage,
                            );
                            const studentKey = getClassSheetStudentKey(student);
                            const missingLabels = [
                              !transferredStudent &&
                              classSheetSignatureRequirements.requireFirst &&
                              !student.firstRecord
                                ? classSheetFirstScoreLabel
                                : "",
                              !transferredStudent &&
                              classSheetSignatureRequirements.requireSecond &&
                              !student.secondRecord
                                ? classSheetSecondScoreLabel
                                : "",
                            ].filter(Boolean);
                            const missingSignatureLabels =
                              isWrittenExamMode && !missingLabels.length
                                ? [
                                    classSheetSignatureRequirements.requireFirst &&
                                    !firstRecordSigned
                                      ? "서답형"
                                      : "",
                                    classSheetSignatureRequirements.requireSecond &&
                                    !secondRecordSigned
                                      ? "논술형"
                                      : "",
                                  ].filter(Boolean)
                                : [];
                            const statusLabel = transferredStudent
                              ? academicStatusLabel
                              : missingLabels.length
                                ? "점수 누락"
                                : signatureRecord
                                  ? "확인 완료"
                                  : missingSignatureLabels.length === 1
                                    ? `${missingSignatureLabels[0]} 필요`
                                    : "서명 필요";
                            const statusClass = transferredStudent
                              ? "bg-rose-50 text-rose-700"
                              : missingLabels.length
                                ? "bg-amber-50 text-amber-700"
                                : signatureRecord
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-rose-50 text-rose-700";
                            return (
                              <tr key={studentKey}>
                                <td className="whitespace-nowrap px-3 py-3 text-center">
                                  <span
                                    className={`inline-flex min-w-[4.25rem] items-center justify-center whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-black ${statusClass}`}
                                  >
                                    {statusLabel}
                                  </span>
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-center font-bold text-slate-600">
                                  {student.number}번
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 font-black text-slate-900">
                                  {student.studentName || "(이름 없음)"}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-700">
                                  {transferredStudent && firstScore === null ? (
                                    <span className="font-black text-rose-600">
                                      {academicStatusLabel}
                                    </span>
                                  ) : (
                                    <>
                                      {firstScore === null
                                        ? "-"
                                        : formatPerformanceScore(firstScore)}
                                      <span className="ml-1 text-slate-400">
                                        /{" "}
                                        {formatPerformanceScore(
                                          summaryExportRosters.firstRoster
                                            ?.totalMaxScore,
                                        )}
                                      </span>
                                    </>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-700">
                                  {transferredStudent &&
                                  secondScore === null ? (
                                    <span className="font-black text-rose-600">
                                      {academicStatusLabel}
                                    </span>
                                  ) : (
                                    <>
                                      {secondScore === null
                                        ? "-"
                                        : formatPerformanceScore(secondScore)}
                                      <span className="ml-1 text-slate-400">
                                        /{" "}
                                        {formatPerformanceScore(
                                          summaryExportRosters.secondRoster
                                            ?.totalMaxScore,
                                        )}
                                      </span>
                                    </>
                                  )}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-right font-black text-blue-700">
                                  {transferredStudent &&
                                  !isWrittenExamMode &&
                                  totalScore === null
                                    ? ""
                                    : totalScore === null
                                      ? "-"
                                      : formatPerformanceScore(totalScore)}
                                </td>
                                <td aria-hidden="true"></td>
                                <td className="px-3 py-3 text-center">
                                  {transferredStudent &&
                                  !isWrittenExamMode ? null : signatureDisplayRecord &&
                                    signatureImage ? (
                                    <div className="score-class-sheet-signature mx-auto flex max-w-full flex-wrap items-center justify-center gap-2">
                                      <div className="flex h-8 w-20 shrink-0 items-center justify-center overflow-hidden rounded-md border border-blue-100 bg-blue-50 px-1.5">
                                        <img
                                          src={signatureImage}
                                          alt={`${student.studentName} 서명`}
                                          className="max-h-6 max-w-full object-contain"
                                        />
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void rejectClassSheetSignature(
                                            student,
                                          )
                                        }
                                        disabled={
                                          rejectingSignatureKey === studentKey
                                        }
                                        className="inline-flex h-7 shrink-0 items-center justify-center whitespace-nowrap rounded-md border border-rose-200 bg-white px-2 text-[11px] font-black text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                                      >
                                        {rejectingSignatureKey === studentKey
                                          ? "반려 중..."
                                          : "반려"}
                                      </button>
                                      {signatureSubmittedAtLabel ? (
                                        <time
                                          dateTime={new Date(
                                            signatureSubmittedAtMillis,
                                          ).toISOString()}
                                          title={`서명 제출 일시 ${signatureSubmittedAtLabel}`}
                                          className="shrink-0 whitespace-nowrap text-[11px] font-bold leading-4 text-slate-500"
                                        >
                                          {signatureSubmittedAtLabel}
                                        </time>
                                      ) : (
                                        <span className="shrink-0 whitespace-nowrap text-[11px] font-bold leading-4 text-slate-400">
                                          일시 없음
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="mx-auto w-fit text-center text-xs font-bold leading-5 text-slate-500">
                                      {transferredStudent
                                        ? `${academicStatusLabel} 학생`
                                        : missingLabels.length
                                          ? `${missingLabels.join(", ")} 없음`
                                          : "학생 점수 확인 서명 전"}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-sm font-bold text-slate-400">
                  {classSheetLookupDescription}
                </div>
              )}
            </div>

            <div className="score-class-sheet-footer flex flex-col gap-3 border-t border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-end">
              {isWrittenExamMode && (
                <button
                  type="button"
                  onClick={() => setClassSheetModalOpen(false)}
                  disabled={classSheetPreviewLoading || exportingClassSheet}
                  className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  닫기
                </button>
              )}
              {classSheetEnabled && (
                <button
                  type="button"
                  onClick={() => void downloadClassSummarySheet()}
                  aria-label={
                    exportingClassSheet ? "생성 중" : "일람표 다운로드"
                  }
                  disabled={
                    classSheetPreviewLoading ||
                    exportingClassSheet ||
                    !classSheetClassFilter
                  }
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-black text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  <i
                    className={`fas fa-file-excel text-xs ${exportingClassSheet ? "animate-pulse" : ""}`}
                    aria-hidden="true"
                  ></i>
                  {exportingClassSheet ? "생성 중" : "다운로드"}
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {parsed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4 py-6">
          <section
            ref={uploadPreviewDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="score-upload-preview-title"
            aria-busy={saving}
            onKeyDown={(event) => handleScoreUploadDialogKeyDown(event, true)}
            className="flex max-h-[92vh] w-full max-w-7xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
          >
            <div className="flex flex-col gap-4 border-b border-slate-200 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="min-w-0">
                <h3
                  id="score-upload-preview-title"
                  className="text-lg font-black text-slate-900"
                >
                  업로드 미리보기
                </h3>
                <p className="mt-1 break-keep text-base font-black text-slate-800">
                  {title.trim() || "평가명을 입력해 주세요."}
                </p>
                <p className="mt-1 max-h-16 overflow-y-auto text-xs font-semibold leading-5 text-slate-500">
                  {previewStudentScope.join(" · ")}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-700">
                  총 {parsedSummary.rowCount}명
                </span>
                <span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-black text-emerald-700">
                  연결 {parsedSummary.matchedCount}명
                </span>
                <span className="rounded-full bg-blue-50 px-3 py-1.5 text-xs font-black text-blue-700">
                  점수 입력 {parsedSummary.scoredCount}명
                </span>
                {parsedSummary.blankScoreCount > 0 && (
                  <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-600">
                    {isWrittenExamMode ? "점수 미입력" : "점수 빈칸"}{" "}
                    {parsedSummary.blankScoreCount}명
                    {isWrittenExamMode && " · 저장 제외"}
                  </span>
                )}
                {parsedSummary.warningCount > 0 && (
                  <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-black text-amber-700">
                    확인 {parsedSummary.warningCount}명
                  </span>
                )}
                {parsedSummary.unmatchedCount > 0 && (
                  <span className="rounded-full bg-rose-50 px-3 py-1.5 text-xs font-black text-rose-700">
                    미연결 {parsedSummary.unmatchedCount}명
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => closeScoreUploadDialog(true)}
                  disabled={saving}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="미리보기 닫기"
                >
                  <i className="fas fa-times" aria-hidden="true"></i>
                </button>
              </div>
            </div>

            <div className="overflow-y-auto px-5 py-4">
              {isWrittenExamMode && parsedSummary.blankScoreCount > 0 && (
                <p className="mb-3 text-sm font-semibold leading-5 text-slate-600">
                  점수가 입력되지 않은 {parsedSummary.blankScoreCount}명은
                  저장에서 제외됩니다. 0점은 입력된 점수로 저장됩니다.
                </p>
              )}
              <div
                className={`grid gap-3 ${isSinglePerformanceUpload ? "lg:grid-cols-[minmax(0,1fr)_100px_140px]" : "lg:grid-cols-[minmax(0,1fr)_180px]"}`}
              >
                <label className="block">
                  <span className="text-xs font-black text-slate-600">
                    평가명
                  </span>
                  <input
                    lang="ko"
                    type="text"
                    aria-label="평가명"
                    value={title}
                    required
                    readOnly={
                      parsed.format === "neis" && parsed.items.length > 1
                    }
                    disabled={saving}
                    onChange={(event) => setTitle(event.target.value)}
                    aria-invalid={!title.trim()}
                    aria-describedby={
                      !title.trim() ? "score-upload-title-required" : undefined
                    }
                    className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3 text-sm font-bold text-slate-800 outline-none focus:border-blue-500 disabled:bg-slate-100"
                  />
                  {!title.trim() && (
                    <span
                      id="score-upload-title-required"
                      className="mt-1 block text-xs font-semibold text-rose-600"
                    >
                      파일에서 평가명을 찾지 못했습니다. 평가명을 입력해 주세요.
                    </span>
                  )}
                </label>
                <label className="block">
                  <span className="text-xs font-black text-slate-600">
                    과목
                  </span>
                  <input
                    lang="ko"
                    type="text"
                    value={isWrittenExamMode ? subject : "역사"}
                    readOnly={!isWrittenExamMode}
                    disabled={saving}
                    onChange={(event) => setSubject(event.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-slate-300 px-3 text-sm font-bold text-slate-800 outline-none focus:border-blue-500 read-only:bg-slate-50 disabled:bg-slate-100"
                  />
                </label>
                {isSinglePerformanceUpload && (
                  <label className="block">
                    <span className="text-xs font-black text-slate-600">
                      평가 순서
                    </span>
                    <select
                      aria-label="평가 순서"
                      value={selectedUploadAssessmentOrder}
                      onChange={(event) =>
                        setUploadAssessmentOrder(event.target.value)
                      }
                      required
                      disabled={
                        saving || Boolean(existingUploadAssessmentOrder)
                      }
                      className="mt-1 h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-800 outline-none focus:border-blue-500 disabled:bg-slate-100"
                    >
                      <option value="">선택</option>
                      <option value="1">1차</option>
                      <option value="2">2차</option>
                    </select>
                  </label>
                )}
              </div>

              <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2">
                {isSinglePerformanceUpload && (
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="text-xs font-black text-slate-600">
                      평가 항목
                    </span>
                    <ScoreUploadMaximumHelp />
                    <button
                      type="button"
                      onClick={toggleUploadMaximums}
                      disabled={saving}
                      className="ml-auto rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                    >
                      {editingUploadMaximums ? "배점 적용" : "배점 수정"}
                    </button>
                    {editingUploadMaximums && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingUploadMaximums(false);
                          setUploadMaximumError("");
                        }}
                        className="rounded-lg px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-100"
                        aria-label="배점 수정 취소"
                      >
                        취소
                      </button>
                    )}
                  </div>
                )}
                <ul
                  aria-label="평가 항목"
                  className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold leading-5 text-slate-600"
                >
                  {parsed.items.map((item, index) => (
                    <li key={`${item.name}-${index}`} className="break-keep">
                      {item.name}(
                      {editingUploadMaximums ? (
                        <input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0.01"
                          aria-label={`${item.name} 배점`}
                          aria-invalid={Boolean(uploadMaximumError)}
                          aria-describedby={
                            uploadMaximumError
                              ? "score-upload-maximum-error"
                              : undefined
                          }
                          value={uploadMaximumDrafts[index] ?? ""}
                          onChange={(event) => {
                            setUploadMaximumDrafts((current) =>
                              current.map((value, itemIndex) =>
                                itemIndex === index
                                  ? event.target.value
                                  : value,
                              ),
                            );
                            setUploadMaximumError("");
                          }}
                          className="mx-1 h-8 w-16 rounded border border-slate-300 bg-white px-2 text-right text-xs outline-none focus:border-blue-500"
                        />
                      ) : (
                        formatPerformanceScore(item.maxScore)
                      )}
                      점)
                      {item.ratio
                        ? ` · ${formatPerformanceScore(item.ratio)}%`
                        : ""}
                    </li>
                  ))}
                </ul>
                {uploadMaximumError && (
                  <p
                    id="score-upload-maximum-error"
                    role="alert"
                    className="mt-2 text-xs font-semibold text-rose-600"
                  >
                    {uploadMaximumError}
                  </p>
                )}
                <div className="mt-1 text-xs font-black text-slate-700">
                  총점 {formatPerformanceScore(parsed.totalMaxScore)}점
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="block min-w-24 flex-1 sm:max-w-36">
                  <span className="text-xs font-black text-slate-600">
                    학년
                  </span>
                  <select
                    aria-label="학년"
                    value={previewGradeFilter}
                    onChange={(event) => {
                      setPreviewGradeFilter(event.target.value);
                      setPreviewClassFilter("all");
                      setPreviewNumberFilter("all");
                    }}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-bold text-slate-800 outline-none focus:border-blue-500"
                  >
                    <option value="all">전체 학년</option>
                    {previewGradeOptions.map((grade) => (
                      <option key={grade} value={grade}>
                        {grade}학년
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block min-w-24 flex-1 sm:max-w-36">
                  <span className="text-xs font-black text-slate-600">반</span>
                  <select
                    aria-label="반"
                    value={previewClassFilter}
                    onChange={(event) => {
                      setPreviewClassFilter(event.target.value);
                      setPreviewNumberFilter("all");
                    }}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-bold text-slate-800 outline-none focus:border-blue-500"
                  >
                    <option value="all">전체 반</option>
                    {previewClassOptions.map((classValue) => (
                      <option key={classValue} value={classValue}>
                        {classValue}반
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block min-w-24 flex-1 sm:max-w-36">
                  <span className="text-xs font-black text-slate-600">
                    번호
                  </span>
                  <select
                    aria-label="번호"
                    value={previewNumberFilter}
                    onChange={(event) =>
                      setPreviewNumberFilter(event.target.value)
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-bold text-slate-800 outline-none focus:border-blue-500"
                  >
                    <option value="all">전체 번호</option>
                    {previewNumberOptions.map((number) => (
                      <option key={number} value={number}>
                        {number}번
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs font-bold text-slate-500">
                  {previewShowsSingleClass
                    ? `${filteredPreviewRows.length}명 전체 표시`
                    : `${previewRangeLabel} / ${filteredPreviewRows.length}명 표시 · ${safePreviewPage} / ${previewTotalPages}쪽`}
                </div>
                {previewTotalPages > 1 && (
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {previewPageItems.map((item) =>
                      typeof item === "number" ? (
                        <button
                          key={item}
                          type="button"
                          onClick={() => setPreviewPage(item)}
                          className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-3 text-xs font-black transition ${item === safePreviewPage ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}
                          aria-current={
                            item === safePreviewPage ? "page" : undefined
                          }
                        >
                          {item}
                        </button>
                      ) : (
                        <span
                          key={item.key}
                          className="inline-flex h-9 min-w-9 items-center justify-center px-2 text-xs font-black text-slate-400"
                        >
                          {item.label}
                        </span>
                      ),
                    )}
                  </div>
                )}
              </div>

              <ScoreUploadTableScroll>
                <table
                  className={`w-full text-left text-sm ${
                    isSinglePerformanceUpload && parsed.items.length >= 4
                      ? "min-w-[1480px]"
                      : parsedHasObjectiveOmr
                        ? "min-w-[1200px]"
                        : "min-w-[1120px]"
                  }`}
                >
                  <thead className="bg-slate-50 text-xs font-black text-slate-500">
                    <tr>
                      <th className="whitespace-nowrap px-3 py-3 text-center">
                        상태
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 text-center">
                        학년
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 text-center">
                        반
                      </th>
                      <th className="whitespace-nowrap px-3 py-3 text-center">
                        번호
                      </th>
                      <th className="px-3 py-3">이름</th>
                      {parsed.items.map((item, index) => (
                        <th
                          key={`${item.name}-${index}-head`}
                          className="min-w-28 max-w-40 break-keep px-3 py-3 text-right"
                          title={item.name}
                        >
                          {getItemLabel(item)}
                        </th>
                      ))}
                      <th className="px-3 py-3 text-right">총점</th>
                      {parsedHasObjectiveOmr && (
                        <th className="w-24 px-3 py-3 text-center">OMR</th>
                      )}
                      <th className="w-72 min-w-72 px-3 py-3 sm:w-80">
                        감점 요인 및 평가 근거
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {previewRows.map((row) => (
                      <tr key={row.rowKey} className="align-top">
                        <td className="whitespace-nowrap px-3 py-3 text-center">
                          <span
                            title={row.matchMessage}
                            className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-black ${getMatchBadgeClass(row.matchStatus)}`}
                          >
                            {getMatchLabel(row.matchStatus)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-center font-bold text-slate-700">
                          {row.grade || "-"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-center font-bold text-slate-700">
                          {row.class || "-"}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-center font-bold text-slate-700">
                          {row.number || "-"}
                        </td>
                        <td className="px-3 py-3">
                          <div className="font-black text-slate-900">
                            {row.studentName || "(이름 없음)"}
                          </div>
                          <div className="mt-1 truncate text-[11px] font-bold text-slate-400">
                            {row.matchMessage}
                          </div>
                        </td>
                        {row.items.map((item, index) => (
                          <td
                            key={`${row.rowKey}-${item.name}-${index}`}
                            className="px-3 py-3 text-right font-bold text-slate-700"
                          >
                            {row.academicStatus ||
                              (item.scoreEntered === false
                                ? "-"
                                : formatPerformanceScore(item.score))}
                          </td>
                        ))}
                        <td className="whitespace-nowrap px-3 py-3 text-right font-black text-blue-700">
                          {!row.academicStatus && (
                            <>
                              {row.enteredScoreCount > 0
                                ? formatPerformanceScore(row.totalScore)
                                : "-"}{" "}
                              / {formatPerformanceScore(row.totalMaxScore)}
                            </>
                          )}
                        </td>
                        {parsedHasObjectiveOmr && (
                          <td className="whitespace-nowrap px-3 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => openOmrPreviewForRow(row)}
                              className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-black text-blue-700 transition hover:bg-blue-100"
                              aria-label={`${row.studentName || "학생"} 서답형 OMR 확인`}
                              title="서답형 OMR 확인"
                            >
                              <i
                                className="fas fa-table-list"
                                aria-hidden="true"
                              />
                              보기
                            </button>
                          </td>
                        )}
                        <td className="w-72 min-w-72 px-3 py-2 sm:w-80">
                          {!row.academicStatus && (
                            <textarea
                              lang="ko"
                              inputMode="text"
                              aria-label={`${row.grade}학년 ${row.class}반 ${row.number}번 ${row.studentName} 감점 요인 및 평가 근거`}
                              value={row.feedback}
                              disabled={saving}
                              onChange={(event) =>
                                updateFeedback(row.rowKey, event.target.value)
                              }
                              rows={2}
                              className="ml-auto block w-full min-w-0 max-w-[calc(100vw-112px)] resize-y rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold leading-5 text-slate-700 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50 sm:min-w-64 sm:max-w-none"
                              placeholder="학생에게 보여줄 감점 요인 또는 평가 근거"
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScoreUploadTableScroll>
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() => closeScoreUploadDialog(true)}
                disabled={saving}
                className="inline-flex h-11 items-center justify-center rounded-lg border border-slate-200 bg-white px-5 text-sm font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => void saveParsedScores()}
                disabled={
                  saving ||
                  editingUploadMaximums ||
                  parsedSummary.saveableCount === 0 ||
                  !title.trim() ||
                  (isSinglePerformanceUpload && !selectedUploadAssessmentOrder)
                }
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-black text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <i className="fas fa-save text-xs" aria-hidden="true"></i>
                {saving ? "저장 중..." : "학생별 점수 저장"}
              </button>
            </div>
          </section>
        </div>
      )}

      <section className="score-performance-manager min-w-0">
        <div className="ws-page-header">
          <div>
            <h2 className="text-xl font-black text-slate-900">
              {managerCopy.pageTitle}
            </h2>
          </div>
          {!(isWrittenExamMode && navigation) && scoreManagerActions}
        </div>

        {navigation}
        {isWrittenExamMode && navigation && scoreManagerActions}
        {studentLoadError && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold leading-6 text-amber-800">
            {studentLoadError}
          </div>
        )}

        {rostersLoading ? (
          <InlineLoading message="저장된 점수를 불러오는 중입니다." />
        ) : rosters.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-12 text-center text-sm font-bold text-slate-400">
            {managerCopy.emptyRosterMessage}
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            <div className="ws-flat-section">
              <div className="score-manager-filters grid gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(8rem,0.65fr)_minmax(8rem,0.65fr)] xl:grid-cols-[1.1fr_0.65fr_0.65fr_1fr_auto]">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-black text-slate-500">
                    평가명
                  </span>
                  <select
                    aria-label="평가명"
                    value={scoreListRosterId}
                    onChange={(event) => {
                      selectScoreRoster(event.target.value);
                    }}
                    disabled={scoreEditing || savingScoreEdits}
                    className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                  >
                    <option value={SCORE_LIST_ALL_ROSTERS_VALUE}>전체</option>
                    {rosters.map((roster) => (
                      <option key={roster.id} value={roster.id}>
                        {isWrittenExamMode
                          ? `${roster.title} · ${getWrittenExamContentKindBadgeLabel(getWrittenExamScoreContentKind(roster))}`
                          : roster.title}
                      </option>
                    ))}
                  </select>
                </label>
                <div
                  className="score-manager-filter-row"
                  data-search-open={scoreSearchExpanded}
                >
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-black text-slate-500">
                      학년
                    </span>
                    <select
                      aria-label="학년"
                      value={scoreListGradeFilter}
                      onChange={(event) =>
                        setScoreListGradeFilter(event.target.value)
                      }
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                    >
                      <option value="all">전체 학년</option>
                      {(scoreListGradeOptions.length
                        ? scoreListGradeOptions
                        : DEFAULT_GRADE_OPTIONS
                      ).map((grade) => (
                        <option key={grade} value={grade}>
                          {grade}학년
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-black text-slate-500">
                      반
                    </span>
                    <select
                      aria-label="반"
                      value={scoreListClassFilter}
                      onChange={(event) =>
                        setScoreListClassFilter(event.target.value)
                      }
                      className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                    >
                      <option value="all">전체 반</option>
                      {(scoreListClassOptions.length
                        ? scoreListClassOptions
                        : DEFAULT_CLASS_OPTIONS
                      ).map((classValue) => (
                        <option key={classValue} value={classValue}>
                          {classValue}반
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="score-manager-search">
                    <label className="block">
                      <span className="mb-1.5 block text-xs font-black text-slate-500">
                        학생 이름 검색
                      </span>
                      <input
                        id={scoreSearchInputId}
                        ref={scoreSearchInputRef}
                        lang="ko"
                        inputMode="text"
                        type="search"
                        value={scoreListSearch}
                        onChange={(event) =>
                          setScoreListSearch(event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (
                            event.key === "Escape" &&
                            !event.nativeEvent.isComposing &&
                            scoreSearchToggleRef.current?.getClientRects()
                              .length
                          ) {
                            event.preventDefault();
                            closeScoreSearch();
                          }
                        }}
                        placeholder="이름, 반, 번호"
                        className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-50"
                      />
                    </label>
                    <button
                      ref={scoreSearchToggleRef}
                      type="button"
                      className="score-manager-search-toggle"
                      aria-controls={scoreSearchInputId}
                      aria-expanded={scoreSearchExpanded}
                      aria-label={
                        scoreSearchExpanded
                          ? "학생 이름 검색 닫기"
                          : "학생 이름 검색 열기"
                      }
                      onClick={() =>
                        scoreSearchExpanded
                          ? closeScoreSearch()
                          : setScoreSearchOpen(true)
                      }
                    >
                      <i
                        aria-hidden="true"
                        className={
                          scoreSearchExpanded ? "fas fa-times" : "fas fa-search"
                        }
                      />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadScoreListRecords()}
                    disabled={
                      (!scoreListAllSelected && !selectedScoreRoster) ||
                      scoreListLoading ||
                      scoreEditing ||
                      savingScoreEdits
                    }
                    className="mt-5 inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-black text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 lg:mt-6"
                  >
                    <i
                      className={`fas fa-search text-xs ${scoreListLoading ? "animate-spin" : ""}`}
                      aria-hidden="true"
                    ></i>
                    {scoreListLoading ? "조회 중" : "조회"}
                  </button>
                </div>
              </div>
            </div>

            {scoreListLoadError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-bold leading-6 text-rose-700">
                {scoreListLoadError}
                {!scoreListAllSelected &&
                  " 다시 조회하기 전에는 점수 수정이 비활성화됩니다."}
              </div>
            )}

            {scoreListSummaryReady ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <h4 className="truncate text-base font-black text-slate-900">
                      {managerCopy.allScoresTitle}
                    </h4>
                    <p className="mt-1 text-xs font-bold text-slate-500">
                      {activeScoreListClass
                        ? `${activeScoreListClass}반 ${filteredScoreListSummaryStudents.length}명 표시`
                        : `${filteredScoreListSummaryStudents.length}명 표시`}{" "}
                      · 명단 {scoreListSummaryStudents.length}명 ·{" "}
                      {firstScoreListSummaryHeader} ·{" "}
                      {secondScoreListSummaryHeader}
                    </p>
                  </div>
                </div>
                <div
                  className={
                    isWrittenExamMode
                      ? "overflow-x-auto"
                      : "score-list-compact score-list-summary"
                  }
                >
                  <table
                    className={`w-full text-left text-sm ${isWrittenExamMode ? "min-w-[880px]" : ""}`}
                  >
                    <thead className="bg-slate-50 text-xs font-black text-slate-500">
                      <tr>
                        {renderScoreListHeader("grade", "학년")}
                        {renderScoreListHeader("class", "반")}
                        {renderScoreListHeader("number", "번호")}
                        {renderScoreListHeader("studentName", "이름")}
                        {renderScoreListHeader(
                          "item-0",
                          firstScoreListSummaryHeader,
                          "right",
                        )}
                        {renderScoreListHeader(
                          "item-1",
                          secondScoreListSummaryHeader,
                          "right",
                        )}
                        {renderScoreListHeader(
                          "totalScore",
                          combinedScoreListSummaryHeader,
                          "right",
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sortedFilteredScoreListSummaryStudents.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-10 text-center text-sm font-bold text-slate-400"
                          >
                            조건에 맞는 학생 점수가 없습니다.
                          </td>
                        </tr>
                      ) : (
                        sortedFilteredScoreListSummaryStudents.map(
                          (student) => {
                            const studentKey = getClassSheetStudentKey(student);
                            const academicStatusLabel =
                              getClassSheetAcademicStatusLabel(student);
                            const transferredStudent =
                              isClassSheetTransferredStudent(student);
                            const firstRecordAvailable = Boolean(
                              student.firstRecord,
                            );
                            const secondRecordAvailable = Boolean(
                              student.secondRecord,
                            );
                            const combinedTotalScore =
                              getScoreListCombinedTotalScore(student);
                            return (
                              <tr key={studentKey}>
                                <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-600">
                                  {student.grade}학년
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-600">
                                  {student.class}반
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-600">
                                  {student.number}번
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 font-black text-slate-900">
                                  {student.studentName || "(이름 없음)"}
                                </td>
                                <td
                                  data-score-summary={
                                    isWrittenExamMode
                                      ? undefined
                                      : firstScoreListSummaryHeader
                                  }
                                  className={`whitespace-nowrap px-3 py-3 text-right font-black ${
                                    transferredStudent
                                      ? "text-rose-600"
                                      : firstRecordAvailable
                                        ? "text-blue-700"
                                        : "text-slate-400"
                                  }`}
                                >
                                  {getScoreListSummaryTotalOnlyLabel(
                                    student.firstRecord,
                                    academicStatusLabel,
                                  )}
                                </td>
                                <td
                                  data-score-summary={
                                    isWrittenExamMode
                                      ? undefined
                                      : secondScoreListSummaryHeader
                                  }
                                  className={`whitespace-nowrap px-3 py-3 text-right font-black ${
                                    transferredStudent
                                      ? "text-rose-600"
                                      : secondRecordAvailable
                                        ? "text-blue-700"
                                        : "text-slate-400"
                                  }`}
                                >
                                  {getScoreListSummaryTotalOnlyLabel(
                                    student.secondRecord,
                                    academicStatusLabel,
                                  )}
                                </td>
                                <td
                                  data-score-summary={
                                    isWrittenExamMode
                                      ? undefined
                                      : combinedScoreListSummaryHeader
                                  }
                                  className={`whitespace-nowrap px-3 py-3 text-right text-xl font-black ${
                                    transferredStudent
                                      ? "text-rose-600"
                                      : combinedTotalScore !== null
                                        ? "text-blue-700"
                                        : "text-slate-400"
                                  }`}
                                >
                                  {getScoreListCombinedTotalLabel(student)}
                                </td>
                              </tr>
                            );
                          },
                        )
                      )}
                    </tbody>
                  </table>
                </div>
                {scoreListClassFilter === "all" &&
                  scoreListClassPageOptions.length > 1 && (
                    <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-slate-100 px-4 py-3">
                      {scoreListClassPageOptions.map((classValue, index) => {
                        const page = index + 1;
                        return (
                          <button
                            key={classValue}
                            type="button"
                            onClick={() => setScoreListClassPage(page)}
                            className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-3 text-xs font-black transition ${
                              page === safeScoreListClassPage
                                ? "border-blue-600 bg-blue-600 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                            aria-current={
                              page === safeScoreListClassPage
                                ? "page"
                                : undefined
                            }
                            title={`${classValue}반`}
                          >
                            {classValue}
                          </button>
                        );
                      })}
                    </div>
                  )}
              </div>
            ) : scoreListDisplayReady ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0">
                    <h4 className="truncate text-base font-black text-slate-900">
                      {scoreListDisplayTitle}
                    </h4>
                    <p className="mt-1 text-xs font-bold text-slate-500">
                      {activeScoreListClass
                        ? `${activeScoreListClass}반 ${filteredScoreListRecords.length}명 표시`
                        : `${filteredScoreListRecords.length}명 표시`}{" "}
                      · 명단 {scoreListRecords.length}명 · 저장{" "}
                      {
                        scoreListRecords.filter(
                          (record) =>
                            isTransferredScoreRecord(record) ||
                            getEnteredTotalScore(record) !== null,
                        ).length
                      }
                      명 · 만점{" "}
                      {formatPerformanceScore(scoreListDisplayMaxScore)}점
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {scoreEditing ? (
                      <>
                        <button
                          type="button"
                          onClick={cancelScoreEdit}
                          disabled={savingScoreEdits}
                          className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-black text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          취소
                        </button>
                        <button
                          type="button"
                          onClick={() => void saveScoreListEdits()}
                          disabled={savingScoreEdits}
                          className="inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-blue-600 px-3 text-xs font-black text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                        >
                          <i
                            className={`fas fa-save ${savingScoreEdits ? "animate-pulse" : ""}`}
                            aria-hidden="true"
                          ></i>
                          {savingScoreEdits ? "저장 중" : "변경 저장"}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void startScoreEdit()}
                        disabled={
                          scoreListLoading ||
                          savingScoreEdits ||
                          !selectedScoreRoster
                        }
                        className="inline-flex h-9 items-center justify-center gap-1 rounded-lg border border-emerald-200 bg-white px-3 text-xs font-black text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <i
                          className="fas fa-pen-to-square"
                          aria-hidden="true"
                        ></i>
                        점수 수정
                      </button>
                    )}
                  </div>
                </div>
                <div
                  className={
                    isWrittenExamMode
                      ? "overflow-x-auto"
                      : `score-list-compact ${scoreListTableItemEntries.length > 8 ? "score-list-compact--many" : ""}`
                  }
                >
                  <table
                    className={[
                      "w-full text-left text-sm",
                      !isWrittenExamMode
                        ? ""
                        : scoreListShowsObjectiveSummary
                          ? "min-w-[980px]"
                          : "min-w-[1180px]",
                    ].join(" ")}
                  >
                    <thead className="bg-slate-50 text-xs font-black text-slate-500">
                      <tr>
                        {renderScoreListHeader("grade", "학년")}
                        {renderScoreListHeader("class", "반")}
                        {renderScoreListHeader("number", "번호")}
                        {renderScoreListHeader("studentName", "이름")}
                        {scoreListShowsObjectiveSummary && (
                          <th className="min-w-[460px] whitespace-nowrap px-3 py-3">
                            서답형 정오표
                          </th>
                        )}
                        {scoreListTableItemEntries.map(({ item, index }) =>
                          isWrittenExamMode ? (
                            renderScoreListHeader(
                              `item-${index}` as ScoreListSortKey,
                              getItemLabel(item),
                              "right",
                            )
                          ) : (
                            <th
                              key={`item-${index}`}
                              data-score-criterion
                              aria-sort={getScoreListAriaSort(
                                `item-${index}` as ScoreListSortKey,
                              )}
                              className="px-2 py-2 text-right"
                            >
                              <div className="inline-flex items-center justify-end">
                                <ScoreCriterionName
                                  index={index}
                                  name={item.name}
                                />
                                <button
                                  type="button"
                                  aria-label={`평가 항목 ${index + 1} 점수순 정렬`}
                                  onClick={() =>
                                    toggleScoreListSort(
                                      `item-${index}` as ScoreListSortKey,
                                    )
                                  }
                                  className="inline-flex h-9 w-4 items-center justify-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
                                >
                                  <i
                                    className={getSortIconClass(
                                      scoreListSort.key === `item-${index}`,
                                      scoreListSort.direction,
                                    )}
                                    aria-hidden="true"
                                  />
                                </button>
                              </div>
                            </th>
                          ),
                        )}
                        {renderScoreListHeader("totalScore", "총점", "right")}
                        {scoreListHasObjectiveOmr && (
                          <th className="w-24 whitespace-nowrap px-3 py-3 text-center">
                            OMR
                          </th>
                        )}
                        <th className="w-32 whitespace-nowrap px-3 py-3 text-center">
                          사유
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredScoreListRecords.length === 0 ? (
                        <tr>
                          <td
                            colSpan={
                              scoreListTableItemEntries.length +
                              6 +
                              (scoreListShowsObjectiveSummary ? 1 : 0) +
                              (scoreListHasObjectiveOmr ? 1 : 0)
                            }
                            className="px-4 py-10 text-center text-sm font-bold text-slate-400"
                          >
                            조건에 맞는 학생 점수가 없습니다.
                          </td>
                        </tr>
                      ) : (
                        sortedFilteredScoreListRecords.map((record) => {
                          const recordKey = getScoreListRecordKey(record);
                          const academicStatusLabel =
                            getAcademicStatusLabel(record);
                          const hasAcademicStatus =
                            Boolean(academicStatusLabel);
                          const evidenceText = String(
                            record.evidence || record.feedback || "",
                          ).trim();
                          const editableItems = selectedScoreRoster
                            ? getRecordItemsForRoster(
                                record,
                                selectedScoreRoster,
                              )
                            : record.items || [];
                          const recordHasObjectiveOmr =
                            hasObjectiveOmrItems(editableItems) ||
                            hasObjectiveOmrItems(record.items || []);
                          const recordObjectiveSummary = getObjectiveOmrSummary(
                            editableItems.length > 0
                              ? editableItems
                              : record.items || [],
                          );
                          const percent = getPerformanceScorePercent(
                            record.totalScore,
                            record.totalMaxScore,
                          );
                          const enteredTotalScore =
                            getEnteredTotalScore(record);
                          return (
                            <tr key={recordKey}>
                              <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-600">
                                {record.grade}학년
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-600">
                                {record.class}반
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 font-bold text-slate-600">
                                {record.number}번
                              </td>
                              <td className="whitespace-nowrap px-3 py-3 font-black text-slate-900">
                                {record.studentName || "(이름 없음)"}
                              </td>
                              {scoreListShowsObjectiveSummary && (
                                <td className="px-3 py-3">
                                  {recordObjectiveSummary.items.length > 0 ? (
                                    <div className="flex min-w-0 items-center gap-3">
                                      <ExamOmrAnswerStrip
                                        items={recordObjectiveSummary.items}
                                        className="max-w-full"
                                      />
                                      <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-50 px-2 py-1 text-[11px] font-black text-slate-600">
                                        정 {recordObjectiveSummary.correctCount}
                                        · 오{" "}
                                        {recordObjectiveSummary.incorrectCount}
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="text-xs font-bold text-slate-400">
                                      -
                                    </span>
                                  )}
                                </td>
                              )}
                              {scoreListTableItemEntries.map(
                                ({ item, index }) => {
                                  const scoreItem = editableItems[index];
                                  const itemScore =
                                    getEnteredItemScore(scoreItem);
                                  return (
                                    <td
                                      key={`${recordKey}-${item.name}-${index}`}
                                      data-score-label={
                                        !isWrittenExamMode
                                          ? String(index + 1)
                                          : undefined
                                      }
                                      className="whitespace-nowrap px-3 py-3 text-right font-bold text-slate-700"
                                    >
                                      {hasAcademicStatus ? (
                                        <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-1 text-xs font-black text-rose-600">
                                          {academicStatusLabel}
                                        </span>
                                      ) : scoreEditing ? (
                                        <div className="flex items-center justify-end gap-1.5">
                                          <input
                                            type="text"
                                            inputMode="numeric"
                                            pattern="[0-9]*"
                                            value={
                                              itemScore === null
                                                ? ""
                                                : String(
                                                    toScoreEditInteger(
                                                      itemScore,
                                                    ) ?? "",
                                                  )
                                            }
                                            onChange={(event) =>
                                              updateScoreListItemScore(
                                                recordKey,
                                                index,
                                                sanitizeScoreIntegerInput(
                                                  event.target.value,
                                                ),
                                              )
                                            }
                                            disabled={savingScoreEdits}
                                            aria-label={`${record.studentName} ${getItemLabel(item)} 점수`}
                                            className="h-9 w-14 rounded-lg border border-slate-200 px-1.5 text-right text-sm font-bold text-slate-800 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-50 disabled:bg-slate-50"
                                          />
                                          <span className="text-slate-400">
                                            /{" "}
                                            {formatPerformanceScore(
                                              scoreItem?.maxScore ??
                                                item.maxScore,
                                            )}
                                          </span>
                                        </div>
                                      ) : (
                                        <>
                                          {itemScore === null
                                            ? "-"
                                            : formatPerformanceScore(itemScore)}
                                          <span className="ml-1 text-slate-400">
                                            /{" "}
                                            {formatPerformanceScore(
                                              scoreItem?.maxScore ??
                                                item.maxScore,
                                            )}
                                          </span>
                                        </>
                                      )}
                                    </td>
                                  );
                                },
                              )}
                              <td
                                data-score-summary={
                                  !isWrittenExamMode ? "총점" : undefined
                                }
                                className="whitespace-nowrap px-3 py-3 text-right"
                              >
                                {hasAcademicStatus &&
                                !isWrittenExamMode ? null : hasAcademicStatus ? (
                                  <span className="inline-flex rounded-full bg-rose-50 px-2.5 py-1 text-xs font-black text-rose-600">
                                    {academicStatusLabel}
                                  </span>
                                ) : (
                                  <>
                                    <div className="font-black text-blue-700">
                                      {formatPerformanceScore(
                                        enteredTotalScore ?? Number.NaN,
                                      )}{" "}
                                      /{" "}
                                      {formatPerformanceScore(
                                        record.totalMaxScore,
                                      )}
                                    </div>
                                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100">
                                      <div
                                        className="h-full rounded-full bg-blue-500"
                                        style={{ width: `${percent}%` }}
                                      />
                                    </div>
                                  </>
                                )}
                              </td>
                              {scoreListHasObjectiveOmr && (
                                <td className="whitespace-nowrap px-3 py-3 text-center">
                                  {recordHasObjectiveOmr ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openOmrPreviewForRecord({
                                          ...record,
                                          items:
                                            editableItems.length > 0
                                              ? editableItems
                                              : record.items,
                                        })
                                      }
                                      disabled={savingScoreEdits}
                                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-black text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
                                      aria-label={`${record.studentName || "학생"} 서답형 OMR 확인`}
                                      title="서답형 OMR 확인"
                                    >
                                      <i
                                        className="fas fa-table-list"
                                        aria-hidden="true"
                                      />
                                      보기
                                    </button>
                                  ) : (
                                    <span className="text-xs font-bold text-slate-400">
                                      -
                                    </span>
                                  )}
                                </td>
                              )}
                              <td
                                data-score-summary={
                                  !isWrittenExamMode ? "사유" : undefined
                                }
                                className="whitespace-nowrap px-3 py-3 text-center"
                              >
                                {!isPerformanceMovementRecord(record) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      scoreEditing
                                        ? void editScoreListEvidence(recordKey)
                                        : void showScoreListEvidence(record)
                                    }
                                    disabled={savingScoreEdits}
                                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
                                      evidenceText
                                        ? "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100"
                                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                                    }`}
                                    title={
                                      scoreEditing ? "사유 작성" : "사유 보기"
                                    }
                                    aria-label={
                                      scoreEditing ? "사유 작성" : "사유 보기"
                                    }
                                  >
                                    <i
                                      className="fas fa-comment-dots"
                                      aria-hidden="true"
                                    ></i>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                {scoreListClassFilter === "all" &&
                  scoreListClassPageOptions.length > 1 && (
                    <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-slate-100 px-4 py-3">
                      {scoreListClassPageOptions.map((classValue, index) => {
                        const page = index + 1;
                        return (
                          <button
                            key={classValue}
                            type="button"
                            onClick={() => setScoreListClassPage(page)}
                            className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-3 text-xs font-black transition ${
                              page === safeScoreListClassPage
                                ? "border-blue-600 bg-blue-600 text-white"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                            aria-current={
                              page === safeScoreListClassPage
                                ? "page"
                                : undefined
                            }
                            title={`${classValue}반`}
                          >
                            {classValue}
                          </button>
                        );
                      })}
                    </div>
                  )}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm font-bold text-slate-400">
                평가명과 조건을 선택한 뒤 조회를 누르면 학생별 점수 목록이
                표시됩니다.
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};

export default PerformanceScoreManager;
