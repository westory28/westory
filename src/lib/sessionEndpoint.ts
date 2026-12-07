// `openApplicationSession` is also served beside the Firestore database
// (us-central1, `openApplicationSessionFast`) by the very same handler: the
// session transaction no longer crosses the Pacific for every document. The
// Seoul callable stays deployed for already-open pages and is the fallback.
//
// Opening is idempotent on the server (an existing session for the same
// auth_time is resumed with the same revision), so asking Seoul after an
// unanswered first request can never create a second session.
//
// Only a failure that says nothing about the request is asked again: the
// endpoint is missing, unreachable, unanswered or crashed. Every decision the
// handler makes (account, maintenance, registration, protocol, re-sign-in)
// carries `details.reason` and is passed on unchanged, never retried.
export const SESSION_OPEN_ENDPOINT = "openApplicationSession";
export const SESSION_OPEN_FAST_ENDPOINT = "openApplicationSessionFast";

// The whole exchange keeps the caller's limit (the callable SDK default when
// none is given); the first attempt may use only this much of it, so an
// unresponsive endpoint still leaves Seoul most of the time.
export const FAST_ATTEMPT_LIMIT_MS = 12_000;
const DEFAULT_CALLABLE_TIMEOUT_MS = 70_000;
// After Seoul answered where the first endpoint could not, this page goes
// straight to Seoul for a while instead of paying the failed attempt again.
export const FAST_RETRY_AFTER_MS = 5 * 60 * 1000;

const TRANSPORT_FAILURE_CODES = new Set([
  "internal",
  "unavailable",
  "deadline-exceeded",
  "unknown",
  "not-found",
  "unimplemented",
]);

export const isSessionEndpointUnreached = (error: unknown) => {
  const failure = error as { code?: unknown; details?: unknown } | null;
  if (failure?.details !== undefined && failure?.details !== null) return false;
  return TRANSPORT_FAILURE_CODES.has(
    String(failure?.code || "").replace(/^functions\//, ""),
  );
};

type Send<RequestData, Result> = (data?: RequestData | null) => Promise<Result>;

let skipFastUntil = 0;

export const resetSessionEndpointPreference = () => {
  skipFastUntil = 0;
};

export const createSessionOpenCallable = <RequestData, Result>(
  // Builds the SDK callable for one endpoint with the given time limit.
  endpoint: (
    name: string,
    timeout: number,
  ) => Promise<Send<RequestData, Result>> | Send<RequestData, Result>,
  options: { timeout?: number; now?: () => number } = {},
): Send<RequestData, Result> => {
  const now = options.now || Date.now;
  const total =
    Number(options.timeout) > 0
      ? Number(options.timeout)
      : DEFAULT_CALLABLE_TIMEOUT_MS;
  const firstLimit = Math.min(total, FAST_ATTEMPT_LIMIT_MS);
  return async (data) => {
    const startedAt = now();
    if (startedAt < skipFastUntil)
      return (await endpoint(SESSION_OPEN_ENDPOINT, total))(data);
    let send: Send<RequestData, Result> | null = null;
    try {
      send = await endpoint(SESSION_OPEN_FAST_ENDPOINT, firstLimit);
    } catch {
      // The first endpoint could not even be prepared; nothing was sent.
    }
    if (send) {
      try {
        return await send(data);
      } catch (error) {
        if (!isSessionEndpointUnreached(error)) throw error;
      }
    }
    const remaining = Math.max(total - (now() - startedAt), firstLimit);
    const result = await (
      await endpoint(SESSION_OPEN_ENDPOINT, remaining)
    )(data);
    skipFastUntil = now() + FAST_RETRY_AFTER_MS;
    return result;
  };
};
