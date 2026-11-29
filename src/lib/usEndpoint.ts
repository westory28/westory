// Some student callables are also served beside the Firestore database
// (us-central1, "…Fast") with the same handler, which avoids a Seoul ↔ US
// round trip for every document they read. The Seoul callable stays deployed
// for already-open pages and serves as the fallback here.
//
// Only a failure that says nothing about the request itself (lost, unanswered
// or a missing deployment) is asked again through the Seoul callable. Every
// callable routed through here is a read or an idempotent command (attendance
// by date, core points by command ID), so a repeated request cannot apply twice.
const FALLBACK_CODES = new Set([
  "internal",
  "unavailable",
  "deadline-exceeded",
  "unknown",
  "not-found",
  "unimplemented",
]);
const missing = new Set<string>();

export const callFailureCode = (error: unknown) =>
  String((error as { code?: string })?.code || "").replace(/^functions\//, "");

export async function preferUsEndpoint<T>(
  fast: string,
  seoul: string,
  ask: (name: string) => Promise<T>,
): Promise<T> {
  if (missing.has(fast)) return ask(seoul);
  try {
    return await ask(fast);
  } catch (error) {
    const code = callFailureCode(error);
    if (!FALLBACK_CODES.has(code)) throw error;
    // An endpoint that does not exist is not asked again on this page load.
    if (code === "unimplemented") missing.add(fast);
    return ask(seoul);
  }
}
