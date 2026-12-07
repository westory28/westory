import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// Runs the shipped direct Google sign-in module against synthetic storage,
// addresses, clocks and tokens. No browser, Google, Firebase or network.
const source = fs.readFileSync(
  new URL("../src/lib/directGoogleSignIn.ts", import.meta.url),
  "utf8",
);
const releaseSwitch = /export const DIRECT_GOOGLE_DEFAULT = "(off|android)" as/;
assert.match(source, releaseSwitch, "Release switch must stay recognisable");
const compile = (text) =>
  ts.transpileModule(text, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
const builds = {
  off: compile(
    source.replace(releaseSwitch, 'export const DIRECT_GOOGLE_DEFAULT = "off" as'),
  ),
  android: compile(
    source.replace(
      releaseSwitch,
      'export const DIRECT_GOOGLE_DEFAULT = "android" as',
    ),
  ),
};

const ANDROID_TABLET =
  "Mozilla/5.0 (Linux; Android 14; SM-X210) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ANDROID_PHONE =
  "Mozilla/5.0 (Linux; Android 15; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
const SAMSUNG_INTERNET =
  "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-X210) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Safari/537.36";
const ANDROID_DESKTOP_SITE =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ANDROID_WEBVIEW =
  "Mozilla/5.0 (Linux; Android 14; SM-X210; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/141.0.0.0 Safari/537.36";
const KAKAO =
  "Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 Chrome/141.0.0.0 Mobile Safari/537.36 KAKAOTALK 11.0.0";
const CHROME_OS =
  "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1";
const WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const CLIENT_ID =
  "177587430482-3vc5sv2o6ld1cophubjvn6dio1ra58qv.apps.googleusercontent.com";
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

const storageLayer = (map, mode) => ({
  getItem: (key) => {
    if (mode === "blocked") throw new Error("Synthetic storage denial");
    return map.get(key) ?? null;
  },
  setItem: (key, value) => {
    if (mode === "blocked") throw new Error("Synthetic storage denial");
    // A full or private-mode store accepts the call and keeps nothing.
    if (mode !== "silent") map.set(key, value);
  },
  removeItem: (key) => {
    if (mode === "blocked") throw new Error("Synthetic storage denial");
    map.delete(key);
  },
});

/** One page load. Pass the previous load's `device` to stay on the device. */
function load({
  build = "android",
  ua = ANDROID_TABLET,
  touch = 5,
  href = "https://www.westory.kr/",
  framed = false,
  local = "ok",
  session = "ok",
  crypto = webcrypto,
  archive = false,
  device = { local: new Map(), clock: { now: Date.UTC(2026, 11, 7, 1) } },
  tab = new Map(),
} = {}) {
  const url = new URL(href);
  const location = {
    get pathname() {
      return url.pathname;
    },
    get search() {
      return url.search;
    },
    get hash() {
      return url.hash;
    },
    set hash(value) {
      url.hash = value;
    },
    get protocol() {
      return url.protocol;
    },
    get hostname() {
      return url.hostname;
    },
    get origin() {
      return url.origin;
    },
    get href() {
      return url.href;
    },
  };
  const replaced = [];
  const window = {
    location,
    history: {
      replaceState: (_state, _title, next) => {
        replaced.push(next);
        const target = new URL(next, url.href);
        assert.equal(target.origin, url.origin);
        url.pathname = target.pathname;
        url.search = target.search;
        url.hash = target.hash;
      },
    },
    localStorage: storageLayer(device.local, local),
    sessionStorage: storageLayer(tab, session),
    crypto,
  };
  window.self = window;
  window.top = framed ? {} : window;
  const exports = {};
  vm.runInNewContext(builds[build], {
    exports,
    window,
    navigator: { userAgent: ua, maxTouchPoints: touch },
    Date: { now: () => device.clock.now },
    URLSearchParams,
    TextDecoder,
    Uint8Array,
    atob,
    require: (name) => {
      assert.equal(name, "./semesterArchive");
      return { isSemesterArchive: archive };
    },
  });
  return { ...exports, window, location, replaced, device, tab };
}

const token = (claims) =>
  [{ alg: "RS256", typ: "JWT" }, claims, "signature"]
    .map((part) =>
      Buffer.from(
        typeof part === "string" ? part : JSON.stringify(part),
      ).toString("base64url"),
    )
    .join(".");
const requestOf = (page) =>
  JSON.parse(page.device.local.get("westoryDirectGoogleSignIn"));
const answerUrl = (page, overrides = {}) => {
  const request = requestOf(page);
  const params = new URLSearchParams({
    state: overrides.state ?? request.state,
    id_token:
      overrides.idToken ??
      token({
        iss: "https://accounts.google.com",
        aud: overrides.aud ?? CLIENT_ID,
        nonce: overrides.nonce ?? request.nonce,
        // Non-ASCII claims must not break decoding.
        name: "홍길동",
        email: "26100001@yongshin-ms.ms.kr",
      }),
    authuser: "0",
    prompt: "select_account",
  });
  return `${page.location.origin}/__/auth/handler#${params}`;
};
const codeOf = (run) => {
  try {
    run();
  } catch (error) {
    return error.code;
  }
  return null;
};

let cases = 0;
const check = (name, run) => {
  try {
    run();
    cases++;
  } catch (error) {
    error.message = name + ": " + error.message;
    throw error;
  }
};

check("Sign-in address carries a one-time state and nonce", () => {
  const page = load();
  const prepared = page.prepareDirectGoogleSignIn("student");
  const url = new URL(prepared.url);
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  const request = requestOf(page);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: CLIENT_ID,
    redirect_uri: "https://www.westory.kr/__/auth/handler",
    response_type: "id_token",
    scope: "openid email profile",
    nonce: request.nonce,
    state: request.state,
    prompt: "select_account",
  });
  assert.match(request.state, /^[0-9a-f]{48}$/);
  assert.match(request.nonce, /^[0-9a-f]{48}$/);
  assert.notEqual(request.state, request.nonce);
  assert.equal(request.mode, "student");
  assert.equal(request.startedAt, page.device.clock.now);
  assert.equal(page.tab.get("westoryDirectGoogleSignIn"), JSON.stringify(request));
  const again = load().prepareDirectGoogleSignIn("student");
  assert.notEqual(new URL(again.url).searchParams.get("state"), request.state);
  assert.equal(page.hasPendingDirectGoogleRequest(), true);
});
check("Apex origin returns to its own registered path", () => {
  const page = load({ href: "https://westory.kr/" });
  const url = new URL(page.prepareDirectGoogleSignIn("teacher").url);
  assert.equal(url.searchParams.get("redirect_uri"), "https://westory.kr/__/auth/handler");
  assert.equal(requestOf(page).mode, "teacher");
});
for (const [name, options] of [
  ["blocked local storage", { local: "blocked" }],
  ["local storage that keeps nothing", { local: "silent" }],
  ["missing secure random", { crypto: null }],
]) {
  check("Browser with " + name + " stays on the classic sign-in", () => {
    const page = load(options);
    assert.equal(page.prepareDirectGoogleSignIn("student"), null);
    assert.equal(page.device.local.size, 0);
    assert.equal(page.tab.size, 0);
    assert.equal(page.hasPendingDirectGoogleRequest(), false);
  });
}

check("Answer in another tab is accepted and leaves the address bar", () => {
  const first = load();
  first.prepareDirectGoogleSignIn("teacher");
  const href = answerUrl(first);
  // New tab of the same browser: shared localStorage, empty sessionStorage.
  const back = load({ href, device: first.device });
  assert.deepEqual(back.replaced, ["/#/"]);
  assert.equal(back.location.href, "https://www.westory.kr/#/");
  const captured = back.readDirectGoogleReturn();
  assert.ok(captured?.idToken);
  const resolved = back.resolveDirectGoogleReturn(captured);
  assert.equal(resolved.idToken, captured.idToken);
  assert.equal(resolved.mode, "teacher");
  // One-time: storage, memory and a replayed address all come up empty.
  assert.equal(back.device.local.has("westoryDirectGoogleSignIn"), false);
  assert.equal(back.readDirectGoogleReturn(), null);
  assert.equal(back.hasPendingDirectGoogleRequest(), false);
  const replay = load({ href, device: first.device });
  assert.equal(
    codeOf(() => replay.resolveDirectGoogleReturn(replay.readDirectGoogleReturn())),
    "auth/direct-state-missing",
  );
});
check("Same-tab copy still answers when local storage was cleared", () => {
  const first = load();
  first.prepareDirectGoogleSignIn("student");
  const href = answerUrl(first);
  first.device.local.clear();
  const back = load({ href, device: first.device, tab: first.tab });
  assert.equal(
    back.resolveDirectGoogleReturn(back.readDirectGoogleReturn()).mode,
    "student",
  );
  assert.equal(back.tab.has("westoryDirectGoogleSignIn"), false);
});
for (const [name, overrides, code] of [
  ["another request's state", { state: "0".repeat(48) }, "auth/direct-state-mismatch"],
  ["another request's nonce", { nonce: "0".repeat(48) }, "auth/direct-nonce"],
  ["another app's token", { aud: "other.apps.googleusercontent.com" }, "auth/direct-audience"],
  ["a malformed token", { idToken: "not-a-token" }, "auth/direct-token-format"],
  ["an undecodable token", { idToken: "a.%%%.c" }, "auth/direct-token-format"],
]) {
  check("Answer with " + name + " is refused and consumes the request", () => {
    const first = load();
    first.prepareDirectGoogleSignIn("student");
    const back = load({ href: answerUrl(first, overrides), device: first.device });
    assert.equal(
      codeOf(() => back.resolveDirectGoogleReturn(back.readDirectGoogleReturn())),
      code,
    );
    assert.equal(back.device.local.has("westoryDirectGoogleSignIn"), false);
  });
}
check("Answer without a request from this browser is refused", () => {
  const other = load();
  other.prepareDirectGoogleSignIn("student");
  const back = load({ href: answerUrl(other) });
  assert.equal(
    codeOf(() => back.resolveDirectGoogleReturn(back.readDirectGoogleReturn())),
    "auth/direct-state-missing",
  );
});
check("Answer to an expired or future-dated request is refused", () => {
  for (const shift of [10 * MINUTE + 1, -(MINUTE + 1)]) {
    const first = load();
    first.prepareDirectGoogleSignIn("student");
    const href = answerUrl(first);
    first.device.clock.now += shift;
    const back = load({ href, device: first.device });
    assert.equal(back.hasPendingDirectGoogleRequest(), false);
    assert.equal(
      codeOf(() => back.resolveDirectGoogleReturn(back.readDirectGoogleReturn())),
      "auth/direct-state-expired",
    );
  }
  const first = load();
  first.prepareDirectGoogleSignIn("student");
  const href = answerUrl(first);
  first.device.clock.now += 10 * MINUTE;
  const back = load({ href, device: first.device });
  assert.equal(back.resolveDirectGoogleReturn(back.readDirectGoogleReturn()).mode, "student");
});
check("Google's own refusal is reported without a token", () => {
  for (const [error, code] of [
    ["access_denied", "auth/direct-cancelled"],
    ["server_error", "auth/direct-provider-error"],
  ]) {
    const first = load();
    first.prepareDirectGoogleSignIn("student");
    const back = load({
      href: `https://www.westory.kr/__/auth/handler#error=${error}&state=${requestOf(first).state}`,
      device: first.device,
    });
    assert.deepEqual(back.replaced, ["/#/"]);
    assert.equal(
      codeOf(() => back.resolveDirectGoogleReturn(back.readDirectGoogleReturn())),
      code,
    );
  }
});
check("Return path without an answer only cleans the address", () => {
  const page = load({ href: "https://www.westory.kr/__/auth/handler" });
  assert.deepEqual(page.replaced, ["/#/"]);
  assert.equal(page.readDirectGoogleReturn(), null);
});
check("Framed page never accepts an answer", () => {
  const first = load();
  first.prepareDirectGoogleSignIn("student");
  const back = load({ href: answerUrl(first), device: first.device, framed: true });
  assert.deepEqual(back.replaced, ["/#/"]);
  assert.equal(back.readDirectGoogleReturn(), null);
  assert.equal(back.shouldUseDirectGoogleSignIn(), false);
});
check("Token-shaped fragment on an app route is left to the router", () => {
  const page = load({ href: "https://www.westory.kr/#id_token=a.b.c&state=x" });
  assert.deepEqual(page.replaced, []);
  assert.equal(page.readDirectGoogleReturn(), null);
  assert.equal(page.location.hash, "#id_token=a.b.c&state=x");
});
check("Archive window neither captures nor starts a sign-in", () => {
  const first = load();
  first.prepareDirectGoogleSignIn("student");
  const back = load({ href: answerUrl(first), device: first.device, archive: true });
  assert.deepEqual(back.replaced, []);
  assert.equal(back.readDirectGoogleReturn(), null);
  assert.equal(back.shouldUseDirectGoogleSignIn(), false);
});

check("Release switch off: only an explicit choice uses the direct path", () => {
  assert.equal(load({ build: "off" }).shouldUseDirectGoogleSignIn(), false);
  const chosen = load({ build: "off", ua: WINDOWS, touch: 0, href: "https://www.westory.kr/?login=direct" });
  assert.equal(chosen.shouldUseDirectGoogleSignIn(), true);
  // The choice survives the trip to Google, whose answer has no query.
  assert.equal(load({ build: "off", ua: WINDOWS, touch: 0, device: chosen.device }).shouldUseDirectGoogleSignIn(), true);
  assert.equal(load({ build: "off", href: "https://www.westory.kr/?login=auto", device: chosen.device }).shouldUseDirectGoogleSignIn(), false);
  assert.equal(chosen.device.local.size, 0);
});
check("Release switch android: Android browsers only", () => {
  for (const [ua, touch, expected] of [
    [ANDROID_TABLET, 5, true],
    [ANDROID_PHONE, 5, true],
    [SAMSUNG_INTERNET, 5, true],
    [ANDROID_DESKTOP_SITE, 5, true],
    [ANDROID_DESKTOP_SITE, 0, false],
    [ANDROID_WEBVIEW, 5, false],
    [KAKAO, 5, false],
    [CHROME_OS, 5, false],
    [IPHONE, 5, false],
    [WINDOWS, 0, false],
  ])
    assert.equal(load({ ua, touch }).shouldUseDirectGoogleSignIn(), expected, ua);
  const classic = load({ href: "https://www.westory.kr/?login=classic" });
  assert.equal(classic.shouldUseDirectGoogleSignIn(), false);
  assert.equal(load({ device: classic.device }).shouldUseDirectGoogleSignIn(), false);
});
check("Unregistered origins never use the direct path", () => {
  for (const href of [
    "https://westory-git-main-westory.vercel.app/?login=direct",
    "http://www.westory.kr/?login=direct",
    "http://127.0.0.1:3000/?login=direct",
    "https://history-quiz-yongsin.firebaseapp.com/?login=direct",
  ])
    assert.equal(load({ href }).shouldUseDirectGoogleSignIn(), false, href);
});

check("One unfinished attempt sends the next one to classic for 15 minutes", () => {
  const page = load();
  page.prepareDirectGoogleSignIn("student");
  page.noteDirectGoogleOutcome("no-return");
  assert.equal(page.hasPendingDirectGoogleRequest(), false);
  assert.equal(page.shouldUseDirectGoogleSignIn(), false);
  page.device.clock.now += 15 * MINUTE - 1;
  assert.equal(load({ device: page.device }).shouldUseDirectGoogleSignIn(), false);
  page.device.clock.now += 2;
  assert.equal(load({ device: page.device }).shouldUseDirectGoogleSignIn(), true);
});
check("Two unfinished attempts in a row keep the device on classic for 30 days", () => {
  const page = load();
  page.noteDirectGoogleOutcome("no-return");
  page.device.clock.now += 16 * MINUTE;
  page.noteDirectGoogleOutcome("failure");
  page.device.clock.now += 30 * DAY - 1;
  assert.equal(load({ device: page.device }).shouldUseDirectGoogleSignIn(), false);
  page.device.clock.now += 2;
  assert.equal(load({ device: page.device }).shouldUseDirectGoogleSignIn(), true);
  // Still one strike away until a direct sign-in succeeds.
  load({ device: page.device }).noteDirectGoogleOutcome("failure");
  page.device.clock.now += 16 * MINUTE;
  assert.equal(load({ device: page.device }).shouldUseDirectGoogleSignIn(), false);
});
check("A finished direct sign-in clears earlier strikes", () => {
  const page = load();
  page.noteDirectGoogleOutcome("failure");
  page.device.clock.now += 16 * MINUTE;
  page.noteDirectGoogleOutcome("success");
  assert.equal(page.device.local.size, 0);
  page.noteDirectGoogleOutcome("failure");
  page.device.clock.now += 16 * MINUTE;
  assert.equal(page.shouldUseDirectGoogleSignIn(), true);
});
check("An empty classic return hands the next attempt back to direct", () => {
  const page = load();
  page.noteDirectGoogleOutcome("failure");
  page.noteDirectGoogleOutcome("failure");
  assert.equal(page.shouldUseDirectGoogleSignIn(), false);
  page.noteClassicGoogleFailure();
  assert.equal(page.shouldUseDirectGoogleSignIn(), true);
  assert.equal(page.device.local.size, 0);
  page.noteClassicGoogleFailure();
  assert.equal(page.device.local.size, 0);
});
check("An explicit direct choice falls back like any other device", () => {
  // A link alone can set this choice, so it must never trap a device on a
  // path that does not finish there.
  const page = load({ build: "off", href: "https://www.westory.kr/?login=direct" });
  assert.equal(page.shouldUseDirectGoogleSignIn(), true);
  page.noteDirectGoogleOutcome("failure");
  assert.equal(load({ build: "off", device: page.device }).shouldUseDirectGoogleSignIn(), false);
  page.device.clock.now += 16 * MINUTE;
  assert.equal(load({ build: "off", device: page.device }).shouldUseDirectGoogleSignIn(), true);
  page.noteDirectGoogleOutcome("no-return");
  page.device.clock.now += 30 * DAY - 1;
  assert.equal(load({ build: "off", device: page.device }).shouldUseDirectGoogleSignIn(), false);
});
check("Backing out drops the request, adds no strike, uses classic next", () => {
  const page = load();
  page.prepareDirectGoogleSignIn("student");
  page.noteDirectGoogleOutcome("backed-out");
  assert.equal(page.device.local.has("westoryDirectGoogleSignIn"), false);
  assert.equal(page.tab.size, 0);
  assert.equal(
    JSON.parse(page.device.local.get("westoryDirectGoogleSignInHealth")).strikes,
    0,
  );
  // A Google page that cannot be passed must not be offered again at once.
  assert.equal(page.shouldUseDirectGoogleSignIn(), false);
  page.device.clock.now += 3 * MINUTE + 1;
  assert.equal(load({ device: page.device }).shouldUseDirectGoogleSignIn(), true);
  // Backing out twice is still not a strike: no month on the classic path.
  page.noteDirectGoogleOutcome("backed-out");
  page.device.clock.now += 3 * MINUTE + 1;
  page.noteDirectGoogleOutcome("backed-out");
  page.device.clock.now += 3 * MINUTE + 1;
  assert.equal(load({ device: page.device }).shouldUseDirectGoogleSignIn(), true);
  // It never shortens a fallback that a real failure already set.
  page.noteDirectGoogleOutcome("failure");
  page.noteDirectGoogleOutcome("backed-out");
  page.device.clock.now += 3 * MINUTE + 1;
  assert.equal(load({ device: page.device }).shouldUseDirectGoogleSignIn(), false);
});
check("Only the tab that asked counts its request as unanswered", () => {
  const asking = load();
  asking.prepareDirectGoogleSignIn("teacher");
  assert.equal(asking.hasPendingDirectGoogleRequest(), true);
  // Another tab opened meanwhile must not judge or consume that request.
  const other = load({ device: asking.device });
  assert.equal(other.hasPendingDirectGoogleRequest(), false);
  assert.equal(requestOf(asking).mode, "teacher");
  // The asking tab reloaded without an answer still sees its own request.
  const reloaded = load({ device: asking.device, tab: asking.tab });
  assert.equal(reloaded.hasPendingDirectGoogleRequest(), true);
  // A newer request from another tab replaces it for this tab too.
  other.prepareDirectGoogleSignIn("student");
  assert.equal(
    load({ device: asking.device, tab: asking.tab }).hasPendingDirectGoogleRequest(),
    false,
  );
  // An old request is nobody's.
  const late = load();
  late.prepareDirectGoogleSignIn("student");
  late.device.clock.now += 11 * MINUTE;
  assert.equal(load({ device: late.device, tab: late.tab }).hasPendingDirectGoogleRequest(), false);
});
check("Corrupt stored values are treated as absent", () => {
  const page = load();
  page.device.local.set("westoryDirectGoogleSignIn", "{not json");
  page.device.local.set("westoryDirectGoogleSignInHealth", "[]");
  assert.equal(page.hasPendingDirectGoogleRequest(), false);
  assert.equal(page.shouldUseDirectGoogleSignIn(), true);
  page.device.local.set(
    "westoryDirectGoogleSignIn",
    JSON.stringify({ state: "short", nonce: "short", mode: "student", startedAt: page.device.clock.now }),
  );
  assert.equal(page.hasPendingDirectGoogleRequest(), false);
});
check("Only direct failures get the direct message", () => {
  const page = load();
  assert.match(
    page.getDirectGoogleFailureMessage({ code: "auth/direct-state-missing" }),
    /\(direct-state-missing\)$/,
  );
  assert.match(page.getDirectGoogleFailureMessage({ code: "auth/direct-cancelled" }), /취소/);
  assert.equal(page.getDirectGoogleFailureMessage({ code: "auth/invalid-credential" }), null);
  assert.equal(page.getDirectGoogleFailureMessage(null), null);
});

// The login page must reach this module through the unchanged classic helpers.
const login = fs.readFileSync(
  new URL("../src/pages/Login.tsx", import.meta.url),
  "utf8",
);
const entry = fs.readFileSync(new URL("../src/main.tsx", import.meta.url), "utf8");
check("Entry module captures the answer before anything else loads", () => {
  const firstImport = entry.match(/^import .+$/m)?.[0];
  assert.equal(firstImport, 'import "./lib/directGoogleSignIn";');
});
check("Login falls back to the classic start when the direct one declines", () => {
  assert.match(
    login,
    /if \(shouldUseDirectGoogleSignIn\(\) && startDirectGoogleLogin\(mode\)\) return;\s+await startGoogleLogin\(mode\);/,
  );
  assert.match(
    login,
    /const request = prepareDirectGoogleSignIn\(mode\);\s+if \(!request\) return false;/,
  );
  // Explicit "use this window" recovery from a stuck popup stays classic.
  assert.match(login, /await startGoogleLogin\(mode, true\);/);
});
check("Hosting serves the app on the answer path only without a query", () => {
  const config = JSON.parse(
    fs.readFileSync(new URL("../vercel.json", import.meta.url), "utf8"),
  );
  const [answer, proxy] = config.rewrites;
  assert.equal(answer.source, "/__/auth/handler");
  assert.equal(answer.destination, "/index.html");
  assert.equal(proxy.source, "/__/auth/:path*");
  const blocked = new Set(answer.missing.map((entry) => entry.key));
  assert.ok(answer.missing.every((entry) => entry.type === "query" && !entry.value));
  // Every address Firebase's helper page is opened with or returned to
  // carries at least one of these and must keep reaching Firebase.
  for (const key of ["apiKey", "authType", "state", "code", "error"])
    assert.ok(blocked.has(key), "Classic helper query must stay proxied: " + key);
});

console.log(
  "Direct Google sign-in: " +
    cases +
    " module, release-switch and wiring regressions passed. " +
    "Synthetic storage, clock, addresses and unsigned tokens; no Google, Firebase, browser or network. " +
    "Token signatures are verified by Firebase at sign-in, which this script does not exercise.",
);
