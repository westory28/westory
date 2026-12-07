import type { User } from "firebase/auth";
import type { UserData } from "../types";
import { normalizeStaffPermissions } from "./permissions";
import { isStudentRegistrationPending } from "./studentRegistrationStatus";

// Include mobile persistence, redirect restoration and the server handshake.
// A short page deadline must not discard an otherwise valid mobile sign-in.
export const AUTH_STARTUP_DEADLINE_MS = 60_000;
const TRANSIENT_RETRY_DELAYS_MS = [1_000, 3_000];
export type AuthPhase =
  | "resolving"
  | "opening-session"
  | "loading-profile"
  | "ready"
  | "onboarding"
  | "registration-pending"
  | "signed-out"
  | "error";
export interface AuthStartupError {
  code: string;
  message: string;
  retryable: boolean;
}
export interface AuthStartupState {
  phase: AuthPhase;
  generation: number;
  currentUser: User | null;
  onboardingUser: User | null;
  userData: UserData | null;
  error: AuthStartupError | null;
}
export interface LoginBootstrap {
  generation: number;
  user: User;
  authTime: number;
  profile: UserData | null;
}
export interface ProfileSnapshot {
  exists: boolean;
  data: Partial<UserData> | null;
  fromCache: boolean;
  hasPendingWrites: boolean;
}
interface Dependencies {
  currentUser: () => User | null;
  prepareSession: (
    user: User,
    options: { fresh: boolean; isCurrent: () => boolean },
  ) => Promise<void>;
  listenProfile: (
    user: User,
    next: (snapshot: ProfileSnapshot) => void,
    error: (error: unknown) => void,
  ) => () => void;
  change: (state: AuthStartupState) => void;
  sessionReady: (user: User, generation: number) => void;
  /**
   * Optional head start: the server has confirmed an approved profile for this
   * user and the session is still opening. Whatever it begins must be safe to
   * throw away: it grants nothing, and nothing it fetched is shown before
   * sessionReady.
   */
  sessionOpening?: (user: User, generation: number) => void;
  mark: (phase: string, generation: number) => void;
  setTimer: (callback: () => void, delay: number) => number;
  clearTimer: (timer: number) => void;
}
interface Attempt {
  generation: number;
  user: User;
  authTime: number | null;
  claimedBy: number | null;
  participants: Set<number>;
  settled: boolean;
  promise: Promise<LoginBootstrap>;
  resolve: (result: LoginBootstrap) => void;
  reject: (error: Error) => void;
  retainedState: AuthStartupState | null;
}

export const authStartupFailure = (error: unknown): AuthStartupError => {
  const failure = error as {
    code?: string;
    details?: { reason?: string; policy?: { emailPatternLabel?: string } };
  };
  const code = String(failure?.code || "auth/startup-failed");
  const reason = String(failure?.details?.reason || "");
  if (reason === "STUDENT_REGISTRATION_EMAIL_NOT_ALLOWED") {
    const label = failure.details?.policy?.emailPatternLabel;
    return {
      code,
      message:
        typeof label === "string" &&
        /^[0-9]{3}NNNN@yongshin-ms\.ms\.kr$/.test(label)
          ? `신규 가입은 ${label} 형식의 학교 계정만 가능합니다. 로그인 계정을 확인해 주세요.`
          : "신규 가입 기준에 맞지 않는 학교 계정입니다. 선생님에게 확인해 주세요.",
      retryable: false,
    };
  }
  if (reason === "APP_CHECK_REQUIRED") {
    return {
      code,
      message:
        "접속 환경을 확인하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.",
      retryable: true,
    };
  }
  if (reason === "SESSION_AUTHORITY_CONFIG_INVALID") {
    return {
      code,
      message: "서버 연결을 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      retryable: true,
    };
  }
  if (
    code.includes("unauthenticated") ||
    [
      "auth/user-disabled",
      "auth/user-token-expired",
      "auth/invalid-user-token",
      "auth/user-not-found",
    ].includes(code) ||
    reason.startsWith("SESSION_") ||
    reason === "RECENT_AUTH_REQUIRED"
  ) {
    return {
      code,
      message: "로그인 세션을 확인하지 못했습니다. 다시 로그인해 주세요.",
      retryable: false,
    };
  }
  if (code.includes("permission-denied")) {
    return {
      code,
      message: "이 계정으로 접근할 수 없습니다. 로그인 계정을 확인해 주세요.",
      retryable: false,
    };
  }
  return {
    code,
    message:
      code === "auth/startup-timeout"
        ? "로그인 확인이 지연되고 있습니다. 연결을 확인한 뒤 다시 시도해 주세요."
        : "로그인 정보를 확인하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.",
    retryable: true,
  };
};
// Retry transport failures only. A revoked credential, rejected permission or
// session fence must still remove access immediately, regardless of its code.
const isTransientAuthFailure = (error: unknown) => {
  const failure = error as { code?: string; details?: { reason?: string } };
  const reason = String(failure?.details?.reason || "");
  if (
    reason &&
    ![
      "SESSION_AUTHORITY_CONFIG_INVALID",
      "maintenance-config-read-failed",
      "maintenance-profile-read-failed",
    ].includes(reason)
  )
    return false;
  return [
    "auth/network-request-failed",
    "unavailable",
    "deadline-exceeded",
    "aborted",
    "resource-exhausted",
    "internal",
  ].includes(
    String(failure?.code || "").replace(/^(functions|firestore)\//, ""),
  );
};
const failureError = (failure: AuthStartupError) =>
  Object.assign(new Error(failure.message), { code: failure.code });
const staleError = () =>
  Object.assign(new Error("로그인 상태가 변경되었습니다."), {
    code: "auth/stale-attempt",
  });

// This owns one startup operation, not a cache of successful server sessions.
// Login may consume that operation's result once. A retry always opens a new
// operation and performs a fresh server handshake.
export class AuthStartupController {
  private generation = 0;
  private observation = 0;
  private flow = 0;
  private enrolledFlow: number | null = null;
  private interactiveFlow: number | null = null;
  private active = true;
  private locked = false;
  private timer: number | null = null;
  private stopProfile: (() => void) | null = null;
  private attempt: Attempt | null = null;
  private state: AuthStartupState;
  private waiters = new Set<(state: AuthStartupState) => void>();
  private pendingRetries = new Set<() => void>();

  constructor(
    private readonly deps: Dependencies,
    initialGeneration = 0,
  ) {
    this.generation = initialGeneration;
    this.state = this.empty("resolving");
    this.publish(this.state);
    this.armDeadline(this.generation);
  }

  private empty(phase: AuthPhase, error: AuthStartupError | null = null) {
    return {
      phase,
      generation: this.generation,
      currentUser: null,
      onboardingUser: null,
      userData: null,
      error,
    } satisfies AuthStartupState;
  }
  private publish(state: AuthStartupState) {
    this.state = state;
    this.deps.change(state);
    this.deps.mark(state.phase, state.generation);
    for (const notify of this.waiters) notify(state);
  }
  private clearDeadline() {
    if (this.timer !== null) this.deps.clearTimer(this.timer);
    this.timer = null;
  }
  private armDeadline(generation: number) {
    this.clearDeadline();
    this.timer = this.deps.setTimer(() => {
      if (!this.active || this.generation !== generation) return;
      this.fail(generation, { code: "auth/startup-timeout" });
    }, AUTH_STARTUP_DEADLINE_MS);
  }
  private supersede() {
    this.generation += 1;
    this.observation += 1;
    this.clearDeadline();
    for (const cancel of this.pendingRetries) cancel();
    this.pendingRetries.clear();
    this.stopProfile?.();
    this.stopProfile = null;
    if (this.attempt && !this.attempt.settled) {
      this.attempt.settled = true;
      this.attempt.reject(staleError());
    }
    this.attempt = null;
    for (const notify of this.waiters) notify(this.empty("resolving"));
  }
  private waitForRetry(delay: number, current: () => boolean) {
    return new Promise<void>((resolve, reject) => {
      const cancel = () => {
        this.deps.clearTimer(timer);
        this.pendingRetries.delete(cancel);
        reject(staleError());
      };
      const timer = this.deps.setTimer(() => {
        this.pendingRetries.delete(cancel);
        if (current()) resolve();
        else reject(staleError());
      }, delay);
      this.pendingRetries.add(cancel);
    });
  }
  private async withTransientRecovery<T>(
    operation: () => Promise<T>,
    current: () => boolean,
  ): Promise<T> {
    for (let retry = 0; ; retry++) {
      if (!current()) throw staleError();
      try {
        return await operation();
      } catch (error) {
        if (
          !current() ||
          !isTransientAuthFailure(error) ||
          retry >= TRANSIENT_RETRY_DELAYS_MS.length
        )
          throw error;
        await this.waitForRetry(TRANSIENT_RETRY_DELAYS_MS[retry], current);
      }
    }
  }
  private fail(generation: number, error: unknown) {
    if (!this.active || this.generation !== generation) return;
    const failure = authStartupFailure(error);
    this.flow += 1;
    this.enrolledFlow = null;
    this.interactiveFlow = null;
    const attempt = this.attempt;
    if (attempt && !attempt.settled) {
      attempt.settled = true;
      attempt.reject(failureError(failure));
    }
    this.supersede();
    this.locked = true;
    this.publish(this.empty("error", failure));
  }

  isCurrent = (generation: number, user: User) =>
    this.active &&
    !this.locked &&
    this.generation === generation &&
    this.attempt?.user === user &&
    this.deps.currentUser() === user;

  assertCurrent = async (generation: number, user: User) => {
    if (!this.isCurrent(generation, user)) throw staleError();
    let timer: number | null = null;
    const token = await Promise.race([
      this.withTransientRecovery(
        () => user.getIdTokenResult(),
        () => this.isCurrent(generation, user),
      ),
      new Promise<never>((_, reject) => {
        timer = this.deps.setTimer(() => {
          const error = { code: "auth/startup-timeout" };
          this.fail(generation, error);
          reject(failureError(authStartupFailure(error)));
        }, AUTH_STARTUP_DEADLINE_MS);
      }),
    ]).finally(() => {
      if (timer !== null) this.deps.clearTimer(timer);
    });
    if (!this.isCurrent(generation, user)) throw staleError();
    if (Number(token.claims.auth_time) !== this.attempt?.authTime) {
      this.flow += 1;
      this.enrolledFlow = null;
      this.start(user, true, true);
      throw staleError();
    }
  };

  observe = async (user: User | null) => {
    if (!this.active || this.deps.currentUser() !== user) return;
    if (!user) {
      if (this.interactiveFlow !== null) return;
      const hadAttempt = !!this.attempt;
      this.supersede();
      if (hadAttempt) this.flow += 1;
      this.publish(this.empty("signed-out"));
      return;
    }
    // A timed-out restoration is not revived by a late SDK callback. A user
    // action can retry it or start an interactive sign-in.
    if (this.locked) return;
    // Only the owner of an interactive acquisition can accept its credential.
    if (this.interactiveFlow !== null) return;
    const attempt = this.attempt;
    if (attempt?.user !== user) {
      if (attempt) {
        this.flow += 1;
        this.enrolledFlow = null;
      }
      this.start(user, false);
      return;
    }
    if (attempt.authTime === null) return;
    const observation = ++this.observation;
    const current = () =>
      this.isCurrent(attempt.generation, user) &&
      observation === this.observation;
    try {
      const token = await this.withTransientRecovery(
        () => user.getIdTokenResult(),
        current,
      );
      if (!current()) return;
      const authTime = Number(token.claims.auth_time);
      if (!Number.isFinite(authTime)) throw staleError();
      if (authTime !== attempt.authTime) {
        this.flow += 1;
        this.enrolledFlow = null;
        this.start(user, true, true);
      }
    } catch (error) {
      if (current()) this.fail(attempt.generation, error);
    }
  };

  beginLoginFlow = (resume = false) => {
    const flow = ++this.flow;
    this.enrolledFlow = flow;
    this.interactiveFlow = resume ? null : flow;
    if (resume && this.attempt && !this.attempt.settled) {
      this.attempt.participants.add(flow);
    }
    if (!resume) {
      this.supersede();
      this.locked = false;
      this.publish(this.empty("resolving"));
      // Choosing an OAuth account is user interaction, not network startup.
    }
    return flow;
  };

  isLoginFlowCurrent = (flow: number) => this.active && this.flow === flow;
  abandonLoginFlow = (flow: number) => {
    if (this.interactiveFlow === flow && this.isLoginFlowCurrent(flow))
      this.invalidate();
  };
  rejectStaleAcquisition = (user: User, flow: number) => {
    if (
      !this.active ||
      this.isLoginFlowCurrent(flow) ||
      this.deps.currentUser() !== user
    )
      return false;
    // A newer acquisition may own the same SDK object. Never discard its
    // accepted credential or invalidate an unrelated pending chooser.
    if (this.attempt?.user === user && this.attempt.claimedBy === this.flow)
      return false;
    const hasNewChooser = this.interactiveFlow !== null;
    this.supersede();
    if (!hasNewChooser) {
      this.flow += 1;
      this.enrolledFlow = null;
    }
    this.locked = !hasNewChooser;
    this.publish(this.empty(hasNewChooser ? "resolving" : "signed-out"));
    return true;
  };

  failLoginFlow = (flow: number, error: unknown) => {
    if (!this.isLoginFlowCurrent(flow)) return;
    if (!this.deps.currentUser()) {
      this.flow += 1;
      this.supersede();
      this.enrolledFlow = null;
      this.interactiveFlow = null;
      this.locked = true;
      this.publish(this.empty("signed-out"));
    } else {
      this.fail(this.generation, error);
    }
  };

  claimLoginBootstrap = async (user: User, flow: number) => {
    if (!this.active || flow !== this.flow || this.deps.currentUser() !== user)
      throw staleError();
    if (this.interactiveFlow === flow) this.interactiveFlow = null;
    let attempt = this.attempt;
    if (
      !attempt ||
      attempt.user !== user ||
      this.locked ||
      (attempt.settled && !attempt.participants.has(flow))
    ) {
      attempt = this.start(user, true);
    }
    if (attempt.claimedBy !== null) throw staleError();
    attempt.claimedBy = flow;
    const result = await attempt.promise;
    await this.assertCurrent(result.generation, user);
    if (flow !== this.flow) throw staleError();
    return { ...result, profile: this.state.userData };
  };

  waitForProfile = (
    generation: number,
    user: User,
    matches: (profile: UserData) => boolean,
  ) =>
    new Promise<void>((resolve, reject) => {
      let timer: number | null = null;
      const finish = (error?: Error) => {
        this.waiters.delete(check);
        if (timer !== null) this.deps.clearTimer(timer);
        if (error) reject(error);
        else resolve();
      };
      const check = (state: AuthStartupState) => {
        if (!this.isCurrent(generation, user)) return finish(staleError());
        if (
          (state.phase === "ready" || state.phase === "registration-pending") &&
          state.userData &&
          matches(state.userData)
        )
          finish();
      };
      this.waiters.add(check);
      timer = this.deps.setTimer(() => {
        this.fail(generation, { code: "auth/startup-timeout" });
        finish(
          failureError(authStartupFailure({ code: "auth/startup-timeout" })),
        );
      }, AUTH_STARTUP_DEADLINE_MS);
      check(this.state);
    });

  retry = async () => {
    this.flow += 1;
    this.enrolledFlow = null;
    this.interactiveFlow = null;
    const user = this.deps.currentUser();
    if (!user) {
      this.supersede();
      this.locked = false;
      this.publish(this.empty("signed-out"));
      return;
    }
    const attempt = this.start(user, true);
    await attempt.promise;
  };

  invalidate = () => {
    this.supersede();
    this.flow += 1;
    this.enrolledFlow = null;
    this.interactiveFlow = null;
    this.locked = true;
    this.publish(this.empty("signed-out"));
  };

  observerFailed = (error: unknown) => this.fail(this.generation, error);

  dispose = () => {
    this.supersede();
    this.active = false;
  };

  private start(user: User, fresh: boolean, retainReady = false): Attempt {
    // A same-account reauthentication changes auth_time, not the mounted work.
    // Keep only an already server-verified view while opening the new epoch.
    // The deadline, profile listener and every server command still fail closed.
    const retainedState =
      retainReady &&
      this.state.phase === "ready" &&
      this.state.currentUser === user
        ? this.state
        : null;
    this.supersede();
    this.locked = false;
    let resolve!: Attempt["resolve"];
    let reject!: Attempt["reject"];
    const promise = new Promise<LoginBootstrap>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    // Automatic startup may have no consumer until Login mounts.
    void promise.catch(() => undefined);
    const attempt: Attempt = {
      generation: this.generation,
      user,
      authTime: null,
      claimedBy: null,
      participants: new Set(
        this.enrolledFlow === null ? [] : [this.enrolledFlow],
      ),
      settled: false,
      promise,
      resolve,
      reject,
      retainedState,
    };
    this.attempt = attempt;
    this.publish(
      retainedState
        ? { ...retainedState, generation: this.generation }
        : this.empty("resolving"),
    );
    this.armDeadline(attempt.generation);
    void this.run(attempt, fresh);
    return attempt;
  }

  private async run(attempt: Attempt, fresh: boolean) {
    const { user, generation } = attempt;
    const current = () => this.isCurrent(generation, user);
    try {
      const token = await this.withTransientRecovery(
        () => user.getIdTokenResult(),
        current,
      );
      if (!current()) return;
      const authTime = Number(token.claims.auth_time);
      if (!Number.isFinite(authTime)) throw staleError();
      attempt.authTime = authTime;
      if (!attempt.retainedState) this.publish(this.empty("opening-session"));
      let sessionReady = false;
      let settingsStarted = false;
      let verifiedSnapshot: ProfileSnapshot | null = null;
      let profileRetries = 0;
      let profileSubscription = 0;
      let headStarted = false;
      const publishProfile = () => {
        if (!current() || !verifiedSnapshot) return;
        if (!sessionReady) {
          // Never for an account whose registration is not approved yet, and
          // never while a ready view is kept through a reauthentication: its
          // settings are live already, and an answer fetched now could replace
          // a newer one from their listeners.
          if (
            !headStarted &&
            !attempt.retainedState &&
            verifiedSnapshot.exists &&
            verifiedSnapshot.data &&
            !isStudentRegistrationPending(verifiedSnapshot.data as UserData)
          ) {
            headStarted = true;
            try {
              this.deps.sessionOpening?.(user, generation);
            } catch {
              // A head start that could not begin changes nothing.
            }
          }
          return;
        }
        try {
          const raw = verifiedSnapshot.data;
          const profile: UserData | null =
            verifiedSnapshot.exists && raw
              ? ({
                  ...raw,
                  uid: user.uid,
                  role:
                    raw.role === "teacher"
                      ? "teacher"
                      : raw.role === "staff"
                        ? "staff"
                        : "student",
                  staffPermissions: normalizeStaffPermissions(
                    raw.staffPermissions,
                  ),
                  teacherPortalEnabled: raw.teacherPortalEnabled === true,
                } as UserData)
              : null;
          const registrationPending = isStudentRegistrationPending(profile);
          attempt.retainedState = null;
          this.clearDeadline();
          this.publish({
            phase: registrationPending
              ? "registration-pending"
              : profile
                ? "ready"
                : "onboarding",
            generation,
            currentUser: profile && !registrationPending ? user : null,
            onboardingUser: profile && !registrationPending ? null : user,
            userData: profile,
            error: null,
          });
          if (profile && !registrationPending && !settingsStarted) {
            settingsStarted = true;
            this.deps.sessionReady(user, generation);
          } else if (!profile || registrationPending) {
            settingsStarted = false;
          }
          if (!attempt.settled) {
            attempt.settled = true;
            attempt.resolve({ generation, user, authTime, profile });
          }
        } catch (error) {
          this.fail(generation, error);
        }
      };
      // Own-profile reads are allowed before opening the application session.
      // Fetch in parallel, but expose no profile until the server session and
      // auth epoch have both been verified for this attempt.
      const subscribeProfile = () => {
        if (!current()) return;
        const subscription = ++profileSubscription;
        const listening = () =>
          current() && subscription === profileSubscription;
        const stopProfile = this.deps.listenProfile(
          user,
          (snapshot) => {
            if (!listening()) return;
            if (snapshot.fromCache || snapshot.hasPendingWrites) {
              verifiedSnapshot = null;
              return;
            }
            verifiedSnapshot = snapshot;
            profileRetries = 0;
            // A changed access profile must not wait for a slow session RPC to
            // remove an old portal. Cached or pending writes never grant access.
            const retained = attempt.retainedState?.userData;
            const next = snapshot.data;
            if (
              retained &&
              (!snapshot.exists ||
                !next ||
                next.role !== retained.role ||
                (next.teacherPortalEnabled === true) !==
                  retained.teacherPortalEnabled ||
                JSON.stringify(
                  normalizeStaffPermissions(next.staffPermissions),
                ) !== JSON.stringify(retained.staffPermissions) ||
                isStudentRegistrationPending(next as UserData))
            ) {
              attempt.retainedState = null;
              this.publish(this.empty("loading-profile"));
            }
            publishProfile();
          },
          (error) => {
            if (!listening()) return;
            // A terminal listener error receives no further SDK events. Reattach
            // only this user's listener; keep the verified portal mounted while
            // a transient connection recovers, without reopening its session.
            profileSubscription += 1;
            verifiedSnapshot = null;
            this.stopProfile?.();
            this.stopProfile = null;
            if (
              !isTransientAuthFailure(error) ||
              profileRetries >= TRANSIENT_RETRY_DELAYS_MS.length
            ) {
              this.fail(generation, error);
              return;
            }
            if (this.timer === null) this.armDeadline(generation);
            void this.waitForRetry(
              TRANSIENT_RETRY_DELAYS_MS[profileRetries++],
              current,
            ).then(
              () => {
                try {
                  subscribeProfile();
                } catch (error) {
                  this.fail(generation, error);
                }
              },
              () => undefined,
            );
          },
        );
        if (listening()) this.stopProfile = stopProfile;
        else stopProfile();
      };
      subscribeProfile();
      if (!current()) return;
      await this.withTransientRecovery(
        () => this.deps.prepareSession(user, { fresh, isCurrent: current }),
        current,
      );
      await this.assertCurrent(generation, user);
      if (!current()) return;
      if (!attempt.retainedState) this.publish(this.empty("loading-profile"));
      sessionReady = true;
      publishProfile();
    } catch (error) {
      this.fail(generation, error);
    }
  }
}
