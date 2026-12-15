// Run against the Firestore emulator only:
// firebase emulators:exec --only firestore --config firebase.jumak-test.json --project demo-westory-session-jumak "node functions/scripts/verify-jumak.cjs"
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const projectId = 'demo-westory-session-jumak';
const host = process.env.FIRESTORE_EMULATOR_HOST || '';
if (!/^(?:127\.0\.0\.1|localhost):\d+$/.test(host)) throw new Error('Local Firestore emulator required.');
process.env.GCLOUD_PROJECT = projectId;
process.env.GOOGLE_CLOUD_PROJECT = projectId;
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId });
process.env.WESTORY_SESSION_IDLE_MODE = 'ENFORCE';
process.env.WESTORY_APP_CHECK_MODE = 'DISABLED';
require('firebase-admin/app').initializeApp({ projectId });
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { createJumakHandlers } = require('../jumak');
const { JUMAK_RULES_VERSION } = require('../jumakCore/jumakRecipes');
const { createJumakState, applyJumakEvent, jumakCurrentStep, finishJumak, replayJumakRound, JUMAK_ROUND_MS } = require('../jumakCore/jumakCore');
const { weekAt, weeklyBoardId } = require('../weplayRankingStore');
const { assertScoreWorkflowSession } = require('../scoreWorkflowGuard');
const { accountIdFor } = require('../studentWisWallet');

const db = getFirestore(), scope = { year: '2026', semester: '2' }, semesterId = '2026-2', base = 'years/2026/semesters/2';
const hash = value => createHash('sha256').update(value).digest('hex');
const authTime = Math.floor(Date.now() / 1000) - 10;
const proof = { authorityGeneration: 'w1r2-2026-08-09', protocolVersion: 2, revision: 'a'.repeat(64) };
let atMs = Date.parse(process.env.JUMAK_TEST_AT || '2026-12-08T03:00:00Z');
let metrics = { reads: 0, writes: 0 };
const instrumented = {
  doc: value => new Proxy(db.doc(value), { get(target, key) {
    if (key === 'get') return async () => { metrics.reads++; return target.get(); };
    const field = target[key]; return typeof field === 'function' ? field.bind(target) : field;
  } }),
  collection: value => db.collection(value),
  getAll: async (...refs) => { metrics.reads += refs.length; return db.getAll(...refs); },
  runTransaction: callback => db.runTransaction(transaction => callback(new Proxy(transaction, { get(target, key) {
    if (key === 'getAll') return async (...refs) => { metrics.reads += refs.length; return target.getAll(...refs); };
    if (key === 'get') return async ref => { metrics.reads++; return target.get(ref); };
    if (['create', 'set', 'update', 'delete'].includes(key)) return (...args) => { metrics.writes++; return target[key](...args); };
    const value = target[key]; return typeof value === 'function' ? value.bind(target) : value;
  } }))),
};
const api = createJumakHandlers({ db: instrumented, assertSession: assertScoreWorkflowSession, now: () => atMs });
const request = (uid, data = {}) => ({ auth: { uid, token: { email: uid === 'admin' ? 'westoria28@gmail.com' : `${uid}@yongshin-ms.ms.kr`, auth_time: authTime } },
  data: { ...scope, _session: proof, ...data } });
const get = async path => (await db.doc(path).get()).data();
const accountPath = uid => `semester_wis_accounts/${accountIdFor(semesterId, uid)}`;
const challengeBoard = (category, classId = '') => `${base}/weplay_weekly_rankings/${weeklyBoardId('bbang-jumak', `challenge:${category}`, classId, weekAt(atMs).id)}`;
const counts = {};
async function measure(name, action) { metrics = { reads: 0, writes: 0 }; const result = await action(); counts[name] = { ...metrics }; return result; }
async function deny(action, code) { await assert.rejects(action, error => error.code === code, `expected ${code}`); }

// A careful player: one move every 900ms and food taken off the fire right on time.
function playEvents(round) {
  const state = createJumakState(round), events = [];
  let t = 0;
  const push = event => { events.push(event); applyJumakEvent(state, event); };
  while (true) {
    t = Math.max(t, state.orderStartMs) + 900;
    if (t >= JUMAK_ROUND_MS - 4000) break;
    const step = jumakCurrentStep(state);
    if (!step) push({ t, k: 'serve' });
    else if (step.kind === 'vessel') push({ t, k: 'vessel', id: step.vessel });
    else if (step.kind === 'pot') push({ t, k: 'pot', id: step.cookware });
    else if (step.kind === 'add' || step.kind === 'top') push({ t, k: step.kind, id: step.ingredient });
    else if (step.kind === 'mix') for (let i = 0; i < step.strokes; i++) { push({ t, k: 'mix' }); t += 250; }
    else {
      if (state.cookStartMs === null) push({ t, k: 'fire' });
      t = state.cookStartMs + step.durationMs;
      push({ t, k: step.action === 'pan-fry' ? 'flip' : 'plate' });
    }
  }
  return { events, summary: finishJumak(state) };
}

async function seed() {
  assert.equal((await fetch(`http://${host}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' })).ok, true);
  const docs = {
    'site_settings/config': { ...scope, studentMenuVisibility: { weplay: true, jumak: true } },
    'site_settings/semester_active': { semesterId, revision: 1 },
    [`semester_manifests/${semesterId}`]: { semesterId, revision: 1, status: 'ACTIVE' },
    [`semester_wis_economies/${semesterId}`]: { semesterId, status: 'ACTIVE_OPEN', revision: 1, ledgerEntryCount: 0 },
    'semester_classes/class-one': { classId: 'class-one', semesterId, status: 'ACTIVE', grade: '3', classNumber: '1' },
    'semester_classes/class-two': { classId: 'class-two', semesterId, status: 'ACTIVE', grade: '3', classNumber: '2' },
  };
  for (const uid of ['a', 'b', 'c', 'poor', 'teacher', 'staff', 'admin']) {
    const role = uid === 'teacher' ? 'teacher' : uid === 'staff' ? 'staff' : uid === 'admin' ? 'teacher' : 'student';
    docs[`users/${uid}`] = { role, name: `합성${uid}`, studentNumber: uid === 'b' ? '7' : '1', registrationApprovalStatus: 'APPROVED',
      ...(uid === 'staff' ? { teacherPortalEnabled: true, staffPermissions: ['lesson_read'] } : {}) };
    docs[`application_sessions/${uid}/sessions/${authTime}`] = { status: 'active', authTime, schemaVersion: 2, authorityGeneration: proof.authorityGeneration,
      protocolVersion: 2, sessionRevision: proof.revision, authorityModeAtOpen: 'ENFORCE', generalExpiresAt: Timestamp.fromMillis(Date.now() + 3600000) };
    docs[`student_identities/${uid}`] = { studentUid: uid, accountStatus: 'ACTIVE' };
    docs[`semester_enrollment_slots/slot_${hash(semesterId + '\n' + uid).slice(0, 40)}`] = { semesterId, studentUid: uid, activeEnrollmentId: `en-${uid}`, status: 'ACTIVE' };
    docs[`semester_enrollments/en-${uid}`] = { semesterId, studentUid: uid, enrollmentId: `en-${uid}`, enrollmentStatus: 'ACTIVE',
      classId: uid === 'c' ? 'class-two' : 'class-one', studentName: `합성${uid}`, studentNumber: uid === 'b' ? '7' : '1' };
    docs[accountPath(uid)] = { schemaVersion: 1, policyVersion: 'w7-v1', accountId: accountIdFor(semesterId, uid), semesterId, studentUid: uid,
      enrollmentId: `en-${uid}`, classId: uid === 'c' ? 'class-two' : 'class-one', status: 'ACTIVE', revision: 1, balance: uid === 'poor' ? 49 : 200,
      earnedTotal: 0, rankEarnedTotal: 0, spentTotal: 0, adjustedTotal: 0, recentLedgerEntries: [] };
  }
  const batch = db.batch();
  for (const [path, value] of Object.entries(docs)) batch.set(db.doc(path), value);
  await batch.commit();
}

const startData = (extra = {}) => ({ requestId: randomUUID(), mode: 'single', dishId: 'bibimbap', rulesVersion: JUMAK_RULES_VERSION,
  challengeVersion: 1, paid: false, ...extra });

async function main() {
  await seed();
  // Closed by default: students cannot see it; teachers see the closed state.
  await measure('studentStateClosed', () => deny(api.getJumakState(request('a')), 'permission-denied'));
  let teacherState = await measure('teacherState', () => api.getJumakState(request('teacher')));
  assert.deepEqual(teacherState, { manager: true, canWrite: true, enabled: false, revision: 0, rulesVersion: JUMAK_RULES_VERSION });
  assert.equal(metrics.writes, 0);
  assert.equal((await api.getJumakState(request('staff'))).canWrite, false);
  await deny(api.startJumakGame(request('a', startData())), 'permission-denied');

  // Publication: only teachers write; revisions guard concurrent changes; every change is audited.
  await deny(api.saveJumakPublication(request('staff', { enabled: true, expectedRevision: 0 })), 'permission-denied');
  await deny(api.saveJumakPublication(request('a', { enabled: true, expectedRevision: 0 })), 'permission-denied');
  await deny(api.saveJumakPublication(request('teacher', { enabled: 'yes', expectedRevision: 0 })), 'invalid-argument');
  const opened = await measure('publish', () => api.saveJumakPublication(request('teacher', { enabled: true, expectedRevision: 0 })));
  assert.deepEqual(opened, { enabled: true, revision: 1, rulesVersion: JUMAK_RULES_VERSION });
  assert.equal(metrics.writes, 2);
  assert.equal((await get(`${base}/jumak_publication_audit/1`)).updatedBy, 'teacher');
  await measure('publishRetry', () => api.saveJumakPublication(request('teacher', { enabled: true, expectedRevision: 0 })));
  assert.equal(metrics.writes, 0);
  await deny(api.saveJumakPublication(request('admin', { enabled: false, expectedRevision: 0 })), 'aborted');
  assert.deepEqual(await measure('studentState', () => api.getJumakState(request('a'))), { manager: false, enabled: true, rulesVersion: JUMAK_RULES_VERSION });
  assert.equal(metrics.writes, 0);
  const challengeState = await measure('studentChallengeState', () => api.getJumakState(request('a', { challenge: true })));
  assert.deepEqual(challengeState.challenge, { dailyFreeLimit: 3, paidCost: 50, dayId: '2026-12-08', dailyUsed: 0, freeRemaining: 3 });
  assert.equal(metrics.writes, 0); assert.equal(counts.studentChallengeState.reads, counts.studentState.reads + 1);
  assert.deepEqual((await api.getJumakState(request('teacher', { challenge: true }))).challenge, { dailyFreeLimit: 3, paidCost: 50, freeRemaining: 3 });

  // The student menu setting closes the game too.
  await db.doc('site_settings/config').update({ 'studentMenuVisibility.jumak': false });
  await deny(api.getJumakState(request('a')), 'permission-denied');
  await deny(api.startJumakGame(request('a', startData())), 'permission-denied');
  await db.doc('site_settings/config').update({ 'studentMenuVisibility.jumak': true });

  // Starting a round.
  await deny(api.startJumakGame(request('a', startData({ rulesVersion: JUMAK_RULES_VERSION + 1 }))), 'failed-precondition');
  // A screen from before the challenge sends no challenge fields: refused before anything is written.
  await measure('staleScreen', () => deny(api.startJumakGame(request('a', startData({ challengeVersion: undefined, paid: undefined }))), 'failed-precondition'));
  assert.equal(metrics.writes, 0);
  await deny(api.startJumakGame(request('a', startData({ paid: 'yes' }))), 'failed-precondition');
  await deny(api.startJumakGame(request('a', startData({ dishId: 'pizza' }))), 'invalid-argument');
  await deny(api.startJumakGame(request('a', startData({ mode: 'mixed' }))), 'invalid-argument');
  // A round is always for the student's own class.
  await deny(api.startJumakGame(request('a', startData({ classId: 'class-two' }))), 'permission-denied');
  await deny(api.startJumakGame(request('teacher', startData())), 'permission-denied');
  const firstData = startData();
  const first = await measure('start', () => api.startJumakGame(request('a', firstData)));
  assert.equal(metrics.writes, 2);
  assert.equal(first.mode, 'single'); assert.equal(first.dishId, 'bibimbap'); assert.ok(Number.isSafeInteger(first.seed));
  assert.equal(first.weekId, weekAt(atMs).id); assert.equal(first.chargedCost, 0); assert.equal(first.freeRemaining, 2);
  assert.deepEqual(await measure('startRetry', () => api.startJumakGame(request('a', firstData))), first);
  assert.equal(metrics.writes, 0);
  await deny(api.startJumakGame(request('a', { ...firstData, dishId: 'tteokguk' })), 'invalid-argument');
  await deny(api.startJumakGame(request('a', startData())), 'resource-exhausted');

  // Finishing: not before the round ends; scored by the server's own replay.
  const round = { mode: 'single', dishId: 'bibimbap', seed: first.seed };
  const played = playEvents(round);
  assert.ok(played.summary.dishes >= 3 && played.summary.score > 0);
  atMs += JUMAK_ROUND_MS / 2;
  await deny(api.finishJumakGame(request('a', { sessionId: first.sessionId, events: played.events })), 'failed-precondition');
  atMs += JUMAK_ROUND_MS / 2 + 1000;
  await deny(api.finishJumakGame(request('b', { sessionId: first.sessionId, events: played.events })), 'failed-precondition');
  await deny(api.finishJumakGame(request('a', { sessionId: first.sessionId, events: [{ t: 1, k: 'add', id: 'pizza' }] })), 'invalid-argument');
  await deny(api.finishJumakGame(request('a', { sessionId: first.sessionId, events: [{ t: 1, k: 'mix', score: 99999 }] })), 'invalid-argument');
  const finished = await measure('finish', () => api.finishJumakGame(request('a', { sessionId: first.sessionId, events: played.events })));
  const expected = replayJumakRound(round, played.events);
  assert.equal(finished.score, expected.score); assert.equal(finished.dishes, expected.dishes); assert.equal(finished.accuracy, 1000);
  assert.equal(finished.category, 'bibimbap'); assert.equal(finished.weeklyRank, 1); assert.equal(finished.weeklyBest, expected.score);
  assert.equal(finished.rankingSkipped, false);
  // A lost response is answered again from the stored result; nothing is written twice.
  const again = await measure('finishRetry', () => api.finishJumakGame(request('a', { sessionId: first.sessionId, events: [] })));
  assert.equal(again.score, finished.score); assert.equal(counts.finishRetry.writes, 0);
  const week = weekAt(atMs);
  assert.equal(week.id, first.weekId); assert.equal(finished.challenge, true);
  const board = await get(challengeBoard('bibimbap'));
  assert.equal(board.rows.length, 1); assert.equal(board.rows[0].uid, 'a'); assert.equal(board.rows[0].score, expected.score);
  assert.equal(board.category, 'challenge:bibimbap');
  assert.ok(await get(challengeBoard('bibimbap', 'class-one')));
  assert.equal(await get(`${base}/weplay_weekly_rankings/${weeklyBoardId('bbang-jumak', 'bibimbap', '', week.id)}`), undefined);

  // A worse later round keeps the weekly best.
  atMs += 5000;
  const second = await api.startJumakGame(request('a', startData()));
  atMs += JUMAK_ROUND_MS + 1000;
  const weak = await api.finishJumakGame(request('a', { sessionId: second.sessionId, events: [] }));
  assert.equal(weak.score, 0); assert.equal(weak.weeklyBest, expected.score);
  assert.equal(second.freeRemaining, 1);

  // The day's third round is the last free one; after it each round costs 50 WIS, accepted in advance.
  atMs += 5000;
  const third = await api.startJumakGame(request('a', startData()));
  assert.equal(third.chargedCost, 0); assert.equal(third.freeRemaining, 0);
  atMs += 5000;
  await measure('unacceptedCharge', () => deny(api.startJumakGame(request('a', startData())), 'failed-precondition'));
  assert.equal(metrics.writes, 0); assert.equal((await get(accountPath('a'))).balance, 200);
  const paidData = startData({ paid: true });
  const paid = await measure('paidStart', () => api.startJumakGame(request('a', paidData)));
  assert.equal(paid.chargedCost, 50); assert.equal(paid.freeRemaining, 0); assert.equal(metrics.writes, 7);
  assert.equal((await get(accountPath('a'))).balance, 150);
  assert.deepEqual(await measure('paidRetry', () => api.startJumakGame(request('a', paidData))), paid);
  assert.equal(metrics.writes, 0); assert.equal((await get(accountPath('a'))).balance, 150);
  await deny(api.startJumakGame(request('a', { ...paidData, paid: false })), 'invalid-argument');
  const ledger = (await db.collection('semester_wis_ledger').where('studentUid', '==', 'a').get()).docs.map(doc => doc.data());
  assert.equal(ledger.length, 1); assert.equal(ledger[0].delta, -50); assert.equal(ledger[0].activityType, 'jumak_challenge_cost');
  const paidRun = await get(ledger[0].receiptId);
  assert.equal(paidRun.balanceAfter, 150); assert.equal(paidRun.chargedCost, 50); assert.equal(paidRun.sessionId, paid.sessionId);
  assert.equal((await get(`${base}/jumak_players/a`)).challengeDailyUsed, 4);
  // Two paid starts at once: one goes in, the other waits out the cooldown; WIS is taken once.
  atMs += 5000;
  const parallel = await Promise.allSettled([api.startJumakGame(request('a', startData({ paid: true }))), api.startJumakGame(request('a', startData({ paid: true })))]);
  assert.equal(parallel.filter(result => result.status === 'fulfilled').length, 1); assert.equal((await get(accountPath('a'))).balance, 100);
  // Not enough WIS: refused and nothing is used.
  await db.doc(`${base}/jumak_players/poor`).set({ challengeDayId: '2026-12-08', challengeDailyUsed: 3 });
  await measure('insufficientBalance', () => deny(api.startJumakGame(request('poor', startData({ paid: true }))), 'failed-precondition'));
  assert.equal(metrics.writes, 0); assert.equal((await get(`${base}/jumak_players/poor`)).challengeDailyUsed, 3);
  assert.equal((await get(accountPath('poor'))).balance, 49);
  // A new day (Korea time) brings three free rounds again.
  const nextDay = atMs;
  atMs = Date.parse('2026-12-08T15:00:01Z');
  assert.equal((await api.getJumakState(request('a', { challenge: true }))).challenge.freeRemaining, 3);
  atMs = nextDay;

  // A round started before the challenge still finishes, on the earlier board that is no longer shown.
  const legacyId = hash('legacy-round');
  const legacyRound = { mode: 'single', dishId: 'tteokguk', seed: 7 };
  await db.doc(`${base}/jumak_sessions/${legacyId}`).set({ schemaVersion: 1, sessionId: legacyId, uid: 'b', classId: 'class-one', enrollmentId: 'en-b',
    mode: 'single', dishId: 'tteokguk', category: 'tteokguk', seed: 7, rulesVersion: JUMAK_RULES_VERSION, weekId: weekAt(atMs).id,
    startResult: {}, startedAtMs: atMs - JUMAK_ROUND_MS - 1000, expiresAtMs: atMs + 60_000, status: 'active' });
  const legacyPlay = playEvents(legacyRound);
  const legacy = await api.finishJumakGame(request('b', { sessionId: legacyId, events: legacyPlay.events }));
  assert.equal(legacy.score, legacyPlay.summary.score); assert.equal(legacy.challenge, undefined); assert.equal(legacy.weeklyRank, undefined);
  assert.equal((await get(`${base}/weplay_weekly_rankings/${weeklyBoardId('bbang-jumak', 'tteokguk', '', weekAt(atMs).id)}`)).rows[0].uid, 'b');
  assert.equal(await get(challengeBoard('tteokguk')), undefined);
  assert.equal((await api.getJumakRanking(request('teacher', { category: 'tteokguk' }))).rows.length, 0);

  // Mixed menu: its own board.
  const mixedStart = await api.startJumakGame(request('b', startData({ mode: 'mixed', dishId: undefined })));
  assert.equal(mixedStart.mode, 'mixed'); assert.equal(mixedStart.dishId, undefined);
  atMs += JUMAK_ROUND_MS + 1000;
  const mixedPlay = playEvents({ mode: 'mixed', seed: mixedStart.seed });
  const mixedResult = await api.finishJumakGame(request('b', { sessionId: mixedStart.sessionId, events: mixedPlay.events }));
  assert.equal(mixedResult.score, mixedPlay.summary.score); assert.equal(mixedResult.category, 'mixed');

  // Rankings: students see their own row marked and, like the other Weplay
  // games, may list the classes and open any class board; teachers too.
  const ranking = await measure('studentRanking', () => api.getJumakRanking(request('a', { gameId: 'bbang-jumak', category: 'bibimbap', view: 'all' })));
  assert.equal(ranking.rows[0].isMe, true); assert.equal(ranking.rows[0].studentId, '30101'); assert.equal(metrics.writes, 0);
  await deny(api.getJumakRanking(request('a', { category: 'pizza' })), 'invalid-argument');
  await deny(api.getJumakRanking(request('a', { gameId: 'gungdeok-rock', category: 'mixed' })), 'invalid-argument');
  // What the ranking panel sends when a student first opens it.
  const studentOpen = await api.getJumakRanking(request('a', { category: 'bibimbap', view: 'all', includeClasses: true }));
  assert.equal(studentOpen.classes.length, 2); assert.equal(studentOpen.rows[0].isMe, true);
  const studentClass = await api.getJumakRanking(request('a', { category: 'bibimbap', view: 'class', classId: 'class-one' }));
  assert.equal(studentClass.selectedClassId, 'class-one'); assert.equal(studentClass.rows[0].isMe, true);
  assert.equal((await api.getJumakRanking(request('c', { category: 'bibimbap', view: 'class', classId: 'class-one' }))).rows[0].isMe, false);
  await deny(api.getJumakRanking(request('a', { category: 'mixed', view: 'class', classId: 'class-none' })), 'permission-denied');
  const teacherRanking = await measure('teacherRanking', () => api.getJumakRanking(request('teacher', { category: 'mixed', view: 'all', includeClasses: true })));
  assert.equal(teacherRanking.rows[0].isMe, false); assert.equal(teacherRanking.classes.length, 2);
  const classRanking = await api.getJumakRanking(request('teacher', { category: 'mixed', view: 'class', classId: 'class-two' }));
  assert.equal(classRanking.rows.length, 0);

  // Closing the game stops new rounds and records, but teachers keep their view.
  const pending = await api.startJumakGame(request('c', startData()));
  teacherState = await api.getJumakState(request('teacher'));
  await api.saveJumakPublication(request('teacher', { enabled: false, expectedRevision: teacherState.revision }));
  atMs += JUMAK_ROUND_MS + 1000;
  await deny(api.finishJumakGame(request('c', { sessionId: pending.sessionId, events: [] })), 'permission-denied');
  await deny(api.startJumakGame(request('c', startData())), 'permission-denied');
  await deny(api.getJumakRanking(request('a', { category: 'mixed' })), 'permission-denied');
  assert.equal((await api.getJumakRanking(request('teacher', { category: 'bibimbap' }))).rows.length, 1);
  await api.saveJumakPublication(request('teacher', { enabled: true, expectedRevision: 2 }));
  assert.equal((await get(`${base}/jumak_publication_audit/3`)).enabled, true);

  // A round past its 30 minutes is not recorded.
  atMs += 30 * 60_000;
  await deny(api.finishJumakGame(request('c', { sessionId: pending.sessionId, events: [] })), 'failed-precondition');

  console.table(counts);
  console.log('PASS: 빵주모의 주막 publication, rounds, replayed scores and weekly rankings.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
