import type { AppCheck } from "firebase/app-check";
import { app } from "./firebase";

// Firebase's reCAPTCHA Enterprise provider adds its script without an error
// handler and waits for grecaptcha.ready() and the token with no time limit.
// When the script stalled, every protected teacher action (order approval,
// grants) stayed "처리 중" until the page was reloaded (2026-12-10). The
// script is therefore loaded here, bounded, and handed to App Check only once
// it is ready: a failure is reported, callables that do not need App Check
// keep working, and the next attempt loads the script again.
const RECAPTCHA_ENTERPRISE_URL = "https://www.google.com/recaptcha/enterprise.js";
const RECAPTCHA_READY_TIMEOUT_MS = 15_000;
const APP_CHECK_TOKEN_TIMEOUT_MS = 20_000;

type RecaptchaEnterprise = { ready: (callback: () => void) => void };

let instance: AppCheck | null = null;
let flight: Promise<void> | null = null;
let scriptLoad: Promise<void> | null = null;

const appCheckUnavailable = () =>
  Object.assign(
    new Error(
      "보안 확인이 응답하지 않습니다. 인터넷 연결을 확인하고 화면을 새로고침한 뒤 다시 시도해 주세요.",
    ),
    { code: "app-check/unavailable" },
  );

const within = <T>(work: Promise<T>, milliseconds: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(appCheckUnavailable()),
      milliseconds,
    );
    work.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });

const recaptchaEnterprise = () =>
  (window as unknown as { grecaptcha?: { enterprise?: RecaptchaEnterprise } })
    .grecaptcha?.enterprise;

// A script still loading after a timeout is awaited again, not added twice.
const loadRecaptchaScript = () =>
  (scriptLoad ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = RECAPTCHA_ENTERPRISE_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      scriptLoad = null;
      reject(appCheckUnavailable());
    };
    document.head.appendChild(script);
  }));

const recaptchaReady = async () => {
  if (!recaptchaEnterprise()) await loadRecaptchaScript();
  const recaptcha = recaptchaEnterprise();
  if (!recaptcha) {
    scriptLoad = null;
    throw appCheckUnavailable();
  }
  await new Promise<void>((resolve) => recaptcha.ready(resolve));
};

export const ensureWestoryAppCheck = (): Promise<void> => {
  if (
    import.meta.env.DEV &&
    (import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true" ||
      import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST)
  )
    return Promise.resolve();
  if (flight) return flight;
  flight = (async () => {
    const siteKey = String(
      import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || "",
    ).trim();
    if (!siteKey) throw new Error("운영 인증 설정을 확인해야 합니다.");
    const { initializeAppCheck, ReCaptchaEnterpriseProvider, getToken } =
      await import("firebase/app-check");
    if (!instance) {
      await within(recaptchaReady(), RECAPTCHA_READY_TIMEOUT_MS);
      instance = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(siteKey),
        isTokenAutoRefreshEnabled: true,
      });
    }
    await within(getToken(instance), APP_CHECK_TOKEN_TIMEOUT_MS);
  })().finally(() => {
    flight = null;
  });
  return flight;
};

/** REST reads must carry the same App Check token as SDK reads when configured. */
export const getWestoryAppCheckToken = async (): Promise<string | null> => {
  if (
    !instance &&
    !String(import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || "").trim()
  )
    return null;
  await ensureWestoryAppCheck();
  if (!instance) return null;
  const { getToken } = await import("firebase/app-check");
  return (await within(getToken(instance), APP_CHECK_TOKEN_TIMEOUT_MS)).token;
};
