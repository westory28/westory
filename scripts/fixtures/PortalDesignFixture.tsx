import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, useLocation } from "react-router-dom";
import { LoadingProvider } from "../../src/components/common/LoadingState";
import Header from "../../src/components/common/Header";
import PortalSubNavigation from "../../src/components/common/PortalSubNavigation";
import PortalWorkspace, {
  PortalWorkspaceFooterProvider,
} from "../../src/components/common/PortalWorkspace";
import HistoryMaps from "../../src/components/common/HistoryMaps";
import Settings from "../../src/pages/teacher/Settings";
import TeacherPointManagementLayout from "../../src/pages/teacher/components/points/TeacherPointManagementLayout";
import { TEACHER_POINT_TAB_LABELS } from "../../src/constants/pointLabels";
import Note from "../../src/pages/student/lesson/Note";
import ThinkCloud from "../../src/pages/student/lesson/ThinkCloud";
import { historyAtlasDataset } from "../../src/data/historyAtlasContent";
import "../../src/assets/index.css";
import "../../src/components/layout/teacherLayout.css";
import "../../src/components/layout/studentLayout.css";
import "../../src/pages/teacher/teacherSettings.css";

const labels = [
  "기본 설정",
  "등록된 자료와 학생의 학습 기록을 확인하는 긴 한글 메뉴",
  "표시 설정",
  "접근 권한",
  "지난 기록",
];

function NavigationFixture({ tree = false }: { tree?: boolean }) {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false);
  const [branchOpen, setBranchOpen] = useState(false);
  return (
    <PortalWorkspace
      className={`teacher-sub-workspace${tree ? "" : " teacher-sub-workspace--tabs"}`}
    >
      <PortalSubNavigation
        title={tree ? "수업 자료" : "자료 설정"}
        activeLabel={labels[active]}
        variant={tree ? "tree" : "tabs"}
        open={open}
        onOpenChange={setOpen}
      >
        {tree ? (
          <>
            <button
              type="button"
              className="teacher-settings-section"
              aria-expanded={branchOpen}
              onClick={() => setBranchOpen(!branchOpen)}
            >
              한국사의 전개
            </button>
            {branchOpen && (
              <button
                type="button"
                className="teacher-settings-section"
                aria-current={active === 1 ? "page" : undefined}
                onClick={() => {
                  setActive(1);
                  setOpen(false);
                }}
              >
                {labels[1]}
              </button>
            )}
          </>
        ) : (
          labels.map((label, index) => (
            <button
              type="button"
              key={label}
              className={`teacher-settings-section${active === index ? " is-active" : ""}`}
              aria-current={active === index ? "page" : undefined}
              onClick={() => {
                setActive(index);
                setOpen(false);
              }}
            >
              {label}
            </button>
          ))
        )}
      </PortalSubNavigation>
      <section className="teacher-sub-content">
        <header className="ws-page-header">
          <h1>학습 자료</h1>
        </header>
        <div className="ws-filter-bar">
          <label>
            검색
            <input aria-label="자료 검색" defaultValue="긴 한글 수업 자료" />
          </label>
        </div>
        <section className="ws-surface">
          <h2>선택한 자료</h2>
          <p data-testid="selected">{labels[active]}</p>
          <button type="button">자료 열기</button>
        </section>
      </section>
    </PortalWorkspace>
  );
}

// Same structure as PointPolicyTab/RankSettingsSidebar: a page workspace with nested section tabs.
const sectionLabels = [
  "시작 위스",
  "출석·과제 보상",
  "아주 긴 한글 이름으로 등록한 보상 구획",
  "상점 운영",
  "환수 기준",
];
function WisManagementSections({ label }: { label: string }) {
  const [active, setActive] = useState(0);
  return (
    <PortalWorkspace
      footerActive={false}
      className="teacher-sub-workspace teacher-sub-workspace--page teacher-sub-workspace--tabs"
    >
      <PortalSubNavigation
        variant="tabs"
        nested
        title={label === "운영 정책" ? "위스 운영 정책" : label}
        activeLabel={sectionLabels[active]}
      >
        {sectionLabels.map((item, index) => (
          <button
            key={item}
            type="button"
            className={`teacher-settings-section${active === index ? " is-active" : ""}`}
            aria-current={active === index ? "page" : undefined}
            onClick={() => setActive(index)}
          >
            <span>{item}</span>
          </button>
        ))}
      </PortalSubNavigation>
      <div className="teacher-sub-content">
        <header className="ws-page-header">
          <h2>{label}</h2>
        </header>
        <section className="ws-surface">
          <p data-testid="selected-management">{label}</p>
          <p data-testid="selected-section">{sectionLabels[active]}</p>
        </section>
      </div>
    </PortalWorkspace>
  );
}

function Fixture() {
  const location = useLocation();
  const portal = location.pathname.startsWith("/student")
    ? "student"
    : "teacher";
  const [collapsed, setCollapsed] = useState(false);
  const kind = new URLSearchParams(window.location.search).get("kind") || "map";
  const pointTab =
    new URLSearchParams(location.search).get("tab") || "overview";
  const pointLabel =
    TEACHER_POINT_TAB_LABELS[
      pointTab as keyof typeof TEACHER_POINT_TAB_LABELS
    ] || TEACHER_POINT_TAB_LABELS.overview;
  return (
    <PortalWorkspaceFooterProvider>
      <div
        className={`flex min-h-screen flex-col bg-gray-50 ${portal}-layout${collapsed ? " is-sidebar-collapsed" : ""}`}
      >
        <Header
          teacherLayout={portal === "teacher"}
          studentLayout={portal === "student"}
          sidebarCollapsed={collapsed}
          onToggleSidebar={() => setCollapsed(!collapsed)}
        />
        <main className="min-h-0 w-full flex-1">
          {kind === "wis-management" ? (
            <TeacherPointManagementLayout>
              {pointTab === "policy" || pointTab === "ranks" ? (
                <WisManagementSections label={pointLabel} />
              ) : (
                <div className="ws-page">
                  <header className="ws-page-header">
                    <h1>{pointLabel}</h1>
                  </header>
                  <section className="ws-surface">
                    <h2>선택한 관리 화면</h2>
                    <p data-testid="selected-management">{pointLabel}</p>
                    <p>
                      학생별 위스 현황과 지급 내역을 확인하는 긴 한글 검증 자료
                    </p>
                    <button type="button">자료 확인</button>
                  </section>
                </div>
              )}
            </TeacherPointManagementLayout>
          ) : kind === "learning" ? (
            location.pathname.endsWith("/think-cloud") ? (
              <ThinkCloud />
            ) : (
              <Note />
            )
          ) : kind === "settings" ? (
            <Settings />
          ) : kind === "map" ? (
            <PortalWorkspace as="div" className="history-atlas-page">
              <HistoryMaps dataset={historyAtlasDataset} />
            </PortalWorkspace>
          ) : (
            <NavigationFixture tree={kind === "tree"} />
          )}
        </main>
      </div>
    </PortalWorkspaceFooterProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <LoadingProvider>
    <HashRouter>
      <Fixture />
    </HashRouter>
  </LoadingProvider>,
);
