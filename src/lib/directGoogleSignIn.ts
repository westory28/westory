import { isSemesterArchive } from "./semesterArchive";

// Google sign-in without Firebase's redirect helper pages.
//
// The classic redirect needs three things to survive the trip to Google and
// back: the helper page's sessionStorage entry, this app's pending-redirect
// sessionStorage entry, and a cross-origin helper iframe. Android loses one of
// them whenever the account step moves to another tab or the device account
// screen, and the sign-in then ends on the login page again.
//
// Here the app opens Google's own sign-in address and Google returns an ID
// token in the URL fragment of the already registered return path. That
// fragment is never sent to a server. The token is accepted only when its
// state and nonce match the request this browser stored, and Firebase verifies
// its signature when the app signs in with it.
//
// The classic redirect and popup stay in place: this path is used only where
// it is enabled, and a device that does not finish it is sent back to the
// classic one on the next attempt.

export type DirectLoginMode = "student" | "teacher";

export interface DirectGoogleReturn {
  idToken: string;
  state: string;
  error: string;
}

interface DirectRequest {
  state: string;
  nonce: string;
  mode: DirectLoginMode;
  startedAt: number;
}

interface DirectHealth {
  strikes: number;
  classicUntil: number;
}

export const DIRECT_GOOGLE_RETURN_PATH = "/__/auth/handler";
// Public OAuth client identifier of the Firebase project's Google provider.
// It appears in every sign-in address and is not a secret.
export const GOOGLE_WEB_CLIENT_ID =
  "177587430482-3vc5sv2o6ld1cophubjvn6dio1ra58qv.apps.googleusercontent.com";
// "off": only a browser opened with ?login=direct uses this path.
// "android": Android browsers use it unless the device fell back.
export const DIRECT_GOOGLE_DEFAULT = "android" as "off" | "android";
export const DIRECT_REQUEST_MAX_AGE_MS = 10 * 60 * 1000;

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
// Only origins whose return path is registered on the OAuth client.
const DIRECT_HOSTS = ["www.westory.kr", "westory.kr"];
const REQUEST_KEY = "westoryDirectGoogleSignIn";
const HEALTH_KEY = "westoryDirectGoogleSignInHealth";
const METHOD_KEY = "westoryGoogleLoginMethod";
const CLOCK_TOLERANCE_MS = 60 * 1000;
const SHORT_CLASSIC_MS = 15 * 60 * 1000;
const BACKED_OUT_CLASSIC_MS = 3 * 60 * 1000;
const LONG_CLASSIC_MS = 30 * 24 * 60 * 60 * 1000;
const STRIKE_LIMIT = 2;
const EMBEDDED_BROWSER =
  /(KAKAOTALK|FBAN|FBAV|Instagram|Line|NAVER|DaumApps|; wv\)|WebView|Electron|Codex|ChatGPT|CEF|HeadlessChrome)/i;

const readLocal = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeLocal = (key: string, value: string): boolean => {
  try {
    window.localStorage.setItem(key, value);
    return window.localStorage.getItem(key) === value;
  } catch {
    return false;
  }
};

const removeLocal = (key: string) => {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
};

const readSession = (key: string): string | null => {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeSession = (key: string, value: string) => {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // The localStorage copy is the one the return trip relies on.
  }
};

const removeSession = (key: string) => {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
};

const isFramed = (): boolean => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
};

const parseRequest = (raw: string | null): DirectRequest | null => {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<DirectRequest>;
    if (
      typeof parsed.state !== "string" ||
      parsed.state.length < 32 ||
      typeof parsed.nonce !== "string" ||
      parsed.nonce.length < 32 ||
      (parsed.mode !== "student" && parsed.mode !== "teacher") ||
      typeof parsed.startedAt !== "number" ||
      !Number.isFinite(parsed.startedAt)
    )
      return null;
    return {
      state: parsed.state,
      nonce: parsed.nonce,
      mode: parsed.mode,
      startedAt: parsed.startedAt,
    };
  } catch {
    return null;
  }
};

const readRequest = (): DirectRequest | null =>
  parseRequest(readLocal(REQUEST_KEY)) ||
  parseRequest(readSession(REQUEST_KEY));

const removeRequest = () => {
  removeLocal(REQUEST_KEY);
  removeSession(REQUEST_KEY);
};

const isRequestFresh = (request: DirectRequest): boolean => {
  const age = Date.now() - request.startedAt;
  return age <= DIRECT_REQUEST_MAX_AGE_MS && age >= -CLOCK_TOLERANCE_MS;
};

const readHealth = (): DirectHealth => {
  try {
    const parsed = JSON.parse(
      readLocal(HEALTH_KEY) || "{}",
    ) as Partial<DirectHealth>;
    return {
      strikes:
        typeof parsed.strikes === "number" && parsed.strikes > 0
          ? Math.floor(parsed.strikes)
          : 0,
      classicUntil:
        typeof parsed.classicUntil === "number" && parsed.classicUntil > 0
          ? parsed.classicUntil
          : 0,
    };
  } catch {
    return { strikes: 0, classicUntil: 0 };
  }
};

const writeHealth = (health: DirectHealth) => {
  if (!health.strikes && !health.classicUntil) removeLocal(HEALTH_KEY);
  else writeLocal(HEALTH_KEY, JSON.stringify(health));
};

const randomToken = (): string | null => {
  try {
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) =>
      value.toString(16).padStart(2, "0"),
    ).join("");
  } catch {
    return null;
  }
};

const decodeTokenClaims = (token: string): Record<string, unknown> | null => {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return claims && typeof claims === "object"
      ? (claims as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

const directError = (reason: string) =>
  Object.assign(new Error("Google 로그인 응답을 확인하지 못했습니다."), {
    code: `auth/direct-${reason}`,
  });

const readMethodOverride = (): "direct" | "classic" | null => {
  const saved = readLocal(METHOD_KEY);
  return saved === "direct" || saved === "classic" ? saved : null;
};

// Runs once when the app's entry module loads, before the router reads the URL.
const captureAtBoot = (): DirectGoogleReturn | null => {
  if (typeof window === "undefined" || isSemesterArchive) return null;
  try {
    const requested = new URLSearchParams(window.location.search).get("login");
    if (requested === "direct" || requested === "classic")
      writeLocal(METHOD_KEY, requested);
    else if (requested === "auto") removeLocal(METHOD_KEY);
  } catch {
    // An unreadable query only means there is no explicit choice.
  }
  try {
    if (window.location.pathname !== DIRECT_GOOGLE_RETURN_PATH) return null;
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const captured: DirectGoogleReturn = {
      idToken: params.get("id_token") || "",
      state: params.get("state") || "",
      error: params.get("error") || "",
    };
    // Take the credential out of the address bar and the history entry before
    // any other code, link or screenshot can see it.
    try {
      window.history.replaceState(null, "", "/#/");
    } catch {
      window.location.hash = "#/";
    }
    if (isFramed()) return null;
    return captured.idToken || captured.error ? captured : null;
  } catch {
    return null;
  }
};

let capturedReturn = captureAtBoot();

/** The Google answer this page load arrived with, if any. */
export const readDirectGoogleReturn = (): DirectGoogleReturn | null =>
  capturedReturn;

/**
 * A direct request this tab started and has not seen an answer for. Another
 * tab's request is not this tab's to judge: its answer can still arrive there.
 */
export const hasPendingDirectGoogleRequest = (): boolean => {
  if (typeof window === "undefined") return false;
  const own = parseRequest(readSession(REQUEST_KEY));
  if (!own || !isRequestFresh(own)) return false;
  const shared = parseRequest(readLocal(REQUEST_KEY));
  return !shared || shared.state === own.state;
};

const isDefaultDirectDevice = (): boolean => {
  const ua = navigator.userAgent || "";
  if (EMBEDDED_BROWSER.test(ua)) return false;
  if (/Android/i.test(ua)) return true;
  // Android tablets that request the desktop site report X11; Linux.
  return (
    /X11; Linux/i.test(ua) &&
    !/CrOS/i.test(ua) &&
    (navigator.maxTouchPoints || 0) > 0
  );
};

export const shouldUseDirectGoogleSignIn = (): boolean => {
  if (typeof window === "undefined" || isSemesterArchive) return false;
  const { protocol, hostname } = window.location;
  if (protocol !== "https:" || !DIRECT_HOSTS.includes(hostname)) return false;
  if (isFramed()) return false;
  const override = readMethodOverride();
  if (override === "classic") return false;
  if (override !== "direct") {
    if (DIRECT_GOOGLE_DEFAULT !== "android") return false;
    if (typeof navigator === "undefined" || !isDefaultDirectDevice())
      return false;
  }
  // Also for a browser that was asked to use this path: one that did not
  // finish it goes back to the classic sign-in on the next attempt.
  return readHealth().classicUntil <= Date.now();
};

/**
 * Stores a one-time request and returns Google's sign-in address for it.
 * Null means this browser cannot keep the request across the trip, so the
 * caller must use the classic sign-in instead.
 */
export const prepareDirectGoogleSignIn = (
  mode: DirectLoginMode,
): { url: string } | null => {
  if (typeof window === "undefined") return null;
  const state = randomToken();
  const nonce = randomToken();
  if (!state || !nonce) return null;
  const request: DirectRequest = { state, nonce, mode, startedAt: Date.now() };
  const serialized = JSON.stringify(request);
  if (!writeLocal(REQUEST_KEY, serialized)) {
    removeRequest();
    return null;
  }
  writeSession(REQUEST_KEY, serialized);
  const params = new URLSearchParams({
    client_id: GOOGLE_WEB_CLIENT_ID,
    redirect_uri: `${window.location.origin}${DIRECT_GOOGLE_RETURN_PATH}`,
    response_type: "id_token",
    scope: "openid email profile",
    nonce,
    state,
    // Same chooser-first behaviour as the classic sign-in.
    prompt: "select_account",
  });
  return { url: `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}` };
};

/**
 * Checks Google's answer against the stored request and consumes that request.
 * Throws an error whose code starts with "auth/direct-" when the answer cannot
 * be tied to a request this browser made.
 */
export const resolveDirectGoogleReturn = (
  captured: DirectGoogleReturn,
): { idToken: string; mode: DirectLoginMode } => {
  const request = readRequest();
  removeRequest();
  capturedReturn = null;
  if (captured.error)
    throw directError(
      captured.error === "access_denied" ? "cancelled" : "provider-error",
    );
  if (!captured.idToken) throw directError("no-token");
  if (!request) throw directError("state-missing");
  if (!isRequestFresh(request)) throw directError("state-expired");
  if (!captured.state || captured.state !== request.state)
    throw directError("state-mismatch");
  const claims = decodeTokenClaims(captured.idToken);
  if (!claims) throw directError("token-format");
  if (claims.aud !== GOOGLE_WEB_CLIENT_ID) throw directError("audience");
  if (claims.nonce !== request.nonce) throw directError("nonce");
  return { idToken: captured.idToken, mode: request.mode };
};

/**
 * Remembers how a direct attempt ended. After one unfinished attempt the next
 * one uses the classic sign-in; after two in a row the device stays on the
 * classic sign-in for a month. Going back from Google is not counted against
 * the device, but the next few minutes use the classic sign-in, so a Google
 * page that cannot be passed never traps the person on this path.
 */
export const noteDirectGoogleOutcome = (
  outcome: "success" | "failure" | "no-return" | "backed-out",
) => {
  if (typeof window === "undefined") return;
  removeRequest();
  capturedReturn = null;
  if (outcome === "success") {
    writeHealth({ strikes: 0, classicUntil: 0 });
    return;
  }
  if (outcome === "backed-out") {
    const health = readHealth();
    writeHealth({
      strikes: health.strikes,
      classicUntil: Math.max(
        health.classicUntil,
        Date.now() + BACKED_OUT_CLASSIC_MS,
      ),
    });
    return;
  }
  const strikes = readHealth().strikes + 1;
  writeHealth({
    strikes,
    classicUntil:
      Date.now() +
      (strikes >= STRIKE_LIMIT ? LONG_CLASSIC_MS : SHORT_CLASSIC_MS),
  });
};

/** A classic attempt that also came back empty: let the direct path try again. */
export const noteClassicGoogleFailure = () => {
  if (typeof window === "undefined") return;
  const health = readHealth();
  if (health.strikes || health.classicUntil)
    writeHealth({ strikes: 0, classicUntil: 0 });
};

export const getDirectGoogleFailureMessage = (
  error: unknown,
): string | null => {
  const code = String((error as { code?: unknown } | null)?.code || "");
  if (!code.startsWith("auth/direct-")) return null;
  if (code === "auth/direct-cancelled")
    return "로그인이 취소되었습니다. 다시 로그인할 수 있습니다.";
  return `로그인을 마무리하지 못했습니다. 로그인 버튼을 다시 눌러 주세요. (${code.slice(5)})`;
};
