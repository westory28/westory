import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "../../../../contexts/AuthContext";
import {
  createStudentWisStockPin,
  getStudentWisStockPinStatus,
  isStudentWisStockPinUnlocked,
  studentWisStockPinTooSimple,
  subscribeStudentWisStockPin,
  unlockStudentWisStockPin,
} from "../../../../lib/studentWisStockPin";
import "./studentWisStockPin.css";

const PIN_LENGTH = 4;
type Mode =
  | "loading"
  | "enter"
  | "create"
  | "confirm"
  | "locked"
  | "blocked"
  | "relogin";

// 누를 때마다 숫자 배치를 새로 섞는다(어깨너머로 보는 것 방지).
function shuffledDigits() {
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  const random = new Uint32Array(digits.length);
  crypto.getRandomValues(random);
  for (let i = digits.length - 1; i > 0; i--) {
    const j = random[i] % (i + 1);
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  return digits;
}
const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString("ko-KR", {
    hour: "numeric",
    minute: "2-digit",
  });
const reasonOf = (error: unknown) =>
  (error as { details?: { reason?: string } })?.details?.reason || "";
const detailsOf = (error: unknown) =>
  ((error as { details?: Record<string, unknown> })?.details || {}) as {
    remainingAttempts?: number;
    lockedUntilMs?: number;
  };

function useUnlocked() {
  const [unlocked, setUnlocked] = useState(isStudentWisStockPinUnlocked);
  useEffect(
    () =>
      subscribeStudentWisStockPin(() =>
        setUnlocked(isStudentWisStockPinUnlocked()),
      ),
    [],
  );
  return unlocked;
}

/** 주식 계좌(시장·계좌·환전·순위)를 열기 전에 4자리 위스 비밀번호를 받는다. */
export default function StudentWisStockPinGate({
  children,
}: {
  children: ReactNode;
}) {
  const unlocked = useUnlocked();
  if (unlocked) return <>{children}</>;
  return <StudentWisStockPinPad />;
}

/**
 * 토스식 4자리 키패드. purpose가 "wis"이면 상점·아바타·경매에서 띄우는 창 안에
 * 들어가고, onClose가 있으면 닫기 버튼을 보인다. 주식 계좌와 같은 비밀번호다.
 */
export function StudentWisStockPinPad({
  purpose = "stock",
  onClose,
}: {
  purpose?: "stock" | "wis";
  onClose?: () => void;
}) {
  const { userData } = useAuth();
  const [mode, setMode] = useState<Mode>("loading");
  const [entry, setEntry] = useState("");
  const [firstPin, setFirstPin] = useState("");
  const [message, setMessage] = useState("");
  const [shake, setShake] = useState(0);
  const [busy, setBusy] = useState(false);
  const [lockedUntilMs, setLockedUntilMs] = useState(0);
  const [digits, setDigits] = useState(shuffledDigits);
  const [lit, setLit] = useState<string[]>([]);
  const [forgot, setForgot] = useState(false);
  const litTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
      clearTimeout(litTimer.current);
    },
    [],
  );

  const load = useCallback(() => {
    setMode("loading");
    setMessage("");
    getStudentWisStockPinStatus()
      .then((status) => {
        if (!live.current) return;
        if (status.hardLocked) setMode("blocked");
        else if (status.lockedUntilMs > status.serverNowMs) {
          setLockedUntilMs(
            Date.now() + (status.lockedUntilMs - status.serverNowMs),
          );
          setMode("locked");
        } else if (status.hasPin) setMode("enter");
        else setMode(status.needsFreshLogin ? "relogin" : "create");
      })
      .catch(() => {
        if (!live.current) return;
        setMode("enter");
        setMessage("비밀번호 상태를 확인하지 못했어요. 다시 시도해 주세요.");
      });
  }, []);
  useEffect(load, [load]);

  // 10분 잠금이 끝나면 다시 입력할 수 있게 한다.
  useEffect(() => {
    if (mode !== "locked") return;
    const timer = setTimeout(load, Math.max(1000, lockedUntilMs - Date.now()));
    return () => clearTimeout(timer);
  }, [mode, lockedUntilMs, load]);

  const fail = (text: string) => {
    setEntry("");
    setMessage(text);
    setShake((value) => value + 1);
    setDigits(shuffledDigits());
  };
  const submit = async (pin: string) => {
    if (mode === "create") {
      if (studentWisStockPinTooSimple(pin)) {
        fail("같은 숫자나 연속된 숫자는 쓸 수 없어요.");
        return;
      }
      setFirstPin(pin);
      setEntry("");
      setMessage("");
      setDigits(shuffledDigits());
      setMode("confirm");
      return;
    }
    setBusy(true);
    try {
      if (mode === "confirm") {
        if (pin !== firstPin) {
          setFirstPin("");
          setMode("create");
          fail("비밀번호가 서로 달라요. 처음부터 다시 만들어 주세요.");
          return;
        }
        await createStudentWisStockPin(pin);
      } else await unlockStudentWisStockPin(pin);
    } catch (error) {
      if (!live.current) return;
      const reason = reasonOf(error);
      const details = detailsOf(error);
      if (reason === "WIS_STOCK_PIN_MISMATCH")
        fail(
          `비밀번호가 일치하지 않아요. (${details.remainingAttempts ?? 0}번 더 틀리면 10분 동안 잠겨요)`,
        );
      else if (reason === "WIS_STOCK_PIN_LOCKED") {
        setEntry("");
        setLockedUntilMs(
          details.lockedUntilMs && details.lockedUntilMs > Date.now()
            ? details.lockedUntilMs
            : Date.now() + 600_000,
        );
        setMode("locked");
      } else if (reason === "WIS_STOCK_PIN_HARD_LOCKED") {
        setEntry("");
        setMode("blocked");
      } else if (reason === "WIS_STOCK_PIN_ALREADY_SET") {
        setFirstPin("");
        setMode("enter");
        fail("이미 비밀번호가 있어요. 비밀번호를 입력해 주세요.");
      } else if (reason === "WIS_STOCK_PIN_FRESH_LOGIN_REQUIRED") {
        setFirstPin("");
        setEntry("");
        setMode("relogin");
      } else if (reason === "WIS_STOCK_PIN_NOT_SET") {
        setMode("create");
        fail("먼저 위스 비밀번호를 만들어 주세요.");
      } else if (reason === "WIS_STOCK_PIN_TOO_SIMPLE") {
        setFirstPin("");
        setMode("create");
        fail("같은 숫자나 연속된 숫자는 쓸 수 없어요.");
      } else
        fail(
          (error as Error)?.message?.replace(/^Firebase:\s*/, "") ||
            "확인하지 못했어요. 다시 시도해 주세요.",
        );
    } finally {
      if (live.current) setBusy(false);
    }
  };

  const canType = !busy && ["enter", "create", "confirm"].includes(mode);
  const press = (digit: number) => {
    if (!canType || entry.length >= PIN_LENGTH) return;
    // 실제로 누른 키와 함께 다른 키 하나도 잠깐 밝혀 입력을 엿보기 어렵게 한다.
    const decoy = digits.filter((value) => value !== digit)[
      Math.floor(Math.random() * 9)
    ];
    setLit([`d${digit}`, `d${decoy}`]);
    clearTimeout(litTimer.current);
    litTimer.current = setTimeout(() => setLit([]), 160);
    const next = entry + String(digit);
    setEntry(next);
    if (message) setMessage("");
    if (next.length === PIN_LENGTH) void submit(next);
  };
  const erase = () => {
    if (!canType) return;
    setLit(["back"]);
    clearTimeout(litTimer.current);
    litTimer.current = setTimeout(() => setLit([]), 160);
    setEntry((value) => value.slice(0, -1));
  };
  const pressRef = useRef(press);
  const eraseRef = useRef(erase);
  pressRef.current = press;
  eraseRef.current = erase;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        pressRef.current(Number(event.key));
      } else if (event.key === "Backspace") {
        event.preventDefault();
        eraseRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const title =
    mode === "create"
      ? "위스 비밀번호를 만들어 주세요"
      : mode === "confirm"
        ? "한 번 더 입력해 주세요"
        : mode === "locked"
          ? "잠시 후 다시 입력해 주세요"
          : mode === "blocked"
            ? "비밀번호 입력이 잠겼어요"
            : mode === "relogin"
              ? "다시 로그인해 주세요"
              : "위스 비밀번호를 입력해 주세요";
  const sub =
    mode === "create"
      ? "위스를 쓰거나 주식 계좌를 열 때 쓰는 숫자 4자리예요."
      : mode === "confirm"
        ? "방금 누른 4자리를 다시 눌러 주세요."
        : mode === "locked"
          ? `5번 틀려서 ${clock(lockedUntilMs)}까지 입력할 수 없어요.`
          : mode === "blocked"
            ? "여러 번 틀려 잠겼어요. 선생님께 비밀번호 초기화를 요청해 주세요."
            : mode === "relogin"
              ? "비밀번호를 처음 만들 때는 본인 확인을 위해 방금 로그인한 상태여야 해요. 로그아웃한 뒤 내 계정으로 다시 로그인해 주세요."
              : "";
  const keys = digits.slice(0, 9);
  return (
    <section
      className="wispi-pin"
      aria-labelledby="wispi-pin-title"
      data-mode={mode}
    >
      {onClose && (
        <button
          type="button"
          className="wispi-pin__close"
          aria-label="비밀번호 창 닫기"
          onClick={onClose}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path
              d="M6 6l12 12M18 6 6 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
      <div className="wispi-pin__head">
        {userData?.name && (
          <p className="wispi-pin__owner">
            {userData.name} 학생의 {purpose === "wis" ? "위스" : "주식 계좌"}
          </p>
        )}
        <h2 id="wispi-pin-title" className="wispi-pin__title">
          {mode === "loading"
            ? purpose === "wis"
              ? "확인하는 중"
              : "주식 계좌를 여는 중"
            : title}
        </h2>
        {sub && <p className="wispi-pin__sub">{sub}</p>}
        <div
          key={shake}
          className={shake ? "wispi-pin__dots is-shake" : "wispi-pin__dots"}
          role="img"
          aria-label={`${PIN_LENGTH}자리 중 ${entry.length}자리 입력`}
        >
          {Array.from({ length: PIN_LENGTH }, (_, index) => (
            <span
              key={index}
              className={
                index < entry.length
                  ? "wispi-pin__dot is-filled"
                  : "wispi-pin__dot"
              }
            />
          ))}
        </div>
        <p className="wispi-pin__message" role="alert" aria-live="assertive">
          {message}
        </p>
        {mode === "enter" && (
          <button
            type="button"
            className="wispi-pin__forgot"
            aria-expanded={forgot}
            onClick={() => setForgot((value) => !value)}
          >
            비밀번호를 잊었어요
          </button>
        )}
        {mode === "enter" && forgot && (
          <p className="wispi-pin__hint">
            선생님께 위스 비밀번호 초기화를 요청해 주세요. 내 계정이 아니라면
            로그아웃한 뒤 내 계정으로 다시 로그인해 주세요.
          </p>
        )}
      </div>
      <div
        className="wispi-pin__pad"
        role="group"
        aria-label="숫자 키패드"
        aria-disabled={!canType || undefined}
      >
        {keys.map((digit) => (
          <button
            key={`d${digit}`}
            type="button"
            className={
              lit.includes(`d${digit}`)
                ? "wispi-pin__key is-lit"
                : "wispi-pin__key"
            }
            disabled={!canType}
            onClick={() => press(digit)}
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          className="wispi-pin__key wispi-pin__key--text"
          disabled={!canType}
          onClick={() => {
            setDigits(shuffledDigits());
            setEntry("");
          }}
        >
          재배열
        </button>
        <button
          type="button"
          className={
            lit.includes(`d${digits[9]}`)
              ? "wispi-pin__key is-lit"
              : "wispi-pin__key"
          }
          disabled={!canType}
          onClick={() => press(digits[9])}
        >
          {digits[9]}
        </button>
        <button
          type="button"
          className={
            lit.includes("back")
              ? "wispi-pin__key wispi-pin__key--icon is-lit"
              : "wispi-pin__key wispi-pin__key--icon"
          }
          disabled={!canType || !entry}
          aria-label="한 자리 지우기"
          onClick={erase}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path
              d="M9.2 5h10.3A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5H9.2a1.5 1.5 0 0 1-1.1-.5L2.8 12l5.3-6.5A1.5 1.5 0 0 1 9.2 5Zm3.3 4.2 5.6 5.6m0-5.6-5.6 5.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </section>
  );
}
