// 용모파기 rooms against the Firestore emulator: the deployed command, the real
// rules, and whole games played through it. Demo project only.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const projectId = 'demo-westory-session-yongmo';
if (!/^(?:127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '') || (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== projectId)) {
  throw new Error('Yongmo integration tests only run on the dedicated local demo emulator.');
}
process.env.GCLOUD_PROJECT = projectId;
process.env.GOOGLE_CLOUD_PROJECT = projectId;
process.env.FIREBASE_CONFIG = JSON.stringify({ projectId });
process.env.WESTORY_SESSION_IDLE_MODE = 'ENFORCE';
process.env.WESTORY_APP_CHECK_MODE = 'DISABLED';
const deployed = require('../index');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const db = getFirestore(), base = 'years/2026/semesters/2';
const authTime = Math.floor(Date.now() / 1000) - 10;
const proof = { authorityGeneration: 'w1r2-2026-08-09', protocolVersion: 2, revision: 'a'.repeat(64) };
const uid = (label) => `yongmo-${label}`;
const email = (label) => (label === 'admin' ? 'westoria28@gmail.com' : `${label}@yongshin-ms.ms.kr`);
const request = (label, data = {}) => ({ auth: { uid: uid(label), token: { email: email(label), auth_time: authTime } }, data: { year: '2026', semester: '2', _session: proof, ...data } });
const command = (label, action, data = {}) => deployed.commandYongmoRoom.run(request(label, { action, ...data }));
const denied = (promise, codes = ['permission-denied']) => assert.rejects(promise, (error) => codes.includes(error.code));
const token = (label) => {
  const enc = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'none', typ: 'JWT' })}.${enc({ sub: uid(label), user_id: uid(label), email: email(label), email_verified: true, aud: projectId, iss: `https://securetoken.google.com/${projectId}`, iat: authTime, exp: authTime + 7200, auth_time: authTime, firebase: { sign_in_provider: 'google.com' } })}.`;
};
// A read as the signed-in browser makes it, through the security rules.
const rest = async (label, path) => (await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
  headers: { Authorization: `Bearer ${token(label)}` },
})).status;
const roomPath = (id) => `${base}/yongmo_rooms/${id}`;
const vault = async (id) => (await db.doc(`${roomPath(id)}/vault/game`).get()).data();
const seatDoc = async (id, label) => (await db.doc(`${roomPath(id)}/seats/${uid(label)}`).get()).data();
const publish = (enabled, revision) => db.doc(`${base}/yongmo_publication/yongmo-pagi`).set({ schemaVersion: 1, enabled, revision, updatedAt: Timestamp.now() });
const students = ['a', 'b', 'c', 'd', 'e', 'outsider'];

const seen = { plea: 0, botPlea: 0, jailed: 0, released: 0 };
/** Plays a started room to its end as its people, answering whatever each seat is asked. */
async function playOut(room, people) {
  for (let step = 0; step < 90; step += 1) {
    const state = await vault(room.id), G = state.game;
    const current = (await db.doc(roomPath(room.id)).get()).data();
    if (current.status === 'finished') return current;
    assert.equal(current.game.roles.length, 0, 'no role is public before the end');
    assert.equal(JSON.stringify(current).includes('"deck"'), false, 'the deck never leaves the vault');
    assert.equal(JSON.stringify(current.game).includes('"judges":{}'), false, 'nobody sees how the others lean before the verdict');
    const playing = people.filter((label) => current.participantUids.includes(uid(label)));
    const seatOf = (label) => current.seatOf[uid(label)];
    if (G.phase === 'plea') {
      seen.plea += 1;
      assert.equal(current.game.accused, G.accused);
      const accused = playing.find((label) => seatOf(label) === G.accused);
      const witness = playing.find((label) => seatOf(label) !== G.accused);
      await denied(command(witness, 'plead', { roomId: room.id, speech: { kind: 'pass' } }), ['invalid-argument']);
      // A verdict tapped before the judgment opens is a late tap: nothing happens.
      assert.equal((await command(witness, 'judge', { roomId: room.id, jail: true })).room.game.phase, 'plea');
      assert.deepEqual((await vault(room.id)).game.judges, {});
      if (accused) {
        await denied(command(accused, 'plead', { roomId: room.id, speech: { kind: 'claim', role: 'bandit' } }), ['invalid-argument']);
        const pleaded = (await command(accused, 'plead', { roomId: room.id, speech: { kind: 'claim', role: 'commoner' } })).room;
        // With only bots left to judge, the verdict follows in the same step.
        assert.notEqual(pleaded.game.phase, 'plea', 'a person\'s plea opens the judgment at once');
        assert.equal(pleaded.game.speeches.at(-1).plea, true);
      } else {
        // A bot has already answered; the table waits out the clock to read it.
        seen.botPlea += 1;
        assert.equal(current.game.pleaded, true);
        assert.equal(current.deadlineMs - current.updatedAtMs <= 10_000, true, 'a bot\'s plea is given a short clock');
        assert.equal((await command(witness, 'advance', { roomId: room.id, phase: 'plea', day: G.day })).room.game.phase, 'plea');
        await db.doc(roomPath(room.id)).update({ deadlineMs: Date.now() - 1 });
        await command(witness, 'advance', { roomId: room.id, phase: 'plea', day: G.day });
      }
    } else for (const label of playing) {
      const seat = seatOf(label);
      if (G.phase === 'draw') {
        const free = G.slots.findIndex((owner) => owner === -1);
        if (G.picks[seat] === -1 && free >= 0) await command(label, 'pick', { roomId: room.id, slot: (await vault(room.id)).game.slots.findIndex((owner) => owner === -1) });
      } else if (!G.alive[seat]) continue;
      else if (G.phase === 'night') {
        const mine = await seatDoc(room.id, label);
        await command(label, 'act', { roomId: room.id, target: mine.me.action ? mine.me.action.targets[0] : -1 });
      } else if (G.phase === 'talk') {
        const other = G.alive.findIndex((alive, index) => alive && index !== seat);
        await command(label, 'speak', { roomId: room.id, speech: step % 2 ? { kind: 'pass' } : { kind: 'suspect', target: other } });
      } else if (G.phase === 'vote') {
        // Everyone names the same seat, so most days someone has to answer.
        const named = G.alive.findIndex(Boolean);
        await command(label, 'vote', { roomId: room.id, target: named === seat ? -1 : named });
      } else if (seat === G.accused) {
        await denied(command(label, 'judge', { roomId: room.id, jail: false }), ['invalid-argument']);
      } else {
        await denied(command(label, 'judge', { roomId: room.id, jail: 'yes' }), ['invalid-argument']);
        await command(label, 'judge', { roomId: room.id, jail: step % 3 !== 0 });
        const mine = await seatDoc(room.id, label);
        if (mine.me.judge !== -1) assert.equal(mine.me.judge, step % 3 !== 0 ? 1 : 0, 'a seat is shown its own verdict only');
      }
    }
    const after = (await vault(room.id)).game;
    assert.notEqual(`${after.phase}/${after.day}`, `${G.phase}/${G.day}`, `the ${G.phase} of day ${G.day} ends once every person has answered`);
    if (G.phase === 'judge') {
      const record = after.history.find((day) => day.day === G.day);
      assert.equal(record.accused, G.accused);
      seen[record.voted === G.accused ? 'jailed' : 'released'] += 1;
      assert.equal(after.alive[G.accused], record.voted !== G.accused);
    }
  }
  throw new Error('the game did not end');
}

async function main() {
  assert.deepEqual(deployed.commandYongmoRoom.__endpoint.region, ['us-central1']);
  const seed = {
    'site_settings/config': { year: '2026', semester: '2' },
    'site_settings/student_maintenance': {
      enabled: false, blockedRoles: ['student'], bypassUids: Array.from({ length: 20 }, (_, i) => `maintenance-bypass-${i}`),
      title: '점검', message: '점검 중입니다.', startedAt: null, updatedAt: Timestamp.now(), updatedBy: 'test-admin', revision: 1,
    },
    'site_settings/semester_active': { semesterId: '2026-2', revision: 1 },
    'semester_manifests/2026-2': { semesterId: '2026-2', status: 'ACTIVE', revision: 1 },
    'semester_classes/class_one': { semesterId: '2026-2', status: 'ACTIVE', grade: '1', classNumber: '1', displayName: '1학년 1반' },
  };
  for (const label of [...students, 'teacher', 'admin', 'staff']) {
    const role = ['teacher', 'admin'].includes(label) ? 'teacher' : label === 'staff' ? 'staff' : 'student';
    seed[`users/${uid(label)}`] = { role, name: '테스트', registrationApprovalStatus: 'APPROVED' };
    seed[`application_sessions/${uid(label)}/sessions/${authTime}`] = { status: 'active', authTime, schemaVersion: 2, authorityGeneration: proof.authorityGeneration, protocolVersion: 2, sessionRevision: proof.revision, authorityModeAtOpen: 'ENFORCE', generalExpiresAt: Timestamp.fromMillis(Date.now() + 3600000) };
    if (role !== 'student') continue;
    const slotId = 'slot_' + createHash('sha256').update(`2026-2\n${uid(label)}`).digest('hex').slice(0, 40);
    seed[`semester_enrollment_slots/${slotId}`] = { studentUid: uid(label), semesterId: '2026-2', activeEnrollmentId: `enrollment_${label}`, status: 'ACTIVE' };
    seed[`semester_enrollments/enrollment_${label}`] = { studentUid: uid(label), semesterId: '2026-2', enrollmentStatus: 'ACTIVE', classId: 'class_one', studentName: `학생${label}` };
  }
  const batch = db.batch();
  for (const [path, data] of Object.entries(seed)) batch.set(db.doc(path), data);
  await batch.commit();

  // --- a new game is closed: students are refused everywhere, teachers may try it
  await denied(deployed.commandYongmoRoom.run({ data: request('a').data }), ['unauthenticated']);
  await denied(command('a', 'lobby'));
  await denied(command('a', 'create', { size: 6 }));
  await denied(command('staff', 'lobby'));
  assert.equal(await rest('a', `${base}/yongmo_publication/yongmo-pagi`), 404, 'a student may ask and learns only that nothing is published');
  assert.deepEqual((await command('teacher', 'lobby')).rooms, []);
  await denied(command('teacher', 'nonsense'), ['invalid-argument']);
  await publish(false, 1);
  await denied(command('a', 'lobby'));
  await publish(true, 2);
  assert.deepEqual((await command('a', 'lobby')).rooms, []);
  assert.equal(await rest('a', `${base}/yongmo_publication/yongmo-pagi`), 200);
  assert.equal(await rest('a', `${base}/yongmo_publication_audit/yongmo-pagi`), 403, 'the audit record is for teachers');
  await db.doc('site_settings/config').update({ studentMenuVisibility: { weplay: true, yongmo: false } });
  await denied(command('a', 'lobby'));
  assert.equal(await rest('a', `${base}/yongmo_publication/yongmo-pagi`), 403, 'a hidden menu also hides the publication');
  await db.doc('site_settings/config').set(seed['site_settings/config']);
  await db.doc(`users/${uid('staff')}`).update({ teacherPortalEnabled: true, staffPermissions: ['lesson_read'] });
  assert.deepEqual((await command('staff', 'rooms')).rooms, []);
  await denied(command('a', 'rooms'));

  // --- waiting room
  await denied(command('a', 'create', { size: 4 }), ['invalid-argument']);
  await denied(command('a', 'create', { size: 11 }), ['invalid-argument']);
  const created = (await command('a', 'create', { size: 6 })).room;
  assert.equal(created.status, 'waiting');
  assert.equal((await command('a', 'create', { size: 9 })).room.id, created.id, 'a repeated create returns the room already made');
  assert.deepEqual((await command('b', 'lobby')).rooms, [{ id: created.id, host: '학생a', count: 1, size: 6 }]);
  assert.equal(await rest('b', roomPath(created.id)), 403, 'a room is unreadable before joining');
  assert.equal(await rest('b', `${base}/yongmo_rooms`), 403, 'rooms cannot be listed by a browser');
  await denied(command('a', 'start', { roomId: created.id }), ['failed-precondition']);
  assert.equal((await command('b', 'join', { roomId: created.id })).room.members.length, 2);
  assert.equal((await command('b', 'join', { roomId: created.id })).room.members.length, 2, 'a repeated join changes nothing');
  await command('c', 'join', { roomId: created.id });
  assert.equal((await command('b', 'lobby')).room.id, created.id, 'the lobby returns the room this account is in');
  await denied(command('b', 'size', { roomId: created.id, size: 5 }));
  await denied(command('a', 'size', { roomId: created.id, size: 2 }), ['invalid-argument']);
  assert.equal((await command('a', 'size', { roomId: created.id, size: 5 })).room.size, 5);
  await denied(command('b', 'start', { roomId: created.id }));
  await denied(command('d', 'pick', { roomId: created.id, slot: 0 }));
  // The lobby names a room's id; that alone must not open the room's record.
  await denied(command('d', 'again', { roomId: created.id }));
  await denied(command('d', 'start', { roomId: created.id }));
  // Leaving a room one is not in changes nothing, so no account holds two seats.
  await command('b', 'leave', { roomId: 'some-other-room' });
  assert.equal((await command('b', 'lobby')).room.id, created.id, 'naming another room does not drop this one');
  assert.equal((await command('b', 'join', { roomId: created.id })).room.members.length, 3, 'nobody is seated twice');
  // A lost pointer is put back by joining again, still one seat.
  await db.doc(`${base}/yongmo_players/${uid('b')}`).delete();
  const rejoined = (await command('b', 'join', { roomId: created.id })).room;
  assert.deepEqual([rejoined.members.length, new Set(rejoined.participantUids).size], [3, 3]);
  assert.equal((await command('b', 'lobby')).room.id, created.id);
  const other = (await command('d', 'create', { size: 5 })).room;
  await denied(command('d', 'join', { roomId: created.id }), ['failed-precondition']);
  await command('d', 'leave', { roomId: other.id });
  assert.equal((await db.doc(roomPath(other.id)).get()).data().status, 'closed', 'a room everyone left is closed');
  assert.equal(await rest('d', roomPath(other.id)), 403);

  // --- the draw: 투전 strips, one each, nobody learns another's
  const started = (await command('a', 'start', { roomId: created.id })).room;
  assert.equal(started.status, 'playing');
  assert.equal(started.game.phase, 'draw');
  assert.equal(started.game.seats.length, 5);
  assert.equal(started.game.seats.filter((seat) => seat.bot).length, 2, 'empty seats are filled by bots');
  assert.equal((await command('a', 'start', { roomId: created.id })).room.round, started.round, 'a repeated start does not deal again');
  await denied(command('d', 'start', { roomId: created.id }));
  await denied(command('d', 'again', { roomId: created.id }));
  await denied(command('d', 'join', { roomId: created.id }), ['failed-precondition']);
  for (const label of ['a', 'b', 'c']) assert.equal(await rest(label, roomPath(created.id)), 200);
  assert.equal(await rest('a', `${roomPath(created.id)}/seats/${uid('a')}`), 200);
  assert.equal(await rest('a', `${roomPath(created.id)}/seats/${uid('b')}`), 403, "another person's seat is unreadable");
  assert.equal(await rest('a', `${roomPath(created.id)}/vault/game`), 403, 'the full game is unreadable');
  assert.equal(await rest('a', `${roomPath(created.id)}/seats`), 403);
  assert.equal(await rest('d', roomPath(created.id)), 403, 'an outsider cannot read a room');
  assert.equal(await rest('teacher', roomPath(created.id)), 403, 'a teacher who is not playing reads rooms through the command, not directly');
  assert.equal(await rest('a', `${base}/yongmo_players/${uid('a')}`), 403);
  assert.equal((await seatDoc(created.id, 'a')).me.role, '', 'no role before the draw ends');
  await command('a', 'pick', { roomId: created.id, slot: 0 });
  await denied(command('b', 'pick', { roomId: created.id, slot: 0 }), ['aborted']);
  await denied(command('b', 'pick', { roomId: created.id, slot: 9 }), ['invalid-argument']);
  const repeated = (await command('a', 'pick', { roomId: created.id, slot: 1 })).room;
  assert.equal(repeated.game.slots[1], -1, 'a second pick by the same seat is ignored');
  // The clock: nothing moves before the deadline, and one call moves it after.
  const beforeDeadline = (await command('c', 'advance', { roomId: created.id, phase: 'draw', day: 0 })).room;
  assert.equal(beforeDeadline.game.phase, 'draw');
  await db.doc(roomPath(created.id)).update({ deadlineMs: Date.now() - 1 });
  assert.equal((await command('c', 'advance', { roomId: created.id, phase: 'night', day: 1 })).room.game.phase, 'draw', 'a stale advance is ignored');
  const night = (await command('c', 'advance', { roomId: created.id, phase: 'draw', day: 0 })).room;
  assert.equal(night.game.phase, 'night', 'seats that did not draw in time are dealt a strip');
  assert.equal(night.deadlineMs > Date.now(), true);
  const dealt = (await vault(created.id)).game;
  for (const label of ['a', 'b', 'c']) {
    const mine = await seatDoc(created.id, label), seat = night.seatOf[uid(label)];
    assert.equal(mine.me.role, dealt.roles[seat], 'each seat is told its own role');
    assert.equal(mine.me.role === 'bandit' || mine.me.mates.length === 0, true, 'only bandits are told their partners');
  }
  const finished = await playOut(night, ['a', 'b', 'c']);
  assert.equal(finished.game.roles.length, 5, 'roles are shown when the game is over');
  assert.match(finished.game.winner, /^(village|bandits)$/);
  assert.equal(finished.deadlineMs, 0);
  await denied(command('b', 'again', { roomId: created.id }));
  const reopened = (await command('a', 'again', { roomId: created.id })).room;
  assert.equal(reopened.status, 'waiting');
  assert.equal((await db.doc(`${roomPath(created.id)}/vault/game`).get()).exists, false);

  // --- a second game: a seat left mid-game is played on by a bot; a teacher can close
  const second = (await command('a', 'start', { roomId: created.id })).room;
  assert.equal(second.round, started.round + 1);
  assert.equal((await seatDoc(created.id, 'b')).round, second.round);
  await command('b', 'leave', { roomId: created.id });
  const left = (await db.doc(roomPath(created.id)).get()).data();
  assert.equal(left.participantUids.includes(uid('b')), false);
  assert.equal((await vault(created.id)).game.seats[second.seatOf[uid('b')]].bot, true);
  assert.equal(await rest('b', roomPath(created.id)), 403, 'someone who left can no longer read the room');
  assert.equal((await command('b', 'lobby')).room, null);
  await denied(command('b', 'pick', { roomId: created.id, slot: 0 }));
  const monitor = (await command('teacher', 'rooms')).rooms;
  assert.deepEqual(monitor.map((room) => [room.id, room.status, room.members]), [[created.id, 'playing', ['학생a', '학생c']]]);
  assert.equal(JSON.stringify(monitor).includes('role'), false, 'the monitor shows no roles');
  // Closing the game to students stops their commands and their view at once.
  await publish(false, 3);
  await denied(command('a', 'pick', { roomId: created.id, slot: 0 }));
  assert.equal(await rest('a', roomPath(created.id)), 403);
  assert.equal(await rest('a', `${roomPath(created.id)}/seats/${uid('a')}`), 403);
  await publish(true, 4);
  assert.equal(await rest('a', roomPath(created.id)), 200);
  await denied(command('staff', 'close', { roomId: created.id }));
  await command('teacher', 'close', { roomId: created.id });
  assert.equal(await rest('a', roomPath(created.id)), 403, 'a closed room is unreadable');
  await denied(command('a', 'pick', { roomId: created.id, slot: 0 }), ['not-found']);
  assert.equal((await command('a', 'lobby')).room, null);

  // --- teachers play too, also while the game is closed to students
  await publish(false, 5);
  const preview = (await command('teacher', 'create', { size: 5 })).room;
  await command('admin', 'join', { roomId: preview.id });
  const previewStarted = (await command('teacher', 'start', { roomId: preview.id })).room;
  assert.equal(await rest('teacher', roomPath(preview.id)), 200);
  assert.equal(await rest('admin', `${roomPath(preview.id)}/seats/${uid('admin')}`), 200);
  await db.doc(roomPath(preview.id)).update({ deadlineMs: Date.now() - 1 });
  const previewNight = (await command('admin', 'advance', { roomId: preview.id, phase: 'draw', day: 0 })).room;
  assert.equal((await playOut({ ...previewStarted, ...previewNight }, ['teacher', 'admin'])).status, 'finished');
  await publish(true, 6);

  // --- rooms past their time are removed when the next one is made
  await db.doc(roomPath('stale-room')).set({ id: 'stale-room', status: 'closed', expiresAtMs: Date.now() - 60_000, participantUids: [], members: [] });
  await db.doc(`${roomPath('stale-room')}/vault/game`).set({ game: {} });
  await command('e', 'create', { size: 7 });
  assert.equal((await db.doc(roomPath('stale-room')).get()).exists, false);
  assert.equal((await db.doc(`${roomPath('stale-room')}/vault/game`).get()).exists, false);
  assert.equal(seen.plea > 0 && seen.jailed + seen.released > 0, true, `pleas and verdicts were played: ${JSON.stringify(seen)}`);
  console.log('용모파기 방 통합 검사 통과', JSON.stringify(seen));
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
