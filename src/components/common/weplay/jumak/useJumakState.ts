import { useEffect, useState } from "react";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  getJumakState,
  invalidateJumakState,
  type JumakState,
} from "../../../../lib/jumak";
import { canReadLessonManagement } from "../../../../lib/permissions";
import { getStudentRouteAccess } from "../../../../lib/studentMenuAccess";

export type JumakAccessStatus = "checking" | "open" | "closed" | "error";

/** One server check per account, semester and permission boundary. The
 * catalog and the game share it (see lib/jumak.ts); retry reads again. */
export default function useJumakState(
  portal: "student" | "teacher",
  enabled = true,
) {
  const {
    config,
    currentUser,
    userData,
    menuConfig,
    configReady,
    menuConfigReady,
    authGeneration,
    authPhase,
  } = useAuth();
  const allowed =
    authPhase === "ready" &&
    (portal === "teacher"
      ? canReadLessonManagement(userData, currentUser?.email)
      : !!(configReady && menuConfigReady) &&
        getStudentRouteAccess(
          { pathname: "/student/weplay", search: "?game=bbang-jumak" },
          config,
          menuConfig,
        ).allowed);
  const scope = JSON.stringify([
    portal,
    currentUser?.uid,
    authGeneration,
    config?.year,
    config?.semester,
    allowed,
    userData?.role,
    userData?.teacherPortalEnabled,
    userData?.staffPermissions,
    userData?.registrationApprovalStatus,
    userData?.enrollmentStatus,
  ]);
  const [attempt, setAttempt] = useState(0);
  const key = `${scope}/${attempt}`;
  const [state, setState] = useState<{
    key: string;
    status: JumakAccessStatus;
    data: JumakState | null;
  }>({ key: "", status: "checking", data: null });
  const active = enabled && allowed && !!currentUser && !!config;

  useEffect(() => {
    if (!active || !config) return;
    let live = true;
    getJumakState(config, scope).then(
      (data) => {
        if (live)
          setState({ key, status: data.enabled ? "open" : "closed", data });
      },
      (error: { code?: string }) => {
        const code = String(error?.code || "").replace(/^functions\//, "");
        if (live)
          setState({
            key,
            status:
              code === "permission-denied" || code === "failed-precondition"
                ? "closed"
                : "error",
            data: null,
          });
      },
    );
    return () => {
      live = false;
    };
  }, [key, active]);

  const current = !active
    ? { status: "closed" as const, data: null }
    : state.key === key
      ? state
      : { status: "checking" as const, data: null };
  return {
    status: current.status,
    data: current.data,
    scope,
    retry: () => {
      invalidateJumakState();
      setAttempt((value) => value + 1);
    },
    /** A teacher's saved choice replaces the shown state at once. */
    acceptSaved: (saved: { enabled: boolean; revision: number }) => {
      setState((previous) =>
        previous.key === key && previous.data?.manager
          ? {
              key,
              status: saved.enabled ? "open" : "closed",
              data: { ...previous.data, ...saved },
            }
          : previous,
      );
    },
    invalidate: () => {
      invalidateJumakState();
      setState({ key, status: "error", data: null });
    },
  };
}
