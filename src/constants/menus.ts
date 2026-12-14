import {
  DEFAULT_WEPLAY_GAME_TITLE,
  normalizeWeplayGameTitle,
  WEPLAY_STUDENT_URL,
} from "../lib/weplayTitle";
import {
  STUDENT_AVATAR_SHOP_URL,
  TEACHER_AVATAR_SHOP_URL,
} from "../lib/avatarRoutes";

export interface MenuChild {
  name: string;
  nameCustomized?: boolean;
  url: string;
  hidden?: boolean;
  gameTitleCustomized?: boolean;
}

export interface MenuItem {
  name: string;
  nameCustomized?: boolean;
  url: string;
  icon: string;
  hidden?: boolean;
  children?: MenuChild[];
}

export type PortalType = "student" | "teacher";
export type MenuConfig = Record<PortalType, MenuItem[]> & {
  orderVersion?: number;
};

// Rising line chart: WsPI became its own top-level menu (2026-11-26).
const WISPI_MENU_ICON = "M4 19h16M6 16l4-5 3 3 5-7M15 7h3v3";

export const MENUS: MenuConfig = {
  orderVersion: 1,
  student: [
    {
      name: "학습",
      url: "/student/lesson/note",
      icon: "M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253",
      children: [
        { name: "수업 자료", url: "/student/lesson/note" },
        { name: "역사 사전", url: "/student/lesson/history-dictionary" },
        { name: "역사 지도", url: "/student/lesson/maps" },
        { name: "싱크 클라우드", url: "/student/lesson/think-cloud" },
      ],
    },
    {
      name: "평가",
      url: "/student/quiz",
      icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2",
      children: [
        { name: "문제 풀이", url: "/student/quiz" },
        { name: "역사교실", url: "/student/history-classroom" },
      ],
    },
    {
      name: "점수",
      url: "/student/score",
      icon: "M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z",
      children: [
        { name: "점수", url: "/student/score" },
        { name: "나의 성적 리포트", url: "/student/score/report" },
        { name: "내 수행평가 점수", url: "/student/score/performance" },
        {
          name: "내 정기시험 점수",
          url: "/student/score/written-exam",
        },
        { name: "정기 시험 답안", url: "/student/history" },
      ],
    },
    {
      name: "위플레이",
      url: "/student/weplay",
      icon: "M6 8h12l3 10-3 2-4-4h-4l-4 4-3-2L6 8zm1 3v4m-2-2h4m7-1h.01M18 14h.01",
      children: [
        { name: DEFAULT_WEPLAY_GAME_TITLE, url: WEPLAY_STUDENT_URL },
        { name: "마우저구 윷놀이", url: "/student/weplay?game=joseon-yut" },
        { name: "덩기덕 쿵더Rock", url: "/student/weplay?game=gungdeok-rock" },
        { name: "빵주모의 주막", url: "/student/weplay?game=bbang-jumak" },
        { name: "용모파기", url: "/student/weplay?game=yongmo-pagi" },
      ],
    },
    {
      name: "위스",
      url: "/student/points",
      icon: "M12 8c-2.761 0-5 1.567-5 3.5S9.239 15 12 15s5-1.567 5-3.5S14.761 8 12 8zm0 0V5m0 10v4m-7-7H3m18 0h-2",
      children: [
        { name: "내 위스", url: "/student/points" },
        { name: "명예의 전당", url: "/student/points?tab=hall-of-fame" },
        { name: "위스 상점", url: "/student/points?tab=shop" },
        { name: "아바타 상점", url: STUDENT_AVATAR_SHOP_URL },
        { name: "구매 내역", url: "/student/points?tab=orders" },
      ],
    },
    {
      name: "위스피(WsPI)",
      url: "/student/wispi",
      icon: WISPI_MENU_ICON,
      children: [
        { name: "주식 시장", url: "/student/wispi" },
        { name: "주식 계좌", url: "/student/wispi?tab=account" },
        { name: "환전소", url: "/student/wispi?tab=exchange" },
        { name: "투자 랭킹", url: "/student/wispi?tab=ranking" },
      ],
    },
    {
      name: "마이페이지",
      url: "/student/mypage",
      icon: "M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4.418 0-8 1.79-8 4v1h16v-1c0-2.21-3.582-4-8-4z",
      children: [
        { name: "내 정보", url: "/student/mypage" },
        { name: "아바타 옷장", url: "/student/mypage?menu=avatar" },
        { name: "내 성적", url: "/student/mypage?menu=score" },
        { name: "오답 노트", url: "/student/mypage?menu=wrong_note" },
      ],
    },
  ],
  teacher: [
    {
      name: "학습 자료 관리",
      url: "/teacher/lesson",
      icon: "M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253",
      children: [
        { name: "수업 자료", url: "/teacher/lesson" },
        { name: "역사 사전", url: "/teacher/lesson/history-dictionary" },
        { name: "역사 지도", url: "/teacher/lesson/maps" },
        { name: "사료 창고", url: "/teacher/lesson/source-archive" },
        { name: "싱크 클라우드 관리", url: "/teacher/lesson/think-cloud" },
      ],
    },
    {
      name: "평가 관리",
      url: "/teacher/quiz",
      icon: "M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z",
      children: [
        { name: "평가 관리", url: "/teacher/quiz" },
        { name: "역사교실", url: "/teacher/quiz/history-classroom" },
      ],
    },
    {
      name: "점수 관리",
      url: "/teacher/exam",
      icon: "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
      children: [
        { name: "평가 반영 비율", url: "/teacher/exam" },
        { name: "정기시험 답안", url: "/teacher/exam?tab=omr" },
        { name: "수행평가 점수 관리", url: "/teacher/exam?tab=performance" },
        {
          name: "정기시험 점수 관리",
          url: "/teacher/exam?tab=written-essay",
        },
      ],
    },
    {
      name: "위스",
      url: "/teacher/points",
      icon: "M12 8c-2.761 0-5 1.567-5 3.5S9.239 15 12 15s5-1.567 5-3.5S14.761 8 12 8zm0 0V5m0 10v4m-7-7H3m18 0h-2",
      children: [
        { name: "위스 현황·지급", url: "/teacher/points" },
        { name: "운영 정책", url: "/teacher/points?tab=policy" },
        { name: "명예의 전당 관리", url: "/teacher/points?tab=hall-of-fame" },
        { name: "위스 상점", url: "/teacher/points?tab=products" },
        { name: "아바타 상점", url: TEACHER_AVATAR_SHOP_URL },
        { name: "구매 요청 관리", url: "/teacher/points?tab=requests" },
      ],
    },
    {
      name: "위스피(WsPI)",
      url: "/teacher/wispi",
      icon: WISPI_MENU_ICON,
      children: [
        { name: "종목 관리", url: "/teacher/wispi" },
        { name: "환전소", url: "/teacher/wispi?tab=exchange" },
        { name: "시장 규칙", url: "/teacher/wispi?tab=rules" },
        { name: "주식 차트 관리", url: "/teacher/wispi?tab=preview" },
        { name: "학생 투자 현황", url: "/teacher/wispi?tab=investments" },
        { name: "대회", url: "/teacher/wispi?tab=contests" },
        { name: "주식 보고서", url: "/teacher/wispi?tab=reports" },
      ],
    },
    {
      name: "위플레이 관리",
      url: "/teacher/weplay",
      icon: "M6 8h12a3 3 0 013 3v6a2 2 0 01-3 1l-3-2H9l-3 2a2 2 0 01-3-1v-6a3 3 0 013-3zm1 2v4m-2-2h4m7 0h.01m3 2h.01",
    },
    {
      name: "학생 관리",
      url: "/teacher/students",
      icon: "M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z",
    },
    {
      name: "공부의 神문고",
      url: "/teacher/gongsinmoongo",
      icon: "M20 15a3 3 0 01-3 3H9l-5 3V6a3 3 0 013-3h10a3 3 0 013 3v9M9.5 8a2.5 2.5 0 015 0c0 2-2.5 2-2.5 3M12 14h.01",
    },
  ],
};

const deepCloneMenus = (menus: MenuConfig): MenuConfig =>
  JSON.parse(JSON.stringify(menus)) as MenuConfig;

const toSafeText = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

const LEGACY_MENU_URL_PREFIXES = [
  "/student/quiz/history2",
  "/teacher/quiz/history2",
  "/student/lesson/globe",
  "/teacher/lesson/globe",
];

const getLegacyCanonicalUrl = (pathOnly: string) => {
  if (
    pathOnly === "/student/quiz/history2" ||
    pathOnly.startsWith("/student/quiz/history2/")
  ) {
    return "/student/quiz";
  }
  if (
    pathOnly === "/teacher/quiz/history2" ||
    pathOnly.startsWith("/teacher/quiz/history2/")
  ) {
    return "/teacher/quiz";
  }
  return "";
};

const normalizeMenuUrl = (value: unknown) => {
  let raw = toSafeText(value);
  if (!raw) return "";

  const hashIndex = raw.indexOf("#");
  if (hashIndex >= 0) {
    const hashPath = raw.slice(hashIndex + 1).trim();
    raw = hashPath.startsWith("/") ? hashPath : raw.slice(0, hashIndex).trim();
  }

  if (raw.startsWith("#/")) {
    raw = raw.slice(1);
  }

  if (!raw.startsWith("/") && !/^[a-z]+:/i.test(raw)) {
    raw = `/${raw.replace(/^\/+/, "")}`;
  }

  const [pathPart, queryPart = ""] = raw.split("?");
  const normalizedPath =
    pathPart.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  const canonicalPath = getLegacyCanonicalUrl(normalizedPath) || normalizedPath;
  return queryPart && canonicalPath === normalizedPath
    ? `${canonicalPath}?${queryPart}`
    : canonicalPath;
};

const isLegacyRemovedUrl = (value: unknown) => {
  const normalized = normalizeMenuUrl(value);
  if (!normalized) return false;
  const [pathOnly, queryPart = ""] = normalized.split("?");
  if (
    pathOnly === "/student/points" &&
    new URLSearchParams(queryPart).get("tab") === "history"
  ) {
    return true;
  }
  // 2026-12-10: 지급 및 환수 merged into the 위스 현황·지급 screen.
  if (
    pathOnly === "/teacher/points" &&
    new URLSearchParams(queryPart).get("tab") === "grant"
  ) {
    return true;
  }
  return LEGACY_MENU_URL_PREFIXES.some(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
  );
};

const normalizeMenuName = (
  value: unknown,
  url: string,
  customized: boolean,
) => {
  const name = toSafeText(value);
  if (
    url === "/teacher/gongsinmoongo" &&
    ["공神문고", "공신문고"].includes(name)
  )
    return "공부의 神문고";
  if (customized) return name;
  if (url === "/teacher/points" && name === "위스 관리") return "위스";
  if (url === "/teacher/points" && name === "위스 현황")
    return "위스 현황·지급";
  if (url === "/student/mypage?menu=avatar" && name === "아바타 꾸미기")
    return "아바타 옷장";
  const [path, query = ""] = url.split("?");
  if (path === "/teacher/points") {
    const params = new URLSearchParams(query);
    if (params.get("tab") === "products") {
      if (params.get("shop") === "avatar" && name === "아바타 아이템 관리")
        return "아바타 상점";
      if (!params.has("shop") && name === "상품 관리") return "위스 상점";
    }
  }
  if (
    path === "/teacher/points" &&
    new URLSearchParams(query).get("tab") === "stocks" &&
    name === "위스 주식"
  )
    return "위스피(WsPI)";
  // 위스피 개편 (2026-12-02): 국내/해외 moved under one submenu each.
  if (url === "/teacher/wispi" && name === "국내 종목 관리") return "종목 관리";
  if (url === "/student/wispi" && name === "국내 주식") return "주식 시장";
  if (url === "/student/wispi?tab=exchange" && name === "환전") return "환전소";
  // Older settings overwrote both the score group and its first child.
  if (path === "/student/score" && name === "점수 계산기") return "점수";
  if (
    name === "지도" &&
    (path === "/student/lesson/maps" || path === "/teacher/lesson/maps")
  ) {
    return "역사 지도";
  }
  if (
    (path === "/student/points" || path === "/teacher/points") &&
    new URLSearchParams(query).get("tab") === "hall-of-fame" &&
    (name === "화랑의 전당" || name === "화랑의 전당 관리")
  ) {
    return name.replace("화랑의 전당", "명예의 전당");
  }
  return name;
};

const sanitizeChildren = (children: unknown): MenuChild[] => {
  if (!Array.isArray(children)) return [];
  return children
    .map((child) => {
      const url = normalizeMenuUrl((child as MenuChild)?.url);
      const nameCustomized = (child as MenuChild)?.nameCustomized === true;
      const name = normalizeMenuName(
        (child as MenuChild)?.name,
        url,
        nameCustomized,
      );
      const gameTitleCustomized =
        (child as MenuChild)?.gameTitleCustomized === true;
      return {
        name:
          url === WEPLAY_STUDENT_URL
            ? normalizeWeplayGameTitle(name, gameTitleCustomized)
            : name,
        url,
        ...(nameCustomized ? { nameCustomized: true } : {}),
        hidden: (child as MenuChild)?.hidden === true,
        ...(url === WEPLAY_STUDENT_URL ? { gameTitleCustomized } : {}),
      };
    })
    .filter(
      (child) => child.name && child.url && !isLegacyRemovedUrl(child.url),
    );
};

const mergeFallbackChildren = (
  items: MenuItem[],
  fallbackItems: MenuItem[],
): MenuItem[] => {
  return items.map((item) => {
    const fallbackItem = fallbackItems.find(
      (fallback) => fallback.url === item.url,
    );
    if (!fallbackItem?.children?.length) return item;

    const currentChildren = item.children || [];
    const mergedChildren = [...currentChildren];
    fallbackItem.children.forEach((fallbackChild) => {
      if (!mergedChildren.some((child) => child.url === fallbackChild.url)) {
        mergedChildren.push(fallbackChild);
      }
    });

    return {
      ...item,
      children: mergedChildren,
    };
  });
};

// Previously saved menu settings also converge on the tabbed workspace.
// Existing bookmarked tab URLs remain valid; unrelated custom links stay intact.
const consolidateAssessmentChildren = (item: MenuItem): MenuItem => {
  if (item.url !== "/teacher/quiz") return item;
  const isWorkspace = (child: MenuChild) => {
    const [path, query = ""] = child.url.split("?");
    const params = new URLSearchParams(query);
    return (
      path === "/teacher/quiz" &&
      [...params.keys()].every((key) => key === "tab") &&
      [null, "manage", "analysis", "log", "bank"].includes(params.get("tab"))
    );
  };
  const workspace = (item.children || []).filter(isWorkspace);
  if (!workspace.length) return item;
  const canonicalChild = workspace.find(
    (child) => child.url === "/teacher/quiz",
  );
  let inserted = false;
  return {
    ...item,
    children: (item.children || []).flatMap((child) => {
      if (!isWorkspace(child)) return [child];
      if (inserted) return [];
      inserted = true;
      return [
        {
          name: canonicalChild?.name || "평가 관리",
          ...(canonicalChild?.nameCustomized ? { nameCustomized: true } : {}),
          url: "/teacher/quiz",
          hidden: workspace.every((entry) => entry.hidden === true),
        },
      ];
    }),
  };
};

// 2026-12-02: the 해외 주식 / 해외 시장 submenus became the 국내/해외 switch of
// 주식 시장 and 종목 관리. A saved teacher menu gets 환전소 in the removed
// child's place; the student 환전 child is renamed by normalizeMenuName.
const consolidateWispiChildren = (
  item: MenuItem,
  portal: PortalType,
): MenuItem => {
  const wispiUrl = portal === "student" ? "/student/wispi" : "/teacher/wispi";
  if (item.url !== wispiUrl) return item;
  const overseasUrl = `${wispiUrl}?tab=overseas`;
  const exchangeUrl = `${wispiUrl}?tab=exchange`;
  const children = item.children || [];
  if (!children.some((child) => child.url === overseasUrl)) return item;
  const hasExchange = children.some((child) => child.url === exchangeUrl);
  return {
    ...item,
    children: children.flatMap((child) =>
      child.url !== overseasUrl
        ? [child]
        : portal === "teacher" && !hasExchange
          ? [{ name: "환전소", url: exchangeUrl, hidden: false }]
          : [],
    ),
  };
};

// 2026-12-14: 대회 joined the teacher WsPI tabs after 학생 투자 현황. A saved
// menu gets it in that place, as on the page, instead of after 주식 보고서.
const TEACHER_WISPI_CONTESTS_URL = "/teacher/wispi?tab=contests";
const addWispiContestsChild = (
  item: MenuItem,
  portal: PortalType,
): MenuItem => {
  if (portal !== "teacher" || item.url !== "/teacher/wispi") return item;
  const children = item.children || [];
  if (children.some((child) => child.url === TEACHER_WISPI_CONTESTS_URL))
    return item;
  const after = children.findIndex(
    (child) => child.url === "/teacher/wispi?tab=investments",
  );
  const before = children.findIndex(
    (child) => child.url === "/teacher/wispi?tab=reports",
  );
  const index = after >= 0 ? after + 1 : before >= 0 ? before : children.length;
  return {
    ...item,
    children: [
      ...children.slice(0, index),
      { name: "대회", url: TEACHER_WISPI_CONTESTS_URL, hidden: false },
      ...children.slice(index),
    ],
  };
};

export const cloneDefaultMenus = (): MenuConfig => deepCloneMenus(MENUS);

export const sanitizeMenuConfig = (raw: unknown): MenuConfig => {
  const fallback = cloneDefaultMenus();
  if (!raw || typeof raw !== "object") {
    return fallback;
  }

  const parsePortal = (portal: PortalType) => {
    const source = (raw as Record<string, unknown>)[portal];
    if (!Array.isArray(source)) {
      return fallback[portal];
    }

    const sanitized = source
      .map((item) => ({
        name: normalizeMenuName(
          (item as MenuItem)?.name,
          normalizeMenuUrl((item as MenuItem)?.url),
          (item as MenuItem)?.nameCustomized === true,
        ),
        ...((item as MenuItem)?.nameCustomized === true
          ? { nameCustomized: true }
          : {}),
        url: normalizeMenuUrl((item as MenuItem)?.url),
        icon: toSafeText((item as MenuItem)?.icon),
        ...((item as MenuItem)?.hidden === true ? { hidden: true } : {}),
        children: sanitizeChildren((item as MenuItem)?.children),
      }))
      .filter((item) => item.name && item.url && !isLegacyRemovedUrl(item.url))
      .map((item) =>
        portal === "teacher" ? consolidateAssessmentChildren(item) : item,
      )
      .map((item) => consolidateWispiChildren(item, portal))
      .map((item) => addWispiContestsChild(item, portal))
      .map((item) => ({
        ...item,
        icon:
          item.icon ||
          fallback[portal].find((x) => x.url === item.url)?.icon ||
          "",
      }));

    // 위스피 used to be a child of 위스 (2026-11-17). Saved menus keep their
    // own order and custom links, but that child moves to the new top-level
    // menu; a hidden old child or 위스 parent keeps WsPI hidden for students.
    const wispiUrl = portal === "student" ? "/student/wispi" : "/teacher/wispi";
    const isLegacyWispiChild = (url: string) =>
      portal === "student"
        ? url.split("?")[0] === "/student/wispi"
        : url === "/teacher/points?tab=stocks";
    let legacyWispiHidden = false;
    let legacyWispiName = "";
    const relocated = sanitized.map((item) => {
      const children = item.children || [];
      if (
        item.url === wispiUrl ||
        !children.some((child) => isLegacyWispiChild(child.url))
      )
        return item;
      legacyWispiHidden ||=
        item.hidden === true ||
        children.some(
          (child) => isLegacyWispiChild(child.url) && child.hidden === true,
        );
      legacyWispiName ||=
        children.find(
          (child) => isLegacyWispiChild(child.url) && child.nameCustomized,
        )?.name || "";
      return {
        ...item,
        children: children.filter((child) => !isLegacyWispiChild(child.url)),
      };
    });
    const withFallbackChildren = mergeFallbackChildren(
      relocated,
      fallback[portal],
    );
    const missingParents = fallback[portal].filter(
      (fallbackItem) =>
        !withFallbackChildren.some((item) => item.url === fallbackItem.url),
    );

    const merged = [...withFallbackChildren, ...missingParents];
    if (!sanitized.some((item) => item.url === wispiUrl)) {
      // First load after the move: place WsPI right after 위스, not last.
      const index = merged.findIndex((item) => item.url === wispiUrl);
      if (index >= 0) {
        const [wispi] = merged.splice(index, 1);
        const pointsUrl =
          portal === "student" ? "/student/points" : "/teacher/points";
        const after = merged.findIndex((item) => item.url === pointsUrl);
        merged.splice(after >= 0 ? after + 1 : merged.length, 0, {
          ...wispi,
          // A label the teacher gave the old child stays on the new menu.
          ...(legacyWispiName
            ? { name: legacyWispiName, nameCustomized: true }
            : {}),
          ...(legacyWispiHidden ? { hidden: true } : {}),
        });
      }
    }
    // Migrate only the previous default order. Saved custom orders and all
    // subsequent moves (including a deliberate return to the old order) survive.
    const previousStudentOrder = [
      "/student/lesson/note",
      "/student/quiz",
      "/student/score",
      "/student/points",
      "/student/mypage",
      "/student/weplay",
    ];
    const withoutWispi = merged.filter((item) => item.url !== wispiUrl);
    if (
      portal === "student" &&
      !(Number((raw as Record<string, unknown>).orderVersion) >= 1) &&
      withoutWispi.length === previousStudentOrder.length &&
      withoutWispi.every(
        (item, index) => item.url === previousStudentOrder[index],
      )
    ) {
      return fallback.student.map(
        (item) => merged.find((entry) => entry.url === item.url)!,
      );
    }
    return merged;
  };

  return {
    orderVersion: 1,
    student: parsePortal("student"),
    teacher: parsePortal("teacher"),
  };
};

/** A page can have its own heading until its sitemap entry is renamed. */
export const getStudentMenuLabel = (
  config: MenuConfig | null | undefined,
  url: string,
  fallback: string,
  level: "page" | "group" = "page",
) => {
  const findEntry = (items: MenuItem[]) =>
    (level === "page"
      ? items
          .flatMap((item) => item.children || [])
          .find((child) => child.url === url)
      : undefined) || items.find((item) => item.url === url);
  const entry = findEntry(config?.student || []);
  return entry &&
    (entry.nameCustomized || entry.name !== findEntry(MENUS.student)?.name)
    ? entry.name
    : fallback;
};
