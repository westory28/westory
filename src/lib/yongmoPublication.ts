import {
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { auth, db } from "./firebase";
import {
  parseRhythmPublication,
  type RhythmPublication,
} from "./rhythmPublication";
import { assertArchiveWritable } from "./semesterArchive";
import { getSemesterDocPath } from "./semesterScope";
import type { SystemConfig } from "../types";

type Scope = Pick<SystemConfig, "year" | "semester">;
/**
 * Whether students may play 용모파기. The document has the same shape and
 * rules as the rhythm game's: missing means closed, and only a teacher's
 * explicit save opens it.
 */
export type YongmoPublication = RhythmPublication;
export const YONGMO_GAME_ID = "yongmo-pagi";

const reference = (config: Scope, collection = "yongmo_publication") => {
  if (!/^\d{4}$/.test(config.year) || !/^[12]$/.test(config.semester))
    throw new Error("운영 학기를 확인하지 못했습니다.");
  return doc(db, getSemesterDocPath(config, collection, YONGMO_GAME_ID));
};

/** One server read. No subscription or polling. */
export async function getYongmoPublication(
  config: Scope,
): Promise<YongmoPublication> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const snapshot = await Promise.race([
      getDocFromServer(reference(config)),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error("공개 상태를 확인하지 못했습니다.")),
          8000,
        );
      }),
    ]);
    if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)
      throw new Error("서버의 공개 상태를 확인하지 못했습니다.");
    return parseRhythmPublication(snapshot.data());
  } finally {
    clearTimeout(timeout);
  }
}

/** Revision conflicts never overwrite another teacher's setting. */
export async function saveYongmoPublication(
  config: Scope,
  enabled: boolean,
  expectedRevision: number,
): Promise<YongmoPublication> {
  assertArchiveWritable();
  const user = auth.currentUser;
  if (!user) throw new Error("다시 로그인한 뒤 저장해 주세요.");
  if (
    typeof enabled !== "boolean" ||
    !Number.isSafeInteger(expectedRevision) ||
    expectedRevision < 0
  )
    throw new Error("게임 공개 설정을 다시 확인해 주세요.");
  const publication = reference(config);
  const audit = reference(config, "yongmo_publication_audit");
  return runTransaction(db, async (transaction) => {
    if (auth.currentUser !== user)
      throw new Error("계정이 변경되었습니다. 다시 확인해 주세요.");
    const snapshot = await transaction.get(publication);
    if (auth.currentUser !== user)
      throw new Error("계정이 변경되었습니다. 다시 확인해 주세요.");
    const current = parseRhythmPublication(snapshot.data());
    // An explicit retry after a lost response changes nothing.
    if (current.enabled === enabled) return current;
    if (current.revision !== expectedRevision)
      throw new Error("다른 곳에서 공개 설정이 바뀌었습니다.");
    const next = { enabled, revision: current.revision + 1 };
    const data = { ...next, schemaVersion: 1, updatedAt: serverTimestamp() };
    transaction.set(publication, data);
    transaction.set(audit, { ...data, updatedBy: user.uid });
    return next;
  });
}
