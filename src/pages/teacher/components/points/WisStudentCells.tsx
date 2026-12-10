import React from "react";
import "./wisStudentCells.css";

export interface WisStudentIdentity {
  grade?: string | number | null;
  class?: string | number | null;
  number?: string | number | null;
  studentName?: string | null;
}

const clean = (value: WisStudentIdentity[keyof WisStudentIdentity]) =>
  String(value ?? "").trim();

const NumberCell: React.FC<{ value: string; unit: string }> = ({
  value,
  unit,
}) => (
  <span className="wis-student-cells__num">
    {value ? (
      <>
        {value}
        <span className="sr-only">{unit}</span>
      </>
    ) : (
      <>
        <span aria-hidden="true">–</span>
        <span className="sr-only">{unit} 정보 없음</span>
      </>
    )}
  </span>
);

export const wisStudentName = (student: WisStudentIdentity) =>
  clean(student.studentName) || "이름 없음";

/**
 * Grade, class, number and name as four aligned table cells. Every teacher
 * Wis list (management and shop) uses these so students read the same way.
 */
export const WisStudentCells: React.FC<{
  student: WisStudentIdentity;
  /** Shown after the name on wide layouts (for example the rank badge). */
  nameExtra?: React.ReactNode;
  className?: string;
}> = ({ student, nameExtra, className = "" }) => {
  const name = wisStudentName(student);
  return (
    <span className={`wis-student-cells ${className}`.trim()}>
      <NumberCell value={clean(student.grade)} unit="학년" />
      <NumberCell value={clean(student.class)} unit="반" />
      <NumberCell value={clean(student.number)} unit="번" />
      <span className="wis-student-cells__name">
        <span className="wis-student-cells__name-text" title={name}>
          {name}
        </span>
        {nameExtra ? (
          <span className="wis-student-cells__extra">{nameExtra}</span>
        ) : null}
      </span>
    </span>
  );
};

/** Column titles for {@link WisStudentCells}, hidden from assistive tech. */
export const WisStudentHeadCells: React.FC<{ className?: string }> = ({
  className = "",
}) => (
  <span
    className={`wis-student-cells is-head ${className}`.trim()}
    aria-hidden="true"
  >
    <span>학년</span>
    <span>반</span>
    <span>번호</span>
    <span>이름</span>
  </span>
);
