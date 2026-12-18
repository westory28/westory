import { onIdTokenChanged } from "firebase/auth";
import { auth } from "./firebase";
import { getHistoryDictionaryCallable } from "./historyDictionarySession";
import { ensureWestoryAppCheck } from "./appCheck";

// 위스 비밀번호(주식 계좌·상점·아바타·경매 공용) 잠금 해제 토큰은 메모리에만 둔다. 새로고침·다른 계정·
// 오래 자리를 비운 화면은 다시 비밀번호를 묻는다. 서버가 모든 계좌 함수에서
// 같은 토큰과 로그인 세션을 다시 확인하므로 이 값은 화면 표시용 열쇠일 뿐이다.
export type StudentWisStockPinStatus = {
  hasPin: boolean;
  hardLocked: boolean;
  lockedUntilMs: number;
  remainingAttempts: number;
  serverNowMs: number;
  /** 비밀번호가 없고 로그인한 지 30분이 지나 새로 만들 수 없는 상태 */
  needsFreshLogin: boolean;
};
type Unlock = { uid: string; token: string; localExpiresAtMs: number };

const CLIENT_TTL_MS = 29 * 60_000;
const HIDDEN_LOCK_MS = 60_000;
let unlock: Unlock | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | undefined;
let hiddenAtMs = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function clearStudentWisStockPin() {
  if (!unlock) return;
  unlock = null;
  clearTimeout(expiryTimer);
  notify();
}
export function studentWisStockPinToken(): string | null {
  const uid = auth.currentUser?.uid;
  if (!unlock || !uid || unlock.uid !== uid) return null;
  if (Date.now() >= unlock.localExpiresAtMs) {
    clearStudentWisStockPin();
    return null;
  }
  return unlock.token;
}
export const isStudentWisStockPinUnlocked = () =>
  studentWisStockPinToken() !== null;
export function subscribeStudentWisStockPin(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function remember(uid: string, token: string) {
  watchSession();
  clearTimeout(expiryTimer);
  unlock = { uid, token, localExpiresAtMs: Date.now() + CLIENT_TTL_MS };
  expiryTimer = setTimeout(clearStudentWisStockPin, CLIENT_TTL_MS);
  notify();
  const waiting = prompt;
  prompt = null;
  notifyPrompt();
  waiting?.resolve(token);
}

// 위스 상점·아바타·경매에서 위스를 쓰기 직전에 비밀번호 창을 띄운다.
// 창은 학생 화면 공통 틀(StudentWisPinPromptHost)이 그린다.
type Prompt = {
  resolve: (token: string) => void;
  reject: (error: Error) => void;
};
let prompt: Prompt | null = null;
const promptListeners = new Set<() => void>();
const notifyPrompt = () => promptListeners.forEach((listener) => listener());
const cancelled = () =>
  Object.assign(new Error("위스 비밀번호 입력을 취소했어요."), {
    code: "wis-pin/cancelled",
  });
export const isStudentWisPinPromptOpen = () => prompt !== null;
export function subscribeStudentWisPinPrompt(listener: () => void) {
  promptListeners.add(listener);
  return () => {
    promptListeners.delete(listener);
  };
}
export function cancelStudentWisPinPrompt() {
  const waiting = prompt;
  if (!waiting) return;
  prompt = null;
  notifyPrompt();
  waiting.reject(cancelled());
}
export const isStudentWisPinCancelled = (error: unknown) =>
  (error as { code?: string })?.code === "wis-pin/cancelled";
/** 잠금이 풀려 있으면 바로, 아니면 비밀번호 창에서 풀린 뒤 토큰을 준다. */
export function ensureStudentWisPin(): Promise<string> {
  const token = studentWisStockPinToken();
  if (token) return Promise.resolve(token);
  watchSession();
  return new Promise<string>((resolve, reject) => {
    prompt?.reject(cancelled());
    prompt = { resolve, reject };
    notifyPrompt();
  });
}
/**
 * 위스를 쓰는 요청을 비밀번호 토큰과 함께 보낸다. 서버가 비밀번호를 다시
 * 요구하면(만료·다른 기기에서 다시 엶) 한 번 더 묻고 같은 요청을 다시 보낸다.
 * 서버는 비밀번호를 확인하기 전에는 아무것도 쓰지 않으므로 같은 요청 번호로
 * 다시 보내도 안전하다.
 */
export async function withStudentWisPin<T>(
  run: (token: string) => Promise<T>,
): Promise<T> {
  try {
    return await run(await ensureStudentWisPin());
  } catch (error) {
    if (!isStudentWisStockPinRequired(error)) throw error;
    clearStudentWisStockPin();
    return run(await ensureStudentWisPin());
  }
}
// 잠금을 풀거나 비밀번호 창을 처음 띄울 때 감시를 시작한다. 이 모듈을
// 불러오기만 하는 화면(교사 화면 등)은 로그인 감시를 걸지 않는다.
let watching = false;
function watchSession() {
  if (watching || typeof document === "undefined") return;
  watching = true;
  // 태블릿을 내려놓거나 다른 앱으로 1분 넘게 나가면 다시 잠근다.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAtMs = Date.now();
    else if (hiddenAtMs && Date.now() - hiddenAtMs >= HIDDEN_LOCK_MS)
      clearStudentWisStockPin();
  });
  let sessionUid = auth.currentUser?.uid || "";
  onIdTokenChanged(auth, (user) => {
    if (unlock && user?.uid !== unlock.uid) clearStudentWisStockPin();
    // 비밀번호 창이 떠 있는 동안 계정이 바뀌면 창을 닫는다.
    if (prompt && user?.uid !== sessionUid) cancelStudentWisPinPrompt();
    sessionUid = user?.uid || "";
  });
}

export const isStudentWisStockPinRequired = (error: unknown) =>
  (error as { details?: { reason?: string } })?.details?.reason ===
  "WIS_STOCK_PIN_REQUIRED";

async function command<T>(data: Record<string, unknown>): Promise<T> {
  const owner = auth.currentUser;
  if (!owner) throw new Error("다시 로그인해 주세요.");
  await ensureWestoryAppCheck();
  const call = await getHistoryDictionaryCallable<Record<string, unknown>, T>(
    "commandStudentWisStockPin",
    {
      beforeDispatch: () => {
        if (auth.currentUser !== owner)
          throw new Error("로그인 상태가 바뀌었습니다.");
      },
    },
  );
  const result = await call(data);
  if (auth.currentUser !== owner)
    throw new Error("로그인 상태가 바뀌었습니다.");
  return result.data;
}
export async function getStudentWisStockPinStatus() {
  const value = await command<StudentWisStockPinStatus>({ action: "status" });
  if (
    typeof value?.hasPin !== "boolean" ||
    typeof value.hardLocked !== "boolean" ||
    !Number.isSafeInteger(value.lockedUntilMs) ||
    !Number.isSafeInteger(value.remainingAttempts)
  )
    throw new Error("비밀번호 상태를 확인하지 못했습니다.");
  return { ...value, needsFreshLogin: value.needsFreshLogin === true };
}
async function open(action: "set" | "unlock", pin: string) {
  const uid = auth.currentUser?.uid;
  const value = await command<{ token: string; expiresAtMs: number }>({
    action,
    pin,
  });
  if (!uid || typeof value?.token !== "string" || value.token.length !== 43)
    throw new Error("비밀번호를 확인하지 못했습니다. 다시 시도해 주세요.");
  remember(uid, value.token);
}
export const createStudentWisStockPin = (pin: string) => open("set", pin);
export const unlockStudentWisStockPin = (pin: string) => open("unlock", pin);
export async function lockStudentWisStockPin() {
  const token = studentWisStockPinToken();
  clearStudentWisStockPin();
  if (token)
    await command({ action: "lock", _stockPin: token }).catch(() => undefined);
}
/** 서버와 같은 규칙: 같은 숫자 반복, 한 칸씩 오르내리는 숫자는 쓸 수 없다. */
export function studentWisStockPinTooSimple(pin: string) {
  const digits = [...pin].map(Number);
  if (digits.every((digit) => digit === digits[0])) return true;
  const steps = digits.slice(1).map((digit, index) => digit - digits[index]);
  return (
    steps.every((step) => step === 1) || steps.every((step) => step === -1)
  );
}
