import { archiveScope, isSemesterArchive } from "../lib/semesterArchive";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { User, onIdTokenChanged, signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, authPersistenceReady, db } from "../lib/firebase";
import { SystemConfig, InterfaceConfig, UserData } from "../types";
import {
  cloneDefaultMenus,
  sanitizeMenuConfig,
  type MenuConfig,
} from "../constants/menus";
import { markLoginPerf, measureLoginPerf } from "../lib/loginPerf";
import {
  invalidateApplicationSession,
  prepareApplicationSession,
} from "../lib/applicationSession";
import { clearDeviceSession } from "../lib/deviceSession";
import { invalidateWrittenExamAnalysisCache } from "../lib/writtenExamAnalysisCache";
import { clearAuthDeadline, setAuthDeadline } from "../lib/authDeadline";
import {
  AuthStartupController,
  type AuthPhase,
  type AuthStartupError,
  type AuthStartupState,
  type LoginBootstrap,
} from "../lib/authStartup";
import {
  invalidateSiteSettingDocCache,
  readFreshSiteSettingDoc,
} from "../lib/siteSettings";
import {
  subscribeMenuConfigUpdated,
  subscribeSystemConfigUpdated,
} from "../lib/appEvents";
import { keepSameSetting } from "../lib/settingsEquality";

interface AuthContextType {
  // Backward-compatible alias for legacy pages.
  user: User | null;
  currentUser: User | null;
  userData: UserData | null;
  // Backward-compatible alias for legacy pages.
  userConfig: SystemConfig | null;
  config: SystemConfig | null;
  configReady: boolean;
  menuConfig: MenuConfig | null;
  menuConfigReady: boolean;
  settingsLoadedAt: number;
  interfaceConfig: InterfaceConfig | null;
  interfaceConfigReady: boolean;
  loading: boolean;
  authPhase: AuthPhase;
  authError: AuthStartupError | null;
  authGeneration: number;
  onboardingUser: User | null;
  beginLoginFlow: (resume?: boolean) => number;
  isLoginFlowCurrent: (flow: number) => boolean;
  failLoginFlow: (flow: number, error: unknown) => void;
  abandonLoginFlow: (flow: number) => void;
  discardStaleLoginUser: (user: User, flow: number) => Promise<void>;
  claimLoginBootstrap: (user: User, flow: number) => Promise<LoginBootstrap>;
  isAuthAttemptCurrent: (generation: number, user: User) => boolean;
  assertAuthAttemptCurrent: (generation: number, user: User) => Promise<void>;
  waitForAuthProfile: (
    generation: number,
    user: User,
    matches: (profile: UserData) => boolean,
  ) => Promise<void>;
  retryAuth: () => Promise<void>;
  logout: () => Promise<void>;
  // true once a server answer arrived after the call; false when it could not
  // be reached. A failed re-read keeps the settings already confirmed.
  refreshConfig: () => Promise<boolean>;
  refreshMenuConfig: () => Promise<boolean>;
  refreshInterfaceConfig: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const DEFAULT_SYSTEM_CONFIG: SystemConfig = {
  year: "2026",
  semester: "1",
  showQuiz: true,
  showScore: true,
  showLesson: true,
};

const normalizeSystemConfig = (raw: SystemConfig | null): SystemConfig => {
  const year = String(raw?.year || "").trim();
  const semester = String(raw?.semester || "").trim();

  return {
    year: /^\d{4}$/.test(year) ? year : DEFAULT_SYSTEM_CONFIG.year,
    semester: semester === "2" ? "2" : DEFAULT_SYSTEM_CONFIG.semester,
    showQuiz: raw?.showQuiz !== false,
    showScore: raw?.showScore !== false,
    showLesson: raw?.showLesson !== false,
    ...(raw?.studentMenuVisibility
      ? { studentMenuVisibility: raw.studentMenuVisibility }
      : {}),
  };
};

const SETTINGS_READ_RETRY_DELAYS_MS = [400, 1200, 2500, 4000];
const SETTINGS_READ_RETRY_BUDGET_MS = 15_000;
// A settings answer fetched while the session was opening is used only this
// long after the server gave it: shorter than the layout's freshness window.
const SETTINGS_HEAD_START_MAX_AGE_MS = 4000;

interface SettingAnswer<T> {
  data: T | null;
  answeredAt: number;
}

const askSettingEarly = <T,>(docId: string): Promise<SettingAnswer<T>> => {
  const request = readFreshSiteSettingDoc<T>(docId).then((data) => ({
    data,
    answeredAt: Date.now(),
  }));
  // Nobody may be waiting for it; a refusal is simply asked again later.
  request.catch(() => undefined);
  return request;
};

// The early answer when it is there and recent; otherwise the usual read.
const readSettingFrom = async <T,>(
  early: Promise<SettingAnswer<T>> | null,
  docId: string,
  isCurrent: () => boolean,
): Promise<SettingAnswer<T>> => {
  if (early) {
    let answer: SettingAnswer<T> | null = null;
    let failure: unknown = null;
    try {
      answer = await early;
    } catch (error) {
      failure = error;
    }
    if (
      answer &&
      Date.now() - answer.answeredAt <= SETTINGS_HEAD_START_MAX_AGE_MS
    )
      return answer;
    // The attempt it was asked for is over: read nothing more for it.
    if (!isCurrent())
      throw failure ?? new Error("Settings head start is no longer current.");
  }
  const data = await readSettingWithRetry<T>(docId, isCurrent);
  return { data, answeredAt: Date.now() };
};

// A server read is refused at once while the SDK is still reconnecting: a tab
// that just came back, a changed network. Ask again a few times before the
// settings count as unreadable. A rejected permission is never asked again.
const readSettingWithRetry = async <T,>(
  docId: string,
  isCurrent: () => boolean,
): Promise<T | null> => {
  const startedAt = Date.now();
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await readFreshSiteSettingDoc<T>(docId);
    } catch (error) {
      const code = String((error as { code?: string })?.code || "");
      const delay = SETTINGS_READ_RETRY_DELAYS_MS[attempt];
      if (
        delay === undefined ||
        !isCurrent() ||
        code.includes("permission-denied") ||
        code.includes("unauthenticated") ||
        Date.now() - startedAt + delay > SETTINGS_READ_RETRY_BUDGET_MS
      )
        throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
      if (!isCurrent()) throw error;
    }
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [startup, setStartup] = useState<AuthStartupState>({
    phase: "resolving",
    generation: 0,
    currentUser: null,
    onboardingUser: null,
    userData: null,
    error: null,
  });
  const { currentUser, userData } = startup;
  const loading = ["resolving", "opening-session", "loading-profile"].includes(
    startup.phase,
  );
  const startupControllerRef = useRef<AuthStartupController | null>(null);
  const authGenerationRef = useRef(0);
  const authPhaseRef = useRef<AuthPhase>("resolving");
  const readyUserRef = useRef<User | null>(null);
  const perfPhasesRef = useRef(new Set<string>());
  const [config, setConfig] = useState<SystemConfig | null>(null);
  const [configReady, setConfigReady] = useState(false);
  const [configLoadedAt, setConfigLoadedAt] = useState(0);
  const [menuConfig, setMenuConfig] = useState<MenuConfig | null>(null);
  const [menuConfigReady, setMenuConfigReady] = useState(false);
  const [menuConfigLoadedAt, setMenuConfigLoadedAt] = useState(0);
  const [interfaceConfig, setInterfaceConfig] =
    useState<InterfaceConfig | null>(null);
  const [interfaceConfigReady, setInterfaceConfigReady] = useState(false);
  const interfaceRequestRef = useRef(0);

  const systemConfigLoadRef = useRef<Promise<boolean> | null>(null);
  const menuConfigLoadRef = useRef<Promise<boolean> | null>(null);
  const systemRequestRef = useRef(0);
  const menuRequestRef = useRef(0);
  // When the server last confirmed each setting, by a read or by a listener.
  const configConfirmedAtRef = useRef(0);
  const menuConfirmedAtRef = useRef(0);
  const [settingsSubscriptionRevision, setSettingsSubscriptionRevision] =
    useState(0);
  const settingsListenerFailedRef = useRef(false);
  // Settings asked for while the session of one sign-in attempt was opening.
  const settingsHeadStartRef = useRef<{
    user: User;
    generation: number;
    config: Promise<SettingAnswer<SystemConfig>> | null;
    menu: Promise<SettingAnswer<MenuConfig>> | null;
  } | null>(null);
  // The sign-in attempt whose head start already asked for the public
  // interface settings again.
  const interfaceHeadStartRef = useRef(0);

  const loadPublicInterfaceConfig = useCallback(async (): Promise<boolean> => {
    const request = ++interfaceRequestRef.current;
    setInterfaceConfigReady(false);
    try {
      const data = await readSettingWithRetry<InterfaceConfig>(
        "interface_config",
        () => request === interfaceRequestRef.current,
      );
      if (request !== interfaceRequestRef.current) return false;
      const next = data || ({} as InterfaceConfig);
      setInterfaceConfig((previous) => keepSameSetting(previous, next));
      setInterfaceConfigReady(true);
      markLoginPerf("westory-interface-config-ready");
      return true;
    } catch (e) {
      if (request !== interfaceRequestRef.current) return false;
      console.error("Failed to load interface config");
      setInterfaceConfig(null);
      setInterfaceConfigReady(true);
      return false;
    }
  }, []);

  const loadAuthedSystemConfig = useCallback(
    async (
      user: User | null,
      generation = authGenerationRef.current,
    ): Promise<boolean> => {
      if (!user) {
        systemConfigLoadRef.current = null;
        configConfirmedAtRef.current = 0;
        setConfig(null);
        setConfigReady(false);
        setConfigLoadedAt(0);
        return false;
      }

      if (authPhaseRef.current !== "ready") return false;
      if (systemConfigLoadRef.current) {
        return systemConfigLoadRef.current;
      }

      const request = ++systemRequestRef.current;
      const startedAt = Date.now();
      const current = () =>
        request === systemRequestRef.current &&
        auth.currentUser === user &&
        authGenerationRef.current === generation &&
        authPhaseRef.current === "ready";
      const held = settingsHeadStartRef.current;
      const early =
        held && held.user === user && held.generation === generation
          ? held.config
          : null;
      if (early && held) held.config = null;
      const promise = (async () => {
        try {
          const { data, answeredAt } = await readSettingFrom<SystemConfig>(
            early,
            "config",
            current,
          );
          // A listener that answered meanwhile is the newer server answer.
          if (!current()) return configConfirmedAtRef.current >= startedAt;
          const next = normalizeSystemConfig(data);
          setConfig((previous) => keepSameSetting(previous, next));
          setConfigReady(true);
          setConfigLoadedAt(answeredAt);
          configConfirmedAtRef.current = answeredAt;
          markLoginPerf("westory-auth-config-ready");
          return true;
        } catch (e) {
          if (!current()) return configConfirmedAtRef.current >= startedAt;
          console.error("Failed to load system config");
          // Only a first load has nothing to show. A re-read that could not
          // reach the server keeps the settings it already confirmed.
          setConfigReady(true);
          setConfigLoadedAt((previous) => previous || Date.now());
          return false;
        }
      })();

      systemConfigLoadRef.current = promise;
      try {
        return await promise;
      } finally {
        if (systemConfigLoadRef.current === promise)
          systemConfigLoadRef.current = null;
      }
    },
    [],
  );

  const loadAuthedMenuConfig = useCallback(
    async (
      user: User | null,
      generation = authGenerationRef.current,
    ): Promise<boolean> => {
      if (!user) {
        menuConfigLoadRef.current = null;
        menuConfirmedAtRef.current = 0;
        setMenuConfig(null);
        setMenuConfigReady(false);
        setMenuConfigLoadedAt(0);
        return false;
      }

      if (authPhaseRef.current !== "ready") return false;
      if (menuConfigLoadRef.current) {
        return menuConfigLoadRef.current;
      }

      const request = ++menuRequestRef.current;
      const startedAt = Date.now();
      const current = () =>
        request === menuRequestRef.current &&
        auth.currentUser === user &&
        authGenerationRef.current === generation &&
        authPhaseRef.current === "ready";
      const held = settingsHeadStartRef.current;
      const early =
        held && held.user === user && held.generation === generation
          ? held.menu
          : null;
      if (early && held) held.menu = null;
      const promise = (async () => {
        try {
          const { data, answeredAt } = await readSettingFrom<MenuConfig>(
            early,
            "menu_config",
            current,
          );
          if (!current()) return menuConfirmedAtRef.current >= startedAt;
          const next = data ? sanitizeMenuConfig(data) : cloneDefaultMenus();
          setMenuConfig((previous) => keepSameSetting(previous, next));
          setMenuConfigReady(true);
          setMenuConfigLoadedAt(answeredAt);
          menuConfirmedAtRef.current = answeredAt;
          return true;
        } catch (e) {
          if (!current()) return menuConfirmedAtRef.current >= startedAt;
          console.error("Failed to load menu config");
          setMenuConfigReady(true);
          setMenuConfigLoadedAt((previous) => previous || Date.now());
          return false;
        }
      })();

      menuConfigLoadRef.current = promise;
      try {
        return await promise;
      } finally {
        if (menuConfigLoadRef.current === promise)
          menuConfigLoadRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    void loadPublicInterfaceConfig();
  }, [loadPublicInterfaceConfig]);

  useEffect(() => {
    const controller = new AuthStartupController(
      {
        currentUser: () => auth.currentUser,
        prepareSession: (user, options) =>
          prepareApplicationSession(user, options),
        listenProfile: (user, next, error) =>
          onSnapshot(
            doc(db, "users", user.uid),
            { includeMetadataChanges: true },
            (snapshot) =>
              next({
                exists: snapshot.exists(),
                data: snapshot.exists() ? (snapshot.data() as UserData) : null,
                fromCache: snapshot.metadata.fromCache,
                hasPendingWrites: snapshot.metadata.hasPendingWrites,
              }),
            error,
          ),
        change: (state) => {
          const retainedReadyUser =
            state.phase === "ready" &&
            state.currentUser !== null &&
            readyUserRef.current === state.currentUser;
          const lostReadyProfile =
            authPhaseRef.current === "ready" && state.phase !== "ready";
          if (
            lostReadyProfile ||
            (readyUserRef.current &&
              readyUserRef.current.uid !== state.currentUser?.uid)
          )
            invalidateWrittenExamAnalysisCache();
          authPhaseRef.current = state.phase;
          readyUserRef.current =
            state.phase === "ready" ? state.currentUser : null;
          if (
            authGenerationRef.current !== state.generation ||
            lostReadyProfile
          ) {
            authGenerationRef.current = state.generation;
            perfPhasesRef.current.clear();
            systemConfigLoadRef.current = null;
            menuConfigLoadRef.current = null;
            if (!retainedReadyUser) {
              configConfirmedAtRef.current = 0;
              menuConfirmedAtRef.current = 0;
              setConfig(null);
              setConfigReady(false);
              setConfigLoadedAt(0);
              setMenuConfig(null);
              setMenuConfigReady(false);
              setMenuConfigLoadedAt(0);
            }
          }
          setStartup(state);
        },
        // The settings may be read by any signed-in school account. Once
        // the server has confirmed this account's approved profile, ask for
        // them while the session is still opening instead of after it. They
        // are applied only when this attempt is ready.
        sessionOpening: (user, generation) => {
          settingsHeadStartRef.current = {
            user,
            generation,
            config: askSettingEarly<SystemConfig>("config"),
            menu: askSettingEarly<MenuConfig>("menu_config"),
          };
          interfaceHeadStartRef.current = generation;
          void loadPublicInterfaceConfig();
        },
        sessionReady: (user, generation) => {
          void Promise.all([
            loadAuthedSystemConfig(user, generation),
            loadAuthedMenuConfig(user, generation),
            // The head start of this attempt already asked for it again.
            ...(interfaceHeadStartRef.current === generation
              ? []
              : [loadPublicInterfaceConfig()]),
          ]);
        },
        mark: (phase, generation) => {
          if (perfPhasesRef.current.has(phase)) return;
          perfPhasesRef.current.add(phase);
          markLoginPerf(`westory-auth-${phase}`, {
            attempt: generation,
            phase,
          });
          if (phase === "opening-session") {
            measureLoginPerf(
              "westory-auth-token",
              "westory-auth-resolving",
              "westory-auth-opening-session",
            );
          } else if (phase === "loading-profile") {
            measureLoginPerf(
              "westory-auth-session",
              "westory-auth-opening-session",
              "westory-auth-loading-profile",
            );
          }
          if (phase === "ready" || phase === "onboarding") {
            measureLoginPerf(
              "westory-auth-profile",
              "westory-auth-loading-profile",
              `westory-auth-${phase}`,
            );
            measureLoginPerf(
              "westory-auth-bootstrap",
              "westory-auth-opening-session",
              `westory-auth-${phase}`,
            );
          }
        },
        setTimer: setAuthDeadline,
        clearTimer: clearAuthDeadline,
      },
      authGenerationRef.current + 1,
    );
    startupControllerRef.current = controller;
    void authPersistenceReady.catch(() => undefined);
    let observedUser: User | null = null;
    const unsubscribe = onIdTokenChanged(
      auth,
      (user) => {
        if (observedUser && observedUser !== user)
          invalidateApplicationSession(observedUser);
        observedUser = user;
        markLoginPerf("westory-auth-current-user-resolved", {
          hasUser: !!user,
        });
        measureLoginPerf(
          "westory-auth-init",
          "westory-app-load-start",
          "westory-auth-current-user-resolved",
        );
        void controller.observe(user);
      },
      (error) => {
        controller.observerFailed(error);
      },
    );
    return () => {
      controller.dispose();
      if (startupControllerRef.current === controller)
        startupControllerRef.current = null;
      unsubscribe();
    };
  }, [loadAuthedMenuConfig, loadAuthedSystemConfig, loadPublicInterfaceConfig]);

  useEffect(() => {
    if (!loading && currentUser && !configReady) {
      void loadAuthedSystemConfig(currentUser);
    }
    if (!loading && currentUser && !menuConfigReady) {
      void loadAuthedMenuConfig(currentUser);
    }
  }, [
    configReady,
    currentUser,
    loadAuthedMenuConfig,
    loadAuthedSystemConfig,
    menuConfigReady,
    loading,
  ]);

  useEffect(
    () =>
      subscribeSystemConfigUpdated(() => {
        if (auth.currentUser) {
          invalidateSiteSettingDocCache("config");
          void loadAuthedSystemConfig(auth.currentUser);
        }
      }),
    [],
  );

  // Only server-confirmed settings may open student surfaces. Listen for the
  // teacher's changes even while a student stays on the same page.
  useEffect(() => {
    if (
      startup.phase !== "ready" ||
      !currentUser ||
      !configReady ||
      !menuConfigReady
    )
      return;
    let active = true;
    settingsListenerFailedRef.current = false;
    // A reconnect or a repeated read delivers the same content again. Keep the
    // object consumers already hold so only a real change reloads their data.
    const subscriptions = [
      onSnapshot(
        doc(db, "site_settings", "config"),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (
            !active ||
            snapshot.metadata.fromCache ||
            snapshot.metadata.hasPendingWrites
          )
            return;
          systemRequestRef.current += 1;
          const next = normalizeSystemConfig(
            snapshot.exists() ? (snapshot.data() as SystemConfig) : null,
          );
          setConfig((previous) => keepSameSetting(previous, next));
          setConfigLoadedAt(Date.now());
          configConfirmedAtRef.current = Date.now();
        },
        () => {
          if (active) {
            settingsListenerFailedRef.current = true;
            systemRequestRef.current += 1;
            setConfig(null);
          }
        },
      ),
      onSnapshot(
        doc(db, "site_settings", "menu_config"),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (
            !active ||
            snapshot.metadata.fromCache ||
            snapshot.metadata.hasPendingWrites
          )
            return;
          menuRequestRef.current += 1;
          const next = sanitizeMenuConfig(snapshot.data());
          setMenuConfig((previous) => keepSameSetting(previous, next));
          setMenuConfigLoadedAt(Date.now());
          menuConfirmedAtRef.current = Date.now();
        },
        () => {
          if (active) {
            settingsListenerFailedRef.current = true;
            menuRequestRef.current += 1;
            setMenuConfig(null);
          }
        },
      ),
      onSnapshot(
        doc(db, "site_settings", "interface_config"),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (
            !active ||
            snapshot.metadata.fromCache ||
            snapshot.metadata.hasPendingWrites
          )
            return;
          interfaceRequestRef.current += 1;
          const next = (snapshot.data() || {}) as InterfaceConfig;
          setInterfaceConfig((previous) => keepSameSetting(previous, next));
          setInterfaceConfigReady(true);
        },
        () => {
          if (active) {
            settingsListenerFailedRef.current = true;
            interfaceRequestRef.current += 1;
            setInterfaceConfig(null);
            setInterfaceConfigReady(true);
          }
        },
      ),
    ];
    return () => {
      active = false;
      subscriptions.forEach((unsubscribe) => unsubscribe());
    };
  }, [
    startup.phase,
    currentUser,
    configReady,
    menuConfigReady,
    settingsSubscriptionRevision,
  ]);

  useEffect(
    () =>
      subscribeMenuConfigUpdated(() => {
        if (auth.currentUser) {
          invalidateSiteSettingDocCache("menu_config");
          void loadAuthedMenuConfig(auth.currentUser);
        }
      }),
    [],
  );

  const logout = async () => {
    const user = auth.currentUser;
    if (user) clearDeviceSession(user.uid);
    invalidateApplicationSession(user);
    startupControllerRef.current?.invalidate();
    await signOut(auth);
  };

  const beginLoginFlow = useCallback(
    (resume = false) =>
      startupControllerRef.current?.beginLoginFlow(resume) ?? -1,
    [],
  );
  const isLoginFlowCurrent = useCallback(
    (flow: number) =>
      startupControllerRef.current?.isLoginFlowCurrent(flow) === true,
    [],
  );
  const failLoginFlow = useCallback(
    (flow: number, error: unknown) =>
      startupControllerRef.current?.failLoginFlow(flow, error),
    [],
  );
  const claimLoginBootstrap = useCallback((user: User, flow: number) => {
    const controller = startupControllerRef.current;
    if (!controller)
      return Promise.reject(new Error("로그인 상태를 확인하지 못했습니다."));
    return controller.claimLoginBootstrap(user, flow);
  }, []);
  const abandonLoginFlow = useCallback(
    (flow: number) => startupControllerRef.current?.abandonLoginFlow(flow),
    [],
  );
  const discardStaleLoginUser = useCallback(
    async (user: User, flow: number) => {
      const controller = startupControllerRef.current;
      if (!controller?.rejectStaleAcquisition(user, flow)) return;
      await signOut(auth);
    },
    [],
  );
  const isAuthAttemptCurrent = useCallback(
    (generation: number, user: User) =>
      startupControllerRef.current?.isCurrent(generation, user) === true,
    [],
  );
  const assertAuthAttemptCurrent = useCallback(
    async (generation: number, user: User) => {
      const controller = startupControllerRef.current;
      if (!controller) throw new Error("로그인 상태가 변경되었습니다.");
      await controller.assertCurrent(generation, user);
    },
    [],
  );
  const retryAuth = useCallback(async () => {
    await startupControllerRef.current?.retry();
  }, []);
  const waitForAuthProfile = useCallback(
    async (
      generation: number,
      user: User,
      matches: (profile: UserData) => boolean,
    ) => {
      const controller = startupControllerRef.current;
      if (!controller) throw new Error("로그인 상태가 변경되었습니다.");
      await controller.waitForProfile(generation, user, matches);
    },
    [],
  );

  const refreshConfig = useCallback(async () => {
    // Live listeners keep delivering server changes; attaching them again on
    // every refresh only repeats their reads. A listener that ended with an
    // error receives no further events, so only then start new ones.
    if (settingsListenerFailedRef.current) {
      settingsListenerFailedRef.current = false;
      setSettingsSubscriptionRevision((value) => value + 1);
    }
    invalidateSiteSettingDocCache("config");
    systemConfigLoadRef.current = null;
    return loadAuthedSystemConfig(currentUser);
  }, [currentUser, loadAuthedSystemConfig]);

  const refreshMenuConfig = useCallback(async () => {
    invalidateSiteSettingDocCache("menu_config");
    menuConfigLoadRef.current = null;
    return loadAuthedMenuConfig(currentUser);
  }, [currentUser, loadAuthedMenuConfig]);

  const refreshInterfaceConfig = useCallback(async () => {
    invalidateSiteSettingDocCache("interface_config");
    await loadPublicInterfaceConfig();
  }, [loadPublicInterfaceConfig]);

  const settingsLoadedAt =
    configReady && menuConfigReady
      ? Math.min(configLoadedAt || 0, menuConfigLoadedAt || 0)
      : 0;

  const effectiveConfig = React.useMemo(
    () =>
      config && isSemesterArchive && archiveScope
        ? { ...config, ...archiveScope }
        : config,
    [config],
  );
  const value = {
    user: currentUser,
    currentUser,
    userData,
    userConfig: effectiveConfig,
    config: effectiveConfig,
    configReady,
    menuConfig,
    menuConfigReady,
    settingsLoadedAt,
    interfaceConfig,
    interfaceConfigReady,
    loading,
    authPhase: startup.phase,
    authError: startup.error,
    authGeneration: startup.generation,
    onboardingUser: startup.onboardingUser,
    beginLoginFlow,
    isLoginFlowCurrent,
    failLoginFlow,
    abandonLoginFlow,
    discardStaleLoginUser,
    claimLoginBootstrap,
    isAuthAttemptCurrent,
    assertAuthAttemptCurrent,
    waitForAuthProfile,
    retryAuth,
    logout,
    refreshConfig,
    refreshMenuConfig,
    refreshInterfaceConfig,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
