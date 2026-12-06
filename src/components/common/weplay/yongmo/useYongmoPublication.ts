import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../../../contexts/AuthContext";
import { canReadLessonManagement } from "../../../../lib/permissions";
import { getStudentRouteAccess } from "../../../../lib/studentMenuAccess";
import {
  YONGMO_GAME_ID,
  getYongmoPublication,
  type YongmoPublication,
} from "../../../../lib/yongmoPublication";

type Status = "checking" | "open" | "closed" | "error";
const checking = { status: "checking" as Status, enabled: false, revision: 0 };

/**
 * Whether this account may see 용모파기 now. A student is admitted only by a
 * server answer that says it is open; a failed or missing answer keeps it shut.
 * Admission holds for this mounted view and its account, semester and
 * permissions; `recheck` asks again without disturbing a game being played.
 */
export default function useYongmoPublication(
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
          { pathname: "/student/weplay", search: `?game=${YONGMO_GAME_ID}` },
          config,
          menuConfig,
        ).allowed);
  const permissionScope = JSON.stringify([
    userData?.role,
    userData?.teacherPortalEnabled,
    userData?.staffPermissions,
    userData?.registrationApprovalStatus,
    userData?.enrollmentStatus,
  ]);
  const boundary = `${portal}/${currentUser?.uid}/${authGeneration}/${authPhase}/${config?.year}/${config?.semester}/${configReady}/${allowed}/${enabled}/${permissionScope}`;
  const entry = useRef({ boundary, serial: 0 });
  if (entry.current.boundary !== boundary)
    entry.current = { boundary, serial: entry.current.serial + 1 };
  // A permission lost and restored never brings back an earlier admission.
  const scope = `${boundary}/${entry.current.serial}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${scope}/${attempt}`;
  const request = useRef<{
    key: string;
    promise: Promise<YongmoPublication>;
  } | null>(null);
  const [state, setState] = useState({ key: "", ...checking });
  const rechecking = useRef(false);

  useEffect(() => {
    if (!enabled || !allowed || !currentUser || !configReady || !config) return;
    let active = true;
    // The same pending read survives React StrictMode's effect replay.
    if (request.current?.key !== requestKey)
      request.current = {
        key: requestKey,
        promise: getYongmoPublication(config),
      };
    void request.current.promise.then(
      (result) => {
        if (active && scopeRef.current === scope)
          setState({
            key: requestKey,
            ...result,
            status: result.enabled ? "open" : "closed",
          });
      },
      (error) => {
        if (active && scopeRef.current === scope)
          setState({
            key: requestKey,
            ...checking,
            status: error?.code === "permission-denied" ? "closed" : "error",
          });
      },
    );
    return () => {
      active = false;
    };
  }, [requestKey, allowed, configReady]);

  const current =
    !enabled || !allowed || !currentUser
      ? { ...checking, status: "closed" as Status }
      : state.key === requestKey
        ? state
        : checking;
  return {
    ...current,
    scope,
    retry: () => setAttempt((value) => value + 1),
    /**
     * Asks the server again and acts only on a clear "closed": a lost request
     * leaves the current admission as it is.
     */
    recheck: () => {
      if (rechecking.current || !config || state.key !== requestKey) return;
      if (state.status !== "open") return;
      rechecking.current = true;
      const asked = requestKey;
      void getYongmoPublication(config)
        .then(
          (result) => {
            if (!result.enabled && scopeRef.current === scope)
              setState((value) =>
                value.key === asked
                  ? { key: asked, ...result, status: "closed" }
                  : value,
              );
          },
          (error) => {
            if (
              error?.code === "permission-denied" &&
              scopeRef.current === scope
            )
              setState((value) =>
                value.key === asked
                  ? { key: asked, ...checking, status: "closed" }
                  : value,
              );
          },
        )
        .finally(() => {
          rechecking.current = false;
        });
    },
    acceptSaved: (result: YongmoPublication) => {
      if (portal === "teacher" && scopeRef.current === scope)
        setState({
          key: requestKey,
          ...result,
          status: result.enabled ? "open" : "closed",
        });
    },
    invalidate: () => {
      if (scopeRef.current === scope)
        setState({ key: requestKey, ...checking, status: "error" });
    },
  };
}
