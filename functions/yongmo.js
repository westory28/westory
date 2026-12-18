// 용모파기(容貌疤記) rooms. One command endpoint beside the database plays the
// same rules and rule-based bots the solo browser uses (yongmoCore.mjs); no
// model is called. A room's full game lives in a server-only vault document:
// players are given the public record and their own seat's view, nothing more.
//
// Nothing runs on a timer here. The players' screens ask for a phase to end at
// its deadline, and for a seat to be handed to a bot at the moments the room
// lists when its phase opens (`awayChecks`); every other command checks too.
// A player at the screen who has not chosen yet says so once, shortly before
// their minute is up (`here`), so presence costs no steady traffic.
//
// The day's statements are fixed forms. Free text is kept to two places: the
// night's whisper among the bandits' side (`whisper`, below), kept in the vault
// and shown in those seats' own views, never in the room's public record; and
// the accused's own words during their plea (`line`, below), a few short lines
// the whole table reads. Everyone else writes a guess at night that never leaves
// their own screen, so typing at night gives nobody away
// (docs/reviews/yongmo-pagi-20261206.md). Votes are recorded as counts only.
//
// Room games also make the week's ranking by wins less losses (`ranking`, below): one
// small server-only document per week, added to once as a game ends. Solo
// games never reach the server, so they are never counted.
//
// Room games pay WIS (`settle`, below): each student on the winning side who saw
// the game out, for at most WIN_DAILY wins a day, and the week's ranks a teacher
// pays for once the week is over. The amounts are a teacher's setting. Payments
// go through the school's trusted wallet.
const { createHash } = require('node:crypto');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const { assertScoreWorkflowSession } = require('./scoreWorkflowGuard');
const { assertStudentMenuVisible } = require('./studentMenuVisibility');
const { createStudentWisWallet } = require('./studentWisWallet');
const { LIMIT, weekAt, studentLabel } = require('./weplayRankingStore');
const { normalizeTiers, amountForRank } = require('./weplayWeeklyRewards');

const ADMIN_EMAIL = 'westoria28@gmail.com';
const GAME_ID = 'yongmo-pagi';
const WAITING_MS = 10 * 60_000, PLAYING_MS = 15 * 60_000, FINISHED_MS = 10 * 60_000;
// A teacher picks the semester's pace (yongmoCore YONGMO_PACES); a game keeps
// the pace it began with. Rooms begun before paces existed keep the slow clock.
const paceOf = (core, settings) => (settings?.schemaVersion === 1 && Object.hasOwn(core.YONGMO_PACES, settings.pace)
  ? settings.pace : core.YONGMO_DEFAULT_PACE);
// A bot's plea is already written when its turn opens; this is the time to read it.
const BOT_PLEA_MS = 10_000;
const phaseMs = (core, G, state) => (G.phase === 'plea' && G.seats[G.accused]?.bot ? BOT_PLEA_MS
  : (core.YONGMO_PACES[state.pace] || core.YONGMO_PACES.slow)[G.phase]);
const MIN_HUMANS = 2;
// A seat that goes a minute (YONGMO_AWAY_MS) with something to do and no sign
// of its player is played by a bot. Its player may take it back; the third
// time it is the bot's for good, and the account is kept out of rooms a while.
const AWAY_STRIKES = 3, KEPT_OUT_MS = 30 * 60_000, CHECK_MARGIN_MS = 3_000;
// The week's room games score wins less losses, so more games raise only those
// who win more than they lose, and only those above even are listed.
// The ranking is read from its document at most once a minute per server,
// or at once for a player whose own game has just ended.
const RANKING_MS = 60_000;
// WIS a teacher may set: each winner of a room game, and the week's ranks. The
// week is paid as the other games' weekly rewards are (weplayWeeklyRewards.js):
// on or off, and tiers of rising ranks up to the 50th, each paying its ranks the
// same. 0 pays nothing. A game pays what was set when it began; a week pays what
// is set when it is settled. A setting saved before tiers (`weekly: [1st, 2nd,
// 3rd]`) reads as those three ranks, paid.
const REWARDS = { win: 100, weekly: [1000, 800, 500] };
const WIN_MAX = 10_000, WEEKLY_MAX = 100_000;
// A student is paid for at most this many wins a day (Korean time). A seat that
// had already reached it when its game began is left out of that game's order;
// the payment itself checks again, so the count never goes past it.
const WIN_DAILY = 5;
const dayOf = (atMs) => new Date(atMs + 9 * 3600000).toISOString().slice(0, 10);
const winsToday = (entry, day) => (entry?.day === day && Number.isSafeInteger(entry.count) && entry.count > 0 ? entry.count : 0);
const amountOf = (value, max, fallback) => (Number.isSafeInteger(value) && value >= 0 && value <= max ? value : fallback);
const weeklyOf = (stored) => {
  if (typeof stored?.enabled === 'boolean') {
    try {
      return { enabled: stored.enabled, tiers: normalizeTiers(stored.tiers) };
    } catch {
      // A setting that no longer reads pays nobody, never the first amounts.
      return { enabled: false, tiers: [] };
    }
  }
  return { enabled: true, tiers: REWARDS.weekly.map((fallback, index) =>
    ({ throughRank: index + 1, wis: amountOf(Array.isArray(stored) ? stored[index] : undefined, WEEKLY_MAX, fallback) })) };
};
const rewardsOf = (settings) => {
  const stored = settings?.schemaVersion === 1 ? settings.rewards : null;
  return { win: amountOf(stored?.win, WIN_MAX, REWARDS.win), weekly: weeklyOf(stored?.weekly) };
};
// A payment order (`yongmo_payouts`) is written with a game's end for its
// winners, and for the game's week. A game's winners are paid at once by the call that
// ended it; whatever is left (an order cut short, a week just over) is looked
// for at most every few minutes per server, after a lobby, a new room, a look
// at the ranking, or at once when a teacher opens the management screen.
const PAYOUT_LATER_MS = 2 * 60_000, PAYOUT_RETRY_MS = 15 * 60_000, PAYOUT_KEEP_MS = 7 * 86_400_000;
const WEEK_GRACE_MS = 10 * 60_000, SETTLE_CHECK_MS = 5 * 60_000, SETTLE_BUDGET_MS = 4_000;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const text = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
// The class as the other rankings print it ("1학년 2반").
const classLabelOf = (classroom) => {
  const grade = String(classroom.grade || '').replace(/학년$/, '').trim(), number = String(classroom.classNumber || '').replace(/반$/, '').trim();
  return /^\d{1,3}$/.test(grade) && /^\d{1,3}$/.test(number) ? `${Number(grade)}학년 ${Number(number)}반` : text(classroom.displayName, 60) || '학급';
};
const fail = (code, message) => { throw new HttpsError(code, message); };
const identifier = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const range = (size) => Array.from({ length: size }, (_, index) => index);
const plain = (value) => JSON.parse(JSON.stringify(value));
// How the ranking names a student, as their room pointer carries it.
const rankOf = (pointer, roomId) => {
  const rank = pointer?.roomId === roomId ? pointer.rank : null;
  return rank && typeof rank.label === 'string' && identifier(rank.classId) && typeof rank.classLabel === 'string'
    ? { label: text(rank.label, 40), classId: rank.classId, classLabel: text(rank.classLabel, 60) } : null;
};
// The week's players above even, best score (wins − losses) first; for the same
// score, more wins (so more games). `classes` are those the listed players belong to.
const standings = (players) => {
  const rows = [], classes = new Map();
  let updatedAtMs = 0;
  for (const [uid, entry] of Object.entries(players || {})) {
    const games = Number(entry?.games), wins = Math.min(games, Number(entry?.wins) || 0);
    if (!identifier(uid) || !Number.isSafeInteger(games) || !Number.isSafeInteger(wins) || wins * 2 <= games || !identifier(entry.classId)) continue;
    const [, number = '', name = ''] = /^(?:(\d+)번\s+)?(.*)$/.exec(text(entry.label, 40)) || [];
    const classLabel = text(entry.classLabel, 60), parts = /^(\d+)학년\s+(\d+)반$/.exec(classLabel);
    rows.push({ uid, classId: entry.classId, classLabel, name: name || '학생', number, games, wins,
      studentId: parts && number ? `${parts[1]}${parts[2].padStart(2, '0')}${number.padStart(2, '0')}` : number,
      score: wins * 2 - games });
    classes.set(entry.classId, classLabel);
    updatedAtMs = Math.max(updatedAtMs, Number(entry.atMs) || 0);
  }
  rows.sort((a, b) => b.score - a.score || b.wins - a.wins || a.uid.localeCompare(b.uid));
  return { rows, updatedAtMs, classes: [...classes].map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ko', { numeric: true }) || a.id.localeCompare(b.id)) };
};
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
const SETTLED = ['phase', 'picked', 'spoke', 'voted', 'hurried'];
const settled = (code) => { throw Object.assign(new Error(code), { code }); };
// What a person still owes the table in this phase. The same test for every
// role, so knowing who still owes says nothing of anyone's card.
const owes = (G, state, seat) => {
  if (G.seats[seat].bot) return false;
  switch (G.phase) {
    case 'draw': return G.picks[seat] === -1;
    case 'night': return G.alive[seat] && G.acts[seat] === undefined && !state.rested[seat];
    case 'talk': return G.alive[seat] && !G.spoke[seat];
    case 'vote': return G.alive[seat] && G.votes[seat] === undefined;
    case 'plea': return seat === G.accused && !G.pleaded;
    case 'judge': return G.alive[seat] && seat !== G.accused && G.judges[seat] === undefined;
    default: return false;
  }
};
// Phases a room may cut short together. The night always runs its full time,
// and the accused's last word is theirs to end (user's instruction, 2026-12-18:
// the others could skip the plea).
const DAY_PHASES = ['talk', 'vote', 'judge'];
const stageOf = (G) => `${G.phase}/${G.day}`;
// Who has a say in cutting this stage short: the living people, but not the
// accused at their own judgment.
const hurries = (G, seat) => G.alive[seat] && !G.seats[seat].bot && !(G.phase === 'judge' && seat === G.accused);
// `state.hurry` lists the seats that asked to move on from this stage. More
// than half of those with a say asking ends the stage, as its deadline would.
const rushed = (G, state) => {
  const asked = hurryCount(G, state);
  return !!asked && asked.count * 2 > asked.of;
};
// The bandits' side whispers by night: the bandits, and a mole once it has
// found them, while alive. Each says at most DEN_NIGHT short lines a night;
// the game keeps the last DEN_KEEP, and a mole joining later reads them too.
const DEN_TEXT = 40, DEN_NIGHT = 6, DEN_KEEP = 40;
const inDen = (G, seat) => !!G.alive[seat] && (G.roles[seat] === 'bandit' || (G.roles[seat] === 'mole' && !!G.contact));
// The fallen talk among themselves while the game goes on, whatever their side:
// they can no longer act, and nothing they say reaches the living. Each says at
// most GHOST_DAY lines a day; the game keeps the last GHOST_KEEP for them.
const GHOST_DAY = 8, GHOST_KEEP = 40;
// A line written by hand comes with a key its screen chose for it, the same
// each time that line is sent again: a second press of 보내기, or a try after
// an answer that never came. The vault keeps each seat's last kept key, and a
// line bearing it is answered as kept and written no second time (user's
// report, 2026-12-18: lines went out twice). The answer each kind gives when kept:
const LINE_KEPT = { whisper: 'whispered', line: 'lined', ghost: 'ghosted', chat: 'chatted' };
const lineKey = (data) => (Object.hasOwn(LINE_KEPT, data.action) && typeof data.key === 'string'
  && /^[A-Za-z0-9_-]{8,40}$/.test(data.key) ? data.key : '');
// What players wrote themselves in a game, in the order of its days: the
// bandits' whispers by night, then the day's talk and the accused's lines, and
// the fallen's talk. Kept for the teachers once the game is over (user's
// instruction, 2026-12-15: the table is told its talk stays on the server and
// that abusing a friend in it is a matter for the school's guidance).
const TALK_KINDS = ['den', 'day', 'plea', 'ghost'];
const talkOf = (G, state) => [
  ...(Array.isArray(state.den) ? state.den : []).map((entry) => ({ kind: 'den', ...entry })),
  ...(G.chat || []).map((entry) => ({ kind: 'day', ...entry })),
  ...(G.lines || []).map((entry) => ({ kind: 'plea', ...entry })),
  ...(Array.isArray(state.ghosts) ? state.ghosts : []).map((entry) => ({ kind: 'ghost', ...entry })),
].map((entry, order) => ({ kind: entry.kind, day: entry.day, seat: entry.seat, text: String(entry.text || ''), order }))
  .sort((a, b) => a.day - b.day || TALK_KINDS.indexOf(a.kind) - TALK_KINDS.indexOf(b.kind) || a.order - b.order)
  .map(({ order, ...entry }) => entry);
// Tables seat five, nine or twelve (user's instruction, 2026-12-15).
const TALK_LIST = 30;
const SIZE_ASK = '인원은 5명, 9명, 12명 가운데에서 골라 주세요.';
const amongGhosts = (G, seat) => G.alive[seat] === false && G.phase !== 'draw' && G.phase !== 'end';
// How many of those with a say have asked to move on from this stage, for every
// screen. Once anyone has asked, the count stays (0 when those who asked have
// left or been handed to a bot) so a screen never keeps one that no longer holds.
const hurryCount = (G, state) => {
  if (!DAY_PHASES.includes(G.phase) || state.hurry?.stage !== stageOf(G)) return null;
  const people = range(G.size).filter((seat) => hurries(G, seat));
  const count = state.hurry.seats.filter((seat) => people.includes(seat)).length;
  return { stage: stageOf(G), count, of: people.length };
};
// How many of the living people are done with the night, chosen or resting,
// for every screen (user's instruction, 2026-12-18: the night's count shown like
// the day's asks). Everyone owes the night something, so the count tells nothing
// of anyone's card; the night still runs its full time.
const nightCount = (G, state) => {
  if (G.phase !== 'night') return null;
  const people = range(G.size).filter((seat) => G.alive[seat] && !G.seats[seat].bot);
  return { day: G.day, count: people.filter((seat) => !owes(G, state, seat)).length, of: people.length };
};
// The role a person had in their last game, or '' (see `roleRef`).
const lastRoleOf = (data) => (typeof data?.role === 'string' && /^[a-z]{1,20}$/.test(data.role) ? data.role : '');
// One line of plain text: no line breaks, invisible, format or direction
// marks, no blank Hangul fillers, at most two marks stacked on a letter, cut
// by characters so a pair of halves is never split.
const words = (value) => Array.from(String(value || '')
  .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\u034f\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2800\u3164\uffa0]/gu, ' ')
  .replace(/(\p{M}{2})\p{M}+/gu, '$1')
  .replace(/\s+/g, ' ').trim()).slice(0, DEN_TEXT).join('').trim();
// `state.watch[seat]` follows each person: `idle` is the time gone without
// movement while owing something, counted up to `since`; `base` is what it was
// when the phase opened, which is all the seat itself is told.
const watching = (state, seat) => state.watch?.[seat];
/** Counts the time each owing seat has gone without movement, up to `atMs`. */
const tick = (G, state, atMs) => {
  for (const seat of range(G.size)) {
    const entry = watching(state, seat);
    if (!entry || !owes(G, state, seat) || atMs <= entry.since) continue;
    entry.idle += atMs - entry.since;
    entry.since = atMs;
  }
};
/** A phase opens: the owing seats start counting from now. Returns the times a seat may fall due before the deadline. */
const opened = (core, G, state, atMs, deadlineMs) => {
  const due = new Set();
  for (const seat of range(G.size)) {
    const entry = watching(state, seat);
    if (!entry) continue;
    const owing = G.phase !== 'end' && owes(G, state, seat);
    entry.base = owing ? entry.idle : 0;
    if (!owing) continue;
    entry.since = atMs;
    // A seat falling due in the last seconds is handled by the deadline itself.
    const at = atMs + core.YONGMO_AWAY_MS - entry.idle;
    if (at < deadlineMs - CHECK_MARGIN_MS) due.add(at);
  }
  return [...due].sort((a, b) => a - b);
};

function createYongmoHandlers({ db, assertSession = assertScoreWorkflowSession, now = Date.now, random = Math.random, settleBudgetMs = SETTLE_BUDGET_MS }) {
  let coreModule;
  const loadCore = () => (coreModule ||= import('./yongmoCore.mjs'));
  const scopeFrom = (data) => {
    if (typeof data?.year !== 'string' || !/^\d{4}$/.test(data.year) || !['1', '2'].includes(data.semester)) fail('invalid-argument', '현재 학기 정보를 확인해 주세요.');
    return { year: data.year, semester: data.semester, id: `${data.year}-${data.semester}` };
  };
  const collection = (scope, name) => db.collection(`years/${scope.year}/semesters/${scope.semester}/${name}`);
  const roomRef = (scope, roomId) => collection(scope, 'yongmo_rooms').doc(roomId);
  const vaultRef = (scope, roomId) => roomRef(scope, roomId).collection('vault').doc('game');
  // A game's talk outlives its room, for the semester; only teachers read it, through `talk`.
  const keepTalk = (transaction, scope, room, state, atMs) => {
    const G = state?.game, lines = G ? talkOf(G, state) : [];
    if (!lines.length) return;
    const uidOf = Object.fromEntries(Object.entries(room.seatOf || {}).map(([uid, seat]) => [seat, uid]));
    transaction.set(collection(scope, 'yongmo_talk').doc(`${room.id}_${room.round}`), {
      schemaVersion: 1, roomId: room.id, round: room.round, size: G.size, winner: G.winner || '', ended: G.phase === 'end', endedAtMs: atMs,
      seats: G.seats.map((seat, index) => ({ name: text(seat.name, 12), ...(uidOf[index] ? { uid: uidOf[index] } : { bot: true }),
        ...(state.roster?.[index] ? { label: state.roster[index].label, classLabel: state.roster[index].classLabel } : {}) })),
      lines,
    });
  };
  const seatRef = (scope, roomId, uid) => roomRef(scope, roomId).collection('seats').doc(uid);
  const playerRef = (scope, uid) => collection(scope, 'yongmo_players').doc(uid);
  // Server-only: no rule opens it. Read once when a game begins, and by the management screen.
  const settingsRef = (scope) => collection(scope, 'yongmo_settings').doc(GAME_ID);
  // Server-only too: the week's games and wins of each student who played in a room.
  const rankingRef = (scope, weekId) => collection(scope, 'yongmo_rankings').doc(weekId);
  // Server-only: the WIS orders of games and weeks (`settle`, below).
  const payoutRef = (scope, id) => collection(scope, 'yongmo_payouts').doc(id);
  // Server-only: how many wins each student has been paid for today ({ day, count }).
  const prizeRef = (scope, uid) => collection(scope, 'yongmo_prizes').doc(uid);
  // Server-only: the role each person was dealt in their last room game ({ role, atMs }),
  // so the next deal can give them another where a strip allows (`last` in the vault).
  const roleRef = (scope, uid) => collection(scope, 'yongmo_roles').doc(uid);
  // The last read of each week's ranking, kept on this server for a minute.
  const boards = new Map();
  const wallet = createStudentWisWallet({ db, actorUid: 'system:yongmo' });
  // The orders a command's transaction wrote, to be paid once it is in.
  const orders = new WeakMap();
  // When this server next looks for unfinished orders, by semester.
  const checks = new Map();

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
    return { uid, manager: false, canWrite: false, name: text(enrollment.studentName || profile.name || profile.studentName, 12) || '학생',
      rank: { label: text(studentLabel(profile, enrollment), 40), classId: enrollment.classId, classLabel: classLabelOf(classroom) } };
  };
  // The small server-only document that says which room an account is in. A
  // student's also carries how the ranking names them, so a game's start reads
  // its people from these alone.
  const pointerOf = (actor, roomId, atMs) => ({ roomId, updatedAtMs: atMs, ...(actor.rank ? { rank: actor.rank } : {}) });

  const summary = (room) => ({ id: room.id, host: text(room.members.find((member) => member.uid === room.hostUid)?.name, 12), count: room.members.length, size: room.size });
  const seatsOf = (room) => room.participantUids.filter((uid) => Number.isInteger(room.seatOf?.[uid]));
  const seatView = (core, room, state, uid) => {
    const seat = room.seatOf[uid], idle = watching(state, seat)?.base || 0;
    // `den`: the side's whispers, only at night and only to the side.
    const den = state.game.phase === 'night' && inDen(state.game, seat) ? state.den || [] : null;
    // `ghosts`: what the fallen have said, only to the fallen.
    const ghosts = amongGhosts(state.game, seat) ? state.ghosts || [] : null;
    // `idle`: how long this seat had already gone without movement when the phase opened.
    // `prize`: at the end, the WIS this seat is paid for the win.
    // `capped`: at the end, a winner left unpaid because today's wins were all paid for.
    return { seat, round: room.round, rested: !!state.rested[seat], me: plain(core.yongmoPrivateView(state.game, seat)),
      ...(idle ? { idle } : {}), ...(den ? { den } : {}), ...(ghosts ? { ghosts } : {}), ...(state.prized?.includes(seat) ? { prize: state.prize } : {}),
      ...(state.maxed?.includes(seat) ? { capped: WIN_DAILY } : {}) };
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
        // The night always runs its full time: an early dawn would tell the
        // table that whoever had something to do has done it.
        if (!force) break;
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
  // Seats that went a minute owing something with no movement: a bot plays them from now on.
  const takeOver = (core, G, state) => {
    const taken = [];
    for (const seat of range(G.size)) {
      const entry = watching(state, seat);
      if (!entry || entry.idle < core.YONGMO_AWAY_MS || !owes(G, state, seat)) continue;
      const away = (G.seats[seat].away || 0) + 1;
      Object.assign(G.seats[seat], { bot: true, away }, away >= AWAY_STRIKES ? { gone: true } : {});
      delete state.watch[seat];
      // The bot answers what the person owed: today's word, or the accused's last word.
      if (G.phase === 'talk') {
        if (!G.order.includes(seat)) G.order.push(seat);
        while (core.yongmoBotSpeak(G, random) !== -1);
      }
      if (G.phase === 'plea') core.yongmoBotPlea(G, random);
      taken.push(seat);
    }
    return taken;
  };
  // A game has ended: each student seated at its start adds a game to the
  // week's ranking, and a win if their side won. A win is kept only by those
  // who saw the game out; whoever left or was sent away has lost it. No read:
  // the counts are added on the server, and the week's order is kept open for
  // its paid ranks. Returns the seats that won.
  const record = (transaction, scope, core, room, state, atMs) => {
    const G = state.game, players = {}, won = [];
    for (const [seat, entry] of Object.entries(state.roster || {})) {
      const stayed = room.participantUids.includes(entry.uid) && !G.seats[seat]?.gone;
      const wins = stayed && !!G.winner && core.yongmoTeam(G.roles[seat]) === G.winner;
      players[entry.uid] = { label: entry.label, classId: entry.classId, classLabel: entry.classLabel,
        games: FieldValue.increment(1), wins: FieldValue.increment(wins ? 1 : 0), atMs };
      if (wins) won.push(Number(seat));
    }
    if (!Object.keys(players).length) return won;
    const week = weekAt(atMs);
    transaction.set(rankingRef(scope, week.id), { schemaVersion: 1, week, updatedAtMs: atMs, players }, { merge: true });
    transaction.set(payoutRef(scope, `week_${week.id}`), { schemaVersion: 1, kind: 'week', status: 'open', week,
      activityType: 'weplay_rank_reward', source: `yongmo_week_${week.id}`, label: `용모파기 ${week.id} 주간`,
      dueAtMs: week.endsAtMs + WEEK_GRACE_MS }, { merge: true });
    boards.delete(`${scope.id}/${week.id}`);
    return won;
  };
  // Writes only what changed: the public record, each seat's own view, the vault.
  // `extra` carries changes to the room's membership made in the same step.
  const commit = (transaction, scope, core, room, state, before, extra = {}) => {
    const G = state.game, atMs = now(), update = { ...extra };
    if (`${G.phase}/${G.day}` !== before.stage) {
      const deadlineMs = G.phase === 'end' ? 0 : atMs + phaseMs(core, G, state);
      update.status = G.phase === 'end' ? 'finished' : 'playing';
      update.deadlineMs = deadlineMs;
      update.phaseAtMs = G.phase === 'end' ? 0 : atMs;
      update.expiresAtMs = atMs + (G.phase === 'end' ? FINISHED_MS : PLAYING_MS);
      if (state.watch) update.awayChecks = opened(core, G, state, atMs, deadlineMs);
    }
    // Once the strips are turned, each person's role is kept for their next deal.
    if (before.stage.startsWith('draw/') && G.phase !== 'draw') {
      for (const [uid, seat] of Object.entries(room.seatOf || {})) {
        if (G.roles[seat]) transaction.set(roleRef(scope, uid), { role: G.roles[seat], atMs });
      }
    }
    if (G.phase === 'end' && !before.stage.startsWith('end/')) {
      const won = record(transaction, scope, core, room, state, atMs);
      keepTalk(transaction, scope, room, state, atMs);
      // The winners are paid what the game began with, once this transaction is
      // in; those already paid for today's wins when it began are not.
      const paid = state.prize > 0 ? won.filter((seat) => !state.capped?.includes(seat)) : [];
      const maxed = state.prize > 0 ? won.filter((seat) => state.capped?.includes(seat)) : [];
      if (maxed.length) state.maxed = maxed;
      if (paid.length) {
        state.prized = paid;
        const id = `win_${room.id}_${room.round}`;
        transaction.set(payoutRef(scope, id), { schemaVersion: 1, kind: 'win', status: 'settling', roomId: room.id, round: room.round,
          activityType: 'weplay_reward', source: `yongmo_${room.id}_${room.round}`, label: '용모파기 방 대전 승리',
          winners: paid.map((seat) => ({ uid: state.roster[seat].uid, amount: state.prize })),
          createdAtMs: atMs, dueAtMs: atMs + PAYOUT_LATER_MS });
        orders.get(transaction)?.push(id);
      }
    }
    const after = snapshot(core, room, state);
    if (after.pub !== before.pub) update.game = JSON.parse(after.pub);
    // Each ask to move on is shown to the table as it is counted. A count for a
    // stage gone by is left as it is: the screens show only the current one's.
    const counted = hurryCount(G, state), asked = counted && { round: room.round, ...counted };
    if (asked && !['round', 'stage', 'count', 'of'].every((key) => room.hurry?.[key] === asked[key])) update.hurry = asked;
    const done = nightCount(G, state), slept = done && { round: room.round, ...done };
    if (slept && !['round', 'day', 'count', 'of'].every((key) => room.slept?.[key] === slept[key])) update.slept = slept;
    for (const uid of seatsOf(room)) {
      if (after.seats[uid] !== before.seats[uid]) transaction.set(seatRef(scope, room.id, uid), JSON.parse(after.seats[uid]));
    }
    transaction.set(vaultRef(scope, room.id), { round: room.round, game: plain(G), rested: state.rested,
      ...(state.pace ? { pace: state.pace } : {}), ...(state.watch ? { watch: state.watch } : {}),
      ...(state.hurry?.stage === stageOf(G) ? { hurry: state.hurry } : {}), ...(state.den?.length ? { den: state.den } : {}),
      ...(state.ghosts?.length ? { ghosts: state.ghosts } : {}), ...(state.ghostSaid ? { ghostSaid: state.ghostSaid } : {}),
      ...(state.sent ? { sent: state.sent } : {}), ...(state.last ? { last: state.last } : {}),
      ...(state.roster ? { roster: state.roster } : {}), ...(state.prize ? { prize: state.prize } : {}),
      ...(state.capped ? { capped: state.capped } : {}), ...(state.prized ? { prized: state.prized } : {}),
      ...(state.maxed ? { maxed: state.maxed } : {}) });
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
  // The open room this account is still in, if any, and until when it is kept
  // out of rooms (0 when it is not). Both live in the same small document.
  // Teachers and staff are never kept out, whatever an older room recorded.
  const standing = async (transaction, scope, actor) => {
    const { uid } = actor;
    const pointer = (await transaction.get(playerRef(scope, uid))).data() || {};
    const keptOutUntilMs = !actor.manager && pointer.bannedUntilMs > now() ? pointer.bannedUntilMs : 0;
    if (!identifier(pointer.roomId)) return { room: null, keptOutUntilMs };
    const room = (await transaction.get(roomRef(scope, pointer.roomId))).data();
    return { room: open(room, now()) && room.participantUids.includes(uid) ? { ...room, id: pointer.roomId } : null, keptOutUntilMs };
  };
  const keptOut = (untilMs) => fail('failed-precondition',
    `자리를 세 번 비워 ${Math.max(1, Math.ceil((untilMs - now()) / 60_000))}분 뒤에 다시 여럿이 하기에 들어올 수 있습니다.`);
  const member = (actor) => ({ uid: actor.uid, name: actor.name, ...(actor.manager ? { staff: true } : {}) });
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

  // One winner of an order, in a transaction of their own: the trusted wallet
  // posts one balance per transaction. The receipt makes it once only; an
  // account that is gone, or a game won after today's wins were all paid for, is
  // noted as skipped, never paid to anyone else.
  const receiptOf = (scope, order, winner) => collection(scope, 'point_transactions').doc(`${order.activityType}_${order.source}_${winner.uid}`);
  // The receipts of an order's winners, in one read; nothing if they cannot be read.
  const receipts = async (scope, order) => {
    try {
      return await db.getAll(...order.winners.map((winner) => receiptOf(scope, order, winner)));
    } catch {
      return [];
    }
  };
  const pay = (scope, order, winner) => db.runTransaction(async (transaction) => {
    const atMs = now(), activityType = order.activityType, sourceId = `${order.source}_${winner.uid}`;
    if (!['weplay_reward', 'weplay_rank_reward'].includes(activityType) || !identifier(winner.uid)
      || !Number.isSafeInteger(winner.amount) || winner.amount <= 0 || winner.amount > WEEKLY_MAX) fail('failed-precondition', '지급 내용을 확인해 주세요.');
    const receiptRef = receiptOf(scope, order, winner);
    const daily = order.kind === 'win', day = dayOf(atMs);
    const [receipt, profileSnap, prizeSnap] = await transaction.getAll(receiptRef, db.doc(`users/${winner.uid}`),
      ...(daily ? [prizeRef(scope, winner.uid)] : []));
    if (receipt.exists) return receipt.data().status === 'skipped' ? 'skipped' : 'paid';
    const profile = profileSnap.data();
    if (!profile || profile.role !== 'student' || profile.isDeleted || profile.deletedAt || profile.weplayDeletionPending
      || (profile.registrationApprovalStatus !== undefined && profile.registrationApprovalStatus !== 'APPROVED')) {
      transaction.create(receiptRef, { status: 'skipped', reason: 'inactive-account', amount: 0, sourceId, createdBy: 'system:yongmo', createdAtMs: atMs });
      return 'skipped';
    }
    const used = daily ? winsToday(prizeSnap.data(), day) : 0;
    if (daily && used >= WIN_DAILY) {
      transaction.create(receiptRef, { status: 'skipped', reason: 'daily-limit', amount: 0, sourceId, createdBy: 'system:yongmo', createdAtMs: atMs });
      return 'skipped';
    }
    const loaded = await wallet.read(transaction, scope, winner.uid);
    const reason = order.kind === 'week' ? `${order.label} ${winner.rank}위` : order.label;
    const balance = wallet.write(transaction, scope, winner.uid, winner.amount, activityType, sourceId, reason, loaded, receiptRef.path);
    transaction.create(receiptRef, { uid: winner.uid, type: activityType, activityType, delta: winner.amount, balanceAfter: balance,
      sourceId, sourceLabel: reason, policyId: 'yongmo:1', createdBy: 'system:yongmo', targetDate: day, targetMonth: day.slice(0, 7),
      createdAt: Timestamp.fromMillis(atMs), canonical: true, settledAtMs: atMs,
      ...(order.kind === 'week' ? { weekId: order.week.id, rank: winner.rank } : { roomId: order.roomId, round: order.round }) });
    if (daily) transaction.set(prizeRef(scope, winner.uid), { day, count: used + 1, updatedAtMs: atMs });
    return 'paid';
  });
  // Pays an order to the end. A week's order first fixes its paid ranks, as the
  // ranking stands once the week is over, at the setting then. A payment
  // that fails leaves the order to be tried again later, for a week at most.
  // `early` pays a game's order at once, before it falls due. A week's list
  // (up to 50) is paid a few seconds at a time: someone is waiting on the call,
  // and the rest is due at once for the next check.
  const settle = async (scope, id, early = false) => {
    const ref = payoutRef(scope, id);
    const order = await db.runTransaction(async (transaction) => {
      const atMs = now(), stored = (await transaction.get(ref)).data();
      if (!stored || !['open', 'settling'].includes(stored.status)) return null;
      if (!early && !(stored.dueAtMs <= atMs)) return null;
      if (stored.status === 'settling') return { ...stored, resumed: true };
      const [settingsSnap, rankingSnap] = await transaction.getAll(settingsRef(scope), rankingRef(scope, stored.week.id));
      const { weekly } = rewardsOf(settingsSnap.data());
      const tiers = weekly.enabled ? weekly.tiers : [];
      const winners = standings(rankingSnap.data()?.players).rows.slice(0, tiers.at(-1)?.throughRank || 0)
        .map((row, index) => ({ uid: row.uid, rank: index + 1, amount: amountForRank(tiers, index + 1) })).filter((winner) => winner.amount > 0);
      if (!winners.length) {
        transaction.update(ref, { status: 'paid', winners, paid: 0, skipped: 0, settledAtMs: atMs, dueAtMs: FieldValue.delete() });
        return null;
      }
      transaction.update(ref, { status: 'settling', winners, frozenAtMs: atMs });
      return { ...stored, status: 'settling', winners };
    });
    if (!order) return;
    // A week's order picked up again first looks at its receipts in one read,
    // so each run goes on from those still unpaid.
    const done = order.resumed && order.kind === 'week' ? await receipts(scope, order) : [];
    let paid = 0, skipped = 0, failed = 0, left = 0, tried = 0;
    const startedMs = now();
    for (const [index, winner] of order.winners.entries()) {
      if (done[index]?.exists) {
        if (done[index].data().status === 'skipped') skipped += 1;
        else paid += 1;
        continue;
      }
      // At least one payment a run, then only while the budget lasts.
      if (order.kind === 'week' && tried && now() - startedMs > settleBudgetMs) {
        left += 1;
        continue;
      }
      tried += 1;
      try {
        if ((await pay(scope, order, winner)) === 'paid') paid += 1;
        else skipped += 1;
      } catch (error) {
        failed += 1;
        console.warn('yongmo payout deferred', id, error?.code || error?.message);
      }
    }
    // A refusal is tried again for a week from the first one, however late that came.
    await db.runTransaction(async (transaction) => {
      const atMs = now(), latest = (await transaction.get(ref)).data();
      if (latest?.status !== 'settling') return;
      const failingSinceMs = Number.isSafeInteger(latest.failingSinceMs) ? latest.failingSinceMs : atMs;
      if (!failed && !left) transaction.update(ref, { status: 'paid', paid, skipped, settledAtMs: atMs, dueAtMs: FieldValue.delete() });
      else if (!failed) transaction.update(ref, { dueAtMs: atMs });
      else if (!left && atMs - failingSinceMs >= PAYOUT_KEEP_MS) transaction.update(ref, { status: 'failed', paid, skipped, failed, settledAtMs: atMs, dueAtMs: FieldValue.delete() });
      else transaction.update(ref, { dueAtMs: atMs + PAYOUT_RETRY_MS, failed, failingSinceMs });
    });
  };
  // Finds orders that are due, at most every few minutes per server and
  // semester (or at once for a teacher's management screen): one indexed read
  // when there is nothing to do. A failure never fails the player's command.
  const settleDue = async (scope, force = false) => {
    const atMs = now();
    if (!force && (checks.get(scope.id) || 0) > atMs) return;
    checks.set(scope.id, atMs + SETTLE_CHECK_MS);
    let due = [];
    try {
      due = (await collection(scope, 'yongmo_payouts').where('dueAtMs', '<=', atMs).orderBy('dueAtMs').limit(3).get()).docs;
    } catch (error) {
      console.warn('yongmo payouts unchecked', error?.code || error?.message);
    }
    for (const entry of due) {
      // The caller is waiting: what does not fit in a few seconds is left for the next check.
      if (now() - atMs > SETTLE_BUDGET_MS) break;
      await settle(scope, entry.id).catch((error) => console.warn('yongmo payouts deferred', entry.id, error?.code || error?.message));
    }
  };

  const commands = {
    lobby: (transaction, scope, actor) => Promise.all([standing(transaction, scope, actor), waitingRooms(transaction, scope)])
      .then(([{ room, keptOutUntilMs }, rooms]) => result(room, { rooms: room ? [] : rooms, name: actor.name,
        ...(keptOutUntilMs ? { keptOutUntilMs } : {}) })),

    async create(transaction, scope, actor, data) {
      const { YONGMO_SIZES } = await loadCore();
      if (!YONGMO_SIZES.includes(data.size)) fail('invalid-argument', SIZE_ASK);
      const { room: existing, keptOutUntilMs } = await standing(transaction, scope, actor);
      if (existing) return result(existing);
      if (keptOutUntilMs) keptOut(keptOutUntilMs);
      const reference = collection(scope, 'yongmo_rooms').doc(), atMs = now();
      const room = { id: reference.id, v: 1, status: 'waiting', hostUid: actor.uid, size: data.size, round: 0,
        participantUids: [actor.uid], members: [member(actor)], seatOf: {}, game: null,
        deadlineMs: 0, revision: 1, createdAtMs: atMs, updatedAtMs: atMs, expiresAtMs: atMs + WAITING_MS };
      transaction.set(reference, room);
      transaction.set(playerRef(scope, actor.uid), pointerOf(actor, reference.id, atMs));
      return result(room);
    },

    async join(transaction, scope, actor, data) {
      const [room, { room: existing, keptOutUntilMs }] = await Promise.all([readRoom(transaction, scope, data.roomId), standing(transaction, scope, actor)]);
      if (existing?.id === room.id) return result(existing);
      if (room.participantUids.includes(actor.uid)) {
        // Already seated here with a lost pointer: put it back rather than seat the account twice.
        transaction.set(playerRef(scope, actor.uid), pointerOf(actor, room.id, now()));
        return result(room);
      }
      if (existing) fail('failed-precondition', '이미 다른 방에 있습니다. 그 방에서 나온 뒤 들어가 주세요.');
      if (keptOutUntilMs) keptOut(keptOutUntilMs);
      if (room.status !== 'waiting') fail('failed-precondition', '이미 판이 시작된 방입니다.');
      if (room.members.length >= room.size) fail('failed-precondition', '자리가 모두 찼습니다.');
      const atMs = now();
      const update = { participantUids: [...room.participantUids, actor.uid], members: [...room.members, member(actor)],
        revision: room.revision + 1, updatedAtMs: atMs, expiresAtMs: atMs + WAITING_MS };
      transaction.update(roomRef(scope, room.id), update);
      transaction.set(playerRef(scope, actor.uid), pointerOf(actor, room.id, atMs));
      return result({ ...room, ...update });
    },

    async size(transaction, scope, actor, data) {
      const { YONGMO_SIZES } = await loadCore();
      const room = await readRoom(transaction, scope, data.roomId);
      if (room.hostUid !== actor.uid || room.status !== 'waiting') fail('permission-denied', '방을 만든 사람만 인원을 바꿀 수 있습니다.');
      if (!YONGMO_SIZES.includes(data.size)) fail('invalid-argument', SIZE_ASK);
      if (data.size < room.members.length) fail('invalid-argument', '이미 들어온 사람보다 적은 인원은 고를 수 없습니다.');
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
      // A room made while other sizes were offered waits for one of these.
      if (!core.YONGMO_SIZES.includes(room.size)) fail('failed-precondition', SIZE_ASK);
      // The semester's pace and rules, and how the ranking names each student
      // at the table (teachers and staff are not ranked): all read once, here.
      // Also how many wins each student has been paid for today, and the role
      // each person had last time, in the same read.
      const students = room.members.filter((member) => !member.staff);
      const [settingsSnap, ...snaps] = await transaction.getAll(settingsRef(scope),
        ...students.map((member) => playerRef(scope, member.uid)), ...students.map((member) => prizeRef(scope, member.uid)),
        ...room.members.map((member) => roleRef(scope, member.uid)));
      const lastRoles = new Map(room.members.map((member, index) => [member.uid, lastRoleOf(snaps[students.length * 2 + index].data())]));
      const settings = settingsSnap.data(), pace = paceOf(core, settings), prize = rewardsOf(settings).win;
      const ranks = new Map(students.map((member, index) => [member.uid, rankOf(snaps[index].data(), room.id)]));
      const today = dayOf(now());
      const spent = new Set(students.filter((member, index) => winsToday(snaps[students.length + index].data(), today) >= WIN_DAILY)
        .map((member) => member.uid));
      const taken = room.members.map((member) => member.name);
      const bots = shuffled(core.YONGMO_BOT_NAMES.filter((name) => !taken.includes(name)), random)
        .slice(0, room.size - room.members.length).map((name) => ({ name, bot: true }));
      // Seats are shuffled so the order people joined in says nothing.
      const seats = shuffled([...room.members.map((member) => ({ name: member.name, bot: false, uid: member.uid })), ...bots], random);
      const atMs = now();
      const roster = Object.fromEntries(seats.flatMap((seat, index) => (seat.uid && ranks.get(seat.uid) ? [[index, { uid: seat.uid, ...ranks.get(seat.uid) }]] : [])));
      const capped = Object.keys(roster).map(Number).filter((seat) => spent.has(roster[seat].uid));
      const last = Object.fromEntries(seats.flatMap((seat, index) => (seat.uid && lastRoles.get(seat.uid) ? [[index, lastRoles.get(seat.uid)]] : [])));
      const state = { game: core.createYongmoGame({ seats, rng: random, rules: core.yongmoTableRules(settings) }), rested: {}, pace,
        watch: Object.fromEntries(seats.flatMap((seat, index) => (seat.uid ? [[index, { idle: 0, since: atMs, base: 0 }]] : []))),
        ...(Object.keys(roster).length ? { roster } : {}), ...(Object.keys(roster).length && prize ? { prize } : {}),
        ...(prize && capped.length ? { capped } : {}), ...(Object.keys(last).length ? { last } : {}) };
      const started = { ...room, status: 'playing', round: room.round + 1,
        seatOf: Object.fromEntries(seats.flatMap((seat, index) => (seat.uid ? [[seat.uid, index]] : []))) };
      const deadlineMs = atMs + phaseMs(core, state.game, state);
      const update = { status: 'playing', round: started.round, seatOf: started.seatOf, game: plain(core.yongmoPublicView(state.game)),
        deadlineMs, phaseAtMs: atMs, awayChecks: opened(core, state.game, state, atMs, deadlineMs),
        revision: room.revision + 1, updatedAtMs: atMs, expiresAtMs: atMs + PLAYING_MS };
      transaction.update(roomRef(scope, room.id), update);
      for (const uid of seatsOf(started)) transaction.set(seatRef(scope, room.id, uid), seatView(core, started, state, uid));
      transaction.set(vaultRef(scope, room.id), { round: started.round, game: plain(state.game), rested: {}, pace, watch: state.watch,
        ...(state.roster ? { roster: state.roster } : {}), ...(state.prize ? { prize: state.prize } : {}),
        ...(state.capped ? { capped: state.capped } : {}), ...(state.last ? { last: state.last } : {}) });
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
        // The last one out closes a game in play: everyone it started with has lost it.
        if (state?.game) {
          record(transaction, scope, core, { participantUids: [] }, state, atMs);
          keepTalk(transaction, scope, room, state, atMs);
        }
        return result(null);
      }
      if (room.status !== 'playing' || !state?.game) {
        transaction.update(roomRef(scope, room.id), base);
        return result(null);
      }
      // A seat left mid-game is played on by a bot, so the others can finish.
      const before = snapshot(core, room, state), seat = room.seatOf[actor.uid];
      state.game.seats[seat].bot = true;
      if (watching(state, seat)) delete state.watch[seat];
      // With one person fewer, those who asked to move on may now be the most.
      progress(core, state, rushed(state.game, state));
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
      // A game closed while it is played keeps its talk too: a teacher may close it for what was said.
      if (room.status === 'playing') {
        const state = (await transaction.get(vaultRef(scope, room.id))).data();
        if (state?.round === room.round) keepTalk(transaction, scope, room, state, now());
      }
      transaction.update(roomRef(scope, data.roomId), { status: 'closed', deadlineMs: 0, expiresAtMs: now(), revision: room.revision + 1, updatedAtMs: now() });
      return result(null);
    },

    // What players wrote in the semester's games, newest first: for teachers and permitted staff.
    async talk(transaction, scope, actor) {
      if (!actor.manager) fail('permission-denied', '게임 관리 권한이 필요합니다.');
      const found = await transaction.get(collection(scope, 'yongmo_talk').orderBy('endedAtMs', 'desc').limit(TALK_LIST));
      return result(null, { talk: found.docs.map((entry) => entry.data()) });
    },

    // The semester's pace (how long each phase may take) and rules (whether and
    // until which night the physician may tend themself). Games already begun keep theirs.
    async settings(transaction, scope, actor) {
      const core = await loadCore();
      if (!actor.manager) fail('permission-denied', '게임 관리 권한이 필요합니다.');
      const stored = (await transaction.get(settingsRef(scope))).data();
      return result(null, { pace: paceOf(core, stored), rules: core.yongmoTableRules(stored), rewards: rewardsOf(stored) });
    },
    // Each setting is saved on its own and keeps the other.
    async pace(transaction, scope, actor, data) {
      const core = await loadCore();
      if (!actor.canWrite) fail('permission-denied', '진행 속도를 바꿀 권한이 없습니다.');
      if (typeof data.pace !== 'string' || !Object.hasOwn(core.YONGMO_PACES, data.pace)) fail('invalid-argument', '진행 속도를 다시 골라 주세요.');
      const stored = (await transaction.get(settingsRef(scope))).data();
      // Saving the pace already stored writes nothing.
      if (stored?.schemaVersion === 1 && stored.pace === data.pace) return result(null, { pace: data.pace });
      transaction.set(settingsRef(scope), { schemaVersion: 1, pace: data.pace, updatedAtMs: now(), updatedBy: actor.uid }, { merge: true });
      return result(null, { pace: data.pace });
    },
    async rules(transaction, scope, actor, data) {
      const core = await loadCore();
      if (!actor.canWrite) fail('permission-denied', '의관 자힐 설정을 바꿀 권한이 없습니다.');
      if (typeof data.guardSelf !== 'boolean' || !core.YONGMO_GUARD_SELF_UNTIL.includes(data.guardSelfUntil)) fail('invalid-argument', '의관 자힐 설정을 다시 골라 주세요.');
      const rules = { guardSelf: data.guardSelf, guardSelfUntil: data.guardSelfUntil };
      const stored = (await transaction.get(settingsRef(scope))).data();
      if (stored?.schemaVersion === 1 && stored.guardSelf === rules.guardSelf && stored.guardSelfUntil === rules.guardSelfUntil) return result(null, { rules });
      transaction.set(settingsRef(scope), { schemaVersion: 1, ...rules, updatedAtMs: now(), updatedBy: actor.uid }, { merge: true });
      return result(null, { rules });
    },
    // WIS for each winner of a room game, and for the week's ranks: on or off, by tiers.
    async rewards(transaction, scope, actor, data) {
      if (!actor.canWrite) fail('permission-denied', '위스 보상을 바꿀 권한이 없습니다.');
      if (!Number.isSafeInteger(data.win) || data.win < 0 || data.win > WIN_MAX) fail('invalid-argument', '승리 보상은 0~10,000위스로 적어 주세요.');
      if (typeof data.weekly?.enabled !== 'boolean') fail('invalid-argument', '주간 보상 지급 여부를 골라 주세요.');
      const weekly = { enabled: data.weekly.enabled, tiers: normalizeTiers(data.weekly.tiers) };
      if (weekly.enabled && !weekly.tiers.some((tier) => tier.wis > 0)) fail('invalid-argument', '매주 지급할 위스를 입력해 주세요.');
      const rewards = { win: data.win, weekly };
      const stored = (await transaction.get(settingsRef(scope))).data();
      if (stored?.schemaVersion === 1 && stored.rewards && JSON.stringify(rewardsOf(stored)) === JSON.stringify(rewards)) return result(null, { rewards });
      // The rewards are replaced whole (a setting saved before tiers held a list); the pace and rules stay.
      transaction.set(settingsRef(scope), { schemaVersion: 1, rewards, updatedAtMs: now(), updatedBy: actor.uid },
        { mergeFields: ['schemaVersion', 'rewards', 'updatedAtMs', 'updatedBy'] });
      return result(null, { rewards });
    },

    // The week's room games by wins less losses, for the whole school or one class.
    // Anyone who may play may look; nothing is written.
    async ranking(transaction, scope, actor, data) {
      const view = data.view ?? (data.classId === undefined ? 'all' : 'class');
      if (!['all', 'class'].includes(view) || (data.classId !== undefined && (view !== 'class' || !identifier(data.classId)))) fail('invalid-argument', '전체 또는 학급을 다시 선택해 주세요.');
      const atMs = now(), week = weekAt(atMs), key = `${scope.id}/${week.id}`;
      let board = boards.get(key);
      if (!board || board.expiresAtMs <= atMs || data.refresh === true) {
        board = { expiresAtMs: atMs + RANKING_MS, ...standings((await transaction.get(rankingRef(scope, week.id))).data()?.players) };
        boards.delete(key);
        if (boards.size >= 16) boards.delete(boards.keys().next().value);
        boards.set(key, board);
      }
      const classId = view === 'class' ? data.classId ?? board.classes[0]?.id ?? '' : '';
      const rows = (view === 'class' ? board.rows.filter((row) => row.classId === classId) : board.rows).slice(0, LIMIT);
      return { gameId: GAME_ID, category: 'net', week, period: { startsAtMs: week.startsAtMs, endsAtMs: week.endsAtMs }, view,
        limit: LIMIT, scoreLabel: '점', updatedAtMs: board.updatedAtMs || atMs, selectedClassId: classId,
        cacheTtlMs: Math.min(RANKING_MS, Math.max(0, week.endsAtMs - atMs)), ...(data.includeClasses === true ? { classes: board.classes } : {}),
        rows: rows.map((row, index) => ({ rank: index + 1, studentLabel: row.name, studentName: row.name, studentNumber: row.number,
          studentId: row.studentId, classLabel: row.classLabel, score: row.score, wins: row.wins, games: row.games,
          isMe: !actor.manager && row.uid === actor.uid })) };
    },
  };

  // The moves of a game in progress share one shape: load, apply, move on, commit.
  const moves = {
    pick(core, G, seat, data, state) {
      if (!Number.isInteger(data.slot) || data.slot < 0 || data.slot >= G.size) fail('invalid-argument', '투전을 다시 골라 주세요.');
      // The screen shows the tapped strip as drawn at once (user's instruction,
      // 2026-12-18: the draw lagged), so a strip someone drew a moment before
      // is not refused: this seat gets a free one at random instead. Every
      // strip is face down, so which free one makes no difference to the deal.
      const free = range(G.size).filter((slot) => G.slots[slot] === -1);
      const slot = G.phase === 'draw' && G.picks[seat] === -1 && G.slots[data.slot] !== -1 && free.length
        ? free[Math.floor(random() * free.length)] : data.slot;
      // Where a strip still face down allows, another role than last game's
      // (user's instruction, 2026-12-18).
      core.yongmoDealAnother(G, slot, state.last?.[seat], random);
      core.pickYongmoCard(G, seat, slot);
    },
    act(core, G, seat, data, state) {
      if (G.phase !== 'night' || !G.alive[seat]) return;
      if (data.target === -1) {
        state.rested[seat] = true;
        // A bandit whose raid a mole took back and who then passes the night
        // means it: dawn does not choose for them.
        if ((G.dropped || []).includes(seat)) G.dropped = G.dropped.filter((other) => other !== seat);
        return;
      }
      const chose = Object.keys(G.acts);
      core.yongmoAct(G, seat, data.target);
      // A mole that found the side takes back the raids chosen on it: those
      // bandits owe a choice again, counted from now.
      for (const other of chose) {
        const entry = G.acts[other] === undefined ? watching(state, other) : null;
        if (entry) entry.since = now();
      }
    },
    speak: (core, G, seat, data) => core.yongmoSpeak(G, seat, data.speech),
    vote: (core, G, seat, data) => core.yongmoVote(G, seat, data.target),
    plead: (core, G, seat, data) => core.yongmoPlead(G, seat, data.speech),
    judge: (core, G, seat, data) => core.yongmoJudge(G, seat, data.jail),
    // The player is at the screen, though they have not chosen yet.
    here: () => {},
    // The player takes back the seat a bot was keeping for them.
    back(core, G, seat, data, state) {
      const entry = G.seats[seat];
      if (!entry.bot || !entry.away || entry.gone || !state.watch) settled('phase');
      entry.bot = false;
      // The bot no longer speaks for this seat at the day's end.
      G.order = G.order.filter((other) => other !== seat);
      state.watch[seat] = { idle: 0, since: now(), base: 0 };
    },
    // A person who has made today's choice asks to move on without waiting out the clock.
    hurry(core, G, seat, data, state) {
      if (!DAY_PHASES.includes(G.phase) || !hurries(G, seat) || owes(G, state, seat)) settled('phase');
      if (state.hurry?.stage !== stageOf(G)) state.hurry = { stage: stageOf(G), seats: [] };
      // Already counted: the answer says so, and nothing is written.
      if (state.hurry.seats.includes(seat)) settled('hurried');
      state.hurry.seats.push(seat);
    },
    // A line to the bandits' side, by night. Only their own seats change.
    whisper(core, G, seat, data, state) {
      if (G.phase !== 'night' || !inDen(G, seat)) settled('phase');
      const line = words(data.text);
      if (!line) fail('invalid-argument', '보낼 말을 적어 주세요.');
      const den = Array.isArray(state.den) ? state.den : [];
      if (den.filter((entry) => entry.seat === seat && entry.day === G.day).length >= DEN_NIGHT) fail('resource-exhausted', '오늘 밤에는 더 보낼 수 없소.');
      state.den = [...den, { seat, day: G.day, text: line }].slice(-DEN_KEEP);
    },
    // A line among the fallen, at any time of the game. Only their own seats change.
    ghost(core, G, seat, data, state) {
      if (!amongGhosts(G, seat)) settled('phase');
      const line = words(data.text);
      if (!line) fail('invalid-argument', '보낼 말을 적어 주세요.');
      const ghosts = Array.isArray(state.ghosts) ? state.ghosts : [];
      // Counted apart from the kept lines, which a crowded table pushes out.
      const said = state.ghostSaid?.[seat]?.day === G.day ? state.ghostSaid[seat].count : 0;
      if (said >= GHOST_DAY) fail('resource-exhausted', '오늘은 더 보낼 수 없소.');
      state.ghosts = [...ghosts, { seat, day: G.day, text: line }].slice(-GHOST_KEEP);
      state.ghostSaid = { ...(state.ghostSaid || {}), [seat]: { day: G.day, count: said + 1 } };
    },
    // A line to the whole table by day, at tables of nine and more (user's
    // instruction, 2026-12-15). The game keeps it with the rest of the day, so
    // what was said stays on the record the players were warned of.
    chat(core, G, seat, data) {
      if (!core.yongmoChatOpen(G) || !G.alive[seat]) settled('phase');
      const text = words(data.text);
      if (!text) fail('invalid-argument', '보낼 말을 적어 주세요.');
      if (!core.yongmoChatLeft(G, seat)) fail('resource-exhausted', `오늘은 ${core.YONGMO_CHAT_DAY}줄까지 쓸 수 있소.`);
      core.yongmoChatLine(G, seat, text);
    },
    // The accused's own words during their plea, for the whole table. Writing
    // does not end the plea; their plea, the clock or the table's ask does.
    line(core, G, seat, data) {
      if (G.phase !== 'plea' || seat !== G.accused || G.pleaded) settled('phase');
      const text = words(data.text);
      if (!text) fail('invalid-argument', '보낼 말을 적어 주세요.');
      const said = (G.lines || []).filter((entry) => entry.day === G.day && entry.seat === seat).length;
      if (said >= core.YONGMO_PLEA_LINES) fail('resource-exhausted', `변론은 ${core.YONGMO_PLEA_LINES}줄까지 쓸 수 있소.`);
      core.yongmoPleaLine(G, seat, text);
    },
    advance: () => {},
  };
  // People leave a room whose seats a bot now keeps for good, and are kept out
  // of rooms for a while (teachers and staff only leave). Returns the room's new
  // membership, or null when nobody is left in it.
  const dismiss = (transaction, scope, room, seats, atMs) => {
    const uids = room.participantUids.filter((uid) => seats.includes(room.seatOf[uid]));
    if (!uids.length) return {};
    for (const uid of uids) {
      if (room.members.find((entry) => entry.uid === uid)?.staff) transaction.delete(playerRef(scope, uid));
      else transaction.set(playerRef(scope, uid), { bannedUntilMs: atMs + KEPT_OUT_MS, updatedAtMs: atMs });
    }
    const members = room.members.filter((entry) => !uids.includes(entry.uid));
    const participantUids = room.participantUids.filter((uid) => !uids.includes(uid));
    if (!members.length) return null;
    return { members, participantUids, ...(uids.includes(room.hostUid) ? { hostUid: members[0].uid } : {}) };
  };
  const play = async (transaction, scope, actor, data) => {
    const core = await loadCore();
    const room = await readRoom(transaction, scope, data.roomId);
    if (!room.participantUids.includes(actor.uid)) fail('permission-denied', '이 방의 참가자가 아닙니다.');
    if (room.status !== 'playing') return result(room);
    // A late or repeated call for a phase that has moved on: the public record says so.
    if ((data.action === 'advance' || data.action === 'hurry') && (data.phase !== room.game?.phase || data.day !== room.game?.day)) return result(room);
    const state = (await transaction.get(vaultRef(scope, room.id))).data();
    if (!state?.game || state.round !== room.round) fail('failed-precondition', '판을 다시 확인해 주세요.');
    const seat = room.seatOf[actor.uid], G = state.game, before = snapshot(core, room, state), atMs = now();
    // The same line again: kept the first time, so nothing is written now.
    const key = lineKey(data);
    if (key && state.sent?.[seat] === key) return result(room, { [LINE_KEPT[data.action]]: true });
    // Before the deadline, `advance` only hands seats whose minute is up to bots.
    const force = data.action === 'advance' && data.phase === G.phase && data.day === G.day && atMs >= room.deadlineMs;
    // A late call adds no time of its own: the phase was over at its deadline.
    tick(G, state, force ? Math.min(atMs, room.deadlineMs) : atMs);
    if (data.action !== 'advance') {
      // A seat a bot is keeping answers only to being taken back.
      if (G.seats[seat].bot && data.action !== 'back') return result(room);
      try {
        moves[data.action](core, G, seat, data, state);
      } catch (error) {
        if (error instanceof HttpsError) throw error;
        if (!SETTLED.includes(error?.code)) fail(error?.code === 'taken' ? 'aborted' : 'invalid-argument',
          error?.code === 'taken' ? '다른 사람이 먼저 뽑았습니다. 다른 투전을 골라 주세요.' : '지금은 할 수 없는 선택입니다.');
        return result(room, error.code === 'hurried' ? { hurried: true } : {});
      }
      const entry = watching(state, seat);
      if (entry) Object.assign(entry, { idle: 0, since: atMs });
      if (key) state.sent = { ...(state.sent || {}), [seat]: key };
    }
    const taken = takeOver(core, G, state);
    // An early `advance` that found everyone present changes nothing.
    if (data.action === 'advance' && !force && !taken.length) return result(room);
    progress(core, state, force || rushed(G, state));
    const membership = dismiss(transaction, scope, room, taken.filter((other) => G.seats[other].gone), atMs);
    // The caller may be the one dismissed: its own idle screen asked for the check.
    const left = G.seats[seat].gone ? { dismissed: true, ...(actor.manager || room.members.find((entry) => entry.uid === actor.uid)?.staff ? {} : { keptOutUntilMs: atMs + KEPT_OUT_MS }) } : {};
    if (!membership) {
      transaction.update(roomRef(scope, room.id), { members: [], participantUids: [], status: 'closed', deadlineMs: 0,
        expiresAtMs: atMs, revision: room.revision + 1, updatedAtMs: atMs });
      // Everyone was sent away: the game counts, and as lost, for all it started with.
      record(transaction, scope, core, { participantUids: [] }, state, atMs);
      keepTalk(transaction, scope, room, state, atMs);
      return result(null, left);
    }
    const next = commit(transaction, scope, core, { ...room, ...membership }, state, before, membership);
    // `hurried`: the ask was counted. A refused one (not yet chosen) answers without it.
    // `whispered`: the line was kept. One refused (day, not of the side) answers without it.
    // `lined`: the accused's line was kept. One refused (the plea is over) answers without it.
    // `ghosted`: the line among the fallen was kept. One refused (alive, game over) answers without it.
    // `chatted`: the day's line was kept. One refused (night, fallen) answers without it.
    return result(left.dismissed ? null : next, { ...left, ...(data.action === 'hurry' ? { hurried: true } : {}),
      ...(Object.hasOwn(LINE_KEPT, data.action) ? { [LINE_KEPT[data.action]]: true } : {}) });
  };

  const commandYongmoRoom = async (request) => {
    await assertSession(request);
    const scope = scopeFrom(request.data), data = request.data || {}, action = data.action;
    const command = Object.hasOwn(commands, action) ? commands[action] : Object.hasOwn(moves, action) ? play : null;
    if (!command) fail('invalid-argument', '알 수 없는 요청입니다.');
    const readOnly = ['lobby', 'rooms', 'settings', 'ranking', 'talk'].includes(action);
    // The orders of the attempt that went in (a retried transaction starts its list again).
    let written = [];
    const response = await db.runTransaction(async (transaction) => {
      written = [];
      orders.set(transaction, written);
      const actor = await authority(transaction, request, scope);
      return command(transaction, scope, actor, data);
    }, readOnly ? { readOnly: true } : undefined);
    // A game just ended: its winners are paid now. Nothing here fails the command.
    for (const id of written) await settle(scope, id, true).catch((error) => console.warn('yongmo payouts deferred', id, error?.code || error?.message));
    if (action === 'create') await sweep(scope);
    if (['lobby', 'create', 'ranking', 'settings'].includes(action)) await settleDue(scope, action === 'settings');
    return response;
  };

  return { commandYongmoRoom };
}

module.exports = { createYongmoHandlers };
