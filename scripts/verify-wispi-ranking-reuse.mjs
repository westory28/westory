/** When the student Wispi ranking is asked again and when a READY answer is reused; no network. */
import assert from "node:assert/strict";
import { build } from "esbuild";

const fixture = `
export const calls = [];
export const state = { uid: "student-a", status: "READY", empty: false, now: Date.now() };
export const auth = { get currentUser() { return state.uid ? { uid: state.uid } : null; } };
const ranking = (data) => ({
  semesterId: data.year + "-" + data.semester, dayKey: "2026-11-27", asOfMs: Date.parse("2026-11-27T23:59:00+09:00"),
  status: state.status, filter: data.filter, myClassKey: "2_3", classes: [{ key: "2_3", label: "2학년 3반" }],
  rows: state.status === "READY" && !state.empty ? [{ entryId: "1", rank: 1, displayName: "학생", returnPercent: 3.5 }] : [],
  charts: [], nextCursor: null, hasMore: false,
});
export const getHistoryDictionaryCallable = async (name) => async (data) => {
  calls.push({ name, uid: state.uid, filter: data.filter, cursor: data.cursor || "", semester: data.semester });
  return { data: ranking(data) };
};
export const withStudentWisStockReadRetry = (task) => task();
`;
const bundled = await build({
  entryPoints: ["src/lib/studentWisStockRanking.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  target: "node20",
  plugins: [
    {
      name: "offline-service-boundary",
      setup(plugin) {
        plugin.onResolve({ filter: /^\.\/(firebase|historyDictionarySession|studentWisStockReadRetry)$/ }, () => ({
          path: "service",
          namespace: "fixture",
        }));
        plugin.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: fixture, loader: "js" }));
      },
    },
  ],
});
const source = bundled.outputFiles[0].text.replace(/export \{/, "export { calls as __calls, state as __state,");
const ranking = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const calls = ranking.__calls, state = ranking.__state;
const scope = { year: "2026", semester: "2" };
const ask = (options) => ranking.getStockRanking(scope, new AbortController().signal, options);
const realNow = Date.now;
let offsetMs = 0;
Date.now = () => realNow() + offsetMs;
try {
  await ask();
  await ask();
  await ask({ filter: "all" });
  assert.equal(calls.length, 1, "a READY answer of the same account, semester and filter is reused");
  await ask({ filter: "2_3" });
  assert.equal(calls.length, 2, "another filter is asked");
  await ask({ filter: "all", cursor: "page-2" });
  assert.equal(calls.length, 3, "another page is asked");
  await ranking.getStockRanking({ year: "2026", semester: "1" }, new AbortController().signal);
  assert.equal(calls.length, 4, "another semester is asked");
  state.uid = "student-b";
  await ask();
  assert.equal(calls.length, 5, "another account is asked");
  assert.equal(calls[4].uid, "student-b");
  state.uid = "student-a";
  offsetMs = 5 * 60_000;
  await ask();
  assert.equal(calls.length, 6, "a reused answer expires after five minutes");
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(ranking.getStockRanking(scope, aborted.signal), "an aborted request never answers from reuse");
  state.status = "NOT_READY";
  await ask({ filter: "1_1" });
  await ask({ filter: "1_1" });
  assert.equal(calls.length, 8, "NOT_READY is asked again so a newly published day appears");
  state.uid = "";
  await ask({ filter: "1_2" });
  await ask({ filter: "1_2" });
  assert.equal(calls.length, 10, "without a signed-in account nothing is reused");
  state.uid = "student-a";
  state.status = "READY";
  // Midnight in Korea asks again although five minutes have not passed.
  const kstNow = realNow() + 9 * 3_600_000;
  const nextMidnight = (Math.floor(kstNow / 86_400_000) + 1) * 86_400_000 - 9 * 3_600_000;
  offsetMs = nextMidnight - realNow() - 60_000;
  await ask({ filter: "3_1" });
  await ask({ filter: "3_1" });
  assert.equal(calls.length, 11);
  offsetMs += 90_000;
  await ask({ filter: "3_1" });
  assert.equal(calls.length, 12, "a new Korean day is asked again");
  // A reload after a stale day or a refused chart forgets every reused answer.
  ranking.forgetStockRankingReuse();
  await ask({ filter: "3_1" });
  assert.equal(calls.length, 13, "a forced reload asks the server");
  // A READY day without any ranked student is cheap and is asked again.
  state.empty = true;
  await ask({ filter: "3_2" });
  await ask({ filter: "3_2" });
  assert.equal(calls.length, 15, "an empty READY answer is not reused");
} finally {
  Date.now = realNow;
}
console.log("PASS Wispi ranking reuse: READY answers are reused for five minutes per account, Korean day, semester, filter and page; other scopes, NOT_READY, signed-out, aborted and forced-reload requests are not served from reuse.");
