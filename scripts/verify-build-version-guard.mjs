import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// 새 버전 감지: 같은 버전이면 그대로, 다른 버전이 두 번 연속 보이면 막고, 한 번 섞여 보이거나
// 읽지 못하면 막지 않는다.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const compiled = await build({
  entryPoints: [path.join(root, "src/lib/buildVersionGuard.ts")],
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
  logLevel: "silent",
});
const { createBuildVersionChecker, CONFIRM_DELAY_MS } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString("base64")}`
);

const run = async (
  name,
  { current = "A", answers = [], online = true },
  expected,
  reads,
) => {
  let count = 0;
  const waits = [];
  const check = createBuildVersionChecker({
    online: () => online,
    current: () => current,
    latest: async () => {
      const answer = answers[count++];
      if (answer instanceof Error) throw answer;
      return answer ?? null;
    },
    wait: async (ms) => void waits.push(ms),
  });
  const state = await check();
  assert.equal(state, expected, `${name}: state`);
  assert.equal(count, reads, `${name}: reads`);
  if (reads === 2)
    assert.deepEqual(waits, [CONFIRM_DELAY_MS], `${name}: confirm wait`);
  console.log(`ok - ${name}`);
  return { check, reads: () => count };
};

await run("같은 버전이면 그대로 둔다", { answers: ["A"] }, "current", 1);
const stale = await run(
  "다른 버전이 두 번 보이면 막는다",
  { answers: ["B", "B"] },
  "stale",
  2,
);
assert.equal(await stale.check(), "stale");
assert.equal(stale.reads(), 2, "한 번 막힌 화면은 다시 읽지 않고 계속 막는다");
console.log("ok - 한 번 막히면 계속 막는다");
await run(
  "배포 중 한 번 섞여 보이면 막지 않는다",
  { answers: ["B", "A"] },
  "current",
  2,
);
await run(
  "확인 읽기가 실패하면 막지 않는다",
  { answers: ["B", new Error("net")] },
  "unknown",
  2,
);
await run(
  "읽기가 실패하면 막지 않는다",
  { answers: [new Error("net")] },
  "unknown",
  1,
);
await run("빈 응답이면 막지 않는다", { answers: [null] }, "unknown", 1);
await run(
  "오프라인이면 읽지 않는다",
  { online: false, answers: ["B", "B"] },
  "unknown",
  0,
);
await run(
  "현재 버전을 모르면 읽지 않는다",
  { current: null, answers: ["B", "B"] },
  "unknown",
  0,
);

// 동시에 여러 번 불러도 한 번만 읽는다.
let reads = 0;
const shared = createBuildVersionChecker({
  online: () => true,
  current: () => "A",
  latest: async () => (reads++, "A"),
  wait: async () => {},
});
assert.deepEqual(await Promise.all([shared(), shared(), shared()]), [
  "current",
  "current",
  "current",
]);
assert.equal(reads, 1);
console.log("ok - 동시에 불러도 한 번만 읽는다");
console.log("build version guard: all checks passed");
