// 빵주모의 주막: publication, rounds and weekly rankings. The browser plays the
// three-minute round locally and sends only its taps; the score comes from the
// trusted replay in ./jumakCore, generated from the game's own rules.
//
// Only challenge rounds reach the server, as in 덩기덕 쿵더Rock: three free a
// day (Korea time), then 50 WIS each, taken from the school's trusted wallet as
// the round starts. Practice plays on the device and is never recorded.
const { createHash, randomBytes } = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { assertScoreWorkflowSession } = require('./scoreWorkflowGuard');
const { assertStudentMenuVisible } = require('./studentMenuVisibility');
const { LIMIT, root, weeklyBoardId, weekAt, studentLabel, prepareRankingUpdate } = require('./weplayRankingStore');
const { JUMAK_RULES_VERSION, jumakDish } = require('./jumakCore/jumakRecipes');
const { JUMAK_ROUND_MS, jumakCategory, validJumakCategory, replayJumakRound } = require('./jumakCore/jumakCore');
const { createStudentWisWallet } = require('./studentWisWallet');

const GAME_ID = 'bbang-jumak';
const MENU_KEYS = ['weplay', 'jumak'];
const ADMIN_EMAIL = 'westoria28@gmail.com';
const SESSION_MS = 30 * 60_000;
const START_COOLDOWN_MS = 3000;
const CACHE_MS = 60_000;
const CLASS_LIMIT = 100;
const FREE_DAILY = 3;
const PAID_COST = 50;
const CHALLENGE_VERSION = 1;
// Challenge rounds rank on boards of their own, apart from the free rounds
// recorded before the challenge began.
const boardCategory = category => `challenge:${category}`;
const dayAt = atMs => new Date(atMs + 9 * 3600000).toISOString().slice(0, 10);
const dailyUsage = (player, atMs) => {
  const dayId = dayAt(atMs);
  const used = player?.challengeDayId === dayId && Number.isSafeInteger(player?.challengeDailyUsed)
    ? Math.max(0, player.challengeDailyUsed) : 0;
  return { dayId, dailyUsed: used, freeRemaining: Math.max(0, FREE_DAILY - used) };
};
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = (code, message) => { throw new HttpsError(code, message); };
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const scopeFrom = data => {
  if (typeof data?.year !== 'string' || !/^\d{4}$/.test(data.year) || !['1', '2'].includes(data.semester)) fail('invalid-argument', '현재 학기를 확인해 주세요.');
  return { year: data.year, semester: data.semester, id: `${data.year}-${data.semester}` };
};
const classDetails = (classId, classroom, profile = {}) => {
  const grade = String(classroom.grade || profile.studentGrade || profile.grade || '').replace(/학년$/, '').trim();
  const classNumber = String(classroom.classNumber || profile.studentClass || profile.class || '').replace(/반$/, '').trim();
  const classKey = /^\d{1,3}$/.test(grade) && /^\d{1,3}$/.test(classNumber) ? `${Number(grade)}-${Number(classNumber)}` : '';
  return { id: classId, classKey, grade, classNumber,
    label: classKey ? `${Number(grade)}학년 ${Number(classNumber)}반` : String(classroom.displayName || '학급').slice(0, 60) };
};
const publicationPath = scope => `${root(scope)}/jumak_publication/${GAME_ID}`;
// Missing is the default closed state; malformed existing data is an error.
const readPublication = data => {
  if (!data) return { enabled: false, revision: 0 };
  if (data.schemaVersion !== 1 || typeof data.enabled !== 'boolean' || !Number.isSafeInteger(data.revision) || data.revision < 1)
    fail('failed-precondition', '게임 공개 설정을 확인하지 못했습니다.');
  return { enabled: data.enabled, revision: data.revision };
};
const summaryFields = summary => ({ score: summary.score, dishes: summary.dishes, accuracy: summary.accuracy, wrong: summary.wrong,
  perfectDishes: summary.perfectDishes, maxCombo: summary.maxCombo, averageMs: summary.averageMs });

function createJumakHandlers({ db, assertSession = assertScoreWorkflowSession, now = Date.now }) {
  const wallet = createStudentWisWallet({ db, actorUid: 'system:jumak-challenge' });
  // Only ranking payloads are cached. Authorization, publication and semester
  // checks always read fresh server state, including cache hits. Never cache errors.
  const cache = new Map();
  const cached = async (key, load, refresh = false) => {
    const previous = cache.get(key);
    if (!refresh && previous && previous.expiresAt > now()) return previous.promise;
    if (cache.size >= 128) cache.delete(cache.keys().next().value);
    const item = { expiresAt: now() + CACHE_MS, promise: null };
    item.promise = load().catch(error => { if (cache.get(key) === item) cache.delete(key); throw error; });
    cache.set(key, item);
    return item.promise;
  };
  // Same checks as the other Weplay games: active semester, approved account,
  // student menu, publication, then the student's current enrollment and class.
  const authority = async (reader, request, scope, allowManager = false) => {
    const read = reference => reader === db ? reference.get() : reader.get(reference);
    const uid = request.auth?.uid, email = String(request.auth?.token?.email || '').toLowerCase();
    if (!uid) fail('unauthenticated', '로그인 후 이용해 주세요.');
    if (!/@yongshin-ms\.ms\.kr$/.test(email) && !(allowManager && email === ADMIN_EMAIL)) fail('permission-denied', '위스토리 계정으로 이용해 주세요.');
    const [userSnap, configSnap, pointerSnap, manifestSnap] = await reader.getAll(
      db.doc(`users/${uid}`), db.doc('site_settings/config'), db.doc('site_settings/semester_active'),
      db.doc(`semester_manifests/${scope.id}`));
    const profile = userSnap.data() || {}, config = configSnap.data() || {}, pointer = pointerSnap.data() || {}, manifest = manifestSnap.data() || {};
    if (profile.isDeleted || profile.deletedAt || profile.weplayDeletionPending || profile.disabled === true
      || (Object.hasOwn(profile, 'registrationApprovalStatus') && profile.registrationApprovalStatus !== 'APPROVED')) fail('permission-denied', '이 계정으로 게임을 이용할 수 없습니다.');
    if (String(config.year) !== scope.year || String(config.semester) !== scope.semester || pointer.semesterId !== scope.id
      || manifest.status !== 'ACTIVE' || manifest.readOnly === true || !Number.isSafeInteger(manifest.revision) || manifest.revision < 1
      || pointer.revision !== manifest.revision) fail('failed-precondition', '현재 운영 중인 학기에서 이용해 주세요.');
    // Teacher preview plays locally and never creates a round or a score.
    const manager = allowManager && (email === ADMIN_EMAIL || profile.role === 'teacher'
      || (profile.role === 'staff' && profile.teacherPortalEnabled === true
        && Array.isArray(profile.staffPermissions) && profile.staffPermissions.includes('lesson_read')));
    if (manager) return { uid, manager: true, canWrite: email === ADMIN_EMAIL || profile.role === 'teacher', revision: `teacher:${manifest.revision}` };
    if (profile.role !== 'student' || (profile.enrollmentStatus !== undefined && !['active', '', null].includes(profile.enrollmentStatus)))
      fail('permission-denied', '게임을 이용할 권한이 없습니다.');
    // Students read the ranking of any class, like the other Weplay games; a
    // round is always recorded for the student's own class.
    if (!allowManager && (Object.hasOwn(request.data || {}, 'classId') || request.data?.includeClasses === true)) fail('permission-denied', '본인의 기록만 확인할 수 있습니다.');
    assertStudentMenuVisible(config, MENU_KEYS);
    const slotId = `slot_${hash(`${scope.id}\n${uid}`).slice(0, 40)}`;
    const [publicationSnap, slotSnap] = await reader.getAll(db.doc(publicationPath(scope)), db.doc(`semester_enrollment_slots/${slotId}`));
    const publication = readPublication(publicationSnap.data());
    if (!publication.enabled) fail('permission-denied', '지금은 이 게임이 열려 있지 않습니다.');
    const slot = slotSnap.data() || {};
    if (slot.studentUid !== uid || slot.semesterId !== scope.id || !identifier(slot.activeEnrollmentId) || (slot.status !== undefined && slot.status !== 'ACTIVE')) fail('permission-denied', '현재 학기의 수강 정보를 확인해 주세요.');
    const enrollment = (await read(db.doc(`semester_enrollments/${slot.activeEnrollmentId}`))).data() || {};
    if (enrollment.studentUid !== uid || enrollment.semesterId !== scope.id || enrollment.enrollmentStatus !== 'ACTIVE'
      || enrollment.readOnly === true || !identifier(enrollment.classId)) fail('permission-denied', '현재 학기의 수강 정보를 확인해 주세요.');
    const classroom = (await read(db.doc(`semester_classes/${enrollment.classId}`))).data() || {};
    if (classroom.semesterId !== scope.id || classroom.status !== 'ACTIVE' || classroom.readOnly === true) fail('permission-denied', '현재 학급 정보를 확인해 주세요.');
    const details = classDetails(enrollment.classId, classroom, profile);
    return { uid, manager: false, classId: enrollment.classId, enrollmentId: slot.activeEnrollmentId,
      rankingLabel: studentLabel(profile, enrollment), classKey: details.classKey, classLabel: details.label, revision: publication.revision };
  };

  // `challenge: true` (the game's menu only) adds today's free tries: one more
  // read, of the student's own player record. Teachers never spend any.
  const getJumakState = async request => {
    await assertSession(request);
    const scope = scopeFrom(request.data);
    const actor = await authority(db, request, scope, true);
    const withChallenge = request.data?.challenge === true;
    const terms = { dailyFreeLimit: FREE_DAILY, paidCost: PAID_COST };
    if (!actor.manager) {
      if (!withChallenge) return { manager: false, enabled: true, rulesVersion: JUMAK_RULES_VERSION };
      const player = (await db.doc(`${root(scope)}/jumak_players/${actor.uid}`).get()).data();
      return { manager: false, enabled: true, rulesVersion: JUMAK_RULES_VERSION, challenge: { ...terms, ...dailyUsage(player, now()) } };
    }
    const publication = readPublication((await db.doc(publicationPath(scope)).get()).data());
    return { manager: true, canWrite: actor.canWrite, ...publication, rulesVersion: JUMAK_RULES_VERSION,
      ...(withChallenge ? { challenge: { ...terms, freeRemaining: FREE_DAILY } } : {}) };
  };

  // Revision conflicts never overwrite another teacher's choice; every change keeps an audit record.
  const saveJumakPublication = async request => {
    await assertSession(request);
    const scope = scopeFrom(request.data), atMs = now();
    const enabled = request.data?.enabled, expectedRevision = request.data?.expectedRevision;
    if (typeof enabled !== 'boolean' || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) fail('invalid-argument', '게임 공개 설정을 다시 확인해 주세요.');
    const result = await db.runTransaction(async transaction => {
      const actor = await authority(transaction, request, scope, true);
      if (!actor.manager || !actor.canWrite) fail('permission-denied', '공개 설정을 변경할 권한이 없습니다.');
      const reference = db.doc(publicationPath(scope));
      const current = readPublication((await transaction.get(reference)).data());
      // This also makes an explicit retry after a lost response a no-op.
      if (current.enabled === enabled) return current;
      if (current.revision !== expectedRevision) fail('aborted', '다른 곳에서 공개 설정이 바뀌었습니다. 다시 확인한 뒤 저장해 주세요.');
      const next = { enabled, revision: current.revision + 1 };
      const data = { ...next, schemaVersion: 1, updatedAtMs: atMs, updatedBy: actor.uid };
      transaction.set(reference, data);
      transaction.create(db.doc(`${root(scope)}/jumak_publication_audit/${next.revision}`), data);
      return next;
    });
    return { ...result, rulesVersion: JUMAK_RULES_VERSION };
  };

  const startJumakGame = async request => {
    await assertSession(request);
    const scope = scopeFrom(request.data), atMs = now();
    const { mode, dishId, requestId, rulesVersion, challengeVersion, paid } = request.data || {};
    if (!identifier(requestId)) fail('invalid-argument', '새 화면에서 다시 시작해 주세요.');
    if (rulesVersion !== JUMAK_RULES_VERSION) fail('failed-precondition', '새 메뉴가 반영되었습니다. 화면을 새로 고친 뒤 다시 시작해 주세요.');
    // A screen from before the challenge sends neither and is stopped before any round is kept.
    if (challengeVersion !== CHALLENGE_VERSION || typeof paid !== 'boolean')
      fail('failed-precondition', '도전 방식이 바뀌었습니다. 화면을 새로 고친 뒤 다시 시작해 주세요.');
    if (!(mode === 'mixed' ? dishId === undefined : mode === 'single' && jumakDish(dishId))) fail('invalid-argument', '요리를 다시 선택해 주세요.');
    const category = jumakCategory({ mode, dishId });
    return db.runTransaction(async transaction => {
      const actor = await authority(transaction, request, scope);
      const sessionId = hash(`${actor.uid}\n${requestId}`);
      const runRef = db.doc(`${root(scope)}/jumak_sessions/${sessionId}`);
      const playerRef = db.doc(`${root(scope)}/jumak_players/${actor.uid}`);
      const [runSnap, playerSnap] = await transaction.getAll(runRef, playerRef);
      const existing = runSnap.data();
      if (existing) {
        if (existing.uid !== actor.uid || existing.category !== category || existing.paidAccepted !== paid)
          fail('invalid-argument', '같은 시작 요청의 내용은 바꿀 수 없습니다.');
        return existing.startResult;
      }
      const player = playerSnap.data();
      if (Number.isSafeInteger(player?.startedAtMs) && atMs < player.startedAtMs + START_COOLDOWN_MS) fail('resource-exhausted', '잠시 후 다시 시작해 주세요.');
      const usage = dailyUsage(player, atMs), chargedCost = usage.freeRemaining > 0 ? 0 : PAID_COST;
      if (chargedCost && !paid) fail('failed-precondition', `오늘의 무료 도전을 모두 사용했습니다. ${PAID_COST}위스 도전을 선택해 주세요.`);
      const loaded = chargedCost ? await wallet.read(transaction, scope, actor.uid) : null;
      if (loaded && loaded.wallet.balance < chargedCost) fail('failed-precondition', '보유 위스가 부족합니다.');
      const week = weekAt(atMs);
      const startResult = { sessionId, mode, ...(mode === 'single' ? { dishId } : {}), seed: randomBytes(4).readUInt32BE(0),
        rulesVersion: JUMAK_RULES_VERSION, weekId: week.id, chargedCost, freeRemaining: Math.max(0, usage.freeRemaining - 1) };
      const balanceAfter = loaded ? wallet.write(transaction, scope, actor.uid, -chargedCost, 'jumak_challenge_cost', sessionId,
        '빵주모의 주막 추가 도전', loaded, runRef.path) : null;
      transaction.create(runRef, { schemaVersion: 1, sessionId, uid: actor.uid, classId: actor.classId, enrollmentId: actor.enrollmentId,
        mode, dishId: mode === 'single' ? dishId : null, category, seed: startResult.seed, rulesVersion: JUMAK_RULES_VERSION,
        challengeVersion: CHALLENGE_VERSION, paidAccepted: paid, chargedCost,
        ...(loaded ? { canonical: true, delta: -chargedCost, balanceAfter } : {}),
        weekId: week.id, startResult, startedAtMs: atMs, expiresAtMs: atMs + SESSION_MS, status: 'active' });
      transaction.set(playerRef, { schemaVersion: 1, uid: actor.uid, startedAtMs: atMs, sessionId,
        challengeDayId: usage.dayId, challengeDailyUsed: usage.dailyUsed + 1 }, { merge: true });
      return startResult;
    });
  };

  // This week's standing on the whole-school board, for the result screen only.
  const standing = async (scope, category, uid, weekId) => {
    const board = db.doc(`${root(scope)}/weplay_weekly_rankings/${weeklyBoardId(GAME_ID, category, '', weekId)}`);
    const [boardSnap, entrySnap] = await db.getAll(board, board.collection('players').doc(uid));
    const rows = Array.isArray(boardSnap.data()?.rows) ? boardSnap.data().rows : [];
    const index = rows.findIndex(row => row.uid === uid);
    const best = entrySnap.data()?.score;
    return { ...(Number.isSafeInteger(best) ? { weeklyBest: best } : {}), ...(index >= 0 ? { weeklyRank: index + 1 } : {}) };
  };

  const finishJumakGame = async request => {
    const receivedAtMs = now();
    await assertSession(request);
    const scope = scopeFrom(request.data), sessionId = request.data?.sessionId;
    if (typeof sessionId !== 'string' || !/^[a-f0-9]{64}$/.test(sessionId)) fail('invalid-argument', '장사 기록을 확인해 주세요.');
    const events = request.data?.events;
    const result = await db.runTransaction(async transaction => {
      const actor = await authority(transaction, request, scope);
      const runRef = db.doc(`${root(scope)}/jumak_sessions/${sessionId}`), run = (await transaction.get(runRef)).data();
      if (!run || run.sessionId !== sessionId || run.uid !== actor.uid || run.classId !== actor.classId || run.enrollmentId !== actor.enrollmentId)
        fail('failed-precondition', '현재 장사 기록을 확인하지 못했습니다. 다시 시작해 주세요.');
      if (run.status === 'finished') return run.result;
      // The round lasts JUMAK_ROUND_MS after the start response; an early or very late record is refused.
      if (receivedAtMs < run.startedAtMs + JUMAK_ROUND_MS || receivedAtMs > run.expiresAtMs) fail('failed-precondition', '장사 시간을 확인하지 못했습니다. 다시 시작해 주세요.');
      if (run.rulesVersion !== JUMAK_RULES_VERSION) fail('failed-precondition', '새 메뉴가 반영되어 이 기록은 저장할 수 없습니다.');
      const summary = replayJumakRound({ mode: run.mode, ...(run.mode === 'single' ? { dishId: run.dishId } : {}), seed: run.seed }, events);
      if (!summary) fail('invalid-argument', '장사 기록을 확인하지 못했습니다. 다시 시작해 주세요.');
      const rankingSkipped = run.weekId !== weekAt(receivedAtMs).id;
      // A round started before the challenge keeps to the earlier boards, which are no longer shown.
      const rankedAs = run.challengeVersion === CHALLENGE_VERSION ? boardCategory(run.category) : run.category;
      const ranking = summary.score > 0 && !rankingSkipped ? await prepareRankingUpdate({ db, transaction, scope, gameId: GAME_ID,
        category: rankedAs, actor, score: summary.score, atMs: receivedAtMs }) : null;
      const value = { sessionId, category: run.category, weekId: run.weekId, ...summaryFields(summary), rankingSkipped,
        ...(rankedAs !== run.category ? { challenge: true } : {}) };
      ranking?.apply();
      transaction.update(runRef, { status: 'finished', result: value, finishedAtMs: receivedAtMs, eventCount: events.length });
      return value;
    });
    // Updating any board clears only this bounded in-process payload cache.
    cache.clear();
    if (result.rankingSkipped || !result.challenge) return result;
    try {
      return { ...result, ...(await standing(scope, boardCategory(result.category), request.auth.uid, result.weekId)) };
    } catch {
      return result;
    }
  };

  const rankingTarget = async (request, scope, view) => {
    const requested = request.data?.classId;
    if (requested !== undefined && !identifier(requested)) fail('invalid-argument', '학급을 다시 선택해 주세요.');
    if (view === 'all' && requested !== undefined) fail('invalid-argument', '전체 또는 학급을 다시 선택해 주세요.');
    let classes, selected;
    if ((view === 'class' && requested === undefined) || request.data?.includeClasses === true) {
      const snapshot = await db.collection('semester_classes').where('semesterId', '==', scope.id).where('status', '==', 'ACTIVE')
        .select('semesterId', 'status', 'readOnly', 'grade', 'classNumber', 'displayName').limit(CLASS_LIMIT + 1).get();
      if (snapshot.size > CLASS_LIMIT) fail('failed-precondition', '학급 목록이 너무 많습니다. 학급을 지정해 다시 확인해 주세요.');
      const available = snapshot.docs.filter(doc => doc.data().readOnly !== true).map(doc => classDetails(doc.id, doc.data()))
        .sort((a, b) => a.grade.localeCompare(b.grade, 'ko', { numeric: true }) || a.classNumber.localeCompare(b.classNumber, 'ko', { numeric: true }) || a.id.localeCompare(b.id));
      selected = view === 'all' ? undefined : requested === undefined ? available[0] : available.find(value => value.id === requested);
      if (requested !== undefined && !selected) fail('permission-denied', '현재 학기의 학급을 선택해 주세요.');
      classes = available.map(({ id, label }) => ({ id, label }));
    } else if (view === 'class') {
      const classroom = (await db.doc(`semester_classes/${requested}`).get()).data();
      if (!classroom || classroom.semesterId !== scope.id || classroom.status !== 'ACTIVE' || classroom.readOnly === true) fail('permission-denied', '현재 학기의 학급을 선택해 주세요.');
      selected = classDetails(requested, classroom);
    }
    return { classId: selected?.id || '', ...(classes ? { classes } : {}) };
  };

  const getJumakRanking = async request => {
    await assertSession(request);
    const scope = scopeFrom(request.data), category = request.data?.category;
    if (request.data?.gameId !== undefined && request.data.gameId !== GAME_ID) fail('invalid-argument', '게임을 다시 선택해 주세요.');
    if (!validJumakCategory(category)) fail('invalid-argument', '요리를 다시 선택해 주세요.');
    const view = request.data?.view ?? (request.data?.classId === undefined ? 'all' : 'class');
    if (!['all', 'class'].includes(view)) fail('invalid-argument', '전체 또는 학급을 다시 선택해 주세요.');
    const actor = await authority(db, request, scope, true);
    const target = await rankingTarget(request, scope, view);
    const week = weekAt(now());
    const boundary = `${scope.id}/${week.id}/${category}/${view}/${target.classId}/${actor.revision}`;
    const payload = view === 'class' && !target.classId ? { rows: [], updatedAtMs: now() } : await cached(boundary, async () => {
      const board = (await db.doc(`${root(scope)}/weplay_weekly_rankings/${weeklyBoardId(GAME_ID, boardCategory(category), target.classId, week.id)}`).get()).data();
      const rows = (Array.isArray(board?.rows) ? board.rows : []).slice(0, LIMIT).map(row => {
        const parts = /^(?:(\d+)번\s+)?(.*)$/.exec(String(row.studentLabel || ''));
        const studentNumber = parts?.[1] || '', studentName = parts?.[2] || '학생';
        const classParts = /^(\d+)학년\s+(\d+)반$/.exec(row.classLabel || '');
        const studentId = classParts && studentNumber
          ? `${classParts[1]}${classParts[2].padStart(2, '0')}${studentNumber.padStart(2, '0')}` : studentNumber;
        return { uid: row.uid, score: row.score, classLabel: row.classLabel || '', studentName, studentNumber, studentId };
      });
      return { rows, updatedAtMs: board?.updatedAtMs || now(), ...(board?.trackingSinceMs ? { trackingSinceMs: board.trackingSinceMs } : {}) };
    }, request.data?.refresh === true);
    return { updatedAtMs: payload.updatedAtMs, ...(payload.trackingSinceMs ? { trackingSinceMs: payload.trackingSinceMs } : {}),
      gameId: GAME_ID, category, week, period: { startsAtMs: week.startsAtMs, endsAtMs: week.endsAtMs }, view, limit: LIMIT,
      cacheTtlMs: Math.min(CACHE_MS, Math.max(0, week.endsAtMs - now())), scoreLabel: '점', selectedClassId: target.classId,
      ...(target.classes ? { classes: target.classes } : {}),
      rows: payload.rows.map((row, index) => ({ rank: index + 1, studentLabel: row.studentName, studentName: row.studentName,
        studentNumber: row.studentNumber, studentId: row.studentId, classLabel: row.classLabel, score: row.score,
        isMe: !actor.manager && row.uid === actor.uid })) };
  };

  return { getJumakState, saveJumakPublication, startJumakGame, finishJumakGame, getJumakRanking };
}

module.exports = { createJumakHandlers, GAME_ID, SESSION_MS, FREE_DAILY, PAID_COST, boardCategory };
