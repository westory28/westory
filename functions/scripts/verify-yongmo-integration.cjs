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
const { getFirestore, FieldValue, FieldPath, Timestamp } = require('firebase-admin/firestore');
const { weekAt } = require('../weplayRankingStore');
const { accountIdFor } = require('../studentWisWallet');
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
// The week's ranking record, as the server keeps it.
const rankingPath = () => `${base}/yongmo_rankings/${weekAt(Date.now()).id}`;
const ranked = async () => (await db.doc(rankingPath()).get()).data()?.players || {};
const publish = (enabled, revision) => db.doc(`${base}/yongmo_publication/yongmo-pagi`).set({ schemaVersion: 1, enabled, revision, updatedAt: Timestamp.now() });
const students = ['a', 'b', 'c', 'd', 'e', 'outsider'];
// WIS, as the school's wallet keeps it: every student starts with 100.
const accountPath = (label) => `semester_wis_accounts/${accountIdFor('2026-2', uid(label))}`;
const balance = async (label) => (await db.doc(accountPath(label)).get()).data().balance;
const balances = (labels) => Promise.all(labels.map(balance));
const ledgerCount = async () => (await db.collection('semester_wis_ledger').get()).size;
const payout = async (id) => (await db.doc(`${base}/yongmo_payouts/${id}`).get()).data();
const receipt = async (id) => (await db.doc(`${base}/point_transactions/${id}`).get()).data();
const side = (role) => (['bandit', 'mole'].includes(role) ? 'bandits' : 'village');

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
    assert.equal(/"ballots"|"judges"/.test(JSON.stringify(current.game)), false, 'nobody sees who named or judged whom, only the counts');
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
        // The accused may write a few lines of their own for the whole table; nobody else may.
        assert.equal((await command(witness, 'line', { roomId: room.id, text: '나도 한마디' })).lined, undefined, 'only the accused writes during the plea');
        for (let count = 1; count <= 4; count += 1) {
          const answer = await command(accused, 'line', { roomId: room.id, text: `  ${count}번째\n말  ` });
          assert.deepEqual([answer.lined, answer.room.game.phase], [true, 'plea'], 'writing does not end the plea');
          assert.deepEqual(answer.room.game.lines.at(-1), { day: G.day, seat: G.accused, text: `${count}번째 말` }, 'each line reaches the room record');
        }
        await denied(command(accused, 'line', { roomId: room.id, text: ' ​ ' }), ['invalid-argument']);
        await denied(command(accused, 'line', { roomId: room.id, text: '하나 더' }), ['resource-exhausted']);
        await denied(command(accused, 'plead', { roomId: room.id, speech: { kind: 'claim', role: 'bandit' } }), ['invalid-argument']);
        const pleaded = (await command(accused, 'plead', { roomId: room.id, speech: { kind: 'claim', role: 'commoner' } })).room;
        // With only bots left to judge, the verdict follows in the same step.
        assert.notEqual(pleaded.game.phase, 'plea', 'a person\'s plea opens the judgment at once');
        assert.equal(pleaded.game.speeches.at(-1).plea, true);
        assert.equal((await command(accused, 'line', { roomId: room.id, text: '늦은 말' })).lined, undefined, 'the plea made, no more lines');
      } else {
        // A bot has already answered; the table waits out the clock to read it.
        seen.botPlea += 1;
        assert.equal(current.game.pleaded, true);
        assert.equal(current.deadlineMs - current.updatedAtMs <= 10_000, true, 'a bot\'s plea is given a short clock');
        assert.equal((await command(witness, 'advance', { roomId: room.id, phase: 'plea', day: G.day })).room.game.phase, 'plea');
        await db.doc(roomPath(room.id)).update({ deadlineMs: Date.now() - 1 });
        await command(witness, 'advance', { roomId: room.id, phase: 'plea', day: G.day });
      }
    // The accused is tried first: once the others have judged, the judgment is already over.
    } else for (const label of [...playing.filter((label) => seatOf(label) === G.accused), ...playing.filter((label) => seatOf(label) !== G.accused)]) {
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
    if (G.phase === 'night' && playing.length) {
      // Everyone has chosen, yet the night runs its full time; only the deadline brings morning.
      assert.equal((await vault(room.id)).game.phase, 'night', 'a night never ends early');
      assert.equal((await command(playing[0], 'advance', { roomId: room.id, phase: 'night', day: G.day })).room.game.phase, 'night');
      await db.doc(roomPath(room.id)).update({ deadlineMs: Date.now() - 1 });
      await command(playing[0], 'advance', { roomId: room.id, phase: 'night', day: G.day });
    }
    const after = (await vault(room.id)).game;
    assert.notEqual(`${after.phase}/${after.day}`, `${G.phase}/${G.day}`, `the ${G.phase} of day ${G.day} ends once every person has answered`);
    if (G.phase === 'vote') {
      const { tally } = after.history.find((day) => day.day === G.day);
      assert.equal(Object.values(tally.votes).reduce((sum, value) => sum + value, 0) + tally.abstain, G.alive.filter(Boolean).length, 'every living seat is counted once, as a number');
    }
    if (G.phase === 'judge') {
      const record = after.history.find((day) => day.day === G.day);
      assert.equal(record.verdict.jail + record.verdict.free, G.alive.filter(Boolean).length - 1, 'everyone but the accused is counted once, as a number');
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
    'semester_classes/class_one': { classId: 'class_one', semesterId: '2026-2', status: 'ACTIVE', grade: '1', classNumber: '1', displayName: '1학년 1반' },
    'semester_wis_economies/2026-2': { semesterId: '2026-2', status: 'ACTIVE_OPEN', revision: 1, ledgerEntryCount: 0 },
  };
  for (const label of [...students, 'teacher', 'admin', 'staff']) {
    const role = ['teacher', 'admin'].includes(label) ? 'teacher' : label === 'staff' ? 'staff' : 'student';
    seed[`users/${uid(label)}`] = { role, name: '테스트', registrationApprovalStatus: 'APPROVED' };
    seed[`application_sessions/${uid(label)}/sessions/${authTime}`] = { status: 'active', authTime, schemaVersion: 2, authorityGeneration: proof.authorityGeneration, protocolVersion: 2, sessionRevision: proof.revision, authorityModeAtOpen: 'ENFORCE', generalExpiresAt: Timestamp.fromMillis(Date.now() + 3600000) };
    if (role !== 'student') continue;
    const slotId = 'slot_' + createHash('sha256').update(`2026-2\n${uid(label)}`).digest('hex').slice(0, 40);
    seed[`semester_enrollment_slots/${slotId}`] = { studentUid: uid(label), semesterId: '2026-2', activeEnrollmentId: `enrollment_${label}`, status: 'ACTIVE' };
    seed[`semester_enrollments/enrollment_${label}`] = { enrollmentId: `enrollment_${label}`, studentUid: uid(label), semesterId: '2026-2', enrollmentStatus: 'ACTIVE', classId: 'class_one', studentName: `학생${label}`,
      studentNumber: String(students.indexOf(label) + 1) };
    seed[`student_identities/${uid(label)}`] = { studentUid: uid(label), accountStatus: 'ACTIVE' };
    seed[accountPath(label)] = { schemaVersion: 1, policyVersion: 'w7-v1', accountId: accountIdFor('2026-2', uid(label)), semesterId: '2026-2', studentUid: uid(label),
      classId: 'class_one', enrollmentId: `enrollment_${label}`, status: 'ACTIVE', revision: 1, balance: 100, earnedTotal: 0, rankEarnedTotal: 0, spentTotal: 0, adjustedTotal: 0, recentLedgerEntries: [] };
  }
  const batch = db.batch();
  for (const [path, data] of Object.entries(seed)) batch.set(db.doc(path), data);
  await batch.commit();

  // --- a new game is closed: students are refused everywhere, teachers may try it
  await denied(deployed.commandYongmoRoom.run({ data: request('a').data }), ['unauthenticated']);
  await denied(command('a', 'lobby'));
  await denied(command('a', 'create', { size: 5 }));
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
  for (const size of [6, 7, 8, 10]) await denied(command('a', 'create', { size }), ['invalid-argument']);
  const created = (await command('a', 'create', { size: 9 })).room;
  assert.equal(created.status, 'waiting');
  assert.equal((await command('a', 'create', { size: 12 })).room.id, created.id, 'a repeated create returns the room already made');
  assert.deepEqual((await command('b', 'lobby')).rooms, [{ id: created.id, host: '학생a', count: 1, size: 9 }]);
  assert.equal(await rest('b', roomPath(created.id)), 403, 'a room is unreadable before joining');
  assert.equal(await rest('b', `${base}/yongmo_rooms`), 403, 'rooms cannot be listed by a browser');
  await denied(command('a', 'start', { roomId: created.id }), ['failed-precondition']);
  assert.equal((await command('b', 'join', { roomId: created.id })).room.members.length, 2);
  assert.equal((await command('b', 'join', { roomId: created.id })).room.members.length, 2, 'a repeated join changes nothing');
  await command('c', 'join', { roomId: created.id });
  assert.equal((await command('b', 'lobby')).room.id, created.id, 'the lobby returns the room this account is in');
  await denied(command('b', 'size', { roomId: created.id, size: 5 }));
  await denied(command('a', 'size', { roomId: created.id, size: 2 }), ['invalid-argument']);
  await denied(command('a', 'size', { roomId: created.id, size: 6 }), ['invalid-argument']);
  assert.equal((await command('a', 'size', { roomId: created.id, size: 12 })).room.size, 12);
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
  await denied(command('b', 'pick', { roomId: created.id, slot: 9 }), ['invalid-argument']);
  // The screen shows a tapped strip as drawn at once, so one drawn a moment
  // before is swapped for a free strip rather than refused.
  const swapped = (await command('b', 'pick', { roomId: created.id, slot: 0 })).room;
  const seatA = swapped.seatOf[uid('a')], seatB = swapped.seatOf[uid('b')];
  assert.equal(swapped.game.slots[0], seatA, 'a strip stays with whoever drew it first');
  assert.equal(swapped.game.slots.filter((owner) => owner === seatB).length, 1, 'the later tap is dealt one free strip');
  const repeated = (await command('a', 'pick', { roomId: created.id, slot: swapped.game.slots.indexOf(-1) })).room;
  assert.deepEqual([repeated.game.slots[0], repeated.game.slots.filter((owner) => owner === seatA).length], [seatA, 1],
    'a second pick by the same seat is ignored');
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
  // The end of a room game is counted in the week's ranking: a game each, a win for the winning side.
  const firstCount = await ranked();
  assert.deepEqual(Object.keys(firstCount).sort(), ['a', 'b', 'c'].map(uid).sort(), 'only the students at the table are counted');
  for (const [index, label] of ['a', 'b', 'c'].entries()) {
    const role = finished.game.roles[finished.seatOf[uid(label)]];
    assert.deepEqual(firstCount[uid(label)], { label: `${index + 1}번 학생${label}`, classId: 'class_one', classLabel: '1학년 1반', games: 1,
      wins: (['bandit', 'mole'].includes(role) ? 'bandits' : 'village') === finished.game.winner ? 1 : 0, atMs: firstCount[uid(label)].atMs });
  }
  assert.equal(await rest('a', rankingPath()), 403, 'the ranking record is read through the command only');
  // The winners are paid 100 WIS each (the amount until a teacher sets one) by the call that ended the game.
  const firstWon = ['a', 'b', 'c'].filter((label) => side(finished.game.roles[finished.seatOf[uid(label)]]) === finished.game.winner);
  assert.deepEqual(await balances(['a', 'b', 'c']), ['a', 'b', 'c'].map((label) => (firstWon.includes(label) ? 200 : 100)), `the winners ${firstWon} are paid once`);
  for (const label of ['a', 'b', 'c']) assert.equal((await seatDoc(created.id, label)).prize, firstWon.includes(label) ? 100 : undefined, 'each winner is told the prize, nobody else');
  assert.equal(await ledgerCount(), firstWon.length);
  const firstOrder = await payout(`win_${created.id}_${started.round}`);
  if (firstWon.length) {
    assert.deepEqual([firstOrder.status, firstOrder.paid, firstOrder.skipped, 'dueAtMs' in firstOrder], ['paid', firstWon.length, 0, false]);
    const paid = await receipt(`weplay_reward_yongmo_${created.id}_${started.round}_${uid(firstWon[0])}`);
    assert.deepEqual([paid.uid, paid.delta, paid.activityType, paid.sourceLabel, paid.createdBy, paid.canonical], [uid(firstWon[0]), 100, 'weplay_reward', '용모파기 방 대전 승리', 'system:yongmo', true]);
    assert.equal(await rest('a', `${base}/yongmo_payouts/win_${created.id}_${started.round}`), 403, 'payment orders are for the server alone');
  } else assert.equal(firstOrder, undefined, 'a game nobody at the table won pays nothing');
  const weekOrder = await payout(`week_${weekAt(Date.now()).id}`);
  assert.deepEqual([weekOrder.status, weekOrder.dueAtMs], ['open', weekAt(Date.now()).endsAtMs + 600_000], 'the week is kept open for its top three');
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

  // --- the pace: teachers choose it for the semester; it is kept by the server alone
  assert.equal((await command('staff', 'settings')).pace, 'normal', 'the pace is "normal" until a teacher picks one');
  await denied(command('a', 'settings'));
  await denied(command('a', 'pace', { pace: 'fast' }));
  await denied(command('staff', 'pace', { pace: 'fast' }));
  await denied(command('teacher', 'pace', { pace: 'warp' }), ['invalid-argument']);
  assert.equal((await command('teacher', 'pace', { pace: 'fast' })).pace, 'fast');
  assert.equal((await command('admin', 'settings')).pace, 'fast');
  assert.equal((await db.doc(`${base}/yongmo_settings/yongmo-pagi`).get()).data().updatedBy, uid('teacher'));
  assert.equal(await rest('teacher', `${base}/yongmo_settings/yongmo-pagi`), 403, 'the setting is read through the command only');
  // The physician's self-tending is set beside the pace, and saving either keeps the other.
  assert.deepEqual((await command('staff', 'settings')).rules, { guardSelf: true, guardSelfUntil: 0 }, 'the physician may tend themself until a teacher says otherwise');
  for (const label of ['a', 'staff']) await denied(command(label, 'rules', { guardSelf: false, guardSelfUntil: 0 }));
  await denied(command('teacher', 'rules', { guardSelf: 'no', guardSelfUntil: 0 }), ['invalid-argument']);
  await denied(command('teacher', 'rules', { guardSelf: true, guardSelfUntil: 9 }), ['invalid-argument']);
  assert.deepEqual((await command('teacher', 'rules', { guardSelf: true, guardSelfUntil: 2 })).rules, { guardSelf: true, guardSelfUntil: 2 });
  const savedRules = await command('admin', 'settings');
  assert.deepEqual([savedRules.pace, savedRules.rules], ['fast', { guardSelf: true, guardSelfUntil: 2 }], 'saving the rules keeps the pace');
  const rulesStamp = (await db.doc(`${base}/yongmo_settings/yongmo-pagi`).get()).updateTime;
  await command('teacher', 'rules', { guardSelf: true, guardSelfUntil: 2 });
  assert.equal((await db.doc(`${base}/yongmo_settings/yongmo-pagi`).get()).updateTime.isEqual(rulesStamp), true, 'saving the same rules writes nothing');
  await command('teacher', 'pace', { pace: 'slow' });
  assert.deepEqual((await command('admin', 'settings')).rules, { guardSelf: true, guardSelfUntil: 2 }, 'saving the pace keeps the rules');
  await command('teacher', 'pace', { pace: 'fast' });
  // The WIS rewards: 100 a win and, every week, 1,000 / 800 / 500 to the first three until a teacher sets them.
  const tiers = (...pairs) => pairs.map(([throughRank, wis]) => ({ throughRank, wis }));
  const settingsPath = `${base}/yongmo_settings/yongmo-pagi`;
  assert.deepEqual((await command('staff', 'settings')).rewards, { win: 100, weekly: { enabled: true, tiers: tiers([1, 1000], [2, 800], [3, 500]) } });
  // A setting saved before tiers ([1st, 2nd, 3rd]) reads as those three ranks, paid.
  await db.doc(settingsPath).set({ schemaVersion: 1, rewards: { win: 40, weekly: [700, 0, 100] } }, { merge: true });
  assert.deepEqual((await command('staff', 'settings')).rewards, { win: 40, weekly: { enabled: true, tiers: tiers([1, 700], [2, 0], [3, 100]) } });
  // A setting that no longer reads pays nobody, never the first amounts.
  await db.doc(settingsPath).update({ rewards: { win: 40, weekly: { enabled: true, tiers: 'x' } } });
  assert.deepEqual((await command('staff', 'settings')).rewards.weekly, { enabled: false, tiers: [] });
  const week = (enabled, ...pairs) => ({ enabled, tiers: tiers(...pairs) });
  for (const label of ['a', 'staff']) await denied(command(label, 'rewards', { win: 30, weekly: week(true, [1, 300]) }));
  for (const bad of [{ win: -1, weekly: week(true, [1, 1]) }, { win: 10_001, weekly: week(true, [1, 1]) }, { win: 1.5, weekly: week(true, [1, 1]) },
    { win: '1', weekly: week(true, [1, 1]) }, { win: 1, weekly: [1, 1, 1] }, { win: 1, weekly: { tiers: tiers([1, 1]) } }, { win: 1, weekly: { enabled: 'on', tiers: tiers([1, 1]) } },
    { win: 1, weekly: week(true, [2, 1], [2, 1]) }, { win: 1, weekly: week(true, [3, 1], [1, 1]) }, { win: 1, weekly: week(true, [0, 1]) }, { win: 1, weekly: week(true, [51, 1]) },
    { win: 1, weekly: week(true, [1, 100_001]) }, { win: 1, weekly: week(true, [1, '2']) }, { win: 1, weekly: { enabled: true, tiers: 'x' } },
    { win: 1, weekly: week(true, [1, 0], [5, 0]) }, { win: 1, weekly: week(true) }]) {
    await denied(command('teacher', 'rewards', bad), ['invalid-argument']);
  }
  // Stopped, no rank need be set.
  assert.deepEqual((await command('teacher', 'rewards', { win: 30, weekly: week(false) })).rewards, { win: 30, weekly: week(false) });
  const saved = week(true, [1, 300], [3, 200]);
  assert.deepEqual((await command('teacher', 'rewards', { win: 30, weekly: saved })).rewards, { win: 30, weekly: saved });
  assert.deepEqual((await db.doc(settingsPath).get()).data().rewards, { win: 30, weekly: saved }, 'the list saved before tiers is replaced whole');
  const savedRewards = await command('admin', 'settings');
  assert.deepEqual([savedRewards.pace, savedRewards.rules, savedRewards.rewards], ['fast', { guardSelf: true, guardSelfUntil: 2 }, { win: 30, weekly: saved }],
    'saving the rewards keeps the pace and rules');
  const rewardsStamp = (await db.doc(settingsPath).get()).updateTime;
  await command('teacher', 'rewards', { win: 30, weekly: saved });
  assert.equal((await db.doc(settingsPath).get()).updateTime.isEqual(rewardsStamp), true, 'saving the same rewards writes nothing');
  await command('teacher', 'rules', { guardSelf: true, guardSelfUntil: 3 });
  await command('teacher', 'rules', { guardSelf: true, guardSelfUntil: 2 });
  assert.deepEqual((await command('admin', 'settings')).rewards, { win: 30, weekly: saved }, 'saving the rules keeps the rewards');

  // --- teachers play too, also while the game is closed to students
  await publish(false, 5);
  const preview = (await command('teacher', 'create', { size: 5 })).room;
  await command('admin', 'join', { roomId: preview.id });
  const previewStarted = (await command('teacher', 'start', { roomId: preview.id })).room;
  assert.equal(previewStarted.deadlineMs - previewStarted.phaseAtMs, 20_000, 'a game begins at the pace chosen');
  assert.equal((await vault(preview.id)).pace, 'fast');
  assert.deepEqual([(await vault(preview.id)).game.rules, previewStarted.game.rules], [{ guardSelf: true, guardSelfUntil: 2 }, { guardSelf: true, guardSelfUntil: 2 }],
    'a game keeps the rules it began with, and the table can read them');
  assert.equal('roster' in (await vault(preview.id)), false, 'teachers are not ranked');
  assert.equal('prize' in (await vault(preview.id)), false, 'nor paid');
  assert.equal(await rest('teacher', roomPath(preview.id)), 200);
  assert.equal(await rest('admin', `${roomPath(preview.id)}/seats/${uid('admin')}`), 200);
  // A game begun before paces and presence existed plays on with the old clock.
  await db.doc(`${roomPath(preview.id)}/vault/game`).update({ pace: FieldValue.delete(), watch: FieldValue.delete() });
  await db.doc(roomPath(preview.id)).update({ deadlineMs: Date.now() - 1, awayChecks: FieldValue.delete() });
  const previewNight = (await command('admin', 'advance', { roomId: preview.id, phase: 'draw', day: 0 })).room;
  assert.equal(previewNight.deadlineMs - previewNight.phaseAtMs, 50_000);
  assert.equal(previewNight.awayChecks, undefined);
  assert.equal((await playOut({ ...previewStarted, ...previewNight }, ['teacher', 'admin'])).status, 'finished');
  assert.deepEqual(Object.keys(await ranked()).sort(), ['a', 'b', 'c'].map(uid).sort(), 'a teachers\' game adds nothing to the ranking');
  await publish(true, 6);

  // --- absence: a person who goes a minute owing a choice is played by a bot
  const idleFor = async (id, label, idle, sinceAgoMs = 0) => {
    const room = (await db.doc(roomPath(id)).get()).data();
    await db.doc(`${roomPath(id)}/vault/game`).update({ [`watch.${room.seatOf[uid(label)]}`]: { idle, since: Date.now() - sinceAgoMs, base: 0 } });
  };
  const absent = (await command('c', 'create', { size: 5 })).room;
  await command('d', 'join', { roomId: absent.id });
  const absentStarted = (await command('c', 'start', { roomId: absent.id })).room;
  const dSeat = absentStarted.seatOf[uid('d')];
  assert.deepEqual(absentStarted.awayChecks, [], 'nobody can fall due before a short phase ends');
  assert.equal(JSON.stringify(absentStarted).includes('idle'), false, 'presence stays in the vault');
  assert.equal((await command('d', 'here', { roomId: absent.id })).room.revision, absentStarted.revision, 'saying "here" changes nothing anyone sees');
  assert.equal((await vault(absent.id)).watch[dSeat].idle, 0);
  await idleFor(absent.id, 'd', 55_000);
  assert.equal((await command('c', 'advance', { roomId: absent.id, phase: 'draw', day: 0 })).room.revision, absentStarted.revision, 'a check before the minute is up changes nothing');
  await idleFor(absent.id, 'd', 61_000);
  const firstAway = (await command('c', 'advance', { roomId: absent.id, phase: 'draw', day: 0 })).room;
  assert.deepEqual([firstAway.game.seats[dSeat].bot, firstAway.game.seats[dSeat].away, firstAway.game.phase], [true, 1, 'draw']);
  assert.equal(firstAway.participantUids.includes(uid('d')), true, 'the player keeps their place to come back to');
  const freeSlot = (await vault(absent.id)).game.slots.findIndex((owner) => owner === -1);
  assert.equal((await command('d', 'pick', { roomId: absent.id, slot: freeSlot })).room.game.slots[freeSlot], -1, 'a kept seat waits to be taken back');
  const returned = (await command('d', 'back', { roomId: absent.id })).room;
  assert.deepEqual([returned.game.seats[dSeat].bot, returned.game.seats[dSeat].away], [false, 1]);
  assert.equal((await command('d', 'back', { roomId: absent.id })).room.revision, returned.revision, 'taking a seat back twice changes nothing');
  // Any command looks: the other person's pick hands the seat over and ends the draw.
  await idleFor(absent.id, 'd', 61_000);
  const secondAway = (await command('c', 'pick', { roomId: absent.id, slot: freeSlot })).room;
  assert.deepEqual([secondAway.game.seats[dSeat].away, secondAway.game.phase], [2, 'night']);
  await command('d', 'back', { roomId: absent.id });
  // On a game's first night only the bandit moves (2026-12-15): d is dealt the
  // bandit here, so d owes the night and c has nothing to answer.
  {
    const roles = (await vault(absent.id)).game.roles.map((role) => (role === 'bandit' ? 'commoner' : role));
    roles[dSeat] = 'bandit';
    await db.doc(`${roomPath(absent.id)}/vault/game`).update({ 'game.roles': roles });
  }
  // Time without movement carries into the next phase, counted to the deadline only:
  // d has owed the night for 30s, but its clock ran out 15s ago, so 15s are added.
  assert.equal((await command('c', 'act', { roomId: absent.id, target: -1 })).room.game.phase, 'night', 'resting does not bring the morning');
  await idleFor(absent.id, 'd', 20_000, 30_000);
  await db.doc(roomPath(absent.id)).update({ deadlineMs: Date.now() - 15_000 });
  const talk = (await command('c', 'advance', { roomId: absent.id, phase: 'night', day: 1 })).room;
  assert.equal(talk.game.phase, 'talk');
  assert.equal(talk.awayChecks.length, 1, 'only a seat that owed the night unanswered can fall due early');
  assert.equal(Math.abs(talk.awayChecks[0] - (talk.phaseAtMs + 25_000)) < 1_000, true, 'the check falls when the carried time reaches a minute');
  assert.equal(Math.abs((await seatDoc(absent.id, 'd')).idle - 35_000) < 1_000, true, 'a seat is told its own carried time, counted to the deadline');
  assert.equal((await seatDoc(absent.id, 'c')).idle, undefined);
  // The third time the bot keeps the seat: the player is out of the room and kept out a while.
  await idleFor(absent.id, 'd', 61_000);
  const third = await command('d', 'advance', { roomId: absent.id, phase: 'talk', day: 1 });
  assert.deepEqual([third.room, third.dismissed, third.keptOutUntilMs > Date.now() + 29 * 60_000], [null, true, true]);
  const afterThird = (await db.doc(roomPath(absent.id)).get()).data();
  assert.deepEqual([afterThird.game.seats[dSeat].gone, afterThird.participantUids.includes(uid('d')), afterThird.hostUid], [true, false, uid('c')]);
  assert.equal(afterThird.game.spoke.includes(dSeat), true, 'the bot says the day\'s word at once');
  assert.equal(await rest('d', roomPath(absent.id)), 403);
  await denied(command('d', 'back', { roomId: absent.id }));
  assert.equal((await command('d', 'lobby')).keptOutUntilMs > Date.now(), true);
  await denied(command('d', 'create', { size: 5 }), ['failed-precondition']);
  const elsewhere = (await command('e', 'create', { size: 5 })).room;
  await denied(command('d', 'join', { roomId: elsewhere.id }), ['failed-precondition']);
  await command('e', 'leave', { roomId: elsewhere.id });
  // The last one out closes the game in play: it counts as lost for all it started with.
  const beforeClose = await ranked();
  await command('c', 'leave', { roomId: absent.id });
  const afterClose = await ranked();
  assert.deepEqual(['c', 'd'].map((label) => ['games', 'wins'].map((key) => (afterClose[uid(label)]?.[key] ?? NaN) - (beforeClose[uid(label)]?.[key] || 0))),
    [[1, 0], [1, 0]], 'the last one out and the one sent away each add a lost game');
  // Teachers and staff leave the room the same way but are not kept out.
  for (const label of ['teacher', 'admin']) await command(label, 'leave', { roomId: preview.id });
  const staffRoom = (await command('teacher', 'create', { size: 5 })).room;
  await command('admin', 'join', { roomId: staffRoom.id });
  const staffStarted = (await command('teacher', 'start', { roomId: staffRoom.id })).room;
  const kept = await vault(staffRoom.id), teacherSeat = staffStarted.seatOf[uid('teacher')];
  kept.game.seats[teacherSeat].away = 2;
  kept.watch[teacherSeat] = { idle: 61_000, since: Date.now(), base: 0 };
  await db.doc(`${roomPath(staffRoom.id)}/vault/game`).set(kept);
  const staffLeft = (await command('admin', 'advance', { roomId: staffRoom.id, phase: 'draw', day: 0 })).room;
  assert.deepEqual([staffLeft.participantUids, staffLeft.hostUid], [[uid('admin')], uid('admin')]);
  assert.equal((await db.doc(`${base}/yongmo_players/${uid('teacher')}`).get()).exists, false);
  assert.equal((await command('teacher', 'lobby')).keptOutUntilMs, undefined);
  // A bar written by a room from before staff were marked does not hold a teacher either.
  await db.doc(`${base}/yongmo_players/${uid('teacher')}`).set({ bannedUntilMs: Date.now() + 30 * 60_000, updatedAtMs: Date.now() });
  assert.equal((await command('teacher', 'lobby')).keptOutUntilMs, undefined, 'a teacher is never kept out');
  await command('teacher', 'leave', { roomId: (await command('teacher', 'create', { size: 5 })).room.id });
  await command('admin', 'leave', { roomId: staffRoom.id });

  // --- by day, more than half of the living people may move on together; never by night
  const hurryPeople = ['a', 'b', 'c', 'e'];
  const rushRoom = (await command('a', 'create', { size: 5 })).room, rushId = rushRoom.id;
  for (const label of hurryPeople.slice(1)) await command(label, 'join', { roomId: rushId });
  const rushStarted = (await command('a', 'start', { roomId: rushId })).room;
  const rushSeat = (label) => rushStarted.seatOf[uid(label)];
  const hurry = (label, phase, day) => command(label, 'hurry', { roomId: rushId, phase, day });
  assert.equal((await hurry('a', 'draw', 0)).room.revision, rushStarted.revision, 'the draw is not cut short');
  // a draws the bandit and rests, so the first night takes nobody and four people count by day.
  // Laid strips stay where they are: nobody's last role moves them here.
  await db.doc(`${roomPath(rushId)}/vault/game`).update({ 'game.deck': ['bandit', 'constable', 'physician', 'commoner', 'commoner'], last: FieldValue.delete() });
  for (const [index, label] of hurryPeople.entries()) await command(label, 'pick', { roomId: rushId, slot: index });
  assert.equal((await vault(rushId)).game.phase, 'night');
  // Every screen is shown how many of the living are done with the night.
  const slept = async () => (await db.doc(roomPath(rushId)).get()).data().slept;
  assert.deepEqual(await slept(), { round: rushStarted.round, day: 1, count: 0, of: 4 }, 'the night opens with nobody done');
  await command('a', 'act', { roomId: rushId, target: -1 });
  assert.deepEqual(await slept(), { round: rushStarted.round, day: 1, count: 1, of: 4 }, 'a seat done with the night is counted');
  for (const label of hurryPeople.slice(1)) await command(label, 'act', { roomId: rushId, target: -1 });
  assert.equal((await slept()).count, 4);
  // Once the strips are turned, each person's role is kept for their next deal.
  assert.equal((await db.doc(`${base}/yongmo_roles/${uid('a')}`).get()).data().role, 'bandit');
  for (const label of hurryPeople) await hurry(label, 'night', 1);
  assert.deepEqual([(await vault(rushId)).game.phase, (await vault(rushId)).hurry], ['night', undefined], 'the night is never cut short, whoever asks');
  await db.doc(roomPath(rushId)).update({ deadlineMs: Date.now() - 1 });
  assert.equal((await command('a', 'advance', { roomId: rushId, phase: 'night', day: 1 })).room.game.phase, 'talk');
  assert.equal((await hurry('a', 'talk', 1)).hurried, undefined, 'a refused ask is not confirmed');
  assert.equal((await vault(rushId)).hurry, undefined, 'a person who has not spoken cannot ask to move on');
  const spokeFirst = (await command('a', 'speak', { roomId: rushId, speech: { kind: 'pass' } })).room;
  const seatBefore = JSON.stringify(await seatDoc(rushId, 'a'));
  const firstAsk = await hurry('a', 'talk', 1);
  // Every screen is shown how many have asked, out of the living people.
  assert.deepEqual([firstAsk.hurried, firstAsk.room.revision, firstAsk.room.hurry], [true, spokeFirst.revision + 1,
    { round: rushStarted.round, stage: 'talk/1', count: 1, of: 4 }], 'an ask is counted on the room record');
  assert.equal(JSON.stringify(await seatDoc(rushId, 'a')), seatBefore, 'and no seat changes');
  assert.deepEqual((await vault(rushId)).hurry, { stage: 'talk/1', seats: [rushSeat('a')] });
  const askedAgain = await hurry('a', 'talk', 1);
  assert.deepEqual([askedAgain.hurried, askedAgain.room.revision], [true, firstAsk.room.revision], 'an ask already counted is confirmed again, writing nothing');
  assert.equal((await hurry('b', 'vote', 1)).hurried, undefined);
  assert.deepEqual((await vault(rushId)).hurry.seats, [rushSeat('a')], 'a repeated or late ask counts once, or not at all');
  await command('b', 'speak', { roomId: rushId, speech: { kind: 'pass' } });
  const secondAsk = (await hurry('b', 'talk', 1)).room;
  assert.equal(secondAsk.game.phase, 'talk', 'half is not more than half');
  assert.deepEqual([secondAsk.hurry.count, secondAsk.hurry.of], [2, 4]);
  await command('c', 'speak', { roomId: rushId, speech: { kind: 'pass' } });
  const voteOpened = (await hurry('c', 'talk', 1)).room;
  assert.equal(voteOpened.game.phase, 'vote', 'three of four asking ends the talk at once');
  assert.equal(!!(await vault(rushId)).game.spoke[rushSeat('e')], false, 'the one who had not spoken is left silent, as at the deadline');
  assert.equal((await vault(rushId)).hurry, undefined, 'the asks end with their step');
  for (const label of ['a', 'b']) {
    await command(label, 'vote', { roomId: rushId, target: -1 });
    await hurry(label, 'vote', 1);
  }
  assert.equal((await vault(rushId)).game.phase, 'vote');
  // One person fewer: the two who asked are now the most of three.
  await command('e', 'leave', { roomId: rushId });
  const afterVote = (await vault(rushId)).game;
  assert.notEqual(afterVote.phase, 'vote', 'a leaver can tip the count');
  // A night reached by a cut-short day still runs its whole clock.
  const nightClock = async () => {
    const current = (await db.doc(roomPath(rushId)).get()).data();
    if (current.game.phase === 'night') assert.equal(current.deadlineMs - current.phaseAtMs, 30_000, 'the night keeps its full time');
  };
  await nightClock();
  if (afterVote.phase === 'plea') {
    const stayers = ['a', 'b', 'c'], accused = stayers.find((label) => rushSeat(label) === afterVote.accused);
    // The accused's last word is never cut short (user's instruction, 2026-12-18).
    for (const label of stayers) assert.equal((await hurry(label, 'plea', 1)).hurried, undefined, 'nobody asks to skip a plea');
    assert.deepEqual([(await vault(rushId)).game.phase, (await vault(rushId)).hurry], ['plea', undefined], 'the plea runs on');
    await db.doc(roomPath(rushId)).update({ deadlineMs: Date.now() - 1 });
    await command(stayers[0], 'advance', { roomId: rushId, phase: 'plea', day: 1 });
    assert.equal((await vault(rushId)).game.phase, 'judge', 'the plea ends at its clock');
    const others = stayers.filter((label) => label !== accused);
    if (accused) {
      // The accused has no say in their judgment, nor in cutting it short:
      // of the two others, one judging and asking is not enough.
      assert.equal((await hurry(accused, 'judge', 1)).hurried, undefined, 'the accused cannot cut their judgment short');
      await command(others[0], 'judge', { roomId: rushId, jail: false });
      await hurry(others[0], 'judge', 1);
      assert.equal((await vault(rushId)).game.phase, 'judge', 'one of two is not more than half');
      await command(others[1], 'judge', { roomId: rushId, jail: false });
      assert.notEqual((await vault(rushId)).game.phase, 'judge');
      await nightClock();
    }
  }
  for (const label of ['a', 'b', 'c']) await command(label, 'leave', { roomId: rushId });

  // --- a person is dealt, where a strip allows, another role than last time (user's instruction, 2026-12-18)
  const againId = (await command('a', 'create', { size: 5 })).room.id;
  await command('b', 'join', { roomId: againId });
  const againStarted = (await command('a', 'start', { roomId: againId })).room;
  const againSeat = againStarted.seatOf[uid('a')];
  assert.equal((await vault(againId)).last[againSeat], 'bandit', 'the deal knows the role a had last');
  await db.doc(`${roomPath(againId)}/vault/game`).update({ 'game.deck': ['bandit', 'commoner', 'commoner', 'constable', 'physician'] });
  await command('a', 'pick', { roomId: againId, slot: 0 });
  const redealt = (await vault(againId)).game;
  assert.equal(redealt.slots[0], againSeat, 'a has the strip tapped');
  assert.notEqual(redealt.deck[0], 'bandit', 'whose role is not the one of last time');
  assert.equal(redealt.deck.filter((role) => role === 'bandit').length, 1, 'the bandit went to a strip still face down');
  await command('b', 'pick', { roomId: againId, slot: redealt.slots.indexOf(-1) });
  const turned = (await vault(againId)).game;
  assert.notEqual(turned.phase, 'draw');
  assert.equal((await db.doc(`${base}/yongmo_roles/${uid('a')}`).get()).data().role, turned.roles[againSeat], 'the new role is kept for next time');
  for (const label of ['a', 'b']) await command(label, 'leave', { roomId: againId });

  // --- by night the bandits' side whispers among itself; nobody else's screen changes
  const denPeople = ['a', 'b', 'c', 'e'];
  // Nine seats, so the side of two (the bandit and a mole that finds it) is still
  // fewer than the rest once one of them falls, and the game goes on.
  const denId = (await command('a', 'create', { size: 9 })).room.id;
  for (const label of denPeople.slice(1)) await command(label, 'join', { roomId: denId });
  const denStarted = (await command('a', 'start', { roomId: denId })).room;
  const denSeat = (label) => denStarted.seatOf[uid(label)];
  // The strips are laid so that a draws the bandit, b the mole, c the constable and e the physician.
  await db.doc(`${roomPath(denId)}/vault/game`).update({ 'game.deck': ['bandit', 'mole', 'constable', 'physician', ...Array(5).fill('commoner')], last: FieldValue.delete() });
  for (const [index, label] of denPeople.entries()) await command(label, 'pick', { roomId: denId, slot: index });
  // Only the bandit acts on the first night: the scene is set on the second, as if the first day had passed quietly.
  await db.doc(`${roomPath(denId)}/vault/game`).update({ 'game.day': 2 });
  // The night's count moves on with it, as a real dawn and dusk would carry it.
  await db.doc(roomPath(denId)).update({ 'game.day': 2, 'slept.day': 2 });
  const denNight = (await db.doc(roomPath(denId)).get()).data();
  assert.equal(denNight.game.phase, 'night');
  const whisper = (label, text) => command(label, 'whisper', { roomId: denId, text });
  const denSeats = async () => Object.fromEntries(await Promise.all(denPeople.map(async (label) => [label, await seatDoc(denId, label)])));
  const quiet = await denSeats();
  assert.deepEqual([quiet.a.den, 'den' in quiet.b, 'den' in quiet.c], [[], false, false], 'only the side is given the whispers, and the mole only once it has found them');
  const first = await whisper('a', '  포졸부터\n치세  ');
  assert.deepEqual([first.whispered, first.room.revision, first.room.updatedAtMs], [true, denNight.revision, denNight.updatedAtMs], 'a whisper writes nothing the whole room listens to');
  const heard = await denSeats();
  assert.deepEqual(heard.a.den, [{ seat: denSeat('a'), day: 2, text: '포졸부터 치세' }], 'one plain line');
  for (const label of ['b', 'c', 'e']) assert.equal(JSON.stringify(heard[label]), JSON.stringify(quiet[label]), `${label}'s seat is untouched by the whisper`);
  for (const label of ['b', 'c']) assert.equal((await whisper(label, '들리오?')).whispered, undefined, `${label} is not of the side and cannot whisper`);
  assert.equal((await vault(denId)).den.length, 1);
  await denied(whisper('a', ' \u200b\n '), ['invalid-argument']);
  await denied(whisper('a', '\u3164\u115f\u00ad\u061c\u2800'), ['invalid-argument']);
  await whisper('a', '가'.repeat(60));
  assert.equal((await vault(denId)).den.at(-1).text, '가'.repeat(40), 'a line is cut at forty characters');
  await whisper('a', 'a\u202eb\u200bc😀😀');
  assert.equal((await vault(denId)).den.at(-1).text, 'a b c😀😀', 'no hidden or direction marks, and no character cut in half');
  await whisper('a', `e${'\u0301'.repeat(10)}`);
  assert.equal((await vault(denId)).den.at(-1).text, 'e\u0301\u0301', 'marks stacked on a letter are kept to two');
  for (let count = 5; count <= 6; count += 1) await whisper('a', `${count}`);
  await denied(whisper('a', '한 줄 더'), ['resource-exhausted']);
  // The bandit means to raid b, and long ago, by its clock; then b, the mole,
  // looks at the bandit: the look is answered at once, b is of the side that
  // very night, and the raid on it is taken back, owed again from now.
  const raided = (await command('a', 'act', { roomId: denId, target: denSeat('b') })).room;
  assert.equal(raided.slept.count, 1, 'the raid chosen counts the bandit done with the night');
  await db.doc(`${roomPath(denId)}/vault/game`).update(new FieldPath('watch', String(denSeat('a')), 'since'), 1);
  const looked = await command('b', 'act', { roomId: denId, target: denSeat('a') });
  // The mole is done as the bandit owes again: the count stands still.
  assert.equal(looked.room.revision, raided.revision, 'a look writes nothing the whole room listens to');
  const found = await vault(denId);
  assert.deepEqual([found.game.contact, found.game.acts[denSeat('a')], found.game.dropped], [2, undefined, [denSeat('a')]],
    'choosing nothing again, the bandit would be chosen for at dawn');
  assert.ok(found.watch[denSeat('a')].since > Date.now() - 60_000, 'the bandit owes its choice again from now, not from its first pick');
  const contacted = await denSeats();
  assert.deepEqual([contacted.a.me.mates, contacted.a.me.act], [[{ seat: denSeat('b'), role: 'mole' }], -1], 'the bandit knows the mole at once');
  assert.equal(contacted.a.me.action.targets.includes(denSeat('b')), false, 'and can no longer raid it');
  assert.deepEqual(contacted.b.me.facts, [{ kind: 'spy', day: 2, target: denSeat('a'), bandit: true }]);
  assert.deepEqual([contacted.b.me.action, contacted.b.den.length], [null, 6], 'the mole looks no more and reads the side');
  for (const label of ['c', 'e']) assert.equal(JSON.stringify(contacted[label]), JSON.stringify(quiet[label]), `${label} is told nothing of the contact`);
  assert.equal((await whisper('b', '찾았소')).whispered, true, 'a mole that has found the bandits whispers with them');
  const joined = await denSeats();
  assert.deepEqual([joined.b.den.length, joined.b.den[0].text, joined.b.den.at(-1).text], [7, '포졸부터 치세', '찾았소'], 'and reads what was whispered before it came');
  assert.deepEqual(joined.a.den.at(-1), { seat: denSeat('b'), day: 2, text: '찾았소' });
  for (const label of ['c', 'e']) assert.equal(JSON.stringify(joined[label]), JSON.stringify(quiet[label]), `${label} never hears the side`);
  assert.equal(JSON.stringify((await db.doc(roomPath(denId)).get()).data()).includes('찾았소'), false, 'no whisper reaches the room record');
  // Passing the night after that means it: dawn no longer chooses for the bandit.
  await command('a', 'act', { roomId: denId, target: -1 });
  const passed = await vault(denId);
  assert.deepEqual([passed.rested[denSeat('a')], passed.game.dropped], [true, []], 'a bandit who passes after its raid was taken back is not chosen for');
  // The bandit raids c after all, the constable, whom nobody guards.
  await command('a', 'act', { roomId: denId, target: denSeat('c') });
  await db.doc(roomPath(denId)).update({ deadlineMs: Date.now() - 1 });
  const dawn = (await command('a', 'advance', { roomId: denId, phase: 'night', day: 2 })).room;
  assert.deepEqual([dawn.game.phase, dawn.game.alive[denSeat('c')], dawn.game.alive[denSeat('b')]], ['talk', false, true], 'the raid falls on c, never on the new partner');
  assert.equal((await whisper('a', '낮에도?')).whispered, undefined, 'nobody whispers by day');
  const daylight = await denSeats();
  assert.deepEqual(['den' in daylight.a, 'den' in daylight.b], [false, false], 'the whispers are off the screen by day');
  assert.equal((await vault(denId)).den.length, 7, 'and kept for the next night');

  // --- at nine seats the living talk freely by day; the room record carries it
  const chat = (label, text) => command(label, 'chat', { roomId: denId, text });
  const said = await chat('e', '  어젯밤 포졸이\n당했소  ');
  assert.equal(said.chatted, true);
  // `at`: the line falls after the day's statements made so far (the bots speak at dawn).
  const spokenBefore = said.room.game.speeches.filter((speech) => speech.day === 2 && !speech.plea).length;
  assert.deepEqual(said.room.game.chat, [{ day: 2, seat: denSeat('e'), phase: 'talk', at: spokenBefore, text: '어젯밤 포졸이 당했소' }], 'one plain line for the whole table');
  // One line sent twice with its key (a double press, or a try after a lost
  // answer), even at the same moment, is answered as kept both times and written once.
  const twice = () => command('e', 'chat', { roomId: denId, text: '두 번 눌렀소', key: 'press-twice-0001' });
  const pressed = await Promise.all([twice(), twice()]);
  assert.deepEqual(pressed.map((answer) => answer.chatted), [true, true], 'both presses are answered as kept');
  assert.equal((await twice()).chatted, true, 'and so is a third, later');
  assert.equal((await db.doc(roomPath(denId)).get()).data().game.chat.filter((line) => line.text === '두 번 눌렀소').length, 1, 'the line is written once');
  assert.equal((await vault(denId)).sent[denSeat('e')], 'press-twice-0001', 'the vault keeps the seat\'s last key');
  // The same words under a new key are a new line.
  assert.equal((await command('e', 'chat', { roomId: denId, text: '두 번 눌렀소', key: 'press-again-0002' })).chatted, true);
  assert.equal((await db.doc(roomPath(denId)).get()).data().game.chat.filter((line) => line.text === '두 번 눌렀소').length, 2, 'a new key writes again');
  assert.equal((await chat('c', '나는 죽었소')).chatted, undefined, 'the fallen do not talk with the living');
  await denied(chat('e', ' \u200b '), ['invalid-argument']);
  // Fifteen lines a day each.
  for (let count = 1; count <= 15; count += 1) await chat('a', `${count}`);
  await denied(chat('a', '한 줄 더'), ['resource-exhausted']);
  const chatted = (await db.doc(roomPath(denId)).get()).data();
  assert.equal(chatted.game.chat.length, 18);

  // --- the fallen talk among themselves, and none of the living reads it
  const ghost = (label, text) => command(label, 'ghost', { roomId: denId, text });
  assert.deepEqual([daylight.c.ghosts, 'ghosts' in daylight.a, 'ghosts' in daylight.e], [[], false, false], 'only the fallen are given the talk of the fallen');
  assert.equal((await ghost('a', '살아서도?')).ghosted, undefined, 'the living cannot speak there');
  const spoken = await ghost('c', '  억울하오\n포졸이었소  ');
  assert.deepEqual([spoken.ghosted, spoken.room.revision], [true, chatted.revision], 'a word among the fallen writes nothing the room listens to');
  const mourned = await denSeats();
  assert.deepEqual(mourned.c.ghosts, [{ seat: denSeat('c'), day: 2, text: '억울하오 포졸이었소' }], 'one plain line');
  for (const label of ['a', 'b', 'e']) assert.equal(JSON.stringify(mourned[label]), JSON.stringify(daylight[label]), `${label} never hears the fallen`);
  assert.equal(JSON.stringify((await db.doc(roomPath(denId)).get()).data()).includes('억울하오'), false, 'no word of the fallen reaches the room record');
  await denied(ghost('c', ' ​ '), ['invalid-argument']);
  for (let count = 2; count <= 8; count += 1) await ghost('c', `${count}`);
  await denied(ghost('c', '한 줄 더'), ['resource-exhausted']);
  assert.equal((await vault(denId)).ghosts.length, 8, 'eight lines a day');
  for (const label of denPeople) await command(label, 'leave', { roomId: denId });
  // The last one out ends the game, and its talk is kept for the teachers: whispers, the day's talk, the fallen's.
  const talkKept = (await db.collection(`${base}/yongmo_talk`).where('roomId', '==', denId).get()).docs.map((entry) => entry.data());
  assert.equal(talkKept.length, 1);
  assert.deepEqual(talkKept[0].lines.slice(0, 2).map((line) => [line.kind, line.day, line.text]), [['den', 2, '포졸부터 치세'], ['den', 2, '가'.repeat(40)]]);
  assert.deepEqual(['den', 'day', 'ghost'].map((kind) => talkKept[0].lines.filter((line) => line.kind === kind).length), [7, 18, 8]);
  assert.deepEqual([talkKept[0].seats[denSeat('a')].uid, talkKept[0].seats[denSeat('a')].name, talkKept[0].size], [uid('a'), '학생a', 9]);
  assert.equal(talkKept[0].seats.filter((seat) => seat.bot).length, 5);
  assert.equal(await rest('a', `${base}/yongmo_talk/${denId}_1`), 403, 'a student cannot read the kept talk');
  await denied(command('a', 'talk'), ['permission-denied']);
  const read = (await command('teacher', 'talk')).talk;
  assert.equal(read[0].roomId, denId, 'teachers read it, newest first');

  // --- the week's ranking: a win is kept by those who saw the game out
  const rankId = (await command('a', 'create', { size: 5 })).room.id;
  for (const label of ['b', 'c']) await command(label, 'join', { roomId: rankId });
  const rankStarted = (await command('a', 'start', { roomId: rankId })).room;
  assert.deepEqual(Object.values((await vault(rankId)).roster).map((entry) => entry.uid).sort(), ['a', 'b', 'c'].map(uid).sort());
  // a and b draw the two bandits, c a commoner; the bots have already fallen.
  await db.doc(`${roomPath(rankId)}/vault/game`).update({ 'game.deck': ['bandit', 'bandit', 'commoner', 'constable', 'physician'], last: FieldValue.delete() });
  for (const [index, label] of ['a', 'b', 'c'].entries()) await command(label, 'pick', { roomId: rankId, slot: index });
  const people = ['a', 'b', 'c'].map((label) => rankStarted.seatOf[uid(label)]);
  await db.doc(`${roomPath(rankId)}/vault/game`).update({ 'game.alive': rankStarted.game.seats.map((_, seat) => people.includes(seat)) });
  const before = await ranked();
  assert.equal((await vault(rankId)).prize, 30, 'a game keeps the prize it began with');
  // b leaves before the bandits win: b's side wins, but b has left the game.
  await command('b', 'leave', { roomId: rankId });
  assert.deepEqual(await ranked(), before, 'nothing is counted before the end');
  const wisBefore = await balances(['a', 'b', 'c']), ledgersBefore = await ledgerCount();
  await db.doc(roomPath(rankId)).update({ deadlineMs: Date.now() - 1 });
  const rankEnd = (await command('a', 'advance', { roomId: rankId, phase: 'night', day: 1 })).room;
  assert.deepEqual([rankEnd.status, rankEnd.game.winner], ['finished', 'bandits']);
  const after = await ranked();
  const delta = (label, key) => after[uid(label)][key] - (before[uid(label)]?.[key] || 0);
  assert.deepEqual(['a', 'b', 'c'].map((label) => [delta(label, 'games'), delta(label, 'wins')]), [[1, 1], [1, 0], [1, 0]],
    'the winner who stayed wins; the one who left and the losing side do not');
  assert.deepEqual((await balances(['a', 'b', 'c'])).map((value, index) => value - wisBefore[index]), [30, 0, 0], 'and only the winner who stayed is paid, at the amount set');
  assert.equal(await ledgerCount(), ledgersBefore + 1);
  assert.deepEqual([(await seatDoc(rankId, 'a')).prize, (await seatDoc(rankId, 'c')).prize], [30, undefined]);
  // The ranking: score = wins − losses; for the same score, more wins first. Only those above even are listed.
  const atMs = Date.now();
  await db.doc(rankingPath()).set({ schemaVersion: 1, week: weekAt(atMs), updatedAtMs: atMs, players: {
    [uid('a')]: { label: '1번 학생a', classId: 'class_one', classLabel: '1학년 1반', games: 9, wins: 6, atMs },
    [uid('b')]: { label: '2번 학생b', classId: 'class_one', classLabel: '1학년 1반', games: 2, wins: 2, atMs },
    [uid('c')]: { label: '3번 학생c', classId: 'class_one', classLabel: '1학년 1반', games: 3, wins: 3, atMs },
    'yongmo-x': { label: '7번 학생x', classId: 'class_two', classLabel: '1학년 2반', games: 12, wins: 8, atMs },
    'yongmo-y': { label: '8번 학생y', classId: 'class_three', classLabel: '1학년 3반', games: 6, wins: 3, atMs },
    'yongmo-z': { label: '9번 학생z', classId: 'class_three', classLabel: '1학년 3반', games: 5, wins: 1, atMs },
  } });
  const board = await command('a', 'ranking', { view: 'all', includeClasses: true, refresh: true });
  assert.deepEqual(board.rows.map((row) => [row.rank, row.studentId, row.studentName, row.wins, row.games, row.score, row.isMe]),
    [[1, '10207', '학생x', 8, 12, 4, false], [2, '10101', '학생a', 6, 9, 3, true], [3, '10103', '학생c', 3, 3, 3, false], [4, '10102', '학생b', 2, 2, 2, false]],
    'wins less losses decides, then the wins; even and losing records are not listed');
  assert.deepEqual([board.category, board.scoreLabel, board.limit, board.classes], ['net', '점', 50, [{ id: 'class_one', label: '1학년 1반' }, { id: 'class_two', label: '1학년 2반' }]],
    'only the classes of listed players are offered');
  assert.equal(/yongmo-[abcxyz]\b/.test(JSON.stringify(board)), false, 'no account id leaves the server');
  assert.deepEqual((await command('teacher', 'ranking', { view: 'class', classId: 'class_two' })).rows.map((row) => [row.rank, row.studentName, row.isMe]), [[1, '학생x', false]]);
  await denied(command('a', 'ranking', { view: 'all', classId: 'class_two' }), ['invalid-argument']);
  await denied(command('a', 'ranking', { view: 'class', classId: '../x' }), ['invalid-argument']);
  // Read at most once a minute on a server, unless a player's own game has just ended.
  await db.doc(rankingPath()).update({ [`players.${uid('b')}.games`]: 4 });
  assert.equal((await command('b', 'ranking', { view: 'all' })).rows.length, 4, 'a second look within the minute is served from memory');
  assert.equal((await command('b', 'ranking', { view: 'all', refresh: true })).rows.length, 3, 'a look after one\'s own game reads afresh (b is now even)');
  await publish(false, 7);
  await denied(command('a', 'ranking', { view: 'all' }));
  assert.equal((await command('teacher', 'ranking', { view: 'all' })).rows.length, 3, 'teachers see it while the game is closed');
  await publish(true, 8);
  for (const label of ['a', 'c']) await command(label, 'leave', { roomId: rankId });

  // --- a student is paid for five room wins a day (Korean time) at most; the win still counts in the ranking
  const dayAt = (atMs) => new Date(atMs + 9 * 3_600_000).toISOString().slice(0, 10);
  const today = dayAt(Date.now());
  const prizePath = (label) => `${base}/yongmo_prizes/${uid(label)}`;
  const prizeCount = async (label) => (await db.doc(prizePath(label)).get()).data();
  await db.doc(prizePath('a')).set({ day: today, count: 5, updatedAtMs: Date.now() });
  await db.doc(prizePath('b')).set({ day: dayAt(Date.now() - 86_400_000), count: 5, updatedAtMs: Date.now() });
  await db.doc(prizePath('c')).set({ day: today, count: 4, updatedAtMs: Date.now() });
  assert.equal(await rest('a', prizePath('a')), 403, 'the day\'s count is for the server alone');
  const capId = (await command('a', 'create', { size: 5 })).room.id;
  for (const label of ['b', 'c']) await command(label, 'join', { roomId: capId });
  const capStarted = (await command('a', 'start', { roomId: capId })).room;
  const capSeat = (label) => capStarted.seatOf[uid(label)];
  assert.deepEqual((await vault(capId)).capped, [capSeat('a')], 'a student already paid five times today is noted when the game begins');
  // a draws a bandit, b the mole, c the other bandit; the bots have already fallen, so the bandits' side wins.
  await db.doc(`${roomPath(capId)}/vault/game`).update({ 'game.deck': ['bandit', 'mole', 'bandit', 'constable', 'physician'], last: FieldValue.delete() });
  for (const [index, label] of ['a', 'b', 'c'].entries()) await command(label, 'pick', { roomId: capId, slot: index });
  await db.doc(`${roomPath(capId)}/vault/game`).update({ 'game.alive': capStarted.game.seats.map((_, seat) => ['a', 'b', 'c'].map(capSeat).includes(seat)) });
  const capBefore = await balances(['a', 'b', 'c']), capRanked = await ranked();
  await db.doc(roomPath(capId)).update({ deadlineMs: Date.now() - 1 });
  const capEnd = (await command('a', 'advance', { roomId: capId, phase: 'night', day: 1 })).room;
  assert.deepEqual([capEnd.status, capEnd.game.winner], ['finished', 'bandits']);
  assert.deepEqual((await balances(['a', 'b', 'c'])).map((value, index) => value - capBefore[index]), [0, 30, 30],
    'a sixth win today is not paid; yesterday\'s count does not carry over');
  const capRankedAfter = await ranked();
  assert.deepEqual(['a', 'b', 'c'].map((label) => capRankedAfter[uid(label)].wins - (capRanked[uid(label)]?.wins || 0)), [1, 1, 1], 'every win is still ranked');
  assert.deepEqual((await payout(`win_${capId}_${capStarted.round}`)).winners.map((winner) => winner.uid).sort(), [uid('b'), uid('c')].sort());
  const [capA, capB] = [await seatDoc(capId, 'a'), await seatDoc(capId, 'b')];
  assert.deepEqual([capA.capped, capA.prize, capB.capped, capB.prize], [5, undefined, undefined, 30], 'the capped winner is told why nothing came');
  assert.deepEqual([(await prizeCount('a')).count, (await prizeCount('b')).day, (await prizeCount('b')).count, (await prizeCount('c')).count], [5, today, 1, 5]);
  // A win paid out after the count filled up elsewhere is noted as skipped, never paid.
  const lateOrder = `${base}/yongmo_payouts/win_late_1`, cLate = await balance('c');
  await db.doc(lateOrder).set({ schemaVersion: 1, kind: 'win', status: 'settling', roomId: 'late', round: 1, activityType: 'weplay_reward', source: 'yongmo_late_1',
    label: '용모파기 방 대전 승리', winners: [{ uid: uid('c'), amount: 30 }], createdAtMs: Date.now(), dueAtMs: Date.now() - 1 });
  await command('teacher', 'settings');
  assert.deepEqual([(await receipt(`weplay_reward_yongmo_late_1_${uid('c')}`)).reason, await balance('c') - cLate, (await db.doc(lateOrder).get()).data().status, (await prizeCount('c')).count],
    ['daily-limit', 0, 'paid', 5]);
  for (const label of ['a', 'b', 'c']) await command(label, 'leave', { roomId: capId });

  // --- a week over (the weekly prize has no daily limit: a, at five today, is still paid): its ranks are paid by the tiers set then
  // (1st 300, 2nd–3rd 200 each); a week settled while the weekly reward is stopped pays nobody
  const stoppedWeek = weekAt(Date.now() - 21 * 86_400_000), stoppedOrder = `${base}/yongmo_payouts/week_${stoppedWeek.id}`;
  await db.doc(`${base}/yongmo_rankings/${stoppedWeek.id}`).set({ schemaVersion: 1, week: stoppedWeek, updatedAtMs: stoppedWeek.startsAtMs, players: {
    [uid('a')]: { label: '1번 학생a', classId: 'class_one', classLabel: '1학년 1반', games: 2, wins: 2, atMs: stoppedWeek.startsAtMs } } });
  await db.doc(stoppedOrder).set({ schemaVersion: 1, kind: 'week', status: 'open', week: stoppedWeek, activityType: 'weplay_rank_reward',
    source: `yongmo_week_${stoppedWeek.id}`, label: `용모파기 ${stoppedWeek.id} 주간`, dueAtMs: stoppedWeek.endsAtMs + 600_000 });
  await command('teacher', 'rewards', { win: 30, weekly: { ...saved, enabled: false } });
  const stoppedBefore = await balance('a');
  await command('teacher', 'settings');
  assert.deepEqual([(await db.doc(stoppedOrder).get()).data().status, (await db.doc(stoppedOrder).get()).data().winners, await balance('a') - stoppedBefore],
    ['paid', [], 0], 'a week settled while stopped pays nobody');
  await command('teacher', 'rewards', { win: 30, weekly: saved });
  const past = weekAt(Date.now() - 14 * 86_400_000), pastAt = past.startsAtMs + 3_600_000;
  const entry = (label, games, wins) => ({ label: `${students.indexOf(label) + 1}번 학생${label}`, classId: 'class_one', classLabel: '1학년 1반', games, wins, atMs: pastAt });
  await db.doc(`${base}/yongmo_rankings/${past.id}`).set({ schemaVersion: 1, week: past, updatedAtMs: pastAt, players: {
    [uid('a')]: entry('a', 5, 4), [uid('c')]: entry('c', 3, 3), [uid('d')]: entry('d', 2, 2), [uid('e')]: entry('e', 4, 1) } });
  const pastOrder = `${base}/yongmo_payouts/week_${past.id}`;
  // Two weeks late on purpose: a late first look still pays (the week of retries counts from a first refusal).
  await db.doc(pastOrder).set({ schemaVersion: 1, kind: 'week', status: 'open', week: past, activityType: 'weplay_rank_reward', source: `yongmo_week_${past.id}`,
    label: `용모파기 ${past.id} 주간`, dueAtMs: past.endsAtMs + 600_000 });
  const weekLabels = ['a', 'c', 'd', 'e'], weekBefore = await balances(weekLabels), weekLedgers = await ledgerCount();
  // A teacher's management screen looks at once (a student's look, at most every few minutes per server).
  await command('teacher', 'settings');
  const weekPaid = (await balances(weekLabels)).map((value, index) => value - weekBefore[index]);
  assert.deepEqual(weekPaid, [300, 200, 200, 0], 'first, then second and third by one tier; a losing record is not ranked');
  assert.equal(await ledgerCount(), weekLedgers + 3);
  const weekSettled = (await db.doc(pastOrder).get()).data();
  assert.deepEqual([weekSettled.status, weekSettled.paid, 'dueAtMs' in weekSettled, weekSettled.winners.map((winner) => [winner.rank, winner.amount])],
    ['paid', 3, false, [[1, 300], [2, 200], [3, 200]]]);
  const topReceipt = await receipt(`weplay_rank_reward_yongmo_week_${past.id}_${uid('a')}`);
  assert.deepEqual([topReceipt.uid, topReceipt.delta, topReceipt.rank, topReceipt.weekId, topReceipt.sourceLabel], [uid('a'), 300, 1, past.id, `용모파기 ${past.id} 주간 1위`]);
  // An order cut short is finished without paying anyone twice.
  await db.doc(pastOrder).update({ status: 'settling', dueAtMs: Date.now() - 1 });
  await command('teacher', 'settings');
  assert.deepEqual((await balances(weekLabels)).map((value, index) => value - weekBefore[index]), [300, 200, 200, 0]);
  assert.deepEqual([(await db.doc(pastOrder).get()).data().status, await ledgerCount()], ['paid', weekLedgers + 3]);
  // Weeks laid out like the one above, a and c (and d) above even.
  const lay = async (weeksAgo, players) => {
    const week = weekAt(Date.now() - weeksAgo * 7 * 86_400_000), order = `${base}/yongmo_payouts/week_${week.id}`;
    await db.doc(`${base}/yongmo_rankings/${week.id}`).set({ schemaVersion: 1, week, updatedAtMs: week.startsAtMs,
      players: Object.fromEntries(players.map(([label, games, wins]) => [uid(label), { ...entry(label, games, wins), atMs: week.startsAtMs }])) });
    await db.doc(order).set({ schemaVersion: 1, kind: 'week', status: 'open', week, activityType: 'weplay_rank_reward',
      source: `yongmo_week_${week.id}`, label: `용모파기 ${week.id} 주간`, dueAtMs: week.endsAtMs + 600_000 });
    return order;
  };
  // A week settled while the setting is still the list saved before tiers pays as it did ([0, 70, 0]: the second only).
  const legacyOrder = await lay(4, [['a', 2, 2], ['c', 1, 1]]);
  await db.doc(settingsPath).update({ rewards: { win: 30, weekly: [0, 70, 0] } });
  const legacyBefore = await balances(['a', 'c']);
  await command('teacher', 'settings');
  assert.deepEqual([(await balances(['a', 'c'])).map((value, index) => value - legacyBefore[index]),
    (await db.doc(legacyOrder).get()).data().winners.map((winner) => [winner.rank, winner.amount])], [[0, 70], [[2, 70]]],
    'a week settled from the list saved before tiers pays as before');
  // A long list is paid a few seconds at a time: a run past its time still pays one, and the next goes on from the first unpaid.
  const slow = require('../yongmo').createYongmoHandlers({ db, settleBudgetMs: 0 });
  const slowRun = () => slow.commandYongmoRoom(request('teacher', { action: 'settings' }));
  const slowOrder = await lay(5, [['a', 3, 3], ['c', 2, 2], ['d', 1, 1]]);
  await command('teacher', 'rewards', { win: 30, weekly: week(true, [3, 10]) });
  const slowLabels = ['a', 'c', 'd'], slowBefore = await balances(slowLabels), slowLedgers = await ledgerCount();
  await slowRun();
  const cut = (await db.doc(slowOrder).get()).data();
  assert.deepEqual([cut.status, cut.dueAtMs <= Date.now(), await ledgerCount() - slowLedgers], ['settling', true, 1], 'one paid, the rest due again at once');
  await slowRun();
  assert.equal(await ledgerCount() - slowLedgers, 2, 'the next run goes on from the first unpaid');
  await slowRun();
  const whole = (await db.doc(slowOrder).get()).data();
  assert.deepEqual([whole.status, whole.paid, 'dueAtMs' in whole, await ledgerCount() - slowLedgers,
    (await balances(slowLabels)).map((value, index) => value - slowBefore[index])], ['paid', 3, false, 3, [10, 10, 10]]);
  await command('teacher', 'rewards', { win: 30, weekly: saved });

  // --- an account that is gone is skipped; one the wallet refuses is tried again, for a week at most
  await db.doc(`users/${uid('gone')}`).set({ role: 'student', isDeleted: true });
  await db.doc(`users/${uid('walletless')}`).set({ role: 'student', registrationApprovalStatus: 'APPROVED' });
  const oddOrder = `${base}/yongmo_payouts/win_odd_1`, eBefore = await balance('e');
  await db.doc(oddOrder).set({ schemaVersion: 1, kind: 'win', status: 'settling', roomId: 'odd', round: 1, activityType: 'weplay_reward', source: 'yongmo_odd_1',
    label: '용모파기 방 대전 승리', winners: ['gone', 'walletless', 'e'].map((label) => ({ uid: uid(label), amount: 30 })),
    createdAtMs: Date.now() - 30 * 86_400_000, dueAtMs: Date.now() - 1 });
  await command('teacher', 'settings');
  const retried = (await db.doc(oddOrder).get()).data();
  assert.deepEqual([retried.status, retried.failed, retried.dueAtMs > Date.now() + 10 * 60_000, retried.failingSinceMs <= Date.now()], ['settling', 1, true, true],
    'the refused payment waits for a later try, even for an old order');
  assert.equal((await receipt(`weplay_reward_yongmo_odd_1_${uid('gone')}`)).status, 'skipped');
  assert.equal(await receipt(`weplay_reward_yongmo_odd_1_${uid('walletless')}`), undefined);
  assert.equal(await balance('e') - eBefore, 30);
  await db.doc(oddOrder).update({ dueAtMs: Date.now() - 1 });
  await command('teacher', 'settings');
  assert.equal((await db.doc(oddOrder).get()).data().status, 'settling', 'a second refusal within the week is tried again');
  await db.doc(oddOrder).update({ dueAtMs: Date.now() - 1, failingSinceMs: Date.now() - 7 * 86_400_000 });
  await command('teacher', 'settings');
  assert.deepEqual([(await db.doc(oddOrder).get()).data().status, await balance('e') - eBefore], ['failed', 30], 'given up after its week, and nobody paid twice');

  // --- rooms past their time are removed when the next one is made
  await db.doc(roomPath('stale-room')).set({ id: 'stale-room', status: 'closed', expiresAtMs: Date.now() - 60_000, participantUids: [], members: [] });
  await db.doc(`${roomPath('stale-room')}/vault/game`).set({ game: {} });
  await command('e', 'create', { size: 9 });
  assert.equal((await db.doc(roomPath('stale-room')).get()).exists, false);
  assert.equal((await db.doc(`${roomPath('stale-room')}/vault/game`).get()).exists, false);
  assert.equal(seen.plea > 0 && seen.jailed + seen.released > 0, true, `pleas and verdicts were played: ${JSON.stringify(seen)}`);
  console.log('용모파기 방 통합 검사 통과', JSON.stringify(seen));
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
