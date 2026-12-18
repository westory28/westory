import {
  fetchAssetVersion,
  getBootAssetVersion,
  prepareForReload,
} from "./assetRecovery";

// 새 버전을 배포하면 이미 열려 있던 화면은 옛 코드로 계속 돈다. 옛 화면이 바뀐 서버와
// 어긋나 엉뚱한 오류를 내지 않도록, 새 버전이 확인되면 화면 전체를 막고 새로고침만 남긴다.

export type BuildVersionState = "current" | "stale" | "unknown";

export type BuildVersionEnvironment = {
  online: () => boolean;
  current: () => string | null;
  latest: () => Promise<string | null>;
  wait: (ms: number) => Promise<void>;
};

/** 배포 직후 잠깐 섞여 보이는 응답에 속지 않도록, 다른 버전은 한 번 더 읽어 확인한다. */
export const CONFIRM_DELAY_MS = 4000;

export function createBuildVersionChecker(env: BuildVersionEnvironment) {
  let stale = false;
  let running: Promise<BuildVersionState> | undefined;
  const differs = async (current: string) => {
    if (!env.online()) return null;
    try {
      const latest = await env.latest();
      return latest ? latest !== current : null;
    } catch {
      return null;
    }
  };
  return (): Promise<BuildVersionState> => {
    if (stale) return Promise.resolve("stale");
    running ||= (async (): Promise<BuildVersionState> => {
      const current = env.current();
      if (!current) return "unknown";
      const first = await differs(current);
      if (first !== true) return first === false ? "current" : "unknown";
      await env.wait(CONFIRM_DELAY_MS);
      const second = await differs(current);
      if (second !== true) return second === false ? "current" : "unknown";
      stale = true;
      return "stale";
    })().finally(() => {
      running = undefined;
    });
    return running;
  };
}

const CHECK_INTERVAL_MS = 2 * 60_000;
const MIN_GAP_MS = 20_000;
const OVERLAY_ID = "westory-build-version-guard";
let installed = false;

const showStaleOverlay = () => {
  if (document.getElementById(OVERLAY_ID)) return;
  const root = document.getElementById("root");
  if (root) {
    // 옛 화면은 눌리거나 키보드로 조작되지 않게 통째로 멈춘다.
    root.inert = true;
    root.setAttribute("aria-hidden", "true");
  }
  const overlay = document.createElement("div");
  overlay.id = OVERLAY_ID;
  overlay.setAttribute("role", "alertdialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", `${OVERLAY_ID}-title`);
  overlay.setAttribute("aria-describedby", `${OVERLAY_ID}-text`);
  overlay.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(15,23,42,.6);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);font-family:inherit";
  overlay.innerHTML = `
    <div style="width:100%;max-width:360px;border-radius:20px;background:#fff;padding:28px 24px 22px;text-align:center;box-shadow:0 20px 50px rgba(15,23,42,.25)">
      <div style="margin:0 auto 14px;width:52px;height:52px;border-radius:9999px;background:#eff6ff;color:#2563eb;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:800" aria-hidden="true">↻</div>
      <h2 id="${OVERLAY_ID}-title" style="margin:0 0 8px;font-size:19px;font-weight:800;color:#0f172a">새 버전이 나왔어요</h2>
      <p id="${OVERLAY_ID}-text" style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#475569;word-break:keep-all">지금 화면은 이전 버전이라 더 이상 쓸 수 없어요.<br>새로고침하면 최신 버전으로 이어서 쓸 수 있어요.</p>
      <button type="button" style="width:100%;border:0;border-radius:12px;background:#2563eb;color:#fff;font-size:16px;font-weight:800;padding:14px 0;cursor:pointer">새로고침</button>
    </div>`;
  const button = overlay.querySelector("button")!;
  const text = overlay.querySelector("p")!;
  let force = false;
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    if (!force) {
      button.textContent = "저장하는 중…";
      try {
        // 풀던 평가처럼 저장할 내용이 있는 화면은 먼저 저장한다.
        await prepareForReload();
      } catch {
        force = true;
        text.textContent =
          "풀던 내용을 저장하지 못했어요. 새로고침하면 저장되지 않은 내용은 사라질 수 있어요.";
        button.textContent = "그래도 새로고침";
        button.disabled = false;
        return;
      }
    }
    button.textContent = "새로고침하는 중…";
    window.location.reload();
  });
  document.body.appendChild(overlay);
  button.focus();
};

/** 배포된 첫 화면 파일을 주기적으로 읽어, 이 화면과 다른 버전이면 화면을 막는다. */
export function installBuildVersionGuard() {
  if (installed || typeof window === "undefined") return;
  if (!import.meta.env?.PROD) return;
  installed = true;
  const check = createBuildVersionChecker({
    online: () => navigator.onLine !== false,
    current: getBootAssetVersion,
    latest: () =>
      fetchAssetVersion(
        new URL(import.meta.env.BASE_URL || "/", window.location.origin).href,
      ),
    wait: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
  });
  let lastRun = 0;
  const run = (force = false) => {
    if (document.visibilityState === "hidden") return;
    const now = Date.now();
    if (!force && now - lastRun < MIN_GAP_MS) return;
    lastRun = now;
    void check().then((state) => {
      if (state === "stale") showStaleOverlay();
    });
  };
  window.setInterval(() => run(true), CHECK_INTERVAL_MS);
  // 태블릿을 다시 켜거나 다른 앱에서 돌아온 순간이 옛 화면을 가장 많이 만나는 때다.
  document.addEventListener("visibilitychange", () => run());
  window.addEventListener("focus", () => run());
  window.addEventListener("online", () => run());
  window.addEventListener("pageshow", (event) => {
    if ((event as PageTransitionEvent).persisted) run(true);
  });
}
