import { Link } from "react-router-dom";
import { useAuth } from "../../../../contexts/AuthContext";
import { getStudentMenuLabel } from "../../../../constants/menus";
import { STUDENT_POINT_TAB_LABELS } from "../../../../constants/pointLabels";
import PortalSubNavigation from "../../../../components/common/PortalSubNavigation";

type NavKey = "shop" | "auction" | "orders";

export default function StudentPointNavigation({
  activeTab,
  pageTitle,
  liveAuctions = 0,
}: {
  activeTab: NavKey;
  pageTitle: string;
  liveAuctions?: number;
}) {
  const { menuConfig } = useAuth();
  const label = (tab: NavKey) =>
    tab === "auction"
      ? "경매"
      : getStudentMenuLabel(
          menuConfig,
          `/student/points?tab=${tab}`,
          STUDENT_POINT_TAB_LABELS[tab],
        );
  const target = (tab: NavKey) =>
    tab === "auction"
      ? "/student/points?tab=shop&view=auction"
      : `/student/points?tab=${tab}`;
  return (
    <PortalSubNavigation
      title={pageTitle}
      activeLabel={label(activeTab)}
      variant="tabs"
    >
      {(["shop", "auction", "orders"] as const).map((tab) => (
        <Link
          key={tab}
          to={target(tab)}
          className={`teacher-settings-menu-item ${activeTab === tab ? "is-active" : ""}`}
          aria-current={activeTab === tab ? "page" : undefined}
        >
          {label(tab)}
          {tab === "auction" && liveAuctions > 0 && (
            <span
              className="wis-shop-nav-live"
              aria-label={`열린 경매 ${liveAuctions}건`}
            >
              {liveAuctions}
            </span>
          )}
        </Link>
      ))}
    </PortalSubNavigation>
  );
}
