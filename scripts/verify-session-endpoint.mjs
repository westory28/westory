import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

// The session handshake is asked beside the database first
// (openApplicationSessionFast, us-central1) and through Seoul when that
// endpoint is missing or unreachable. Shipped TypeScript runs here with the
// SDK boundary stubbed: no Firebase SDK, credentials, network or real data.
const compile = (file, replace = (text) => text) =>
  ts.transpileModule(
    replace(fs.readFileSync(new URL(file, import.meta.url), "utf8")),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
const load = (code, modules) => {
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    console: { info() {}, warn() {}, error() {} },
    require: (name) => {
      assert.ok(name in modules, `Unexpected dependency: ${name}`);
      return modules[name];
    },
  });
  return exports;
};
let cases = 0;
const check = async (name, run) => {
  try {
    await run();
    cases++;
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
};
const failure = (code, details) =>
  Object.assign(new Error(code), {
    code: `functions/${code}`,
    ...(details === undefined ? {} : { details }),
  });
const valid = {
  status: "active",
  authTime: 1234,
  authorityGeneration: "w1r2-2026-08-09",
  protocolVersion: 2,
  revision: "a".repeat(64),
};
const FAST = "openApplicationSessionFast",
  SEOUL = "openApplicationSession";
const endpointCode = compile("../src/lib/sessionEndpoint.ts");

// ---- 1. The fallback rule itself -------------------------------------------
const unit = (replies, { timeout, clock = { now: 0 } } = {}) => {
  const api = load(endpointCode, {});
  const calls = [];
  const open = api.createSessionOpenCallable(
    async (name, limit) => {
      if (replies[`build:${name}`]) throw replies[`build:${name}`];
      return async (data) => {
        calls.push({ name, limit, data });
        return replies[name](clock);
      };
    },
    { timeout, now: () => clock.now },
  );
  return { api, calls, open, clock };
};
const payload = { authorityGeneration: "w1r2-2026-08-09", protocolVersion: 2 };

await check("the twin answers: Seoul is never asked", async () => {
  const h = unit({ [FAST]: async () => ({ data: valid }) }, { timeout: 45_000 });
  assert.deepEqual(await h.open(payload), { data: valid });
  assert.deepEqual(h.calls, [{ name: FAST, limit: 12_000, data: payload }]);
  await h.open(payload);
  assert.deepEqual(
    h.calls.map((call) => call.name),
    [FAST, FAST],
  );
});

for (const code of [
  "internal",
  "unavailable",
  "deadline-exceeded",
  "unknown",
  "not-found",
  "unimplemented",
])
  await check(`unreached twin (${code}) → Seoul once, same request`, async () => {
    const h = unit(
      {
        [FAST]: async () => {
          throw failure(code);
        },
        [SEOUL]: async () => ({ data: valid }),
      },
      { timeout: 45_000 },
    );
    assert.deepEqual(await h.open(payload), { data: valid });
    assert.deepEqual(
      h.calls.map((call) => [call.name, call.data]),
      [
        [FAST, payload],
        [SEOUL, payload],
      ],
    );
  });

for (const [code, details] of [
  ["unauthenticated", { reason: "SESSION_REAUTH_REQUIRED" }],
  ["permission-denied", { reason: "SESSION_ACCOUNT_NOT_ALLOWED" }],
  ["permission-denied", { reason: "student-maintenance" }],
  ["permission-denied", { reason: "STUDENT_REGISTRATION_EMAIL_NOT_ALLOWED" }],
  ["failed-precondition", { reason: "SESSION_PROTOCOL_REQUIRED" }],
  ["unauthenticated", { reason: "APP_CHECK_REQUIRED" }],
  // The handler's own "unavailable" answers are decisions, not lost requests.
  ["unavailable", { reason: "SESSION_AUTHORITY_CONFIG_INVALID" }],
  ["unavailable", { reason: "maintenance-config-read-failed" }],
  // Refusals without details from the callable framework itself.
  ["unauthenticated", undefined],
  ["permission-denied", undefined],
  ["invalid-argument", undefined],
  ["resource-exhausted", undefined],
])
  await check(`refusal ${code}/${details?.reason || "-"} is passed on, not retried`, async () => {
    const refused = failure(code, details);
    const h = unit({
      [FAST]: async () => {
        throw refused;
      },
      [SEOUL]: async () => assert.fail("Seoul must not be asked"),
    });
    await assert.rejects(h.open(payload), (error) => error === refused);
    assert.deepEqual(
      h.calls.map((call) => call.name),
      [FAST],
    );
    // A refusal says nothing about the endpoint: it is asked first again.
    await assert.rejects(h.open(payload), (error) => error === refused);
    assert.deepEqual(
      h.calls.map((call) => call.name),
      [FAST, FAST],
    );
  });

await check("Seoul's own answer after a fallback is final", async () => {
  const refused = failure("unauthenticated", { reason: "SESSION_REAUTH_REQUIRED" });
  const h = unit({
    [FAST]: async () => {
      throw failure("internal");
    },
    [SEOUL]: async () => {
      throw refused;
    },
  });
  await assert.rejects(h.open(payload), (error) => error === refused);
  assert.deepEqual(
    h.calls.map((call) => call.name),
    [FAST, SEOUL],
  );
  // Seoul did not succeed, so nothing shows the twin itself is broken.
  await assert.rejects(h.open(payload), (error) => error === refused);
  assert.deepEqual(
    h.calls.map((call) => call.name),
    [FAST, SEOUL, FAST, SEOUL],
  );
});

await check("both unreachable: the Seoul failure surfaces, as before", async () => {
  const offline = failure("internal");
  const h = unit({
    [FAST]: async () => {
      throw failure("internal");
    },
    [SEOUL]: async () => {
      throw offline;
    },
  });
  await assert.rejects(h.open(payload), (error) => error === offline);
});

await check("a twin that cannot be prepared sends nothing and uses Seoul", async () => {
  const h = unit({
    [`build:${FAST}`]: new Error("chunk load failed"),
    [SEOUL]: async () => ({ data: valid }),
  });
  assert.deepEqual(await h.open(payload), { data: valid });
  assert.deepEqual(
    h.calls.map((call) => call.name),
    [SEOUL],
  );
});

await check("time limits: 12s for the twin, the rest of the caller's limit for Seoul", async () => {
  const h = unit(
    {
      [FAST]: async (clock) => {
        clock.now += 12_000;
        throw failure("deadline-exceeded");
      },
      [SEOUL]: async () => ({ data: valid }),
    },
    { timeout: 45_000 },
  );
  await h.open(payload);
  assert.deepEqual(
    h.calls.map((call) => [call.name, call.limit]),
    [
      [FAST, 12_000],
      [SEOUL, 33_000],
    ],
  );
  const untimed = unit({
    [FAST]: async (clock) => {
      clock.now += 300;
      throw failure("internal");
    },
    [SEOUL]: async () => ({ data: valid }),
  });
  await untimed.open(payload);
  assert.deepEqual(
    untimed.calls.map((call) => [call.name, call.limit]),
    [
      [FAST, 12_000],
      [SEOUL, 69_700],
    ],
    "No caller limit means the callable SDK default (70s) in total",
  );
  const short = unit(
    {
      [FAST]: async (clock) => {
        clock.now += 5_000;
        throw failure("deadline-exceeded");
      },
      [SEOUL]: async () => ({ data: valid }),
    },
    { timeout: 5_000 },
  );
  await short.open(payload);
  assert.deepEqual(
    short.calls.map((call) => [call.name, call.limit]),
    [
      [FAST, 5_000],
      [SEOUL, 5_000],
    ],
    "Seoul always gets a usable limit",
  );
});

await check("after Seoul rescued a request, the page skips the twin for 5 minutes only", async () => {
  let twinWorks = false;
  const h = unit(
    {
      [FAST]: async () => {
        if (!twinWorks) throw failure("internal");
        return { data: valid };
      },
      [SEOUL]: async () => ({ data: valid }),
    },
    { timeout: 45_000 },
  );
  await h.open(payload);
  h.clock.now += 60_000;
  await h.open(payload);
  assert.deepEqual(
    h.calls.map((call) => [call.name, call.limit]),
    [
      [FAST, 12_000],
      [SEOUL, 45_000],
      [SEOUL, 45_000],
    ],
  );
  twinWorks = true;
  h.clock.now += 5 * 60_000;
  await h.open(payload);
  assert.equal(h.calls.at(-1).name, FAST);
  await h.open(payload);
  assert.equal(h.calls.at(-1).name, FAST);
});

// ---- 2. The real Firebase router and the real session module ---------------
function app({ sdk, emulator = false, archive = false }) {
  const routes = [],
    connected = [];
  const user = {
    uid: "synthetic-account",
    getIdTokenResult: async () => ({ claims: { auth_time: 1234 } }),
  };
  const auth = { currentUser: user };
  const endpoint = load(endpointCode, {});
  const firebase = load(
    compile("../src/lib/firebase.ts", (text) =>
      text.replaceAll(
        "import.meta.env",
        `(${JSON.stringify(emulator ? { DEV: true, VITE_USE_FIREBASE_EMULATORS: "true" } : {})})`,
      ),
    ),
    {
      "./semesterArchive": {
        isSemesterArchive: archive,
        assertArchiveWritable() {},
      },
      "./loginPerf": { markLoginPerf() {} },
      "./sessionEndpoint": endpoint,
      "firebase/app": { initializeApp: () => ({}) },
      "firebase/auth": { getAuth: () => auth, setPersistence: async () => {} },
      "firebase/firestore": {
        getFirestore: () => ({}),
        connectFirestoreEmulator() {},
      },
      "firebase/functions": {
        getFunctions: (_app, region) => ({ region }),
        connectFunctionsEmulator: (functions) => connected.push(functions.region),
        httpsCallable: (functions, name, options) => async (data) => {
          const route = { region: functions.region, name, options, data };
          routes.push(route);
          return sdk(route);
        },
      },
    },
  );
  const session = load(compile("../src/lib/applicationSession.ts"), {
    "./firebase": firebase,
    "./semesterArchive": { isSemesterArchive: archive },
  });
  return { routes, connected, firebase, session, user, auth, endpoint };
}
const names = (routes) => routes.map((route) => `${route.region}:${route.name}`);

await check("login goes to us-central1 and keeps the caller's options", async () => {
  const h = app({ sdk: async () => ({ data: valid }) });
  await h.session.prepareApplicationSession(h.user);
  assert.deepEqual(JSON.parse(JSON.stringify(h.routes)), [
    {
      region: "us-central1",
      name: FAST,
      options: { timeout: 12_000 },
      data: payload,
    },
  ]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(await h.session.ensureApplicationSessionProof(h.user))),
    {
      authorityGeneration: valid.authorityGeneration,
      protocolVersion: 2,
      revision: valid.revision,
    },
  );
  assert.equal(h.routes.length, 1, "The proof from the twin is reused");
});

for (const code of ["not-found", "internal", "unavailable", "deadline-exceeded"])
  await check(`twin blocked (${code}): login still finishes through Seoul`, async () => {
    const h = app({
      sdk: async (route) => {
        if (route.name === FAST) throw failure(code);
        return { data: valid };
      },
    });
    await h.session.prepareApplicationSession(h.user);
    assert.deepEqual(names(h.routes), [
      `us-central1:${FAST}`,
      `asia-northeast3:${SEOUL}`,
    ]);
    assert.deepEqual(JSON.parse(JSON.stringify(h.routes[1].data)), payload);
    assert.ok(h.routes[1].options.timeout >= 12_000 && h.routes[1].options.timeout <= 45_000);
    const proof = await h.session.ensureApplicationSessionProof(h.user);
    assert.equal(proof.revision, valid.revision);
    // The later command keeps its own region and name.
    await h.session.callWithApplicationSession("executeCommand", { marker: 1 }, h.user);
    assert.equal(names(h.routes).at(-1), "asia-northeast3:executeCommand");
    assert.deepEqual(JSON.parse(JSON.stringify(h.routes.at(-1).data._session)), {
      authorityGeneration: valid.authorityGeneration,
      protocolVersion: 2,
      revision: valid.revision,
    });
  });

await check("a refused sign-in is refused once and clears the proof", async () => {
  const refused = failure("unauthenticated", { reason: "SESSION_REAUTH_REQUIRED" });
  let refuse = false;
  const h = app({
    sdk: async () => {
      if (refuse) throw refused;
      return { data: valid };
    },
  });
  await h.session.prepareApplicationSession(h.user);
  refuse = true;
  await assert.rejects(
    h.session.prepareApplicationSession(h.user, { fresh: true }),
    (error) => error === refused,
  );
  assert.deepEqual(names(h.routes), [`us-central1:${FAST}`, `us-central1:${FAST}`]);
  refuse = false;
  await h.session.ensureApplicationSessionProof(h.user);
  assert.equal(h.routes.length, 3, "The proof was invalidated by the refusal");
});

await check("an answer for another sign-in is rejected from either endpoint", async () => {
  for (const from of [FAST, SEOUL]) {
    const h = app({
      sdk: async (route) => {
        if (from === SEOUL && route.name === FAST) throw failure("internal");
        return { data: { ...valid, authTime: 999 } };
      },
    });
    await assert.rejects(h.session.prepareApplicationSession(h.user), {
      code: "functions/unauthenticated",
    });
  }
});

await check("other callables keep their routes; both emulator regions connect once", async () => {
  const h = app({ sdk: async () => ({ data: valid }), emulator: true });
  for (const [name, region] of [
    ["executeCommand", "asia-northeast3"],
    ["touchApplicationSession", "asia-northeast3"],
    ["beginApplicationSessionReauthentication", "asia-northeast3"],
    ["closeApplicationSession", "asia-northeast3"],
    ["getWisEconomyStateFast", "us-central1"],
    [FAST, "us-central1"],
  ]) {
    await (await h.firebase.getHttpsCallable(name, { timeout: 777 }))({ marker: name });
    assert.deepEqual(JSON.parse(JSON.stringify(h.routes.at(-1))), {
      region,
      name,
      options: { timeout: 777 },
      data: { marker: name },
    });
  }
  await (await h.firebase.getHttpsCallable(SEOUL))(payload);
  assert.deepEqual(JSON.parse(JSON.stringify(h.routes.at(-1))), {
    region: "us-central1",
    name: FAST,
    options: { timeout: 12_000 },
    data: payload,
  });
  assert.deepEqual([...h.connected].sort(), ["asia-northeast3", "us-central1"]);
});

await check("the archive viewer still opens no session", async () => {
  const h = app({ sdk: async () => assert.fail("no call"), archive: true });
  await h.session.prepareApplicationSession(h.user);
  assert.equal(h.routes.length, 0);
});

console.log(`PASS session endpoint routing and Seoul fallback (${cases} cases)`);
