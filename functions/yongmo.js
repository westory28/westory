// 용모파기(容貌疤記) rooms. One command endpoint beside the database plays the
// same rules and rule-based bots the solo browser uses (yongmoCore.mjs); no
// model is called. A room's full game lives in a server-only vault document:
// players are given the public record and their own seat's view, nothing more.
//
// There is no chat. A later chat would be its own server command writing to a
// per-room message collection (see docs/reviews/yongmo-pagi-20261206.md); the
// statements here are fixed forms, so no free text is stored or shown.
const { createHash } = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { assertScoreWorkflowSession } = require('./scoreWorkflowGuard');
const { assertStudentMenuVisible } = require('./studentMenuVisibility');

const ADMIN_EMAIL = 'westoria28@gmail.com';
const GAME_ID = 'yongmo-pagi';
const WAITING_MS = 10 * 60_000, PLAYING_MS = 15 * 60_000, FINISHED_MS = 10 * 60_000;
// Each phase's clock includes the few seconds its opening notice is on screen.
const PHASE_MS = { draw: 30_000, night: 50_000, talk: 90_000, vote: 45_000, plea: 30_000, judge: 30_000 };
// A bot's plea is already written when its turn opens; this is the time to read it.
const BOT_PLEA_MS = 10_000;
const phaseMs = (G) => (G.phase === 'plea' && G.seats[G.accused]?.bot ? BOT_PLEA_MS : PHASE_MS[G.phase]);
const MIN_HUMANS = 2;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const text = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
const fail = (code, message) => { throw new HttpsError(code, message); };
const identifier = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const range = (size) => Array.from({ length: size }, (_, index) => index);
const plain = (value) => JSON.parse(JSON.stringify(value));
// An even shuffle: sorting on a random comparison favours some orders.
const shuffled = (list, random) => {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
};
const expired = (room, atMs) => !room || !(room.expiresAtMs > atMs);
const open = (room, atMs) => !!room && ['waiting', 'playing', 'finished'].includes(room.status) && !expired(room, atMs);
// Choices a retry or a late tap repeats: the state already says what happened.
const SETTLED = ['phase', 'picked', 'spoke', 'voted'];

function createYongmoHandlers({ db, assertSession = assertScoreWorkflowSession, now = Date.now, random = Math.random }) {
  let coreModule;
  const loadCore = () => (coreModule ||= import('./yongmoCore.mjs'));
  const scopeFrom = (data) => {
    if (typeof data?.year !== 'string' || !/^\d{4}$/.test(data.year) || !['1', '2'].includes(data.semester)) fail('invalid-argument', '현재 학기 정보를 확인해 주세요.');
    return { year: data.year, semester: data.semester, id: `${data.year}-${data.semester}` };
  };
  const collection = (scope, name) => db.collection(`years/${scope.year}/semesters/${scope.semester}/${name}`);
  const roomRef = (scope, roomId) => collection(scope, 'yongmo_rooms').doc(roomId);
  const vaultRef = (scope, roomId) => roomRef(scope, roomId).collection('vault').doc('game');
  const seatRef = (scope, roomId, uid) => roomRef(scope, roomId).collection('seats').doc(uid);
  const playerRef = (scope, uid) => collection(scope, 'yongmo_players').doc(uid);

  // The same account, semester, menu and enrollment gates as the other games,
  // plus this game's own publication. Teachers and permitted staff pass the
  // publication gate so they can try the game and watch rooms while it is closed.
  const authority = async (reader, request, scope) => {
    const uid = request.auth?.uid, email = text(request.auth?.token?.email, 320).toLowerCase();
    if (!uid) fail('unauthenticated', '로그인 후 이용해 주세요.');
    if (!/@yongshin-ms\.ms\.kr$/.test(email) && email !== ADMIN_EMAIL) fail('permission-denied', '위스토리 계정으로 이용해 주세요.');
    const slotId = `slot_${hash(`${scope.id}\n${uid}`).slice(0, 40)}`;
    const [profileSnap, configSnap, pointerSnap, manifestSnap, publicationSnap, slotSnap] = await Promise.all([
      reader.get(db.doc(`users/${uid}`)), reader.get(db.doc('site_settings/config')),
      reader.get(db.doc('site_settings/semester_active')), reader.get(db.doc(`semester_manifests/${scope.id}`)),
      reader.get(collection(scope, 'yongmo_publication').doc(GAME_ID)), reader.get(db.doc(`semester_enrollment_slots/${slotId}`)),
    ]);
    const profile = profileSnap.data() || {}, config = configSnap.data() || {}, pointer = pointerSnap.data() || {}, manifest = manifestSnap.data() || {};
    if (profile.disabled === true || profile.isDeleted || profile.deletedAt || profile.weplayDeletionPending
      || (Object.hasOwn(profile, 'registrationApprovalStatus') && profile.registrationApprovalStatus !== 'APPROVED')) fail('permission-denied', '이 계정으로 게임에 참가할 수 없습니다.');
    if (String(config.year) !== scope.year || String(config.semester) !== scope.semester || pointer.semesterId !== scope.id
      || manifest.status !== 'ACTIVE' || manifest.readOnly === true || !Number.isSafeInteger(manifest.revision) || manifest.revision < 1 || pointer.revision !== manifest.revision) fail('failed-precondition', '현재 운영 중인 학기에서 이용해 주세요.');
    const canWrite = email === ADMIN_EMAIL || profile.role === 'teacher';
    const manager = canWrite
      || (profile.role === 'staff' && profile.teacherPortalEnabled === true && Array.isArray(profile.staffPermissions) && profile.staffPermissions.includes('lesson_read'));
    if (manager) return { uid, manager, canWrite, name: '선생님' };
    if (profile.role !== 'student') fail('permission-denied', '게임을 이용할 권한이 없습니다.');
    assertStudentMenuVisible(config, ['weplay', 'yongmo']);
    const publication = publicationSnap.data();
    if (publication?.schemaVersion !== 1 || publication.enabled !== true) fail('permission-denied', '지금은 용모파기가 열려 있지 않습니다.');
    const slot = slotSnap.data() || {};
    if (slot.studentUid !== uid || slot.semesterId !== scope.id || !identifier(slot.activeEnrollmentId) || (slot.status !== undefined && slot.status !== 'ACTIVE')) fail('permission-denied', '현재 학기의 수강 정보를 확인해 주세요.');
    const enrollment = (await reader.get(db.doc(`semester_enrollments/${slot.activeEnrollmentId}`))).data() || {};
    if (enrollment.studentUid !== uid || enrollment.semesterId !== scope.id || enrollment.enrollmentStatus !== 'ACTIVE' || enrollment.readOnly === true || !identifier(enrollment.classId)) fail('permission-denied', '현재 학기의 수강 정보를 확인해 주세요.');
    const classroom = (await reader.get(db.doc(`semester_classes/${enrollment.classId}`))).data();
    if (!classroom || classroom.semesterId !== scope.id || classroom.status !== 'ACTIVE' || classroom.readOnly === true) fail('permission-denied', '현재 학급 정보를 확인해 주세요.');
    return { uid, manager: false, canWrite: false, name: text(enrollment.studentName || profile.name || profile.studentName, 12) || '학생' };
  };

  const summary = (room) => ({ id: room.id, host: text(room.members.find((member) => member.uid === room.hostUid)?.name, 12), count: room.members.length, size: room.size });
  const seatsOf = (room) => room.participantUids.filter((uid) => Number.isInteger(room.seatOf?.[uid]));
  const seatView = (core, room, state, uid) => {
    const seat = room.seatOf[uid];
    return { seat, round: room.round, rested: !!state.rested[seat], me: plain(core.yongmoPrivateView(state.game, seat)) };
  };
  const snapshot = (core, room, state) => ({
    pub: JSON.stringify(core.yongmoPublicView(state.game)),
    seats: Object.fromEntries(seatsOf(room).map((uid) => [uid, JSON.stringify(seatView(core, room, state, uid))])),
    stage: `${state.game.phase}/${state.game.day}`,
  });
  // Moves the game on while nothing is left to wait for. `force` is a deadline.
  const progress = (core, state, force) => {
    const G = state.game;
    for (let step = 0; step < 120 && G.phase !== 'end'; step += 1) {
      if (G.phase === 'draw') {
        if (!force && !core.yongmoDrawReady(G)) break;
        core.finishYongmoDraw(G, random);
      } else if (G.phase === 'night') {
        const ready = range(G.size).every((seat) => G.seats[seat].bot || !G.alive[seat] || G.acts[seat] !== undefined || state.rested[seat]);
        if (!force && !ready) break;
        core.resolveYongmoNight(G, random);
        state.rested = {};
        // Bots have their say as the day opens, so people can answer them.
        if (G.phase === 'talk') while (core.yongmoBotSpeak(G, random) !== -1);
      } else if (G.phase === 'talk') {
        if (!force && !core.yongmoTalkReady(G)) break;
        core.endYongmoTalk(G, random);
      } else if (G.phase === 'vote') {
        if (!force && !core.yongmoVoteReady(G)) break;
        core.resolveYongmoVote(G, random);
        state.rested = {};
        // An accused bot answers at once and is left on show until the clock runs out.
        if (G.phase === 'plea') core.yongmoBotPlea(G, random);
      } else if (G.phase === 'plea') {
        if (!force && !core.yongmoPleaReady(G)) break;
        core.endYongmoPlea(G, random);
      } else {
        if (!force && !core.yongmoJudgeReady(G)) break;
        core.resolveYongmoJudge(G, random);
      }
      force = false;
    }
  };
  // Writes only what changed: the public record, each seat's own view, the vault.
  const commit = (transaction, scope, core, room, state, before) => {
    const G = state.game, atMs = now(), after = snapshot(core, room, state), update = {};
    if (after.pub !== before.pub) update.game = JSON.parse(after.pub);
    if (after.stage !== before.stage) {
      update.status = G.phase === 'end' ? 'finished' : 'playing';
      update.deadlineMs = G.phase === 'end' ? 0 : atMs + phaseMs(G);
      update.expiresAtMs = atMs + (G.phase === 'end' ? FINISHED_MS : PLAYING_MS);
    }
    for (const uid of seatsOf(room)) {
      if (after.seats[uid] !== before.seats[uid]) transaction.set(seatRef(scope, room.id, uid), JSON.parse(after.seats[uid]));
    }
    transaction.set(vaultRef(scope, room.id), { round: room.round, game: plain(G), rested: state.rested });
    if (!Object.keys(update).length) return room;
    Object.assign(update, { revision: room.revision + 1, updatedAtMs: atMs });
    transaction.update(roomRef(scope, room.id), update);
    return { ...room, ...update };
  };
  const readRoom = async (transaction, scope, roomId) => {
    if (!identifier(roomId)) fail('invalid-argument', '방을 다시 확인해 주세요.');
    const snapshotDoc = await transaction.get(roomRef(scope, roomId));
    const room = snapshotDoc.data();
    if (!open(room, now())) fail('not-found', '방을 찾을 수 없거나 이용 시간이 지났습니다.');
    return { ...room, id: roomId };
  };
  // The open room this account is still in, if any.
  const currentRoom = async (transaction, scope, uid) => {
    const pointer = (await transaction.get(playerRef(scope, uid))).data();
    if (!identifier(pointer?.roomId)) return null;
    const room = (await transaction.get(roomRef(scope, pointer.roomId))).data();
    return open(room, now()) && room.participantUids.includes(uid) ? { ...room, id: pointer.roomId } : null;
  };
  const waitingRooms = async (transaction, scope) => {
    const atMs = now();
    const found = await transaction.get(collection(scope, 'yongmo_rooms').where('status', '==', 'waiting').limit(30));
    return found.docs.map((entry) => ({ ...entry.data(), id: entry.id }))
      .filter((room) => !expired(room, atMs) && room.members.length < room.size)
      .slice(0, 12).map(summary);
  };
  const result = (room, extra = {}) => ({ room: room || null, serverNowMs: now(), ...extra });
  // A room's record is for the people in it: only the lobby's summary goes to others.
  const seated = (room, actor) => {
    if (!room.participantUids.includes(actor.uid)) fail('permission-denied', '이 방의 참가자가 아닙니다.');
  };

  // Rooms nobody can use any more are removed when a new one is made, so no
  // scheduled job is needed. A failure here never fails the player's command.
  const sweep = async (scope) => {
    try {
      const stale = await collection(scope, 'yongmo_rooms').where('expiresAtMs', '<', now()).limit(3).get();
      for (const entry of stale.docs) {
        if (typeof db.recursiveDelete === 'function') await db.recursiveDelete(entry.ref);
        else await entry.ref.delete();
      }
    } catch (error) {
      console.warn('yongmo sweep skipped', error?.code || error?.message);
    }
  };

  const commands = {
    lobby: (transaction, scope, actor) => Promise.all([currentRoom(transaction, scope, actor.uid), waitingRooms(transaction, scope)])
      .then(([room, rooms]) => result(room, { rooms: room ? [] : rooms, name: actor.name })),

    async create(transaction, scope, actor, data) {
      const { YONGMO_MIN_PLAYERS, YONGMO_MAX_PLAYERS } = await loadCore();
      if (!Number.isInteger(data.size) || data.size < YONGMO_MIN_PLAYERS || data.size > YONGMO_MAX_PLAYERS) fail('invalid-argument', '인원을 다시 골라 주세요.');
      const existing = await currentRoom(transaction, scope, actor.uid);
      if (existing) return result(existing);
      const reference = collection(scope, 'yongmo_rooms').doc(), atMs = now();
      const room = { id: reference.id, v: 1, status: 'waiting', hostUid: actor.uid, size: data.size, round: 0,
        participantUids: [actor.uid], members: [{ uid: actor.uid, name: actor.name }], seatOf: {}, game: null,
        deadlineMs: 0, revision: 1, createdAtMs: atMs, updatedAtMs: atMs, expiresAtMs: atMs + WAITING_MS };
      transaction.set(reference, room);
      transaction.set(playerRef(scope, actor.uid), { roomId: reference.id, updatedAtMs: atMs });
      return result(room);
    },

    async join(transaction, scope, actor, data) {
      const [room, existing] = await Promise.all([readRoom(transaction, scope, data.roomId), currentRoom(transaction, scope, actor.uid)]);
      if (existing?.id === room.id) return result(existing);
      if (room.participantUids.includes(actor.uid)) {
        // Already seated here with a lost pointer: put it back rather than seat the account twice.
        transaction.set(playerRef(scope, actor.uid), { roomId: room.id, updatedAtMs: now() });
        return result(room);
      }
      if (existing) fail('failed-precondition', '이미 다른 방에 있습니다. 그 방에서 나온 뒤 들어가 주세요.');
      if (room.status !== 'waiting') fail('failed-precondition', '이미 판이 시작된 방입니다.');
      if (room.members.length >= room.size) fail('failed-precondition', '자리가 모두 찼습니다.');
      const atMs = now();
      const update = { participantUids: [...room.participantUids, actor.uid], members: [...room.members, { uid: actor.uid, name: actor.name }],
        revision: room.revision + 1, updatedAtMs: atMs, expiresAtMs: atMs + WAITING_MS };
      transaction.update(roomRef(scope, room.id), update);
      transaction.set(playerRef(scope, actor.uid), { roomId: room.id, updatedAtMs: atMs });
      return result({ ...room, ...update });
    },

    async size(transaction, scope, actor, data) {
      const { YONGMO_MIN_PLAYERS, YONGMO_MAX_PLAYERS } = await loadCore();
      const room = await readRoom(transaction, scope, data.roomId);
      if (room.hostUid !== actor.uid || room.status !== 'waiting') fail('permission-denied', '방을 만든 사람만 인원을 바꿀 수 있습니다.');
      if (!Number.isInteger(data.size) || data.size < Math.max(YONGMO_MIN_PLAYERS, room.members.length) || data.size > YONGMO_MAX_PLAYERS) fail('invalid-argument', '인원을 다시 골라 주세요.');
      if (room.size === data.size) return result(room);
      const atMs = now(), update = { size: data.size, revision: room.revision + 1, updatedAtMs: atMs, expiresAtMs: atMs + WAITING_MS };
      transaction.update(roomRef(scope, room.id), update);
      return result({ ...room, ...update });
    },

    async start(transaction, scope, actor, data) {
      const core = await loadCore();
      const room = await readRoom(transaction, scope, data.roomId);
      seated(room, actor);
      if (room.status === 'playing') return result(room);
      if (room.hostUid !== actor.uid || room.status !== 'waiting') fail('permission-denied', '방을 만든 사람만 판을 시작할 수 있습니다.');
      if (room.members.length < MIN_HUMANS) fail('failed-precondition', '두 사람 이상 모여야 시작할 수 있습니다.');
      const taken = room.members.map((member) => member.name);
      const bots = shuffled(core.YONGMO_BOT_NAMES.filter((name) => !taken.includes(name)), random)
        .slice(0, room.size - room.members.length).map((name) => ({ name, bot: true }));
      // Seats are shuffled so the order people joined in says nothing.
      const seats = shuffled([...room.members.map((member) => ({ name: member.name, bot: false, uid: member.uid })), ...bots], random);
      const state = { game: core.createYongmoGame({ seats, rng: random }), rested: {} };
      const atMs = now(), started = { ...room, status: 'playing', round: room.round + 1,
        seatOf: Object.fromEntries(seats.flatMap((seat, index) => (seat.uid ? [[seat.uid, index]] : []))) };
      const update = { status: 'playing', round: started.round, seatOf: started.seatOf, game: plain(core.yongmoPublicView(state.game)),
        deadlineMs: atMs + PHASE_MS.draw, revision: room.revision + 1, updatedAtMs: atMs, expiresAtMs: atMs + PLAYING_MS };
      transaction.update(roomRef(scope, room.id), update);
      for (const uid of seatsOf(started)) transaction.set(seatRef(scope, room.id, uid), seatView(core, started, state, uid));
      transaction.set(vaultRef(scope, room.id), { round: started.round, game: plain(state.game), rested: {} });
      return result({ ...started, ...update });
    },

    async again(transaction, scope, actor, data) {
      const room = await readRoom(transaction, scope, data.roomId);
      seated(room, actor);
      if (room.status === 'waiting') return result(room);
      if (room.hostUid !== actor.uid || room.status !== 'finished') fail('permission-denied', '방을 만든 사람이 판이 끝난 뒤에 다시 열 수 있습니다.');
      const atMs = now(), update = { status: 'waiting', game: null, seatOf: {}, deadlineMs: 0,
        revision: room.revision + 1, updatedAtMs: atMs, expiresAtMs: atMs + WAITING_MS };
      transaction.update(roomRef(scope, room.id), update);
      transaction.delete(vaultRef(scope, room.id));
      return result({ ...room, ...update });
    },

    async leave(transaction, scope, actor, data) {
      const core = await loadCore();
      if (!identifier(data.roomId)) fail('invalid-argument', '방을 다시 확인해 주세요.');
      const [storedSnap, pointerSnap] = await Promise.all([transaction.get(roomRef(scope, data.roomId)), transaction.get(playerRef(scope, actor.uid))]);
      const stored = storedSnap.data();
      const member = open(stored, now()) && stored.participantUids.includes(actor.uid);
      // Every read comes before the first write of the transaction.
      const state = member && stored.status === 'playing' ? (await transaction.get(vaultRef(scope, data.roomId))).data() : null;
      // Only the pointer to this room is cleared: naming some other room must not
      // free the account to take a second seat while it still holds its first.
      if (pointerSnap.data()?.roomId === data.roomId) transaction.delete(playerRef(scope, actor.uid));
      if (!member) return result(null);
      const room = { ...stored, id: data.roomId }, atMs = now();
      const members = room.members.filter((member) => member.uid !== actor.uid);
      const participantUids = room.participantUids.filter((uid) => uid !== actor.uid);
      const base = { members, participantUids, revision: room.revision + 1, updatedAtMs: atMs,
        ...(room.hostUid === actor.uid && members.length ? { hostUid: members[0].uid } : {}) };
      if (!members.length) {
        transaction.update(roomRef(scope, room.id), { ...base, status: 'closed', deadlineMs: 0, expiresAtMs: atMs });
        return result(null);
      }
      if (room.status !== 'playing' || !state?.game) {
        transaction.update(roomRef(scope, room.id), base);
        return result(null);
      }
      // A seat left mid-game is played on by a bot, so the others can finish.
      const before = snapshot(core, room, state), seat = room.seatOf[actor.uid];
      state.game.seats[seat].bot = true;
      progress(core, state, false);
      const remaining = { ...room, ...base };
      delete before.seats[actor.uid];
      transaction.update(roomRef(scope, room.id), base);
      commit(transaction, scope, core, { ...remaining, revision: room.revision }, state, before);
      return result(null);
    },

    // Teachers and permitted staff see what is being played; nothing private.
    async rooms(transaction, scope, actor) {
      if (!actor.manager) fail('permission-denied', '게임 관리 권한이 필요합니다.');
      const atMs = now();
      const found = await transaction.get(collection(scope, 'yongmo_rooms').where('status', 'in', ['waiting', 'playing']).limit(50));
      return result(null, { rooms: found.docs.map((entry) => entry.data()).filter((room) => !expired(room, atMs)).map((room) => ({
        id: room.id, status: room.status, size: room.size, members: room.members.map((member) => text(member.name, 12)),
        phase: room.game?.phase || '', day: room.game?.day || 0, updatedAtMs: room.updatedAtMs })) });
    },

    async close(transaction, scope, actor, data) {
      if (!actor.canWrite) fail('permission-denied', '방을 닫을 권한이 없습니다.');
      if (!identifier(data.roomId)) fail('invalid-argument', '방을 다시 확인해 주세요.');
      const room = (await transaction.get(roomRef(scope, data.roomId))).data();
      if (!room || room.status === 'closed') return result(null);
      transaction.update(roomRef(scope, data.roomId), { status: 'closed', deadlineMs: 0, expiresAtMs: now(), revision: room.revision + 1, updatedAtMs: now() });
      return result(null);
    },
  };

  // The moves of a game in progress share one shape: load, apply, move on, commit.
  const moves = {
    pick(core, G, seat, data) {
      if (!Number.isInteger(data.slot) || data.slot < 0 || data.slot >= G.size) fail('invalid-argument', '투전을 다시 골라 주세요.');
      core.pickYongmoCard(G, seat, data.slot);
    },
    act(core, G, seat, data, state) {
      if (G.phase !== 'night' || !G.alive[seat]) return;
      if (data.target === -1) state.rested[seat] = true;
      else core.yongmoAct(G, seat, data.target);
    },
    speak: (core, G, seat, data) => core.yongmoSpeak(G, seat, data.speech),
    vote: (core, G, seat, data) => core.yongmoVote(G, seat, data.target),
    plead: (core, G, seat, data) => core.yongmoPlead(G, seat, data.speech),
    judge: (core, G, seat, data) => core.yongmoJudge(G, seat, data.jail),
    advance: () => {},
  };
  const play = async (transaction, scope, actor, data) => {
    const core = await loadCore();
    const room = await readRoom(transaction, scope, data.roomId);
    if (!room.participantUids.includes(actor.uid)) fail('permission-denied', '이 방의 참가자가 아닙니다.');
    if (room.status !== 'playing') return result(room);
    const state = (await transaction.get(vaultRef(scope, room.id))).data();
    if (!state?.game || state.round !== room.round) fail('failed-precondition', '판을 다시 확인해 주세요.');
    const seat = room.seatOf[actor.uid], G = state.game, before = snapshot(core, room, state);
    let force = false;
    if (data.action === 'advance') {
      // Only the phase the caller saw, and only once its time is really up.
      if (data.phase !== G.phase || data.day !== G.day || now() < room.deadlineMs) return result(room);
      force = true;
    } else {
      try {
        moves[data.action](core, G, seat, data, state);
      } catch (error) {
        if (error instanceof HttpsError) throw error;
        if (!SETTLED.includes(error?.code)) fail(error?.code === 'taken' ? 'aborted' : 'invalid-argument',
          error?.code === 'taken' ? '다른 사람이 먼저 뽑았습니다. 다른 투전을 골라 주세요.' : '지금은 할 수 없는 선택입니다.');
        return result(room);
      }
    }
    progress(core, state, force);
    return result(commit(transaction, scope, core, room, state, before));
  };

  const commandYongmoRoom = async (request) => {
    await assertSession(request);
    const scope = scopeFrom(request.data), data = request.data || {}, action = data.action;
    const command = Object.hasOwn(commands, action) ? commands[action] : Object.hasOwn(moves, action) ? play : null;
    if (!command) fail('invalid-argument', '알 수 없는 요청입니다.');
    const readOnly = action === 'lobby' || action === 'rooms';
    const response = await db.runTransaction(async (transaction) => {
      const actor = await authority(transaction, request, scope);
      return command(transaction, scope, actor, data);
    }, readOnly ? { readOnly: true } : undefined);
    if (action === 'create') await sweep(scope);
    return response;
  };

  return { commandYongmoRoom };
}

module.exports = { createYongmoHandlers };
