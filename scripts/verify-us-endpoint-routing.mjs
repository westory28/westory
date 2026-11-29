/** Which endpoint the shared session callable uses for callables also served beside the database; no network. */
import assert from "node:assert/strict";
import { build } from "esbuild";

const fixture = `
export const calls = [];
export const plan = new Map();
export const callWithApplicationSession = async (name, data) => {
  calls.push(name);
  const step = (plan.get(name) || []).shift();
  if (step?.error) throw Object.assign(new Error(step.error), { code: "functions/" + step.error });
  return { data: { from: name, echo: data } };
};
export const ensureApplicationSessionProof = async () => {};
`;
const bundled = await build({
  entryPoints: ["src/lib/historyDictionarySession.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  target: "node20",
  plugins: [
    {
      name: "offline-session",
      setup(plugin) {
        plugin.onResolve({ filter: /^\.\/applicationSession$/ }, () => ({ path: "session", namespace: "fixture" }));
        plugin.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: fixture, loader: "js" }));
      },
    },
  ],
});
const source = bundled.outputFiles[0].text.replace(/export \{/, "export { calls as __calls, plan as __plan,");
const session = await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
const calls = session.__calls, plan = session.__plan;
const ask = async (name, data = { year: "2026", semester: "2" }) =>
  (await (await session.getHistoryDictionaryCallable(name))(data)).data;
const fresh = () => {
  calls.length = 0;
  plan.clear();
};
const moved = {
  getStudentVisibleLessons: "getStudentVisibleLessonsFast",
  checkStudentAttendance: "checkStudentAttendanceFast",
  executeLessonCorePointCommand: "executeLessonCorePointCommandFast",
  getWeplayLobby: "getWeplayLobbyFast",
  getWeplayRanking: "getWeplayRankingFast",
};
for (const [seoul, fast] of Object.entries(moved)) {
  fresh();
  const answer = await ask(seoul, { year: "2026", semester: "2", probe: seoul });
  assert.equal(answer.from, fast, `${seoul} is sent beside the database first`);
  assert.deepEqual(answer.echo, { year: "2026", semester: "2", probe: seoul }, "the payload is unchanged");
  assert.deepEqual(calls, [fast]);
  for (const code of ["internal", "unavailable", "deadline-exceeded", "unknown", "not-found"]) {
    fresh();
    plan.set(fast, [{ error: code }]);
    assert.equal((await ask(seoul)).from, seoul, `${code} falls back to Seoul`);
    assert.deepEqual(calls, [fast, seoul]);
  }
  for (const code of ["permission-denied", "unauthenticated", "failed-precondition", "invalid-argument", "resource-exhausted", "already-exists"]) {
    fresh();
    plan.set(fast, [{ error: code }]);
    await assert.rejects(ask(seoul), (error) => error.code === `functions/${code}`, `${code} is final`);
    assert.deepEqual(calls, [fast], `${code} is not asked again in Seoul`);
  }
  fresh();
  plan.set(fast, [{ error: "unavailable" }]);
  plan.set(seoul, [{ error: "permission-denied" }]);
  await assert.rejects(ask(seoul), (error) => error.code === "functions/permission-denied", "the Seoul answer decides after a fallback");
}
// A missing deployment (unimplemented) is remembered for the page load.
fresh();
plan.set("getWeplayLobbyFast", [{ error: "unimplemented" }]);
assert.equal((await ask("getWeplayLobby")).from, "getWeplayLobby");
calls.length = 0;
assert.equal((await ask("getWeplayLobby")).from, "getWeplayLobby");
assert.deepEqual(calls, ["getWeplayLobby"], "an unimplemented endpoint is not asked again");
// Every other callable keeps its own endpoint.
for (const name of ["submitWeplayAnswer", "startWeplayGame", "executeCommand", "getStudentWisStockRanking", "getYutPublication"]) {
  fresh();
  assert.equal((await ask(name)).from, name);
  assert.deepEqual(calls, [name]);
}
console.log("PASS US endpoint routing: five moved callables go beside the database first with the same payload; lost, unanswered or missing endpoints fall back once to Seoul; refusals are final; every other callable is unchanged.");
