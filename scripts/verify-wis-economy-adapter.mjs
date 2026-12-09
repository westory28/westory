import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createHash, webcrypto } from "node:crypto";
import ts from "typescript";

// Optionally validate every generated payload against a read-only deployed
// source archive. No Firebase runtime or credentials are loaded.
let deployedContract;
if (process.env.WIS_ADAPTER_CONTRACT_PATH) {
  const module = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(process.env.WIS_ADAPTER_CONTRACT_PATH, "utf8") +
      "\nmodule.exports.normalizeQueryForTest = normalizeQuery;",
    {
      module,
      require: (name) => {
        if (name === "node:crypto") return { createHash };
        if (name === "firebase-functions/v2/https")
          return {
            HttpsError: class extends Error {
              constructor(code, message, details) {
                super(message);
                this.code = code;
                this.details = details;
              }
            },
          };
        if (name === "./semesterCore")
          return { normalizeSemesterId: (value) => value };
        return {};
      },
    },
  );
  deployedContract = module.exports;
}

// Execute the real adapters against synthetic canonical query/command services.
// No Firebase SDK, credentials, browser automation or production calls.
const compile = (name) =>
  ts.transpileModule(
    fs.readFileSync(new URL(`../src/lib/${name}.ts`, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
const account = {
  accountId: "account-a",
  studentUid: "student-a",
  displayName: "합성학생",
  grade: "1",
  classNumber: "2",
  studentNumber: "3",
  balance: 140,
  earnedTotal: 150,
  rankEarnedTotal: 130,
  spentTotal: 10,
  adjustedTotal: 0,
  revision: 4,
};
const state = (extra = {}) => ({
  semesterId: "2026-2",
  manifestRevision: 7,
  readOnly: false,
  economy: { revision: 8, status: "ACTIVE_OPEN" },
  account,
  accounts: [account],
  ledger: [],
  products: [],
  inventory: [],
  orders: [],
  hallOfFame: null,
  hallOfFameConfigRevision: 3,
  nextCursor: "",
  ...extra,
});
const product = {
  productId: "p1",
  revision: 2,
  name: "합성상품",
  description: "",
  imageUrl: "",
  active: true,
};
const inventory = {
  inventoryId: "i1",
  productId: "p1",
  revision: 3,
  price: 20,
  stock: 5,
  available: 4,
  reserved: 1,
  active: true,
};
const config = { year: "2026", semester: "2" };
const makeUser = (uid = "student-a", epoch = 10) => ({
  uid,
  epoch,
  getIdTokenResult: async function () {
    return { claims: { auth_time: this.epoch } };
  },
});
function harness(service = async () => state(), sharedStorage = new Map()) {
  const auth = { currentUser: makeUser() },
    calls = [],
    storage = sharedStorage,
    modules = {},
    sensitive = [];
  const deps = {
    "./firebase": { auth },
    "../features/avatar/events": { getAvatarRevision: () => 0 },
    "./historyDictionarySession": {
      getHistoryDictionaryCallable:
        async (transportName) => async (payload) => {
          const name =
            {
              getWisEconomyStateFast: "getWisEconomyState",
              executeWisCommandFast: "executeCommand",
              getWisCommandStatusFast: "getCommandStatus",
            }[transportName] || transportName;
          if (deployedContract && name === "executeCommand")
            deployedContract.normalizeWisPayload(
              payload.commandType,
              payload.payload,
            );
          if (deployedContract && name === "getWisEconomyState")
            deployedContract.normalizeQueryForTest(payload);
          calls.push({ name, transportName, payload });
          return { data: await service(name, payload) };
        },
    },
    "./semesterScope": { getYearSemester: (input) => input || config },
    "./semesterArchive": { isSemesterArchive: false },
    "./points": {
      getPointPolicy: async () => ({
        rankPolicy: { emojiPolicy: { defaultEmojiId: "smile" } },
      }),
      getPointRankManualAdjustEarnedPointsByUid: async () => {
        throw Error("Legacy rank fallback must not run");
      },
    },
    "./pointRanks": {
      needsPointRankLegacyFallback: () => false,
      getPointRankDisplay: ({ wallet }) => ({ balance: wallet?.balance }),
      getPointRankAllowedEmojiIds: () => ["smile"],
      getPointRankEmojiEntryById: (_policy, id) =>
        id === "smile" ? { id: "smile", emoji: "😀" } : null,
      getPointRankEmojiEntryByValue: (_policy, value) =>
        value === "😀" ? { id: "smile", emoji: "😀" } : null,
    },
    "./sensitiveOperation": {
      ensureSensitiveOperation: async () =>
        sensitive.push(auth.currentUser.uid),
    },
    "./safeStorage": {
      readStorage: (key) => storage.get(key) || null,
      writeStorage: (key, value) => storage.set(key, value),
      removeStorage: (key) => storage.delete(key),
    },
    "firebase/firestore": {
      Timestamp: class {
        static fromMillis(value) {
          return new this(Math.floor(value / 1000), (value % 1000) * 1e6);
        }
        constructor(seconds, nanoseconds) {
          this.seconds = seconds;
          this.nanoseconds = nanoseconds;
        }
        toMillis() {
          return this.seconds * 1000 + this.nanoseconds / 1e6;
        }
      },
    },
  };
  const load = (name) => {
    if (modules[name]) return modules[name];
    const exports = {};
    modules[name] = exports;
    vm.runInNewContext(compile(name), {
      exports,
      require: (name) => {
        if (name in deps) return deps[name];
        if (name.startsWith("./")) return load(name.slice(2));
        throw Error(`Unexpected dependency ${name}`);
      },
      crypto: webcrypto,
      TextEncoder,
      console,
    });
    return exports;
  };
  return {
    auth,
    calls,
    storage,
    sensitive,
    client: load("wisEconomyClient"),
    student: load("studentWis"),
    adapter: load("pointEconomyAdapter"),
    promotion: load("pointRankPromotion"),
    events: load("appEvents"),
    reload: () => harness(service, storage),
  };
}
let count = 0;
const test = async (name, run) => {
  try {
    await run();
    count++;
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
};
await test("Own student reads deduplicate pending work and use canonical scope", async () => {
  const gate = deferred(),
    h = harness(async () => gate.promise);
  const one = h.student.getStudentPointWallet(config, "student-a"),
    two = h.student.getStudentPointWallet(config, "student-a");
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].name, "getWisEconomyState");
  assert.equal(h.calls[0].payload.audience, "student");
  assert.equal(h.calls[0].payload.source, "CURRENT");
  assert.equal(h.calls[0].transportName, "getWisEconomyStateFast");
  assert.equal(h.calls[0].payload.includeLedger, false);
  gate.resolve(state());
  const [wallet] = await Promise.all([one, two]);
  assert.equal(wallet.balance, 140);
  assert.equal(wallet.rankEarnedTotal, 130);
  assert.equal(wallet.class, "2");
  await h.student.getStudentPointWallet(config, "student-a");
  assert.equal(
    h.calls.length,
    2,
    "Settled results are not cached across sessions",
  );
});
await test("Cumulative earnings remain strict numbers through the actual wallet adapter", async () => {
  for (const earnedTotal of [0, 9999, 10000, 10010, "10000", NaN, -1, null, undefined, 10000.5, Infinity]) {
    const h = harness(async () => state({ account: { ...account, earnedTotal, rankEarnedTotal: 20000 } }));
    const wallet = await h.student.getStudentPointWallet(config, "student-a");
    assert.equal(wallet.earnedTotal, Number.isSafeInteger(earnedTotal) && earnedTotal >= 0 ? earnedTotal : 0);
    assert.equal(wallet.rankEarnedTotal, 20000, "The retained ledger counter is unchanged and is not a cumulative fallback");
    assert.equal(h.calls.length, 1);
  }
});
for (const change of ["account", "same-uid-object", "epoch"])
  await test(`Stale query rejects ${change}`, async () => {
    const gate = deferred(),
      h = harness(async () => gate.promise);
    const pending = h.student.getStudentPointWallet(config, "student-a");
    for (let i = 0; i < 20; i++) await Promise.resolve();
    if (change === "epoch") h.auth.currentUser.epoch++;
    else
      h.auth.currentUser = makeUser(
        change === "account" ? "student-b" : "student-a",
      );
    gate.resolve(state());
    await assert.rejects(pending);
  });
for (const response of [
  state({ semesterId: "2025-1" }),
  state({ account: { ...account, studentUid: "student-b" } }),
])
  await test("Mismatched server scope fails closed", async () => {
    const h = harness(async () => response);
    await assert.rejects(h.student.getStudentPointWallet(config, "student-a"));
  });
await test("Denied queries never read retired wallets", async () => {
  const h = harness(async () => {
    throw Object.assign(Error("denied"), {
      code: "functions/permission-denied",
    });
  });
  await assert.rejects(h.student.getStudentPointWallet(config, "student-a"));
  assert.equal(h.calls.length, 1);
});
await test("Projection activity, timestamps and private order uid map correctly", async () => {
  const h = harness(async () =>
    state({
      ledger: [
        {
          ledgerEntryId: "l1",
          type: "GRANT",
          activityType: "history_dictionary",
          delta: 2,
          balanceAfter: 140,
          createdAt: { _seconds: 123, _nanoseconds: 456 },
        },
      ],
      orders: [
        {
          orderId: "o1",
          productId: "p1",
          productName: "상품",
          totalPrice: 20,
          status: "REQUESTED",
          createdAt: { seconds: 123 },
        },
      ],
    }),
  );
  const entries = await h.student.listStudentPointTransactions(
    config,
    "student-a",
  );
  assert.equal(entries[0].activityType, "history_dictionary");
  assert.equal(entries[0].createdAt.toMillis(), 123000.000456);
  const orders = await h.student.listStudentPointOrders(config);
  assert.equal(orders[0].uid, "student-a");
  assert.equal(orders[0].status, "requested");
  assert.equal(orders[0].studentName, "합성학생");
});
await test("Stock and visibility honor audience, including sold out products", async () => {
  const h = harness(async () =>
    state({
      products: [product, { ...product, productId: "hidden", active: false }],
      inventory: [
        { ...inventory, available: 0 },
        { ...inventory, productId: "hidden" },
      ],
    }),
  );
  const student = await h.student.listStudentPointProducts(config);
  assert.equal(student.length, 1);
  assert.equal(student[0].stock, 0);
  const teacher = await h.adapter.listCanonicalPointProducts(config);
  assert.equal(teacher.length, 2);
  assert.equal(teacher[0].stock, 5);
});
await test("Teacher lists follow cursors and preserve approval boundaries", async () => {
  const h = harness(async (name, payload) =>
    state(
      payload.cursor
        ? { accounts: [{ ...account, studentUid: "student-b" }] }
        : { nextCursor: "cursor-2" },
    ),
  );
  h.auth.currentUser = makeUser("teacher");
  const wallets = await h.adapter.listCanonicalPointWallets(config);
  assert.equal(wallets.length, 2);
  assert.equal(h.calls.length, 2);
  assert.equal(h.calls[1].payload.cursor, "cursor-2");
  assert.ok(h.calls.every((call) => call.payload.audience === "teacher"));
});
await test("Teacher overview requests only the selected cursor page and preserves filter scope", async () => {
  const h = harness(async () => state({ nextCursor: "opaque-cursor" }));
  h.auth.currentUser = makeUser("teacher");
  const overview = {
    grade: "3",
    classNumber: "2",
    studentNumber: "1",
    namePrefix: "가",
    sortField: "earnedTotal",
    direction: "desc",
  };
  const page = await h.adapter.getCanonicalPointWalletPage(
    config,
    overview,
    "previous-cursor",
    20,
  );
  assert.equal(page.wallets.length, 1);
  assert.equal(page.nextCursor, "opaque-cursor");
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].payload.audience, "teacher");
  assert.equal(h.calls[0].payload.projection, "overview");
  assert.equal(h.calls[0].payload.semesterId, "2026-2");
  assert.equal(h.calls[0].payload.cursor, "previous-cursor");
  assert.equal(h.calls[0].payload.limit, 20);
  assert.deepEqual(
    JSON.parse(JSON.stringify(h.calls[0].payload.overview)),
    overview,
  );
});
await test("Purchase uses revisions and remains idempotent after UI refresh failure", async () => {
  const h = harness(async (name) =>
    name === "getWisEconomyState"
      ? state({ products: [product], inventory: [inventory] })
      : {
          status: "SUCCEEDED",
          result: { orderId: "order1", ledgerEntryId: "debit1", balance: 120 },
        },
  );
  const input = {
    config,
    productId: "p1",
    requestKey: "request1",
    memo: "합성요청",
  };
  await h.adapter.createCanonicalPurchase(input);
  await h.adapter.createCanonicalPurchase(input);
  const commands = h.calls.filter((item) => item.name === "executeCommand");
  assert.equal(commands.length, 1);
  assert.equal(commands[0].payload.commandType, "placeWisOrder");
  const payload = commands[0].payload.payload;
  assert.equal(payload.expectedSemesterRevision, 7);
  assert.equal(payload.expectedEconomyRevision, 8);
  assert.equal(payload.expectedAccountRevision, 4);
  assert.equal(payload.expectedInventoryRevision, 3);
  assert.equal(payload.quantity, 1);
  assert.equal(h.sensitive.length, 0);
});
await test("Lost command response recovers receipt without replay mutation", async () => {
  const h = harness(async (name) => {
    if (name === "getWisEconomyState")
      return state({ products: [product], inventory: [inventory] });
    if (name === "executeCommand")
      throw Object.assign(Error("lost"), { code: "functions/unavailable" });
    return {
      status: "SUCCEEDED",
      result: { orderId: "receipt-order", balance: 120 },
    };
  });
  const result = await h.adapter.createCanonicalPurchase({
    config,
    productId: "p1",
    requestKey: "receipt",
  });
  assert.equal(result.orderId, "receipt-order");
  assert.equal(
    h.calls.filter((call) => call.name === "executeCommand").length,
    1,
  );
  assert.equal(
    h.calls.filter((call) => call.name === "getCommandStatus").length,
    1,
  );
});
await test("Unknown outcome retains exact command and revisions on user retry", async () => {
  let fail = true;
  const h = harness(async (name) => {
    if (name === "getWisEconomyState")
      return state({ products: [product], inventory: [inventory] });
    if (fail)
      throw Object.assign(Error("offline"), { code: "functions/unavailable" });
    return {
      status: "SUCCEEDED",
      result: { orderId: "retry-order", balance: 120 },
    };
  });
  const input = { config, productId: "p1", requestKey: "retry" };
  await assert.rejects(h.adapter.createCanonicalPurchase(input));
  fail = false;
  await h.adapter.createCanonicalPurchase(input);
  const commands = h.calls.filter((call) => call.name === "executeCommand");
  assert.equal(commands.length, 2);
  assert.equal(JSON.stringify(commands[0]), JSON.stringify(commands[1]));
  assert.equal(
    h.calls.filter((call) => call.name === "getWisEconomyState").length,
    1,
  );
});
await test("Product resumes after acknowledged metadata and unknown inventory", async () => {
  let fail = true;
  const h = harness(async (name, payload) => {
    if (name === "getWisEconomyState")
      return state({ account: null, accounts: [] });
    if (name === "getCommandStatus")
      throw Object.assign(Error("offline"), { code: "functions/unavailable" });
    if (payload.commandType === "upsertWisProduct")
      return {
        status: "SUCCEEDED",
        result: {
          productId: payload.payload.productId,
          revision: 1,
          inventoryRevision: null,
        },
      };
    if (fail)
      throw Object.assign(Error("lost"), { code: "functions/unavailable" });
    return { status: "SUCCEEDED", result: { revision: 1 } };
  });
  h.auth.currentUser = makeUser("teacher");
  const product = { name: "상품", price: 10, stock: 4 };
  await assert.rejects(
    h.adapter.upsertCanonicalPointProduct(config, product, { uid: "teacher" }),
  );
  fail = false;
  const saved = await h.adapter.upsertCanonicalPointProduct(config, product, {
    uid: "teacher",
  });
  assert.ok(saved.id);
  assert.equal(
    h.calls.filter((call) => call.payload.commandType === "upsertWisProduct")
      .length,
    1,
  );
  const inventoryCommands = h.calls.filter(
    (call) =>
      call.name === "executeCommand" &&
      call.payload.commandType === "upsertWisInventory",
  );
  assert.equal(inventoryCommands.length, 2);
  assert.equal(
    inventoryCommands[0].payload.commandId,
    inventoryCommands[1].payload.commandId,
  );
  assert.equal(h.sensitive.length, 2);
});
await test("Manual correction resumes only replacement after a completed reverse", async () => {
  let fail = true;
  const h = harness(async (name, payload) => {
    if (name === "getWisEconomyState")
      return state({
        ledger: [{ ledgerEntryId: "old", type: "GRANT", delta: 10 }],
      });
    if (name === "getCommandStatus")
      throw Object.assign(Error("offline"), { code: "functions/unavailable" });
    if (payload.commandType === "reverseWisEntry")
      return {
        status: "SUCCEEDED",
        result: { accountId: "account-a", balance: 130 },
      };
    if (fail)
      throw Object.assign(Error("offline"), { code: "functions/unavailable" });
    return {
      status: "SUCCEEDED",
      result: { accountId: "account-a", ledgerEntryId: "new", balance: 145 },
    };
  });
  h.auth.currentUser = makeUser("teacher");
  const input = {
    config,
    transactionId: "old",
    action: "update",
    nextDelta: 15,
  };
  await assert.rejects(h.adapter.updateCanonicalPointAdjustment(input));
  const recovery = h.adapter.getPendingCanonicalPointAdjustment(config);
  assert.equal(recovery.transactionId, "old");
  assert.equal(recovery.nextDelta, 15);
  await assert.rejects(
    h.adapter.updateCanonicalPointAdjustment({ ...input, nextDelta: 20 }),
    /이전 조정/,
  );
  h.auth.currentUser = makeUser("other-teacher");
  assert.equal(h.adapter.getPendingCanonicalPointAdjustment(config), null);
  h.auth.currentUser = makeUser("teacher");
  assert.equal(
    h.adapter.getPendingCanonicalPointAdjustment({
      year: "2026",
      semester: "1",
    }),
    null,
  );
  fail = false;
  const reloaded = h.reload();
  reloaded.auth.currentUser = makeUser("teacher");
  const result = await reloaded.adapter.updateCanonicalPointAdjustment({
    config,
    ...reloaded.adapter.getPendingCanonicalPointAdjustment(config),
  });
  assert.equal(result.balance, 145);
  assert.equal(
    reloaded.adapter.getPendingCanonicalPointAdjustment(config),
    null,
  );
  assert.equal(
    reloaded.calls.filter(
      (call) => call.payload.commandType === "reverseWisEntry",
    ).length,
    0,
  );
  assert.equal(
    h.calls.filter((call) => call.payload.commandType === "reverseWisEntry")
      .length,
    1,
  );
  const grants = [...h.calls, ...reloaded.calls].filter(
    (call) =>
      call.name === "executeCommand" && call.payload.commandType === "grantWis",
  );
  assert.equal(grants.length, 2);
  assert.equal(grants[0].payload.commandId, grants[1].payload.commandId);
});

await test("Purchase refuses a price changed since student confirmation", async () => {
  const h = harness(async () =>
    state({ products: [product], inventory: [inventory] }),
  );
  await assert.rejects(
    h.adapter.createCanonicalPurchase({
      config,
      productId: "p1",
      expectedPrice: 10,
      requestKey: "price",
    }),
    /가격/,
  );
  assert.equal(h.calls.filter((c) => c.name === "executeCommand").length, 0);
});
await test("Hall query converts ISO timestamps and keeps canonical masked identities", async () => {
  const snapshot = {
    snapshotVersion: 7,
    updatedAt: "2026-10-08T04:00:00.000Z",
    gradeTop3ByGrade: { 1: [{ uid: "wispublic_masked", profileIcon: "😀" }] },
    classTop3ByClassKey: {},
    gradeLeaderboardByGrade: {},
    classLeaderboardByClassKey: {},
  };
  const h = harness(async () => state({ hallOfFame: snapshot }));
  const result = await h.student.getStudentPointHallOfFame(config);
  assert.equal(result.updatedAt.toMillis(), Date.parse(snapshot.updatedAt));
  assert.equal(result.gradeTop3ByGrade["1"][0].uid, "wispublic_masked");
  assert.equal(result.gradeTop3ByGrade["1"][0].profileIcon, "😀");
});
await test("Hall config command uses protected session and exact canonical revisions", async () => {
  const h = harness(async (name, payload) =>
    name === "getWisRankingPreview"
      ? state()
      : {
          status: "SUCCEEDED",
          result: {
            hallOfFame: payload.payload.hallOfFame,
            hallOfFameRevision: 4,
          },
        },
  );
  h.auth.currentUser = makeUser("teacher");
  const result = await h.adapter.saveCanonicalWisHallOfFameConfig(config, {});
  assert.equal(result.saved, true);
  assert.equal(h.sensitive.length, 1);
  const payload = h.calls.find((c) => c.name === "executeCommand").payload;
  assert.equal(payload.commandType, "saveWisHallOfFameConfig");
  assert.equal(payload.payload.expectedHallOfFameRevision, 3);
  assert.equal(payload.payload.expectedEconomyRevision, 8);
});
await test("Confirmed revision conflict refreshes only an uncommitted command", async () => {
  let failure = true;
  const h = harness(async (name) => {
    if (name === "getWisEconomyState")
      return state({ products: [product], inventory: [inventory] });
    if (failure)
      throw Object.assign(Error("conflict"), {
        code: "functions/aborted",
        details: { reason: "WIS_ACCOUNT_REVISION_CONFLICT" },
      });
    return { status: "SUCCEEDED", result: { orderId: "ok" } };
  });
  const input = { config, productId: "p1", requestKey: "revision" };
  await assert.rejects(h.adapter.createCanonicalPurchase(input));
  failure = false;
  await h.adapter.createCanonicalPurchase(input);
  const commands = h.calls.filter((c) => c.name === "executeCommand");
  assert.notEqual(commands[0].payload.commandId, commands[1].payload.commandId);
  assert.equal(
    h.calls.filter((c) => c.name === "getWisEconomyState").length,
    2,
  );
});

await test("Promotion cache cannot return another login's wallet", async () => {
  const h = harness();
  const first = await h.promotion.loadStudentRankPromotionSnapshot(
    config,
    "student-a",
  );
  assert.equal(first.wallet.balance, 140);
  h.auth.currentUser = makeUser("student-b");
  await assert.rejects(
    h.promotion.loadStudentRankPromotionSnapshot(config, "student-a"),
  );
  h.auth.currentUser = makeUser("student-a");
  await h.promotion.loadStudentRankPromotionSnapshot(config, "student-a");
  assert.equal(
    h.calls.length,
    2,
    "A new auth instance cannot reuse old rank data",
  );
  h.auth.currentUser.epoch++;
  await h.promotion.loadStudentRankPromotionSnapshot(config, "student-a");
  assert.equal(
    h.calls.length,
    3,
    "A refreshed authentication epoch invalidates cached data",
  );
});
await test("Teacher review maps allowed order transitions to protected commands", async () => {
  const h = harness(async (name) =>
    name === "getWisEconomyState"
      ? state({ orders: [{ orderId: "o1", revision: 9, status: "REQUESTED" }] })
      : { status: "SUCCEEDED", result: { orderId: "o1", status: "APPROVED" } },
  );
  h.auth.currentUser = makeUser("teacher");
  await h.adapter.reviewCanonicalPointOrder({
    config,
    orderId: "o1",
    nextStatus: "approved",
    actor: { uid: "teacher" },
  });
  assert.equal(h.sensitive.length, 1);
  const command = h.calls.find((c) => c.name === "executeCommand").payload;
  assert.equal(command.commandType, "reviewWisOrder");
  assert.equal(command.payload.action, "APPROVE");
  assert.equal(command.payload.expectedOrderRevision, 9);
  await assert.rejects(
    h.adapter.reviewCanonicalPointOrder({
      config,
      orderId: "o1",
      nextStatus: "requested",
      actor: { uid: "teacher" },
    }),
  );
});
await test("Teacher batch review reads orders once, re-reads only on conflict and stops at the first hard error", async () => {
  const orders = [
    { orderId: "o1", revision: 9, status: "REQUESTED" },
    { orderId: "o2", revision: 4, status: "REQUESTED" },
    { orderId: "o3", revision: 2, status: "REQUESTED" },
    { orderId: "o4", revision: 1, status: "REQUESTED" },
  ];
  let o2Attempts = 0;
  const h = harness(async (name, payload) => {
    if (name === "getWisEconomyState") return state({ orders });
    const orderId = payload.payload?.orderId;
    if (orderId === "o2" && ++o2Attempts === 1)
      throw Object.assign(Error("conflict"), {
        code: "functions/aborted",
        details: { reason: "WIS_ECONOMY_REVISION_CONFLICT" },
      });
    if (orderId === "o3")
      throw Object.assign(Error("state"), {
        code: "functions/failed-precondition",
        details: { reason: "WIS_ORDER_STATE_INVALID" },
      });
    return {
      status: "SUCCEEDED",
      result: { orderId, status: "APPROVED" },
    };
  });
  h.auth.currentUser = makeUser("teacher");
  const progress = [];
  const outcome = await h.adapter.reviewCanonicalPointOrders({
    config,
    items: ["o1", "o2", "o1", "o3", "o4"].map((orderId) => ({
      orderId,
      nextStatus: "approved",
    })),
    actor: { uid: "teacher" },
    onProgress: (done, total) => progress.push(`${done}/${total}`),
  });
  assert.deepEqual(
    [...outcome.succeeded].map((item) => item.orderId),
    ["o1", "o2"],
  );
  assert.equal(outcome.failed?.orderId, "o3");
  assert.match(outcome.failed.error.message, /주문 처리 상태/);
  assert.deepEqual(progress, ["0/4", "1/4", "2/4"]);
  assert.equal(
    h.calls.filter((call) => call.name === "getWisEconomyState").length,
    2,
    "One orders read for the batch plus one re-read after the conflict",
  );
  const commands = h.calls
    .filter((call) => call.name === "executeCommand")
    .map((call) => call.payload);
  assert.deepEqual(
    commands.map((command) => command.payload.orderId),
    ["o1", "o2", "o2", "o3"],
    "Duplicates are dropped and o4 is never sent after the hard error",
  );
  assert.deepEqual(
    commands.map((command) => command.payload.expectedOrderRevision),
    [9, 4, 4, 2],
  );
  assert.equal(h.sensitive.length, 4);
  await assert.rejects(
    h.adapter.reviewCanonicalPointOrders({
      config,
      items: [{ orderId: "o1", nextStatus: "requested" }],
      actor: { uid: "teacher" },
    }),
  );
});
await test("Teacher grants and deductions preserve integer amount and target account", async () => {
  const h = harness(async (name) =>
    name === "getWisEconomyState"
      ? state()
      : {
          status: "SUCCEEDED",
          result: { accountId: "account-a", ledgerEntryId: "l1", balance: 150 },
        },
  );
  h.auth.currentUser = makeUser("teacher");
  for (const delta of [10, -5])
    await h.adapter.adjustCanonicalPoints({
      config,
      uid: "student-a",
      delta,
      sourceId: "manual-" + delta,
      actor: { uid: "teacher" },
    });
  const commands = h.calls.filter((c) => c.name === "executeCommand");
  assert.equal(commands[0].payload.commandType, "grantWis");
  assert.equal(commands[1].payload.commandType, "deductWis");
  assert.equal(commands[1].payload.payload.amount, 5);
  assert.equal(commands[1].payload.payload.accountId, "account-a");
  await assert.rejects(
    h.adapter.adjustCanonicalPoints({
      config,
      uid: "student-a",
      delta: 0.5,
      actor: { uid: "teacher" },
    }),
  );
});
await test("One teacher adjustment reads only its target wallet and uses the fast command transport", async () => {
  const h = harness(async (name) =>
    name === "getWisEconomyState"
      ? state()
      : {
          status: "SUCCEEDED",
          result: {
            accountId: account.accountId,
            ledgerEntryId: "grant",
            balance: 150,
            accountRevision: 5,
          },
        },
  );
  h.auth.currentUser = makeUser("teacher");
  const result = await h.adapter.adjustCanonicalPoints({
    config,
    uid: "student-a",
    delta: 10,
    sourceId: "grant-a",
    sourceLabel: "수업 참여",
    actor: { uid: "teacher" },
  });
  const reads = h.calls.filter((call) => call.name === "getWisEconomyState");
  assert.equal(reads.length, 1);
  assert.equal(reads[0].payload.studentUid, "student-a");
  assert.equal(reads[0].payload.includeLedger, false);
  assert.equal(reads[0].payload.projection, "account");
  assert.equal(
    h.calls.find((call) => call.name === "executeCommand").transportName,
    "executeWisCommandFast",
  );
  assert.equal(result.accountRevision, 5);
});
await test("Reloading an unresolved grant keeps the original command and source despite a new UI intent ID", async () => {
  let failed = true;
  const service = async (name) => {
    if (name === "getWisEconomyState") return state();
    if (failed)
      throw Object.assign(Error("lost"), { code: "functions/unavailable" });
    return {
      status: "SUCCEEDED",
      result: {
        accountId: account.accountId,
        ledgerEntryId: "grant",
        balance: 150,
        accountRevision: 5,
      },
    };
  };
  const h = harness(service);
  h.auth.currentUser = makeUser("teacher");
  const input = {
    config,
    uid: "student-a",
    delta: 10,
    sourceId: "before-reload",
    sourceLabel: "참여",
    actor: { uid: "teacher" },
  };
  await assert.rejects(h.adapter.adjustCanonicalPoints(input));
  const command = h.calls.find((call) => call.name === "executeCommand");
  assert.equal(
    h.calls.find((call) => call.name === "getCommandStatus").transportName,
    "getWisCommandStatusFast",
  );
  const next = h.reload();
  next.auth.currentUser = makeUser("teacher");
  failed = false;
  await next.adapter.adjustCanonicalPoints({
    ...input,
    sourceId: "after-reload",
  });
  assert.equal(
    JSON.stringify(
      next.calls.find((call) => call.name === "executeCommand").payload,
    ),
    JSON.stringify(command.payload),
  );
  assert.equal(
    next.calls.filter((call) => call.name === "getWisEconomyState").length,
    0,
  );
});
await test("Student and teacher history pages preserve negative game entries and cursors", async () => {
  const h = harness(async (_name, payload) =>
    state({
      ledger: [
        {
          ledgerEntryId: payload.cursor ? "older" : "newer",
          activityType: "weplay_cost",
          type: "DEDUCT",
          delta: -30,
          balanceAfter: 140,
          reason: "충무공 도전 비용",
        },
      ],
      nextCursor: payload.cursor ? "" : "next-page",
    }),
  );
  const first = await h.student.getStudentPointTransactionPage(
    config,
    "student-a",
  );
  const second = await h.student.getStudentPointTransactionPage(
    config,
    "student-a",
    first.nextCursor,
  );
  assert.equal(first.transactions[0].delta, -30);
  assert.equal(first.transactions[0].type, "weplay_cost");
  assert.equal(second.transactions[0].id, "older");
  assert.equal(second.nextCursor, "");
  assert.equal(h.calls[1].payload.cursor, "next-page");
  h.auth.currentUser = makeUser("teacher");
  const teacher = await h.adapter.getCanonicalPointTransactionPage(
    config,
    "student-a",
    "next-page",
  );
  assert.equal(teacher.transactions[0].id, "older");
  assert.equal(h.calls[2].payload.studentUid, "student-a");
});
await test("A committed points event does not reuse an older pending wallet read", async () => {
  const before = deferred(),
    after = deferred();
  let request = 0;
  const h = harness(async () =>
    ++request === 1 ? before.promise : after.promise,
  );
  const one = h.student.getStudentPointWallet(config, "student-a");
  for (let i = 0; i < 30; i++) await Promise.resolve();
  h.events.notifyPointsUpdated();
  const two = h.student.getStudentPointWallet(config, "student-a");
  for (let i = 0; i < 30; i++) await Promise.resolve();
  assert.equal(h.calls.length, 2);
  after.resolve(state({ account: { ...account, balance: 180, revision: 5 } }));
  assert.equal((await two).balance, 180);
  before.resolve(state());
  await one;
  assert.equal(
    h.client.latestWisWallet(
      { uid: "student-a", balance: 180, revision: 5 },
      { uid: "student-a", balance: 140, revision: 4 },
    ).balance,
    180,
  );
});
await test("An invalidated rank read cannot replace the newer cached wallet", async () => {
  const before = deferred();
  let request = 0;
  const h = harness(async () =>
    ++request === 1
      ? before.promise
      : state({ account: { ...account, balance: 180, revision: 5 } }),
  );
  const one = h.promotion.loadStudentRankPromotionSnapshot(config, "student-a");
  for (let i = 0; i < 30; i++) await Promise.resolve();
  h.events.notifyPointsUpdated();
  h.promotion.invalidateStudentRankPromotionSnapshotCache(config, "student-a");
  assert.equal(
    (await h.promotion.loadStudentRankPromotionSnapshot(config, "student-a"))
      .wallet.balance,
    180,
  );
  before.resolve(state());
  await one;
  assert.equal(
    (await h.promotion.loadStudentRankPromotionSnapshot(config, "student-a"))
      .wallet.balance,
    180,
  );
});
console.log(
  `Wis canonical adapters: ${count} deterministic scope, display, purchase and recovery cases passed. No Firebase/production calls.`,
);
