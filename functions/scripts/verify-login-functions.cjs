const assert = require("node:assert/strict");

// Import the actual deployment entrypoint without contacting live services.
process.env.GCLOUD_PROJECT = "demo-westory-session-exports";
process.env.GOOGLE_CLOUD_PROJECT = process.env.GCLOUD_PROJECT;
process.env.FIREBASE_CONFIG = JSON.stringify({
  projectId: process.env.GCLOUD_PROJECT,
});
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:18192";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:19192";

const deployedFunctions = require("../index.js");
const { callableExports } = require("../sessionAuthority");
const lifecycleNames = [
  "openApplicationSession",
  "beginApplicationSessionReauthentication",
  "touchApplicationSession",
  "closeApplicationSession",
];

for (const name of lifecycleNames) {
  const callable = deployedFunctions[name];
  assert.equal(typeof callable, "function", `index.js must export ${name}.`);
  assert.equal(
    callable,
    callableExports[name],
    `${name} must use the canonical sessionAuthority callable.`,
  );
  assert.deepEqual(
    callable.__endpoint?.region,
    ["asia-northeast3"],
    `${name} must deploy in asia-northeast3.`,
  );
  assert.equal(
    callable.__endpoint?.platform,
    "gcfv2",
    `${name} must remain a second-generation function.`,
  );
  assert.ok(
    Object.hasOwn(callable.__endpoint, "callableTrigger"),
    `${name} must be an HTTPS callable function.`,
  );
  assert.equal(typeof callable.run, "function", `${name} must expose its callable handler.`);
}

// The twin beside the database must be the Seoul handler itself, with no
// option that changes cost or behaviour.
const twin = deployedFunctions.openApplicationSessionFast;
assert.equal(typeof twin, "function", "index.js must export openApplicationSessionFast.");
assert.notEqual(twin, callableExports.openApplicationSession, "The twin is a separate endpoint.");
assert.deepEqual(twin.__endpoint?.region, ["us-central1"]);
assert.equal(twin.__endpoint?.platform, "gcfv2");
assert.ok(Object.hasOwn(twin.__endpoint, "callableTrigger"));
const seoulEndpoint = callableExports.openApplicationSession.__endpoint;
for (const key of new Set([...Object.keys(twin.__endpoint), ...Object.keys(seoulEndpoint)])) {
  if (key === "region") continue;
  assert.deepEqual(
    twin.__endpoint[key],
    seoulEndpoint[key],
    `openApplicationSessionFast must keep the Seoul callable's ${key}.`,
  );
}
(async () => {
  const seoul = callableExports.openApplicationSession;
  const originalRun = seoul.run;
  const seen = [];
  const reply = { marker: "seoul-handler" };
  seoul.run = async (request) => {
    seen.push(request);
    return reply;
  };
  try {
    const request = { auth: { uid: "synthetic" }, data: { protocolVersion: 2 } };
    assert.equal(await twin.run(request), reply, "The twin returns the Seoul handler's result unchanged.");
    assert.deepEqual(seen, [request]);
    assert.equal(seen[0], request, "The twin forwards the request object itself.");
    seoul.run = async () => {
      throw Object.assign(new Error("refused"), { code: "unauthenticated" });
    };
    await assert.rejects(twin.run(request), { code: "unauthenticated" }, "A refusal passes through the twin.");
  } finally {
    seoul.run = originalRun;
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});

const catalog = deployedFunctions.getQuizEditorCatalog;
for (const name of ["getStudentRegistrationPolicy", "saveStudentRegistrationPolicy"]) {
  const callable = deployedFunctions[name];
  assert.equal(typeof callable, "function", `${name} must be attached to the deployment entrypoint.`);
  assert.deepEqual(callable.__endpoint?.region, ["asia-northeast3"]);
  assert.equal(callable.__endpoint?.platform, "gcfv2");
  assert.ok(Object.hasOwn(callable.__endpoint, "callableTrigger"));
  assert.equal(typeof callable.run, "function");
}
assert.equal(typeof catalog, "function", "index.js must export getQuizEditorCatalog.");
assert.deepEqual(catalog.__endpoint?.region, ["asia-northeast3"]);
assert.equal(catalog.__endpoint?.platform, "gcfv2");
assert.ok(Object.hasOwn(catalog.__endpoint, "callableTrigger"));
assert.equal(typeof catalog.run, "function");

console.log(JSON.stringify({
  suite: "login-functions-deployment-exports",
  passed: true,
  functions: lifecycleNames,
  region: "asia-northeast3",
}));
