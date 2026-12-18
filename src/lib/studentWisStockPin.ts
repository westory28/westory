import { onIdTokenChanged } from "firebase/auth";
import { auth } from "./firebase";
import { getHistoryDictionaryCallable } from "./historyDictionarySession";
import { ensureWestoryAppCheck } from "./appCheck";

// 주식 계좌 비밀번호 잠금 해제 토큰은 메모리에만 둔다. 새로고침·다른 계정·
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
  clearTimeout(expiryTimer);
  unlock = { uid, token, localExpiresAtMs: Date.now() + CLIENT_TTL_MS };
  expiryTimer = setTimeout(clearStudentWisStockPin, CLIENT_TTL_MS);
  notify();
}
if (typeof document !== "undefined") {
  // 태블릿을 내려놓거나 다른 앱으로 1분 넘게 나가면 다시 잠근다.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAtMs = Date.now();
    else if (hiddenAtMs && Date.now() - hiddenAtMs >= HIDDEN_LOCK_MS)
      clearStudentWisStockPin();
  });
  onIdTokenChanged(auth, (user) => {
    if (unlock && user?.uid !== unlock.uid) clearStudentWisStockPin();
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
