/**
 * App Check readiness must never hang a protected action: a reCAPTCHA script
 * that fails or stalls, or a token that never arrives, ends in a clear error
 * and the next attempt tries again. Synthetic window/document; no Firebase.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const file = "src/lib/appCheck.ts";
const source = ts
  .transpileModule(readFileSync(path.join(root, file), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  })
  .outputText.replaceAll("import.meta.env", "__env");
const flush = () => new Promise((resolve) => setImmediate(resolve));

const load = ({ token = () => Promise.resolve({ token: "t" }) } = {}) => {
  const timers = new Map();
  let nextTimer = 1;
  const scripts = [];
  const calls = { initialize: 0, getToken: 0 };
  const window = {
    setTimeout(callback, milliseconds) {
      const id = nextTimer++;
      timers.set(id, { callback, milliseconds });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };
  const document = {
    createElement(tag) {
      assert.equal(tag, "script");
      return {
        removed: false,
        remove() {
          this.removed = true;
        },
      };
    },
    head: {
      appendChild(script) {
        scripts.push(script);
      },
    },
  };
  const exports = {};
  vm.runInNewContext(
    source,
    {
      exports,
      window,
      document,
      Promise,
      __env: { DEV: false, VITE_FIREBASE_APPCHECK_SITE_KEY: "site-key" },
      require(name) {
        if (name === "./firebase") return { app: {} };
        if (name === "firebase/app-check")
          return {
            ReCaptchaEnterpriseProvider: class {},
            initializeAppCheck() {
              calls.initialize++;
              return { appCheck: true };
            },
            getToken() {
              calls.getToken++;
              return token();
            },
          };
        throw new Error(`Unexpected dependency: ${name}`);
      },
    },
    { filename: file },
  );
  const fireTimers = () => {
    const due = [...timers.values()];
    timers.clear();
    for (const timer of due) timer.callback();
    return due.map((timer) => timer.milliseconds);
  };
  const readyRecaptcha = () => {
    window.grecaptcha = { enterprise: { ready: (callback) => callback() } };
  };
  return { ...exports, scripts, calls, timers, fireTimers, readyRecaptcha };
};
const settle = async (promise) => {
  let outcome = null;
  promise.then(
    (value) => (outcome = { value }),
    (error) => (outcome = { error }),
  );
  await flush();
  await flush();
  return () => outcome;
};

// 1. The script fails to load: report it, never initialize, retry next time.
{
  const page = load();
  const first = await settle(page.ensureWestoryAppCheck());
  assert.equal(page.scripts.length, 1, "the reCAPTCHA script is requested");
  page.scripts[0].onerror();
  await flush();
  assert.equal(first().error?.code, "app-check/unavailable");
  assert.equal(page.scripts[0].removed, true, "the failed script is removed");
  assert.equal(page.calls.initialize, 0, "App Check stays uninitialized");
  assert.equal(page.timers.size, 0, "the time limit is cleared");

  const second = await settle(page.ensureWestoryAppCheck());
  assert.equal(page.scripts.length, 2, "the next attempt loads it again");
  page.readyRecaptcha();
  page.scripts[1].onload();
  await flush();
  await flush();
  assert.deepEqual(second(), { value: undefined });
  assert.equal(page.calls.initialize, 1);
  assert.equal(page.calls.getToken, 1);
  assert.equal(page.timers.size, 0);
}

// 2. The script stalls: give up after the limit; a later attempt awaits the
//    same download instead of adding a second script.
{
  const page = load();
  const first = await settle(page.ensureWestoryAppCheck());
  assert.deepEqual(page.fireTimers(), [15_000]);
  await flush();
  assert.equal(first().error?.code, "app-check/unavailable");
  assert.equal(page.calls.initialize, 0);

  const second = await settle(page.ensureWestoryAppCheck());
  assert.equal(page.scripts.length, 1, "no duplicate script");
  page.readyRecaptcha();
  page.scripts[0].onload();
  await flush();
  await flush();
  assert.deepEqual(second(), { value: undefined });
  assert.equal(page.calls.initialize, 1);
}

// 3. The token never arrives: stop after the limit, and try again next time.
{
  const page = load({ token: () => new Promise(() => {}) });
  page.readyRecaptcha();
  const first = await settle(page.ensureWestoryAppCheck());
  assert.equal(page.scripts.length, 0, "an already loaded script is reused");
  assert.equal(page.calls.initialize, 1);
  assert.deepEqual(page.fireTimers(), [20_000]);
  await flush();
  assert.equal(first().error?.code, "app-check/unavailable");

  await settle(page.ensureWestoryAppCheck());
  assert.equal(page.calls.initialize, 1, "initialized only once");
  assert.equal(page.calls.getToken, 2, "the next attempt asks again");
}

console.log("verify-app-check-timeout: 3 scenarios passed");
