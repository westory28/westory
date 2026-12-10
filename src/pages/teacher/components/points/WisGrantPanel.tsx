import React from "react";
import { formatWisAmount } from "../../../../lib/pointFormatters";

export type WisGrantMode = "grant" | "reclaim";

export type WisGrantDraft = {
  mode: WisGrantMode;
  amount: string;
  reason: string;
};

export type WisPickedStudent = {
  uid: string;
  studentName: string;
  grade: string;
  class: string;
  number: string;
  balance: number;
};

export type WisGrantIssue = {
  uid: string;
  studentName: string;
  message: string;
};

export type WisGrantProgress = { settled: number; total: number };

const AMOUNT_PRESETS = [1, 2, 3, 5, 10, 20];

export const parseWisGrantAmount = (value: string) => {
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
};

const pickedLabel = (student: WisPickedStudent) =>
  [
    student.grade && student.class ? `${student.grade}-${student.class}` : "",
    student.studentName || "(이름 없음)",
  ]
    .filter(Boolean)
    .join(" ");

interface WisGrantPanelProps {
  draft: WisGrantDraft;
  onDraftChange: (patch: Partial<WisGrantDraft>) => void;
  picked: WisPickedStudent[];
  onRemove: (uid: string) => void;
  onClear: () => void;
  manualAdjustEnabled: boolean;
  progress: WisGrantProgress | null;
  issues: WisGrantIssue[];
  recentReasons: string[];
  onSubmit: () => void;
  onStop: () => void;
}

const WisGrantPanel: React.FC<WisGrantPanelProps> = ({
  draft,
  onDraftChange,
  picked,
  onRemove,
  onClear,
  manualAdjustEnabled,
  progress,
  issues,
  recentReasons,
  onSubmit,
  onStop,
}) => {
  const running = progress !== null;
  const locked = running || !manualAdjustEnabled;
  const amount = parseWisGrantAmount(draft.amount);
  const reason = draft.reason.trim();
  const isReclaim = draft.mode === "reclaim";
  const actionLabel = isReclaim ? "환수" : "지급";
  const shortCount =
    isReclaim && amount
      ? picked.filter((student) => student.balance < amount).length
      : 0;
  const submitLabel = !picked.length
    ? "학생을 선택해 주세요"
    : !amount
      ? "수량을 입력해 주세요"
      : !reason
        ? "사유를 입력해 주세요"
        : `${picked.length}명에게 ${amount.toLocaleString("ko-KR")}위스 ${actionLabel}`;

  return (
    <form
      className="wis-grant"
      onSubmit={(event) => {
        event.preventDefault();
        if (!locked && picked.length && amount && reason) onSubmit();
      }}
    >
      <div className="wis-grant-modes" role="group" aria-label="작업 종류">
        {(
          [
            ["grant", "지급"],
            ["reclaim", "환수"],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            className={mode === "reclaim" ? "is-reclaim" : undefined}
            aria-pressed={draft.mode === mode}
            disabled={running}
            onClick={() => onDraftChange({ mode })}
          >
            {label}
          </button>
        ))}
      </div>

      <div>
        <div className="wis-grant-section-head">
          <div>
            선택한 학생 <span>{picked.length}명</span>
          </div>
          {picked.length > 0 && (
            <button
              type="button"
              className="wis-grant-text-button"
              onClick={onClear}
              disabled={running}
            >
              선택 해제
            </button>
          )}
        </div>
        {picked.length ? (
          <ul className="wis-grant-chips" aria-label="선택한 학생">
            {picked.map((student) => {
              const short = isReclaim && amount > 0 && student.balance < amount;
              const label = pickedLabel(student);
              return (
                <li
                  key={student.uid}
                  className={`wis-grant-chip${short ? " is-short" : ""}`}
                  title={`${label} · 보유 ${formatWisAmount(student.balance)}`}
                >
                  <span>{label}</span>
                  <button
                    type="button"
                    aria-label={`${student.studentName || "학생"} 선택 해제`}
                    disabled={running}
                    onClick={() => onRemove(student.uid)}
                  >
                    <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
                      <path
                        d="M3 3l6 6M9 3L3 9"
                        stroke="currentColor"
                        strokeWidth="1.6"
                        strokeLinecap="round"
                      />
                    </svg>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="wis-grant-empty">선택한 학생이 없습니다.</div>
        )}
      </div>

      <div>
        <label className="wis-grant-field">
          <div className="wis-grant-section-head">
            <div>{actionLabel} 수량</div>
            {amount > 0 && picked.length > 1 && (
              <span>
                총 {(amount * picked.length).toLocaleString("ko-KR")}위스
              </span>
            )}
          </div>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={draft.amount}
            placeholder={isReclaim ? "환수할 위스 수량" : "지급할 위스 수량"}
            disabled={locked}
            onChange={(event) =>
              onDraftChange({
                amount: event.target.value.replace(/[^\d]/g, "").slice(0, 7),
              })
            }
          />
        </label>
        <div
          className="wis-grant-presets"
          role="group"
          aria-label="자주 쓰는 수량"
        >
          {AMOUNT_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={amount === preset}
              disabled={locked}
              onClick={() => onDraftChange({ amount: String(preset) })}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label className="wis-grant-field">
          <div className="wis-grant-section-head">
            <div>{actionLabel} 사유</div>
          </div>
          <input
            type="text"
            lang="ko"
            maxLength={80}
            value={draft.reason}
            placeholder={
              isReclaim ? "예: 오지급 정정" : "예: 발표 참여, 모둠 활동 우수"
            }
            disabled={locked}
            onChange={(event) => onDraftChange({ reason: event.target.value })}
          />
        </label>
        {recentReasons.length > 0 && (
          <div
            className="wis-grant-reasons"
            role="group"
            aria-label="최근 사유"
          >
            {recentReasons.map((recent) => (
              <button
                key={recent}
                type="button"
                disabled={locked}
                onClick={() => onDraftChange({ reason: recent })}
              >
                {recent}
              </button>
            ))}
          </div>
        )}
      </div>

      {!manualAdjustEnabled && (
        <div className="wis-grant-notice">
          운영 정책에서 교사 직접 지급 및 환수가 꺼져 있습니다.
        </div>
      )}
      {shortCount > 0 && !running && (
        <div className="wis-grant-notice">
          보유 위스가 {amount.toLocaleString("ko-KR")}보다 적은 학생{" "}
          {shortCount}명은 환수되지 않습니다.
        </div>
      )}

      {issues.length > 0 && !running && (
        <div className="wis-grant-issues" role="alert">
          <strong>처리하지 못한 학생 {issues.length}명</strong>
          <ul>
            {issues.map((issue) => (
              <li key={issue.uid}>
                {issue.studentName || "학생"} · {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="wis-grant-actions">
        {progress ? (
          <div className="wis-grant-progress" role="status">
            <div className="wis-grant-progress-track">
              <span>
                {progress.settled}/{progress.total}명 {actionLabel} 중
              </span>
              <progress
                max={Math.max(progress.total, 1)}
                value={progress.settled}
                aria-label={`위스 ${actionLabel} 진행`}
              />
            </div>
            <button type="button" className="wis-grant-stop" onClick={onStop}>
              중지
            </button>
          </div>
        ) : (
          <button
            type="submit"
            className={`wis-grant-submit${isReclaim ? " is-reclaim" : ""}`}
            disabled={locked || !picked.length || !amount || !reason}
          >
            {submitLabel}
          </button>
        )}
      </div>
    </form>
  );
};

export default WisGrantPanel;
