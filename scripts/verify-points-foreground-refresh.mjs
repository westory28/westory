/** Foreground balance refresh: once per return, at most once a minute, deferred rather than dropped; no browser, no network. */
import assert from "node:assert/strict";
import { build } from "esbuild";

const bundled = await build({
  entryPoints: ["src/lib/appEvents.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  target: "es2020",
});
// A fake clock with timers that run only when the test advances it.
let now = 1_000_000;
let timers = [];
let nextId = 1;
globalThis.setTimeout = (fn, ms) => {
  const id = nextId++;
  timers.push({ id, at: now + Math.max(0, ms), fn });
  return id;
};
globalThis.clearTimeout = (id) => {
  timers = timers.filter((timer) => timer.id !== id);
};
Date.now = () => now;
const advance = (ms) => {
  const until = now + ms;
  for (;;) {
    timers.sort((a, b) => a.at - b.at);
    const due = timers[0];
    if (!due || due.at > until) break;
    timers.shift();
    now = due.at;
    due.fn();
  }
  now = until;
};
const window = new EventTarget();
const document = new EventTarget();
document.visibilityState = "visible";
globalThis.window = window;
globalThis.document = document;
Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true });
const events = await import("data:text/javascript;base64," + Buffer.from(bundled.outputFiles[0].text).toString("base64"));
let refreshes = 0;
events.subscribePointsUpdated(() => {
  refreshes += 1;
});
let current = true;
const unsubscribe = events.subscribePointsForegroundRefresh(() => current);
const hide = () => {
  document.visibilityState = "hidden";
  document.dispatchEvent(new Event("visibilitychange"));
};
const show = () => {
  document.visibilityState = "visible";
  document.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("online"));
};

hide();
advance(1000);
assert.equal(refreshes, 0, "hidden events never refresh");
show();
advance(250);
assert.equal(refreshes, 1, "the first return refreshes once after the burst");
hide();
advance(5_000);
show();
advance(250);
assert.equal(refreshes, 1, "a return inside the minute does not refresh at once");
window.dispatchEvent(new Event("focus"));
advance(20_000);
assert.equal(refreshes, 1, "repeated returns inside the minute are merged");
advance(40_000);
assert.equal(refreshes, 2, "the deferred return refreshes once when the minute ends");
advance(120_000);
assert.equal(refreshes, 2, "nothing refreshes without a return");
hide();
advance(1_000);
show();
hide();
advance(120_000);
assert.equal(refreshes, 2, "a deferred refresh is cancelled while the page is hidden");
show();
advance(250);
assert.equal(refreshes, 3, "returning after the minute refreshes promptly");
events.notifyPointsUpdated();
assert.equal(refreshes, 4, "a real Wis change announces itself immediately");
window.dispatchEvent(new Event("focus"));
advance(59_000);
assert.equal(refreshes, 4, "a real change also starts the minute");
advance(1_500);
assert.equal(refreshes, 5);
current = false;
window.dispatchEvent(new Event("focus"));
advance(120_000);
assert.equal(refreshes, 5, "a signed-out or non-current session never refreshes");
unsubscribe();
console.log("PASS points foreground refresh: hidden events never read; the first return reads once; returns within a minute are merged and deferred to its end; hidden pages cancel the deferred read; real changes announce at once.");
