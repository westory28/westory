/** 용모파기 Firestore rules in the emulator: publication, rooms, seats and the vault. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import * as firestore from "firebase/firestore";
const {
  doc,
  collection,
  getDocFromServer,
  getDocsFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  Timestamp,
  setLogLevel,
} = firestore;
const projectId = "demo-westory-yongmo-rules";
assert.equal(process.env.GCLOUD_PROJECT, projectId);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18231");
setLogLevel("silent");
const env = await initializeTestEnvironment({
  projectId,
  firestore: {
    host: "127.0.0.1",
    port: 18231,
    rules: readFileSync("firestore.rules", "utf8"),
  },
});
const authTime = Math.floor(Date.now() / 1000) - 30;
const base = "years/2026/semesters/2";
const publicationPath = `${base}/yongmo_publication/yongmo-pagi`;
const auditPath = `${base}/yongmo_publication_audit/yongmo-pagi`;
const roomPath = (id) => `${base}/yongmo_rooms/${id}`;
const clients = {};
const privileged = (work) =>
  env.withSecurityRulesDisabled((context) => work(context.firestore()));
const denied = (operation) =>
  assert.rejects(operation, { code: "permission-denied" });
const read = (actor, path) => getDocFromServer(doc(clients[actor], path));
const roles = {
  admin: "teacher",
  teacher: "teacher",
  staff: "staff",
  "staff-denied": "staff",
  player: "student",
  guest: "student",
  stranger: "student",
  transferred: "student",
  "no-session": "student",
  outsider: "student",
};
const publish = (actor, enabled, revision, extra = {}) => {
  const db = clients[actor];
  const batch = writeBatch(db);
  const value = {
    schemaVersion: 1,
    enabled,
    revision,
    updatedAt: serverTimestamp(),
    ...extra,
  };
  batch.set(doc(db, publicationPath), value);
  batch.set(doc(db, auditPath), { ...value, updatedBy: actor });
  return batch.commit();
};
const room = (id, change = {}) => ({
  id,
  v: 1,
  status: "playing",
  hostUid: "player",
  size: 5,
  round: 1,
  participantUids: ["player", "guest", "teacher", "transferred"],
  members: [
    { uid: "player", name: "가람" },
    { uid: "guest", name: "나래" },
    { uid: "teacher", name: "선생님" },
    { uid: "transferred", name: "다솜" },
  ],
  seatOf: { player: 0, guest: 1, teacher: 2, transferred: 3 },
  game: { phase: "night", day: 1 },
  deadlineMs: Date.now() + 30_000,
  revision: 3,
  expiresAtMs: Date.now() + 600_000,
  ...change,
});
const cases = [];
const ok = (label) => cases.push(label);
try {
  await env.clearFirestore();
  await privileged(async (db) => {
    await setDoc(doc(db, "site_settings/config"), {
      year: "2026",
      semester: "2",
      studentMenuVisibility: { weplay: true, yongmo: true },
    });
    await setDoc(doc(db, "site_settings/semester_active"), {
      semesterId: "2026-2",
      revision: 1,
    });
    await setDoc(doc(db, "semester_manifests/2026-2"), {
      status: "ACTIVE",
      revision: 1,
    });
    for (const [uid, role] of Object.entries(roles)) {
      clients[uid] = env
        .authenticatedContext(uid, {
          email:
            uid === "admin"
              ? "westoria28@gmail.com"
              : `${uid}@${uid === "outsider" ? "example.com" : "yongshin-ms.ms.kr"}`,
          auth_time: authTime,
        })
        .firestore();
      await setDoc(doc(db, `users/${uid}`), {
        role,
        registrationApprovalStatus: "APPROVED",
        teacherPortalEnabled: true,
        staffPermissions: uid === "staff" ? ["lesson_read"] : [],
        enrollmentStatus: uid === "transferred" ? "transferred" : "active",
      });
      if (uid !== "no-session")
        await setDoc(
          doc(db, `application_sessions/${uid}/sessions/${authTime}`),
          {
            schemaVersion: 2,
            status: "active",
            authTime,
            authorityGeneration: "w1r2-2026-08-09",
            protocolVersion: 2,
            sessionRevision: "a".repeat(64),
            authorityModeAtOpen: "ENFORCE",
            generalExpiresAt: Timestamp.fromMillis(Date.now() + 3600000),
          },
        );
    }
    await setDoc(doc(db, roomPath("r1")), room("r1"));
    await setDoc(doc(db, roomPath("old")), room("old", { expiresAtMs: 1 }));
    await setDoc(doc(db, roomPath("shut")), room("shut", { status: "closed" }));
    for (const uid of ["player", "guest", "teacher"])
      await setDoc(doc(db, `${roomPath("r1")}/seats/${uid}`), {
        seat: 0,
        round: 1,
        rested: false,
        me: { role: "bandit" },
      });
    await setDoc(doc(db, `${roomPath("r1")}/vault/game`), { round: 1 });
    await setDoc(doc(db, `${base}/yongmo_players/player`), { roomId: "r1" });
  });
  clients.anon = env.unauthenticatedContext().firestore();

  // --- publication: closed until a teacher opens it
  for (const actor of ["admin", "teacher", "staff", "player"])
    assert.equal((await read(actor, publicationPath)).exists(), false);
  for (const actor of ["staff-denied", "transferred", "no-session", "outsider", "anon"])
    await denied(read(actor, publicationPath));
  ok("A missing publication reads as closed for eligible accounts only");
  for (const actor of ["player", "staff", "staff-denied"])
    await denied(publish(actor, true, 1));
  await denied(
    setDoc(doc(clients.teacher, publicationPath), {
      schemaVersion: 1,
      enabled: true,
      revision: 1,
      updatedAt: serverTimestamp(),
    }),
  );
  ok("Students and staff cannot publish; a teacher cannot publish without the audit record");

  // --- rooms while the game is closed to students
  await denied(read("player", roomPath("r1")));
  await denied(read("player", `${roomPath("r1")}/seats/player`));
  assert.equal((await read("teacher", roomPath("r1"))).data().hostUid, "player");
  assert.equal(
    (await read("teacher", `${roomPath("r1")}/seats/teacher`)).data().round,
    1,
  );
  ok("While closed, a student reads no room or seat; a participating teacher still does");

  await publish("teacher", true, 1);
  assert.equal((await read("player", publicationPath)).data().enabled, true);
  await denied(read("player", auditPath));
  assert.equal((await read("staff", auditPath)).data().updatedBy, "teacher");
  await denied(publish("teacher", true, 2));
  await denied(publish("teacher", false, 1));
  await denied(publish("teacher", false, 2, { note: "x" }));
  for (const actor of ["teacher", "player"]) {
    await denied(getDocsFromServer(collection(clients[actor], `${base}/yongmo_publication`)));
    await denied(deleteDoc(doc(clients[actor], publicationPath)));
    await denied(read(actor, `${base}/yongmo_publication/other`));
    await denied(read(actor, "years/2026/semesters/1/yongmo_publication/yongmo-pagi"));
  }
  ok("A teacher opens it with an audit record; replays, no-change writes, extra fields, lists and other ids are denied");

  // --- rooms once open
  assert.equal((await read("player", roomPath("r1"))).data().size, 5);
  assert.equal(
    (await read("player", `${roomPath("r1")}/seats/player`)).data().me.role,
    "bandit",
  );
  ok("A participant reads the room and their own seat");
  await denied(read("player", `${roomPath("r1")}/seats/guest`));
  await denied(read("teacher", `${roomPath("r1")}/seats/player`));
  await denied(read("admin", `${roomPath("r1")}/seats/player`));
  ok("Nobody reads another seat, teachers and the administrator included");
  for (const actor of ["player", "teacher", "admin", "staff"]) {
    await denied(read(actor, `${roomPath("r1")}/vault/game`));
    await denied(read(actor, `${base}/yongmo_players/player`));
  }
  ok("The vault and the room pointers are never readable");
  for (const actor of ["stranger", "staff", "admin", "anon", "outsider", "no-session"])
    await denied(read(actor, roomPath("r1")));
  await denied(read("transferred", roomPath("r1")));
  await denied(read("transferred", `${roomPath("r1")}/seats/transferred`));
  ok("Accounts outside the room, without a session, or no longer enrolled read nothing");
  await denied(read("player", roomPath("old")));
  await denied(read("player", roomPath("shut")));
  await denied(read("teacher", roomPath("old")));
  await denied(read("teacher", roomPath("shut")));
  ok("Expired and closed rooms are unreadable");
  for (const actor of ["player", "teacher", "admin"]) {
    const db = clients[actor];
    await denied(getDocsFromServer(collection(db, `${base}/yongmo_rooms`)));
    await denied(getDocsFromServer(collection(db, `${roomPath("r1")}/seats`)));
    await denied(updateDoc(doc(db, roomPath("r1")), { hostUid: actor }));
    await denied(setDoc(doc(db, roomPath("mine")), room("mine")));
    await denied(deleteDoc(doc(db, roomPath("r1"))));
    await denied(setDoc(doc(db, `${roomPath("r1")}/seats/${actor}`), { seat: 0 }));
    await denied(setDoc(doc(db, `${roomPath("r1")}/vault/game`), { round: 9 }));
    await denied(setDoc(doc(db, `${base}/yongmo_players/${actor}`), { roomId: "r1" }));
  }
  ok("No client lists or writes rooms, seats, the vault or pointers");

  // --- the menu switch and closing the game end a student's view at once
  for (const blocked of ["weplay", "yongmo"]) {
    await privileged((db) =>
      updateDoc(doc(db, "site_settings/config"), {
        studentMenuVisibility: { weplay: true, yongmo: true, [blocked]: false },
      }),
    );
    await denied(read("player", publicationPath));
    await denied(read("player", roomPath("r1")));
    await denied(read("player", `${roomPath("r1")}/seats/player`));
    assert.equal((await read("teacher", roomPath("r1"))).exists(), true);
  }
  await privileged((db) =>
    updateDoc(doc(db, "site_settings/config"), {
      studentMenuVisibility: { weplay: true, yongmo: true },
    }),
  );
  assert.equal((await read("player", roomPath("r1"))).exists(), true);
  ok("Hiding the menu or the game's entry closes student reads; restoring reopens them");
  await publish("teacher", false, 2);
  assert.equal((await read("player", publicationPath)).data().enabled, false);
  await denied(read("player", roomPath("r1")));
  await denied(read("player", `${roomPath("r1")}/seats/player`));
  assert.equal((await read("teacher", roomPath("r1"))).exists(), true);
  ok("Closing the game ends a student's reads of a running room; the teacher's remain");
  console.log(`용모파기 규칙 검사 통과 (${cases.length})\n- ${cases.join("\n- ")}`);
} finally {
  await env.cleanup();
}
