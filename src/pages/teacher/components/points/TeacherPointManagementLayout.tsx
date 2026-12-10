import React from "react";
import { Link, useSearchParams } from "react-router-dom";
import PortalSubNavigation from "../../../../components/common/PortalSubNavigation";
import PortalWorkspace from "../../../../components/common/PortalWorkspace";
import { TEACHER_POINT_TAB_LABELS } from "../../../../constants/pointLabels";
import "./teacherPointManagement.css";

// Three pages only: top tabs like 위스피, not a left rail (2026-12-10).
const managementSections = [
  { id: "overview" },
  { id: "policy" },
  { id: "ranks" },
] as const;

const TeacherPointManagementLayout: React.FC<{
  children: React.ReactNode;
}> = ({ children }) => {
  const [params] = useSearchParams();
  const activeSection =
    managementSections.find(({ id }) => id === params.get("tab")) ||
    managementSections[0];

  return (
    <PortalWorkspace
      className="teacher-sub-workspace teacher-sub-workspace--page teacher-sub-workspace--tabs teacher-wis-management-workspace"
      footerActive={
        activeSection.id !== "policy" && activeSection.id !== "ranks"
      }
    >
      <PortalSubNavigation
        title="위스 관리"
        activeLabel={TEACHER_POINT_TAB_LABELS[activeSection.id]}
        variant="tabs"
      >
        {managementSections.map(({ id }) => (
          <Link
            key={id}
            to={
              id === "overview"
                ? "/teacher/points"
                : `/teacher/points?tab=${id}`
            }
            className={`teacher-settings-section${activeSection.id === id ? " is-active" : ""}`}
            aria-current={activeSection.id === id ? "page" : undefined}
          >
            <span>{TEACHER_POINT_TAB_LABELS[id]}</span>
          </Link>
        ))}
      </PortalSubNavigation>
      <section
        className="teacher-sub-content"
        aria-label={TEACHER_POINT_TAB_LABELS[activeSection.id]}
      >
        {children}
      </section>
    </PortalWorkspace>
  );
};

export default TeacherPointManagementLayout;
