const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const projectId = 'demo-westory-session-yut';
if (!/^(?:127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') || (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== projectId)) {
  throw new Error('Yut integration tests only run on the dedicated local demo emulator.');
}
process.env.GCLOUD_PROJECT = projectId;
process.env.GOOGLE_CLOUD_PROJECT = projectId;
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId });
process.env.WESTORY_SESSION_IDLE_MODE = 'ENFORCE';
process.env.WESTORY_APP_CHECK_MODE = 'DISABLED';
const deployed = require('../index');
const { getFirestore, Timestamp, FieldValue } = require('firebase-admin/firestore');
const db = getFirestore(), base = 'years/2026/semesters/2';
// Only the two command callables change in this release. Exercise the preserved
// deployment's command/security dependencies without pretending that its older
// bundle exports the separately deployed getYutPublication query.
const commandSource = process.env.WEPLAY_YUT_SOURCE_ROOT ? path.resolve(process.env.WEPLAY_YUT_SOURCE_ROOT) : path.resolve(__dirname, '..');
const commandModule = require(path.join(commandSource, 'yut'));
const createTestYutHandlers = options => ({
  ...require('../yut').createYutHandlers(options),
  ...commandModule.createYutHandlers(options),
});
if (process.env.WEPLAY_YUT_SOURCE_ROOT) {
  const prepared = commandModule.createYutHandlers({ db });
  deployed.commandYutRoom.run = prepared.commandYutRoom;
  if (deployed.commandYutRoomFast) deployed.commandYutRoomFast.run = prepared.commandYutRoom;
  console.log('YUT prepared command source: ' + commandSource);
}
const signalRef = db.doc(`${base}/yut_management/current`);
const readSignal = async () => (await signalRef.get()).data();
async function assertSignalChanged(before, message) {
  const signal = await readSignal();
  assert.deepEqual(Object.keys(signal).sort(), ['changeId', 'updatedAtMs'], 'monitor signal contains no room or participant data');
  assert.match(signal.changeId, /^[a-f0-9-]{36}$/);
  assert.equal(Number.isSafeInteger(signal.updatedAtMs), true);
  assert.notEqual(signal.changeId, before?.changeId, message);
  return signal;
}
const authTime = Math.floor(Date.now() / 1000) - 10;
const proof = { authorityGeneration: 'w1r2-2026-08-09', protocolVersion: 2, revision: 'a'.repeat(64) };
const uid = (label) => `yut-${label}`;
const sessionPath = (label) => `application_sessions/${uid(label)}/sessions/${authTime}`;
const request = (label, data = {}) => ({ auth: { uid: uid(label), token: { email: `${label}@yongshin-ms.ms.kr`, auth_time: authTime } }, data: { year: '2026', semester: '2', _session: proof, ...data } });
const key = () => randomUUID();
async function command(label, action, data = {}) {
  // Keep tests fast without changing the production throttle or guard code.
  await db.doc(`${base}/yut_players/${uid(label)}`).set({ lastCommandAtMs: 0 }, { merge: true });
  const signalBefore = await readSignal();
  const result = await deployed.commandYutRoom.run(request(label, { action, requestKey: key(), ...data }));
  // Join/match include intentionally write-free reconnects. Their first join is
  // checked separately; the remaining successful commands must notify monitors.
  if (!['join', 'match'].includes(action)) await assertSignalChanged(signalBefore, `${action} notifies live monitors in its room transaction`);
  return result;
}
async function roomCommand(label, room, action, data = {}) {
  // Authorization/concurrency cases advance past visual grace without sleeping.
  // Exact animation/throw/move boundaries are exercised by the shared core tests.
  if (['throw', 'move'].includes(action) && room.turnUid === uid(label)) await db.doc(`${base}/yut_rooms/${room.id}`).update({ phaseStartsAtMs: 0, turnDeadlineMs: Date.now() + 60000 });
  return command(label, action, { roomId: room.id, expectedRevision: room.revision, ...data });
}
const denied = (promise, codes = ['permission-denied']) => assert.rejects(promise, (error) => codes.includes(error.code));
const token = (label, claims = {}) => {
  const enc = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'none', typ: 'JWT' })}.${enc({ sub: uid(label), user_id: uid(label), email: label === 'admin' ? 'westoria28@gmail.com' : `${label}@yongshin-ms.ms.kr`, email_verified: true, aud: projectId, iss: `https://securetoken.google.com/${projectId}`, iat: authTime, exp: authTime + 7200, auth_time: authTime, firebase: { sign_in_provider: 'google.com' }, ...claims })}.`;
};
const rest = (label, path, options = {}) => fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
  ...options, headers: { Authorization: `Bearer ${token(label)}`, 'Content-Type': 'application/json', ...options.headers },
});

async function verifySpectatorRules(roomRef) {
  const managers = ['teacher', 'admin', 'staff'];
  const roomBefore = (await roomRef.get()).data();
  const fixtureRef = db.doc(`${base}/yut_rooms/spectator-rules-fixture`);
  const fixture = { ...roomBefore, id: fixtureRef.id };
  const restorePaths = [
    ...managers.map(label => `users/${uid(label)}`),
    sessionPath('teacher'), `${base}/weplay_games/joseon-yut`,
    'site_settings/config', 'site_settings/semester_active',
    'semester_manifests/2026-2', 'site_settings/student_maintenance',
  ];
  const originals = new Map(await Promise.all(restorePaths.map(async path => [path, (await db.doc(path).get()).data()])));
  const pointersBefore = await Promise.all(managers.map(async label => (await db.doc(`${base}/yut_players/${uid(label)}`).get()).data()));
  const signalBefore = await readSignal();
  let sharedFenceChecks = true;
  const expectRead = async (label, status, message, options) => {
    const response = await rest(label, fixtureRef.path, options);
    assert.equal(response.status, status, `${message}: ${await response.text()}`);
    if (sharedFenceChecks) {
      const signalResponse = await rest(label, signalRef.path, options);
      assert.equal(signalResponse.status, status, `monitor signal shares the access fence: ${message}: ${await signalResponse.text()}`);
    }
  };
  try {
    await fixtureRef.set(fixture);
    assert.equal(managers.some(label => fixture.participantUids.includes(uid(label))), false);
    for (const label of ['teacher', 'admin']) await expectRead(label, 200, `${label} may observe a playing room without joining`);
    await expectRead('outsider', 403, 'an active student cannot observe another room');
    await expectRead('staff', 403, 'disabled teacher portal prevents staff observation');
    await db.doc(`users/${uid('staff')}`).update({ teacherPortalEnabled: true });
    await expectRead('staff', 200, 'staff lesson_read permits observation under the full maintenance configuration');
    for (const permissions of [[], ['quiz_read'], 'lesson_read']) {
      await db.doc(`users/${uid('staff')}`).update({ staffPermissions: permissions });
      await expectRead('staff', 403, 'missing or malformed lesson_read permission denies observation');
    }
    await db.doc(`users/${uid('staff')}`).update({ staffPermissions: ['lesson_read'] });
    for (const label of managers) {
      assert.equal((await rest(label, `${base}/yut_rooms`)).status, 403, `${label} cannot enumerate rooms`);
      assert.equal((await rest(label, `${base}/yut_management`)).status, 403, `${label} cannot enumerate management signals`);
      assert.equal((await rest(label, `${base}/yut_management/other`)).status, 403, `${label} may only read the current signal`);
      for (const [path, options] of [
        [fixtureRef.path, { method: 'PATCH', body: JSON.stringify({ fields: { revision: { integerValue: '999' } } }) }],
        [fixtureRef.path, { method: 'DELETE' }],
        [`${base}/yut_rooms/spectator-client-create`, { method: 'PATCH', body: JSON.stringify({ fields: { status: { stringValue: 'waiting' } } }) }],
        [signalRef.path, { method: 'PATCH', body: JSON.stringify({ fields: { changeId: { stringValue: 'forged' } } }) }],
        [signalRef.path, { method: 'DELETE' }],
        [`${base}/yut_management/forged`, { method: 'PATCH', body: JSON.stringify({ fields: { changeId: { stringValue: 'forged' } } }) }],
      ]) assert.equal((await rest(label, path, options)).status, 403, `${label} observation never grants client create/update/delete`);
    }
    assert.deepEqual((await fixtureRef.get()).data(), fixture, 'observer reads and denied writes leave every playing-room field unchanged');
    assert.deepEqual((await roomRef.get()).data(), roomBefore, 'observation leaves the active game, revision and clocks untouched');
    assert.deepEqual(await Promise.all(managers.map(async label => (await db.doc(`${base}/yut_players/${uid(label)}`).get()).data())), pointersBefore, 'observation never creates player pointers, heartbeat or command receipts');
    assert.deepEqual(await readSignal(), signalBefore, 'reads and rejected writes never notify other monitors');
    assert.equal((await rest('a', signalRef.path)).status, 403, 'even participating students cannot subscribe to the management signal');
    const anonymousRead = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${projectId}/databases/(default)/documents/${signalRef.path}`);
    assert.equal(anonymousRead.status, 403, `unauthenticated clients cannot subscribe to the management signal: ${await anonymousRead.text()}`);
    for (const patch of [
      { registrationApprovalStatus: 'PENDING' }, { registrationApprovalStatus: null },
      { isDeleted: true }, { deletedAt: Timestamp.now() }, { weplayDeletionPending: true },
    ]) {
      await db.doc(`users/${uid('teacher')}`).set({ ...originals.get(`users/${uid('teacher')}`), ...patch });
      await expectRead('teacher', 403, 'pending registration or a deleted account cannot observe');
    }
    await db.doc(`users/${uid('teacher')}`).set(originals.get(`users/${uid('teacher')}`));
    await expectRead('teacher', 403, 'school identity remains required', { headers: { Authorization: `Bearer ${token('teacher', { email: 'teacher@example.com' })}` } });
    for (const patch of [{ status: 'pending' }, { status: 'revoked' }, { generalExpiresAt: Timestamp.fromMillis(Date.now() - 1) }]) {
      await db.doc(sessionPath('teacher')).set({ ...originals.get(sessionPath('teacher')), ...patch });
      await expectRead('teacher', 403, 'pending, revoked or expired application sessions cannot observe');
    }
    await db.doc(sessionPath('teacher')).set(originals.get(sessionPath('teacher')));
    await db.doc('site_settings/student_maintenance').update({ enabled: true, startedAt: Timestamp.now() });
    for (const label of managers) await expectRead(label, 200, 'valid student maintenance retains authorized teacher observation');
    await expectRead('a', 403, 'maintenance still denies an ordinary student participant');
    await db.doc('site_settings/student_maintenance').update({ bypassUids: [1] });
    await expectRead('teacher', 403, 'malformed maintenance configuration fails closed for observers');
    await db.doc('site_settings/student_maintenance').set(originals.get('site_settings/student_maintenance'));
    await db.doc(`${base}/weplay_games/joseon-yut`).update({ enabled: false });
    for (const label of managers) await expectRead(label, 200, 'teacher observation is independent of student publication');
    await expectRead('a', 403, 'closed publication still denies student participants');
    await db.doc(`${base}/weplay_games/joseon-yut`).set(originals.get(`${base}/weplay_games/joseon-yut`));
    for (const [path, patch] of [
      ['site_settings/config', { semester: '1' }],
      ['site_settings/semester_active', { revision: 2 }],
      ['semester_manifests/2026-2', { readOnly: true }],
    ]) {
      await db.doc(path).update(patch);
      await expectRead('teacher', 403, 'inactive, mismatched or read-only semester scope denies observers');
      await db.doc(path).set(originals.get(path));
    }
    sharedFenceChecks = false; // Room expiry/status never revokes the separate management subscription.
    await fixtureRef.update({ expiresAtMs: Date.now() - 1 });
    await expectRead('teacher', 403, 'an expired room cannot be observed');
    await fixtureRef.set({ ...fixture, status: 'waiting' });
    for (const label of managers) await expectRead(label, 200, 'authorized observers may read a waiting room');
    await fixtureRef.update({ createdAtMs: Date.now() - 600001, hostActivityAtMs: FieldValue.delete() });
    await expectRead('teacher', 403, 'an abandoned waiting room cannot be observed even before expiresAtMs');
    await fixtureRef.update({ hostActivityAtMs: Date.now() });
    await expectRead('teacher', 200, 'host activity preserves a waiting room beyond its creation deadline');
    await fixtureRef.set({ ...fixture, status: 'finished' });
    for (const label of managers) await expectRead(label, 200, 'authorized observers may read a finished room');
    await fixtureRef.update({ status: 'closed' });
    for (const label of managers) await expectRead(label, 403, 'nonparticipant observers cannot read a closed room');
    await fixtureRef.update({ participantUids: [...fixture.participantUids, ...managers.map(uid)] });
    for (const label of managers) await expectRead(label, 200, 'existing manager-participant closed-room access remains compatible');
    await expectRead('a', 200, 'existing student-participant closed-room access remains compatible');
  } finally {
    for (const [path, original] of originals) await db.doc(path).set(original);
    await fixtureRef.delete();
  }
}

(async () => {
  assert.deepEqual(deployed.commandYutRoom.__endpoint.region, ['asia-northeast3']);
  assert.deepEqual(deployed.getYutLobby.__endpoint.region, ['asia-northeast3']);
  assert.deepEqual(deployed.getYutPublication.__endpoint.region, ['asia-northeast3']);
  assert.deepEqual(deployed.getYutManagement.__endpoint.region, ['asia-northeast3']);
  assert.deepEqual(deployed.saveYutSettings.__endpoint.region, ['asia-northeast3']);
  const seed = {
    'site_settings/config': { year: '2026', semester: '2' },
    // Production keeps the maintenance document even when student access is open.
    // Omitting it hides the realtime-rule document access budget regression.
    'site_settings/student_maintenance': {
      enabled: false, blockedRoles: ['student'], bypassUids: Array.from({ length: 20 }, (_, i) => `maintenance-bypass-${i}`),
      title: '점검', message: '점검 중입니다.', startedAt: null,
      updatedAt: Timestamp.now(), updatedBy: 'test-admin', revision: 1,
    },
    'site_settings/semester_active': { semesterId: '2026-2', revision: 1 },
    'semester_manifests/2026-2': { semesterId: '2026-2', status: 'ACTIVE', revision: 1 },
    'semester_classes/class_one': { semesterId: '2026-2', status: 'ACTIVE', grade: '1', classNumber: '1', displayName: '1학년 1반' },
    'semester_classes/class_two': { semesterId: '2026-2', status: 'ACTIVE', grade: '3', classNumber: '2', displayName: '이전 학급 표시' },
  };
  for (const label of ['a', 'b', 'c', 'd', 'e', 'outsider', 'teacher', 'admin', 'staff', 'qa', 'qb', 'qc', 'p1', 'p2', 'p3', 'p4']) {
    const role = ['teacher', 'admin'].includes(label) ? 'teacher' : label === 'staff' ? 'staff' : 'student';
    seed[`users/${uid(label)}`] = { role, name: '테스트학생', registrationApprovalStatus: 'APPROVED', studentNumber: '1' };
    seed[sessionPath(label)] = { status: 'active', authTime, schemaVersion: 2, authorityGeneration: proof.authorityGeneration, protocolVersion: 2, sessionRevision: proof.revision, authorityModeAtOpen: 'ENFORCE', generalExpiresAt: Timestamp.fromMillis(Date.now() + 3600000) };
    if (role === 'student') {
      const slotId = 'slot_' + createHash('sha256').update(`2026-2\n${uid(label)}`).digest('hex').slice(0, 40);
      seed[`semester_enrollment_slots/${slotId}`] = { studentUid: uid(label), semesterId: '2026-2', activeEnrollmentId: `enrollment_${label}`, status: 'ACTIVE' };
      seed[`semester_enrollments/enrollment_${label}`] = { studentUid: uid(label), semesterId: '2026-2', enrollmentStatus: 'ACTIVE', classId: label === 'outsider' ? 'class_two' : 'class_one', studentName: `정규학생-${label}`, studentNumber: '7' };
    }
  }
  seed['semester_enrollments/enrollment_outsider'].studentName = '방재석';
  try {
    const batch = db.batch(); for (const [path, data] of Object.entries(seed)) batch.set(db.doc(path), data); await batch.commit();
    for (const label of ['teacher', 'admin']) {
      const annotationPath = `${base}/lesson_presentations/fixture/teachers/${uid(label)}`;
      for (const path of [annotationPath, `${annotationPath}/classes/class_one`]) {
        await db.doc(path).set({ annotations: ['legacy-fixture'] });
        assert.equal((await rest(label, path)).status, 403, 'retired annotation data cannot be read by teachers or admins');
        assert.equal((await rest(label, path, { method: 'PATCH', body: JSON.stringify({ fields: { annotations: { stringValue: 'blocked' } } }) })).status, 403, 'retired annotation writes remain blocked for cached clients');
        assert.equal((await rest(label, path, { method: 'DELETE' })).status, 403, 'retirement does not permit deleting stored annotations');
      }
    }
    await denied(deployed.getYutLobby.run({ data: request('a').data }), ['unauthenticated']);
    await denied(deployed.getYutLobby.run(request('a', { _session: null })), ['unauthenticated']);
    await denied(deployed.getYutLobby.run(request('staff')));
    await denied(deployed.getYutLobby.run(request('a')));
    await denied(deployed.getYutPublication.run({ data: request('a').data }), ['unauthenticated']);
    await denied(deployed.getYutPublication.run(request('a', { _session: null })), ['unauthenticated']);
    await denied(deployed.getYutPublication.run(request('staff')));
    await denied(deployed.getYutPublication.run(request('a')));
    await denied(command('a', 'create'));
    const defaultManagement = await deployed.getYutManagement.run(request('teacher'));
    assert.deepEqual(defaultManagement.settings, { enabled: false, version: 0, allowSolo: true, allowMultiplayer: true, allowPrivateRooms: true, defaultPlayerCount: 4, throwSeconds: 5, moveSeconds: 25 });
    assert.deepEqual(defaultManagement.rooms, []);
    assert.equal((await rest('teacher', signalRef.path)).status, 404, 'an authorized monitor can subscribe before the first signal exists');
    assert.equal((await rest('a', signalRef.path)).status, 403, 'an absent signal does not bypass student restrictions');
    await denied(deployed.getYutManagement.run(request('a')));
    await denied(deployed.saveYutSettings.run(request('a', { enabled: true, expectedVersion: 0 })));
    await db.doc(`${base}/weplay_games/joseon-yut`).set({ enabled: 'true', version: 0 });
    await denied(deployed.getYutLobby.run(request('a')));
    await denied(deployed.getYutPublication.run(request('a')));
    const initialSave = await deployed.saveYutSettings.run(request('teacher', { enabled: true, expectedVersion: 0 }));
    assert.equal(initialSave.settings.version, 1);
    const initialSignal = await assertSignalChanged(undefined, 'settings changes initialize the live management signal');
    await denied(deployed.saveYutSettings.run(request('teacher', { enabled: true, expectedVersion: 0 })), ['aborted']);
    await denied(deployed.saveYutSettings.run(request('teacher', { enabled: 'true', expectedVersion: 1 })), ['invalid-argument']);
    await db.doc(`users/${uid('staff')}`).update({ teacherPortalEnabled: true, staffPermissions: ['lesson_read'] });
    assert.equal((await deployed.getYutManagement.run(request('staff'))).settings.enabled, true);
    assert.equal((await deployed.getYutPublication.run(request('staff'))).enabled, true);
    await denied(deployed.saveYutSettings.run(request('staff', { enabled: false, expectedVersion: 1 })));
    await db.doc(`users/${uid('staff')}`).update({ teacherPortalEnabled: false });
    const teacherLobby = await deployed.getYutLobby.run(request('teacher'));
    assert.deepEqual(teacherLobby.classes, [{ id: 'school', label: '전체 학생' }]);
    assert.equal(teacherLobby.classId, 'school', 'cached teacher client may still create without a real class selection');
    assert.deepEqual((await deployed.getYutLobby.run(request('a'))).classes, []);
    assert.equal((await deployed.getYutLobby.run(request('a'))).enabled, true);
    assert.equal((await deployed.getYutLobby.run(request('a'))).playerName, '정규학생-a(1학년 1반)');
    const creation = request('a', { action: 'create', requestKey: key(), classId: 'class_two', name: '위조 이름', grade: '9', classNumber: '99' });
    const [created, retry] = await Promise.all([deployed.commandYutRoom.run(creation), deployed.commandYutRoom.run(creation)]);
    await assertSignalChanged(initialSignal, 'creating the first room wakes a monitor whose list was empty');
    let room = created.room;
    assert.equal(retry.room.id, room.id); assert.equal(room.classId, '');
    assert.equal(room.players[0].name, '정규학생-a(1학년 1반)', 'canonical enrollment/class records override request and profile labels');
    const createReceipt = (await db.doc(`${base}/yut_players/${uid('a')}`).get()).data().commands[0];
    assert.equal(createReceipt.fingerprint, createHash('sha256').update(JSON.stringify(['create', '', null, '', 'class_two', null, '', ''])).digest('hex'), 'existing game request fingerprint stays compatible across deployment');
    assert.equal(Object.hasOwn(room, 'enrollmentIds'), false);
    await denied(deployed.commandYutRoom.run(request('a', { action: 'join', requestKey: creation.data.requestKey, code: room.code })), ['already-exists']);
    await db.doc('semester_enrollments/enrollment_outsider').update({ enrollmentStatus: 'INACTIVE' });
    await denied(command('outsider', 'join', { code: room.code }));
    await db.doc('semester_enrollments/enrollment_outsider').update({ enrollmentStatus: 'ACTIVE', semesterId: '2026-1' });
    await denied(command('outsider', 'join', { code: room.code }));
    await db.doc('semester_enrollments/enrollment_outsider').update({ semesterId: '2026-2' });
    await db.doc('semester_classes/class_two').update({ status: 'ARCHIVED' });
    await denied(command('outsider', 'join', { code: room.code }));
    await db.doc('semester_classes/class_two').update({ status: 'ACTIVE' });
    // Simulate an already-open room created before the cross-class/emote patch.
    await db.doc(`${base}/yut_rooms/${room.id}`).update({ classId: 'class_one', classLabel: '1학년 1반', syncRevision: FieldValue.delete(), emotes: FieldValue.delete() });
    const beforeJoinSignal = await readSignal();
    room = (await command('outsider', 'join', { code: room.code })).room;
    await assertSignalChanged(beforeJoinSignal, 'joining updates monitored occupancy and participant labels');
    assert.equal(room.players.length, 2, 'another active class joins a legacy room by code');
    assert.equal(room.players.find(player => player.uid === uid('outsider')).name, '방재석(3학년 2반)');
    const crossClassRead = await rest('outsider', `${base}/yut_rooms/${room.id}`);
    assert.equal(crossClassRead.status, 200, `cross-class participant read: ${await crossClassRead.text()}`);
    for (const visibility of [{ yut: false }, { weplay: false, yut: true }, { yut: 'true' }, null]) {
      await db.doc('site_settings/config').update({ studentMenuVisibility: visibility });
      await denied(deployed.getYutLobby.run(request('a')));
      await denied(deployed.commandYutRoom.run(creation));
      await denied(command('outsider', 'ready', { roomId: room.id, expectedRevision: room.revision, ready: true }));
      assert.equal((await rest('outsider', `${base}/yut_rooms/${room.id}`)).status, 403, 'menu close revokes an already-subscribed participant');
      assert.equal((await rest('teacher', `${base}/yut_rooms/${room.id}`)).status, 200, 'student menu restrictions preserve teacher observation');
      assert.equal((await deployed.getYutLobby.run(request('teacher'))).enabled, true);
    }
    await db.doc('site_settings/config').update({ studentMenuVisibility: { weplay: true, yut: true } });
    assert.equal((await rest('outsider', `${base}/yut_rooms/${room.id}`)).status, 200, 'existing config read is reused within the ten-document rules budget');
    assert.equal((await deployed.getYutLobby.run(request('a'))).enabled, true);
    await db.doc('site_settings/config').set(seed['site_settings/config']);
    const maintenanceRef = db.doc('site_settings/student_maintenance');
    await maintenanceRef.update({ enabled: true, startedAt: Timestamp.now(), bypassUids: [uid('outsider')] });
    assert.equal((await rest('outsider', `${base}/yut_rooms/${room.id}`)).status, 200, 'explicit maintenance bypass retains participant read');
    assert.equal((await rest('a', `${base}/yut_rooms/${room.id}`)).status, 403, 'maintenance blocks another participant');
    await maintenanceRef.update({ enabled: false, startedAt: null, bypassUids: [1] });
    assert.equal((await rest('outsider', `${base}/yut_rooms/${room.id}`)).status, 403, 'malformed maintenance configuration still fails closed');
    await maintenanceRef.update({ enabled: true, startedAt: Timestamp.now(), bypassUids: [uid('outsider'), 1] });
    assert.equal((await rest('outsider', `${base}/yut_rooms/${room.id}`)).status, 403, 'a matching bypass cannot rescue another malformed UID');
    await maintenanceRef.update({ enabled: false, startedAt: null, bypassUids: [...seed['site_settings/student_maintenance'].bypassUids.slice(0, 19), ' '] });
    assert.equal((await rest('outsider', `${base}/yut_rooms/${room.id}`)).status, 403, 'the twentieth UID retains whitespace validation');
    await maintenanceRef.set(seed['site_settings/student_maintenance']);
    assert.equal(room.syncRevision, room.revision, 'legacy gameplay advances sync revision');
    // Existing rooms migrate their labels on restore without restarting a turn.
    const roomPath = db.doc(`${base}/yut_rooms/${room.id}`);
    const legacyPlayers = room.players.map(player => ({ ...player, name: '7번 정○○' }));
    await roomPath.update({ players: legacyPlayers, playerNamesVersion: FieldValue.delete() });
    const beforeRestoreSignal = await readSignal();
    const restored = (await deployed.getYutLobby.run(request('a', { name: '위조 복원 이름' }))).room;
    const afterRestoreSignal = await assertSignalChanged(beforeRestoreSignal, 'canonical label refresh notifies management without a gameplay action');
    assert.deepEqual(restored.players.map(player => player.name), ['정규학생-a(1학년 1반)', '방재석(3학년 2반)']);
    assert.equal(restored.revision, room.revision);
    assert.equal(restored.syncRevision, room.syncRevision + 1);
    assert.equal(restored.turnDeadlineMs, room.turnDeadlineMs);
    assert.deepEqual(restored.lastEvent, room.lastEvent);
    assert.deepEqual((await roomPath.get()).data().players, restored.players, 'realtime readers receive refreshed legacy labels');
    assert.equal((await roomPath.get()).data().playerNamesVersion, 1);
    assert.equal((await deployed.getYutLobby.run(request('a'))).room.syncRevision, restored.syncRevision, 'unchanged names do not create repeated writes');
    assert.deepEqual(await readSignal(), afterRestoreSignal, 'unchanged lobby reads cannot cause a refresh loop');
    const identityReads = [], identityWrites = [];
    let turnClock = Date.now;
    const countedHandlers = createTestYutHandlers({
      now: () => turnClock(),
      db: {
        doc: db.doc.bind(db), collection: db.collection.bind(db),
        runTransaction: callback => db.runTransaction(transaction => callback(new Proxy(transaction, {
          get(target, property) {
            if (property === 'get') return reference => { identityReads.push(reference.path); return target.get(reference); };
            if (['set', 'update', 'create', 'delete'].includes(property)) return (...args) => { identityWrites.push(args[0].path); return target[property](...args); };
            const value = Reflect.get(target, property); return typeof value === 'function' ? value.bind(target) : value;
          },
        }))),
      },
    });
    const countedRestore = await countedHandlers.getYutLobby(request('a'));
    assert.equal(countedRestore.room.syncRevision, restored.syncRevision);
    assert.equal(identityReads.includes(`users/${uid('outsider')}`), false, 'migrated room never rereads other participant profiles');
    assert.equal(identityReads.includes('semester_enrollments/enrollment_outsider'), false, 'migrated room never rereads other participant enrollments');
    assert.equal(identityReads.filter(path => path === 'semester_classes/class_one').length, 1, 'only actor authority reads the current classroom');
    await roomPath.update({ playerNamesVersion: FieldValue.delete() });
    identityReads.length = 0;
    identityWrites.length = 0;
    const publicationRoomBefore = (await roomPath.get()).data();
    const publicationSignalBefore = await readSignal();
    const publication = await countedHandlers.getYutPublication(request('a'));
    assert.deepEqual(Object.keys(publication).sort(), ['enabled', 'settings'], 'publication never returns rooms, players, names or quotas');
    assert.equal(publication.enabled, true);
    assert.equal(identityReads.length, 8, 'publication uses only the eight canonical authority documents; shared session guard reads remain separate');
    assert.equal(identityReads.some(path => /\/yut_(players|rooms)\//.test(path)), false, 'publication never reads player pointers or room state');
    assert.equal(identityReads.includes(`users/${uid('outsider')}`), false, 'publication never reads other participants even in an unmigrated room');
    assert.deepEqual(identityWrites, [], 'publication cannot synchronize names, signal monitors or write player activity');
    assert.deepEqual((await roomPath.get()).data(), publicationRoomBefore);
    assert.deepEqual(await readSignal(), publicationSignalBefore);
    const unchangedUpgrade = (await deployed.getYutLobby.run(request('a'))).room;
    assert.equal(unchangedUpgrade.syncRevision, restored.syncRevision, 'version-only upgrade does not change synchronization revision');
    assert.equal(unchangedUpgrade.revision, restored.revision);
    room = restored;
    await roomCommand('outsider', room, 'leave');
    room = (await deployed.getYutLobby.run(request('a'))).room;
    await denied(roomCommand('a', room, 'seat', { seat: 0, blocked: true }), ['failed-precondition']);
    await denied(roomCommand('a', room, 'seat', { seat: 4, blocked: true }), ['invalid-argument']);
    room = (await roomCommand('a', room, 'seat', { seat: 1, blocked: true })).room;
    room = (await roomCommand('a', room, 'seat', { seat: 3, blocked: true })).room;
    await denied(roomCommand('a', room, 'seat', { seat: 2, blocked: true }), ['failed-precondition']);
    room = (await command('outsider', 'join', { code: room.code })).room;
    assert.equal(room.players.find((player) => player.uid === uid('outsider')).role, 'gong');
    await denied(command('b', 'join', { code: room.code }), ['failed-precondition']);
    await denied(roomCommand('outsider', room, 'seat', { seat: 1, blocked: false }), ['failed-precondition']);
    await roomCommand('outsider', room, 'leave');
    room = (await deployed.getYutLobby.run(request('a'))).room;
    room = (await roomCommand('a', room, 'seat', { seat: 1, blocked: false })).room;
    room = (await roomCommand('a', room, 'seat', { seat: 3, blocked: false })).room;
    await db.doc(`${base}/yut_players/${uid('a')}`).update({ lastCommandAtMs: 0 });
    await db.doc(`${base}/yut_players/${uid('outsider')}`).update({ lastCommandAtMs: 0 });
    const seatRace = await Promise.allSettled([
      deployed.commandYutRoom.run(request('a', { action: 'seat', requestKey: key(), roomId: room.id, expectedRevision: room.revision, seat: 1, blocked: true })),
      deployed.commandYutRoom.run(request('outsider', { action: 'join', requestKey: key(), code: room.code })),
    ]);
    assert.equal(seatRace[1].status, 'fulfilled');
    room = (await deployed.getYutLobby.run(request('a'))).room;
    assert.equal(room.players.some((player) => (room.blockedSeats || []).includes(['sa', 'nong', 'gong', 'sang'].indexOf(player.role))), false, 'concurrent join and seat closure never occupy a blocked seat');
    await roomCommand('outsider', room, 'leave');
    room = (await deployed.getYutLobby.run(request('a'))).room;
    room = (await roomCommand('a', room, 'seat', { seat: 1, blocked: false })).room;
    await denied(command('staff', 'join', { code: room.code }));
    await denied(roomCommand('b', room, 'throw'));
    await denied(command('a', 'create'), ['failed-precondition']);
    room = (await command('b', 'join', { code: room.code })).room;
    const joinRequest = request('c', { action: 'join', requestKey: key(), code: room.code });
    const joins = await Promise.all([deployed.commandYutRoom.run(joinRequest), deployed.commandYutRoom.run(joinRequest)]);
    assert.equal(joins[0].room.players.length, 3); assert.equal(joins[1].room.players.length, 3);
    room = joins[0].room;
    const attempts = await Promise.allSettled(['d', 'e'].map((label) => deployed.commandYutRoom.run(request(label, { action: 'join', requestKey: key(), code: room.code }))));
    assert.equal(attempts.filter((result) => result.status === 'fulfilled').length, 1);
    room = attempts.find((result) => result.status === 'fulfilled').value.room;
    assert.equal(room.players.length, 4);
    await denied(roomCommand('b', room, 'start'));
    await denied(roomCommand('a', room, 'start'), ['failed-precondition']);
    for (const player of room.players.slice(1)) room = (await roomCommand(player.uid.slice(4), room, 'ready', { ready: true })).room;
    await db.doc(`${base}/yut_players/${uid('a')}`).update({ lastCommandAtMs: 0 });
    await db.doc(`users/${uid('b')}`).update({ avatar: { lookHash: 'gear', look: { yut: 'mm-yut-dragon' } }, avatarEffects: { schemaVersion: 1, lookHash: 'gear', values: { 'yut-boost': 1 } } });
    const startRequest = request('a', { action: 'start', requestKey: key(), roomId: room.id, expectedRevision: room.revision });
    identityReads.length = 0; identityWrites.length = 0;
    room = (await countedHandlers.commandYutRoom(startRequest)).room;
    const readBudget = { start: { reads: identityReads.length, writes: identityWrites.length } };
    for (const path of new Set(identityReads)) assert.equal(identityReads.filter(value => value === path).length, 1, `one transaction reads ${path} only once`);
    identityReads.length = 0; identityWrites.length = 0;
    const startRetry = await countedHandlers.commandYutRoom(startRequest);
    assert.equal(startRetry.room.revision, room.revision);
    assert.equal(identityWrites.length, 0, 'same start request is recovered without another mutation');
    readBudget.retry = { reads: identityReads.length, writes: identityWrites.length };
    await db.doc(`${base}/yut_players/${uid('a')}`).update({ lastCommandAtMs: 0 });
    identityReads.length = 0; identityWrites.length = 0;
    await denied(countedHandlers.commandYutRoom(request('a', { ...startRequest.data, requestKey: key() })), ['aborted']);
    assert.equal(identityWrites.length, 0, 'stale start cannot change the room or command receipt');
    readBudget.stale = { reads: identityReads.length, writes: identityWrites.length };
    console.log('YUT_COMMAND_DOCUMENT_BUDGET excluding shared session guard: ' + JSON.stringify(readBudget));
    assert.equal(room.rulesVersion, 2); assert.equal(room.pieceCount, 2);
    // The yut set and its effects are fixed per player when the match starts.
    for (const player of room.players) {
      assert.equal(player.yutStick, player.uid === uid('b') ? 'mm-yut-dragon' : undefined);
      assert.deepEqual(player.avatarEffects, player.uid === uid('b') ? { 'yut-boost': 1 } : undefined);
    }
    assert.equal(room.players.every(player => player.pieces.length === 2), true);
    await denied(roomCommand('a', room, 'seat', { seat: 1, blocked: false }), ['failed-precondition']);
    const managed = await deployed.getYutManagement.run(request('teacher'));
    assert.equal(managed.rooms.length, 1);
    assert.equal(managed.rooms[0].players[0].name, '정규학생-a(1학년 1반)', 'teacher monitor uses the same canonical display format');
    assert.equal(managed.rooms[0].players[0].studentNumber, '7');
    assert.equal(managed.rooms[0].players[0].classLabel, '1학년 1반');
    assert.equal(Object.hasOwn(managed.rooms[0], 'enrollmentIds'), false);
    assert.deepEqual(managed.rooms[0].leadingUids, room.players.map(player => player.uid), 'new game has tied leaders');
    assert.equal(managed.rooms[0].standings.every(player => player.finishedPieces === 0 && player.totalPieces === 2), true);
    const monitorRoomRef = db.doc(`${base}/yut_rooms/${room.id}`);
    const beforeMonitor = (await monitorRoomRef.get()).data();
    const beforeMonitorSignal = await readSignal();
    await deployed.getYutManagement.run(request('teacher'));
    assert.deepEqual(await readSignal(), beforeMonitorSignal, 'management refresh remains read-only and cannot trigger itself');
    assert.deepEqual((await monitorRoomRef.get()).data(), beforeMonitor, 'monitor summary never changes gameplay, revision or clocks');
    await verifySpectatorRules(monitorRoomRef);
    await denied(deployed.getYutManagement.run(request('a')));
    await db.doc(`users/${uid('staff')}`).update({ teacherPortalEnabled: true });
    await denied(roomCommand('staff', room, 'close'));
    assert.equal((await deployed.getYutManagement.run(request('staff'))).rooms.length, 1);
    await denied(roomCommand('b', room, 'throw'), ['failed-precondition']);
    await denied(roomCommand('outsider', room, 'emote', { kind: 'hello' }));
    await denied(roomCommand('b', room, 'emote', { kind: 'free text' }), ['invalid-argument']);
    await denied(roomCommand('b', room, 'emote', { kind: 'hello', text: 'arbitrary chat' }), ['invalid-argument']);
    const emoteRequest = request('b', { action: 'emote', requestKey: key(), roomId: room.id, kind: 'hello' });
    const beforeEmote = room;
    const emote = (await deployed.commandYutRoom.run(emoteRequest)).room;
    assert.equal(emote.revision, beforeEmote.revision);
    assert.equal(emote.syncRevision, beforeEmote.syncRevision + 1);
    assert.equal(emote.turnDeadlineMs, beforeEmote.turnDeadlineMs);
    assert.deepEqual(emote.lastEvent, beforeEmote.lastEvent);
    assert.deepEqual(emote.players, beforeEmote.players);
    assert.deepEqual(emote.emotes[uid('b')], { id: emoteRequest.data.requestKey, uid: uid('b'), kind: 'hello', atMs: emote.emotes[uid('b')].atMs });
    const emoteRetry = await deployed.commandYutRoom.run(request('b', { ...emoteRequest.data, expectedRevision: 0 }));
    assert.deepEqual(emoteRetry.room.emotes, emote.emotes, 'idempotent retry never restarts display time');
    assert.equal(emoteRetry.room.syncRevision, emote.syncRevision);
    await denied(deployed.commandYutRoom.run(request('b', { ...emoteRequest.data, kind: 'nice' })), ['already-exists']);
    await denied(roomCommand('b', room, 'emote', { kind: 'nice' }), ['resource-exhausted']);
    room = emote;
    await db.doc(`${base}/yut_players/${uid('a')}`).update({ lastCommandAtMs: 0 });
    {
      const timingRef = db.doc(`${base}/yut_rooms/delivery-fixture`);
      const playerRef = db.doc(`${base}/yut_players/${uid('a')}`);
      const originalPlayer = (await playerRef.get()).data();
      const nominalDeadline = Date.now();
      const timingSource = (await monitorRoomRef.get()).data();
      await timingRef.set({ ...timingSource, id: timingRef.id, phaseStartsAtMs: nominalDeadline - 5000,
        turnInputDeadlineMs: nominalDeadline, turnDeadlineMs: nominalDeadline + 3000 });
      const commandData = { roomId: timingRef.id, expectedRevision: timingSource.revision };
      const throwRequest = request('a', { action: 'throw', ...commandData, requestKey: key() });
      const budget = {};
      const measure = async (label, work, writes) => {
        identityReads.length = 0; identityWrites.length = 0;
        const result = await work();
        budget[label] = { reads: identityReads.length, writes: identityWrites.length };
        assert.deepEqual(budget[label], { reads: 10, writes });
        return result;
      };
      turnClock = () => nominalDeadline + 1000;
      await measure('earlySkip', () => denied(countedHandlers.commandYutRoom(request('b', { action: 'skip', ...commandData, requestKey: key() })), ['failed-precondition']), 0);
      let clockReads = 0;
      turnClock = () => ++clockReads === 1 ? nominalDeadline + 1000 : nominalDeadline + 4500;
      const result = await measure('delayedThrow', () => countedHandlers.commandYutRoom(throwRequest), 3);
      assert.equal(result.room.revision, timingSource.revision + 1, 'an input received within grace survives slow authority checks');
      assert.equal(result.room.lastEvent.atMs, nominalDeadline + 4500, 'the next phase starts from processing time');
      const replay = await measure('replay', () => countedHandlers.commandYutRoom(throwRequest), 0);
      assert.deepEqual(replay.room.pendingThrow, result.room.pendingThrow);
      await measure('staleSkip', () => denied(countedHandlers.commandYutRoom(request('b', { action: 'skip', ...commandData, requestKey: key() })), ['aborted']), 0);
      turnClock = Date.now;
      for (const action of ['leave', 'create']) {
        // Replaced enrollment on a create implicitly leaves the previous room.
        // In both cases the other three players continue with a fresh clock.
        const enrollmentIds = { ...timingSource.enrollmentIds };
        if (action === 'create') enrollmentIds[uid('a')] = 'replaced-enrollment';
        await timingRef.set({ ...timingSource, id: timingRef.id, enrollmentIds, turnUid: uid('a'),
          turnInputDeadlineMs: nominalDeadline - 1000, turnDeadlineMs: nominalDeadline + 2000 });
        await playerRef.set({ ...originalPlayer, roomId: timingRef.id, lastCommandAtMs: 0 });
        const change = await deployed.commandYutRoom.run(request('a', {
          action, requestKey: key(), ...(action === 'leave' ? commandData : { visibility: 'private' }),
        }));
        const remaining = (await timingRef.get()).data();
        assert.equal(remaining.status, 'playing');
        assert.equal(remaining.participantUids.length, 3);
        assert.notEqual(remaining.turnUid, uid('a'));
        assert.equal(remaining.turnInputDeadlineMs, remaining.phaseStartsAtMs + remaining.throwSeconds * 1000);
        assert.equal(remaining.turnDeadlineMs - remaining.turnInputDeadlineMs, 3000);
        if (change.room) {
          await db.doc(`${base}/yut_rooms/${change.room.id}`).delete();
          await db.doc(`${base}/yut_codes/${change.room.code}`).delete();
        }
      }
      await timingRef.delete(); await playerRef.set(originalPlayer);
      console.log('YUT_TURN_DOCUMENT_BUDGET excluding shared session guard: ' + JSON.stringify(budget));
    }
    await denied(roomCommand('a', room, 'throw', { power: 1.1 }), ['invalid-argument']);
    const throwRequest = request('a', { action: 'throw', requestKey: key(), roomId: room.id, expectedRevision: room.revision, value: 5, power: .8 });
    const throws = await Promise.all([
      deployed.commandYutRoom.run(throwRequest), deployed.commandYutRoom.run(throwRequest),
      deployed.commandYutRoom.run(request('a', { action: 'emote', requestKey: key(), roomId: room.id, expectedRevision: 0, kind: 'wow' })),
      deployed.commandYutRoom.run(request('c', { action: 'emote', requestKey: key(), roomId: room.id, kind: 'angry' })),
    ]);
    assert.deepEqual(throws[0].room.pendingThrow, throws[1].room.pendingThrow);
    assert.equal(throws[0].room.revision, room.revision + 1);
    const afterRace = (await deployed.getYutLobby.run(request('a'))).room;
    assert.equal(afterRace.revision, room.revision + 1, 'emotes never conflict with gameplay CAS');
    assert.equal(afterRace.syncRevision, room.syncRevision + 3);
    assert.equal(afterRace.emotes[uid('a')].kind, 'wow');
    assert.equal(afterRace.emotes[uid('c')].kind, 'angry');
    assert.equal(afterRace.players[0].lastThrow.power, .8);
    assert.equal(afterRace.players[0].lastThrow.value, afterRace.pendingThrow.value);
    const aLastThrow = afterRace.players[0].lastThrow;
    assert.equal(Object.keys(afterRace.emotes).length, 3, 'concurrent emotes preserve all participants');
    room = afterRace;
    await denied(roomCommand('a', room, 'move', { pieceId: '1', route: 'a' }), ['failed-precondition']);
    await denied(roomCommand('b', room, 'skip'), ['failed-precondition']);
    await db.doc(`${base}/yut_players/${uid('a')}`).update({ lastCommandAtMs: 0 });
    const moves = await Promise.allSettled([1, 2].map(() => deployed.commandYutRoom.run(request('a', { action: 'move', requestKey: key(), roomId: room.id, expectedRevision: room.revision, pieceId: '1', route: 'outer' }))));
    assert.equal(moves.filter((result) => result.status === 'fulfilled').length, 1);
    room = moves.find((result) => result.status === 'fulfilled').value.room;
    assert.deepEqual(room.players[0].lastThrow, aLastThrow, 'moving preserves the player last throw');
    assert.equal((await deployed.getYutLobby.run(request('b'))).room.revision, room.revision);
    const path = `${base}/yut_rooms/${room.id}`;
    // Synthetic persisted positions exercise the actual session/authority/CAS
    // command wrapper; clients still cannot write positions or grouping fields.
    const stackPlayers = room.players.map(player => ({ ...player, pieces: player.pieces.map((piece, index) => ({ id: piece.id, node: player.uid === uid('a') ? (index ? 'o5' : 'o4') : 'home', lane: 'outer' })) }));
    await db.doc(path).update({ players: stackPlayers, turnUid: uid('a'), phase: 'move', phaseStartsAtMs: 0, turnDeadlineMs: Date.now() + 60000, pendingThrow: { value: 1, label: '도', sticks: [true, false, false, false] } });
    room = (await db.doc(path).get()).data();
    await denied(roomCommand('a', room, 'move', { pieceId: '1', route: 'outer', stack: 'yes' }), ['invalid-argument']);
    await denied(roomCommand('outsider', room, 'move', { pieceId: '1', route: 'outer', stack: true }));
    await denied(roomCommand('b', room, 'move', { pieceId: '1', route: 'outer', stack: true }), ['failed-precondition']);
    await db.doc(`${base}/yut_players/${uid('a')}`).update({ lastCommandAtMs: 0 });
    const stackRequest = request('a', { action: 'move', requestKey: key(), roomId: room.id, expectedRevision: room.revision, pieceId: '1', route: 'outer', stack: true });
    const stackRetries = await Promise.all([deployed.commandYutRoom.run(stackRequest), deployed.commandYutRoom.run(stackRequest)]);
    assert.equal(stackRetries[0].room.revision, room.revision + 1);
    assert.deepEqual(stackRetries[0].room.players, stackRetries[1].room.players);
    assert.ok(stackRetries[0].room.players[0].pieces[0].stackId);
    assert.equal(stackRetries[0].room.players[0].pieces[0].stackId, stackRetries[0].room.players[0].pieces[1].stackId);
    assert.equal(stackRetries[0].room.lastEvent.move.stacked, true);
    await denied(deployed.commandYutRoom.run(request('a', { ...stackRequest.data, stack: false })), ['already-exists']);
    room = stackRetries[0].room;
    await db.doc(path).update({ players: stackPlayers, turnUid: uid('a'), phase: 'move', phaseStartsAtMs: 0, turnDeadlineMs: Date.now() + 60000, pendingThrow: { value: 1, label: '도', sticks: [true, false, false, false] } });
    room = (await roomCommand('a', room, 'move', { pieceId: '1', route: 'outer' })).room;
    assert.equal(room.players[0].pieces.every(piece => !piece.stackId), true, 'omitting stack never merges new-version pieces');
    assert.equal(room.lastEvent.move.stacked, false);
    assert.deepEqual(room.lastEvent.move.movingPieceIds, ['1']);
    const publicationBeforeMalformed = (await db.doc(`${base}/weplay_games/joseon-yut`).get()).data();
    await db.doc(`${base}/weplay_games/joseon-yut`).update({ version: 'malformed' });
    assert.equal((await rest('a', path)).status, 403, 'malformed publication fails closed for existing rooms');
    await denied(deployed.getYutLobby.run(request('a')));
    await denied(deployed.getYutPublication.run(request('a')));
    await db.doc(`${base}/weplay_games/joseon-yut`).set(publicationBeforeMalformed);
    const competingSettings = await Promise.allSettled([true, false].map((enabled) => deployed.saveYutSettings.run(request('teacher', { enabled, expectedVersion: 1 }))));
    assert.equal(competingSettings.filter((result) => result.status === 'fulfilled').length, 1, 'publication CAS serializes simultaneous saves');
    const currentSettings = (await deployed.getYutManagement.run(request('teacher'))).settings;
    const closedSettings = await deployed.saveYutSettings.run(request('teacher', { enabled: false, expectedVersion: currentSettings.version }));
    await denied(deployed.getYutLobby.run(request('a')));
    await denied(deployed.getYutPublication.run(request('a')));
    await denied(deployed.commandYutRoom.run(creation));
    await denied(roomCommand('a', room, 'emote', { kind: 'hello' }));
    await denied(roomCommand('a', room, 'leave'));
    assert.equal((await rest('a', path)).status, 403, 'closed publication denies cached participant reads');
    assert.equal((await deployed.getYutLobby.run(request('teacher'))).enabled, false);
    assert.equal((await deployed.getYutPublication.run(request('teacher'))).enabled, false, 'teacher access stays independent of student publication');
    await deployed.saveYutSettings.run(request('teacher', { enabled: true, expectedVersion: closedSettings.settings.version }));
    assert.equal((await rest('a', path)).status, 200, 'member room read');
    assert.equal((await rest('outsider', path)).status, 403, 'nonparticipant read');
    assert.equal((await rest('teacher', path)).status, 200, 'teacher nonparticipant observation');
    assert.equal((await rest('a', `${base}/yut_rooms`)).status, 403, 'room enumeration');
    assert.equal((await rest('a', `${base}/yut_codes/${room.code}`)).status, 403, 'join code lookup');
    assert.equal((await rest('a', `${base}/weplay_games/joseon-yut`, { method: 'PATCH', body: JSON.stringify({ fields: { enabled: { booleanValue: true }, version: { integerValue: '99' } } }) })).status, 403, 'client publication write');
    assert.equal((await rest('a', path, { method: 'PATCH', body: JSON.stringify({ fields: { revision: { integerValue: '999' } } }) })).status, 403, 'client game mutation');
    assert.equal((await rest('a', path, { method: 'PATCH', body: JSON.stringify({ fields: { emotes: { stringValue: 'arbitrary text' } } }) })).status, 403, 'client emote mutation');
    const bSlot = 'slot_' + createHash('sha256').update(`2026-2\n${uid('b')}`).digest('hex').slice(0, 40);
    await db.doc(`semester_enrollment_slots/${bSlot}`).update({ activeEnrollmentId: 'replaced_enrollment' });
    // The room read rule no longer re-reads enrollment/slot/class (billed per update per listener, 2026-11-29);
    // the participant may still watch, while every server view and command below stays refused.
    assert.equal((await rest('b', path)).status, 200, 'replaced canonical slot: watching only, server views refuse');
    await denied(deployed.getYutLobby.run(request('b')));
    await denied(deployed.getYutPublication.run(request('b')));
    await db.doc(`semester_enrollment_slots/${bSlot}`).update({ activeEnrollmentId: 'enrollment_b' });
    await db.doc('semester_enrollments/enrollment_b').update({ classId: 'class_two' });
    assert.equal((await rest('b', path)).status, 200, 'active transfer to another class retains current match');
    assert.equal((await deployed.getYutLobby.run(request('b'))).room.id, room.id);
    await db.doc('semester_enrollments/enrollment_b').update({ enrollmentStatus: 'INACTIVE' });
    await denied(deployed.getYutPublication.run(request('b')));
    assert.equal((await rest('b', path)).status, 200, 'inactive participant enrollment: watching only, commands refuse');
    await denied(roomCommand('b', room, 'emote', { kind: 'thanks' }));
    await db.doc('semester_enrollments/enrollment_b').update({ enrollmentStatus: 'ACTIVE' });
    await db.doc('semester_classes/class_two').update({ readOnly: true });
    assert.equal((await rest('b', path)).status, 200, 'read-only own class: watching only, server views refuse');
    await denied(deployed.getYutLobby.run(request('b')));
    await denied(deployed.getYutPublication.run(request('b')));
    await db.doc('semester_classes/class_two').update({ readOnly: false });
    await db.doc('semester_enrollments/enrollment_b').update({ classId: 'class_one' });
    await db.doc(sessionPath('b')).update({ status: 'revoked' });
    await denied(deployed.getYutLobby.run(request('b')), ['unauthenticated']);
    await denied(deployed.getYutPublication.run(request('b')), ['unauthenticated']);
    assert.equal((await rest('b', path)).status, 403, 'revoked session read');
    await db.doc(sessionPath('b')).update({ status: 'active' });
    await db.doc('site_settings/student_maintenance').set({ enabled: true, blockedRoles: ['student'], bypassUids: [], title: '점검', message: '점검 중', startedAt: Timestamp.now(), updatedAt: Timestamp.now(), updatedBy: uid('teacher'), revision: 1 });
    await denied(deployed.getYutLobby.run(request('b')));
    await denied(deployed.getYutPublication.run(request('b')));
    assert.equal((await rest('b', path)).status, 403, 'maintenance read');
    await db.doc('site_settings/student_maintenance').delete();
    await db.doc(path).update({ turnDeadlineMs: Date.now() - 1 });
    room = (await roomCommand('b', room, 'skip')).room;
    assert.equal(room.phase, 'throw');
    await denied(roomCommand('a', room, 'throw', { expectedRevision: room.revision - 1 }), ['aborted']);
    await db.doc('site_settings/config').update({ semester: '1' });
    await denied(deployed.getYutLobby.run(request('b')), ['failed-precondition']);
    await denied(deployed.getYutPublication.run(request('b')), ['failed-precondition']);
    assert.equal((await rest('b', path)).status, 403, 'old semester read');
    await db.doc('site_settings/config').update({ semester: '2' });
    const closed = await roomCommand('teacher', room, 'close'); assert.equal(closed.room, null);
    await db.doc(`${base}/yut_players/${uid('a')}`).update({ lastEmoteAtMs: 0 });
    await denied(roomCommand('a', room, 'emote', { kind: 'gg' }), ['failed-precondition']);
    assert.equal((await deployed.getYutLobby.run(request('a'))).room, null);
    const fresh = await command('a', 'create'); assert.notEqual(fresh.room.id, room.id);
    const teacherRoom = await command('teacher', 'create', { classId: teacherLobby.classId });
    assert.equal(teacherRoom.room.classId, '', 'virtual legacy selector cannot bind a room to a class');
    assert.equal((await rest('teacher', `${base}/yut_rooms/${teacherRoom.room.id}`)).status, 200, 'teacher participant read');
    await command('b', 'join', { code: fresh.room.code });
    await db.doc('semester_enrollments/enrollment_b').update({ classId: 'class_two' });
    assert.equal((await deployed.getYutLobby.run(request('b'))).room.id, fresh.room.id);
    await denied(command('b', 'create'), ['failed-precondition']);
    await db.doc('semester_enrollments/replaced_enrollment').set({ ...(await db.doc('semester_enrollments/enrollment_b').get()).data() });
    await db.doc(`semester_enrollment_slots/${bSlot}`).update({ activeEnrollmentId: 'replaced_enrollment' });
    assert.equal((await deployed.getYutLobby.run(request('b'))).room, null, 'canonical enrollment replacement still revokes membership');
    const transferred = await command('b', 'create');
    assert.equal(transferred.room.classId, '');
    assert.equal((await db.doc(`${base}/yut_rooms/${fresh.room.id}`).get()).data().participantUids.includes(uid('b')), false);
    let staleRoster = (await command('c', 'join', { code: fresh.room.code })).room;
    staleRoster = (await roomCommand('c', staleRoster, 'ready', { ready: true })).room;
    await db.doc('semester_enrollments/enrollment_c').update({ enrollmentStatus: 'INACTIVE' });
    await denied(roomCommand('a', staleRoster, 'start'), ['failed-precondition']);
    await db.doc('semester_enrollments/enrollment_c').update({ enrollmentStatus: 'ACTIVE', classId: 'class_two' });
    await db.doc(`users/${uid('c')}`).update({ registrationApprovalStatus: null });
    await denied(roomCommand('a', staleRoster, 'start'), ['failed-precondition']);
    await db.doc(`users/${uid('c')}`).update({ registrationApprovalStatus: 'APPROVED', role: 'staff', teacherPortalEnabled: false });
    await denied(roomCommand('a', staleRoster, 'start'), ['failed-precondition']);
    await db.doc(`users/${uid('c')}`).update({ role: 'student' });
    const started = (await roomCommand('a', staleRoster, 'start')).room;
    assert.equal(started.status, 'playing');
    await roomCommand('teacher', started, 'close');
    assert.equal((await deployed.getYutLobby.run(request('teacher'))).room.id, teacherRoom.room.id, 'closing another room preserves own active room');
    const beforeCloseSettings = (await deployed.getYutManagement.run(request('teacher'))).settings;
    await deployed.saveYutSettings.run(request('teacher', { enabled: false, expectedVersion: beforeCloseSettings.version }));
    assert.equal((await rest('teacher', `${base}/yut_rooms/${teacherRoom.room.id}`)).status, 200, 'teacher participant read remains available while unpublished');
    assert.equal((await deployed.getYutManagement.run(request('teacher'))).rooms.some((entry) => entry.id === started.id), false, 'closed rooms excluded from monitoring');
    const completedRoomBatch = db.batch();
    for (let index = 0; index < 205; index += 1) completedRoomBatch.set(db.doc(`${base}/yut_rooms/finished-fixture-${index}`), {
      ...teacherRoom.room, id: `finished-fixture-${index}`, status: 'finished', expiresAtMs: Date.now() + 86400000 + index, players: [],
    });
    await completedRoomBatch.commit();
    const throughFinished = await deployed.getYutManagement.run(request('teacher'));
    assert.equal(throughFinished.rooms.some((entry) => entry.id === teacherRoom.room.id), true, 'newer 205 finished rooms cannot hide an older active room');
    assert.equal(throughFinished.truncated, false, 'completed rooms do not consume the active room scan limit');
    const roomLimitBatch = db.batch();
    for (let index = 0; index < 205; index += 1) roomLimitBatch.set(db.doc(`${base}/yut_rooms/limit-fixture-${index}`), {
      ...teacherRoom.room, id: `limit-fixture-${index}`, expiresAtMs: Date.now() + 120000 + index, players: [],
    });
    await roomLimitBatch.commit();
    const bounded = await deployed.getYutManagement.run(request('teacher'));
    assert.equal(bounded.rooms.length, 100);
    assert.equal(bounded.truncated, true, 'monitor uses a bounded projection with an explicit truncation flag');
    let modeSettings = (await deployed.getYutManagement.run(request('teacher'))).settings;
    const saveModes = async (patch) => {
      modeSettings = (await deployed.saveYutSettings.run(request('teacher', { enabled: true, expectedVersion: modeSettings.version, ...patch }))).settings;
      return modeSettings;
    };
    await denied(deployed.saveYutSettings.run(request('teacher', { enabled: true, expectedVersion: modeSettings.version, throwSeconds: 2 })), ['invalid-argument']);
    await denied(deployed.saveYutSettings.run(request('teacher', { enabled: true, expectedVersion: modeSettings.version, defaultPlayerCount: 5 })), ['invalid-argument']);
    await saveModes({ allowSolo: true, allowMultiplayer: true, allowPrivateRooms: true, defaultPlayerCount: 3, throwSeconds: 5, moveSeconds: 25 });
    assert.equal((await deployed.getYutLobby.run(request('qa'))).privatePlaysRemaining, 5);
    for (let round = 1; round <= 5; round += 1) {
      let privateRoom = (await command('qa', 'create', { visibility: 'private', maxPlayers: 2 })).room;
      assert.equal(privateRoom.pieceCount, 2); assert.equal(privateRoom.players[0].pieces.length, 2);
      assert.equal(privateRoom.maxPlayers, 2);
      privateRoom = (await command('qb', 'join', { code: privateRoom.code })).room;
      const rejoined = await command('qb', 'join', { code: privateRoom.code });
      assert.equal(rejoined.room.id, privateRoom.id);
      assert.equal((await deployed.getYutLobby.run(request('qb'))).privatePlaysRemaining, 6 - round, 'waiting rejoin never spends a private play');
      privateRoom = (await roomCommand('qb', privateRoom, 'ready', { ready: true })).room;
      const startKey = key();
      privateRoom = (await roomCommand('qa', privateRoom, 'start', { requestKey: startKey })).room;
      assert.equal(privateRoom.turnInputDeadlineMs - privateRoom.phaseStartsAtMs, 5000);
      assert.equal(privateRoom.turnDeadlineMs - privateRoom.turnInputDeadlineMs, 3000);
      assert.equal(privateRoom.phaseStartsAtMs - privateRoom.lastEvent.atMs, 1200);
      const startRetry = await deployed.commandYutRoom.run(request('qa', { action: 'start', requestKey: startKey, roomId: privateRoom.id, expectedRevision: privateRoom.revision - 1 }));
      assert.equal(startRetry.room.id, privateRoom.id);
      assert.equal((await deployed.getYutLobby.run(request('qa'))).privatePlaysRemaining, 5 - round);
      assert.equal((await deployed.getYutLobby.run(request('qb'))).privatePlaysRemaining, 5 - round, 'every student is charged exactly once at start');
      await roomCommand('teacher', privateRoom, 'close');
    }
    await denied(command('qa', 'create', { visibility: 'private' }));
    let quotaRoom = (await command('qc', 'create', { visibility: 'private', maxPlayers: 2 })).room;
    await denied(command('qa', 'join', { code: quotaRoom.code }), ['resource-exhausted']);
    const quotaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
    await db.doc(`${base}/yut_players/${uid('qa')}`).update({ privatePlayDay: quotaDay, privatePlayCount: 4 });
    quotaRoom = (await command('qa', 'join', { code: quotaRoom.code })).room;
    quotaRoom = (await roomCommand('qa', quotaRoom, 'ready', { ready: true })).room;
    await db.doc(`${base}/yut_players/${uid('qa')}`).update({ privatePlayCount: 5 });
    await denied(roomCommand('qc', quotaRoom, 'start'), ['resource-exhausted']);
    assert.equal((await deployed.getYutLobby.run(request('qc'))).privatePlaysRemaining, 5, 'failed start spends no other participant quota');
    await roomCommand('teacher', quotaRoom, 'close');
    const yesterday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date(Date.now() - 86400000));
    await db.doc(`${base}/yut_players/${uid('qa')}`).update({ privatePlayDay: yesterday, privatePlayCount: 5 });
    assert.equal((await deployed.getYutLobby.run(request('qa'))).privatePlaysRemaining, 5, 'a new Korean date restores the daily allowance');
    const createYutHandlers = createTestYutHandlers;
    let boundaryTime = Date.parse(`${quotaDay}T14:59:59.999Z`);
    const boundaryHandlers = createYutHandlers({ db, now: () => boundaryTime });
    await db.doc(`${base}/yut_players/${uid('qa')}`).update({ privatePlayDay: quotaDay, privatePlayCount: 5 });
    assert.equal((await boundaryHandlers.getYutLobby(request('qa'))).privatePlaysRemaining, 0, 'quota remains spent one millisecond before Korean midnight');
    boundaryTime += 1;
    assert.equal((await boundaryHandlers.getYutLobby(request('qa'))).privatePlaysRemaining, 5, 'quota resets exactly at 15:00 UTC / Korean midnight');
    await db.doc(`${base}/yut_players/${uid('qa')}`).update({ privatePlayDay: yesterday, privatePlayCount: 5 });
    const hiddenRoom = (await command('qa', 'create', { visibility: 'private' })).room;
    assert.equal(hiddenRoom.maxPlayers, 3, 'teacher default capacity applies to omitted create option');
    const publicOne = (await command('p1', 'match', { maxPlayers: 2 })).room;
    assert.equal(publicOne.visibility, 'public'); assert.equal(publicOne.maxPlayers, 2); assert.notEqual(publicOne.id, hiddenRoom.id);
    const publicTwo = (await command('p2', 'match', { maxPlayers: 4 })).room;
    assert.equal(publicTwo.id, publicOne.id, 'a match joins any open public capacity before creating');
    const paired = await Promise.all(['p3', 'p4'].map((label) => command(label, 'match', { maxPlayers: 3 })));
    assert.equal(paired[0].room.id, paired[1].room.id, 'simultaneous empty-queue requests share one new public room');
    assert.notEqual(paired[0].room.id, publicOne.id, 'a full public room is excluded');
    assert.equal((await db.doc(`${base}/yut_rooms/${publicOne.id}`).get()).data().players.length, 2);
    const repeatMatch = await command('p1', 'match');
    assert.equal(repeatMatch.room.id, publicOne.id, 'existing public match reconnects without another room');
    const reconnectKey = key();
    const reconnected = await command('p3', 'match', { requestKey: reconnectKey });
    await roomCommand('p3', reconnected.room, 'leave');
    assert.equal((await command('p3', 'match', { requestKey: reconnectKey })).room, null, 'retrying an old reconnect after leaving cannot rejoin or create another room');
    assert.equal((await deployed.getYutLobby.run(request('p3'))).room, null);
    assert.equal((await rest('p1', `${base}/yut_matchmaking/queue`)).status, 403);
    await saveModes({ allowPrivateRooms: false });
    assert.equal((await rest('qa', `${base}/yut_rooms/${hiddenRoom.id}`)).status, 403, 'private-mode gate also blocks a cached subscription');
    assert.equal((await deployed.getYutLobby.run(request('qa'))).room, null);
    await denied(command('qb', 'join', { code: hiddenRoom.code }));
    assert.equal((await rest('p1', `${base}/yut_rooms/${publicOne.id}`)).status, 200, 'public rooms remain available');
    const afterPrivateClosed = (await command('qa', 'match')).room;
    assert.equal(afterPrivateClosed.visibility, 'public', 'a disabled private-mode pointer cannot prevent a public match');
    assert.equal((await db.doc(`${base}/yut_rooms/${hiddenRoom.id}`).get()).data().participantUids.includes(uid('qa')), false);
    await saveModes({ allowMultiplayer: false });
    assert.equal((await rest('p1', `${base}/yut_rooms/${publicOne.id}`)).status, 403);
    assert.equal((await deployed.getYutLobby.run(request('p1'))).settings.allowSolo, true);
    await denied(command('p1', 'match'));
    await roomCommand('p1', publicTwo, 'leave');
    assert.equal((await db.doc(`${base}/yut_rooms/${publicOne.id}`).get()).data().participantUids.includes(uid('p1')), false, 'leave still cleans up when multiplayer is disabled');
    await saveModes({ enabled: false });
    // Exercise a real completing command: finished games must leave the live
    // list even when nobody closes the room manually.
    let finishingRoom = (await command('admin', 'create', { visibility: 'public', maxPlayers: 2 })).room;
    finishingRoom = (await command('staff', 'join', { code: finishingRoom.code })).room;
    finishingRoom = (await roomCommand('staff', finishingRoom, 'ready', { ready: true })).room;
    finishingRoom = (await roomCommand('admin', finishingRoom, 'start')).room;
    assert.equal((await deployed.getYutManagement.run(request('teacher'))).rooms.some(entry => entry.id === finishingRoom.id), true);
    const nearFinishPlayers = finishingRoom.players.map(player => ({ ...player, pieces: player.pieces.map((piece, index) => ({ id: piece.id, node: player.uid === uid('admin') ? (index ? 'finish' : 'o19') : 'home', lane: 'outer' })) }));
    await db.doc(`${base}/yut_rooms/${finishingRoom.id}`).update({ players: nearFinishPlayers, turnUid: uid('admin'), phase: 'move', phaseStartsAtMs: 0, turnDeadlineMs: Date.now() + 60000, pendingThrow: { value: 1, label: '도', sticks: [true, false, false, false] } });
    finishingRoom = (await roomCommand('admin', finishingRoom, 'move', { pieceId: '1', route: 'outer' })).room;
    assert.equal(finishingRoom.status, 'finished');
    assert.equal((await deployed.getYutManagement.run(request('teacher'))).rooms.some(entry => entry.id === finishingRoom.id), false, 'completion signal reload excludes the finished room immediately');
    const probabilityRef = db.doc(`${base}/yut_rooms/probability-fixture`);
    const probabilitySource = (await db.doc(`${base}/yut_rooms/${finishingRoom.id}`).get()).data();
    const deterministic = createYutHandlers({ db, random: maximum => Math.floor(maximum * .91) });
    for (const previousValue of [1, 4, 5]) {
      const players = probabilitySource.players.map(player => ({ ...player, lastThrow: { value: previousValue, label: previousValue === 1 ? '도' : previousValue === 4 ? '윷' : '모', atMs: Date.now() - 1000 } }));
      await probabilityRef.set({ ...probabilitySource, id: probabilityRef.id, status: 'playing', turnUid: uid('admin'), phase: 'throw', phaseStartsAtMs: 0, turnDeadlineMs: Date.now() + 60000, players });
      await db.doc(`${base}/yut_players/${uid('admin')}`).update({ lastCommandAtMs: 0 });
      const probabilityRequest = request('admin', { action: 'throw', roomId: probabilityRef.id, expectedRevision: probabilitySource.revision, requestKey: key(), power: 1, previousValue: 1 });
      const result = await deterministic.commandYutRoom(probabilityRequest);
      assert.equal(result.room.pendingThrow.value, previousValue === 1 ? 4 : 3, 'server applies its own prior outcome, ignoring a forged client previous value');
      const replay = await deterministic.commandYutRoom(probabilityRequest);
      assert.deepEqual(replay.room.pendingThrow, result.room.pendingThrow, 'a replay cannot reroll after the probability state changes');
    }
    for (const [boost, draw] of [[4, .84], [5, .95]]) {
      const weighted = createYutHandlers({ db, random: maximum => Math.floor(maximum * draw) });
      const players = probabilitySource.players.map(player => ({ ...player, boostsUsed: 1, lastThrow: { value: 1, label: '도', atMs: Date.now() - 1000 } }));
      await probabilityRef.set({ ...probabilitySource, id: probabilityRef.id, status: 'playing', turnUid: uid('admin'), phase: 'throw', phaseStartsAtMs: 0, turnDeadlineMs: Date.now() + 60000, players });
      await db.doc(`${base}/yut_players/${uid('admin')}`).update({ lastCommandAtMs: 0 });
      const payload = { action: 'throw', roomId: probabilityRef.id, expectedRevision: probabilitySource.revision, requestKey: key(), power: 1, boost };
      await denied(weighted.commandYutRoom(request('admin', { ...payload, boost: [4, 5] })), ['invalid-argument']);
      const results = await Promise.all([1, 2].map(() => weighted.commandYutRoom(request('admin', payload))));
      for (const result of results) {
        assert.equal(result.room.pendingThrow.value, boost, 'server selects the boosted outcome for this draw');
        assert.equal(result.room.players.find(player => player.uid === uid('admin')).boostsUsed, 2, 'a replay consumes only one use');
      }
      await denied(weighted.commandYutRoom(request('admin', { ...payload, boost: boost === 4 ? 5 : 4 })), ['already-exists']);
      await probabilityRef.update({ phase: 'throw', phaseStartsAtMs: 0, turnDeadlineMs: Date.now() + 60000 });
      await db.doc(`${base}/yut_players/${uid('admin')}`).update({ lastCommandAtMs: 0 });
      await denied(weighted.commandYutRoom(request('admin', { ...payload, requestKey: key(), expectedRevision: results[0].room.revision, boostsUsed: 0 })), ['failed-precondition']);
      assert.equal((await probabilityRef.get()).data().revision, results[0].room.revision, 'a third attempt leaves the room unchanged');
    }
    const sameTime = Date.now();
    const sameTimeHandlers = createYutHandlers({ db, now: () => sameTime });
    await sameTimeHandlers.saveYutSettings(request('teacher', { enabled: false, expectedVersion: modeSettings.version }));
    const firstSameTimeSignal = await readSignal();
    await sameTimeHandlers.saveYutSettings(request('teacher', { enabled: false, expectedVersion: modeSettings.version + 1 }));
    const secondSameTimeSignal = await assertSignalChanged(firstSameTimeSignal, 'changes in one millisecond still produce distinct monitor events');
    assert.equal(firstSameTimeSignal.updatedAtMs, secondSameTimeSignal.updatedAtMs);
    console.log('PASS Yut publication/mode gates, settings CAS, bounded management, private live management signal lifecycle/same-ms uniqueness/read-only refresh and authorization fences, read-only teacher/staff/admin observation and unchanged active games, two-piece explicit stacks and idempotent move choices, phase timing, seats/emotes, KST private-start quota, idempotent reconnect, concurrent public matchmaking, canonical session/enrollment guards, Firestore privacy and revocation');
  } finally {
    // This emulator/project was checked before importing any Admin SDK code.
    await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
    await db.terminate();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
