import { auth } from "../../lib/firebase";
import { getHistoryDictionaryCallable } from "../../lib/historyDictionarySession";
import { notifyPointsUpdated } from "../../lib/appEvents";
import { withStudentWisPin } from "../../lib/studentWisStockPin";
import { getYearSemester } from "../../lib/semesterScope";
import type { SystemConfig } from "../../types";
import {
  AVATAR_PRICING_POLICY_VERSION,
  AVATAR_CATALOG_VERSION,
  type AvatarLook,
  type AvatarItemMetadata,
  type AvatarPurchaseTier,
  type AvatarState,
  isAvatarPurchaseTier,
  normalizeAvatarPurchaseTiers,
  avatarPurchaseTierLabel,
} from "./catalog";
import { notifyAvatarUpdated } from "./events";

type Scope = Pick<SystemConfig, "year" | "semester">;
export interface AvatarCatalogPricingState {
  revision: number;
  prices: Record<string, number>;
  metadata?: Record<string, AvatarItemMetadata>;
  purchaseTiers?: Record<string, AvatarPurchaseTier>;
  catalogVersion?: number;
  policyVersion?: number;
}
export interface AvatarStudioState {
  avatar: AvatarState;
  balance: number;
  pricing: AvatarCatalogPricingState;
  wallet?: AvatarPurchaseResult["wallet"];
  purchaseTierCode?: string;
  allowedPurchaseTiers?: AvatarPurchaseTier[];
}
export interface TeacherProfileEmoji {
  id: string;
  emoji: string;
  label: string;
  category?: string;
  enabled?: boolean;
}
export interface TeacherMyPageState {
  pricing?: AvatarCatalogPricingState;
  avatar: AvatarState;
  profileEmojiId: string;
  profileIcon: string;
  emojiRegistry: TeacherProfileEmoji[];
  allAvailable: true;
}
export interface AvatarPurchaseResult {
  itemId: string;
  charged: number;
  alreadyOwned: boolean;
  duplicate: boolean;
  avatar: AvatarState;
  pricing?: AvatarCatalogPricingState;
  purchaseTierCode?: string;
  allowedPurchaseTiers?: AvatarPurchaseTier[];
  wallet: {
    balance: number;
    earnedTotal: number;
    rankEarnedTotal: number;
    spentTotal: number;
    revision: number;
  };
}
const inFlight = new Map<string, Promise<AvatarState>>();
const studioInFlight = new Map<string, Promise<AvatarStudioState>>();
const teacherInFlight = new Map<string, Promise<TeacherMyPageState>>();
const requestIds = new Map<string, string>();
const requestIdFor = (key: string) => {
  if (requestIds.has(key)) return requestIds.get(key)!;
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(
      `westory:avatar-request:v${AVATAR_CATALOG_VERSION}:${key}`,
    );
  } catch {
    /* Memory fallback. */
  }
  const id =
    stored && /^[a-zA-Z0-9-]{16,80}$/.test(stored)
      ? stored
      : crypto.randomUUID();
  requestIds.set(key, id);
  try {
    sessionStorage.setItem(
      `westory:avatar-request:v${AVATAR_CATALOG_VERSION}:${key}`,
      id,
    );
  } catch {
    /* Memory fallback. */
  }
  return id;
};
const clearRequest = (key: string) => {
  requestIds.delete(key);
  try {
    sessionStorage.removeItem(
      `westory:avatar-request:v${AVATAR_CATALOG_VERSION}:${key}`,
    );
  } catch {
    /* Optional storage. */
  }
};
const retryableFailure = (error: unknown) =>
  /unavailable|deadline-exceeded|internal|network|fetch/i.test(
    String(
      (error as { code?: string; message?: string })?.code ||
        (error as Error)?.message ||
        "",
    ),
  );
const service = async <T>(name: string, payload: Record<string, unknown>) => {
  const owner = auth.currentUser;
  if (!owner) throw new Error("다시 로그인한 뒤 이용해 주세요.");
  const epoch = Number((await owner.getIdTokenResult()).claims.auth_time);
  if (auth.currentUser !== owner || !Number.isFinite(epoch))
    throw new Error("로그인 계정이 바뀌었습니다. 다시 열어 주세요.");
  const call = await getHistoryDictionaryCallable<Record<string, unknown>, T>(
    name,
  );
  if (auth.currentUser !== owner)
    throw new Error("로그인 계정이 바뀌었습니다. 다시 열어 주세요.");
  const result = await call(payload);
  if (
    auth.currentUser !== owner ||
    Number((await owner.getIdTokenResult()).claims.auth_time) !== epoch
  )
    throw new Error("로그인 계정이 바뀌었습니다. 다시 열어 주세요.");
  return result.data;
};
export const avatarErrorMessage = (error: unknown) => {
  const e = error as {
    code?: string;
    message?: string;
    details?: { reason?: string; minPurchaseTier?: AvatarPurchaseTier };
  };
  const reason = `${e.details?.reason || ""} ${e.code || ""}`;
  if (/WIS_STOCK_PIN_REQUIRED/.test(reason))
    return "위스 비밀번호를 다시 입력해 주세요.";
  if (/wis-pin\/cancelled/.test(reason))
    return "위스 비밀번호를 입력해야 구매할 수 있어요.";
  if (/AVATAR_THUMBNAIL_FAILED/.test(reason))
    return "아바타 이미지를 만들지 못했습니다. 현재 선택을 유지한 채 다시 저장해 주세요.";
  if (/AVATAR_PRICE_CHANGED/.test(reason))
    return "아이템 정보가 변경되었습니다. 이름과 가격, 구매 등급을 확인한 뒤 다시 구매해 주세요.";
  if (/AVATAR_TIER_LOCKED/.test(reason))
    return isAvatarPurchaseTier(e.details?.minPurchaseTier)
      ? `${avatarPurchaseTierLabel(e.details.minPurchaseTier)}만 구매할 수 있습니다.`
      : "이 아이템을 구매할 수 있는 등급을 확인해 주세요.";
  if (/AVATAR_GENDER_MISMATCH/.test(reason))
    return "아이템의 성별 설정이 변경되었습니다. 선택한 아바타에 맞는 아이템을 확인한 뒤 다시 저장해 주세요.";
  if (/AVATAR_PRICING_INPUT_INVALID/.test(reason))
    return "아이템 이름, 가격, 성별, 구매 등급, 설명을 확인해 주세요.";
  if (/AVATAR_PRICING_REVISION_CONFLICT/.test(reason))
    return "다른 변경이 먼저 저장되었습니다. 최신 내용을 확인한 뒤 다시 저장해 주세요.";
  if (/AVATAR_PRICING_INVALID/.test(reason))
    return "상품 정보를 불러오지 못했습니다. 다시 불러와 주세요.";
  if (/INSUFFICIENT/.test(reason))
    return "위스가 부족합니다. 지갑 잔액을 확인해 주세요.";
  if (/REVISION|aborted/.test(reason))
    return "다른 변경이 먼저 저장되었습니다. 새로고침 후 다시 선택해 주세요.";
  if (/OWNED|OWNERSHIP/.test(reason))
    return "아직 보유하지 않은 아이템이 있습니다. 구매 후 저장해 주세요.";
  if (/resource-exhausted|RATE_LIMIT/.test(reason))
    return "잠시 후 다시 저장해 주세요.";
  if (/SESSION|unauthenticated/.test(reason))
    return "로그인 상태를 다시 확인해 주세요.";
  if (/permission-denied/.test(reason))
    return "현재 계정의 아바타 이용 권한을 확인해 주세요.";
  return "처리를 완료하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.";
};
export const avatarPricingFromError = (
  error: unknown,
): AvatarCatalogPricingState | null => {
  const details = (
    error as {
      details?: {
        reason?: string;
        pricing?: AvatarCatalogPricingState;
      };
    }
  )?.details;
  return (details?.reason === "AVATAR_PRICE_CHANGED" ||
    details?.reason === "AVATAR_ITEM_NOT_OWNED" ||
    details?.reason === "AVATAR_GENDER_MISMATCH" ||
    details?.reason === "AVATAR_TIER_LOCKED" ||
    details?.reason === "AVATAR_PRICING_REVISION_CONFLICT") &&
    details.pricing
    ? details.pricing
    : null;
};
export const avatarPurchaseTiersFromError = (
  error: unknown,
): AvatarPurchaseTier[] | null => {
  const value = (error as { details?: { allowedPurchaseTiers?: unknown } })
    ?.details?.allowedPurchaseTiers;
  return normalizeAvatarPurchaseTiers(value);
};
const scopedReadKey = async (config: Scope) => {
  const user = auth.currentUser;
  if (!user) throw new Error("다시 로그인해 주세요.");
  const epoch = Number((await user.getIdTokenResult()).claims.auth_time);
  if (auth.currentUser !== user || !Number.isFinite(epoch))
    throw new Error("로그인 계정이 바뀌었습니다.");
  const scope = getYearSemester(config);
  return { key: `${user.uid}:${epoch}:${scope.year}:${scope.semester}`, scope };
};
export const getAvatarStudioState = async (config: Scope) => {
  const { key, scope } = await scopedReadKey(config);
  const existing = studioInFlight.get(key);
  if (existing) return existing;
  const pending = service<AvatarStudioState>(
    "getAvatarStudioState",
    scope,
  ).finally(() => {
    if (studioInFlight.get(key) === pending) studioInFlight.delete(key);
  });
  studioInFlight.set(key, pending);
  return pending;
};
export const getTeacherMyPage = async (config: Scope) => {
  const { key, scope } = await scopedReadKey(config);
  const existing = teacherInFlight.get(key);
  if (existing) return existing;
  const pending = service<TeacherMyPageState>(
    "getTeacherMyPage",
    scope,
  ).finally(() => {
    if (teacherInFlight.get(key) === pending) teacherInFlight.delete(key);
  });
  teacherInFlight.set(key, pending);
  return pending;
};
export const updateTeacherProfileIcon = (config: Scope, emojiId: string) =>
  service<{ emojiId: string; profileIcon: string }>(
    "updateTeacherProfileIcon",
    {
      ...getYearSemester(config),
      emojiId,
    },
  );
export const getAvatarCatalogPricing = () =>
  service<AvatarCatalogPricingState>("getAvatarCatalogPricing", {});
export const updateAvatarCatalogPricing = (input: {
  expectedRevision: number;
  prices: Record<string, number>;
  metadata?: Record<string, AvatarItemMetadata>;
  purchaseTiers?: Record<string, AvatarPurchaseTier>;
}) => service<AvatarCatalogPricingState>("updateAvatarCatalogPricing", input);
export const getStudentAvatar = async (): Promise<AvatarState> => {
  const user = auth.currentUser;
  if (!user) throw new Error("다시 로그인해 주세요.");
  const epoch = Number((await user.getIdTokenResult()).claims.auth_time);
  if (auth.currentUser !== user || !Number.isFinite(epoch))
    throw new Error("로그인 계정이 바뀌었습니다.");
  const key = `${user.uid}:${epoch}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const pending = service<AvatarState>("getStudentAvatar", {}).finally(() => {
    if (inFlight.get(key) === pending) inFlight.delete(key);
  });
  inFlight.set(key, pending);
  return pending;
};
export const purchaseAvatarItem = async (
  config: Scope,
  itemId: string,
  expectedPrice: number,
  expectedPricingRevision: number,
) => {
  const { year, semester } = getYearSemester(config);
  const key = `${auth.currentUser?.uid}:${year}:${semester}:${itemId}`;
  try {
    // 위스를 쓰는 구매라 위스 비밀번호를 먼저 확인한다.
    const result = await withStudentWisPin((pin) =>
      service<AvatarPurchaseResult>("purchaseStudentAvatarItem", {
        year,
        semester,
        itemId,
        expectedPrice,
        expectedPricingRevision,
        expectedPricingPolicyVersion: AVATAR_PRICING_POLICY_VERSION,
        requestId: requestIdFor(key),
        _stockPin: pin,
      }),
    );
    clearRequest(key);
    notifyPointsUpdated();
    // The receipt may predate a later purchase in another tab.
    if (result.duplicate) {
      const current = await getAvatarStudioState(config);
      result.avatar = current.avatar;
      result.pricing = current.pricing;
      result.purchaseTierCode = current.purchaseTierCode;
      result.allowedPurchaseTiers = current.allowedPurchaseTiers;
      result.wallet = current.wallet || {
        ...result.wallet,
        balance: current.balance,
      };
    }
    return result;
  } catch (error) {
    if (!retryableFailure(error)) clearRequest(key);
    throw error;
  }
};
export const saveStudentAvatar = async (
  look: AvatarLook,
  expectedRevision: number,
  thumbnailWebp: string,
) =>
  saveAvatar(
    "saveStudentAvatar",
    getStudentAvatar,
    look,
    expectedRevision,
    thumbnailWebp,
  );

export const saveTeacherAvatar = async (
  config: Scope,
  look: AvatarLook,
  expectedRevision: number,
  thumbnailWebp: string,
) =>
  saveAvatar(
    "saveTeacherAvatar",
    async () => (await getTeacherMyPage(config)).avatar,
    look,
    expectedRevision,
    thumbnailWebp,
  );

const saveAvatar = async (
  name: "saveStudentAvatar" | "saveTeacherAvatar",
  readCurrent: () => Promise<AvatarState>,
  look: AvatarLook,
  expectedRevision: number,
  thumbnailWebp: string,
) => {
  const owner = auth.currentUser;
  if (!owner) throw new Error("다시 로그인한 뒤 이용해 주세요.");
  const epoch = Number((await owner.getIdTokenResult()).claims.auth_time);
  if (auth.currentUser !== owner || !Number.isFinite(epoch))
    throw new Error("로그인 계정이 바뀌었습니다. 다시 열어 주세요.");
  // Stable across retries; a changed look gets a separate receipt.
  const bytes = new TextEncoder().encode(JSON.stringify([look, thumbnailWebp]));
  const hash = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  const currentEpoch = Number(
    (await owner.getIdTokenResult()).claims.auth_time,
  );
  if (auth.currentUser !== owner || currentEpoch !== epoch)
    throw new Error("로그인 계정이 바뀌었습니다. 다시 열어 주세요.");
  const key = `${owner.uid}:${name}:${expectedRevision}:${hash}`;
  try {
    const result = await service<AvatarState & { duplicate?: boolean }>(name, {
      look,
      expectedRevision,
      thumbnailWebp,
      requestId: requestIdFor(key),
    });
    clearRequest(key);
    notifyAvatarUpdated();
    return result.duplicate ? await readCurrent() : result;
  } catch (error) {
    if (!retryableFailure(error)) clearRequest(key);
    throw error;
  }
};

export const makeAvatarThumbnail = async (dataUrl: string): Promise<string> => {
  const thumbnailFailure = () =>
    Object.assign(new Error("아바타 이미지를 만들지 못했습니다."), {
      code: "AVATAR_THUMBNAIL_FAILED",
    });
  let source: HTMLImageElement;
  try {
    // Safari can decode WebP without providing a canvas WebP encoder. Loading
    // through Image also supports browsers without createImageBitmap.
    source = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(thumbnailFailure());
      image.src = dataUrl;
    });
  } catch {
    throw thumbnailFailure();
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 512;
    const ctx = canvas.getContext("2d");
    if (!ctx || !source.width || !source.height) throw thumbnailFailure();
    ctx.imageSmoothingEnabled = false;
    // Preserve the renderer's alpha so the saved avatar can stand on a podium.
    const scale = Math.min(384 / source.width, 512 / source.height);
    const w = source.width * scale,
      h = source.height * scale;
    ctx.drawImage(source, (384 - w) / 2, (512 - h) / 2, w, h);
    // Unsupported encoders return PNG. The server validates either raster
    // format and always stores a bounded, re-encoded WebP thumbnail.
    const thumbnail = canvas.toDataURL("image/webp", 1);
    if (
      /^data:image\/(webp|png);base64,/.test(thumbnail) &&
      thumbnail.length <= 175_000
    )
      return thumbnail;
    throw thumbnailFailure();
  } catch {
    throw thumbnailFailure();
  }
};
