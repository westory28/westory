// 위스 비밀번호 잠금 해제 확인(명령 통로용).
// 함수 루트의 wisStockPin.js assertWisStockPinUnlocked와 같은 규칙이다. 명령 통로는
// 운영 소스가 따로 묶여 배포되므로 확인 부분만 여기에 둔다. 두 확인이 같은 결과를
// 내는지는 functions/scripts/verify-wis-stock-pin.cjs가 함께 검사한다.
const { createHash, timingSafeEqual } = require("node:crypto");
const { HttpsError } = require("firebase-functions/v2/https");

const PIN_COLLECTION = "wis_stock_pins";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const safeInt = (value) => Number.isSafeInteger(value) && value >= 0;
const record = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
const tokenValid = (token) =>
  typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
const hasPin = (data) =>
  !!record(data) &&
  typeof data.pinHash === "string" &&
  /^[a-f0-9]{64}$/.test(data.pinHash) &&
  typeof data.pinSalt === "string" &&
  /^[a-f0-9]{32}$/.test(data.pinSalt);

async function assertWisPinUnlocked({ db, uid, authTime, token, nowMs = Date.now() }) {
  const required = () => {
    throw new HttpsError("permission-denied", "위스 비밀번호를 입력해 주세요.", {
      reason: "WIS_STOCK_PIN_REQUIRED",
    });
  };
  if (!tokenValid(token)) required();
  const snapshot = await db.doc(`${PIN_COLLECTION}/${uid}`).get();
  const data = snapshot.exists ? snapshot.data() : null;
  const unlock = data?.unlock;
  if (
    !hasPin(data) ||
    data.hardLocked === true ||
    !record(unlock) ||
    unlock.authTime !== authTime ||
    !safeInt(unlock.expiresAtMs) ||
    unlock.expiresAtMs <= nowMs ||
    typeof unlock.tokenHash !== "string" ||
    unlock.tokenHash.length !== 64
  )
    required();
  const expected = Buffer.from(unlock.tokenHash, "hex");
  const actual = Buffer.from(sha256(token), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual))
    required();
}

module.exports = { assertWisPinUnlocked };
